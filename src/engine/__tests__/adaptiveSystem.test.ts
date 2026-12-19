import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyRealTimeMoveAdaptation,
  computeEarnedCareerFloor,
  CORRUPT_BACKUP_KEY,
  cplToAccuracy,
  createInitialAdaptiveStats,
  finalizeGameInProfile,
  importProfilesStoreFromJson,
  INITIAL_FLOOR,
  INITIAL_RATING,
  loadProfilesStore,
  PROFILES_STORAGE_KEY,
  revertRealTimeMoveAdaptation,
  saveProfilesStore,
  ZPD_TARGET_ACCURACY,
} from '../adaptiveSystem';
import type { MoveRecord } from '../../types/chess';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
  };
}

describe('Adaptive difficulty & persistence invariants', () => {
  beforeEach(() => {
    const mockStorage = createMemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: mockStorage },
      configurable: true,
      writable: true,
    });
  });

  it('keeps careerFloor strictly monotonic and immune to repeated losses', () => {
    let stats = createInitialAdaptiveStats();
    const initialFloor = stats.careerFloor;
    expect(initialFloor).toBe(INITIAL_FLOOR);

    // Simulate 100 consecutive low-accuracy losses: floor must never inflate from loss count
    for (let i = 0; i < 100; i++) {
      const dummyMoves: MoveRecord[] = Array.from({ length: 6 }, (_, idx) => ({
        id: `m_${i}_${idx}`,
        ply: idx * 2 + 1,
        moveNumber: idx + 1,
        color: 'w',
        san: 'e4',
        from: 'e2',
        to: 'e4',
        piece: 'p',
        fenBefore: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        fenAfter: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
        evalCpWhite: -200,
        cpl: 180,
        quality: 'mistake',
        isPlayerMove: true,
        challengeRatingAfter: stats.challengeRating,
        ratingDelta: -4,
      }));
      const res = finalizeGameInProfile(stats, {
        playerColor: 'w',
        result: 'loss',
        endReason: 'Checkmate',
        moves: dummyMoves,
        startRating: stats.careerRating,
        peakInGameRating: stats.challengeRating,
      });
      expect(res.nextProfile.careerFloor).toBeGreaterThanOrEqual(stats.careerFloor);
      stats = res.nextProfile;
    }

    expect(stats.careerFloor).toBe(INITIAL_FLOOR);

    // Winning raises floor monotonically and lower accuracy later never lowers it
    const f1 = computeEarnedCareerFloor({
      prevFloor: stats.careerFloor,
      wins: 5,
      draws: 1,
      careerRating: 1100,
      avgAccuracy: 80,
    });
    const f2 = computeEarnedCareerFloor({
      prevFloor: f1,
      wins: 5,
      draws: 1,
      careerRating: 1100,
      avgAccuracy: 50,
    });
    expect(f1).toBeGreaterThan(INITIAL_FLOOR);
    expect(f2).toBeGreaterThanOrEqual(f1);
  });

  it('converges rating deltas near ZPD 82% equilibrium instead of drifting downward at 82%', () => {
    let stats = {
      ...createInitialAdaptiveStats(),
      careerRating: 1200,
      challengeRating: 1200,
      rollingAccuracy: 82,
      ratingDeviation: 85,
    };

    // Play 60 moves at ~82% accuracy (cpl ~33 -> cplToAccuracy(33) === 82)
    const cplAt82 = 33;
    expect(cplToAccuracy(cplAt82)).toBe(ZPD_TARGET_ACCURACY);

    for (let i = 0; i < 60; i++) {
      const { nextProfile } = applyRealTimeMoveAdaptation(stats, {
        quality: 'strong',
        cpl: cplAt82,
        playerEvalCp: 0,
        moveNumber: i + 1,
        remainingPiecesCount: 24,
      });
      stats = nextProfile;
    }

    // Equilibrium rating should hold steady around 1200 without monotonic collapse
    expect(Math.abs(stats.challengeRating - 1200)).toBeLessThanOrEqual(10);

    // Consistently higher accuracy (~95% -> cpl 8) should climb cleanly above 1200
    let risingStats = {
      ...createInitialAdaptiveStats(),
      careerRating: 1200,
      challengeRating: 1200,
      rollingAccuracy: 82,
      ratingDeviation: 85,
    };
    for (let i = 0; i < 30; i++) {
      risingStats = applyRealTimeMoveAdaptation(risingStats, {
        quality: 'best',
        cpl: 8,
        playerEvalCp: 60,
        moveNumber: i + 1,
        remainingPiecesCount: 24,
      }).nextProfile;
    }
    expect(risingStats.challengeRating).toBeGreaterThan(1240);
  });

  it('restores exact stats, skills, timeline, and reviewQueue across consecutive chained Retry Moves', () => {
    const startStats = {
      ...createInitialAdaptiveStats(),
      careerRating: INITIAL_RATING + 120,
      challengeRating: INITIAL_RATING + 120,
    };

    const move1 = applyRealTimeMoveAdaptation(startStats, {
      quality: 'blunder',
      cpl: 320,
      playerEvalCp: -320,
      moveNumber: 12,
      remainingPiecesCount: 22,
      fenBefore: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      playerColor: 'w',
      playedSan: 'Qh5',
      bestMoveSan: 'Nf3',
      bestMoveFrom: 'g1',
      bestMoveTo: 'f3',
      coachTip: 'Develop knights first.',
      prevPeakInGameRating: 770,
      prevSparklineLength: 3,
    });

    const move2 = applyRealTimeMoveAdaptation(move1.nextProfile, {
      quality: 'best',
      cpl: 0,
      playerEvalCp: -280,
      moveNumber: 13,
      remainingPiecesCount: 22,
      prevPeakInGameRating: 770,
      prevSparklineLength: 4,
    });

    expect(move2.nextProfile.totalMovesPlayed).toBe(2);
    expect(move2.nextProfile.reviewQueue.length).toBe(1);

    // Chained retry #1 (undoes move2 -> back to move1)
    const afterRetry1 = revertRealTimeMoveAdaptation(move2.nextProfile, move2.rollbackSnapshot);
    expect(afterRetry1.totalMovesPlayed).toBe(1);
    expect(afterRetry1.challengeRating).toBe(move1.nextProfile.challengeRating);
    expect(afterRetry1.rollingAccuracy).toBe(move1.nextProfile.rollingAccuracy);
    expect(afterRetry1.skills).toEqual(move1.nextProfile.skills);
    expect(afterRetry1.reviewQueue).toEqual(move1.nextProfile.reviewQueue);

    // Chained retry #2 (undoes move1 -> exact initial baseline, zero double-counting)
    const afterRetry2 = revertRealTimeMoveAdaptation(afterRetry1, move1.rollbackSnapshot);
    expect(afterRetry2.totalMovesPlayed).toBe(startStats.totalMovesPlayed);
    expect(afterRetry2.challengeRating).toBe(startStats.challengeRating);
    expect(afterRetry2.rollingAccuracy).toBe(startStats.rollingAccuracy);
    expect(afterRetry2.skills).toEqual(startStats.skills);
    expect(afterRetry2.reviewQueue).toEqual(startStats.reviewQueue);
    expect(afterRetry2.ratingTimeline).toEqual(startStats.ratingTimeline);
  });

  it('excludes unanalyzed moves from game accuracy averages & backs up corrupted storage before resetting', () => {
    const stats = createInitialAdaptiveStats();
    const moves: MoveRecord[] = [
      {
        id: 'analyzed_mistake',
        ply: 1,
        moveNumber: 1,
        color: 'w',
        san: 'h4',
        from: 'h2',
        to: 'h4',
        piece: 'p',
        fenBefore: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        fenAfter: 'rnbqkbnr/pppppppp/8/8/7P/8/PPPPPPP1/RNBQKBNR b KQkq - 0 1',
        evalCpWhite: -100,
        cpl: 165, // cplToAccuracy(165) = 37
        quality: 'mistake',
        isPlayerMove: true,
        challengeRatingAfter: 650,
        ratingDelta: -4,
      },
      {
        id: 'unanalyzed_move',
        ply: 3,
        moveNumber: 2,
        color: 'w',
        san: 'a4',
        from: 'a2',
        to: 'a4',
        piece: 'p',
        fenBefore: 'rnbqkbnr/pppppppp/8/8/7P/8/PPPPPPP1/RNBQKBNR w KQkq - 0 1',
        fenAfter: 'rnbqkbnr/pppppppp/8/8/P6P/8/1PPPPPP1/RNBQKBNR b KQkq - 0 2',
        evalCpWhite: -100,
        // cpl omitted intentionally
        isPlayerMove: true,
        challengeRatingAfter: 650,
        ratingDelta: 0,
      },
    ];

    const { summary } = finalizeGameInProfile(stats, {
      playerColor: 'w',
      result: 'loss',
      endReason: 'Resignation',
      moves,
      startRating: 650,
      peakInGameRating: 650,
    });
    expect(summary.accuracy).toBe(cplToAccuracy(165));

    // Corrupt localStorage JSON must be backed up before reset
    const corruptRaw = '{bad-json';
    window.localStorage.setItem(PROFILES_STORAGE_KEY, corruptRaw);
    const loaded = loadProfilesStore();
    expect(loaded.profiles.length).toBe(1);
    expect(window.localStorage.getItem(CORRUPT_BACKUP_KEY)).toBe(corruptRaw);

    // saveProfilesStore reports errors instead of throwing/swallowing silently
    const origSetItem = window.localStorage.setItem;
    window.localStorage.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    const saveRes = saveProfilesStore(loaded);
    expect(saveRes.ok).toBe(false);
    expect(saveRes.error).toBeTruthy();
    window.localStorage.setItem = origSetItem;

    // Backup JSON import restores valid profiles and clears corrupt backup key
    const restored = importProfilesStoreFromJson(JSON.stringify({
      activeProfileId: loaded.activeProfileId,
      profiles: [{ ...loaded.profiles[0], name: 'Recovered Player' }],
    }));
    expect(restored.ok).toBe(true);
    expect(restored.store?.profiles[0].name).toBe('Recovered Player');
    expect(window.localStorage.getItem(CORRUPT_BACKUP_KEY)).toBeNull();
  });
});
