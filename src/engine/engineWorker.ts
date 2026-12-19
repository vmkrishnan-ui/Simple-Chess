import { analyzePlayerMove, computeAdaptiveBotMove } from './chessEngine';
import type { EngineWorkerRequest, EngineWorkerResponse } from '../types/chess';

self.onmessage = (event: MessageEvent<EngineWorkerRequest>) => {
  const req = event.data;

  try {
    if (req.type === 'ANALYZE_PLAYER_MOVE') {
      const analysis = analyzePlayerMove(
        req.fenBefore,
        req.moveFrom ?? '',
        req.moveTo ?? '',
        req.movePromotion,
        req.moveHistorySan ?? []
      );
      const response: EngineWorkerResponse = {
        id: req.id,
        type: 'ANALYZE_PLAYER_MOVE',
        analysis,
      };
      self.postMessage(response);
      return;
    }

    if (req.type === 'COMPUTE_BOT_MOVE') {
      const botMove = computeAdaptiveBotMove(
        req.fenBefore,
        req.challengeRating,
        req.moveHistorySan ?? []
      );
      const response: EngineWorkerResponse = {
        id: req.id,
        type: 'COMPUTE_BOT_MOVE',
        botMove,
      };
      self.postMessage(response);
    }
  } catch (err) {
    const response: EngineWorkerResponse = {
      id: req.id,
      type: req.type,
      error: err instanceof Error ? err.message : 'Engine computation failed',
    };
    self.postMessage(response);
  }
};
