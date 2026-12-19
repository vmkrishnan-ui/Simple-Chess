import { describe, expect, it } from 'vitest';
import type { MistakeDrillItem } from '../../types/chess';
import {
  applySm2Review,
  createDrillFromMistake,
  enqueueMistakeDrill,
  getDueDrills,
} from '../spacedRepetition';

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

  it('deduplicates identical mistake positions, caps at 50 items, and prioritizes lower reps & higher CPL', () => {
    let queue: MistakeDrillItem[] = [];
    for (let i = 0; i < 55; i++) {
      queue = enqueueMistakeDrill(
        queue,
        createDrillFromMistake({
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
        })
      );
    }

    expect(queue.length).toBe(50);

    // Enqueueing a duplicate resets it instead of growing queue
    const dup = createDrillFromMistake({
      fenBefore: 'fen_54',
      playerColor: 'w',
      moveNumber: 55,
      playedSan: 'a4',
      bestSan: 'e4',
      bestFrom: 'e2',
      bestTo: 'e4',
      cpl: 220,
      coachTip: 'Updated tip',
      phase: 'tactics',
      now: baseTime + 1000,
    });
    const deduped = enqueueMistakeDrill(queue, dup);
    expect(deduped.length).toBe(50);
    expect(deduped[0].cpl).toBe(220);

    const due = getDueDrills(deduped, baseTime + 2000);
    expect(due[0].cpl).toBe(220);
  });
});
