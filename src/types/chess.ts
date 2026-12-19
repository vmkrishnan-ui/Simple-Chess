export type PieceColor = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type GamePhaseState = 'PLAYING' | 'GAME_OVER';
export type MoveQuality = 'best' | 'strong' | 'inaccuracy' | 'mistake' | 'blunder';
export type ZpdZone = 'consolidating' | 'optimal_zpd' | 'accelerating';
export type SkillPhase = 'opening' | 'tactics' | 'endgame';

export interface MistakeDrillItem {
  id: string;
  fenBefore: string;
  playerColor: PieceColor;
  moveNumber: number;
  playedSan: string;
  bestSan: string;
  bestFrom: string;
  bestTo: string;
  cpl: number;
  coachTip: string;
  phase: SkillPhase;
  createdAt: number;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewAt: number;
  lastReviewedAt?: number;
  attempts: number;
  solvedCount: number;
}

export interface PreMoveRollbackSnapshot {
  careerFloor: number;
  inGameDelta: number;
  challengeRating: number;
  ratingDeviation: number;
  zpdZone: ZpdZone;
  peakRating: number;
  totalMovesPlayed: number;
  rollingAccuracy: number;
  rollingCpl: number;
  skills: SkillDimensions;
  prevTimelineLength: number;
  evictedTimelineHead?: RatingPoint;
  drillChange?:
    | { type: 'inserted'; id: string }
    | { type: 'updated'; previousItem: MistakeDrillItem };
  prevPeakInGameRating: number;
  prevSparklineLength: number;
}

export interface MoveRecord {
  id: string;
  ply: number;
  moveNumber: number;
  color: PieceColor;
  san: string;
  from: string;
  to: string;
  piece: PieceType;
  captured?: PieceType;
  promotion?: PieceType;
  fenBefore: string;
  fenAfter: string;
  evalCpWhite: number; // Centipawns from White's perspective
  isPlayerMove: boolean;
  cpl?: number;
  quality?: MoveQuality;
  bestMoveSan?: string;
  bestMoveFrom?: string;
  bestMoveTo?: string;
  coachTip?: string;
  challengeRatingAfter: number;
  ratingDelta: number;
  rollbackSnapshot?: PreMoveRollbackSnapshot;
}

export interface TurningPoint {
  ply: number;
  moveNumber: number;
  fenBefore: string;
  playedSan: string;
  bestSan: string;
  bestFrom: string;
  bestTo: string;
  cpl: number;
  tip: string;
}

export interface GameSummary {
  id: string;
  completedAt: number;
  gameNumber: number;
  playerColor: PieceColor;
  result: 'win' | 'loss' | 'draw';
  endReason: string;
  movesCount: number;
  accuracy: number;
  startRating: number;
  peakInGameRating: number;
  endRating: number; // New career baseline for next game
  inGameClimb: number;
  careerClimb: number;
  bestMoves: number;
  inaccuracies: number;
  mistakes: number;
  blunders: number;
  turningPoint?: TurningPoint;
}

export interface RatingPoint {
  step: number;
  rating: number;
  accuracy: number;
  label: string;
  secondaryRating?: number; // Optional peak rating in multi-game view
}

export interface GameProgressionPoint {
  gameNumber: number;
  careerRating: number;
  peakInGameRating: number;
  accuracy: number;
  result: 'start' | 'win' | 'loss' | 'draw';
  label: string;
}

export interface SkillDimensions {
  opening: number;
  tactics: number;
  endgame: number;
  consistency: number;
}

export interface AdaptiveProfile {
  /** Permanent baseline rating that carries over and climbs across multiple games */
  careerRating: number;
  /** Initial starting rating when this player profile was created */
  startingRating: number;
  /** Rising permanent floor across games so multi-game difficulty steadily climbs */
  careerFloor: number;
  /** Real-time difficulty surge accumulated within the current active game */
  inGameDelta: number;
  /** Effective live rating right now (careerRating + inGameDelta) */
  challengeRating: number;
  /** CAT/Glicko-style uncertainty (rating deviation) calibrating adaptation speed */
  ratingDeviation: number;
  /** Current Zone of Proximal Development band relative to ~82% mastery target */
  zpdZone: ZpdZone;
  /** Highest real-time strength ever faced by this player */
  peakRating: number;
  totalMovesPlayed: number;
  totalGamesPlayed: number;
  wins: number;
  losses: number;
  draws: number;
  currentStreak: number;
  rollingAccuracy: number;
  rollingCpl: number;
  skills: SkillDimensions;
  ratingTimeline: RatingPoint[];
  gameProgressionTimeline: GameProgressionPoint[];
  gameHistory: GameSummary[];
  /** SM-2 spaced repetition retrieval queue built from significant mistakes */
  reviewQueue: MistakeDrillItem[];
}

export interface SavedActiveGame {
  fen: string;
  playerColor: PieceColor;
  orientation: PieceColor;
  moves: MoveRecord[];
  evalCpWhite?: number;
  gameStartRating: number;
  peakInGameRating: number;
  sessionSparkline: RatingPoint[];
  gameState: GamePhaseState;
  lastCompletedSummary: GameSummary | null;
}

export interface PlayerProfile {
  id: string;
  name: string;
  accentColor: string;
  createdAt: number;
  lastPlayedAt: number;
  stats: AdaptiveProfile;
  activeGame?: SavedActiveGame;
}

export interface ProfilesStore {
  schemaVersion?: number;
  activeProfileId: string;
  profiles: PlayerProfile[];
}

export interface PlayerMoveAnalysis {
  evalBeforeWhite: number;
  evalAfterWhite: number;
  cpl: number;
  quality: MoveQuality;
  bestMoveSan: string;
  bestMoveFrom: string;
  bestMoveTo: string;
  coachTip: string;
}

export interface BotMoveComputation {
  from: string;
  to: string;
  promotion?: PieceType;
  san: string;
  evalAfterWhite: number;
  depthReached: number;
  nodesSearched: number;
  bookMove: boolean;
  chosenRank: number;
  totalCandidates: number;
}

export interface ScoredMoveDTO {
  san: string;
  from: string;
  to: string;
  promotion?: PieceType;
  score: number;
}

export interface LocalComputeCapabilities {
  cpuCores: number;
  workerThreads: number;
  gpuBackend: 'WebGPU Compute' | 'WebGL2 Hardware' | 'Standard Compositor';
  gpuLabel: string;
  offlineReady: boolean;
}

export interface EngineWorkerRequest {
  id: number;
  type: 'ANALYZE_PLAYER_MOVE' | 'COMPUTE_BOT_MOVE' | 'EVALUATE_MOVE_SUBSET';
  fenBefore: string;
  fenAfter?: string;
  moveFrom?: string;
  moveTo?: string;
  movePromotion?: PieceType;
  playerColor?: PieceColor;
  challengeRating: number;
  moveHistorySan?: string[];
  moveSubsetSans?: string[];
}

export interface EngineWorkerResponse {
  id: number;
  type: 'ANALYZE_PLAYER_MOVE' | 'COMPUTE_BOT_MOVE' | 'EVALUATE_MOVE_SUBSET';
  analysis?: PlayerMoveAnalysis;
  botMove?: BotMoveComputation;
  subsetResult?: {
    candidates: ScoredMoveDTO[];
    depthReached: number;
    nodesSearched: number;
  };
  error?: string;
}
