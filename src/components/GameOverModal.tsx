import React from 'react';
import { ArrowRight, Eye, X } from 'lucide-react';
import type { GameSummary, PieceColor } from '../types/chess';

interface GameOverModalProps {
  playerName: string;
  summary: GameSummary;
  onNextGame: (nextColor: PieceColor) => void;
  onInspectTurningPoint: () => void;
  onDismiss: () => void;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({
  playerName,
  summary,
  onNextGame,
  onInspectTurningPoint,
  onDismiss,
}) => {
  const careerShift = summary.careerClimb;
  const nextColor: PieceColor = summary.playerColor === 'w' ? 'b' : 'w';

  const headline =
    summary.result === 'win'
      ? 'Victory — Baseline Raised'
      : summary.result === 'draw'
        ? 'Hard-Fought Draw'
        : 'Match Logged — Experience Gained';

  const resultAccent =
    summary.result === 'win'
      ? 'text-[#10B981]'
      : summary.result === 'draw'
        ? 'text-[#F59E0B]'
        : 'text-[#EF4444]';

  return (
    <div
      className="fixed inset-0 z-50 bg-[#090D13]/80 backdrop-blur-[4px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gameover-title"
    >
      <div className="bg-[#171E29] border border-slate-300/15 rounded-xl max-w-lg w-full p-6 sm:p-7 shadow-2xl relative">
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Close summary"
          className="absolute top-4 right-4 p-1.5 text-[#94A3B8] hover:text-[#F8FAFC] rounded-md transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        <p className={`text-xs font-medium ${resultAccent}`}>
          {playerName} · Game #{summary.gameNumber} · {summary.endReason}
        </p>
        <h2
          id="gameover-title"
          className="mt-1 font-display text-2xl sm:text-3xl font-semibold text-[#F8FAFC]"
        >
          {headline}
        </h2>

        {/* Dual-Layer Progression Readout */}
        <div className="mt-6 grid grid-cols-3 gap-4 py-4 border-y border-slate-300/10">
          <div>
            <p className="text-xs text-[#94A3B8]">Next Game Baseline</p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#F8FAFC]">
              {summary.endRating}
            </p>
            <p
              className={`text-xs font-mono tabular-nums ${
                careerShift >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'
              }`}
            >
              {careerShift >= 0 ? '+' : ''}
              {careerShift} career climb
            </p>
          </div>
          <div>
            <p className="text-xs text-[#94A3B8]">In-Game Peak</p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#F8FAFC]">
              {summary.peakInGameRating}
            </p>
            <p className="text-xs font-mono tabular-nums text-[#F59E0B]">
              +{summary.inGameClimb} live surge
            </p>
          </div>
          <div>
            <p className="text-xs text-[#94A3B8]">Accuracy</p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#F8FAFC]">
              {summary.accuracy}%
            </p>
            <p className="text-xs text-[#94A3B8] tabular-nums">
              {summary.bestMoves} best · {summary.blunders} blund.
            </p>
          </div>
        </div>

        {/* Turning Point */}
        {summary.turningPoint ? (
          <div className="mt-5">
            <p className="text-xs text-[#94A3B8]">
              Key Moment · Move {summary.turningPoint.moveNumber} ({summary.turningPoint.playedSan})
            </p>
            <p className="mt-1 text-sm text-[#CBD5E1] leading-relaxed">
              {summary.turningPoint.tip}
            </p>
            <button
              type="button"
              onClick={onInspectTurningPoint}
              className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-[#10B981] hover:text-[#34D399] transition-colors"
            >
              <Eye className="w-3.5 h-3.5" />
              Inspect move {summary.turningPoint.moveNumber} on board
            </button>
          </div>
        ) : (
          <p className="mt-5 text-sm text-[#CBD5E1]">
            Clean match with no major tactical blunders. Your next game starts permanently higher at{' '}
            <span className="font-mono text-[#F8FAFC] tabular-nums">{summary.endRating}</span>.
          </p>
        )}

        {/* Actions */}
        <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onNextGame(summary.playerColor)}
            className="px-4 py-2 text-sm text-[#CBD5E1] hover:text-[#F8FAFC] border border-slate-300/15 rounded-lg hover:bg-white/5 transition-colors whitespace-nowrap"
          >
            Rematch as {summary.playerColor === 'w' ? 'White' : 'Black'}
          </button>
          <button
            type="button"
            onClick={() => onNextGame(nextColor)}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#0B0F17] bg-[#F59E0B] rounded-lg hover:bg-[#FBBF24] transition-colors whitespace-nowrap"
          >
            Next Game ({nextColor === 'w' ? 'White' : 'Black'})
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
