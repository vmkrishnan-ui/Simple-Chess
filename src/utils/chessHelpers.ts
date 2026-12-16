import { Chess } from 'chess.js';
import type {
  MoveQuality,
  PieceColor,
  PieceType,
  PlayerProfile,
  SavedActiveGame,
} from '../types/chess';

export const STANDARD_START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const STARTING_COUNTS: Record<Exclude<PieceType, 'k'>, number> = {
  q: 1,
  r: 2,
  b: 2,
  n: 2,
  p: 8,
};

const MATERIAL_VALUES: Record<Exclude<PieceType, 'k'>, number> = {
  q: 9,
  r: 5,
  b: 3,
  n: 3,
  p: 1,
};

export const PIECE_SYMBOLS: Record<Exclude<PieceType, 'k'>, string> = {
  q: '♛',
  r: '♜',
  b: '♝',
  n: '♞',
  p: '♟',
};

export interface MaterialSummary {
  capturedByWhite: Exclude<PieceType, 'k'>[];
  capturedByBlack: Exclude<PieceType, 'k'>[];
  whiteDiff: number;
  totalPieces: number;
}

export function computeMaterialSummary(fen: string): MaterialSummary {
  const chess = new Chess(fen);
  const board = chess.board();
  const counts: Record<PieceColor, Record<Exclude<PieceType, 'k'>, number>> = {
    w: { q: 0, r: 0, b: 0, n: 0, p: 0 },
    b: { q: 0, r: 0, b: 0, n: 0, p: 0 },
  };

  let totalPieces = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = board[r][c];
      if (!cell) continue;
      totalPieces++;
      if (cell.type !== 'k') {
        counts[cell.color][cell.type]++;
      }
    }
  }

  const capturedByWhite: Exclude<PieceType, 'k'>[] = [];
  const capturedByBlack: Exclude<PieceType, 'k'>[] = [];
  let whiteMaterial = 0;
  let blackMaterial = 0;

  (['q', 'r', 'b', 'n', 'p'] as Exclude<PieceType, 'k'>[]).forEach((t) => {
    whiteMaterial += counts.w[t] * MATERIAL_VALUES[t];
    blackMaterial += counts.b[t] * MATERIAL_VALUES[t];

    const missingBlack = Math.max(0, STARTING_COUNTS[t] - counts.b[t]);
    const missingWhite = Math.max(0, STARTING_COUNTS[t] - counts.w[t]);
    for (let i = 0; i < missingBlack; i++) capturedByWhite.push(t);
    for (let i = 0; i < missingWhite; i++) capturedByBlack.push(t);
  });

  return {
    capturedByWhite,
    capturedByBlack,
    whiteDiff: whiteMaterial - blackMaterial,
    totalPieces,
  };
}

export function qualityStyle(quality?: MoveQuality): {
  label: string;
  symbol: string;
  colorClass: string;
} {
  switch (quality) {
    case 'best':
      return { label: 'Best Move', symbol: '!', colorClass: 'text-[#10B981]' };
    case 'strong':
      return { label: 'Strong', symbol: '', colorClass: 'text-[#34D399]' };
    case 'inaccuracy':
      return { label: 'Inaccuracy', symbol: '?!', colorClass: 'text-[#F59E0B]' };
    case 'mistake':
      return { label: 'Mistake', symbol: '?', colorClass: 'text-[#FB923C]' };
    case 'blunder':
      return { label: 'Blunder', symbol: '??', colorClass: 'text-[#EF4444]' };
    default:
      return { label: 'Evaluating', symbol: '', colorClass: 'text-[#94A3B8]' };
  }
}

export function getProfileInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'P';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function buildFreshBoardState(
  player: PlayerProfile,
  chosenColor: PieceColor = 'w'
): SavedActiveGame {
  const baseline = player.stats.careerRating;
  return {
    fen: STANDARD_START_FEN,
    playerColor: chosenColor,
    orientation: chosenColor,
    moves: [],
    gameStartRating: baseline,
    peakInGameRating: baseline,
    sessionSparkline: [
      {
        step: 0,
        rating: baseline,
        accuracy: player.stats.rollingAccuracy,
        label: 'Start',
      },
    ],
    gameState: 'PLAYING',
    lastCompletedSummary: null,
  };
}
