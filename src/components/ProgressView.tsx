import React, { useMemo, useState } from 'react';
import { RotateCcw, Users } from 'lucide-react';
import { getChallengeStageLabel } from '../engine/adaptiveSystem';
import type { PlayerProfile, RatingPoint } from '../types/chess';
import { SparklineChart } from './SparklineChart';

interface ProgressViewProps {
  player: PlayerProfile;
  onResetProfile: () => void;
  onOpenProfiles: () => void;
  onReturnToBoard: () => void;
}

export const ProgressView: React.FC<ProgressViewProps> = ({
  player,
  onResetProfile,
  onOpenProfiles,
  onReturnToBoard,
}) => {
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [chartMode, setChartMode] = useState<'games' | 'moves'>('games');

  const profile = player.stats;
  const careerClimb = profile.careerRating - profile.startingRating;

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
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/8 pb-6">
        <div>
          <p className="text-xs text-[#D4A048] font-medium">
            Player Profile · {player.name}
          </p>
          <h1 className="mt-1 font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#FBF8F1]">
            Improvement Curve
          </h1>
          <p className="mt-2 text-sm text-[#9DA3AE] max-w-2xl">
            Difficulty climbs on two timelines: live within each game as you play sharper moves, and
            permanently across multiple games as your career baseline and floor rise.
          </p>
        </div>
        <div className="flex items-center gap-2.5 self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={onOpenProfiles}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-[#C6CBD3] border border-white/12 rounded-lg hover:text-[#FBF8F1] hover:bg-white/5 transition-colors whitespace-nowrap"
          >
            <Users className="w-3.5 h-3.5" />
            Switch Player
          </button>
          <button
            type="button"
            onClick={onReturnToBoard}
            className="px-4 py-2 text-xs sm:text-sm font-medium text-[#EDEBE6] border border-white/15 rounded-lg hover:bg-white/5 transition-colors whitespace-nowrap"
          >
            Back to Board
          </button>
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8">
        <div>
          <p className="text-xs text-[#8C939E]">Multi-Game Career Rating</p>
          <p className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-[#FBF8F1]">
            {profile.careerRating}
          </p>
          <p className="mt-1 text-xs text-[#D4A048] tabular-nums">
            {careerClimb >= 0 ? '+' : ''}
            {careerClimb} across {profile.totalGamesPlayed}{' '}
            {profile.totalGamesPlayed === 1 ? 'game' : 'games'}
          </p>
        </div>
        <div>
          <p className="text-xs text-[#8C939E]">Live / Peak Strength</p>
          <p className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-[#FBF8F1]">
            {profile.challengeRating}
            <span className="text-base font-normal text-[#8C939E] ml-1.5">
              / {profile.peakRating}
            </span>
          </p>
          <p className="mt-1 text-xs text-[#9DA3AE] tabular-nums">
            {getChallengeStageLabel(profile.challengeRating)} · Floor {profile.careerFloor}
          </p>
        </div>
        <div>
          <p className="text-xs text-[#8C939E]">Rolling Accuracy</p>
          <p className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-[#FBF8F1]">
            {profile.rollingAccuracy}%
          </p>
          <p className="mt-1 text-xs text-[#9DA3AE] tabular-nums">
            {profile.totalMovesPlayed} moves · Avg {profile.rollingCpl} cp loss
          </p>
        </div>
        <div>
          <p className="text-xs text-[#8C939E]">Completed Record</p>
          <p className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-[#FBF8F1]">
            {profile.wins}–{profile.draws}–{profile.losses}
          </p>
          <p className="mt-1 text-xs text-[#9DA3AE] tabular-nums">
            Win streak {profile.currentStreak}
          </p>
        </div>
      </div>

      {/* Chart + Skill Dimensions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <section className="lg:col-span-7 bg-[#1B1E23] border border-white/8 rounded-xl p-6 flex flex-col justify-between">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-5">
            <div>
              <h2 className="font-display text-xl font-semibold text-[#FBF8F1]">
                {chartMode === 'games'
                  ? 'Multi-Game Career Progression'
                  : 'Move-by-Move Live Strength'}
              </h2>
              <p className="text-xs text-[#8C939E] mt-1">
                {chartMode === 'games'
                  ? 'Solid brass: permanent career baseline · Dashed green: in-game peak'
                  : 'Real-time opponent strength across every move you have played'}
              </p>
            </div>

            <div className="flex items-center gap-1 p-0.5 bg-[#131518] border border-white/10 rounded-lg self-start shrink-0">
              <button
                type="button"
                onClick={() => setChartMode('games')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  chartMode === 'games'
                    ? 'bg-[#262B33] text-[#FBF8F1]'
                    : 'text-[#8C939E] hover:text-[#EDEBE6]'
                }`}
              >
                Across Games
              </button>
              <button
                type="button"
                onClick={() => setChartMode('moves')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  chartMode === 'moves'
                    ? 'bg-[#262B33] text-[#FBF8F1]'
                    : 'text-[#8C939E] hover:text-[#EDEBE6]'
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

        <section className="lg:col-span-5 bg-[#1B1E23] border border-white/8 rounded-xl p-6">
          <h2 className="font-display text-xl font-semibold text-[#FBF8F1]">
            Skill Dimensions
          </h2>
          <p className="text-xs text-[#8C939E] mt-1 mb-6">
            Derived directly from centipawn loss across game phases
          </p>
          <div className="space-y-5">
            {skillRows.map((skill) => (
              <div key={skill.label}>
                <div className="flex items-baseline justify-between gap-4">
                  <span className="text-sm font-medium text-[#EDEBE6]">{skill.label}</span>
                  <span className="font-mono text-sm tabular-nums text-[#D4A048]">
                    {skill.value}
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full rounded-full bg-white/8 overflow-hidden">
                  <div
                    className="h-full bg-[#D4A048] rounded-full transition-transform duration-300 origin-left"
                    style={{ transform: `scaleX(${Math.max(0.05, skill.value / 100)})` }}
                  />
                </div>
                <p className="mt-1 text-xs text-[#7E8591]">{skill.hint}</p>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Recent Games Archive */}
      <section className="border-t border-white/8 pt-8">
        <div className="flex items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#FBF8F1]">
              Completed Matches · {player.name}
            </h2>
            <p className="text-xs text-[#8C939E] mt-0.5">
              Each completed match shifts the permanent career baseline for the next game
            </p>
          </div>
          <div>
            {!confirmingReset ? (
              <button
                type="button"
                onClick={() => setConfirmingReset(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-[#9DA3AE] hover:text-[#EDEBE6] transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset {player.name}&apos;s Stats
              </button>
            ) : (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-[#D66353]">Reset this profile to 650?</span>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmingReset(false);
                    onResetProfile();
                  }}
                  className="px-2.5 py-1 bg-[#D66353] text-[#14171A] font-medium rounded hover:bg-[#e17464] transition-colors whitespace-nowrap"
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingReset(false)}
                  className="px-2.5 py-1 text-[#9DA3AE] hover:text-[#EDEBE6] transition-colors whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>

        {profile.gameHistory.length === 0 ? (
          <div className="py-12 text-center border border-white/8 rounded-xl bg-[#1B1E23]/60">
            <p className="text-sm text-[#9DA3AE]">
              No completed matches yet for {player.name}. Finish your first game to log how your
              career difficulty climbs from match to match.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto border border-white/8 rounded-xl bg-[#1B1E23]">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/8 text-xs text-[#8C939E]">
                  <th className="py-3 px-4 font-medium">Game</th>
                  <th className="py-3 px-4 font-medium">Outcome</th>
                  <th className="py-3 px-4 font-medium">Accuracy</th>
                  <th className="py-3 px-4 font-medium">In-Game Peak</th>
                  <th className="py-3 px-4 font-medium">Career Baseline Shift</th>
                  <th className="py-3 px-4 font-medium">Mistakes / Blunders</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6">
                {profile.gameHistory.map((game) => {
                  const careerDelta = game.careerClimb;
                  const resultColor =
                    game.result === 'win'
                      ? 'text-[#4EA874]'
                      : game.result === 'loss'
                        ? 'text-[#D66353]'
                        : 'text-[#D4A048]';
                  return (
                    <tr key={game.id} className="hover:bg-white/[0.02] transition-colors">
                      <td className="py-3 px-4 font-mono tabular-nums text-[#9DA3AE]">
                        #{game.gameNumber}
                      </td>
                      <td className="py-3 px-4">
                        <span className={`font-medium capitalize ${resultColor}`}>
                          {game.result}
                        </span>
                        <span className="text-xs text-[#8C939E] ml-2">
                          {game.endReason} · {game.playerColor === 'w' ? 'White' : 'Black'}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#EDEBE6]">
                        {game.accuracy}%
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#C6CBD3]">
                        {game.peakInGameRating}
                        {game.inGameClimb > 0 && (
                          <span className="ml-1.5 text-xs text-[#4EA874]">
                            (+{game.inGameClimb})
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums">
                        <span className="text-[#C6CBD3]">
                          {game.startRating} → {game.endRating}
                        </span>
                        <span
                          className={`ml-2 text-xs ${
                            careerDelta >= 0 ? 'text-[#4EA874]' : 'text-[#D66353]'
                          }`}
                        >
                          ({careerDelta >= 0 ? '+' : ''}
                          {careerDelta})
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#9DA3AE]">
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
