import type { MistakeDrillItem, PieceColor, SkillPhase } from '../types/chess';

const DAY_MS = 24 * 60 * 60 * 1000;
const RETRY_DELAY_MS = 12 * 60 * 60 * 1000;
const MAX_REVIEW_QUEUE = 50;

export type Sm2Grade = 0 | 3 | 4 | 5;

export function classifyDrillPhase(moveNumber: number, remainingPiecesCount: number): SkillPhase {
  if (moveNumber <= 10) return 'opening';
  if (remainingPiecesCount <= 12 || moveNumber >= 28) return 'endgame';
  return 'tactics';
}

export function createDrillFromMistake(params: {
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
  now?: number;
}): MistakeDrillItem {
  const now = params.now ?? Date.now();
  return {
    id: `drill_${now}_${Math.random().toString(36).slice(2, 7)}`,
    fenBefore: params.fenBefore,
    playerColor: params.playerColor,
    moveNumber: params.moveNumber,
    playedSan: params.playedSan,
    bestSan: params.bestSan,
    bestFrom: params.bestFrom,
    bestTo: params.bestTo,
    cpl: params.cpl,
    coachTip: params.coachTip,
    phase: params.phase,
    createdAt: now,
    easeFactor: 2.5,
    intervalDays: 0,
    repetitions: 0,
    nextReviewAt: now,
    attempts: 0,
    solvedCount: 0,
  };
}

export function enqueueMistakeDrill(
  queue: MistakeDrillItem[],
  candidate: MistakeDrillItem
): MistakeDrillItem[] {
  const duplicateIdx = queue.findIndex(
    (item) =>
      item.fenBefore === candidate.fenBefore &&
      item.bestFrom === candidate.bestFrom &&
      item.bestTo === candidate.bestTo
  );

  if (duplicateIdx !== -1) {
    const existing = queue[duplicateIdx];
    const refreshed: MistakeDrillItem = {
      ...existing,
      playedSan: candidate.playedSan,
      cpl: Math.max(existing.cpl, candidate.cpl),
      coachTip: candidate.coachTip,
      nextReviewAt: candidate.createdAt,
      repetitions: 0,
      intervalDays: 0,
    };
    const next = [...queue];
    next[duplicateIdx] = refreshed;
    return next;
  }

  return [candidate, ...queue].slice(0, MAX_REVIEW_QUEUE);
}

/**
 * Applies the SM-2 spaced repetition algorithm to a retrieval drill item.
 * Grades >= 3 advance the spaced interval (1d -> 3d -> round(interval * EF)).
 * Grades < 3 reset repetitions so the weak motif returns after 12 hours.
 */
export function applySm2Review(
  item: MistakeDrillItem,
  grade: Sm2Grade,
  now = Date.now()
): MistakeDrillItem {
  const nextAttempts = item.attempts + 1;
  const nextSolvedCount = grade >= 3 ? item.solvedCount + 1 : item.solvedCount;

  const efDelta = 0.1 - (5 - grade) * (0.08 + (5 - grade) * 0.02);
  const nextEase = Math.max(1.3, Number((item.easeFactor + efDelta).toFixed(2)));

  if (grade < 3) {
    return {
      ...item,
      easeFactor: nextEase,
      intervalDays: 0,
      repetitions: 0,
      nextReviewAt: now + RETRY_DELAY_MS,
      lastReviewedAt: now,
      attempts: nextAttempts,
      solvedCount: nextSolvedCount,
    };
  }

  const nextReps = item.repetitions + 1;
  let nextIntervalDays = 1;
  if (nextReps === 1) {
    nextIntervalDays = 1;
  } else if (nextReps === 2) {
    nextIntervalDays = 3;
  } else {
    nextIntervalDays = Math.max(4, Math.round(item.intervalDays * nextEase));
  }

  return {
    ...item,
    easeFactor: nextEase,
    intervalDays: nextIntervalDays,
    repetitions: nextReps,
    nextReviewAt: now + nextIntervalDays * DAY_MS,
    lastReviewedAt: now,
    attempts: nextAttempts,
    solvedCount: nextSolvedCount,
  };
}

export function getDueDrills(queue: MistakeDrillItem[], now = Date.now()): MistakeDrillItem[] {
  return queue
    .filter((item) => item.nextReviewAt <= now)
    .sort((a, b) => {
      if (a.repetitions !== b.repetitions) return a.repetitions - b.repetitions;
      return b.cpl - a.cpl;
    });
}

export function formatReviewInterval(intervalDays: number, nextReviewAt: number, now = Date.now()): string {
  if (nextReviewAt <= now) return 'Due now';
  if (intervalDays >= 1) {
    return `In ${intervalDays} ${intervalDays === 1 ? 'day' : 'days'}`;
  }
  const hours = Math.max(1, Math.round((nextReviewAt - now) / (60 * 60 * 1000)));
  return `In ${hours}h`;
}
