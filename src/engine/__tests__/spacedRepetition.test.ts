import { describe, expect, it } from 'vitest';
import type { MistakeDrillItem } from '../../types/chess';
import {
  applySm2Review,
  createDrillFromMistake,
  enqueueMistakeDrill,
  getDueDrills,
  isAcceptableDrillAlternative,
} from '../spacedRepetition';
import { FAST_MATE_SCORE } from '../fastSearch';

describe('SM-2 spaced repetition scheduling', () => {
  const baseTime = 1_700_000_000_000;

  it('progresses intervals on successful recalls and resets to 12h on failure', () => {
    let drill = createDrillFromMistake({
      fenBefore: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      playerColor: 'b',
      moveNumber: 1,
      playedSan: 'h6',
      bestSan: 'e5',
      bestFrom: 'e7',
      bestTo: 'e5',
      cpl: 120,
      coachTip: 'Control the center.',
      phase: 'opening',
      now: baseTime,
    });

    // Rep 1 -> 1 day
    drill = applySm2Review(drill, 5, baseTime);
    expect(drill.repetitions).toBe(1);
    expect(drill.intervalDays).toBe(1);

    // Rep 2 -> 3 days
    drill = applySm2Review(drill, 4, baseTime + 86_400_000);
    expect(drill.repetitions).toBe(2);
    expect(drill.intervalDays).toBe(3);

    // Rep 3 -> round(intervalDays * easeFactor) >= 4 days
    drill = applySm2Review(drill, 5, baseTime + 4 * 86_400_000);
    expect(drill.repetitions).toBe(3);
    expect(drill.intervalDays).toBeGreaterThanOrEqual(7);

    // Miss (grade 0) -> resets repetitions and schedules 12 hours out
    const afterMiss = applySm2Review(drill, 0, baseTime + 12 * 86_400_000);
    expect(afterMiss.repetitions).toBe(0);
    expect(afterMiss.intervalDays).toBe(0);
    expect(afterMiss.nextReviewAt - afterMiss.lastReviewedAt!).toBe(12 * 60 * 60 * 1000);
  });

  it('deduplicates positions, evicts mastered items when full, and prioritizes lower reps & higher CPL', () => {
    let queue: MistakeDrillItem[] = [];
    for (let i = 0; i < 50; i++) {
      let item = createDrillFromMistake({
        fenBefore: `fen_${i}`,
        playerColor: 'w',
        moveNumber: i + 1,
        playedSan: 'a3',
        bestSan: 'e4',
        bestFrom: 'e2',
        bestTo: 'e4',
        cpl: 80 + i,
        coachTip: 'Tip',
        phase: 'tactics',
        now: baseTime,
      });
      // Mark item #25 as already mastered so eviction targets it over due items
      if (i === 25) {
        item = applySm2Review(applySm2Review(applySm2Review(item, 5, baseTime), 5, baseTime), 5, baseTime);
      }
      queue = enqueueMistakeDrill(queue, item);
    }

    const overflowItem = createDrillFromMistake({
      fenBefore: 'fen_new_due',
      playerColor: 'w',
      moveNumber: 60,
      playedSan: 'h3',
      bestSan: 'd4',
      bestFrom: 'd2',
      bestTo: 'd4',
      cpl: 240,
      coachTip: 'Control center',
      phase: 'opening',
      now: baseTime + 500,
    });
    queue = enqueueMistakeDrill(queue, overflowItem);

    expect(queue.length).toBe(50);
    expect(queue.some((d) => d.fenBefore === 'fen_25')).toBe(false);
    expect(queue.some((d) => d.fenBefore === 'fen_0')).toBe(true);

    // Enqueueing a duplicate refreshes in place without growing queue
    const dup = createDrillFromMistake({
      fenBefore: 'fen_new_due',
      playerColor: 'w',
      moveNumber: 60,
      playedSan: 'h4',
      bestSan: 'd4',
      bestFrom: 'd2',
      bestTo: 'd4',
      cpl: 260,
      coachTip: 'Updated tip',
      phase: 'opening',
      now: baseTime + 1000,
    });
    const deduped = enqueueMistakeDrill(queue, dup);
    expect(deduped.length).toBe(50);
    expect(deduped[0].cpl).toBe(260);

    const due = getDueDrills(deduped, baseTime + 2000);
    expect(due[0].cpl).toBe(260);
  });

  it('accepts alternative winning lines and alternate forced mates in drill evaluation', () => {
    const baseAnalysis = {
      evalBeforeWhite: FAST_MATE_SCORE - 1,
      evalAfterWhite: FAST_MATE_SCORE - 3,
      cpl: 45,
      quality: 'strong' as const,
      bestMoveSan: 'Qh7#',
      bestMoveFrom: 'h5',
      bestMoveTo: 'h7',
      coachTip: 'Mate',
    };

    expect(
      isAcceptableDrillAlternative({ playerColor: 'w', analysis: baseAnalysis })
    ).toBe(true);

    expect(
      isAcceptableDrillAlternative({
        playerColor: 'w',
        analysis: { ...baseAnalysis, evalBeforeWhite: 850, evalAfterWhite: 790, cpl: 60 },
      })
    ).toBe(true);

    // Dropping +900 down to +460 (cpl 440 > 150) should not pass the drill
    expect(
      isAcceptableDrillAlternative({
        playerColor: 'w',
        analysis: { ...baseAnalysis, evalBeforeWhite: 900, evalAfterWhite: 460, cpl: 440 },
      })
    ).toBe(false);

    expect(
      isAcceptableDrillAlternative({
        playerColor: 'w',
        analysis: { ...baseAnalysis, evalBeforeWhite: 180, evalAfterWhite: 40, cpl: 140 },
      })
    ).toBe(false);
  });
});
