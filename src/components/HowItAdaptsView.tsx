import React from 'react';
import { getChallengeStageLabel } from '../engine/adaptiveSystem';
import type { LocalComputeCapabilities, PlayerProfile } from '../types/chess';
import { PWAInstallButton } from './PWAInstallButton';

interface HowItAdaptsViewProps {
  player: PlayerProfile;
  computeCapabilities: LocalComputeCapabilities;
  onReturnToBoard: () => void;
}

export const HowItAdaptsView: React.FC<HowItAdaptsViewProps> = ({
  player,
  computeCapabilities,
  onReturnToBoard,
}) => {
  const profile = player.stats;
  const clampedRating = Math.max(550, Math.min(2400, profile.challengeRating));
  const currentTemperature = Math.round(
    Math.max(5, 240 * Math.exp(-(clampedRating - 600) / 410))
  );
  const currentDepth =
    clampedRating >= 1750
      ? '4 ply + deep tactical quiescence'
      : clampedRating >= 1320
        ? '3 ply + tactical capture quiescence'
        : clampedRating >= 920
          ? '2 ply + selective capture lookahead'
          : clampedRating >= 740
            ? '2 ply + immediate threat check'
            : '1 ply foundation evaluation';

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/8 pb-6">
        <div>
          <p className="text-xs text-[#D4A048] font-medium">
            Active Profile · {player.name}
          </p>
          <h1 className="mt-1 font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#FBF8F1] text-balance">
            How Real-Time &amp; Multi-Game Adaptation Works
          </h1>
          <p className="mt-2 text-sm text-[#9DA3AE] max-w-2xl leading-relaxed">
            Simple Chess removes manual difficulty menus completely. Each player profile climbs on
            two synchronized layers: immediate pressure inside every game and permanent career
            growth across multiple games.
          </p>
        </div>
        <button
          type="button"
          onClick={onReturnToBoard}
          className="px-4 py-2 text-sm font-medium text-[#14171A] bg-[#D4A048] rounded-lg hover:bg-[#DFB05C] transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          Resume Playing
        </button>
      </div>

      {/* Live Engine Snapshot derived directly from current player profile */}
      <section className="bg-[#1B1E23] border border-white/8 rounded-xl p-6">
        <p className="text-xs text-[#8C939E]">
          {player.name}&apos;s Live Engine Calibration Right Now
        </p>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-4 gap-6">
          <div>
            <p className="text-xs text-[#8C939E]">Career Baseline</p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#FBF8F1]">
              {profile.careerRating}
            </p>
            <p className="mt-1 text-xs text-[#D4A048]">
              Across {profile.totalGamesPlayed}{' '}
              {profile.totalGamesPlayed === 1 ? 'game' : 'games'}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#8C939E]">Live Strength</p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#FBF8F1]">
              {profile.challengeRating}
            </p>
            <p className="mt-1 text-xs text-[#9DA3AE]">
              {getChallengeStageLabel(profile.challengeRating)} · Floor {profile.careerFloor}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#8C939E]">Search Horizon</p>
            <p className="mt-1 text-sm font-medium text-[#EDEBE6] leading-snug">{currentDepth}</p>
            <p className="mt-1 text-xs text-[#8C939E]">Deepens as you climb</p>
          </div>
          <div>
            <p className="text-xs text-[#8C939E]">Precision Spread</p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#FBF8F1]">
              ±{(currentTemperature / 100).toFixed(2)}
              <span className="text-sm font-normal text-[#9DA3AE] ml-1">pawns</span>
            </p>
            <p className="mt-1 text-xs text-[#8C939E]">Tightens move by move</p>
          </div>
        </div>
      </section>

      {/* Local Offline Hardware Acceleration */}
      <section className="bg-[#1B1E23] border border-white/8 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs text-[#8C939E]">Offline &amp; Local Hardware</p>
            <h2 className="mt-1 font-display text-lg font-semibold text-[#FBF8F1]">
              100% On-Device CPU &amp; GPU Engine
            </h2>
          </div>
          <PWAInstallButton />
        </div>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-6">
          <div>
            <p className="text-xs text-[#8C939E]">Local CPU Pool</p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#FBF8F1]">
              {computeCapabilities.workerThreads}{' '}
              {computeCapabilities.workerThreads === 1 ? 'worker' : 'workers'}
            </p>
            <p className="mt-1 text-xs text-[#9DA3AE] tabular-nums">
              Across {computeCapabilities.cpuCores} logical CPU{' '}
              {computeCapabilities.cpuCores === 1 ? 'core' : 'cores'}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#8C939E]">Local GPU Acceleration</p>
            <p className="mt-1 text-sm font-semibold text-[#FBF8F1] leading-snug">
              {computeCapabilities.gpuBackend}
            </p>
            <p className="mt-1 text-xs text-[#9DA3AE] truncate" title={computeCapabilities.gpuLabel}>
              {computeCapabilities.gpuLabel}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#8C939E]">Offline Playability</p>
            <p className="mt-1 text-sm font-semibold text-[#4EA874] leading-snug">
              {computeCapabilities.offlineReady ? 'Ready Offline' : 'Local Storage Active'}
            </p>
            <p className="mt-1 text-xs text-[#9DA3AE]">
              No internet or cloud server needed
            </p>
          </div>
        </div>
      </section>

      {/* Four Editorial Principles */}
      <div className="space-y-8">
        <article className="border-b border-white/8 pb-7">
          <h2 className="font-display text-xl font-semibold text-[#FBF8F1]">
            01. Live Strength Surge Within Every Game
          </h2>
          <p className="mt-2 text-sm text-[#B4BAC4] leading-relaxed max-w-3xl">
            After each move you make, the engine measures centipawn loss against the strongest
            tactical reply. Accurate play and growing material advantages immediately add an in-game
            rating surge — so if you take control in the opening, the opponent tightens its search
            and fights back harder in the middlegame.
          </p>
        </article>

        <article className="border-b border-white/8 pb-7">
          <h2 className="font-display text-xl font-semibold text-[#FBF8F1]">
            02. Permanent Career Growth Across Multiple Games
          </h2>
          <p className="mt-2 text-sm text-[#B4BAC4] leading-relaxed max-w-3xl">
            Every completed match permanently consolidates part of your in-game surge, multi-game
            experience, accuracy, and win streaks into your Career Baseline and Career Floor. Even
            after tough losses, your floor keeps stepping higher across games so each new match
            starts stronger than where you began weeks ago.
          </p>
        </article>

        <article className="border-b border-white/8 pb-7">
          <h2 className="font-display text-xl font-semibold text-[#FBF8F1]">
            03. Dedicated Profiles for Every Player
          </h2>
          <p className="mt-2 text-sm text-[#B4BAC4] leading-relaxed max-w-3xl">
            Every player profile stores its own Career Baseline, live board state, match archive,
            and skill dimensions independently. Switching between players preserves mid-game boards
            and keeps each person&apos;s long-term improvement curve completely separate.
          </p>
        </article>

        <article>
          <h2 className="font-display text-xl font-semibold text-[#FBF8F1]">
            04. Runs 100% Offline on Your Device
          </h2>
          <p className="mt-2 text-sm text-[#B4BAC4] leading-relaxed max-w-3xl">
            Install Simple Chess once on Windows, macOS, Linux, Android, or iOS to play without an
            internet connection. Candidate moves are pre-scored in parallel using your device&apos;s
            GPU when WebGPU is available, then searched across a multi-core local CPU Web Worker
            pool so the board stays responsive even on mobile devices.
          </p>
        </article>
      </div>
    </div>
  );
};

