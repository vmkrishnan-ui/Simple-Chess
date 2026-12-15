import type {
  AdaptiveProfile,
  GameSummary,
  MoveQuality,
  MoveRecord,
  PieceColor,
  PlayerProfile,
  ProfilesStore,
  SavedActiveGame,
  TurningPoint,
} from '../types/chess';

const LEGACY_STORAGE_KEY = 'ascent_chess_profile_v1';
const PROFILES_STORAGE_KEY = 'ascent_chess_profiles_v2';
const INITIAL_RATING = 650;
const MAX_RATING = 2300;
const MAX_TIMELINE_POINTS = 140;

export const PROFILE_ACCENTS = [
  '#D4A048', // Burnished brass
  '#4EA874', // Tournament sage
  '#7D9BC1', // Steel slate
  '#C87D65', // Warm walnut clay
  '#A78BB8', // Muted plum
];

export function createInitialAdaptiveStats(): AdaptiveProfile {
  return {
    careerRating: INITIAL_RATING,
    startingRating: INITIAL_RATING,
    careerFloor: 620,
    inGameDelta: 0,
    challengeRating: INITIAL_RATING,
    peakRating: INITIAL_RATING,
    totalMovesPlayed: 0,
    totalGamesPlayed: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    currentStreak: 0,
    rollingAccuracy: 68,
    rollingCpl: 95,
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
        accuracy: 68,
        label: 'Start',
      },
    ],
    gameProgressionTimeline: [
      {
        gameNumber: 0,
        careerRating: INITIAL_RATING,
        peakInGameRating: INITIAL_RATING,
        accuracy: 68,
        result: 'start',
        label: 'Start',
      },
    ],
    gameHistory: [],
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

  return {
    ...base,
    ...raw,
    careerRating,
    startingRating: raw.startingRating ?? INITIAL_RATING,
    careerFloor,
    inGameDelta,
    challengeRating,
    peakRating: Math.max(raw.peakRating ?? challengeRating, challengeRating),
    ratingTimeline:
      Array.isArray(raw.ratingTimeline) && raw.ratingTimeline.length > 0
        ? raw.ratingTimeline
        : base.ratingTimeline,
    gameProgressionTimeline,
    gameHistory,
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
  const next: ProfilesStore = {
    activeProfileId: newProfile.id,
    profiles: [newProfile, ...store.profiles],
  };
  saveProfilesStore(next);
  return next;
}

export function updateProfileInStore(
  store: ProfilesStore,
  profileId: string,
  updater: (profile: PlayerProfile) => PlayerProfile
): ProfilesStore {
  const next: ProfilesStore = {
    ...store,
    profiles: store.profiles.map((p) => (p.id === profileId ? updater(p) : p)),
  };
  saveProfilesStore(next);
  return next;
}

export function saveActiveGameSnapshot(
  store: ProfilesStore,
  profileId: string,
  activeGame: SavedActiveGame
): ProfilesStore {
  return updateProfileInStore(store, profileId, (p) => ({
    ...p,
    lastPlayedAt: Date.now(),
    activeGame,
  }));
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
  const next: ProfilesStore = {
    activeProfileId: nextActiveId,
    profiles: remaining,
  };
  saveProfilesStore(next);
  return next;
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
 * LAYER 1: Real-time move-by-move adaptation WITHIN the current game.
 * Every move dynamically shifts `inGameDelta` (and effective `challengeRating`),
 * while also gently raising `careerFloor` as total move experience grows.
 */
export function applyRealTimeMoveAdaptation(
  profile: AdaptiveProfile,
  params: {
    quality: MoveQuality;
    cpl: number;
    playerEvalCp: number;
    moveNumber: number;
    remainingPiecesCount: number;
  }
): { nextProfile: AdaptiveProfile; ratingDelta: number } {
  const { quality, cpl, playerEvalCp, moveNumber, remainingPiecesCount } = params;
  const moveAccuracy = cplToAccuracy(cpl);
  const nextTotalMoves = profile.totalMovesPlayed + 1;

  // Permanent floor rises slowly with cumulative moves AND completed games
  const nextFloor = Math.min(
    1900,
    Math.round(
      620 +
        profile.totalGamesPlayed * 18 +
        profile.wins * 22 +
        profile.draws * 10 +
        nextTotalMoves * 0.45
    )
  );

  // Move-quality real-time push within the current game
  let qualityDelta = 0;
  switch (quality) {
    case 'best':
      qualityDelta = 10;
      break;
    case 'strong':
      qualityDelta = 5;
      break;
    case 'inaccuracy':
      qualityDelta = 1;
      break;
    case 'mistake':
      qualityDelta = -3;
      break;
    case 'blunder':
      qualityDelta = -7;
      break;
  }

  // Gentle continuous upward drift as the game deepens
  const continuousDrift = 1.8;

  // Pressure adjustment: if you are outplaying the opponent on the board, it tightens immediately
  let dominancePush = 0;
  if (playerEvalCp > 140) {
    dominancePush = Math.min(12, Math.round((playerEvalCp - 140) / 80));
  } else if (playerEvalCp < -380 && quality === 'blunder') {
    dominancePush = -2;
  }

  const damping = profile.challengeRating > 1700 ? 0.65 : profile.challengeRating > 1350 ? 0.8 : 1;
  const rawDelta = Math.round((qualityDelta + continuousDrift + dominancePush) * damping);

  const prevEffective = profile.challengeRating;
  const nextEffective = Math.max(
    nextFloor,
    Math.min(MAX_RATING, prevEffective + rawDelta)
  );
  const actualDelta = nextEffective - prevEffective;
  const nextInGameDelta = nextEffective - profile.careerRating;

  // Exponentially weighted moving averages for accuracy & skill dimensions
  const alpha = 0.14;
  const nextRollingAccuracy = Math.round(
    profile.rollingAccuracy * (1 - alpha) + moveAccuracy * alpha
  );
  const nextRollingCpl = Math.round(profile.rollingCpl * (1 - alpha) + Math.min(400, cpl) * alpha);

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
    peakRating: Math.max(profile.peakRating, nextEffective),
    totalMovesPlayed: nextTotalMoves,
    rollingAccuracy: nextRollingAccuracy,
    rollingCpl: nextRollingCpl,
    skills: nextSkills,
    ratingTimeline: timeline,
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

  // Permanent multi-game floor increases with every completed game played
  const nextFloor = Math.min(
    1900,
    Math.round(
      620 +
        nextGamesPlayed * 18 +
        nextWins * 22 +
        nextDraws * 10 +
        profile.totalMovesPlayed * 0.45
    )
  );

  // Consolidate a meaningful share of positive within-game surge into permanent Career Rating
  const positiveInGameSurge = Math.max(0, profile.challengeRating - startRating);
  const surgeCarryOver = Math.round(positiveInGameSurge * 0.42);

  // Multi-game baseline climb: completing games steadily raises difficulty over time
  const meaningfulGame = playerMoves.length >= 4;
  const multiGameExperienceStep = meaningfulGame ? 12 : 4;
  const streakBonus = nextStreak >= 2 ? Math.min(24, (nextStreak - 1) * 9) : 0;

  let outcomeStep = 0;
  if (result === 'win') {
    outcomeStep = Math.round(20 + (avgAccuracy / 100) * 24) + streakBonus;
  } else if (result === 'draw') {
    outcomeStep = Math.round(10 + (avgAccuracy / 100) * 14);
  } else {
    // Even after a loss, strong accuracy still moves career baseline upward; heavy losses hold near floor
    outcomeStep = avgAccuracy >= 72 ? 8 : avgAccuracy >= 56 ? 0 : -10;
  }

  const careerDamping = profile.careerRating > 1750 ? 0.65 : profile.careerRating > 1400 ? 0.8 : 1;
  const rawCareerStep = Math.round(
    (multiGameExperienceStep + outcomeStep + surgeCarryOver) * careerDamping
  );

  const nextCareerRating = Math.max(
    nextFloor,
    Math.min(MAX_RATING, profile.careerRating + rawCareerStep)
  );
  const actualCareerDelta = nextCareerRating - profile.careerRating;
  const resolvedPeak = Math.max(peakInGameRating, profile.challengeRating, nextCareerRating);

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
