import type {
  AdaptiveProfile,
  GameSummary,
  MistakeDrillItem,
  MoveQuality,
  MoveRecord,
  PieceColor,
  PlayerProfile,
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
const PROFILES_STORAGE_KEY = 'ascent_chess_profiles_v2';
const INITIAL_RATING = 650;
const MIN_RATING = 520;
const MAX_RATING = 2300;
const MAX_TIMELINE_POINTS = 140;
const INITIAL_RD = 140;
const MIN_RD = 35;
const MAX_RD = 150;
export const ZPD_TARGET_ACCURACY = 82;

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
    careerFloor: 620,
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

export function loadProfilesStore(): ProfilesStore {
  try {
    const rawV2 = window.localStorage.getItem(PROFILES_STORAGE_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as ProfilesStore;
      if (Array.isArray(parsed.profiles) && parsed.profiles.length > 0) {
        const normalizedProfiles = parsed.profiles.map((p, idx) => ({
          ...p,
          accentColor: p.accentColor || PROFILE_ACCENTS[idx % PROFILE_ACCENTS.length],
          stats: normalizeAdaptiveStats(p.stats),
        }));
        const hasActive = normalizedProfiles.some((p) => p.id === parsed.activeProfileId);
        return {
          activeProfileId: hasActive ? parsed.activeProfileId : normalizedProfiles[0].id,
          profiles: normalizedProfiles,
        };
      }
    }

    // Migrate legacy single-player profile smoothly if present
    const rawLegacy = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (rawLegacy) {
      const legacy = JSON.parse(rawLegacy) as Partial<AdaptiveProfile> & { experienceFloor?: number };
      const migrated = createPlayerProfileObject('Player 1', 0);
      migrated.stats = normalizeAdaptiveStats(legacy);
      const store: ProfilesStore = {
        activeProfileId: migrated.id,
        profiles: [migrated],
      };
      saveProfilesStore(store);
      return store;
    }
  } catch {
    // Fallback cleanly to initial store
  }

  const defaultProfile = createPlayerProfileObject('Player 1', 0);
  const initialStore: ProfilesStore = {
    activeProfileId: defaultProfile.id,
    profiles: [defaultProfile],
  };
  saveProfilesStore(initialStore);
  return initialStore;
}

export function saveProfilesStore(store: ProfilesStore): void {
  try {
    window.localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors cleanly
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
 * LAYER 1: Bayesian CAT / ZPD move-by-move calibration WITHIN the current game.
 * Targets ~82% mastery (Wilson et al.'s 85% Optimal Learning Rule) scaled by
 * current Rating Deviation (uncertainty). Also logs significant errors (>= 75 cp)
 * into the SM-2 spaced-repetition retrieval queue.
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
  }
): { nextProfile: AdaptiveProfile; ratingDelta: number } {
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
  } = params;
  const moveAccuracy = cplToAccuracy(cpl);
  const nextTotalMoves = profile.totalMovesPlayed + 1;

  // Exponentially weighted moving averages for accuracy & skill dimensions
  const alpha = 0.14;
  const nextRollingAccuracy = Math.round(
    profile.rollingAccuracy * (1 - alpha) + moveAccuracy * alpha
  );
  const nextRollingCpl = Math.round(profile.rollingCpl * (1 - alpha) + Math.min(400, cpl) * alpha);
  const nextZpdZone = classifyZpdZone(nextRollingAccuracy);

  // Permanent floor rises only when learner sustains healthy accuracy (~72%+) or wins games
  const nextFloor = Math.min(
    1850,
    Math.round(
      580 +
        profile.wins * 24 +
        profile.draws * 10 +
        profile.totalGamesPlayed * 8 +
        (nextRollingAccuracy >= 72 ? nextTotalMoves * 0.25 : 0)
    )
  );

  // CAT / Glicko uncertainty multiplier: new/volatile players calibrate faster
  const rdFactor = Math.max(0.5, Math.min(1.6, profile.ratingDeviation / 85));

  // ZPD error relative to the ~82% mastery sweet spot
  const zpdError = moveAccuracy - ZPD_TARGET_ACCURACY;
  let zpdDelta = 0;
  if (zpdError >= 0) {
    // Above 82%: accelerate upward toward tougher play
    zpdDelta = zpdError * 0.44 + 2.4;
  } else if (quality === 'strong' || quality === 'inaccuracy') {
    // Inside or just below sweet spot: gentle calibration without punishing minor slips
    zpdDelta = nextRollingAccuracy >= 72 ? 0.6 + zpdError * 0.08 : zpdError * 0.16;
  } else {
    // Mistakes & blunders: step down toward ZPD so learner regains pattern mastery
    zpdDelta = zpdError * 0.24;
  }

  // Board dominance pressure: if outplaying the opponent, tighten immediately
  let dominancePush = 0;
  if (playerEvalCp > 140) {
    dominancePush = Math.min(8, Math.round((playerEvalCp - 140) / 100));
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
    nextReviewQueue = enqueueMistakeDrill(
      profile.reviewQueue,
      createDrillFromMistake({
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
      })
    );
  }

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

  return { nextProfile, ratingDelta: actualDelta };
}

/**
 * LAYER 2: Multi-game progression calibration at the end of every match.
 * Consolidates part of your within-game surge PLUS multi-game experience climb,
 * match outcome, accuracy, and win streak into your permanent `careerRating`
 * so difficulty unmistakably increases over a period of multiple games.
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

  const bestMoves = playerMoves.filter((m) => m.quality === 'best').length;
  const inaccuracies = playerMoves.filter((m) => m.quality === 'inaccuracy').length;
  const mistakes = playerMoves.filter((m) => m.quality === 'mistake').length;
  const blunders = playerMoves.filter((m) => m.quality === 'blunder').length;

  const avgAccuracy =
    playerMoves.length > 0
      ? Math.round(
          playerMoves.reduce((sum, m) => sum + cplToAccuracy(m.cpl ?? 0), 0) / playerMoves.length
        )
      : profile.rollingAccuracy;

  let turningPoint: TurningPoint | undefined;
  const significantErrors = playerMoves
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

  // Permanent multi-game floor grows with wins, draws, and sustained ZPD accuracy
  const nextFloor = Math.min(
    1850,
    Math.round(
      580 +
        nextWins * 24 +
        nextDraws * 10 +
        nextGamesPlayed * 8 +
        (avgAccuracy >= 72 ? profile.totalMovesPlayed * 0.25 : 0)
    )
  );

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
