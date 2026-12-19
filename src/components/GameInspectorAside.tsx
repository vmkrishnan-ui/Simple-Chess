import React, { useEffect, useMemo, useRef } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Compass } from 'lucide-react';
import { getZpdStatusLabel } from '../engine/adaptiveSystem';
import type { MoveRecord, PlayerProfile, RatingPoint } from '../types/chess';
import { qualityStyle } from '../utils/chessHelpers';
import { SparklineChart } from './SparklineChart';

interface GameInspectorAsideProps {
  activePlayer: PlayerProfile;
  profilesCount: number;
  inGameDelta: number;
  careerClimbTotal: number;
  dueDrillsCount?: number;
  sessionSparkline: RatingPoint[];
  moves: MoveRecord[];
  viewPly: number | null;
  activeCoachedMove: MoveRecord | null;
  inspectedArrowPly: number | null;
  canRetry: boolean;
  botError?: string | null;
  onRetryBotMove?: () => void;
  onOpenProfiles: () => void;
  onOpenDrills?: () => void;
  onToggleBetterArrow: () => void;
  onRetryLastMove: () => void;
  onStepPrevious: () => void;
  onStepNext: () => void;
  onSelectPly: (ply: number | null) => void;
}

export const GameInspectorAside: React.FC<GameInspectorAsideProps> = ({
  activePlayer,
  profilesCount,
  inGameDelta,
  careerClimbTotal,
  dueDrillsCount = 0,
  sessionSparkline,
  moves,
  viewPly,
  activeCoachedMove,
  inspectedArrowPly,
  canRetry,
  botError = null,
  onRetryBotMove,
  onOpenProfiles,
  onOpenDrills,
  onToggleBetterArrow,
  onRetryLastMove,
  onStepPrevious,
  onStepNext,
  onSelectPly,
}) => {
  const notationScrollRef = useRef<HTMLDivElement | null>(null);
  const profile = activePlayer.stats;

  useEffect(() => {
    if (viewPly === null && notationScrollRef.current) {
      notationScrollRef.current.scrollTop = notationScrollRef.current.scrollHeight;
    }
  }, [moves.length, viewPly]);

  const movePairs = useMemo(() => {
    const pairs: Array<{ moveNumber: number; white?: MoveRecord; black?: MoveRecord }> = [];
    for (let i = 0; i < moves.length; i += 2) {
      pairs.push({
        moveNumber: Math.floor(i / 2) + 1,
        white: moves[i],
        black: moves[i + 1],
      });
    }
    return pairs;
  }, [moves]);

  return (
    <aside className="lg:col-span-5 xl:col-span-5 bg-[#171E29] border border-slate-300/10 rounded-xl flex flex-col overflow-hidden">
      {/* Section 1: In-Game & Multi-Game Adaptive Strength */}
      <div className="p-5 sm:p-6 border-b border-slate-300/10">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-xs text-[#94A3B8]">
            Live Strength · {activePlayer.name}
          </p>
          <button
            type="button"
            onClick={onOpenProfiles}
            className="text-xs text-[#94A3B8] hover:text-[#F8FAFC] transition-colors whitespace-nowrap"
          >
            Profiles ({profilesCount})
          </button>
        </div>

        <div className="mt-1.5 flex items-baseline gap-3 flex-wrap">
          <span className="font-mono text-3xl font-semibold tabular-nums text-[#F8FAFC]">
            {profile.challengeRating}
          </span>
          <span
            className={`font-mono text-xs font-medium tabular-nums ${
              inGameDelta > 0
                ? 'text-[#10B981]'
                : inGameDelta < 0
                  ? 'text-[#EF4444]'
                  : 'text-[#94A3B8]'
            }`}
          >
            {inGameDelta > 0
              ? `+${inGameDelta} in-game`
              : inGameDelta < 0
                ? `${inGameDelta} in-game`
                : 'Live move pressure'}
          </span>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#94A3B8] tabular-nums">
          <span>
            Career Base{' '}
            <strong className="font-mono font-medium text-[#E2E8F0]">
              {profile.careerRating}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono text-[#F59E0B]">
            {careerClimbTotal >= 0 ? '+' : ''}
            {careerClimbTotal} over {profile.totalGamesPlayed}{' '}
            {profile.totalGamesPlayed === 1 ? 'game' : 'games'}
          </span>
          <span aria-hidden="true">·</span>
          <span
            className={`font-medium ${
              profile.zpdZone === 'optimal_zpd'
                ? 'text-[#10B981]'
                : profile.zpdZone === 'accelerating'
                  ? 'text-[#F59E0B]'
                  : 'text-[#94A3B8]'
            }`}
          >
            {getZpdStatusLabel(profile.zpdZone)}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono">±{Math.round(profile.ratingDeviation)} RD</span>
        </div>

        {dueDrillsCount > 0 && onOpenDrills && (
          <div className="mt-2.5">
            <button
              type="button"
              onClick={onOpenDrills}
              className="text-xs font-medium text-[#F59E0B] hover:text-[#FBBF24] transition-colors"
            >
              {dueDrillsCount} spaced recall {dueDrillsCount === 1 ? 'drill' : 'drills'} due →
            </button>
          </div>
        )}

        <div className="mt-4">
          <SparklineChart points={sessionSparkline} height={54} />
        </div>
      </div>

      {/* Section 2: Live Move Coach */}
      <div className="p-5 sm:p-6 border-b border-slate-300/10">
        {botError && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-[#EF4444]/35 bg-[#EF4444]/10 px-3.5 py-2.5 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2 text-xs text-[#FCA5A5]">
              <AlertTriangle className="w-3.5 h-3.5 text-[#EF4444] shrink-0" />
              <span>{botError}</span>
            </div>
            {onRetryBotMove && (
              <button
                type="button"
                onClick={onRetryBotMove}
                className="px-2.5 py-1 text-xs font-semibold bg-[#EF4444] text-[#0B0F17] rounded-md hover:bg-[#F87171] transition-colors whitespace-nowrap shrink-0"
              >
                Retry
              </button>
            )}
          </div>
        )}
        {activeCoachedMove ? (
          <div>
            <div className="flex items-baseline justify-between gap-3">
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="font-mono text-sm font-semibold text-[#F8FAFC] tabular-nums">
                  {activeCoachedMove.moveNumber}. {activeCoachedMove.san}
                </span>
                <span className="text-xs text-[#64748B]" aria-hidden="true">
                  ·
                </span>
                <span
                  className={`text-xs font-semibold ${
                    qualityStyle(activeCoachedMove.quality).colorClass
                  }`}
                >
                  {qualityStyle(activeCoachedMove.quality).label}
                </span>
              </div>
              {activeCoachedMove.ratingDelta !== 0 && (
                <span
                  className={`font-mono text-xs tabular-nums whitespace-nowrap ${
                    activeCoachedMove.ratingDelta > 0
                      ? 'text-[#10B981]'
                      : 'text-[#EF4444]'
                  }`}
                >
                  {activeCoachedMove.ratingDelta > 0 ? '+' : ''}
                  {activeCoachedMove.ratingDelta} live
                </span>
              )}
            </div>

            <p className="mt-2 text-sm text-[#CBD5E1] leading-relaxed">
              {activeCoachedMove.coachTip ?? 'Evaluating position…'}
            </p>

            {activeCoachedMove.bestMoveSan &&
              activeCoachedMove.bestMoveSan !== activeCoachedMove.san &&
              (activeCoachedMove.cpl ?? 0) >= 40 && (
                <div className="mt-3.5 flex items-center gap-4">
                  <button
                    type="button"
                    onClick={onToggleBetterArrow}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#10B981] hover:text-[#34D399] transition-colors whitespace-nowrap"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    {inspectedArrowPly === activeCoachedMove.ply
                      ? 'Hide Arrow & Return to Live'
                      : `Show ${activeCoachedMove.bestMoveSan} on Board`}
                  </button>
                  {canRetry && viewPly === null && (
                    <button
                      type="button"
                      onClick={onRetryLastMove}
                      className="text-xs font-medium text-[#F59E0B] hover:text-[#FBBF24] transition-colors whitespace-nowrap"
                    >
                      Retry Move
                    </button>
                  )}
                </div>
              )}
          </div>
        ) : (
          <div>
            <p className="text-sm font-medium text-[#F8FAFC]">
              Ready for Game #{profile.totalGamesPlayed + 1} · Base {profile.careerRating}
            </p>
            <p className="mt-1.5 text-xs text-[#94A3B8] leading-relaxed">
              Make your opening move. Opponent difficulty rises both move-by-move during this match
              and permanently across every game stored in {activePlayer.name}&apos;s profile.
            </p>
          </div>
        )}
      </div>

      {/* Section 3: Algebraic Notation History & Scrubbing */}
      <div className="p-5 sm:p-6 flex-1 flex flex-col min-h-[250px] max-h-[340px]">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="text-xs font-semibold text-[#94A3B8]">Move Sheet</h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={moves.length === 0 || viewPly === 0}
              onClick={onStepPrevious}
              aria-label="Previous move"
              className="p-1.5 text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/5 rounded disabled:opacity-30 disabled:pointer-events-none transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={viewPly === null}
              onClick={onStepNext}
              aria-label="Next move"
              className="p-1.5 text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/5 rounded disabled:opacity-30 disabled:pointer-events-none transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            {viewPly !== null && (
              <button
                type="button"
                onClick={() => onSelectPly(null)}
                className="ml-1 px-2 py-1 text-xs font-medium text-[#F59E0B] hover:text-[#FBBF24] transition-colors whitespace-nowrap"
              >
                Live
              </button>
            )}
          </div>
        </div>

        {movePairs.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-xs text-[#64748B]">
            Moves will appear here in algebraic notation.
          </div>
        ) : (
          <div
            ref={notationScrollRef}
            className="flex-1 overflow-y-auto pr-1 space-y-0.5 font-mono text-xs tabular-nums"
          >
            {movePairs.map((pair) => {
              const renderCell = (rec?: MoveRecord) => {
                if (!rec) return <span className="flex-1" />;
                const isSelectedPly =
                  (viewPly === null && rec.ply === moves.length) || viewPly === rec.ply;
                const qInfo = rec.isPlayerMove ? qualityStyle(rec.quality) : null;
                return (
                  <button
                    type="button"
                    onClick={() => onSelectPly(rec.ply === moves.length ? null : rec.ply)}
                    className={`flex-1 text-left px-2 py-1.5 rounded transition-colors flex items-center justify-between gap-1 ${
                      isSelectedPly
                        ? 'bg-[#F59E0B]/18 text-[#F8FAFC]'
                        : 'text-[#CBD5E1] hover:bg-white/5'
                    }`}
                  >
                    <span>{rec.san}</span>
                    {qInfo?.symbol && (
                      <span className={`text-[11px] font-semibold ${qInfo.colorClass}`}>
                        {qInfo.symbol}
                      </span>
                    )}
                  </button>
                );
              };

              return (
                <div
                  key={pair.moveNumber}
                  className="flex items-center gap-2 py-0.5 border-b border-slate-300/[0.05] last:border-b-0"
                >
                  <span className="w-7 text-[#64748B] shrink-0 text-right pr-1">
                    {pair.moveNumber}.
                  </span>
                  {renderCell(pair.white)}
                  {renderCell(pair.black)}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
};
