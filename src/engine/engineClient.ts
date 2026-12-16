import { Chess } from 'chess.js';
import {
  analyzePlayerMove,
  computeAdaptiveBotMove,
  selectAdaptiveBotMoveFromCandidates,
  tryOpeningBookMove,
} from './chessEngine';
import { gpuAccelerator } from './gpuAccelerator';
import type {
  BotMoveComputation,
  EngineWorkerRequest,
  EngineWorkerResponse,
  PieceColor,
  PieceType,
  PlayerMoveAnalysis,
  ScoredMoveDTO,
} from '../types/chess';

class ChessEngineClient {
  private workers: Worker[] = [];
  private workersInitialized = false;
  private nextWorkerIdx = 0;
  private reqId = 1;
  private pending = new Map<
    number,
    {
      worker: Worker | null;
      resolve: (res: EngineWorkerResponse) => void;
      reject: (err: Error) => void;
    }
  >();

  private ensureWorkerPool(): Worker[] {
    if (this.workersInitialized) return this.workers;
    this.workersInitialized = true;

    if (typeof Worker === 'undefined') return [];

    // Spin up a balanced multi-core CPU worker pool based on local hardware concurrency
    const targetThreads = gpuAccelerator.getCapabilitiesSync().workerThreads;

    for (let i = 0; i < targetThreads; i++) {
      try {
        const w = new Worker(new URL('./engineWorker.ts', import.meta.url), {
          type: 'module',
        });
        w.onmessage = (event: MessageEvent<EngineWorkerResponse>) => {
          const data = event.data;
          const entry = this.pending.get(data.id);
          if (!entry) return;
          this.pending.delete(data.id);
          if (data.error) {
            entry.reject(new Error(data.error));
          } else {
            entry.resolve(data);
          }
        };
        w.onerror = () => {
          // Remove failed worker gracefully and reject any in-flight work assigned to it
          this.workers = this.workers.filter((item) => item !== w);
          for (const [reqId, entry] of this.pending.entries()) {
            if (entry.worker === w) {
              this.pending.delete(reqId);
              entry.reject(new Error('Engine worker error'));
            }
          }
        };
        this.workers.push(w);
      } catch {
        break;
      }
    }

    return this.workers;
  }

  private dispatchToWorker(
    worker: Worker | null,
    req: Omit<EngineWorkerRequest, 'id'>
  ): Promise<EngineWorkerResponse> {
    const id = this.reqId++;

    if (!worker) {
      return new Promise((resolve, reject) => {
        setTimeout(() => {
          try {
            if (req.type === 'ANALYZE_PLAYER_MOVE') {
              const analysis = analyzePlayerMove(
                req.fenBefore,
                req.moveFrom ?? '',
                req.moveTo ?? '',
                req.movePromotion
              );
              resolve({ id, type: 'ANALYZE_PLAYER_MOVE', analysis });
            } else {
              const botMove = computeAdaptiveBotMove(
                req.fenBefore,
                req.challengeRating,
                req.moveHistorySan ?? []
              );
              resolve({ id, type: 'COMPUTE_BOT_MOVE', botMove });
            }
          } catch (e) {
            reject(e instanceof Error ? e : new Error('Engine error'));
          }
        }, 16);
      });
    }

    return new Promise((resolve, reject) => {
      this.pending.set(id, { worker, resolve, reject });
      worker.postMessage({ ...req, id } as EngineWorkerRequest);
    });
  }

  public async analyzeMove(params: {
    fenBefore: string;
    moveFrom: string;
    moveTo: string;
    movePromotion?: PieceType;
    playerColor: PieceColor;
    challengeRating: number;
  }): Promise<PlayerMoveAnalysis> {
    const pool = this.ensureWorkerPool();
    const worker =
      pool.length > 0 ? pool[this.nextWorkerIdx++ % pool.length] : null;

    const res = await this.dispatchToWorker(worker, {
      type: 'ANALYZE_PLAYER_MOVE',
      fenBefore: params.fenBefore,
      moveFrom: params.moveFrom,
      moveTo: params.moveTo,
      movePromotion: params.movePromotion,
      playerColor: params.playerColor,
      challengeRating: params.challengeRating,
    });
    if (!res.analysis) {
      throw new Error('Missing move analysis result');
    }
    return res.analysis;
  }

  /**
   * Computes the opponent's adaptive move using:
   * 1. Local WebGPU compute shader batch pre-scoring (when WebGPU is available)
   * 2. Multi-core CPU Web Worker pool root-split parallel alpha-beta search
   */
  public async computeBotMove(params: {
    fen: string;
    challengeRating: number;
    moveHistorySan: string[];
  }): Promise<BotMoveComputation> {
    // Opening book fast path
    const book = tryOpeningBookMove(
      params.fen,
      params.challengeRating,
      params.moveHistorySan
    );
    if (book) return book;

    const pool = this.ensureWorkerPool();
    const chess = new Chess(params.fen);
    let legalSans = chess.moves();

    // If only 1 worker or very few legal moves, run cleanly on a single worker
    if (pool.length <= 1 || legalSans.length <= 4) {
      const worker = pool[0] ?? null;
      const res = await this.dispatchToWorker(worker, {
        type: 'COMPUTE_BOT_MOVE',
        fenBefore: params.fen,
        challengeRating: params.challengeRating,
        moveHistorySan: params.moveHistorySan,
      });
      if (!res.botMove) {
        throw new Error('Missing bot move result');
      }
      return res.botMove;
    }

    // Step 1: When local WebGPU compute is active, batch-evaluate all successor boards on GPU
    // to pre-sort candidate moves strongest-first before parallel CPU alpha-beta search.
    if (gpuAccelerator.isWebGPUComputeActive() && legalSans.length >= 6) {
      const gpuScores = await gpuAccelerator.prescoreLegalMovesOnGPU(params.fen, legalSans);
      if (gpuScores && gpuScores.length === legalSans.length) {
        const paired = legalSans.map((san, i) => ({ san, score: gpuScores[i] }));
        paired.sort((a, b) => b.score - a.score);
        legalSans = paired.map((p) => p.san);
      }
    }

    // Step 2: Partition ordered root moves across all CPU workers using round-robin striding
    // so heavy tactical moves are balanced evenly across cores.
    const workerCount = Math.min(pool.length, legalSans.length);
    const buckets: string[][] = Array.from({ length: workerCount }, () => []);
    for (let i = 0; i < legalSans.length; i++) {
      buckets[i % workerCount].push(legalSans[i]);
    }

    const responses = await Promise.all(
      buckets.map((subset, idx) =>
        this.dispatchToWorker(pool[idx], {
          type: 'EVALUATE_MOVE_SUBSET',
          fenBefore: params.fen,
          challengeRating: params.challengeRating,
          moveSubsetSans: subset,
        })
      )
    );

    const mergedCandidates: ScoredMoveDTO[] = [];
    let minDepth = Infinity;
    let totalNodes = 0;

    for (const r of responses) {
      if (r.subsetResult) {
        mergedCandidates.push(...r.subsetResult.candidates);
        minDepth = Math.min(minDepth, r.subsetResult.depthReached);
        totalNodes += r.subsetResult.nodesSearched;
      }
    }

    if (mergedCandidates.length === 0) {
      return computeAdaptiveBotMove(
        params.fen,
        params.challengeRating,
        params.moveHistorySan
      );
    }

    return selectAdaptiveBotMoveFromCandidates(
      params.fen,
      mergedCandidates,
      params.challengeRating,
      Number.isFinite(minDepth) ? minDepth : 1,
      totalNodes
    );
  }
}

export const engineClient = new ChessEngineClient();
