import { Chess, Move } from 'chess.js';
import type { PieceColor, PieceType } from '../types/chess';

export const FAST_MATE_SCORE = 30000;
const MAX_PLY = 64;
const TT_SIZE = 1 << 16; // 65,536 entries
const TT_MASK = TT_SIZE - 1;

const TT_NONE = 0;
const TT_EXACT = 1;
const TT_LOWER = 2;
const TT_UPPER = 3;

// Piece codes: 0 empty, +1..+6 White P,N,B,R,Q,K, -1..-6 Black p,n,b,r,q,k
const EMPTY = 0;
const PAWN = 1;
const KNIGHT = 2;
const BISHOP = 3;
const ROOK = 4;
const QUEEN = 5;
const KING = 6;

const CODE_TO_TYPE: Record<number, PieceType> = {
  [PAWN]: 'p',
  [KNIGHT]: 'n',
  [BISHOP]: 'b',
  [ROOK]: 'r',
  [QUEEN]: 'q',
  [KING]: 'k',
};

const TYPE_TO_CODE: Record<PieceType, number> = {
  p: PAWN,
  n: KNIGHT,
  b: BISHOP,
  r: ROOK,
  q: QUEEN,
  k: KING,
};

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS_DESC = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;

// PeSTO midgame & endgame piece values + square tables (indexed 0=a8 .. 63=h1)
export const PESTO_MG_VAL = [0, 82, 337, 365, 477, 1025, 0] as const;
export const PESTO_EG_VAL = [0, 94, 281, 297, 512, 936, 0] as const;
const PHASE_WEIGHTS = [0, 0, 1, 1, 2, 4, 0] as const;

const PST_MG: readonly Int16Array[] = [
  new Int16Array(64),
  new Int16Array([
     0,   0,   0,   0,   0,   0,   0,   0,
    98, 134,  61,  95,  68, 126,  34, -11,
    -6,   7,  26,  31,  65,  56,  25, -20,
   -14,  13,   6,  21,  23,  12,  17, -23,
   -27,  -2,  -5,  12,  17,   6,  10, -25,
   -26,  -4,  -4, -10,   3,   3,  33, -12,
   -35,  -1, -20, -23, -15,  24,  38, -22,
     0,   0,   0,   0,   0,   0,   0,   0,
  ]),
  new Int16Array([
   -167, -89, -34, -49,  61, -97, -15,-107,
    -73, -41,  72,  36,  23,  62,   7, -17,
    -47,  60,  37,  65,  84, 129,  73,  44,
     -9,  17,  19,  53,  37,  69,  18,  22,
    -13,   4,  16,  13,  28,  19,  21,  -8,
    -23,  -9,  12,  10,  19,  17,  25, -16,
    -29, -53, -12,  -3,  -1,  18, -14, -19,
   -105, -21, -58, -33, -17, -28, -19, -23,
  ]),
  new Int16Array([
    -29,   4, -82, -37, -25, -42,   7,  -8,
    -26,  16, -18, -13,  30,  59,  18, -47,
    -16,  37,  43,  40,  35,  50,  37,  -2,
     -4,   5,  19,  50,  37,  37,   7,  -2,
     -6,  13,  13,  26,  34,  12,  10,   4,
      0,  15,  15,  15,  14,  27,  18,  10,
      4,  15,  16,   0,   7,  21,  33,   1,
    -33,  -3, -14, -21, -13, -12, -39, -21,
  ]),
  new Int16Array([
     32,  42,  32,  51,  63,   9,  31,  43,
     27,  32,  58,  62,  80,  67,  26,  44,
     -5,  19,  26,  36,  17,  45,  61,  16,
    -24, -11,   7,  26,  24,  35,  -8, -20,
    -36, -26, -12,  -1,   9,  -7,   6, -23,
    -45, -25, -16, -17,   3,   0,  -5, -33,
    -44, -16, -20,  -9,  -1,  11,  -6, -71,
    -19, -13,   1,  17,  16,   7, -37, -26,
  ]),
  new Int16Array([
    -28,   0,  29,  12,  59,  44,  43,  45,
    -24, -39,  -5,   1, -16,  57,  28,  54,
    -13, -17,   7,   8,  29,  56,  47,  57,
    -27, -27, -16, -16,  -1,  17,  -2,   1,
     -9, -26,  -9, -10,  -2,  -4,   3,  -3,
    -14,   2, -11,  -2,  -5,   2,  14,   5,
    -35,  -8,  11,   2,   8,  15,  -3,   1,
     -1, -18,  -9,  10, -15, -25, -31, -50,
  ]),
  new Int16Array([
    -65,  23,  16, -15, -56, -34,   2,  13,
     29,  -1, -20,  -7,  -8,  -4, -38, -29,
     -9,  24,   2, -16, -20,   6,  22, -22,
    -17, -20, -12, -27, -30, -25, -14, -36,
    -49,  -1, -27, -39, -46, -44, -33, -51,
    -14, -14, -22, -46, -44, -30, -15, -27,
      1,   7,  -8, -64, -43, -16,   9,   8,
    -15,  36,  12, -54,   8, -28,  24,  14,
  ]),
];

const PST_EG: readonly Int16Array[] = [
  new Int16Array(64),
  new Int16Array([
      0,   0,   0,   0,   0,   0,   0,   0,
    178, 173, 158, 134, 147, 132, 165, 187,
     94, 100,  85,  67,  56,  53,  82,  84,
     32,  24,  13,   5,  -2,   4,  17,  17,
     13,   9,  -3,  -7,  -7,  -8,   3,  -1,
      4,   7,  -6,   1,   0,  -5,  -1,  -8,
     13,   8,   8,  10,  13,   0,   2,  -7,
      0,   0,   0,   0,   0,   0,   0,   0,
  ]),
  new Int16Array([
    -58, -38, -13, -28, -31, -27, -63, -99,
    -25,  -8, -25,  -2,  -9, -25, -24, -52,
    -24, -20,  10,   9,  -1,  -9, -19, -41,
    -17,   3,  22,  22,  22,  11,   8, -18,
    -18,  -6,  16,  25,  16,  17,   4, -18,
    -23,  -3,  -1,  15,  10,  -3, -20, -22,
    -42, -20, -10,  -5,  -2, -20, -23, -44,
    -29, -51, -23, -15, -22, -18, -50, -64,
  ]),
  new Int16Array([
    -14, -21, -11,  -8,  -7,  -9, -17, -24,
     -8,  -4,   7, -12,  -3, -13,  -4, -14,
      2,  -8,   0,  -1,  -2,   6,   0,   4,
     -3,   9,  12,   9,  14,  10,   3,   2,
     -6,   3,  13,  19,   7,  10,  -3,  -9,
    -12,  -3,   8,  10,  13,   3,  -7, -15,
    -14, -18,  -7,  -1,   4,  -9, -15, -27,
    -23,  -9, -23,  -5,  -9, -16,  -5, -17,
  ]),
  new Int16Array([
     13,  10,  18,  15,  12,  12,   8,   5,
     11,  13,  13,  11,  -3,   3,   8,   3,
      7,   7,   7,   5,   4,  -3,  -5,  -3,
      4,   3,  13,   1,   2,   1,  -1,   2,
      3,   5,   8,   4,  -5,  -6,  -8, -11,
     -4,   0,  -5,  -1,  -7, -12,  -8, -16,
     -6,  -6,   0,   2,  -9,  -9, -11,  -3,
     -9,   2,   3,  -1,  -5, -13,   4, -20,
  ]),
  new Int16Array([
     -9,  22,  22,  27,  27,  19,  10,  20,
    -17,  20,  32,  41,  58,  25,  30,   0,
    -20,   6,   9,  49,  47,  35,  19,   9,
      3,  22,  24,  45,  57,  40,  57,  36,
    -18,  28,  19,  47,  31,  34,  39,  23,
    -16, -27,  15,   6,   9,  17,  10,   5,
    -22, -23, -30, -16, -16, -23, -36, -32,
    -33, -28, -22, -43,  -5, -32, -20, -41,
  ]),
  new Int16Array([
    -74, -35, -18, -18, -11,  15,   4, -17,
    -12,  17,  14,  17,  17,  38,  23,  11,
     10,  17,  23,  15,  20,  45,  44,  13,
     -8,  22,  24,  27,  26,  33,  26,   3,
    -18,  -4,  21,  24,  27,  23,   9, -11,
    -19,  -3,  11,  21,  23,  16,   7,  -9,
    -27, -11,   4,  13,  14,   4,  -5, -17,
    -53, -34, -21, -11, -28, -14, -24, -43,
  ]),
];

// Castling flags
const CASTLE_WK = 1;
const CASTLE_WQ = 2;
const CASTLE_BK = 4;
const CASTLE_BQ = 8;

const CASTLE_MASK = new Uint8Array(128).fill(15);
CASTLE_MASK[0x00] &= ~CASTLE_BQ; // a8
CASTLE_MASK[0x04] &= ~(CASTLE_BK | CASTLE_BQ); // e8
CASTLE_MASK[0x07] &= ~CASTLE_BK; // h8
CASTLE_MASK[0x70] &= ~CASTLE_WQ; // a1
CASTLE_MASK[0x74] &= ~(CASTLE_WK | CASTLE_WQ); // e1
CASTLE_MASK[0x77] &= ~CASTLE_WK; // h1

// Move deltas in 0x88 coordinates (rank 0 = rank 8, rank 7 = rank 1)
const KNIGHT_OFFSETS = [-33, -31, -18, -14, 14, 18, 31, 33] as const;
const KING_OFFSETS = [-17, -16, -15, -1, 1, 15, 16, 17] as const;
const BISHOP_OFFSETS = [-17, -15, 15, 17] as const;
const ROOK_OFFSETS = [-16, -1, 1, 16] as const;

// Move bit-packing helpers
const FLAG_CAPTURE = 1 << 20;
const FLAG_EP = 1 << 21;
const FLAG_CASTLE = 1 << 22;
const FLAG_PAWN_DOUBLE = 1 << 23;

function encodeMove(
  from: number,
  to: number,
  promo = 0,
  capturedAbs = 0,
  flags = 0
): number {
  return from | (to << 7) | (promo << 14) | (capturedAbs << 17) | flags;
}

export function moveFromSq(m: number): number {
  return m & 0x7f;
}
export function moveToSq(m: number): number {
  return (m >> 7) & 0x7f;
}
export function movePromo(m: number): number {
  return (m >> 14) & 0x7;
}
export function moveCaptured(m: number): number {
  return (m >> 17) & 0x7;
}

export function sqToAlg(sq: number): string {
  return `${FILES[sq & 7]}${RANKS_DESC[sq >> 4]}`;
}

export function algToSq(alg: string): number {
  const file = alg.charCodeAt(0) - 97;
  const rank = 8 - Number(alg[1]);
  return (rank << 4) | file;
}

// Deterministic Zobrist keys (dual 32-bit for collision resistance without BigInt allocations)
const ZOBRIST_PIECE_HI = new Uint32Array(13 * 64);
const ZOBRIST_PIECE_LO = new Uint32Array(13 * 64);
const ZOBRIST_CASTLE_HI = new Uint32Array(16);
const ZOBRIST_CASTLE_LO = new Uint32Array(16);
const ZOBRIST_EP_HI = new Uint32Array(8);
const ZOBRIST_EP_LO = new Uint32Array(8);
let ZOBRIST_SIDE_HI = 0;
let ZOBRIST_SIDE_LO = 0;

(function initZobrist() {
  let seed = 0x9e3779b9;
  const nextU32 = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
  for (let i = 0; i < ZOBRIST_PIECE_HI.length; i++) {
    ZOBRIST_PIECE_HI[i] = nextU32();
    ZOBRIST_PIECE_LO[i] = nextU32();
  }
  for (let i = 0; i < 16; i++) {
    ZOBRIST_CASTLE_HI[i] = nextU32();
    ZOBRIST_CASTLE_LO[i] = nextU32();
  }
  for (let i = 0; i < 8; i++) {
    ZOBRIST_EP_HI[i] = nextU32();
    ZOBRIST_EP_LO[i] = nextU32();
  }
  ZOBRIST_SIDE_HI = nextU32();
  ZOBRIST_SIDE_LO = nextU32();
})();

function pieceZobristIndex(piece: number): number {
  // Map -6..-1 -> 0..5, +1..+6 -> 6..11
  return piece > 0 ? 5 + piece : 6 + piece;
}

export interface FastBoard {
  board: Int8Array;
  side: 1 | -1;
  castling: number;
  epSq: number; // -1 if none
  halfmove: number;
  wKingSq: number;
  bKingSq: number;
  hashHi: number;
  hashLo: number;
  // History stack for repetition detection
  repHi: Uint32Array;
  repLo: Uint32Array;
  repLen: number;
}

const MAX_REP_HISTORY = 512;

function computePositionHash(pos: FastBoard): void {
  let hi = 0;
  let lo = 0;
  for (let r = 0; r < 8; r++) {
    const rowBase = r << 4;
    for (let c = 0; c < 8; c++) {
      const p = pos.board[rowBase | c];
      if (p === EMPTY) continue;
      const zIdx = pieceZobristIndex(p) * 64 + ((r << 3) | c);
      hi = (hi ^ ZOBRIST_PIECE_HI[zIdx]) >>> 0;
      lo = (lo ^ ZOBRIST_PIECE_LO[zIdx]) >>> 0;
    }
  }
  hi = (hi ^ ZOBRIST_CASTLE_HI[pos.castling]) >>> 0;
  lo = (lo ^ ZOBRIST_CASTLE_LO[pos.castling]) >>> 0;
  if (pos.epSq !== -1) {
    const f = pos.epSq & 7;
    hi = (hi ^ ZOBRIST_EP_HI[f]) >>> 0;
    lo = (lo ^ ZOBRIST_EP_LO[f]) >>> 0;
  }
  if (pos.side === -1) {
    hi = (hi ^ ZOBRIST_SIDE_HI) >>> 0;
    lo = (lo ^ ZOBRIST_SIDE_LO) >>> 0;
  }
  pos.hashHi = hi;
  pos.hashLo = lo;
}

export function parseFenToFastBoard(fen: string): FastBoard {
  const parts = fen.trim().split(/\s+/);
  const boardStr = parts[0] || '';
  const turnStr = parts[1] || 'w';
  const castleStr = parts[2] || '-';
  const epStr = parts[3] || '-';
  const halfmove = parts[4] ? Number.parseInt(parts[4], 10) || 0 : 0;

  const board = new Int8Array(128);
  let r = 0;
  let c = 0;
  let wKingSq = 0x74;
  let bKingSq = 0x04;

  for (let i = 0; i < boardStr.length; i++) {
    const ch = boardStr[i];
    if (ch === '/') {
      r++;
      c = 0;
    } else if (ch >= '1' && ch <= '8') {
      c += ch.charCodeAt(0) - 48;
    } else {
      const lower = ch.toLowerCase() as PieceType;
      const code = TYPE_TO_CODE[lower] || 0;
      if (code > 0) {
        const isWhite = ch !== lower;
        const sq = (r << 4) | c;
        board[sq] = isWhite ? code : -code;
        if (code === KING) {
          if (isWhite) wKingSq = sq;
          else bKingSq = sq;
        }
      }
      c++;
    }
  }

  let castling = 0;
  if (castleStr.includes('K')) castling |= CASTLE_WK;
  if (castleStr.includes('Q')) castling |= CASTLE_WQ;
  if (castleStr.includes('k')) castling |= CASTLE_BK;
  if (castleStr.includes('q')) castling |= CASTLE_BQ;

  const epSq = epStr !== '-' && epStr.length === 2 ? algToSq(epStr) : -1;
  const side: 1 | -1 = turnStr === 'b' ? -1 : 1;

  const pos: FastBoard = {
    board,
    side,
    castling,
    epSq,
    halfmove,
    wKingSq,
    bKingSq,
    hashHi: 0,
    hashLo: 0,
    repHi: new Uint32Array(MAX_REP_HISTORY),
    repLo: new Uint32Array(MAX_REP_HISTORY),
    repLen: 0,
  };
  computePositionHash(pos);
  pos.repHi[0] = pos.hashHi;
  pos.repLo[0] = pos.hashLo;
  pos.repLen = 1;
  return pos;
}

/**
 * Builds a FastBoard from the current FEN and seeds Zobrist repetition history
 * from the match's SAN move list so search detects 3-fold repetitions accurately.
 */
export function buildFastBoardWithHistory(fen: string, moveHistorySan: string[] = []): FastBoard {
  if (moveHistorySan.length === 0) {
    return parseFenToFastBoard(fen);
  }
  try {
    const replay = new Chess();
    const pos = parseFenToFastBoard(replay.fen());
    for (const san of moveHistorySan) {
      const m = replay.move(san);
      if (!m) {
        return parseFenToFastBoard(fen);
      }
      const fromSq = algToSq(m.from);
      const toSq = algToSq(m.to);
      const promo = m.promotion ? TYPE_TO_CODE[m.promotion as PieceType] : 0;
      const legal = generateLegalMoves(pos);
      let matched = 0;
      for (let i = 0; i < legal.length; i++) {
        const lm = legal[i];
        if (moveFromSq(lm) === fromSq && moveToSq(lm) === toSq && movePromo(lm) === promo) {
          matched = lm;
          break;
        }
      }
      if (!matched) {
        return parseFenToFastBoard(fen);
      }
      makeMoveSimple(pos, matched);
    }
    // Verify FEN placement/turn alignment matches
    const target = parseFenToFastBoard(fen);
    if (pos.side === target.side && pos.wKingSq === target.wKingSq && pos.bKingSq === target.bKingSq) {
      return pos;
    }
    return target;
  } catch {
    return parseFenToFastBoard(fen);
  }
}

export function isSquareAttacked(pos: FastBoard, sq: number, bySide: 1 | -1): boolean {
  const b = pos.board;

  // 1. Pawns
  if (bySide === 1) {
    const s1 = sq + 15;
    const s2 = sq + 17;
    if ((s1 & 0x88) === 0 && b[s1] === PAWN) return true;
    if ((s2 & 0x88) === 0 && b[s2] === PAWN) return true;
  } else {
    const s1 = sq - 15;
    const s2 = sq - 17;
    if ((s1 & 0x88) === 0 && b[s1] === -PAWN) return true;
    if ((s2 & 0x88) === 0 && b[s2] === -PAWN) return true;
  }

  // 2. Knights
  const enemyKnight = bySide * KNIGHT;
  for (let i = 0; i < 8; i++) {
    const t = sq + KNIGHT_OFFSETS[i];
    if ((t & 0x88) === 0 && b[t] === enemyKnight) return true;
  }

  // 3. Kings
  const enemyKing = bySide * KING;
  for (let i = 0; i < 8; i++) {
    const t = sq + KING_OFFSETS[i];
    if ((t & 0x88) === 0 && b[t] === enemyKing) return true;
  }

  // 4. Diagonal sliders (Bishop, Queen)
  const enemyBishop = bySide * BISHOP;
  const enemyQueen = bySide * QUEEN;
  for (let d = 0; d < 4; d++) {
    const delta = BISHOP_OFFSETS[d];
    let t = sq + delta;
    while ((t & 0x88) === 0) {
      const p = b[t];
      if (p !== EMPTY) {
        if (p === enemyBishop || p === enemyQueen) return true;
        break;
      }
      t += delta;
    }
  }

  // 5. Orthogonal sliders (Rook, Queen)
  const enemyRook = bySide * ROOK;
  for (let d = 0; d < 4; d++) {
    const delta = ROOK_OFFSETS[d];
    let t = sq + delta;
    while ((t & 0x88) === 0) {
      const p = b[t];
      if (p !== EMPTY) {
        if (p === enemyRook || p === enemyQueen) return true;
        break;
      }
      t += delta;
    }
  }

  return false;
}

export function isInCheck(pos: FastBoard, side: 1 | -1 = pos.side): boolean {
  const kSq = side === 1 ? pos.wKingSq : pos.bKingSq;
  return isSquareAttacked(pos, kSq, (side === 1 ? -1 : 1) as 1 | -1);
}

interface UndoSlot {
  captured: number;
  castling: number;
  epSq: number;
  halfmove: number;
  wKingSq: number;
  bKingSq: number;
  hashHi: number;
  hashLo: number;
}

function togglePieceHash(pos: FastBoard, sq: number, piece: number): void {
  const sq64 = ((sq >> 4) << 3) | (sq & 7);
  const idx = pieceZobristIndex(piece) * 64 + sq64;
  pos.hashHi = (pos.hashHi ^ ZOBRIST_PIECE_HI[idx]) >>> 0;
  pos.hashLo = (pos.hashLo ^ ZOBRIST_PIECE_LO[idx]) >>> 0;
}

export function makeMove(pos: FastBoard, move: number, undo: UndoSlot): void {
  const from = moveFromSq(move);
  const to = moveToSq(move);
  const promo = movePromo(move);
  const b = pos.board;
  const piece = b[from];
  const absPiece = piece > 0 ? piece : -piece;
  const side = pos.side;

  undo.captured = b[to];
  undo.castling = pos.castling;
  undo.epSq = pos.epSq;
  undo.halfmove = pos.halfmove;
  undo.wKingSq = pos.wKingSq;
  undo.bKingSq = pos.bKingSq;
  undo.hashHi = pos.hashHi;
  undo.hashLo = pos.hashLo;

  // Clear old EP hash
  if (pos.epSq !== -1) {
    const f = pos.epSq & 7;
    pos.hashHi = (pos.hashHi ^ ZOBRIST_EP_HI[f]) >>> 0;
    pos.hashLo = (pos.hashLo ^ ZOBRIST_EP_LO[f]) >>> 0;
  }
  // Clear old castling hash
  pos.hashHi = (pos.hashHi ^ ZOBRIST_CASTLE_HI[pos.castling]) >>> 0;
  pos.hashLo = (pos.hashLo ^ ZOBRIST_CASTLE_LO[pos.castling]) >>> 0;

  // Remove moving piece from origin
  togglePieceHash(pos, from, piece);
  b[from] = EMPTY;

  // Handle capture
  if ((move & FLAG_EP) !== 0) {
    const capSq = side === 1 ? to + 16 : to - 16;
    const capPawn = b[capSq];
    undo.captured = capPawn;
    togglePieceHash(pos, capSq, capPawn);
    b[capSq] = EMPTY;
  } else if (undo.captured !== EMPTY) {
    togglePieceHash(pos, to, undo.captured);
  }

  // Place moving or promoted piece on destination
  const placedPiece = promo > 0 ? side * promo : piece;
  b[to] = placedPiece;
  togglePieceHash(pos, to, placedPiece);

  // Update king square & castling rook
  if (absPiece === KING) {
    if (side === 1) pos.wKingSq = to;
    else pos.bKingSq = to;

    if ((move & FLAG_CASTLE) !== 0) {
      let rookFrom = 0;
      let rookTo = 0;
      if (to === 0x76) {
        rookFrom = 0x77;
        rookTo = 0x75;
      } else if (to === 0x72) {
        rookFrom = 0x70;
        rookTo = 0x73;
      } else if (to === 0x06) {
        rookFrom = 0x07;
        rookTo = 0x05;
      } else {
        rookFrom = 0x00;
        rookTo = 0x03;
      }
      const rook = b[rookFrom];
      togglePieceHash(pos, rookFrom, rook);
      b[rookFrom] = EMPTY;
      b[rookTo] = rook;
      togglePieceHash(pos, rookTo, rook);
    }
  }

  // Update castling rights & halfmove & en-passant
  pos.castling &= CASTLE_MASK[from] & CASTLE_MASK[to];
  pos.hashHi = (pos.hashHi ^ ZOBRIST_CASTLE_HI[pos.castling]) >>> 0;
  pos.hashLo = (pos.hashLo ^ ZOBRIST_CASTLE_LO[pos.castling]) >>> 0;

  if ((move & FLAG_PAWN_DOUBLE) !== 0) {
    pos.epSq = side === 1 ? from - 16 : from + 16;
    const f = pos.epSq & 7;
    pos.hashHi = (pos.hashHi ^ ZOBRIST_EP_HI[f]) >>> 0;
    pos.hashLo = (pos.hashLo ^ ZOBRIST_EP_LO[f]) >>> 0;
  } else {
    pos.epSq = -1;
  }

  pos.halfmove = absPiece === PAWN || (move & (FLAG_CAPTURE | FLAG_EP)) !== 0 ? 0 : pos.halfmove + 1;
  pos.side = (side === 1 ? -1 : 1) as 1 | -1;
  pos.hashHi = (pos.hashHi ^ ZOBRIST_SIDE_HI) >>> 0;
  pos.hashLo = (pos.hashLo ^ ZOBRIST_SIDE_LO) >>> 0;

  if (pos.repLen < MAX_REP_HISTORY) {
    pos.repHi[pos.repLen] = pos.hashHi;
    pos.repLo[pos.repLen] = pos.hashLo;
    pos.repLen++;
  }
}

export function unmakeMove(pos: FastBoard, move: number, undo: UndoSlot): void {
  const from = moveFromSq(move);
  const to = moveToSq(move);
  const promo = movePromo(move);
  const b = pos.board;
  const prevSide = (pos.side === 1 ? -1 : 1) as 1 | -1;

  if (pos.repLen > 0) pos.repLen--;

  const movedPiece = promo > 0 ? prevSide * PAWN : b[to];
  b[from] = movedPiece;

  if ((move & FLAG_EP) !== 0) {
    b[to] = EMPTY;
    const capSq = prevSide === 1 ? to + 16 : to - 16;
    b[capSq] = undo.captured;
  } else {
    b[to] = undo.captured;
  }

  if ((move & FLAG_CASTLE) !== 0) {
    let rookFrom = 0;
    let rookTo = 0;
    if (to === 0x76) {
      rookFrom = 0x77;
      rookTo = 0x75;
    } else if (to === 0x72) {
      rookFrom = 0x70;
      rookTo = 0x73;
    } else if (to === 0x06) {
      rookFrom = 0x07;
      rookTo = 0x05;
    } else {
      rookFrom = 0x00;
      rookTo = 0x03;
    }
    b[rookFrom] = b[rookTo];
    b[rookTo] = EMPTY;
  }

  pos.side = prevSide;
  pos.castling = undo.castling;
  pos.epSq = undo.epSq;
  pos.halfmove = undo.halfmove;
  pos.wKingSq = undo.wKingSq;
  pos.bKingSq = undo.bKingSq;
  pos.hashHi = undo.hashHi;
  pos.hashLo = undo.hashLo;
}

const SCRATCH_UNDO: UndoSlot = {
  captured: 0,
  castling: 0,
  epSq: -1,
  halfmove: 0,
  wKingSq: 0,
  bKingSq: 0,
  hashHi: 0,
  hashLo: 0,
};

function makeMoveSimple(pos: FastBoard, move: number): void {
  makeMove(pos, move, SCRATCH_UNDO);
}

// Pre-allocated move buffers per search ply to avoid heap allocations during recursion
const MOVE_LISTS: Int32Array[] = Array.from({ length: MAX_PLY + 4 }, () => new Int32Array(256));
const MOVE_SCORES: Int32Array[] = Array.from({ length: MAX_PLY + 4 }, () => new Int32Array(256));
export const UNDO_STACK: UndoSlot[] = Array.from({ length: MAX_PLY + 4 }, () => ({
  captured: 0,
  castling: 0,
  epSq: -1,
  halfmove: 0,
  wKingSq: 0,
  bKingSq: 0,
  hashHi: 0,
  hashLo: 0,
}));

function generatePseudoMoves(pos: FastBoard, out: Int32Array, capturesOnly: boolean): number {
  const b = pos.board;
  const side = pos.side;
  let count = 0;

  for (let r = 0; r < 8; r++) {
    const rowBase = r << 4;
    for (let c = 0; c < 8; c++) {
      const sq = rowBase | c;
      const p = b[sq];
      if (p === EMPTY || (side === 1 ? p < 0 : p > 0)) continue;

      const absP = p > 0 ? p : -p;

      if (absP === PAWN) {
        const forward = side === 1 ? -16 : 16;
        const promoRank = side === 1 ? 0 : 7;
        const startRank = side === 1 ? 6 : 1;

        // Forward pushes
        const one = sq + forward;
        if ((one & 0x88) === 0 && b[one] === EMPTY) {
          if ((one >> 4) === promoRank) {
            out[count++] = encodeMove(sq, one, QUEEN);
            if (!capturesOnly) {
              out[count++] = encodeMove(sq, one, ROOK);
              out[count++] = encodeMove(sq, one, BISHOP);
              out[count++] = encodeMove(sq, one, KNIGHT);
            }
          } else if (!capturesOnly) {
            out[count++] = encodeMove(sq, one);
            if (r === startRank) {
              const two = one + forward;
              if (b[two] === EMPTY) {
                out[count++] = encodeMove(sq, two, 0, 0, FLAG_PAWN_DOUBLE);
              }
            }
          }
        }

        // Captures + En Passant
        for (let capDir = -1; capDir <= 1; capDir += 2) {
          const to = sq + forward + capDir;
          if ((to & 0x88) !== 0) continue;
          const target = b[to];
          if (target !== EMPTY && (side === 1 ? target < 0 : target > 0)) {
            const capAbs = target > 0 ? target : -target;
            if ((to >> 4) === promoRank) {
              out[count++] = encodeMove(sq, to, QUEEN, capAbs, FLAG_CAPTURE);
              out[count++] = encodeMove(sq, to, ROOK, capAbs, FLAG_CAPTURE);
              out[count++] = encodeMove(sq, to, BISHOP, capAbs, FLAG_CAPTURE);
              out[count++] = encodeMove(sq, to, KNIGHT, capAbs, FLAG_CAPTURE);
            } else {
              out[count++] = encodeMove(sq, to, 0, capAbs, FLAG_CAPTURE);
            }
          } else if (to === pos.epSq) {
            out[count++] = encodeMove(sq, to, 0, PAWN, FLAG_CAPTURE | FLAG_EP);
          }
        }
        continue;
      }

      if (absP === KNIGHT) {
        for (let i = 0; i < 8; i++) {
          const to = sq + KNIGHT_OFFSETS[i];
          if ((to & 0x88) !== 0) continue;
          const target = b[to];
          if (target === EMPTY) {
            if (!capturesOnly) out[count++] = encodeMove(sq, to);
          } else if (side === 1 ? target < 0 : target > 0) {
            const capAbs = target > 0 ? target : -target;
            out[count++] = encodeMove(sq, to, 0, capAbs, FLAG_CAPTURE);
          }
        }
        continue;
      }

      if (absP === KING) {
        for (let i = 0; i < 8; i++) {
          const to = sq + KING_OFFSETS[i];
          if ((to & 0x88) !== 0) continue;
          const target = b[to];
          if (target === EMPTY) {
            if (!capturesOnly) out[count++] = encodeMove(sq, to);
          } else if (side === 1 ? target < 0 : target > 0) {
            const capAbs = target > 0 ? target : -target;
            out[count++] = encodeMove(sq, to, 0, capAbs, FLAG_CAPTURE);
          }
        }

        if (!capturesOnly) {
          const enemy = (side === 1 ? -1 : 1) as 1 | -1;
          if (side === 1 && sq === 0x74) {
            if (
              (pos.castling & CASTLE_WK) !== 0 &&
              b[0x75] === EMPTY &&
              b[0x76] === EMPTY &&
              b[0x77] === ROOK &&
              !isSquareAttacked(pos, 0x74, enemy) &&
              !isSquareAttacked(pos, 0x75, enemy) &&
              !isSquareAttacked(pos, 0x76, enemy)
            ) {
              out[count++] = encodeMove(0x74, 0x76, 0, 0, FLAG_CASTLE);
            }
            if (
              (pos.castling & CASTLE_WQ) !== 0 &&
              b[0x73] === EMPTY &&
              b[0x72] === EMPTY &&
              b[0x71] === EMPTY &&
              b[0x70] === ROOK &&
              !isSquareAttacked(pos, 0x74, enemy) &&
              !isSquareAttacked(pos, 0x73, enemy) &&
              !isSquareAttacked(pos, 0x72, enemy)
            ) {
              out[count++] = encodeMove(0x74, 0x72, 0, 0, FLAG_CASTLE);
            }
          } else if (side === -1 && sq === 0x04) {
            if (
              (pos.castling & CASTLE_BK) !== 0 &&
              b[0x05] === EMPTY &&
              b[0x06] === EMPTY &&
              b[0x07] === -ROOK &&
              !isSquareAttacked(pos, 0x04, enemy) &&
              !isSquareAttacked(pos, 0x05, enemy) &&
              !isSquareAttacked(pos, 0x06, enemy)
            ) {
              out[count++] = encodeMove(0x04, 0x06, 0, 0, FLAG_CASTLE);
            }
            if (
              (pos.castling & CASTLE_BQ) !== 0 &&
              b[0x03] === EMPTY &&
              b[0x02] === EMPTY &&
              b[0x01] === EMPTY &&
              b[0x00] === -ROOK &&
              !isSquareAttacked(pos, 0x04, enemy) &&
              !isSquareAttacked(pos, 0x03, enemy) &&
              !isSquareAttacked(pos, 0x02, enemy)
            ) {
              out[count++] = encodeMove(0x04, 0x02, 0, 0, FLAG_CASTLE);
            }
          }
        }
        continue;
      }

      // Sliders: Bishop, Rook, Queen
      const offsets =
        absP === BISHOP ? BISHOP_OFFSETS : absP === ROOK ? ROOK_OFFSETS : KING_OFFSETS;
      const dirCount = offsets.length;
      for (let d = 0; d < dirCount; d++) {
        const delta = offsets[d];
        let to = sq + delta;
        while ((to & 0x88) === 0) {
          const target = b[to];
          if (target === EMPTY) {
            if (!capturesOnly) out[count++] = encodeMove(sq, to);
            to += delta;
          } else {
            if (side === 1 ? target < 0 : target > 0) {
              const capAbs = target > 0 ? target : -target;
              out[count++] = encodeMove(sq, to, 0, capAbs, FLAG_CAPTURE);
            }
            break;
          }
        }
      }
    }
  }

  return count;
}

export function generateLegalMoves(pos: FastBoard): number[] {
  const buf = MOVE_LISTS[MAX_PLY + 2];
  const n = generatePseudoMoves(pos, buf, false);
  const legal: number[] = [];
  const movingSide = pos.side;
  const undo = UNDO_STACK[MAX_PLY + 2];

  for (let i = 0; i < n; i++) {
    const m = buf[i];
    makeMove(pos, m, undo);
    const kingSq = movingSide === 1 ? pos.wKingSq : pos.bKingSq;
    const illegal = isSquareAttacked(pos, kingSq, pos.side);
    unmakeMove(pos, m, undo);
    if (!illegal) {
      legal.push(m);
    }
  }
  return legal;
}

export function evaluateFastPositionWhite(pos: FastBoard): number {
  const b = pos.board;
  let mgWhite = 0;
  let mgBlack = 0;
  let egWhite = 0;
  let egBlack = 0;
  let gamePhase = 0;
  let whiteBishops = 0;
  let blackBishops = 0;

  for (let r = 0; r < 8; r++) {
    const rowBase = r << 4;
    const row64 = r << 3;
    for (let c = 0; c < 8; c++) {
      const p = b[rowBase | c];
      if (p === EMPTY) continue;
      const idx64 = row64 | c;

      if (p > 0) {
        gamePhase += PHASE_WEIGHTS[p];
        mgWhite += PESTO_MG_VAL[p] + PST_MG[p][idx64];
        egWhite += PESTO_EG_VAL[p] + PST_EG[p][idx64];
        if (p === BISHOP) whiteBishops++;
      } else {
        const absP = -p;
        const flippedIdx = idx64 ^ 56;
        gamePhase += PHASE_WEIGHTS[absP];
        mgBlack += PESTO_MG_VAL[absP] + PST_MG[absP][flippedIdx];
        egBlack += PESTO_EG_VAL[absP] + PST_EG[absP][flippedIdx];
        if (absP === BISHOP) blackBishops++;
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

  const mgPhase = gamePhase > 24 ? 24 : gamePhase;
  const egPhase = 24 - mgPhase;
  const mgScore = mgWhite - mgBlack;
  const egScore = egWhite - egBlack;

  return Math.round((mgScore * mgPhase + egScore * egPhase) / 24);
}

function evaluateFastSideToMove(pos: FastBoard): number {
  const whiteScore = evaluateFastPositionWhite(pos);
  return pos.side === 1 ? whiteScore : -whiteScore;
}

function isInsufficientMaterial(pos: FastBoard): boolean {
  const b = pos.board;
  let wMinors = 0;
  let bMinors = 0;
  let wBishopColor = -1;
  let bBishopColor = -1;

  for (let r = 0; r < 8; r++) {
    const rowBase = r << 4;
    for (let c = 0; c < 8; c++) {
      const p = b[rowBase | c];
      if (p === EMPTY) continue;
      const absP = p > 0 ? p : -p;
      if (absP === KING) continue;
      if (absP === PAWN || absP === ROOK || absP === QUEEN) return false;
      if (p > 0) {
        wMinors++;
        if (wMinors > 1) return false;
        if (absP === BISHOP) wBishopColor = (r + c) & 1;
      } else {
        bMinors++;
        if (bMinors > 1) return false;
        if (absP === BISHOP) bBishopColor = (r + c) & 1;
      }
    }
  }
  if (wMinors === 0 && bMinors === 0) return true;
  if (wMinors + bMinors <= 1) return true;
  if (wBishopColor !== -1 && bBishopColor !== -1 && wBishopColor === bBishopColor) return true;
  return false;
}

function isRepetitionDraw(pos: FastBoard, rootRepLen: number): boolean {
  const curIdx = pos.repLen - 1;
  if (curIdx < 2) return false;
  const hi = pos.hashHi;
  const lo = pos.hashLo;
  const limit = Math.max(0, curIdx - pos.halfmove);
  let repeats = 0;
  for (let i = curIdx - 2; i >= limit; i -= 2) {
    if (pos.repHi[i] === hi && pos.repLo[i] === lo) {
      repeats++;
      // Any repetition within search tree (i >= rootRepLen) or 3-fold overall counts as draw
      if (i >= rootRepLen || repeats >= 2) {
        return true;
      }
    }
  }
  return false;
}

// Persistent transposition table & heuristics (reused safely across sequential searches in same worker)
const ttKeyHi = new Uint32Array(TT_SIZE);
const ttKeyLo = new Uint32Array(TT_SIZE);
const ttDepth = new Int8Array(TT_SIZE);
const ttFlag = new Uint8Array(TT_SIZE);
const ttScore = new Int32Array(TT_SIZE);
const ttMove = new Int32Array(TT_SIZE);

const killer1 = new Int32Array(MAX_PLY);
const killer2 = new Int32Array(MAX_PLY);
const historyTable = new Int32Array(13 * 128);

function clearSearchHeuristics(): void {
  ttFlag.fill(TT_NONE);
  killer1.fill(0);
  killer2.fill(0);
  historyTable.fill(0);
}

interface SearchState {
  nodes: number;
  maxNodes: number;
  deadline: number;
  maxQDepth: number;
  aborted: boolean;
  rootRepLen: number;
}

function scoreMovesForOrdering(
  pos: FastBoard,
  moves: Int32Array,
  scores: Int32Array,
  count: number,
  ply: number,
  ttBestMove: number
): void {
  const b = pos.board;
  const k1 = ply < MAX_PLY ? killer1[ply] : 0;
  const k2 = ply < MAX_PLY ? killer2[ply] : 0;

  for (let i = 0; i < count; i++) {
    const m = moves[i];
    if (m === ttBestMove && ttBestMove !== 0) {
      scores[i] = 1_000_000;
      continue;
    }
    const cap = moveCaptured(m);
    const promo = movePromo(m);
    if (cap > 0 || promo > 0) {
      const attacker = Math.abs(b[moveFromSq(m)]);
      let s = 100_000;
      if (cap > 0) {
        s += 10 * PESTO_MG_VAL[cap] - PESTO_MG_VAL[attacker];
      }
      if (promo > 0) {
        s += PESTO_MG_VAL[promo] + 4000;
      }
      scores[i] = s;
      continue;
    }
    if (m === k1) {
      scores[i] = 50_000;
    } else if (m === k2) {
      scores[i] = 45_000;
    } else {
      const piece = b[moveFromSq(m)];
      const hIdx = pieceZobristIndex(piece) * 128 + moveToSq(m);
      scores[i] = historyTable[hIdx];
    }
  }
}

function pickBestMoveAt(moves: Int32Array, scores: Int32Array, start: number, count: number): number {
  let bestIdx = start;
  let bestScore = scores[start];
  for (let i = start + 1; i < count; i++) {
    if (scores[i] > bestScore) {
      bestScore = scores[i];
      bestIdx = i;
    }
  }
  if (bestIdx !== start) {
    const tmpM = moves[start];
    moves[start] = moves[bestIdx];
    moves[bestIdx] = tmpM;
    const tmpS = scores[start];
    scores[start] = scores[bestIdx];
    scores[bestIdx] = tmpS;
  }
  return moves[start];
}

function quiescence(
  pos: FastBoard,
  alpha: number,
  beta: number,
  qDepth: number,
  ply: number,
  ctx: SearchState
): number {
  ctx.nodes++;
  if ((ctx.nodes & 1023) === 0 && (ctx.nodes > ctx.maxNodes || Date.now() > ctx.deadline)) {
    ctx.aborted = true;
    return 0;
  }

  const standPat = evaluateFastSideToMove(pos);
  if (qDepth <= 0 || ply >= MAX_PLY - 1) return standPat;

  if (standPat >= beta) return beta;
  if (standPat > alpha) alpha = standPat;

  const list = MOVE_LISTS[ply];
  const scores = MOVE_SCORES[ply];
  const count = generatePseudoMoves(pos, list, true);
  if (count === 0) return standPat;

  scoreMovesForOrdering(pos, list, scores, count, ply, 0);
  const undo = UNDO_STACK[ply];
  const movingSide = pos.side;

  for (let i = 0; i < count; i++) {
    const m = pickBestMoveAt(list, scores, i, count);

    // Delta pruning: skip clearly futile non-promotion captures well below alpha
    const cap = moveCaptured(m);
    if (cap > 0 && movePromo(m) === 0 && standPat + PESTO_MG_VAL[cap] + 180 < alpha) {
      continue;
    }

    makeMove(pos, m, undo);
    const kingSq = movingSide === 1 ? pos.wKingSq : pos.bKingSq;
    if (isSquareAttacked(pos, kingSq, pos.side)) {
      unmakeMove(pos, m, undo);
      continue;
    }

    const score = -quiescence(pos, -beta, -alpha, qDepth - 1, ply + 1, ctx);
    unmakeMove(pos, m, undo);
    if (ctx.aborted) return 0;

    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }

  return alpha;
}

function hasNonPawnMaterial(pos: FastBoard, side: 1 | -1): boolean {
  const b = pos.board;
  for (let r = 0; r < 8; r++) {
    const rowBase = r << 4;
    for (let c = 0; c < 8; c++) {
      const p = b[rowBase | c];
      if (p === EMPTY) continue;
      if (side === 1 ? p > PAWN && p < KING : p < -PAWN && p > -KING) {
        return true;
      }
    }
  }
  return false;
}

function negamax(
  pos: FastBoard,
  depth: number,
  alpha: number,
  beta: number,
  ply: number,
  ctx: SearchState,
  allowNull = true
): number {
  ctx.nodes++;
  if ((ctx.nodes & 1023) === 0 && (ctx.nodes > ctx.maxNodes || Date.now() > ctx.deadline)) {
    ctx.aborted = true;
    return 0;
  }

  if (ply > 0) {
    if (pos.halfmove >= 100 || isInsufficientMaterial(pos) || isRepetitionDraw(pos, ctx.rootRepLen)) {
      return 0;
    }
  }

  if (ply >= MAX_PLY - 1) {
    return evaluateFastSideToMove(pos);
  }

  const inCheck = isInCheck(pos, pos.side);
  const effectiveDepth = inCheck && depth <= 0 ? 1 : depth;

  if (effectiveDepth <= 0) {
    return ctx.maxQDepth > 0
      ? quiescence(pos, alpha, beta, ctx.maxQDepth, ply, ctx)
      : evaluateFastSideToMove(pos);
  }

  // Probe Transposition Table
  const ttIdx = pos.hashLo & TT_MASK;
  const origAlpha = alpha;
  let ttBestMove = 0;

  if (ttFlag[ttIdx] !== TT_NONE && ttKeyHi[ttIdx] === pos.hashHi && ttKeyLo[ttIdx] === pos.hashLo) {
    ttBestMove = ttMove[ttIdx];
    if (ttDepth[ttIdx] >= effectiveDepth) {
      let cached = ttScore[ttIdx];
      if (cached > FAST_MATE_SCORE - 100) cached -= ply;
      else if (cached < -FAST_MATE_SCORE + 100) cached += ply;

      const flag = ttFlag[ttIdx];
      if (flag === TT_EXACT) return cached;
      if (flag === TT_LOWER && cached > alpha) alpha = cached;
      else if (flag === TT_UPPER && cached < beta) beta = cached;
      if (alpha >= beta) return cached;
    }
  }

  // Null Move Pruning (guard against zugzwang in pawn-only endgames & consecutive null moves)
  const isPvNode = beta - alpha > 1;
  if (
    allowNull &&
    !isPvNode &&
    !inCheck &&
    effectiveDepth >= 3 &&
    ply > 0 &&
    hasNonPawnMaterial(pos, pos.side)
  ) {
    const savedEp = pos.epSq;
    const savedHi = pos.hashHi;
    const savedLo = pos.hashLo;
    const savedHalf = pos.halfmove;

    if (pos.epSq !== -1) {
      const f = pos.epSq & 7;
      pos.hashHi = (pos.hashHi ^ ZOBRIST_EP_HI[f]) >>> 0;
      pos.hashLo = (pos.hashLo ^ ZOBRIST_EP_LO[f]) >>> 0;
      pos.epSq = -1;
    }
    pos.side = (pos.side === 1 ? -1 : 1) as 1 | -1;
    pos.hashHi = (pos.hashHi ^ ZOBRIST_SIDE_HI) >>> 0;
    pos.hashLo = (pos.hashLo ^ ZOBRIST_SIDE_LO) >>> 0;
    pos.halfmove++;

    const R = effectiveDepth >= 5 ? 3 : 2;
    const nullScore = -negamax(
      pos,
      effectiveDepth - 1 - R,
      -beta,
      -beta + 1,
      ply + 1,
      ctx,
      false
    );

    pos.side = (pos.side === 1 ? -1 : 1) as 1 | -1;
    pos.epSq = savedEp;
    pos.hashHi = savedHi;
    pos.hashLo = savedLo;
    pos.halfmove = savedHalf;

    if (ctx.aborted) return 0;
    if (nullScore >= beta) {
      return beta;
    }
  }

  const list = MOVE_LISTS[ply];
  const scores = MOVE_SCORES[ply];
  const count = generatePseudoMoves(pos, list, false);
  scoreMovesForOrdering(pos, list, scores, count, ply, ttBestMove);

  const undo = UNDO_STACK[ply];
  const movingSide = pos.side;
  const k1 = ply < MAX_PLY ? killer1[ply] : 0;
  const k2 = ply < MAX_PLY ? killer2[ply] : 0;
  let legalCount = 0;
  let bestScore = -Infinity;
  let bestMove = 0;

  for (let i = 0; i < count; i++) {
    const m = pickBestMoveAt(list, scores, i, count);
    makeMove(pos, m, undo);
    const kingSq = movingSide === 1 ? pos.wKingSq : pos.bKingSq;
    if (isSquareAttacked(pos, kingSq, pos.side)) {
      unmakeMove(pos, m, undo);
      continue;
    }

    legalCount++;
    const isQuiet = moveCaptured(m) === 0 && movePromo(m) === 0;
    let score: number;

    if (legalCount === 1) {
      score = -negamax(pos, effectiveDepth - 1, -beta, -alpha, ply + 1, ctx, true);
    } else {
      let reduction = 0;
      if (
        effectiveDepth >= 3 &&
        legalCount >= 4 &&
        !inCheck &&
        isQuiet &&
        m !== k1 &&
        m !== k2
      ) {
        reduction = legalCount >= 10 && effectiveDepth >= 4 ? 2 : 1;
      }

      // Principal Variation Search + LMR probe
      score = -negamax(
        pos,
        effectiveDepth - 1 - reduction,
        -alpha - 1,
        -alpha,
        ply + 1,
        ctx,
        true
      );
      if (!ctx.aborted && reduction > 0 && score > alpha) {
        score = -negamax(pos, effectiveDepth - 1, -alpha - 1, -alpha, ply + 1, ctx, true);
      }
      if (!ctx.aborted && score > alpha && score < beta) {
        score = -negamax(pos, effectiveDepth - 1, -beta, -alpha, ply + 1, ctx, true);
      }
    }

    unmakeMove(pos, m, undo);
    if (ctx.aborted) return 0;

    if (score > bestScore) {
      bestScore = score;
      bestMove = m;
    }
    if (score > alpha) {
      alpha = score;
    }
    if (alpha >= beta) {
      // Quiet move cutoff heuristics
      if (isQuiet && ply < MAX_PLY) {
        if (killer1[ply] !== m) {
          killer2[ply] = killer1[ply];
          killer1[ply] = m;
        }
        const piece = pos.board[moveFromSq(m)];
        const hIdx = pieceZobristIndex(piece) * 128 + moveToSq(m);
        historyTable[hIdx] = Math.min(30_000, historyTable[hIdx] + effectiveDepth * effectiveDepth);
      }
      break;
    }
  }

  if (legalCount === 0) {
    return inCheck ? -(FAST_MATE_SCORE - ply) : 0;
  }

  // Store in Transposition Table
  let storeScore = bestScore;
  if (storeScore > FAST_MATE_SCORE - 100) storeScore += ply;
  else if (storeScore < -FAST_MATE_SCORE + 100) storeScore -= ply;

  ttKeyHi[ttIdx] = pos.hashHi;
  ttKeyLo[ttIdx] = pos.hashLo;
  ttDepth[ttIdx] = effectiveDepth;
  ttScore[ttIdx] = storeScore;
  ttMove[ttIdx] = bestMove;
  ttFlag[ttIdx] = bestScore <= origAlpha ? TT_UPPER : bestScore >= beta ? TT_LOWER : TT_EXACT;

  return bestScore;
}

export interface FastRootCandidate {
  moveInt: number;
  from: string;
  to: string;
  promotion?: PieceType;
  score: number;
}

export interface FastSearchResult {
  candidates: FastRootCandidate[];
  depthReached: number;
  nodes: number;
}

/**
 * High-speed iterative deepening root search using the 0x88 engine + TT + PVS.
 * Uses an exact window for the best move and either a caller-specified aspiration
 * floor (for adaptive bot candidate sampling) or an exact re-search on a target move
 * (for deterministic player move CPL calculation).
 */
export function searchRootFast(params: {
  fen: string;
  moveHistorySan?: string[];
  targetDepth: number;
  maxQDepth: number;
  timeBudgetMs: number;
  maxNodes: number;
  /** Keep exact scores for moves within `aspirationBandCp` below bestMove (default 600 cp) */
  aspirationBandCp?: number;
  /** Optional specific move to guarantee an exact full-window score for */
  exactScoreTarget?: { from: string; to: string; promotion?: PieceType };
}): FastSearchResult {
  const {
    fen,
    moveHistorySan = [],
    targetDepth,
    maxQDepth,
    timeBudgetMs,
    maxNodes,
    aspirationBandCp = 600,
    exactScoreTarget,
  } = params;

  const pos = buildFastBoardWithHistory(fen, moveHistorySan);
  const legalMoves = generateLegalMoves(pos);
  if (legalMoves.length === 0) {
    return { candidates: [], depthReached: 0, nodes: 0 };
  }

  clearSearchHeuristics();

  const start = Date.now();
  const ctx: SearchState = {
    nodes: 0,
    maxNodes,
    deadline: timeBudgetMs > 0 ? start + timeBudgetMs : Number.MAX_SAFE_INTEGER,
    maxQDepth,
    aborted: false,
    rootRepLen: pos.repLen,
  };

  const rootUndo = UNDO_STACK[MAX_PLY + 1];

  // Depth-0 / fallback ordering using 1-ply static eval + MVV-LVA
  let completed: Array<{ moveInt: number; score: number }> = legalMoves.map((m) => {
    makeMove(pos, m, rootUndo);
    const s = -evaluateFastSideToMove(pos);
    unmakeMove(pos, m, rootUndo);
    return { moveInt: m, score: s };
  });
  completed.sort((a, b) => b.score - a.score);
  let depthReached = 1;

  for (let d = 1; d <= targetDepth; d++) {
    const passResults: Array<{ moveInt: number; score: number }> = [];
    let passAborted = false;
    let bestInPass = -FAST_MATE_SCORE - 500;

    for (let i = 0; i < completed.length; i++) {
      const m = completed[i].moveInt;
      makeMove(pos, m, rootUndo);

      let score: number;
      if (i === 0) {
        score = -negamax(pos, d - 1, -FAST_MATE_SCORE - 100, FAST_MATE_SCORE + 100, 1, ctx);
      } else {
        // Keep exact scores for everything inside aspirationBandCp of the leader, while pruning hopeless blunders
        const bandFloor = Math.max(-FAST_MATE_SCORE - 100, bestInPass - aspirationBandCp);
        score = -negamax(pos, d - 1, -FAST_MATE_SCORE - 100, -bandFloor, 1, ctx);
      }

      unmakeMove(pos, m, rootUndo);

      if (ctx.aborted) {
        passAborted = true;
        break;
      }

      if (score > bestInPass) {
        bestInPass = score;
      }
      passResults.push({ moveInt: m, score });
    }

    if (!passAborted && passResults.length === legalMoves.length) {
      passResults.sort((a, b) => b.score - a.score);
      completed = passResults;
      depthReached = d;
    } else {
      break;
    }

    if (timeBudgetMs > 0 && Date.now() - start > timeBudgetMs * 0.7) {
      break;
    }
  }

  // Guarantee an exact full-window score for a requested played move (for deterministic CPL)
  if (exactScoreTarget && depthReached >= 1) {
    const targetFrom = algToSq(exactScoreTarget.from);
    const targetTo = algToSq(exactScoreTarget.to);
    const targetPromo = exactScoreTarget.promotion ? TYPE_TO_CODE[exactScoreTarget.promotion] : 0;
    const idx = completed.findIndex(
      (c) =>
        moveFromSq(c.moveInt) === targetFrom &&
        moveToSq(c.moveInt) === targetTo &&
        movePromo(c.moveInt) === targetPromo
    );
    if (idx > 0) {
      const targetMoveInt = completed[idx].moveInt;
      const exactCtx: SearchState = {
        nodes: 0,
        maxNodes: Math.max(maxNodes, 25000),
        deadline: Number.MAX_SAFE_INTEGER,
        maxQDepth,
        aborted: false,
        rootRepLen: pos.repLen,
      };
      makeMove(pos, targetMoveInt, rootUndo);
      const exactScore = -negamax(
        pos,
        depthReached - 1,
        -FAST_MATE_SCORE - 100,
        FAST_MATE_SCORE + 100,
        1,
        exactCtx
      );
      unmakeMove(pos, targetMoveInt, rootUndo);
      ctx.nodes += exactCtx.nodes;
      if (!exactCtx.aborted) {
        completed[idx].score = exactScore;
      }
    }
  }

  // Map moveInts back to algebraic from/to/promotion strings
  const candidates: FastRootCandidate[] = completed.map((c) => {
    const promoCode = movePromo(c.moveInt);
    return {
      moveInt: c.moveInt,
      from: sqToAlg(moveFromSq(c.moveInt)),
      to: sqToAlg(moveToSq(c.moveInt)),
      promotion: promoCode > 0 ? CODE_TO_TYPE[promoCode] : undefined,
      score: c.score,
    };
  });

  return {
    candidates,
    depthReached,
    nodes: ctx.nodes,
  };
}

/**
 * Helper to resolve SAN labels via chess.js only at the root boundary (once per move).
 */
export function attachSanToFastCandidates(
  fen: string,
  candidates: FastRootCandidate[]
): Array<FastRootCandidate & { san: string; verboseMove: Move }> {
  const chess = new Chess(fen);
  const verboseMoves = chess.moves({ verbose: true });
  const map = new Map<string, Move>();
  for (const m of verboseMoves) {
    map.set(`${m.from}${m.to}${m.promotion ?? ''}`, m);
  }
  const out: Array<FastRootCandidate & { san: string; verboseMove: Move }> = [];
  for (const c of candidates) {
    const key = `${c.from}${c.to}${c.promotion ?? ''}`;
    const vm = map.get(key);
    if (vm) {
      out.push({ ...c, san: vm.san, verboseMove: vm });
    }
  }
  return out;
}
