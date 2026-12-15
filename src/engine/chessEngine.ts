import { Chess, Move, Square } from 'chess.js';
import type {
  BotMoveComputation,
  MoveQuality,
  PieceColor,
  PieceType,
  PlayerMoveAnalysis,
  ScoredMoveDTO,
} from '../types/chess';

const MATE_SCORE = 30000;

const PIECE_VALUE_MG: Record<PieceType, number> = {
  p: 82,
  n: 337,
  b: 365,
  r: 477,
  q: 1025,
  k: 0,
};

const PIECE_VALUE_EG: Record<PieceType, number> = {
  p: 94,
  n: 281,
  b: 297,
  r: 512,
  q: 936,
  k: 0,
};

const PHASE_WEIGHT: Record<PieceType, number> = {
  p: 0,
  n: 1,
  b: 1,
  r: 2,
  q: 4,
  k: 0,
};

const PST_MG: Record<PieceType, number[]> = {
  p: [
     0,   0,   0,   0,   0,   0,   0,   0,
    98, 134,  61,  95,  68, 126,  34, -11,
    -6,   7,  26,  31,  65,  56,  25, -20,
   -14,  13,   6,  21,  23,  12,  17, -23,
   -27,  -2,  -5,  12,  17,   6,  10, -25,
   -26,  -4,  -4, -10,   3,   3,  33, -12,
   -35,  -1, -20, -23, -15,  24,  38, -22,
     0,   0,   0,   0,   0,   0,   0,   0,
  ],
  n: [
   -167, -89, -34, -49,  61, -97, -15,-107,
    -73, -41,  72,  36,  23,  62,   7, -17,
    -47,  60,  37,  65,  84, 129,  73,  44,
     -9,  17,  19,  53,  37,  69,  18,  22,
    -13,   4,  16,  13,  28,  19,  21,  -8,
    -23,  -9,  12,  10,  19,  17,  25, -16,
    -29, -53, -12,  -3,  -1,  18, -14, -19,
   -105, -21, -58, -33, -17, -28, -19, -23,
  ],
  b: [
    -29,   4, -82, -37, -25, -42,   7,  -8,
    -26,  16, -18, -13,  30,  59,  18, -47,
    -16,  37,  43,  40,  35,  50,  37,  -2,
     -4,   5,  19,  50,  37,  37,   7,  -2,
     -6,  13,  13,  26,  34,  12,  10,   4,
      0,  15,  15,  15,  14,  27,  18,  10,
      4,  15,  16,   0,   7,  21,  33,   1,
    -33,  -3, -14, -21, -13, -12, -39, -21,
  ],
  r: [
     32,  42,  32,  51,  63,   9,  31,  43,
     27,  32,  58,  62,  80,  67,  26,  44,
     -5,  19,  26,  36,  17,  45,  61,  16,
    -24, -11,   7,  26,  24,  35,  -8, -20,
    -36, -26, -12,  -1,   9,  -7,   6, -23,
    -45, -25, -16, -17,   3,   0,  -5, -33,
    -44, -16, -20,  -9,  -1,  11,  -6, -71,
    -19, -13,   1,  17,  16,   7, -37, -26,
  ],
  q: [
    -28,   0,  29,  12,  59,  44,  43,  45,
    -24, -39,  -5,   1, -16,  57,  28,  54,
    -13, -17,   7,   8,  29,  56,  47,  57,
    -27, -27, -16, -16,  -1,  17,  -2,   1,
     -9, -26,  -9, -10,  -2,  -4,   3,  -3,
    -14,   2, -11,  -2,  -5,   2,  14,   5,
    -35,  -8,  11,   2,   8,  15,  -3,   1,
     -1, -18,  -9,  10, -15, -25, -31, -50,
  ],
  k: [
    -65,  23,  16, -15, -56, -34,   2,  13,
     29,  -1, -20,  -7,  -8,  -4, -38, -29,
     -9,  24,   2, -16, -20,   6,  22, -22,
    -17, -20, -12, -27, -30, -25, -14, -36,
    -49,  -1, -27, -39, -46, -44, -33, -51,
    -14, -14, -22, -46, -44, -30, -15, -27,
      1,   7,  -8, -64, -43, -16,   9,   8,
    -15,  36,  12, -54,   8, -28,  24,  14,
  ],
};

const PST_EG: Record<PieceType, number[]> = {
  p: [
      0,   0,   0,   0,   0,   0,   0,   0,
    178, 173, 158, 134, 147, 132, 165, 187,
     94, 100,  85,  67,  56,  53,  82,  84,
     32,  24,  13,   5,  -2,   4,  17,  17,
     13,   9,  -3,  -7,  -7,  -8,   3,  -1,
      4,   7,  -6,   1,   0,  -5,  -1,  -8,
     13,   8,   8,  10,  13,   0,   2,  -7,
      0,   0,   0,   0,   0,   0,   0,   0,
  ],
  n: [
    -58, -38, -13, -28, -31, -27, -63, -99,
    -25,  -8, -25,  -2,  -9, -25, -24, -52,
    -24, -20,  10,   9,  -1,  -9, -19, -41,
    -17,   3,  22,  22,  22,  11,   8, -18,
    -18,  -6,  16,  25,  16,  17,   4, -18,
    -23,  -3,  -1,  15,  10,  -3, -20, -22,
    -42, -20, -10,  -5,  -2, -20, -23, -44,
    -29, -51, -23, -15, -22, -18, -50, -64,
  ],
  b: [
    -14, -21, -11,  -8,  -7,  -9, -17, -24,
     -8,  -4,   7, -12,  -3, -13,  -4, -14,
      2,  -8,   0,  -1,  -2,   6,   0,   4,
     -3,   9,  12,   9,  14,  10,   3,   2,
     -6,   3,  13,  19,   7,  10,  -3,  -9,
    -12,  -3,   8,  10,  13,   3,  -7, -15,
    -14, -18,  -7,  -1,   4,  -9, -15, -27,
    -23,  -9, -23,  -5,  -9, -16,  -5, -17,
  ],
  r: [
     13,  10,  18,  15,  12,  12,   8,   5,
     11,  13,  13,  11,  -3,   3,   8,   3,
      7,   7,   7,   5,   4,  -3,  -5,  -3,
      4,   3,  13,   1,   2,   1,  -1,   2,
      3,   5,   8,   4,  -5,  -6,  -8, -11,
     -4,   0,  -5,  -1,  -7, -12,  -8, -16,
     -6,  -6,   0,   2,  -9,  -9, -11,  -3,
     -9,   2,   3,  -1,  -5, -13,   4, -20,
  ],
  q: [
     -9,  22,  22,  27,  27,  19,  10,  20,
    -17,  20,  32,  41,  58,  25,  30,   0,
    -20,   6,   9,  49,  47,  35,  19,   9,
      3,  22,  24,  45,  57,  40,  57,  36,
    -18,  28,  19,  47,  31,  34,  39,  23,
    -16, -27,  15,   6,   9,  17,  10,   5,
    -22, -23, -30, -16, -16, -23, -36, -32,
    -33, -28, -22, -43,  -5, -32, -20, -41,
  ],
  k: [
    -74, -35, -18, -18, -11,  15,   4, -17,
    -12,  17,  14,  17,  17,  38,  23,  11,
     10,  17,  23,  15,  20,  45,  44,  13,
     -8,  22,  24,  27,  26,  33,  26,   3,
    -18,  -4,  21,  24,  27,  23,   9, -11,
    -19,  -3,  11,  21,  23,  16,   7,  -9,
    -27, -11,   4,  13,  14,   4,  -5, -17,
    -53, -34, -21, -11, -28, -14, -24, -43,
  ],
};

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
  if (chess.isDraw() || chess.isStalemate() || chess.isThreefoldRepetition() || chess.isInsufficientMaterial()) {
    return 0;
  }

  const board = chess.board();
  let mgWhite = 0;
  let mgBlack = 0;
  let egWhite = 0;
  let egBlack = 0;
  let gamePhase = 0;
  let whiteBishops = 0;
  let blackBishops = 0;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = board[r][c];
      if (!cell) continue;
      const type = cell.type;
      gamePhase += PHASE_WEIGHT[type];

      if (cell.color === 'w') {
        const idx = r * 8 + c;
        mgWhite += PIECE_VALUE_MG[type] + PST_MG[type][idx];
        egWhite += PIECE_VALUE_EG[type] + PST_EG[type][idx];
        if (type === 'b') whiteBishops++;
      } else {
        const flippedIdx = (7 - r) * 8 + c;
        mgBlack += PIECE_VALUE_MG[type] + PST_MG[type][flippedIdx];
        egBlack += PIECE_VALUE_EG[type] + PST_EG[type][flippedIdx];
        if (type === 'b') blackBishops++;
      }
    }
  }

  if (whiteBishops >= 2) {
    mgWhite += 30;
    egWhite += 45;
  }
  if (blackBishops >= 2) {
    mgBlack += 30;
    egBlack += 45;
  }

  const mgPhase = Math.min(24, gamePhase);
  const egPhase = 24 - mgPhase;
  const mgScore = mgWhite - mgBlack;
  const egScore = egWhite - egBlack;

  return Math.round((mgScore * mgPhase + egScore * egPhase) / 24);
}

function evaluateSideToMove(chess: Chess): number {
  const whiteScore = evaluatePositionWhite(chess);
  return chess.turn() === 'w' ? whiteScore : -whiteScore;
}

function scoreMoveOrdering(move: Move): number {
  let score = 0;
  if (move.captured) {
    score += 10 * PIECE_VALUE_MG[move.captured] - PIECE_VALUE_MG[move.piece] + 500;
  }
  if (move.promotion) {
    score += PIECE_VALUE_MG[move.promotion] + 400;
  }
  if (move.san.includes('+')) {
    score += 120;
  }
  if (move.flags.includes('k') || move.flags.includes('q')) {
    score += 75;
  }
  return score;
}

interface SearchContext {
  nodes: number;
  maxNodes: number;
  deadline: number;
  maxQDepth: number;
  aborted: boolean;
}

function quiescence(
  chess: Chess,
  alpha: number,
  beta: number,
  qDepth: number,
  ctx: SearchContext
): number {
  ctx.nodes++;
  if ((ctx.nodes & 511) === 0 && (ctx.nodes > ctx.maxNodes || Date.now() > ctx.deadline)) {
    ctx.aborted = true;
    return 0;
  }

  const standPat = evaluateSideToMove(chess);
  if (qDepth <= 0) return standPat;

  if (standPat >= beta) return beta;
  if (standPat > alpha) alpha = standPat;

  const moves = chess.moves({ verbose: true }).filter((m) => m.captured || m.promotion);
  if (moves.length === 0) return standPat;

  moves.sort((a, b) => scoreMoveOrdering(b) - scoreMoveOrdering(a));

  for (const move of moves) {
    chess.move(move);
    const score = -quiescence(chess, -beta, -alpha, qDepth - 1, ctx);
    chess.undo();
    if (ctx.aborted) return 0;

    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }

  return alpha;
}

function negamax(
  chess: Chess,
  depth: number,
  alpha: number,
  beta: number,
  plyFromRoot: number,
  ctx: SearchContext
): number {
  ctx.nodes++;
  if ((ctx.nodes & 511) === 0 && (ctx.nodes > ctx.maxNodes || Date.now() > ctx.deadline)) {
    ctx.aborted = true;
    return 0;
  }

  if (chess.isCheckmate()) {
    return -(MATE_SCORE - plyFromRoot);
  }
  if (chess.isDraw() || chess.isStalemate() || chess.isThreefoldRepetition() || chess.isInsufficientMaterial()) {
    return 0;
  }

  if (depth <= 0) {
    return ctx.maxQDepth > 0
      ? quiescence(chess, alpha, beta, ctx.maxQDepth, ctx)
      : evaluateSideToMove(chess);
  }

  const moves = chess.moves({ verbose: true });
  moves.sort((a, b) => scoreMoveOrdering(b) - scoreMoveOrdering(a));

  let bestScore = -Infinity;

  for (const move of moves) {
    chess.move(move);
    const score = -negamax(chess, depth - 1, -beta, -alpha, plyFromRoot + 1, ctx);
    chess.undo();
    if (ctx.aborted) return 0;

    if (score > bestScore) bestScore = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }

  return bestScore;
}

interface ScoredCandidate {
  move: Move;
  score: number;
}

function searchAllRootMoves(
  chess: Chess,
  targetDepth: number,
  maxQDepth: number,
  timeBudgetMs: number,
  maxNodes: number
): { candidates: ScoredCandidate[]; depthReached: number; nodes: number } {
  const legalMoves = chess.moves({ verbose: true });
  if (legalMoves.length === 0) {
    return { candidates: [], depthReached: 0, nodes: 0 };
  }

  legalMoves.sort((a, b) => scoreMoveOrdering(b) - scoreMoveOrdering(a));

  const start = Date.now();
  const ctx: SearchContext = {
    nodes: 0,
    maxNodes,
    deadline: start + timeBudgetMs,
    maxQDepth,
    aborted: false,
  };

  let completedCandidates: ScoredCandidate[] = legalMoves.map((move) => {
    chess.move(move);
    const score = -evaluateSideToMove(chess);
    chess.undo();
    return { move, score };
  });
  completedCandidates.sort((a, b) => b.score - a.score);
  let depthReached = 1;

  for (let d = 1; d <= targetDepth; d++) {
    const passResults: ScoredCandidate[] = [];
    let passAborted = false;

    const ordered = completedCandidates.map((c) => c.move);

    for (const move of ordered) {
      chess.move(move);
      const score = -negamax(chess, d - 1, -MATE_SCORE - 100, MATE_SCORE + 100, 1, ctx);
      chess.undo();

      if (ctx.aborted) {
        passAborted = true;
        break;
      }
      passResults.push({ move, score });
    }

    if (!passAborted && passResults.length === legalMoves.length) {
      passResults.sort((a, b) => b.score - a.score);
      completedCandidates = passResults;
      depthReached = d;
    } else {
      break;
    }

    if (Date.now() - start > timeBudgetMs * 0.65) break;
  }

  return {
    candidates: completedCandidates,
    depthReached,
    nodes: ctx.nodes,
  };
}

function getSearchProfileForRating(challengeRating: number) {
  const clampedRating = Math.max(550, Math.min(2400, challengeRating));
  if (clampedRating >= 1750) {
    return { targetDepth: 4, maxQDepth: 6, timeBudgetMs: 750, maxNodes: 65000 };
  }
  if (clampedRating >= 1320) {
    return { targetDepth: 3, maxQDepth: 5, timeBudgetMs: 520, maxNodes: 40000 };
  }
  if (clampedRating >= 920) {
    return { targetDepth: 2, maxQDepth: 3, timeBudgetMs: 340, maxNodes: 20000 };
  }
  if (clampedRating >= 740) {
    return { targetDepth: 2, maxQDepth: 1, timeBudgetMs: 220, maxNodes: 10000 };
  }
  return { targetDepth: 1, maxQDepth: 0, timeBudgetMs: 150, maxNodes: 4000 };
}

export function tryOpeningBookMove(
  fen: string,
  challengeRating: number,
  moveHistorySan: string[] = []
): BotMoveComputation | null {
  const chess = new Chess(fen);
  const clampedRating = Math.max(550, Math.min(2400, challengeRating));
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
 * Evaluates a partitioned subset of root moves inside a CPU worker thread.
 */
export function evaluateRootMoveSubset(
  fen: string,
  moveSubsetSans: string[],
  challengeRating: number
): { candidates: ScoredMoveDTO[]; depthReached: number; nodesSearched: number } {
  const chess = new Chess(fen);
  const subsetSet = new Set(moveSubsetSans);
  const legalMoves = chess.moves({ verbose: true }).filter((m) => subsetSet.has(m.san));
  if (legalMoves.length === 0) {
    return { candidates: [], depthReached: 0, nodesSearched: 0 };
  }

  // Respect incoming GPU/ordering order when provided, else MVV-LVA order
  const orderMap = new Map(moveSubsetSans.map((san, idx) => [san, idx]));
  legalMoves.sort((a, b) => (orderMap.get(a.san) ?? 999) - (orderMap.get(b.san) ?? 999));

  const { targetDepth, maxQDepth, timeBudgetMs, maxNodes } =
    getSearchProfileForRating(challengeRating);
  const start = Date.now();
  const ctx: SearchContext = {
    nodes: 0,
    maxNodes,
    deadline: start + timeBudgetMs,
    maxQDepth,
    aborted: false,
  };

  let completedCandidates: ScoredCandidate[] = legalMoves.map((move) => {
    chess.move(move);
    const score = -evaluateSideToMove(chess);
    chess.undo();
    return { move, score };
  });
  completedCandidates.sort((a, b) => b.score - a.score);
  let depthReached = 1;

  for (let d = 1; d <= targetDepth; d++) {
    const passResults: ScoredCandidate[] = [];
    let passAborted = false;
    const ordered = completedCandidates.map((c) => c.move);

    for (const move of ordered) {
      chess.move(move);
      const score = -negamax(chess, d - 1, -MATE_SCORE - 100, MATE_SCORE + 100, 1, ctx);
      chess.undo();

      if (ctx.aborted) {
        passAborted = true;
        break;
      }
      passResults.push({ move, score });
    }

    if (!passAborted && passResults.length === legalMoves.length) {
      passResults.sort((a, b) => b.score - a.score);
      completedCandidates = passResults;
      depthReached = d;
    } else {
      break;
    }

    if (Date.now() - start > timeBudgetMs * 0.65) break;
  }

  return {
    candidates: completedCandidates.map((c) => ({
      san: c.move.san,
      from: c.move.from,
      to: c.move.to,
      promotion: c.move.promotion as PieceType | undefined,
      score: c.score,
    })),
    depthReached,
    nodesSearched: ctx.nodes,
  };
}

/**
 * Applies continuous adaptive softmax move selection across merged scored candidates.
 */
export function selectAdaptiveBotMoveFromCandidates(
  fen: string,
  allCandidates: ScoredMoveDTO[],
  challengeRating: number,
  depthReached: number,
  totalNodes: number
): BotMoveComputation {
  const chess = new Chess(fen);
  const clampedRating = Math.max(550, Math.min(2400, challengeRating));
  const candidates = [...allCandidates].sort((a, b) => b.score - a.score);

  if (candidates.length === 0) {
    throw new Error('No legal moves available for opponent.');
  }

  const bestCandidate = candidates[0];
  if (bestCandidate.score >= MATE_SCORE - 4 && (clampedRating >= 780 || Math.random() < 0.7)) {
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

  const temperature = Math.max(5, 240 * Math.exp(-(clampedRating - 600) / 410));
  const maxAllowedDropCp = Math.max(25, Math.round(520 * Math.exp(-(clampedRating - 600) / 520)));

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

  const chess = new Chess(fen);
  const { targetDepth, maxQDepth, timeBudgetMs, maxNodes } =
    getSearchProfileForRating(challengeRating);

  const { candidates, depthReached, nodes } = searchAllRootMoves(
    chess,
    targetDepth,
    maxQDepth,
    timeBudgetMs,
    maxNodes
  );

  return selectAdaptiveBotMoveFromCandidates(
    fen,
    candidates.map((c) => ({
      san: c.move.san,
      from: c.move.from,
      to: c.move.to,
      promotion: c.move.promotion as PieceType | undefined,
      score: c.score,
    })),
    challengeRating,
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

export function analyzePlayerMove(
  fenBefore: string,
  moveFrom: string,
  moveTo: string,
  movePromotion?: PieceType
): PlayerMoveAnalysis {
  const chessBefore = new Chess(fenBefore);
  const playerColor: PieceColor = chessBefore.turn();

  const { candidates } = searchAllRootMoves(chessBefore, 2, 4, 240, 18000);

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
    (c) =>
      c.move.from === moveFrom &&
      c.move.to === moveTo &&
      (!movePromotion || c.move.promotion === movePromotion)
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
    bestCandidate.move.from === moveFrom &&
    bestCandidate.move.to === moveTo &&
    (!movePromotion || bestCandidate.move.promotion === movePromotion);

  const cpl = isExactBest ? 0 : rawCpl;
  const quality = classifyMoveQuality(cpl);

  const evalBeforeWhite = playerColor === 'w' ? bestScoreForPlayer : -bestScoreForPlayer;
  const evalAfterWhite = playerColor === 'w' ? playedScoreForPlayer : -playedScoreForPlayer;

  const coachTip = applied
    ? buildCoachTip(quality, cpl, applied, bestCandidate.move, chessAfter)
    : 'Move recorded.';

  return {
    evalBeforeWhite,
    evalAfterWhite,
    cpl,
    quality,
    bestMoveSan: bestCandidate.move.san,
    bestMoveFrom: bestCandidate.move.from,
    bestMoveTo: bestCandidate.move.to,
    coachTip,
  };
}
