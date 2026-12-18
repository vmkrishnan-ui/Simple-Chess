import React, { useMemo, useState } from 'react';
import { RotateCcw, Users } from 'lucide-react';
import { getChallengeStageLabel, getZpdStatusLabel } from '../engine/adaptiveSystem';
import { getDueDrills } from '../engine/spacedRepetition';
import type { PlayerProfile, RatingPoint } from '../types/chess';
import { SparklineChart } from './SparklineChart';

interface ProgressViewProps {
  player: PlayerProfile;
  onResetProfile: () => void;
  onOpenProfiles: () => void;
  onOpenDrills?: () => void;
  onReturnToBoard: () => void;
}

export const ProgressView: React.FC<ProgressViewProps> = ({
  player,
  onResetProfile,
  onOpenProfiles,
  onOpenDrills,
  onReturnToBoard,
}) => {
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [chartMode, setChartMode] = useState<'games' | 'moves'>('games');

  const profile = player.stats;
  const careerClimb = profile.careerRating - profile.startingRating;
  const dueDrillsCount = useMemo(() => getDueDrills(profile.reviewQueue).length, [profile.reviewQueue]);
  const masteredDrillsCount = useMemo(
    () => profile.reviewQueue.filter((item) => item.repetitions >= 2).length,
    [profile.reviewQueue]
  );

  const multiGamePoints: RatingPoint[] = useMemo(
    () =>
      profile.gameProgressionTimeline.map((pt) => ({
        step: pt.gameNumber,
        rating: pt.careerRating,
        secondaryRating: pt.peakInGameRating,
        accuracy: pt.accuracy,
        label: pt.label,
      })),
    [profile.gameProgressionTimeline]
  );

  const skillRows = [
    {
      label: 'Opening Discipline',
      value: profile.skills.opening,
      hint: 'Accuracy across the first 10 moves',
    },
    {
      label: 'Tactical Sharpness',
      value: profile.skills.tactics,
      hint: 'Blunder avoidance & capture awareness',
    },
    {
      label: 'Endgame Conversion',
      value: profile.skills.endgame,
      hint: 'Precision in simplified positions',
    },
    {
      label: 'Move Consistency',
      value: profile.skills.consistency,
      hint: 'Steady accuracy across full games',
    },
  ];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-10">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-300/10 pb-6">
        <div>
          <p className="text-xs text-[#F59E0B] font-medium">
            Player Profile · {player.name}
          </p>
          <h1 className="mt-1 font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#F8FAFC]">
            Improvement Curve
          </h1>
          <p className="mt-2 text-sm text-[#94A3B8] max-w-2xl">
            Difficulty climbs on two timelines: live within each game as you play sharper moves, and
            permanently across multiple games as your career baseline and floor rise.
          </p>
        </div>
        <div className="flex items-center gap-2.5 self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={onOpenProfiles}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-[#CBD5E1] border border-slate-300/15 rounded-lg hover:text-[#F8FAFC] hover:bg-white/5 transition-colors whitespace-nowrap"
          >
            <Users className="w-3.5 h-3.5" />
            Switch Player
          </button>
          <button
            type="button"
            onClick={onReturnToBoard}
            className="px-4 py-2 text-xs sm:text-sm font-semibold text-[#0B0F17] bg-[#F59E0B] rounded-lg hover:bg-[#FBBF24] transition-colors whitespace-nowrap"
          >
            Back to Board
          </button>
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8">
        <div>
          <p className="text-xs text-[#94A3B8]">Multi-Game Career Rating</p>
          <p className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-[#F8FAFC]">
            {profile.careerRating}
          </p>
          <p className="mt-1 text-xs text-[#F59E0B] tabular-nums">
            {careerClimb >= 0 ? '+' : ''}
            {careerClimb} across {profile.totalGamesPlayed}{' '}
            {profile.totalGamesPlayed === 1 ? 'game' : 'games'}
          </p>
        </div>
        <div>
          <p className="text-xs text-[#94A3B8]">Live / Peak Strength</p>
          <p className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-[#F8FAFC]">
            {profile.challengeRating}
            <span className="text-base font-normal text-[#94A3B8] ml-1.5">
              / {profile.peakRating}
            </span>
          </p>
          <p className="mt-1 text-xs text-[#94A3B8] tabular-nums">
            {getChallengeStageLabel(profile.challengeRating)} · ±{Math.round(profile.ratingDeviation)} RD
          </p>
        </div>
        <div>
          <p className="text-xs text-[#94A3B8]">ZPD Accuracy Band</p>
          <p className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-[#F8FAFC]">
            {profile.rollingAccuracy}%
          </p>
          <p className="mt-1 text-xs text-[#10B981] tabular-nums">
            {getZpdStatusLabel(profile.zpdZone)}
          </p>
        </div>
        <div>
          <p className="text-xs text-[#94A3B8]">Record &amp; Recall Drills</p>
          <p className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-[#F8FAFC]">
            {profile.wins}–{profile.draws}–{profile.losses}
          </p>
          <p className="mt-1 text-xs text-[#94A3B8] tabular-nums">
            {masteredDrillsCount} mastered ·{' '}
            {dueDrillsCount > 0 && onOpenDrills ? (
              <button
                type="button"
                onClick={onOpenDrills}
                className="text-[#F59E0B] hover:text-[#FBBF24] font-medium transition-colors"
              >
                {dueDrillsCount} due →
              </button>
            ) : (
              <span>{dueDrillsCount} due</span>
            )}
          </p>
        </div>
      </div>

      {/* Chart + Skill Dimensions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <section className="lg:col-span-7 bg-[#171E29] border border-slate-300/10 rounded-xl p-6 flex flex-col justify-between">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-5">
            <div>
              <h2 className="font-display text-xl font-semibold text-[#F8FAFC]">
                {chartMode === 'games'
                  ? 'Multi-Game Career Progression'
                  : 'Move-by-Move Live Strength'}
              </h2>
              <p className="text-xs text-[#94A3B8] mt-1">
                {chartMode === 'games'
                  ? 'Solid amber: permanent career baseline · Dashed emerald: in-game peak'
                  : 'Real-time opponent strength across every move you have played'}
              </p>
            </div>

            <div className="flex items-center gap-1 p-0.5 bg-[#111722] border border-slate-300/12 rounded-lg self-start shrink-0">
              <button
                type="button"
                onClick={() => setChartMode('games')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  chartMode === 'games'
                    ? 'bg-[#1F2837] text-[#F8FAFC]'
                    : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                }`}
              >
                Across Games
              </button>
              <button
                type="button"
                onClick={() => setChartMode('moves')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  chartMode === 'moves'
                    ? 'bg-[#1F2837] text-[#F8FAFC]'
                    : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                }`}
              >
                Move by Move
              </button>
            </div>
          </div>

          <div className="pt-2">
            {chartMode === 'games' ? (
              <SparklineChart
                points={multiGamePoints}
                height={220}
                detailed
                showSecondaryLine
              />
            ) : (
              <SparklineChart points={profile.ratingTimeline} height={220} detailed />
            )}
          </div>
        </section>

        <section className="lg:col-span-5 bg-[#171E29] border border-slate-300/10 rounded-xl p-6">
          <h2 className="font-display text-xl font-semibold text-[#F8FAFC]">
            Skill Dimensions
          </h2>
          <p className="text-xs text-[#94A3B8] mt-1 mb-6">
            Derived directly from centipawn loss across game phases
          </p>
          <div className="space-y-5">
            {skillRows.map((skill) => (
              <div key={skill.label}>
                <div className="flex items-baseline justify-between gap-4">
                  <span className="text-sm font-medium text-[#E2E8F0]">{skill.label}</span>
                  <span className="font-mono text-sm tabular-nums text-[#F59E0B]">
                    {skill.value}
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full rounded-full bg-slate-300/10 overflow-hidden">
                  <div
                    className="h-full bg-[#F59E0B] rounded-full transition-transform duration-300 origin-left"
                    style={{ transform: `scaleX(${Math.max(0.05, skill.value / 100)})` }}
                  />
                </div>
                <p className="mt-1 text-xs text-[#64748B]">{skill.hint}</p>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Recent Games Archive */}
      <section className="border-t border-slate-300/10 pt-8">
        <div className="flex items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#F8FAFC]">
              Completed Matches · {player.name}
            </h2>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Each completed match shifts the permanent career baseline for the next game
            </p>
          </div>
          <div>
            {!confirmingReset ? (
              <button
                type="button"
                onClick={() => setConfirmingReset(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-[#94A3B8] hover:text-[#E2E8F0] transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset {player.name}&apos;s Stats
              </button>
            ) : (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-[#EF4444]">Reset this profile to 650?</span>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmingReset(false);
                    onResetProfile();
                  }}
                  className="px-2.5 py-1 bg-[#EF4444] text-[#0B0F17] font-semibold rounded hover:bg-[#F87171] transition-colors whitespace-nowrap"
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingReset(false)}
                  className="px-2.5 py-1 text-[#94A3B8] hover:text-[#E2E8F0] transition-colors whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>

        {profile.gameHistory.length === 0 ? (
          <div className="py-12 text-center border border-slate-300/10 rounded-xl bg-[#171E29]/60">
            <p className="text-sm text-[#94A3B8]">
              No completed matches yet for {player.name}. Finish your first game to log how your
              career difficulty climbs from match to match.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto border border-slate-300/10 rounded-xl bg-[#171E29]">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-300/10 text-xs text-[#94A3B8]">
                  <th className="py-3 px-4 font-medium">Game</th>
                  <th className="py-3 px-4 font-medium">Outcome</th>
                  <th className="py-3 px-4 font-medium">Accuracy</th>
                  <th className="py-3 px-4 font-medium">In-Game Peak</th>
                  <th className="py-3 px-4 font-medium">Career Baseline Shift</th>
                  <th className="py-3 px-4 font-medium">Mistakes / Blunders</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300/8">
                {profile.gameHistory.map((game) => {
                  const careerDelta = game.careerClimb;
                  const resultColor =
                    game.result === 'win'
                      ? 'text-[#10B981]'
                      : game.result === 'loss'
                        ? 'text-[#EF4444]'
                        : 'text-[#F59E0B]';
                  return (
                    <tr key={game.id} className="hover:bg-white/[0.02] transition-colors">
                      <td className="py-3 px-4 font-mono tabular-nums text-[#94A3B8]">
                        #{game.gameNumber}
                      </td>
                      <td className="py-3 px-4">
                        <span className={`font-medium capitalize ${resultColor}`}>
                          {game.result}
                        </span>
                        <span className="text-xs text-[#94A3B8] ml-2">
                          {game.endReason} · {game.playerColor === 'w' ? 'White' : 'Black'}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#E2E8F0]">
                        {game.accuracy}%
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#CBD5E1]">
                        {game.peakInGameRating}
                        {game.inGameClimb > 0 && (
                          <span className="ml-1.5 text-xs text-[#10B981]">
                            (+{game.inGameClimb})
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums">
                        <span className="text-[#CBD5E1]">
                          {game.startRating} → {game.endRating}
                        </span>
                        <span
                          className={`ml-2 text-xs ${
                            careerDelta >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'
                          }`}
                        >
                          ({careerDelta >= 0 ? '+' : ''}
                          {careerDelta})
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#94A3B8]">
                        {game.mistakes} / {game.blunders}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
