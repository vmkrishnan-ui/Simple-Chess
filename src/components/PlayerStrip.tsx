import React from 'react';
import type { PieceColor } from '../types/chess';
import { PIECE_SYMBOLS, type MaterialSummary } from '../utils/chessHelpers';

interface PlayerStripProps {
  sideColor: PieceColor;
  isOpponent: boolean;
  playerName: string;
  challengeRating: number;
  stageLabel: string;
  rollingAccuracy: number;
  totalGamesPlayed: number;
  material: MaterialSummary;
  isActiveTurn: boolean;
  isBotThinking: boolean;
  onOpenProfiles: () => void;
}

export const PlayerStrip: React.FC<PlayerStripProps> = ({
  sideColor,
  isOpponent,
  playerName,
  challengeRating,
  stageLabel,
  rollingAccuracy,
  totalGamesPlayed,
  material,
  isActiveTurn,
  isBotThinking,
  onOpenProfiles,
}) => {
  const captured = sideColor === 'w' ? material.capturedByWhite : material.capturedByBlack;
  const advantage = sideColor === 'w' ? material.whiteDiff : -material.whiteDiff;

  return (
    <div className="flex items-center justify-between gap-4 py-2 px-1">
      <div className="flex items-center gap-3 min-w-0">
        <span
          className={`w-3.5 h-3.5 rounded-sm border shrink-0 ${
            sideColor === 'w'
              ? 'bg-[#F8FAFC] border-slate-300/40'
              : 'bg-[#1E293B] border-slate-300/25'
          }`}
          aria-hidden="true"
        />
        <div className="min-w-0">
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <span className="text-sm font-semibold text-[#F8FAFC] truncate">
              {isOpponent ? 'Adaptive Opponent' : playerName}
            </span>
            {isOpponent ? (
              <span className="text-xs font-mono tabular-nums text-[#F59E0B]">
                {challengeRating} · {stageLabel}
              </span>
            ) : (
              <span className="text-xs text-[#94A3B8] flex items-center gap-2">
                <span className="font-mono tabular-nums">
                  {rollingAccuracy}% acc. · Game #{totalGamesPlayed + 1}
                </span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={onOpenProfiles}
                  className="text-[#F59E0B] hover:text-[#FBBF24] transition-colors whitespace-nowrap"
                >
                  Switch Profile
                </button>
              </span>
            )}
          </div>
          {captured.length > 0 && (
            <div className="flex items-center gap-1 mt-0.5 text-xs text-[#94A3B8]">
              <span className="tracking-[-0.1em] leading-none">
                {captured.map((p, idx) => (
                  <span key={`${p}-${idx}`}>{PIECE_SYMBOLS[p]}</span>
                ))}
              </span>
              {advantage > 0 && (
                <span className="font-mono text-[11px] tabular-nums text-[#CBD5E1] ml-1">
                  +{advantage}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="text-xs text-[#94A3B8] whitespace-nowrap shrink-0">
        {isOpponent && isBotThinking ? (
          <span className="text-[#F59E0B] font-medium">Calculating reply…</span>
        ) : isActiveTurn ? (
          <span className="text-[#E2E8F0] font-medium">
            {isOpponent ? 'Opponent turn' : 'Your turn'}
          </span>
        ) : null}
      </div>
    </div>
  );
};
