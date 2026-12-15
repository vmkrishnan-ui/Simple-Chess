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
      ? 'text-[#4EA874]'
      : summary.result === 'draw'
        ? 'text-[#D4A048]'
        : 'text-[#D66353]';

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0D0F12]/78 backdrop-blur-[3px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gameover-title"
    >
      <div className="bg-[#1B1E23] border border-white/12 rounded-xl max-w-lg w-full p-6 sm:p-7 shadow-2xl relative">
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Close summary"
          className="absolute top-4 right-4 p-1.5 text-[#8C939E] hover:text-[#EDEBE6] rounded-md transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        <p className={`text-xs font-medium ${resultAccent}`}>
          {playerName} · Game #{summary.gameNumber} · {summary.endReason}
        </p>
        <h2
          id="gameover-title"
          className="mt-1 font-display text-2xl sm:text-3xl font-semibold text-[#FBF8F1]"
        >
          {headline}
        </h2>

        {/* Dual-Layer Progression Readout */}
        <div className="mt-6 grid grid-cols-3 gap-4 py-4 border-y border-white/8">
          <div>
            <p className="text-xs text-[#8C939E]">Next Game Baseline</p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#FBF8F1]">
              {summary.endRating}
            </p>
            <p
              className={`text-xs font-mono tabular-nums ${
                careerShift >= 0 ? 'text-[#4EA874]' : 'text-[#D66353]'
              }`}
            >
              {careerShift >= 0 ? '+' : ''}
              {careerShift} career climb
            </p>
          </div>
          <div>
            <p className="text-xs text-[#8C939E]">In-Game Peak</p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#FBF8F1]">
              {summary.peakInGameRating}
            </p>
            <p className="text-xs font-mono tabular-nums text-[#D4A048]">
              +{summary.inGameClimb} live surge
            </p>
          </div>
          <div>
            <p className="text-xs text-[#8C939E]">Accuracy</p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#FBF8F1]">
              {summary.accuracy}%
            </p>
            <p className="text-xs text-[#8C939E] tabular-nums">
              {summary.bestMoves} best · {summary.blunders} blund.
            </p>
          </div>
        </div>

        {/* Turning Point */}
        {summary.turningPoint ? (
          <div className="mt-5">
            <p className="text-xs text-[#8C939E]">
              Key Moment · Move {summary.turningPoint.moveNumber} ({summary.turningPoint.playedSan})
            </p>
            <p className="mt-1 text-sm text-[#D6D9DF] leading-relaxed">
              {summary.turningPoint.tip}
            </p>
            <button
              type="button"
              onClick={onInspectTurningPoint}
              className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-[#4EA874] hover:text-[#66C28D] transition-colors"
            >
              <Eye className="w-3.5 h-3.5" />
              Inspect move {summary.turningPoint.moveNumber} on board
            </button>
          </div>
        ) : (
          <p className="mt-5 text-sm text-[#B4BAC4]">
            Clean match with no major tactical blunders. Your next game starts permanently higher at{' '}
            <span className="font-mono text-[#FBF8F1] tabular-nums">{summary.endRating}</span>.
          </p>
        )}

        {/* Actions */}
        <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onNextGame(summary.playerColor)}
            className="px-4 py-2 text-sm text-[#C6CBD3] hover:text-[#FBF8F1] border border-white/12 rounded-lg hover:bg-white/5 transition-colors whitespace-nowrap"
          >
            Rematch as {summary.playerColor === 'w' ? 'White' : 'Black'}
          </button>
          <button
            type="button"
            onClick={() => onNextGame(nextColor)}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#14171A] bg-[#D4A048] rounded-lg hover:bg-[#DFB05C] transition-colors whitespace-nowrap"
          >
            Next Game ({nextColor === 'w' ? 'White' : 'Black'})
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
