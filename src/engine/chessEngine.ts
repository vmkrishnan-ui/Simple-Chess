import { Chess, Move, Square } from 'chess.js';
import type {
  BotMoveComputation,
  MoveQuality,
  PieceColor,
  PieceType,
  PlayerMoveAnalysis,
  ScoredMoveDTO,
} from '../types/chess';
import {
  attachSanToFastCandidates,
  evaluateFastPositionWhite,
  FAST_MATE_SCORE,
  parseFenToFastBoard,
  searchRootFast,
} from './fastSearch';

const MATE_SCORE = FAST_MATE_SCORE;
const MIN_ENGINE_RATING = 550;
const MAX_ENGINE_RATING = 2300;

const OPENING_BOOK: Record<string, string[]> = {
  '': ['e4', 'd4', 'Nf3', 'c4'],
  'e4': ['e5', 'c5', 'e6', 'c6'],
  'd4': ['d5', 'Nf6', 'e6'],
  'Nf3': ['d5', 'Nf6', 'c5'],
  'c4': ['e5', 'Nf6', 'c5'],
  'e4 e5': ['Nf3', 'Bc4', 'Nc3'],
  'e4 e5 Nf3': ['Nc6', 'Nf6'],
  'e4 e5 Nf3 Nc6': ['Bb5', 'Bc4', 'd4'],
  'e4 e5 Nf3 Nc6 Bc4': ['Bc5', 'Nf6'],
  'e4 e5 Nf3 Nc6 Bb5': ['a6', 'Nf6'],
  'e4 c5': ['Nf3', 'Nc3', 'c3'],
  'e4 c5 Nf3': ['d6', 'Nc6', 'e6'],
  'e4 e6': ['d4', 'Nf3'],
  'e4 e6 d4': ['d5'],
  'e4 c6': ['d4', 'Nc3'],
  'e4 c6 d4': ['d5'],
  'd4 d5': ['c4', 'Bf4', 'Nf3'],
  'd4 d5 c4': ['e6', 'c6'],
  'd4 Nf6': ['c4', 'Bf4', 'Nf3'],
  'd4 Nf6 c4': ['e6', 'g6'],
  'd4 Nf6 Bf4': ['d5', 'c5', 'e6'],
};

const PIECE_NAMES: Record<PieceType, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

export function evaluatePositionWhite(chess: Chess): number {
  if (chess.isCheckmate()) {
    return chess.turn() === 'w' ? -MATE_SCORE : MATE_SCORE;
  }
  if (chess.isDraw()) {
    return 0;
  }
  return evaluateFastPositionWhite(parseFenToFastBoard(chess.fen()));
}

function evaluateSideToMove(chess: Chess): number {
  const whiteScore = evaluatePositionWhite(chess);
  return chess.turn() === 'w' ? whiteScore : -whiteScore;
}

export function getSearchProfileForRating(challengeRating: number) {
  const clampedRating = Math.max(MIN_ENGINE_RATING, Math.min(MAX_ENGINE_RATING, challengeRating));
  if (clampedRating >= 2050) {
    return { targetDepth: 6, maxQDepth: 6, timeBudgetMs: 700, maxNodes: 320000 };
  }
  if (clampedRating >= 1750) {
    return { targetDepth: 5, maxQDepth: 5, timeBudgetMs: 550, maxNodes: 180000 };
  }
  if (clampedRating >= 1320) {
    return { targetDepth: 4, maxQDepth: 4, timeBudgetMs: 450, maxNodes: 90000 };
  }
  if (clampedRating >= 920) {
    return { targetDepth: 3, maxQDepth: 4, timeBudgetMs: 300, maxNodes: 40000 };
  }
  if (clampedRating >= 740) {
    return { targetDepth: 2, maxQDepth: 2, timeBudgetMs: 200, maxNodes: 15000 };
  }
  return { targetDepth: 1, maxQDepth: 0, timeBudgetMs: 120, maxNodes: 4000 };
}

export function getRatingTemperatureCp(challengeRating: number): number {
  const clampedRating = Math.max(MIN_ENGINE_RATING, Math.min(MAX_ENGINE_RATING, challengeRating));
  return Math.max(5, 240 * Math.exp(-(clampedRating - 600) / 410));
}

function getMaxAllowedDropCp(clampedRating: number): number {
  return Math.max(25, Math.round(520 * Math.exp(-(clampedRating - 600) / 520)));
}

export function tryOpeningBookMove(
  fen: string,
  challengeRating: number,
  moveHistorySan: string[] = []
): BotMoveComputation | null {
  const chess = new Chess(fen);
  const clampedRating = Math.max(MIN_ENGINE_RATING, Math.min(MAX_ENGINE_RATING, challengeRating));
  const bookKey = moveHistorySan.join(' ');
  const bookOptions = OPENING_BOOK[bookKey];
  if (!bookOptions || bookOptions.length === 0 || moveHistorySan.length > 8) {
    return null;
  }

  const bookProbability = Math.min(0.85, Math.max(0.18, (clampedRating - 550) / 1100));
  if (Math.random() >= bookProbability) return null;

  const legalSans = new Set(chess.moves());
  const validBook = bookOptions.filter((s) => legalSans.has(s));
  if (validBook.length === 0) return null;

  const maxIdx = clampedRating > 1350 ? Math.min(2, validBook.length) : validBook.length;
  const chosenSan = validBook[Math.floor(Math.random() * maxIdx)];
  const applied = chess.move(chosenSan);
  if (!applied) return null;

  return {
    from: applied.from,
    to: applied.to,
    promotion: applied.promotion as PieceType | undefined,
    san: applied.san,
    evalAfterWhite: evaluatePositionWhite(chess),
    depthReached: 0,
    nodesSearched: 1,
    bookMove: true,
    chosenRank: 1,
    totalCandidates: legalSans.size,
  };
}

/**
 * Applies continuous adaptive softmax move selection across scored candidates.
 */
export function selectAdaptiveBotMoveFromCandidates(
  fen: string,
  allCandidates: ScoredMoveDTO[],
  challengeRating: number,
  depthReached: number,
  totalNodes: number
): BotMoveComputation {
  const chess = new Chess(fen);
  const clampedRating = Math.max(MIN_ENGINE_RATING, Math.min(MAX_ENGINE_RATING, challengeRating));
  const candidates = [...allCandidates].sort((a, b) => b.score - a.score);

  if (candidates.length === 0) {
    throw new Error('No legal moves available for opponent.');
  }

  const bestCandidate = candidates[0];
  if (bestCandidate.score >= MATE_SCORE - 12 && (clampedRating >= 780 || Math.random() < 0.7)) {
    chess.move({
      from: bestCandidate.from as Square,
      to: bestCandidate.to as Square,
      promotion: bestCandidate.promotion,
    });
    return {
      from: bestCandidate.from,
      to: bestCandidate.to,
      promotion: bestCandidate.promotion,
      san: bestCandidate.san,
      evalAfterWhite: evaluatePositionWhite(chess),
      depthReached,
      nodesSearched: totalNodes,
      bookMove: false,
      chosenRank: 1,
      totalCandidates: candidates.length,
    };
  }

  const temperature = getRatingTemperatureCp(clampedRating);
  const maxAllowedDropCp = getMaxAllowedDropCp(clampedRating);

  const topScore = candidates[0].score;
  const pool = candidates.filter((c, idx) => idx === 0 || topScore - c.score <= maxAllowedDropCp);
  const cappedPool = pool.slice(0, clampedRating >= 1500 ? 4 : clampedRating >= 1000 ? 7 : 12);

  let selectedIdx = 0;
  if (clampedRating < 1950 && cappedPool.length > 1) {
    const weights = cappedPool.map((c) => Math.exp((c.score - topScore) / temperature));
    const totalWeight = weights.reduce((acc, w) => acc + w, 0);
    let r = Math.random() * totalWeight;
    for (let i = 0; i < cappedPool.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        selectedIdx = i;
        break;
      }
    }
  }

  const chosen = cappedPool[selectedIdx];
  chess.move({
    from: chosen.from as Square,
    to: chosen.to as Square,
    promotion: chosen.promotion,
  });

  return {
    from: chosen.from,
    to: chosen.to,
    promotion: chosen.promotion,
    san: chosen.san,
    evalAfterWhite: evaluatePositionWhite(chess),
    depthReached,
    nodesSearched: totalNodes,
    bookMove: false,
    chosenRank: selectedIdx + 1,
    totalCandidates: candidates.length,
  };
}

export function computeAdaptiveBotMove(
  fen: string,
  challengeRating: number,
  moveHistorySan: string[] = []
): BotMoveComputation {
  const book = tryOpeningBookMove(fen, challengeRating, moveHistorySan);
  if (book) return book;

  const clampedRating = Math.max(MIN_ENGINE_RATING, Math.min(MAX_ENGINE_RATING, challengeRating));
  const { targetDepth, maxQDepth, timeBudgetMs, maxNodes } =
    getSearchProfileForRating(clampedRating);
  const aspirationBandCp = getMaxAllowedDropCp(clampedRating) + 60;

  const { candidates, depthReached, nodes } = searchRootFast({
    fen,
    moveHistorySan,
    targetDepth,
    maxQDepth,
    timeBudgetMs,
    maxNodes,
    aspirationBandCp,
  });

  const withSan = attachSanToFastCandidates(fen, candidates);
  return selectAdaptiveBotMoveFromCandidates(
    fen,
    withSan.map((c) => ({
      san: c.san,
      from: c.from,
      to: c.to,
      promotion: c.promotion,
      score: c.score,
    })),
    clampedRating,
    depthReached,
    nodes
  );
}

function classifyMoveQuality(cpl: number): MoveQuality {
  if (cpl <= 18) return 'best';
  if (cpl <= 50) return 'strong';
  if (cpl <= 115) return 'inaccuracy';
  if (cpl <= 240) return 'mistake';
  return 'blunder';
}

function buildCoachTip(
  quality: MoveQuality,
  cpl: number,
  playedMove: Move,
  bestMove: Move,
  chessAfter: Chess
): string {
  const pawnsLost = (cpl / 100).toFixed(1);

  if (quality === 'best') {
    if (playedMove.captured) {
      return `Clean capture — taking on ${playedMove.to} kept full pressure.`;
    }
    if (playedMove.flags.includes('k') || playedMove.flags.includes('q')) {
      return 'Sound castling — your king is sheltered and your rook enters the game.';
    }
    if (chessAfter.inCheck()) {
      return `Sharp forcing check with ${playedMove.san}. Opponent strength ticks upward.`;
    }
    return `Accurate choice — ${playedMove.san} matches the strongest continuation.`;
  }

  if (quality === 'strong') {
    return `Solid move (${playedMove.san}). ${bestMove.san} was slightly sharper by ~${pawnsLost} pawns.`;
  }

  const opponentReplies = chessAfter.moves({ verbose: true });
  const capturesMovedPiece = opponentReplies.find((m) => m.to === playedMove.to && m.captured);
  if (capturesMovedPiece && (quality === 'mistake' || quality === 'blunder')) {
    return `Your ${PIECE_NAMES[playedMove.piece]} on ${playedMove.to} can be captured by ${capturesMovedPiece.san}. ${bestMove.san} kept it safe.`;
  }

  if (bestMove.captured && !playedMove.captured) {
    return `Missed a winning capture: ${bestMove.san} won the ${PIECE_NAMES[bestMove.captured]} on ${bestMove.to} (~${pawnsLost} pawns better).`;
  }

  if (bestMove.san.includes('#')) {
    return `Missed a forced checkmate with ${bestMove.san}. Look for forcing checks first.`;
  }

  if (bestMove.flags.includes('k') || bestMove.flags.includes('q')) {
    return `Your king needed shelter — ${bestMove.san} was stronger by ~${pawnsLost} pawns.`;
  }

  if (quality === 'inaccuracy') {
    return `Slight slip (~${pawnsLost} pawns). ${bestMove.san} kept better piece activity.`;
  }

  if (quality === 'mistake') {
    return `Conceded initiative (~${pawnsLost} pawns). ${bestMove.san} maintained a stronger structure.`;
  }

  return `Costly oversight (~${pawnsLost} pawns). ${bestMove.san} avoided tactical trouble.`;
}

/**
 * Deterministic node-budgeted player move analysis (independent of device wall-clock speed).
 */
export function analyzePlayerMove(
  fenBefore: string,
  moveFrom: string,
  moveTo: string,
  movePromotion?: PieceType,
  moveHistorySan: string[] = []
): PlayerMoveAnalysis {
  const chessBefore = new Chess(fenBefore);
  const playerColor: PieceColor = chessBefore.turn();

  const { candidates: rawCandidates } = searchRootFast({
    fen: fenBefore,
    moveHistorySan,
    targetDepth: 4,
    maxQDepth: 6,
    timeBudgetMs: 0, // Deterministic node-budgeted evaluation
    maxNodes: 36000,
    aspirationBandCp: 500,
    exactScoreTarget: { from: moveFrom, to: moveTo, promotion: movePromotion },
  });

  const candidates = attachSanToFastCandidates(fenBefore, rawCandidates);

  if (candidates.length === 0) {
    return {
      evalBeforeWhite: 0,
      evalAfterWhite: 0,
      cpl: 0,
      quality: 'best',
      bestMoveSan: '',
      bestMoveFrom: moveFrom,
      bestMoveTo: moveTo,
      coachTip: 'Position completed.',
    };
  }

  const bestCandidate = candidates[0];
  const playedCandidate = candidates.find(
    (c) => c.from === moveFrom && c.to === moveTo && c.promotion === movePromotion
  );

  const chessAfter = new Chess(fenBefore);
  const applied = chessAfter.move({
    from: moveFrom as Square,
    to: moveTo as Square,
    promotion: movePromotion,
  });

  const bestScoreForPlayer = bestCandidate.score;
  const playedScoreForPlayer = playedCandidate
    ? playedCandidate.score
    : -evaluateSideToMove(chessAfter);

  const normBest = Math.max(-1500, Math.min(1500, bestScoreForPlayer));
  const normPlayed = Math.max(-1500, Math.min(1500, playedScoreForPlayer));
  const rawCpl = Math.max(0, Math.round(normBest - normPlayed));

  const isExactBest =
    bestCandidate.from === moveFrom &&
    bestCandidate.to === moveTo &&
    bestCandidate.promotion === movePromotion;

  const cpl = isExactBest ? 0 : rawCpl;
  const quality = classifyMoveQuality(cpl);

  const evalBeforeWhite = playerColor === 'w' ? bestScoreForPlayer : -bestScoreForPlayer;
  const evalAfterWhite = playerColor === 'w' ? playedScoreForPlayer : -playedScoreForPlayer;

  const coachTip = applied
    ? buildCoachTip(quality, cpl, applied, bestCandidate.verboseMove, chessAfter)
    : 'Move recorded.';

  return {
    evalBeforeWhite,
    evalAfterWhite,
    cpl,
    quality,
    bestMoveSan: bestCandidate.san,
    bestMoveFrom: bestCandidate.from,
    bestMoveTo: bestCandidate.to,
    coachTip,
  };
}
