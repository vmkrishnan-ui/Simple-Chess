import { Chess } from 'chess.js';
import type {
  AdaptiveProfile,
  GamePhaseState,
  GameProgressionPoint,
  GameSummary,
  MistakeDrillItem,
  MoveQuality,
  MoveRecord,
  PieceColor,
  PieceType,
  PlayerProfile,
  PreMoveRollbackSnapshot,
  ProfilesStore,
  RatingPoint,
  SavedActiveGame,
  SkillDimensions,
  SkillPhase,
  TurningPoint,
  ZpdZone,
} from '../types/chess';
import {
  applySm2Review,
  classifyDrillPhase,
  createDrillFromMistake,
  enqueueMistakeDrill,
  type Sm2Grade,
} from './spacedRepetition';

const LEGACY_STORAGE_KEY = 'ascent_chess_profile_v1';
export const PROFILES_STORAGE_KEY = 'ascent_chess_profiles_v2';
export const CORRUPT_BACKUP_KEY = 'ascent_chess_profiles_corrupt_backup_v2';
export const PRE_IMPORT_BACKUP_KEY = 'ascent_chess_pre_import_backup_v2';
export const PRE_IMPORT_HISTORY_KEY = 'ascent_chess_pre_import_history_v2';
export const ERROR_BOUNDARY_BACKUP_KEY = 'ascent_chess_error_boundary_backup_v2';
export const MAX_PRE_IMPORT_SNAPSHOTS = 5;
export const STORE_SCHEMA_VERSION = 2;
export const INITIAL_RATING = 650;
export const INITIAL_FLOOR = 580;
export const MIN_RATING = 550;
export const MAX_RATING = 2300;
const MAX_TIMELINE_POINTS = 140;
const INITIAL_RD = 140;
const MIN_RD = 35;
export const MAX_RD = 150;
export const ZPD_TARGET_ACCURACY = 82;

export interface SaveStoreResult {
  ok: boolean;
  error?: string;
}

export type MergeCollisionPolicy = 'keep_current' | 'prefer_newer' | 'prefer_backup';

export interface MergeConflictInfo {
  id: string;
  name: string;
  currentGames: number;
  backupGames: number;
  currentLastPlayedAt: number;
  backupLastPlayedAt: number;
}

export interface ImportPreviewResult {
  ok: boolean;
  store?: ProfilesStore;
  profilesCount: number;
  profileNames: string[];
  conflicts: MergeConflictInfo[];
  warnings: string[];
  error?: string;
}

export interface ImportBackupOptions {
  mode?: 'merge' | 'replace';
  onCollision?: MergeCollisionPolicy;
  currentStore?: ProfilesStore | null;
  backupCurrent?: boolean;
}

export interface PreImportSnapshot {
  id: string;
  savedAt: number;
  label: string;
  rawJson: string;
  profileNames: string[];
}

export const PROFILE_ACCENTS = [
  '#F59E0B', // Luminous Amber
  '#10B981', // Tournament Emerald
  '#38BDF8', // Sky Cobalt
  '#F97316', // Warm Coral
  '#A78BFA', // Soft Violet
];

export function classifyZpdZone(rollingAccuracy: number): ZpdZone {
  if (rollingAccuracy >= 86) return 'accelerating';
  if (rollingAccuracy >= 72) return 'optimal_zpd';
  return 'consolidating';
}

export function getZpdStatusLabel(zone: ZpdZone): string {
  switch (zone) {
    case 'accelerating':
      return 'Above ZPD · Accelerating';
    case 'optimal_zpd':
      return 'ZPD Optimal (72–86%)';
    case 'consolidating':
      return 'Consolidating Patterns';
  }
}

export function createInitialAdaptiveStats(): AdaptiveProfile {
  return {
    careerRating: INITIAL_RATING,
    startingRating: INITIAL_RATING,
    careerFloor: INITIAL_FLOOR,
    inGameDelta: 0,
    challengeRating: INITIAL_RATING,
    ratingDeviation: INITIAL_RD,
    zpdZone: 'optimal_zpd',
    peakRating: INITIAL_RATING,
    totalMovesPlayed: 0,
    totalGamesPlayed: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    currentStreak: 0,
    rollingAccuracy: 74,
    rollingCpl: 80,
    skills: {
      opening: 50,
      tactics: 50,
      endgame: 50,
      consistency: 50,
    },
    ratingTimeline: [
      {
        step: 0,
        rating: INITIAL_RATING,
        accuracy: 74,
        label: 'Start',
      },
    ],
    gameProgressionTimeline: [
      {
        gameNumber: 0,
        careerRating: INITIAL_RATING,
        peakInGameRating: INITIAL_RATING,
        accuracy: 74,
        result: 'start',
        label: 'Start',
      },
    ],
    gameHistory: [],
    reviewQueue: [],
  };
}

function makeProfileId(): string {
  return `player_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createPlayerProfileObject(
  name: string,
  index = 0,
  accentColor?: string
): PlayerProfile {
  const trimmed = name.trim() || `Player ${index + 1}`;
  const now = Date.now();
  return {
    id: makeProfileId(),
    name: trimmed,
    accentColor: accentColor || PROFILE_ACCENTS[index % PROFILE_ACCENTS.length],
    createdAt: now,
    lastPlayedAt: now,
    stats: createInitialAdaptiveStats(),
  };
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isValidFen(fen: unknown): fen is string {
  if (typeof fen !== 'string' || fen.trim().length === 0) return false;
  try {
    new Chess(fen);
    return true;
  } catch {
    return false;
  }
}

function isPieceColor(value: unknown): value is PieceColor {
  return value === 'w' || value === 'b';
}

function isPieceType(value: unknown): value is PieceType {
  return (
    value === 'p' ||
    value === 'n' ||
    value === 'b' ||
    value === 'r' ||
    value === 'q' ||
    value === 'k'
  );
}

function isGamePhaseState(value: unknown): value is GamePhaseState {
  return value === 'PLAYING' || value === 'GAME_OVER';
}

function isSkillPhase(value: unknown): value is SkillPhase {
  return value === 'opening' || value === 'tactics' || value === 'endgame';
}

function isMoveQuality(value: unknown): value is MoveQuality {
  return (
    value === 'best' ||
    value === 'strong' ||
    value === 'inaccuracy' ||
    value === 'mistake' ||
    value === 'blunder'
  );
}

function isZpdZone(value: unknown): value is ZpdZone {
  return value === 'consolidating' || value === 'optimal_zpd' || value === 'accelerating';
}

function sanitizeSkillDimensions(
  raw: unknown,
  warnings?: string[],
  profileLabel?: string
): SkillDimensions {
  if (!isPlainObject(raw)) {
    if (raw !== undefined) {
      warnings?.push(`Repaired missing skill metrics${profileLabel ? ` for ${profileLabel}` : ''}.`);
    }
    return { opening: 50, tactics: 50, endgame: 50, consistency: 50 };
  }
  return {
    opening: clamp(Math.round(finiteNumber(raw.opening, 50)), 0, 99),
    tactics: clamp(Math.round(finiteNumber(raw.tactics, 50)), 0, 99),
    endgame: clamp(Math.round(finiteNumber(raw.endgame, 50)), 0, 99),
    consistency: clamp(Math.round(finiteNumber(raw.consistency, 50)), 0, 99),
  };
}

function sanitizeRatingPoint(raw: unknown): RatingPoint | null {
  if (!isPlainObject(raw)) return null;
  if (
    typeof raw.step !== 'number' ||
    !Number.isFinite(raw.step) ||
    typeof raw.rating !== 'number' ||
    !Number.isFinite(raw.rating) ||
    typeof raw.accuracy !== 'number' ||
    !Number.isFinite(raw.accuracy) ||
    typeof raw.label !== 'string'
  ) {
    return null;
  }
  return {
    step: raw.step,
    rating: clamp(Math.round(raw.rating), MIN_RATING, MAX_RATING),
    accuracy: clamp(Math.round(raw.accuracy), 0, 100),
    label: raw.label,
    secondaryRating:
      typeof raw.secondaryRating === 'number' && Number.isFinite(raw.secondaryRating)
        ? clamp(Math.round(raw.secondaryRating), MIN_RATING, MAX_RATING)
        : undefined,
  };
}

function sanitizeRatingTimeline(
  raw: unknown,
  fallback: RatingPoint[],
  warnings?: string[],
  profileLabel?: string
): RatingPoint[] {
  if (!Array.isArray(raw)) {
    if (raw !== undefined) {
      warnings?.push(`Repaired malformed rating timeline${profileLabel ? ` for ${profileLabel}` : ''}.`);
    }
    return fallback;
  }
  const clean = raw
    .map(sanitizeRatingPoint)
    .filter((pt): pt is RatingPoint => pt !== null)
    .slice(-MAX_TIMELINE_POINTS);
  if (clean.length === 0) {
    if (raw.length > 0) {
      warnings?.push(`Repaired empty/invalid rating timeline${profileLabel ? ` for ${profileLabel}` : ''}.`);
    }
    return fallback;
  }
  if (clean.length < raw.length) {
    warnings?.push(
      `Removed ${raw.length - clean.length} malformed timeline points${profileLabel ? ` for ${profileLabel}` : ''}.`
    );
  }
  return clean;
}

function sanitizeTurningPoint(raw: unknown): TurningPoint | undefined {
  if (!isPlainObject(raw)) return undefined;
  if (
    !isValidFen(raw.fenBefore) ||
    typeof raw.ply !== 'number' ||
    !Number.isFinite(raw.ply) ||
    typeof raw.moveNumber !== 'number' ||
    !Number.isFinite(raw.moveNumber) ||
    typeof raw.playedSan !== 'string' ||
    typeof raw.bestSan !== 'string' ||
    typeof raw.bestFrom !== 'string' ||
    typeof raw.bestTo !== 'string'
  ) {
    return undefined;
  }
  return {
    ply: raw.ply,
    moveNumber: raw.moveNumber,
    fenBefore: raw.fenBefore,
    playedSan: raw.playedSan,
    bestSan: raw.bestSan,
    bestFrom: raw.bestFrom,
    bestTo: raw.bestTo,
    cpl: clamp(Math.round(finiteNumber(raw.cpl, 0)), 0, 2000),
    tip: typeof raw.tip === 'string' ? raw.tip : `Consider ${raw.bestSan} in this position.`,
  };
}

function sanitizeGameSummary(raw: unknown): GameSummary | null {
  if (!isPlainObject(raw)) return null;
  if (
    !isPieceColor(raw.playerColor) ||
    (raw.result !== 'win' && raw.result !== 'loss' && raw.result !== 'draw')
  ) {
    return null;
  }
  const startRating = clamp(Math.round(finiteNumber(raw.startRating, INITIAL_RATING)), MIN_RATING, MAX_RATING);
  const endRating = clamp(Math.round(finiteNumber(raw.endRating, startRating)), MIN_RATING, MAX_RATING);
  const peakInGameRating = clamp(
    Math.round(finiteNumber(raw.peakInGameRating, Math.max(startRating, endRating))),
    MIN_RATING,
    MAX_RATING
  );
  return {
    id: typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : `game_${Date.now()}`,
    completedAt: finiteNumber(raw.completedAt, Date.now()),
    gameNumber: Math.max(1, Math.round(finiteNumber(raw.gameNumber, 1))),
    playerColor: raw.playerColor,
    result: raw.result,
    endReason: typeof raw.endReason === 'string' ? raw.endReason : 'Completed',
    movesCount: Math.max(0, Math.round(finiteNumber(raw.movesCount, 0))),
    accuracy: clamp(Math.round(finiteNumber(raw.accuracy, 70)), 0, 100),
    startRating,
    peakInGameRating,
    endRating,
    inGameClimb: Math.round(finiteNumber(raw.inGameClimb, Math.max(0, peakInGameRating - startRating))),
    careerClimb: Math.round(finiteNumber(raw.careerClimb, endRating - startRating)),
    bestMoves: Math.max(0, Math.round(finiteNumber(raw.bestMoves, 0))),
    inaccuracies: Math.max(0, Math.round(finiteNumber(raw.inaccuracies, 0))),
    mistakes: Math.max(0, Math.round(finiteNumber(raw.mistakes, 0))),
    blunders: Math.max(0, Math.round(finiteNumber(raw.blunders, 0))),
    turningPoint: sanitizeTurningPoint(raw.turningPoint),
  };
}

function sanitizeGameProgressionPoint(raw: unknown): GameProgressionPoint | null {
  if (!isPlainObject(raw)) return null;
  if (
    typeof raw.gameNumber !== 'number' ||
    !Number.isFinite(raw.gameNumber) ||
    typeof raw.careerRating !== 'number' ||
    !Number.isFinite(raw.careerRating) ||
    typeof raw.peakInGameRating !== 'number' ||
    !Number.isFinite(raw.peakInGameRating) ||
    typeof raw.accuracy !== 'number' ||
    !Number.isFinite(raw.accuracy) ||
    (raw.result !== 'start' && raw.result !== 'win' && raw.result !== 'loss' && raw.result !== 'draw') ||
    typeof raw.label !== 'string'
  ) {
    return null;
  }
  return {
    gameNumber: raw.gameNumber,
    careerRating: clamp(Math.round(raw.careerRating), MIN_RATING, MAX_RATING),
    peakInGameRating: clamp(Math.round(raw.peakInGameRating), MIN_RATING, MAX_RATING),
    accuracy: clamp(Math.round(raw.accuracy), 0, 100),
    result: raw.result,
    label: raw.label,
  };
}

function sanitizeDrillItem(raw: unknown): MistakeDrillItem | null {
  if (!isPlainObject(raw)) return null;
  if (
    !isValidFen(raw.fenBefore) ||
    !isPieceColor(raw.playerColor) ||
    typeof raw.bestSan !== 'string' ||
    raw.bestSan.trim().length === 0 ||
    typeof raw.bestFrom !== 'string' ||
    raw.bestFrom.trim().length === 0 ||
    typeof raw.bestTo !== 'string' ||
    raw.bestTo.trim().length === 0 ||
    typeof raw.playedSan !== 'string'
  ) {
    return null;
  }
  return {
    id:
      typeof raw.id === 'string' && raw.id.length > 0
        ? raw.id
        : `drill_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    fenBefore: raw.fenBefore,
    playerColor: raw.playerColor,
    moveNumber: Math.max(1, Math.round(finiteNumber(raw.moveNumber, 1))),
    playedSan: raw.playedSan,
    bestSan: raw.bestSan,
    bestFrom: raw.bestFrom,
    bestTo: raw.bestTo,
    cpl: clamp(Math.round(finiteNumber(raw.cpl, 100)), 0, 2000),
    coachTip:
      typeof raw.coachTip === 'string' && raw.coachTip.length > 0
        ? raw.coachTip
        : `Consider ${raw.bestSan} in this position.`,
    phase: isSkillPhase(raw.phase) ? raw.phase : 'tactics',
    createdAt: finiteNumber(raw.createdAt, Date.now()),
    easeFactor: clamp(finiteNumber(raw.easeFactor, 2.5), 1.3, 3.5),
    intervalDays: Math.max(0, finiteNumber(raw.intervalDays, 0)),
    repetitions: Math.max(0, Math.round(finiteNumber(raw.repetitions, 0))),
    nextReviewAt: finiteNumber(raw.nextReviewAt, Date.now()),
    lastReviewedAt:
      typeof raw.lastReviewedAt === 'number' && Number.isFinite(raw.lastReviewedAt)
        ? raw.lastReviewedAt
        : undefined,
    attempts: Math.max(0, Math.round(finiteNumber(raw.attempts, 0))),
    solvedCount: Math.max(0, Math.round(finiteNumber(raw.solvedCount, 0))),
  };
}

function sanitizeReviewQueue(
  raw: unknown,
  warnings?: string[],
  profileLabel?: string
): MistakeDrillItem[] {
  if (!Array.isArray(raw)) {
    if (raw !== undefined) {
      warnings?.push(`Repaired malformed drill queue${profileLabel ? ` for ${profileLabel}` : ''}.`);
    }
    return [];
  }
  const clean = raw
    .map(sanitizeDrillItem)
    .filter((item): item is MistakeDrillItem => item !== null);
  if (clean.length < raw.length) {
    warnings?.push(
      `Removed ${raw.length - clean.length} invalid drill position(s)${profileLabel ? ` for ${profileLabel}` : ''}.`
    );
  }
  return clean;
}

function sanitizeRollbackSnapshot(raw: unknown): PreMoveRollbackSnapshot | undefined {
  if (!isPlainObject(raw)) return undefined;

  if (
    typeof raw.careerFloor !== 'number' ||
    !Number.isFinite(raw.careerFloor) ||
    raw.careerFloor < INITIAL_FLOOR ||
    raw.careerFloor > MAX_RATING ||
    typeof raw.inGameDelta !== 'number' ||
    !Number.isFinite(raw.inGameDelta) ||
    typeof raw.challengeRating !== 'number' ||
    !Number.isFinite(raw.challengeRating) ||
    raw.challengeRating < MIN_RATING ||
    raw.challengeRating > MAX_RATING ||
    typeof raw.ratingDeviation !== 'number' ||
    !Number.isFinite(raw.ratingDeviation) ||
    raw.ratingDeviation < MIN_RD ||
    raw.ratingDeviation > MAX_RD ||
    !isZpdZone(raw.zpdZone) ||
    typeof raw.peakRating !== 'number' ||
    !Number.isFinite(raw.peakRating) ||
    raw.peakRating < MIN_RATING ||
    raw.peakRating > MAX_RATING ||
    typeof raw.totalMovesPlayed !== 'number' ||
    !Number.isInteger(raw.totalMovesPlayed) ||
    raw.totalMovesPlayed < 0 ||
    typeof raw.rollingAccuracy !== 'number' ||
    !Number.isFinite(raw.rollingAccuracy) ||
    raw.rollingAccuracy < 0 ||
    raw.rollingAccuracy > 100 ||
    typeof raw.rollingCpl !== 'number' ||
    !Number.isFinite(raw.rollingCpl) ||
    raw.rollingCpl < 0 ||
    typeof raw.prevTimelineLength !== 'number' ||
    !Number.isInteger(raw.prevTimelineLength) ||
    raw.prevTimelineLength < 0 ||
    raw.prevTimelineLength > MAX_TIMELINE_POINTS ||
    typeof raw.prevPeakInGameRating !== 'number' ||
    !Number.isFinite(raw.prevPeakInGameRating) ||
    raw.prevPeakInGameRating < MIN_RATING ||
    raw.prevPeakInGameRating > MAX_RATING ||
    typeof raw.prevSparklineLength !== 'number' ||
    !Number.isInteger(raw.prevSparklineLength) ||
    raw.prevSparklineLength < 0 ||
    raw.prevSparklineLength > MAX_TIMELINE_POINTS
  ) {
    return undefined;
  }

  if (!isPlainObject(raw.skills)) return undefined;
  const { opening, tactics, endgame, consistency } = raw.skills;
  if (
    typeof opening !== 'number' ||
    !Number.isFinite(opening) ||
    opening < 0 ||
    opening > 99 ||
    typeof tactics !== 'number' ||
    !Number.isFinite(tactics) ||
    tactics < 0 ||
    tactics > 99 ||
    typeof endgame !== 'number' ||
    !Number.isFinite(endgame) ||
    endgame < 0 ||
    endgame > 99 ||
    typeof consistency !== 'number' ||
    !Number.isFinite(consistency) ||
    consistency < 0 ||
    consistency > 99
  ) {
    return undefined;
  }

  let evictedTimelineHead: RatingPoint | undefined;
  if (raw.evictedTimelineHead !== undefined) {
    const cleanHead = sanitizeRatingPoint(raw.evictedTimelineHead);
    if (!cleanHead) return undefined;
    evictedTimelineHead = cleanHead;
  }

  let drillChange: PreMoveRollbackSnapshot['drillChange'];
  if (raw.drillChange !== undefined) {
    if (!isPlainObject(raw.drillChange)) return undefined;
    if (raw.drillChange.type === 'inserted') {
      if (typeof raw.drillChange.id !== 'string' || raw.drillChange.id.trim().length === 0) {
        return undefined;
      }
      drillChange = { type: 'inserted', id: raw.drillChange.id };
    } else if (raw.drillChange.type === 'updated') {
      const cleanItem = sanitizeDrillItem(raw.drillChange.previousItem);
      if (!cleanItem) return undefined;
      drillChange = { type: 'updated', previousItem: cleanItem };
    } else {
      return undefined;
    }
  }

  return {
    careerFloor: raw.careerFloor,
    inGameDelta: raw.inGameDelta,
    challengeRating: raw.challengeRating,
    ratingDeviation: raw.ratingDeviation,
    zpdZone: raw.zpdZone,
    peakRating: raw.peakRating,
    totalMovesPlayed: raw.totalMovesPlayed,
    rollingAccuracy: raw.rollingAccuracy,
    rollingCpl: raw.rollingCpl,
    skills: { opening, tactics, endgame, consistency },
    prevTimelineLength: raw.prevTimelineLength,
    evictedTimelineHead,
    drillChange,
    prevPeakInGameRating: raw.prevPeakInGameRating,
    prevSparklineLength: raw.prevSparklineLength,
  };
}

function sanitizeMoveRecord(raw: unknown): MoveRecord | null {
  if (!isPlainObject(raw)) return null;
  if (
    typeof raw.san !== 'string' ||
    raw.san.trim().length === 0 ||
    typeof raw.from !== 'string' ||
    typeof raw.to !== 'string' ||
    !isPieceColor(raw.color) ||
    !isPieceType(raw.piece) ||
    !isValidFen(raw.fenBefore) ||
    !isValidFen(raw.fenAfter) ||
    typeof raw.ply !== 'number' ||
    !Number.isFinite(raw.ply) ||
    typeof raw.moveNumber !== 'number' ||
    !Number.isFinite(raw.moveNumber) ||
    typeof raw.isPlayerMove !== 'boolean'
  ) {
    return null;
  }

  return {
    id:
      typeof raw.id === 'string' && raw.id.length > 0
        ? raw.id
        : `ply_${raw.ply}_${Date.now()}`,
    ply: Math.max(1, Math.round(raw.ply)),
    moveNumber: Math.max(1, Math.round(raw.moveNumber)),
    color: raw.color,
    san: raw.san,
    from: raw.from,
    to: raw.to,
    piece: raw.piece,
    captured: isPieceType(raw.captured) ? raw.captured : undefined,
    promotion: isPieceType(raw.promotion) ? raw.promotion : undefined,
    fenBefore: raw.fenBefore,
    fenAfter: raw.fenAfter,
    evalCpWhite: finiteNumber(raw.evalCpWhite, 0),
    isPlayerMove: raw.isPlayerMove,
    cpl: typeof raw.cpl === 'number' && Number.isFinite(raw.cpl) ? Math.max(0, raw.cpl) : undefined,
    quality: isMoveQuality(raw.quality) ? raw.quality : undefined,
    bestMoveSan: typeof raw.bestMoveSan === 'string' ? raw.bestMoveSan : undefined,
    bestMoveFrom: typeof raw.bestMoveFrom === 'string' ? raw.bestMoveFrom : undefined,
    bestMoveTo: typeof raw.bestMoveTo === 'string' ? raw.bestMoveTo : undefined,
    coachTip: typeof raw.coachTip === 'string' ? raw.coachTip : undefined,
    challengeRatingAfter: clamp(
      Math.round(finiteNumber(raw.challengeRatingAfter, INITIAL_RATING)),
      MIN_RATING,
      MAX_RATING
    ),
    ratingDelta: Math.round(finiteNumber(raw.ratingDelta, 0)),
    rollbackSnapshot: sanitizeRollbackSnapshot(raw.rollbackSnapshot),
  };
}

function sanitizeActiveGame(
  raw: unknown,
  fallbackRating: number,
  warnings?: string[],
  profileLabel?: string
): SavedActiveGame | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isPlainObject(raw)) {
    warnings?.push(`Dropped invalid active board object${profileLabel ? ` for ${profileLabel}` : ''}.`);
    return undefined;
  }

  if (
    !isValidFen(raw.fen) ||
    !isPieceColor(raw.playerColor) ||
    !isGamePhaseState(raw.gameState) ||
    !Array.isArray(raw.moves)
  ) {
    warnings?.push(
      `Dropped corrupted active game board${profileLabel ? ` for ${profileLabel}` : ''}.`
    );
    return undefined;
  }

  const sanitizedMoves = raw.moves
    .map(sanitizeMoveRecord)
    .filter((m): m is MoveRecord => m !== null);
  if (sanitizedMoves.length !== raw.moves.length) {
    warnings?.push(
      `Dropped active game with invalid move records${profileLabel ? ` for ${profileLabel}` : ''}.`
    );
    return undefined;
  }

  const orientation: PieceColor = isPieceColor(raw.orientation)
    ? raw.orientation
    : raw.playerColor;
  const gameStartRating = clamp(
    Math.round(finiteNumber(raw.gameStartRating, fallbackRating)),
    MIN_RATING,
    MAX_RATING
  );
  const peakInGameRating = clamp(
    Math.round(finiteNumber(raw.peakInGameRating, gameStartRating)),
    MIN_RATING,
    MAX_RATING
  );
  const defaultSparkline: RatingPoint[] = [
    {
      step: 0,
      rating: gameStartRating,
      accuracy: 74,
      label: 'Start',
    },
  ];
  const sessionSparkline = sanitizeRatingTimeline(
    raw.sessionSparkline,
    defaultSparkline,
    warnings,
    profileLabel
  );

  return {
    fen: raw.fen,
    playerColor: raw.playerColor,
    orientation,
    moves: sanitizedMoves,
    evalCpWhite:
      typeof raw.evalCpWhite === 'number' && Number.isFinite(raw.evalCpWhite)
        ? raw.evalCpWhite
        : undefined,
    gameStartRating,
    peakInGameRating,
    sessionSparkline,
    gameState: raw.gameState,
    lastCompletedSummary: sanitizeGameSummary(raw.lastCompletedSummary),
  };
}

/**
 * Ensures older or partial saved profiles cleanly adopt all dual-layer progression fields
 * and rejects or repairs any malformed nested structures.
 */
function normalizeAdaptiveStats(
  raw: Partial<AdaptiveProfile> & { experienceFloor?: number },
  warnings?: string[],
  profileLabel?: string
): AdaptiveProfile {
  const base = createInitialAdaptiveStats();
  const careerRating = clamp(
    Math.round(
      typeof raw.careerRating === 'number' && Number.isFinite(raw.careerRating)
        ? raw.careerRating
        : typeof raw.challengeRating === 'number' && Number.isFinite(raw.challengeRating)
          ? raw.challengeRating
          : base.careerRating
    ),
    MIN_RATING,
    MAX_RATING
  );
  const inGameDelta = Math.round(finiteNumber(raw.inGameDelta, 0));
  const rawFloor =
    typeof raw.careerFloor === 'number' && Number.isFinite(raw.careerFloor)
      ? raw.careerFloor
      : typeof raw.experienceFloor === 'number' && Number.isFinite(raw.experienceFloor)
        ? raw.experienceFloor
        : base.careerFloor;
  const careerFloor = clamp(Math.round(rawFloor), INITIAL_FLOOR, MAX_RATING);
  const challengeRating = Math.max(
    careerFloor,
    Math.min(MAX_RATING, careerRating + inGameDelta)
  );

  const gameHistory = Array.isArray(raw.gameHistory)
    ? raw.gameHistory
        .map(sanitizeGameSummary)
        .filter((g): g is GameSummary => g !== null)
        .map((g, idx, arr) => ({
          ...g,
          gameNumber: g.gameNumber ?? arr.length - idx,
          peakInGameRating: g.peakInGameRating ?? Math.max(g.startRating, g.endRating),
          inGameClimb:
            g.inGameClimb ?? Math.max(0, (g.peakInGameRating ?? g.endRating) - g.startRating),
          careerClimb: g.careerClimb ?? g.endRating - g.startRating,
        }))
    : [];

  let gameProgressionTimeline = Array.isArray(raw.gameProgressionTimeline)
    ? raw.gameProgressionTimeline
        .map(sanitizeGameProgressionPoint)
        .filter((pt): pt is GameProgressionPoint => pt !== null)
    : [];

  const startingRating = clamp(
    Math.round(finiteNumber(raw.startingRating, INITIAL_RATING)),
    MIN_RATING,
    MAX_RATING
  );

  if (gameProgressionTimeline.length === 0) {
    gameProgressionTimeline = [
      {
        gameNumber: 0,
        careerRating: startingRating,
        peakInGameRating: startingRating,
        accuracy: 68,
        result: 'start',
        label: 'Start',
      },
      ...[...gameHistory].reverse().map((g, i) => ({
        gameNumber: i + 1,
        careerRating: g.endRating,
        peakInGameRating: g.peakInGameRating,
        accuracy: g.accuracy,
        result: g.result,
        label: `G${i + 1}`,
      })),
    ];
  }

  let reviewQueue: MistakeDrillItem[] = Array.isArray(raw.reviewQueue)
    ? sanitizeReviewQueue(raw.reviewQueue, warnings, profileLabel)
    : [];
  if (raw.reviewQueue !== undefined && !Array.isArray(raw.reviewQueue)) {
    warnings?.push(`Repaired non-array drill queue${profileLabel ? ` for ${profileLabel}` : ''}.`);
  } else if (!Array.isArray(raw.reviewQueue) && gameHistory.length > 0) {
    // Backfill spaced-repetition drills from existing saved turning points
    for (const game of gameHistory) {
      if (game.turningPoint && isValidFen(game.turningPoint.fenBefore)) {
        const tp = game.turningPoint;
        reviewQueue = enqueueMistakeDrill(
          reviewQueue,
          createDrillFromMistake({
            fenBefore: tp.fenBefore,
            playerColor: game.playerColor,
            moveNumber: tp.moveNumber,
            playedSan: tp.playedSan,
            bestSan: tp.bestSan,
            bestFrom: tp.bestFrom,
            bestTo: tp.bestTo,
            cpl: tp.cpl,
            coachTip: tp.tip,
            phase: classifyDrillPhase(tp.moveNumber, 20),
            now: game.completedAt,
          })
        );
      }
    }
  }

  const totalMoves = Math.max(0, Math.round(finiteNumber(raw.totalMovesPlayed, 0)));
  const ratingDeviation =
    typeof raw.ratingDeviation === 'number' && Number.isFinite(raw.ratingDeviation)
      ? Math.max(MIN_RD, Math.min(MAX_RD, raw.ratingDeviation))
      : Math.max(MIN_RD, Math.round(INITIAL_RD - Math.min(95, totalMoves * 0.55)));
  const rollingAccuracy = clamp(
    Math.round(finiteNumber(raw.rollingAccuracy, base.rollingAccuracy)),
    5,
    100
  );
  const rollingCpl = clamp(Math.round(finiteNumber(raw.rollingCpl, base.rollingCpl)), 0, 600);
  const zpdZone = isZpdZone(raw.zpdZone) ? raw.zpdZone : classifyZpdZone(rollingAccuracy);
  const skills = sanitizeSkillDimensions(raw.skills, warnings, profileLabel);
  const ratingTimeline = sanitizeRatingTimeline(
    raw.ratingTimeline,
    base.ratingTimeline,
    warnings,
    profileLabel
  );

  return {
    careerRating,
    startingRating,
    careerFloor,
    inGameDelta,
    challengeRating,
    ratingDeviation,
    zpdZone,
    peakRating: clamp(
      Math.round(Math.max(finiteNumber(raw.peakRating, challengeRating), challengeRating)),
      MIN_RATING,
      MAX_RATING
    ),
    totalMovesPlayed: totalMoves,
    totalGamesPlayed: Math.max(0, Math.round(finiteNumber(raw.totalGamesPlayed, 0))),
    wins: Math.max(0, Math.round(finiteNumber(raw.wins, 0))),
    losses: Math.max(0, Math.round(finiteNumber(raw.losses, 0))),
    draws: Math.max(0, Math.round(finiteNumber(raw.draws, 0))),
    currentStreak: Math.max(0, Math.round(finiteNumber(raw.currentStreak, 0))),
    rollingAccuracy,
    rollingCpl,
    skills,
    ratingTimeline,
    gameProgressionTimeline,
    gameHistory,
    reviewQueue,
  };
}

function normalizeProfilesPayload(
  parsed: Partial<ProfilesStore>,
  warnings?: string[],
  requireProfileShape = false
): ProfilesStore | null {
  if (!isPlainObject(parsed) || !Array.isArray(parsed.profiles) || parsed.profiles.length === 0) {
    return null;
  }

  const normalizedProfiles: PlayerProfile[] = [];
  for (let idx = 0; idx < parsed.profiles.length; idx++) {
    const rawProfile = parsed.profiles[idx];
    if (!isPlainObject(rawProfile)) continue;

    const hasName = typeof rawProfile.name === 'string' && rawProfile.name.trim().length > 0;
    const hasStatsObject = isPlainObject(rawProfile.stats);
    if (requireProfileShape && !hasName && !hasStatsObject) {
      continue;
    }

    const id =
      typeof rawProfile.id === 'string' && rawProfile.id.trim().length > 0
        ? rawProfile.id
        : makeProfileId();
    const name = hasName ? (rawProfile.name as string).trim() : `Player ${idx + 1}`;
    const stats = normalizeAdaptiveStats(
      hasStatsObject ? (rawProfile.stats as Partial<AdaptiveProfile>) : {},
      warnings,
      name
    );
    const activeGame = sanitizeActiveGame(
      rawProfile.activeGame,
      stats.challengeRating,
      warnings,
      name
    );

    normalizedProfiles.push({
      id,
      name,
      accentColor:
        typeof rawProfile.accentColor === 'string' && rawProfile.accentColor.trim().length > 0
          ? rawProfile.accentColor
          : PROFILE_ACCENTS[idx % PROFILE_ACCENTS.length],
      createdAt: finiteNumber(rawProfile.createdAt, Date.now()),
      lastPlayedAt: finiteNumber(rawProfile.lastPlayedAt, Date.now()),
      stats,
      activeGame,
    });
  }

  if (normalizedProfiles.length === 0) return null;
  const hasActive = normalizedProfiles.some((p) => p.id === parsed.activeProfileId);
  return {
    schemaVersion: STORE_SCHEMA_VERSION,
    activeProfileId: hasActive ? parsed.activeProfileId! : normalizedProfiles[0].id,
    profiles: normalizedProfiles,
  };
}

export function loadProfilesStore(): ProfilesStore {
  if (typeof window === 'undefined' || !window.localStorage) {
    const defaultProfile = createPlayerProfileObject('Player 1', 0);
    return {
      schemaVersion: STORE_SCHEMA_VERSION,
      activeProfileId: defaultProfile.id,
      profiles: [defaultProfile],
    };
  }

  let rawV2: string | null = null;
  try {
    rawV2 = window.localStorage.getItem(PROFILES_STORAGE_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as Partial<ProfilesStore>;
      const normalized = normalizeProfilesPayload(parsed);
      if (normalized) {
        return normalized;
      }
      // Existing rawV2 had invalid structure — preserve raw copy before resetting
      try {
        window.localStorage.setItem(CORRUPT_BACKUP_KEY, rawV2);
      } catch {
        // Ignore backup failure
      }
    }

    // Migrate legacy single-player profile smoothly if present
    const rawLegacy = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (rawLegacy) {
      const legacy = JSON.parse(rawLegacy) as Partial<AdaptiveProfile> & { experienceFloor?: number };
      const migrated = createPlayerProfileObject('Player 1', 0);
      migrated.stats = normalizeAdaptiveStats(legacy);
      const store: ProfilesStore = {
        schemaVersion: STORE_SCHEMA_VERSION,
        activeProfileId: migrated.id,
        profiles: [migrated],
      };
      saveProfilesStore(store);
      return store;
    }
  } catch {
    if (rawV2) {
      try {
        window.localStorage.setItem(CORRUPT_BACKUP_KEY, rawV2);
      } catch {
        // Ignore backup failure
      }
    }
  }

  const defaultProfile = createPlayerProfileObject('Player 1', 0);
  const initialStore: ProfilesStore = {
    schemaVersion: STORE_SCHEMA_VERSION,
    activeProfileId: defaultProfile.id,
    profiles: [defaultProfile],
  };
  saveProfilesStore(initialStore);
  return initialStore;
}

export function saveProfilesStore(store: ProfilesStore): SaveStoreResult {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ok: true };
  }
  try {
    const payload: ProfilesStore = {
      ...store,
      schemaVersion: STORE_SCHEMA_VERSION,
    };
    window.localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(payload));
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Local browser storage is full or restricted. Recent changes may not persist.',
    };
  }
}

export function getCorruptBackupRaw(): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    return window.localStorage.getItem(CORRUPT_BACKUP_KEY);
  } catch {
    return null;
  }
}

export function hasCorruptBackup(): boolean {
  const raw = getCorruptBackupRaw();
  return typeof raw === 'string' && raw.length > 0;
}

export function clearCorruptBackup(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(CORRUPT_BACKUP_KEY);
  } catch {
    // Ignore cleanup errors
  }
}

export function getPreImportSnapshots(): PreImportSnapshot[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const rawHistory = window.localStorage.getItem(PRE_IMPORT_HISTORY_KEY);
    if (rawHistory) {
      const parsed = JSON.parse(rawHistory) as unknown;
      if (Array.isArray(parsed)) {
        const clean = parsed.filter(
          (entry): entry is PreImportSnapshot =>
            isPlainObject(entry) &&
            typeof entry.id === 'string' &&
            typeof entry.savedAt === 'number' &&
            typeof entry.rawJson === 'string' &&
            Array.isArray(entry.profileNames)
        );
        if (clean.length > 0) return clean;
      }
    }

    const rawSingle = window.localStorage.getItem(PRE_IMPORT_BACKUP_KEY);
    if (rawSingle) {
      const parsed = JSON.parse(rawSingle) as Partial<ProfilesStore>;
      const normalized = normalizeProfilesPayload(parsed);
      if (normalized) {
        return [
          {
            id: 'legacy_pre_import',
            savedAt: Date.now(),
            label: 'Previous snapshot',
            rawJson: rawSingle,
            profileNames: normalized.profiles.map((p) => p.name),
          },
        ];
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return [];
}

function savePreImportBackup(currentStore?: ProfilesStore | null, label = 'Before import'): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    let storeToSave = currentStore;
    let rawJson = '';
    if (storeToSave && Array.isArray(storeToSave.profiles) && storeToSave.profiles.length > 0) {
      rawJson = JSON.stringify(storeToSave);
    } else {
      const existingRaw = window.localStorage.getItem(PROFILES_STORAGE_KEY);
      if (!existingRaw) return;
      rawJson = existingRaw;
      try {
        storeToSave = normalizeProfilesPayload(JSON.parse(existingRaw) as Partial<ProfilesStore>);
      } catch {
        storeToSave = null;
      }
    }
    if (!rawJson) return;

    const prev = getPreImportSnapshots();
    window.localStorage.setItem(PRE_IMPORT_BACKUP_KEY, rawJson);

    const entry: PreImportSnapshot = {
      id: `pre_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      savedAt: Date.now(),
      label,
      rawJson,
      profileNames: storeToSave ? storeToSave.profiles.map((p) => p.name) : ['Saved profiles'],
    };
    const next = [entry, ...prev].slice(0, MAX_PRE_IMPORT_SNAPSHOTS);
    window.localStorage.setItem(PRE_IMPORT_HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Ignore backup quota errors
  }
}

export function restorePreImportSnapshot(snapshotId?: string): {
  ok: boolean;
  store?: ProfilesStore;
  error?: string;
} {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ok: false, error: 'Local storage unavailable.' };
  }
  const snapshots = getPreImportSnapshots();
  if (snapshots.length === 0) {
    return { ok: false, error: 'No pre-import snapshot is available.' };
  }
  const target = snapshotId
    ? snapshots.find((s) => s.id === snapshotId) ?? snapshots[0]
    : snapshots[0];

  const preview = previewProfilesImportFromJson(target.rawJson);
  if (!preview.ok || !preview.store) {
    return { ok: false, error: preview.error ?? 'Saved snapshot could not be restored.' };
  }

  const saved = saveProfilesStore(preview.store);
  if (!saved.ok) {
    return { ok: false, error: saved.error };
  }

  try {
    const remaining = snapshots.filter((s) => s.id !== target.id);
    if (remaining.length > 0) {
      window.localStorage.setItem(PRE_IMPORT_HISTORY_KEY, JSON.stringify(remaining));
      window.localStorage.setItem(PRE_IMPORT_BACKUP_KEY, remaining[0].rawJson);
    } else {
      window.localStorage.removeItem(PRE_IMPORT_HISTORY_KEY);
      window.localStorage.removeItem(PRE_IMPORT_BACKUP_KEY);
    }
  } catch {
    // Ignore cleanup failure
  }

  return { ok: true, store: preview.store };
}

function readExistingStoreForMerge(explicitCurrent?: ProfilesStore | null): ProfilesStore | null {
  if (explicitCurrent && Array.isArray(explicitCurrent.profiles) && explicitCurrent.profiles.length > 0) {
    return explicitCurrent;
  }
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(PROFILES_STORAGE_KEY);
    if (!raw) return null;
    return normalizeProfilesPayload(JSON.parse(raw) as Partial<ProfilesStore>);
  } catch {
    return null;
  }
}

function pickCollisionWinner(
  current: PlayerProfile,
  incoming: PlayerProfile,
  onCollision: MergeCollisionPolicy
): PlayerProfile {
  if (onCollision === 'prefer_backup') return incoming;
  if (onCollision === 'prefer_newer') {
    if (incoming.lastPlayedAt !== current.lastPlayedAt) {
      return incoming.lastPlayedAt > current.lastPlayedAt ? incoming : current;
    }
    return incoming.stats.totalGamesPlayed > current.stats.totalGamesPlayed ? incoming : current;
  }
  return current;
}

function mergeProfilesStores(
  existing: ProfilesStore,
  incoming: ProfilesStore,
  onCollision: MergeCollisionPolicy = 'keep_current'
): ProfilesStore {
  const incomingById = new Map(incoming.profiles.map((p) => [p.id, p]));
  const merged: PlayerProfile[] = existing.profiles.map((p) => {
    const match = incomingById.get(p.id);
    if (match) {
      incomingById.delete(p.id);
      return pickCollisionWinner(p, match, onCollision);
    }
    return p;
  });

  for (const profile of incoming.profiles) {
    if (incomingById.has(profile.id)) {
      merged.push(profile);
    }
  }

  const nextActiveId =
    onCollision === 'keep_current'
      ? existing.activeProfileId
      : merged.some((p) => p.id === incoming.activeProfileId)
        ? incoming.activeProfileId
        : existing.activeProfileId;

  return {
    schemaVersion: STORE_SCHEMA_VERSION,
    activeProfileId: nextActiveId,
    profiles: merged,
  };
}

export function previewProfilesImportFromJson(
  rawJson: string,
  currentStore?: ProfilesStore | null
): ImportPreviewResult {
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    if (!isPlainObject(parsed)) {
      return {
        ok: false,
        profilesCount: 0,
        profileNames: [],
        conflicts: [],
        warnings: [],
        error: 'Backup JSON does not contain valid profile data.',
      };
    }

    const warnings: string[] = [];
    let candidate: ProfilesStore | null = normalizeProfilesPayload(
      parsed as Partial<ProfilesStore>,
      warnings,
      true
    );

    // Also allow importing a single profile object if provided
    if (!candidate && isPlainObject(parsed.stats)) {
      candidate = normalizeProfilesPayload(
        { profiles: [parsed as unknown as PlayerProfile] },
        warnings,
        true
      );
    }

    if (!candidate) {
      return {
        ok: false,
        profilesCount: 0,
        profileNames: [],
        conflicts: [],
        warnings,
        error: 'No recoverable player profiles found in backup JSON.',
      };
    }

    const existing = readExistingStoreForMerge(currentStore);
    const existingById = new Map((existing?.profiles ?? []).map((p) => [p.id, p]));
    const conflicts: MergeConflictInfo[] = [];
    for (const incoming of candidate.profiles) {
      const current = existingById.get(incoming.id);
      if (current) {
        conflicts.push({
          id: current.id,
          name: current.name,
          currentGames: current.stats.totalGamesPlayed,
          backupGames: incoming.stats.totalGamesPlayed,
          currentLastPlayedAt: current.lastPlayedAt,
          backupLastPlayedAt: incoming.lastPlayedAt,
        });
      }
    }

    return {
      ok: true,
      store: candidate,
      profilesCount: candidate.profiles.length,
      profileNames: candidate.profiles.map((p) => p.name),
      conflicts,
      warnings,
    };
  } catch {
    return {
      ok: false,
      profilesCount: 0,
      profileNames: [],
      conflicts: [],
      warnings: [],
      error: 'Backup file could not be parsed as valid JSON.',
    };
  }
}

export function importProfilesStoreFromJson(
  rawJson: string,
  options: ImportBackupOptions = {}
): {
  ok: boolean;
  store?: ProfilesStore;
  warnings?: string[];
  error?: string;
} {
  const existingStore = readExistingStoreForMerge(options.currentStore);
  const preview = previewProfilesImportFromJson(rawJson, existingStore);
  if (!preview.ok || !preview.store) {
    return { ok: false, error: preview.error, warnings: preview.warnings };
  }

  const mode = options.mode ?? 'merge';
  const onCollision = options.onCollision ?? 'keep_current';

  if (options.backupCurrent !== false) {
    savePreImportBackup(
      existingStore,
      mode === 'replace' ? 'Before Replace All' : 'Before Merge Import'
    );
  }

  const finalStore =
    mode === 'merge' && existingStore
      ? mergeProfilesStores(existingStore, preview.store, onCollision)
      : preview.store;

  const saved = saveProfilesStore(finalStore);
  if (!saved.ok) {
    return { ok: false, error: saved.error };
  }

  // Note: do NOT clear CORRUPT_BACKUP_KEY automatically here; let the user explicitly dismiss it.
  return { ok: true, store: finalStore, warnings: preview.warnings };
}

export function getActivePlayerProfile(store: ProfilesStore): PlayerProfile {
  return store.profiles.find((p) => p.id === store.activeProfileId) ?? store.profiles[0];
}

export function addNewPlayerProfile(
  store: ProfilesStore,
  name: string,
  accentColor?: string
): ProfilesStore {
  const newProfile = createPlayerProfileObject(name, store.profiles.length, accentColor);
  return {
    activeProfileId: newProfile.id,
    profiles: [newProfile, ...store.profiles],
  };
}

export function updateProfileInStore(
  store: ProfilesStore,
  profileId: string,
  updater: (profile: PlayerProfile) => PlayerProfile
): ProfilesStore {
  return {
    ...store,
    profiles: store.profiles.map((p) => (p.id === profileId ? updater(p) : p)),
  };
}

export function renamePlayerProfile(
  store: ProfilesStore,
  profileId: string,
  newName: string
): ProfilesStore {
  const trimmed = newName.trim();
  if (!trimmed) return store;
  return updateProfileInStore(store, profileId, (p) => ({
    ...p,
    name: trimmed,
  }));
}

export function resetPlayerProfileStats(store: ProfilesStore, profileId: string): ProfilesStore {
  return updateProfileInStore(store, profileId, (p) => ({
    ...p,
    lastPlayedAt: Date.now(),
    stats: createInitialAdaptiveStats(),
    activeGame: undefined,
  }));
}

export function deletePlayerProfile(store: ProfilesStore, profileId: string): ProfilesStore {
  if (store.profiles.length <= 1) return store;
  const remaining = store.profiles.filter((p) => p.id !== profileId);
  const nextActiveId =
    store.activeProfileId === profileId ? remaining[0].id : store.activeProfileId;
  return {
    activeProfileId: nextActiveId,
    profiles: remaining,
  };
}

/**
 * Convert centipawn loss to a 0-100 move accuracy score (smooth exponential decay).
 */
export function cplToAccuracy(cpl: number): number {
  const clamped = Math.max(0, Math.min(600, cpl));
  const acc = 100 * Math.exp(-clamped / 165);
  return Math.round(Math.max(5, Math.min(100, acc)));
}

/**
 * Descriptive stage label derived from current real-time challenge rating.
 * Never a selectable preset — purely reflects where the live engine is pushing you.
 */
export function getChallengeStageLabel(rating: number): string {
  if (rating < 800) return 'Foundation';
  if (rating < 1000) return 'Developing';
  if (rating < 1200) return 'Club Pace';
  if (rating < 1420) return 'Tactical';
  if (rating < 1650) return 'Tournament';
  if (rating < 1900) return 'Candidate';
  return 'Master Pressure';
}

/**
 * Resets only the temporary within-game surge when a fresh game begins,
 * so the new match starts directly at this player's evolved multi-game Career Baseline.
 */
export function prepareStatsForNewGame(stats: AdaptiveProfile): AdaptiveProfile {
  const baseline = Math.max(stats.careerFloor, Math.min(MAX_RATING, stats.careerRating));
  return {
    ...stats,
    inGameDelta: 0,
    challengeRating: baseline,
  };
}

/**
 * Computes a strictly monotonic Career Floor driven by demonstrated wins & verified
 * skill milestones rather than raw game count (so repeated losses never ratchet
 * a learner upward).
 */
export function computeEarnedCareerFloor(params: {
  prevFloor: number;
  wins: number;
  draws: number;
  careerRating: number;
  avgAccuracy: number;
}): number {
  const { prevFloor, wins, draws, careerRating, avgAccuracy } = params;
  const milestoneFloor = INITIAL_FLOOR + wins * 22 + draws * 8;
  const verifiedSkillFloor =
    wins >= 1 && avgAccuracy >= 75 ? Math.round(careerRating * 0.85) : INITIAL_FLOOR;
  const earned = Math.min(1850, Math.max(milestoneFloor, verifiedSkillFloor));
  return Math.max(prevFloor, earned);
}

/**
 * LAYER 1: Bayesian CAT / ZPD move-by-move calibration WITHIN the current game.
 * Targets ~82% mastery (Wilson et al.'s 85% Optimal Learning Rule) using a symmetric
 * proportional controller around ZPD_TARGET_ACCURACY scaled by CAT Rating Deviation.
 * Also logs significant errors (>= 75 cp) into the SM-2 retrieval queue and builds
 * an exact PreMoveRollbackSnapshot for Retry Move.
 */
export function applyRealTimeMoveAdaptation(
  profile: AdaptiveProfile,
  params: {
    quality: MoveQuality;
    cpl: number;
    playerEvalCp: number;
    moveNumber: number;
    remainingPiecesCount: number;
    fenBefore?: string;
    playerColor?: PieceColor;
    playedSan?: string;
    bestMoveSan?: string;
    bestMoveFrom?: string;
    bestMoveTo?: string;
    coachTip?: string;
    prevPeakInGameRating?: number;
    prevSparklineLength?: number;
  }
): {
  nextProfile: AdaptiveProfile;
  ratingDelta: number;
  rollbackSnapshot: PreMoveRollbackSnapshot;
} {
  const {
    quality,
    cpl,
    playerEvalCp,
    moveNumber,
    remainingPiecesCount,
    fenBefore,
    playerColor,
    playedSan,
    bestMoveSan,
    bestMoveFrom,
    bestMoveTo,
    coachTip,
    prevPeakInGameRating = profile.challengeRating,
    prevSparklineLength = 1,
  } = params;

  const moveAccuracy = cplToAccuracy(cpl);
  const nextTotalMoves = profile.totalMovesPlayed + 1;

  // Exponentially weighted moving averages for accuracy & CPL
  const alpha = 0.14;
  const nextRollingAccuracy = Math.round(
    profile.rollingAccuracy * (1 - alpha) + moveAccuracy * alpha
  );
  const nextRollingCpl = Math.round(profile.rollingCpl * (1 - alpha) + Math.min(400, cpl) * alpha);
  const nextZpdZone = classifyZpdZone(nextRollingAccuracy);

  // Career floor stays monotonic and never rises from losing/playing alone mid-game
  const nextFloor = profile.careerFloor;

  // CAT / Glicko uncertainty multiplier: new/volatile players calibrate faster
  const rdFactor = Math.max(0.5, Math.min(1.6, profile.ratingDeviation / 85));

  // Symmetric proportional ZPD controller centered cleanly on ZPD_TARGET_ACCURACY (82%)
  const blendedAccuracy = nextRollingAccuracy * 0.7 + moveAccuracy * 0.3;
  const zpdError = blendedAccuracy - ZPD_TARGET_ACCURACY;
  const zpdDelta = zpdError * 0.28;

  // Mild board-dominance push when decisively ahead or blundering from a lost position
  let dominancePush = 0;
  if (playerEvalCp > 180) {
    dominancePush = Math.min(5, Math.round((playerEvalCp - 180) / 120));
  } else if (playerEvalCp < -380 && quality === 'blunder') {
    dominancePush = -2;
  }

  const damping = profile.challengeRating > 1700 ? 0.65 : profile.challengeRating > 1350 ? 0.8 : 1;
  const rawDelta = Math.round((zpdDelta + dominancePush) * rdFactor * damping);

  const prevEffective = profile.challengeRating;
  const minBound = Math.min(nextFloor, prevEffective);
  const nextEffective = Math.max(
    Math.max(MIN_RATING, minBound),
    Math.min(MAX_RATING, prevEffective + rawDelta)
  );
  const actualDelta = nextEffective - prevEffective;
  const nextInGameDelta = nextEffective - profile.careerRating;

  // Update CAT Rating Deviation: converges on consistent play, widens slightly on sharp surprises
  const surprise = Math.abs(moveAccuracy - profile.rollingAccuracy);
  const nextRd =
    surprise > 28
      ? Math.min(MAX_RD, Number((profile.ratingDeviation + 1.5).toFixed(1)))
      : Math.max(MIN_RD, Number((profile.ratingDeviation * 0.992).toFixed(1)));

  const nextSkills = { ...profile.skills };
  if (moveNumber <= 10) {
    nextSkills.opening = Math.round(nextSkills.opening * 0.85 + moveAccuracy * 0.15);
  }
  if (remainingPiecesCount <= 12 || moveNumber >= 28) {
    nextSkills.endgame = Math.round(nextSkills.endgame * 0.85 + moveAccuracy * 0.15);
  }
  const tacticalSignal =
    quality === 'blunder' ? 12 : quality === 'mistake' ? 42 : quality === 'inaccuracy' ? 72 : 96;
  nextSkills.tactics = Math.round(nextSkills.tactics * 0.86 + tacticalSignal * 0.14);
  nextSkills.consistency = Math.round(nextSkills.consistency * 0.88 + moveAccuracy * 0.12);

  // Enqueue significant mistakes/blunders into SM-2 spaced repetition recall queue
  let nextReviewQueue = profile.reviewQueue;
  let drillChange: PreMoveRollbackSnapshot['drillChange'];
  if (
    cpl >= 75 &&
    fenBefore &&
    playerColor &&
    playedSan &&
    bestMoveSan &&
    bestMoveFrom &&
    bestMoveTo &&
    bestMoveSan !== playedSan
  ) {
    const existingMatch = profile.reviewQueue.find(
      (item) =>
        item.fenBefore === fenBefore &&
        item.bestFrom === bestMoveFrom &&
        item.bestTo === bestMoveTo
    );
    const created = createDrillFromMistake({
      fenBefore,
      playerColor,
      moveNumber,
      playedSan,
      bestSan: bestMoveSan,
      bestFrom: bestMoveFrom,
      bestTo: bestMoveTo,
      cpl,
      coachTip: coachTip ?? `Consider ${bestMoveSan} in this position.`,
      phase: classifyDrillPhase(moveNumber, remainingPiecesCount),
    });
    nextReviewQueue = enqueueMistakeDrill(profile.reviewQueue, created);
    drillChange = existingMatch
      ? { type: 'updated', previousItem: existingMatch }
      : { type: 'inserted', id: created.id };
  }

  const evictedTimelineHead =
    profile.ratingTimeline.length >= MAX_TIMELINE_POINTS ? profile.ratingTimeline[0] : undefined;

  const rollbackSnapshot: PreMoveRollbackSnapshot = {
    careerFloor: profile.careerFloor,
    inGameDelta: profile.inGameDelta,
    challengeRating: profile.challengeRating,
    ratingDeviation: profile.ratingDeviation,
    zpdZone: profile.zpdZone,
    peakRating: profile.peakRating,
    totalMovesPlayed: profile.totalMovesPlayed,
    rollingAccuracy: profile.rollingAccuracy,
    rollingCpl: profile.rollingCpl,
    skills: { ...profile.skills },
    prevTimelineLength: profile.ratingTimeline.length,
    evictedTimelineHead,
    drillChange,
    prevPeakInGameRating,
    prevSparklineLength,
  };

  const timeline = [
    ...profile.ratingTimeline,
    {
      step: nextTotalMoves,
      rating: nextEffective,
      accuracy: nextRollingAccuracy,
      label: `M${nextTotalMoves}`,
    },
  ].slice(-MAX_TIMELINE_POINTS);

  const nextProfile: AdaptiveProfile = {
    ...profile,
    careerFloor: nextFloor,
    inGameDelta: nextInGameDelta,
    challengeRating: nextEffective,
    ratingDeviation: nextRd,
    zpdZone: nextZpdZone,
    peakRating: Math.max(profile.peakRating, nextEffective),
    totalMovesPlayed: nextTotalMoves,
    rollingAccuracy: nextRollingAccuracy,
    rollingCpl: nextRollingCpl,
    skills: nextSkills,
    ratingTimeline: timeline,
    reviewQueue: nextReviewQueue,
  };

  return { nextProfile, ratingDelta: actualDelta, rollbackSnapshot };
}

/**
 * Restores profile stats cleanly when the player clicks Retry Move so retried
 * blunders cannot inflate accuracy, ratings, or skill averages.
 */
export function revertRealTimeMoveAdaptation(
  profile: AdaptiveProfile,
  snapshot: PreMoveRollbackSnapshot
): AdaptiveProfile {
  let restoredTimeline = profile.ratingTimeline.slice(0, -1);
  if (snapshot.evictedTimelineHead && restoredTimeline.length < snapshot.prevTimelineLength) {
    restoredTimeline = [snapshot.evictedTimelineHead, ...restoredTimeline];
  } else if (restoredTimeline.length > snapshot.prevTimelineLength) {
    restoredTimeline = restoredTimeline.slice(0, snapshot.prevTimelineLength);
  }

  let restoredQueue = profile.reviewQueue;
  if (snapshot.drillChange?.type === 'inserted') {
    const addedId = snapshot.drillChange.id;
    restoredQueue = profile.reviewQueue.filter((item) => item.id !== addedId);
  } else if (snapshot.drillChange?.type === 'updated') {
    const prevItem = snapshot.drillChange.previousItem;
    restoredQueue = profile.reviewQueue.map((item) =>
      item.id === prevItem.id ? prevItem : item
    );
  }

  return {
    ...profile,
    careerFloor: snapshot.careerFloor,
    inGameDelta: snapshot.inGameDelta,
    challengeRating: snapshot.challengeRating,
    ratingDeviation: snapshot.ratingDeviation,
    zpdZone: snapshot.zpdZone,
    peakRating: snapshot.peakRating,
    totalMovesPlayed: snapshot.totalMovesPlayed,
    rollingAccuracy: snapshot.rollingAccuracy,
    rollingCpl: snapshot.rollingCpl,
    skills: { ...snapshot.skills },
    ratingTimeline: restoredTimeline,
    reviewQueue: restoredQueue,
  };
}

/**
 * LAYER 2: Multi-game progression calibration at the end of every match.
 * Consolidates part of your within-game surge PLUS multi-game experience climb,
 * match outcome, accuracy, and win streak into your permanent `careerRating`.
 */
export function finalizeGameInProfile(
  profile: AdaptiveProfile,
  params: {
    playerColor: PieceColor;
    result: 'win' | 'loss' | 'draw';
    endReason: string;
    moves: MoveRecord[];
    startRating: number;
    peakInGameRating: number;
  }
): { nextProfile: AdaptiveProfile; summary: GameSummary; careerDelta: number } {
  const { playerColor, result, endReason, moves, startRating, peakInGameRating } = params;
  const playerMoves = moves.filter((m) => m.isPlayerMove);
  const analysedMoves = playerMoves.filter((m) => typeof m.cpl === 'number');

  const bestMoves = playerMoves.filter((m) => m.quality === 'best').length;
  const inaccuracies = playerMoves.filter((m) => m.quality === 'inaccuracy').length;
  const mistakes = playerMoves.filter((m) => m.quality === 'mistake').length;
  const blunders = playerMoves.filter((m) => m.quality === 'blunder').length;

  const avgAccuracy =
    analysedMoves.length > 0
      ? Math.round(
          analysedMoves.reduce((sum, m) => sum + cplToAccuracy(m.cpl!), 0) / analysedMoves.length
        )
      : profile.rollingAccuracy;

  let turningPoint: TurningPoint | undefined;
  const significantErrors = analysedMoves
    .filter((m) => (m.cpl ?? 0) >= 85 && m.bestMoveSan && m.bestMoveFrom && m.bestMoveTo)
    .sort((a, b) => (b.cpl ?? 0) - (a.cpl ?? 0));

  if (significantErrors.length > 0) {
    const worst = significantErrors[0];
    turningPoint = {
      ply: worst.ply,
      moveNumber: worst.moveNumber,
      fenBefore: worst.fenBefore,
      playedSan: worst.san,
      bestSan: worst.bestMoveSan!,
      bestFrom: worst.bestMoveFrom!,
      bestTo: worst.bestMoveTo!,
      cpl: worst.cpl ?? 0,
      tip: worst.coachTip ?? `Consider ${worst.bestMoveSan} in this position.`,
    };
  }

  const nextGamesPlayed = profile.totalGamesPlayed + 1;
  const nextWins = profile.wins + (result === 'win' ? 1 : 0);
  const nextLosses = profile.losses + (result === 'loss' ? 1 : 0);
  const nextDraws = profile.draws + (result === 'draw' ? 1 : 0);
  const nextStreak = result === 'win' ? profile.currentStreak + 1 : 0;

  // Monotonic skill-verified floor (wins, draws, or verified accuracy plateau)
  const nextFloor = computeEarnedCareerFloor({
    prevFloor: profile.careerFloor,
    wins: nextWins,
    draws: nextDraws,
    careerRating: profile.careerRating,
    avgAccuracy,
  });

  // Consolidate positive within-game surge into permanent Career Rating
  const positiveInGameSurge = Math.max(0, profile.challengeRating - startRating);
  const surgeCarryOver = Math.round(positiveInGameSurge * 0.42);

  // CAT uncertainty gain scales how decisively this completed match updates the baseline
  const rdGain = Math.max(0.6, Math.min(1.45, profile.ratingDeviation / 80));
  const meaningfulGame = playerMoves.length >= 4;
  const experienceStep = meaningfulGame && avgAccuracy >= 68 ? 10 : meaningfulGame ? 4 : 2;
  const streakBonus = nextStreak >= 2 ? Math.min(24, (nextStreak - 1) * 9) : 0;

  let outcomeStep = 0;
  if (result === 'win') {
    outcomeStep = Math.round(18 + (avgAccuracy / 100) * 24) + streakBonus;
  } else if (result === 'draw') {
    outcomeStep = Math.round(8 + (avgAccuracy / 100) * 14);
  } else {
    // ZPD loss calibration: high-accuracy losses nudge upward; low-accuracy losses ease down to restore ZPD
    outcomeStep = avgAccuracy >= 75 ? 8 : avgAccuracy >= 64 ? 0 : -14;
  }

  const careerDamping = profile.careerRating > 1750 ? 0.65 : profile.careerRating > 1400 ? 0.8 : 1;
  const rawCareerStep = Math.round(
    (experienceStep + outcomeStep * rdGain + surgeCarryOver) * careerDamping
  );

  const nextCareerRating = Math.max(
    nextFloor,
    Math.min(MAX_RATING, profile.careerRating + rawCareerStep)
  );
  const actualCareerDelta = nextCareerRating - profile.careerRating;
  const resolvedPeak = Math.max(peakInGameRating, profile.challengeRating, nextCareerRating);
  const nextRd = Math.max(MIN_RD, Math.round(profile.ratingDeviation * 0.9));

  const summary: GameSummary = {
    id: `game_${Date.now()}`,
    completedAt: Date.now(),
    gameNumber: nextGamesPlayed,
    playerColor,
    result,
    endReason,
    movesCount: playerMoves.length,
    accuracy: avgAccuracy,
    startRating,
    peakInGameRating: resolvedPeak,
    endRating: nextCareerRating,
    inGameClimb: Math.max(0, resolvedPeak - startRating),
    careerClimb: actualCareerDelta,
    bestMoves,
    inaccuracies,
    mistakes,
    blunders,
    turningPoint,
  };

  const nextTimeline = [
    ...profile.ratingTimeline,
    {
      step: profile.totalMovesPlayed,
      rating: nextCareerRating,
      accuracy: avgAccuracy,
      label: `G${nextGamesPlayed}`,
    },
  ].slice(-MAX_TIMELINE_POINTS);

  const nextGameProgression = [
    ...profile.gameProgressionTimeline,
    {
      gameNumber: nextGamesPlayed,
      careerRating: nextCareerRating,
      peakInGameRating: resolvedPeak,
      accuracy: avgAccuracy,
      result,
      label: `G${nextGamesPlayed}`,
    },
  ].slice(-60);

  const nextProfile: AdaptiveProfile = {
    ...profile,
    careerRating: nextCareerRating,
    careerFloor: nextFloor,
    inGameDelta: 0,
    challengeRating: nextCareerRating,
    ratingDeviation: nextRd,
    zpdZone: classifyZpdZone(profile.rollingAccuracy),
    peakRating: Math.max(profile.peakRating, resolvedPeak),
    totalGamesPlayed: nextGamesPlayed,
    wins: nextWins,
    losses: nextLosses,
    draws: nextDraws,
    currentStreak: nextStreak,
    ratingTimeline: nextTimeline,
    gameProgressionTimeline: nextGameProgression,
    gameHistory: [summary, ...profile.gameHistory].slice(0, 40),
  };

  return { nextProfile, summary, careerDelta: actualCareerDelta };
}

/**
 * Applies an SM-2 spaced retrieval practice outcome to the player's drill queue
 * and reinforces the corresponding phase skill dimension.
 */
export function applyDrillOutcomeToProfile(
  profile: AdaptiveProfile,
  drillId: string,
  grade: Sm2Grade,
  now = Date.now()
): AdaptiveProfile {
  let targetPhase: MistakeDrillItem['phase'] | null = null;
  const nextQueue = profile.reviewQueue.map((item) => {
    if (item.id !== drillId) return item;
    targetPhase = item.phase;
    return applySm2Review(item, grade, now);
  });

  if (!targetPhase || grade < 3) {
    return {
      ...profile,
      reviewQueue: nextQueue,
    };
  }

  const boost = grade === 5 ? 2 : 1;
  const nextSkills = {
    ...profile.skills,
    [targetPhase]: Math.min(99, profile.skills[targetPhase] + boost),
    consistency: Math.min(99, profile.skills.consistency + 1),
  };

  return {
    ...profile,
    skills: nextSkills,
    reviewQueue: nextQueue,
  };
}
