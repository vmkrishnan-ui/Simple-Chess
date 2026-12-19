import React, { useEffect, useMemo, useState } from 'react';
import { Chess, Square } from 'chess.js';
import { ArrowRight, CheckCircle2, Compass, RotateCcw } from 'lucide-react';
import { engineClient } from '../engine/engineClient';
import {
  formatReviewInterval,
  getDueDrills,
  isAcceptableDrillAlternative,
  type Sm2Grade,
} from '../engine/spacedRepetition';
import type { MistakeDrillItem, PieceType, PlayerProfile } from '../types/chess';
import { ChessBoard, type BoardRenderMode } from './ChessBoard';

interface PracticeDrillViewProps {
  player: PlayerProfile;
  boardMode: BoardRenderMode;
  onChangeBoardMode: (mode: BoardRenderMode) => void;
  onRecordDrillResult: (drillId: string, grade: Sm2Grade) => void;
  onReturnToBoard: () => void;
}

type DrillFeedback =
  | { status: 'prompt' }
  | { status: 'evaluating'; san: string }
  | { status: 'wrong'; playedSan: string; cpl: number; tip: string }
  | { status: 'solved'; playedSan: string; grade: Sm2Grade; tip: string };

const PHASE_LABELS: Record<MistakeDrillItem['phase'], string> = {
  opening: 'Opening',
  tactics: 'Tactics',
  endgame: 'Endgame',
};

export const PracticeDrillView: React.FC<PracticeDrillViewProps> = ({
  player,
  boardMode,
  onChangeBoardMode,
  onRecordDrillResult,
  onReturnToBoard,
}) => {
  const queue = player.stats.reviewQueue;
  const dueDrills = useMemo(() => getDueDrills(queue), [queue]);

  const [activeDrillId, setActiveDrillId] = useState<string | null>(dueDrills[0]?.id ?? null);
  const [boardFen, setBoardFen] = useState<string | null>(null);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [hadWrongAttempt, setHadWrongAttempt] = useState(false);
  const [feedback, setFeedback] = useState<DrillFeedback>({ status: 'prompt' });
  const [sessionSolvedCount, setSessionSolvedCount] = useState(0);

  // Select first due drill when active drill disappears or player changes
  useEffect(() => {
    if (!activeDrillId || !queue.some((d) => d.id === activeDrillId)) {
      setActiveDrillId(dueDrills[0]?.id ?? null);
    }
  }, [activeDrillId, dueDrills, queue]);

  const activeDrill = useMemo(() => {
    if (activeDrillId) {
      const found = queue.find((d) => d.id === activeDrillId);
      if (found) return found;
    }
    return dueDrills[0] ?? null;
  }, [activeDrillId, queue, dueDrills]);

  // Reset board position whenever the selected drill changes
  useEffect(() => {
    setBoardFen(activeDrill ? activeDrill.fenBefore : null);
    setLastMove(null);
    setShowHint(false);
    setHadWrongAttempt(false);
    setFeedback({ status: 'prompt' });
  }, [activeDrill?.id]);

  const handleDrillMove = async (from: string, to: string, promotion?: PieceType) => {
    if (!activeDrill || feedback.status === 'solved' || feedback.status === 'evaluating') {
      return;
    }

    const chess = new Chess(activeDrill.fenBefore);
    const applied = chess.move({
      from: from as Square,
      to: to as Square,
      promotion,
    });
    if (!applied) return;

    const playedSan = applied.san;
    setBoardFen(chess.fen());
    setLastMove({ from, to });

    // Fast exact match or immediate checkmate check
    const isImmediateMate = chess.isCheckmate();
    const isExactBest =
      isImmediateMate ||
      (from === activeDrill.bestFrom &&
        to === activeDrill.bestTo &&
        (!applied.promotion || applied.san === activeDrill.bestSan));

    if (isExactBest) {
      const grade: Sm2Grade = hadWrongAttempt || showHint ? 3 : 5;
      onRecordDrillResult(activeDrill.id, grade);
      setSessionSolvedCount((c) => c + 1);
      setFeedback({
        status: 'solved',
        playedSan,
        grade,
        tip: isImmediateMate && (from !== activeDrill.bestFrom || to !== activeDrill.bestTo)
          ? `Checkmate with ${playedSan}! Both this and ${activeDrill.bestSan} force an immediate finish.`
          : activeDrill.coachTip,
      });
      return;
    }

    setFeedback({ status: 'evaluating', san: playedSan });
    try {
      const analysis = await engineClient.analyzeMove({
        fenBefore: activeDrill.fenBefore,
        moveFrom: from,
        moveTo: to,
        movePromotion: promotion,
        playerColor: activeDrill.playerColor,
        challengeRating: player.stats.careerRating,
      });

      if (isAcceptableDrillAlternative({ playerColor: activeDrill.playerColor, analysis })) {
        const grade: Sm2Grade = hadWrongAttempt || showHint ? 3 : 4;
        onRecordDrillResult(activeDrill.id, grade);
        setSessionSolvedCount((c) => c + 1);
        setFeedback({
          status: 'solved',
          playedSan,
          grade,
          tip: `Strong recall (${playedSan}) — ${activeDrill.bestSan} was the engine top line.`,
        });
      } else {
        setHadWrongAttempt(true);
        setFeedback({
          status: 'wrong',
          playedSan,
          cpl: analysis.cpl,
          tip: analysis.coachTip,
        });
      }
    } catch {
      setHadWrongAttempt(true);
      setFeedback({
        status: 'wrong',
        playedSan,
        cpl: 100,
        tip: `Try another move — look for ${activeDrill.phase} improvements.`,
      });
    }
  };

  const handleResetAttempt = () => {
    if (!activeDrill) return;
    setBoardFen(activeDrill.fenBefore);
    setLastMove(null);
    setFeedback({ status: 'prompt' });
  };

  const handleRevealSolution = () => {
    if (!activeDrill || feedback.status === 'solved') return;
    setShowHint(true);
    setHadWrongAttempt(true);
    onRecordDrillResult(activeDrill.id, 0);
    setFeedback({
      status: 'wrong',
      playedSan: activeDrill.playedSan,
      cpl: activeDrill.cpl,
      tip: `Best continuation: ${activeDrill.bestSan}. Scheduled again in 12 hours to lock it in.`,
    });
  };

  const handleNextDue = () => {
    const remaining = dueDrills.filter((d) => d.id !== activeDrill?.id);
    setActiveDrillId(remaining[0]?.id ?? null);
  };

  if (queue.length === 0) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
        <div className="bg-[#171E29] border border-slate-300/12 rounded-xl p-8 text-center">
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#F8FAFC]">
            Spaced Retrieval Drills
          </h1>
          <p className="mt-3 text-sm text-[#94A3B8] max-w-lg mx-auto leading-relaxed">
            No saved mistake positions yet for {player.name}. Whenever you make a significant error
            in a live game, Simple Chess automatically captures the exact position right before your
            move and schedules it here using SM-2 spaced repetition.
          </p>
          <button
            type="button"
            onClick={onReturnToBoard}
            className="mt-6 px-5 py-2.5 text-sm font-semibold text-[#0B0F17] bg-[#F59E0B] rounded-lg hover:bg-[#FBBF24] transition-colors"
          >
            Play a Game to Build Drills
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1380px] mx-auto px-4 sm:px-6 py-6 sm:py-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 xl:gap-10 items-start">
        {/* Left: Interactive Drill Board */}
        <div className="lg:col-span-7 xl:col-span-7 flex flex-col max-w-[680px] lg:max-w-[clamp(360px,calc(100vh-250px),680px)] w-full mx-auto lg:mx-0">
          {activeDrill && boardFen ? (
            <>
              <div className="flex items-center justify-between gap-3 pb-2 px-1">
                <div className="text-xs text-[#94A3B8] font-mono tabular-nums">
                  Playing as {activeDrill.playerColor === 'w' ? 'White' : 'Black'} · Move{' '}
                  {activeDrill.moveNumber} · {PHASE_LABELS[activeDrill.phase]}
                </div>
                <div className="text-xs text-[#F59E0B] font-mono tabular-nums">
                  {dueDrills.length} due · {sessionSolvedCount} recalled today
                </div>
              </div>

              <ChessBoard
                fen={boardFen}
                orientation={activeDrill.playerColor}
                interactive={feedback.status === 'prompt'}
                playerColor={activeDrill.playerColor}
                lastMove={lastMove}
                coachArrow={
                  showHint
                    ? { from: activeDrill.bestFrom, to: activeDrill.bestTo }
                    : null
                }
                viewMode={boardMode}
                onMove={handleDrillMove}
              />

              <div className="mt-2 pt-3 border-t border-slate-300/10 flex flex-wrap items-center justify-between gap-3">
                <div
                  className="flex items-center gap-0.5 p-0.5 bg-[#171E29] border border-slate-300/12 rounded-lg"
                  role="group"
                  aria-label="Board rendering mode"
                >
                  <button
                    type="button"
                    onClick={() => onChangeBoardMode('3d')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      boardMode === '3d'
                        ? 'bg-[#F59E0B] text-[#0B0F17]'
                        : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                    }`}
                  >
                    3D Classic
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeBoardMode('2d')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      boardMode === '2d'
                        ? 'bg-[#F59E0B] text-[#0B0F17]'
                        : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                    }`}
                  >
                    2D Classic
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onReturnToBoard}
                  className="text-xs font-medium text-[#CBD5E1] hover:text-[#F8FAFC] transition-colors"
                >
                  Back to Live Game
                </button>
              </div>
            </>
          ) : (
            <div className="bg-[#171E29] border border-slate-300/12 rounded-xl p-8 text-center">
              <CheckCircle2 className="w-8 h-8 text-[#10B981] mx-auto mb-3" />
              <h2 className="font-display text-2xl font-semibold text-[#F8FAFC]">
                All Due Recall Drills Complete
              </h2>
              <p className="mt-2 text-sm text-[#94A3B8] max-w-md mx-auto">
                You have reviewed every due position in {player.name}&apos;s SM-2 queue. Patterns
                will return right before forgetting kicks in.
              </p>
              <button
                type="button"
                onClick={onReturnToBoard}
                className="mt-5 px-5 py-2.5 text-sm font-semibold text-[#0B0F17] bg-[#F59E0B] rounded-lg hover:bg-[#FBBF24] transition-colors"
              >
                Return to Live Game
              </button>
            </div>
          )}
        </div>

        {/* Right: Retrieval Test Card & Spaced Schedule Queue */}
        <aside className="lg:col-span-5 xl:col-span-5 bg-[#171E29] border border-slate-300/10 rounded-xl flex flex-col overflow-hidden">
          {activeDrill && (
            <div className="p-5 sm:p-6 border-b border-slate-300/10">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-xs text-[#F59E0B] font-medium">
                  Active Retrieval Test · {PHASE_LABELS[activeDrill.phase]}
                </p>
                <span className="text-xs font-mono text-[#94A3B8] tabular-nums">
                  Ease {activeDrill.easeFactor.toFixed(2)} · Rep {activeDrill.repetitions}
                </span>
              </div>

              <h1 className="mt-1.5 font-display text-xl sm:text-2xl font-semibold text-[#F8FAFC]">
                Find the stronger move
              </h1>
              <p className="mt-1.5 text-sm text-[#CBD5E1] leading-relaxed">
                Earlier, you played{' '}
                <span className="font-mono text-[#EF4444] font-semibold">
                  {activeDrill.playedSan}
                </span>{' '}
                (−{(activeDrill.cpl / 100).toFixed(1)} pawns). Play a stronger move on the board to
                reinforce this pattern.
              </p>

              {/* Feedback Status */}
              <div className="mt-4 pt-4 border-t border-slate-300/10">
                {feedback.status === 'prompt' && (
                  <p className="text-xs text-[#94A3B8]">
                    Make your move directly on the board. First-try accuracy earns longer spaced
                    intervals.
                  </p>
                )}

                {feedback.status === 'evaluating' && (
                  <p className="text-xs text-[#F59E0B] font-medium">
                    Checking {feedback.san}…
                  </p>
                )}

                {feedback.status === 'wrong' && (
                  <div className="space-y-2.5">
                    <p className="text-xs font-semibold text-[#FB923C]">
                      {feedback.playedSan} concedes ~{(feedback.cpl / 100).toFixed(1)} pawns
                    </p>
                    <p className="text-sm text-[#CBD5E1] leading-relaxed">{feedback.tip}</p>
                    <div className="flex items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={handleResetAttempt}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#F59E0B] text-[#0B0F17] rounded-md hover:bg-[#FBBF24] transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Try Position Again
                      </button>
                      {!showHint && (
                        <button
                          type="button"
                          onClick={handleRevealSolution}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#10B981] hover:text-[#34D399] transition-colors"
                        >
                          <Compass className="w-3.5 h-3.5" />
                          Show Answer ({activeDrill.bestSan})
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {feedback.status === 'solved' && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 text-[#10B981] text-sm font-semibold">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>
                        Recalled {feedback.playedSan}! Scheduled:{' '}
                        {formatReviewInterval(activeDrill.intervalDays, activeDrill.nextReviewAt)}
                      </span>
                    </div>
                    <p className="text-sm text-[#CBD5E1] leading-relaxed">{feedback.tip}</p>
                    <div className="flex items-center gap-3 pt-1">
                      {dueDrills.some((d) => d.id !== activeDrill.id) ? (
                        <button
                          type="button"
                          onClick={handleNextDue}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#10B981] text-[#0B0F17] rounded-lg hover:bg-[#34D399] transition-colors"
                        >
                          Next Due Drill
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setActiveDrillId(null)}
                          className="px-4 py-2 text-xs font-semibold bg-[#F59E0B] text-[#0B0F17] rounded-lg hover:bg-[#FBBF24] transition-colors"
                        >
                          Finish Session
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {feedback.status === 'prompt' && (
                  <div className="mt-3 flex items-center gap-4">
                    <button
                      type="button"
                      onClick={() => setShowHint((h) => !h)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#10B981] hover:text-[#34D399] transition-colors"
                    >
                      <Compass className="w-3.5 h-3.5" />
                      {showHint ? 'Hide Arrow Hint' : 'Show Arrow Hint'}
                    </button>
                    <button
                      type="button"
                      onClick={handleRevealSolution}
                      className="text-xs text-[#94A3B8] hover:text-[#E2E8F0] transition-colors"
                    >
                      Reveal &amp; Requeue
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Queue Overview */}
          <div className="p-5 sm:p-6 flex-1 flex flex-col max-h-[380px]">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-xs font-semibold text-[#94A3B8]">
                Spaced Queue ({queue.length})
              </h2>
              <span className="text-xs font-mono text-[#64748B]">SM-2 Schedule</span>
            </div>

            <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
              {queue.map((item) => {
                const isSelected = activeDrill?.id === item.id;
                const isDue = item.nextReviewAt <= Date.now();
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveDrillId(item.id)}
                    className={`w-full text-left px-3 py-2 rounded-lg border transition-colors flex items-center justify-between gap-3 ${
                      isSelected
                        ? 'bg-[#1F2837] border-[#F59E0B]/50 text-[#F8FAFC]'
                        : 'bg-[#111722]/70 border-slate-300/8 text-[#CBD5E1] hover:border-slate-300/20'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-mono truncate">
                        M{item.moveNumber} · {item.playedSan} →{' '}
                        <span className="text-[#10B981]">?</span>{' '}
                        <span className="text-[#94A3B8] font-sans">
                          ({PHASE_LABELS[item.phase]})
                        </span>
                      </p>
                      <p className="text-[11px] text-[#64748B] font-mono tabular-nums mt-0.5">
                        −{(item.cpl / 100).toFixed(1)}p · {item.solvedCount}/{item.attempts} solved
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-mono whitespace-nowrap shrink-0 ${
                        isDue ? 'text-[#F59E0B]' : 'text-[#10B981]'
                      }`}
                    >
                      {formatReviewInterval(item.intervalDays, item.nextReviewAt)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
