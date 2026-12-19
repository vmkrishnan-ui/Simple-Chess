import type {
  AdaptiveProfile,
  GameSummary,
  MistakeDrillItem,
  MoveQuality,
  MoveRecord,
  PieceColor,
  PlayerProfile,
  PreMoveRollbackSnapshot,
  ProfilesStore,
  SavedActiveGame,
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
export const STORE_SCHEMA_VERSION = 2;
export const INITIAL_RATING = 650;
export const INITIAL_FLOOR = 580;
export const MIN_RATING = 550;
export const MAX_RATING = 2300;
const MAX_TIMELINE_POINTS = 140;
const INITIAL_RD = 140;
const MIN_RD = 35;
const MAX_RD = 150;
export const ZPD_TARGET_ACCURACY = 82;

export interface SaveStoreResult {
  ok: boolean;
  error?: string;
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

/**
 * Ensures older or partial saved profiles cleanly adopt all dual-layer progression fields.
 */
function normalizeAdaptiveStats(raw: Partial<AdaptiveProfile> & { experienceFloor?: number }): AdaptiveProfile {
  const base = createInitialAdaptiveStats();
  const careerRating =
    typeof raw.careerRating === 'number'
      ? raw.careerRating
      : typeof raw.challengeRating === 'number'
        ? raw.challengeRating
        : base.careerRating;
  const inGameDelta = typeof raw.inGameDelta === 'number' ? raw.inGameDelta : 0;
  const careerFloor =
    typeof raw.careerFloor === 'number'
      ? raw.careerFloor
      : typeof raw.experienceFloor === 'number'
        ? raw.experienceFloor
        : base.careerFloor;
  const challengeRating = Math.max(
    careerFloor,
    Math.min(MAX_RATING, careerRating + inGameDelta)
  );

  const gameHistory = Array.isArray(raw.gameHistory)
    ? raw.gameHistory.map((g, idx, arr) => ({
        ...g,
        gameNumber: g.gameNumber ?? arr.length - idx,
        peakInGameRating: g.peakInGameRating ?? Math.max(g.startRating, g.endRating),
        inGameClimb: g.inGameClimb ?? Math.max(0, (g.peakInGameRating ?? g.endRating) - g.startRating),
        careerClimb: g.careerClimb ?? g.endRating - g.startRating,
      }))
    : [];

  let gameProgressionTimeline = Array.isArray(raw.gameProgressionTimeline)
    ? raw.gameProgressionTimeline
    : [];

  if (gameProgressionTimeline.length === 0) {
    gameProgressionTimeline = [
      {
        gameNumber: 0,
        careerRating: raw.startingRating ?? INITIAL_RATING,
        peakInGameRating: raw.startingRating ?? INITIAL_RATING,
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

  let reviewQueue: MistakeDrillItem[] = Array.isArray(raw.reviewQueue) ? raw.reviewQueue : [];
  if (!Array.isArray(raw.reviewQueue) && gameHistory.length > 0) {
    // Backfill spaced-repetition drills from existing saved turning points
    for (const game of gameHistory) {
      if (game.turningPoint) {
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

  const totalMoves = typeof raw.totalMovesPlayed === 'number' ? raw.totalMovesPlayed : 0;
  const ratingDeviation =
    typeof raw.ratingDeviation === 'number'
      ? Math.max(MIN_RD, Math.min(MAX_RD, raw.ratingDeviation))
      : Math.max(MIN_RD, Math.round(INITIAL_RD - Math.min(95, totalMoves * 0.55)));
  const rollingAccuracy =
    typeof raw.rollingAccuracy === 'number' ? raw.rollingAccuracy : base.rollingAccuracy;
  const zpdZone = raw.zpdZone ?? classifyZpdZone(rollingAccuracy);

  return {
    ...base,
    ...raw,
    careerRating,
    startingRating: raw.startingRating ?? INITIAL_RATING,
    careerFloor,
    inGameDelta,
    challengeRating,
    ratingDeviation,
    zpdZone,
    peakRating: Math.max(raw.peakRating ?? challengeRating, challengeRating),
    ratingTimeline:
      Array.isArray(raw.ratingTimeline) && raw.ratingTimeline.length > 0
        ? raw.ratingTimeline
        : base.ratingTimeline,
    gameProgressionTimeline,
    gameHistory,
    reviewQueue,
  };
}

function normalizeProfilesPayload(parsed: Partial<ProfilesStore>): ProfilesStore | null {
  if (!Array.isArray(parsed.profiles) || parsed.profiles.length === 0) {
    return null;
  }

  const normalizedProfiles: PlayerProfile[] = [];
  for (let idx = 0; idx < parsed.profiles.length; idx++) {
    const rawProfile = parsed.profiles[idx];
    if (!rawProfile || typeof rawProfile !== 'object') continue;
    const id =
      typeof rawProfile.id === 'string' && rawProfile.id.trim().length > 0
        ? rawProfile.id
        : makeProfileId();
    const name =
      typeof rawProfile.name === 'string' && rawProfile.name.trim().length > 0
        ? rawProfile.name.trim()
        : `Player ${idx + 1}`;
    normalizedProfiles.push({
      ...rawProfile,
      id,
      name,
      accentColor: rawProfile.accentColor || PROFILE_ACCENTS[idx % PROFILE_ACCENTS.length],
      createdAt: typeof rawProfile.createdAt === 'number' ? rawProfile.createdAt : Date.now(),
      lastPlayedAt:
        typeof rawProfile.lastPlayedAt === 'number' ? rawProfile.lastPlayedAt : Date.now(),
      stats: normalizeAdaptiveStats(
        rawProfile.stats && typeof rawProfile.stats === 'object' ? rawProfile.stats : {}
      ),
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

export function importProfilesStoreFromJson(rawJson: string): {
  ok: boolean;
  store?: ProfilesStore;
  error?: string;
} {
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'Backup JSON does not contain valid profile data.' };
    }

    let candidate: ProfilesStore | null = normalizeProfilesPayload(parsed as Partial<ProfilesStore>);

    // Also allow importing a single profile object if provided
    if (!candidate && 'stats' in parsed && typeof (parsed as PlayerProfile).stats === 'object') {
      candidate = normalizeProfilesPayload({
        profiles: [parsed as PlayerProfile],
      });
    }

    if (!candidate) {
      return { ok: false, error: 'No recoverable player profiles found in backup JSON.' };
    }

    const saved = saveProfilesStore(candidate);
    if (!saved.ok) {
      return { ok: false, error: saved.error };
    }
    clearCorruptBackup();
    return { ok: true, store: candidate };
  } catch {
    return { ok: false, error: 'Backup file could not be parsed as valid JSON.' };
  }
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
