import {
  analyzePlayerMove,
  computeAdaptiveBotMove,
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
} from '../types/chess';

const WORKER_TIMEOUT_MS = 10_000;

class ChessEngineClient {
  private workers: Worker[] = [];
  private workersInitialized = false;
  private nextWorkerIdx = 0;
  private reqId = 1;
  private pending = new Map<
    number,
    {
      worker: Worker | null;
      timerId: ReturnType<typeof setTimeout>;
      resolve: (res: EngineWorkerResponse) => void;
      reject: (err: Error) => void;
    }
  >();

  private spawnWorker(): Worker | null {
    if (typeof Worker === 'undefined') return null;
    try {
      const w = new Worker(new URL('./engineWorker.ts', import.meta.url), {
        type: 'module',
      });
      w.onmessage = (event: MessageEvent<EngineWorkerResponse>) => {
        const data = event.data;
        const entry = this.pending.get(data.id);
        if (!entry) return;
        clearTimeout(entry.timerId);
        this.pending.delete(data.id);
        if (data.error) {
          entry.reject(new Error(data.error));
        } else {
          entry.resolve(data);
        }
      };
      w.onerror = () => {
        this.workers = this.workers.filter((item) => item !== w);
        for (const [reqId, entry] of this.pending.entries()) {
          if (entry.worker === w) {
            clearTimeout(entry.timerId);
            this.pending.delete(reqId);
            entry.reject(new Error('Engine worker error'));
          }
        }
      };
      return w;
    } catch {
      return null;
    }
  }

  private ensureWorkerPool(): Worker[] {
    if (this.workersInitialized && this.workers.length > 0) {
      return this.workers;
    }
    this.workersInitialized = true;

    if (typeof Worker === 'undefined') return [];

    // Maintain 2 concurrent workers (one for bot search, one for player move analysis)
    const targetThreads = Math.min(2, Math.max(1, gpuAccelerator.getCapabilitiesSync().workerThreads));
    while (this.workers.length < targetThreads) {
      const w = this.spawnWorker();
      if (!w) break;
      this.workers.push(w);
    }

    return this.workers;
  }

  /**
   * Cancels in-flight worker searches when starting a new game, switching profiles,
   * or retrying a move so stale jobs do not keep burning CPU.
   */
  public cancelPending(): void {
    if (this.pending.size === 0) return;

    const activeWorkers = new Set<Worker>();
    for (const [reqId, entry] of this.pending.entries()) {
      clearTimeout(entry.timerId);
      if (entry.worker) activeWorkers.add(entry.worker);
      this.pending.delete(reqId);
      entry.reject(new Error('Search cancelled'));
    }

    if (activeWorkers.size > 0) {
      for (const w of activeWorkers) {
        try {
          w.terminate();
        } catch {
          // Ignore termination error
        }
      }
      this.workers = this.workers.filter((w) => !activeWorkers.has(w));
      this.workersInitialized = this.workers.length > 0;
    }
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
                req.movePromotion,
                req.moveHistorySan ?? []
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
        }, 8);
      });
    }

    return new Promise((resolve, reject) => {
      const timerId = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        try {
          worker.terminate();
        } catch {
          // Ignore
        }
        this.workers = this.workers.filter((w) => w !== worker);
        this.workersInitialized = this.workers.length > 0;
        reject(new Error('Engine worker timed out'));
      }, WORKER_TIMEOUT_MS);

      this.pending.set(id, { worker, timerId, resolve, reject });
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
    moveHistorySan?: string[];
  }): Promise<PlayerMoveAnalysis> {
    const pool = this.ensureWorkerPool();
    const worker = pool.length > 0 ? pool[this.nextWorkerIdx++ % pool.length] : null;

    try {
      const res = await this.dispatchToWorker(worker, {
        type: 'ANALYZE_PLAYER_MOVE',
        fenBefore: params.fenBefore,
        moveFrom: params.moveFrom,
        moveTo: params.moveTo,
        movePromotion: params.movePromotion,
        playerColor: params.playerColor,
        challengeRating: params.challengeRating,
        moveHistorySan: params.moveHistorySan,
      });
      if (!res.analysis) {
        throw new Error('Missing move analysis result');
      }
      return res.analysis;
    } catch (err) {
      if (err instanceof Error && err.message === 'Search cancelled') {
        throw err;
      }
      // Single clean main-thread fallback if worker crashed or timed out
      return analyzePlayerMove(
        params.fenBefore,
        params.moveFrom,
        params.moveTo,
        params.movePromotion,
        params.moveHistorySan ?? []
      );
    }
  }

  /**
   * Computes the opponent's adaptive move on a dedicated CPU worker with
   * automatic single-thread recovery if the worker errors or times out.
   */
  public async computeBotMove(params: {
    fen: string;
    challengeRating: number;
    moveHistorySan: string[];
  }): Promise<BotMoveComputation> {
    const book = tryOpeningBookMove(
      params.fen,
      params.challengeRating,
      params.moveHistorySan
    );
    if (book) return book;

    const pool = this.ensureWorkerPool();
    const worker = pool.length > 0 ? pool[this.nextWorkerIdx++ % pool.length] : null;

    try {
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
    } catch (err) {
      if (err instanceof Error && err.message === 'Search cancelled') {
        throw err;
      }
      // Retry once directly on main thread before surfacing any failure
      return computeAdaptiveBotMove(
        params.fen,
        params.challengeRating,
        params.moveHistorySan
      );
    }
  }
}

export const engineClient = new ChessEngineClient();
