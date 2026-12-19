import React from 'react';
import { getChallengeStageLabel, getZpdStatusLabel } from '../engine/adaptiveSystem';
import { getRatingTemperatureCp, getSearchProfileForRating } from '../engine/chessEngine';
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
  const currentTemperature = Math.round(getRatingTemperatureCp(profile.challengeRating));
  const { targetDepth, maxQDepth } = getSearchProfileForRating(profile.challengeRating);
  const currentDepth =
    targetDepth >= 6
      ? '6 ply + deep tactical quiescence'
      : targetDepth === 5
        ? '5 ply + deep tactical quiescence'
        : targetDepth === 4
          ? '4 ply + tactical capture quiescence'
          : targetDepth === 3
            ? '3 ply + tactical capture quiescence'
            : targetDepth === 2 && maxQDepth >= 2
              ? '2 ply + capture lookahead'
              : '1 ply foundation evaluation';

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-300/10 pb-6">
        <div>
          <p className="text-xs text-[#F59E0B] font-medium">
            Active Profile · {player.name}
          </p>
          <h1 className="mt-1 font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#F8FAFC] text-balance">
            How Real-Time &amp; Multi-Game Adaptation Works
          </h1>
          <p className="mt-2 text-sm text-[#94A3B8] max-w-2xl leading-relaxed">
            Simple Chess removes manual difficulty menus completely. Each player profile climbs on
            two synchronized layers: immediate pressure inside every game and permanent career
            growth across multiple games.
          </p>
        </div>
        <button
          type="button"
          onClick={onReturnToBoard}
          className="px-4 py-2 text-sm font-semibold text-[#0B0F17] bg-[#F59E0B] rounded-lg hover:bg-[#FBBF24] transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          Resume Playing
        </button>
      </div>

      {/* Live Engine Snapshot derived directly from current player profile */}
      <section className="bg-[#171E29] border border-slate-300/10 rounded-xl p-6">
        <p className="text-xs text-[#94A3B8]">
          {player.name}&apos;s Live Engine Calibration Right Now
        </p>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-4 gap-6">
          <div>
            <p className="text-xs text-[#94A3B8]">CAT Rating &amp; Uncertainty</p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#F8FAFC]">
              {profile.careerRating}
              <span className="text-sm font-normal text-[#94A3B8] ml-1.5">
                ±{Math.round(profile.ratingDeviation)} RD
              </span>
            </p>
            <p className="mt-1 text-xs text-[#F59E0B]">
              Across {profile.totalGamesPlayed}{' '}
              {profile.totalGamesPlayed === 1 ? 'game' : 'games'}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#94A3B8]">Live ZPD Target</p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#F8FAFC]">
              {profile.challengeRating}
            </p>
            <p className="mt-1 text-xs text-[#94A3B8]">
              {getChallengeStageLabel(profile.challengeRating)} · {getZpdStatusLabel(profile.zpdZone)}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#94A3B8]">Search Horizon</p>
            <p className="mt-1 text-sm font-medium text-[#E2E8F0] leading-snug">{currentDepth}</p>
            <p className="mt-1 text-xs text-[#64748B]">Deepens as you climb</p>
          </div>
          <div>
            <p className="text-xs text-[#94A3B8]">Precision Spread</p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#F8FAFC]">
              ±{(currentTemperature / 100).toFixed(2)}
              <span className="text-sm font-normal text-[#94A3B8] ml-1">pawns</span>
            </p>
            <p className="mt-1 text-xs text-[#64748B]">Tightens move by move</p>
          </div>
        </div>
      </section>

      {/* Local Offline Hardware Acceleration */}
      <section className="bg-[#171E29] border border-slate-300/10 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs text-[#94A3B8]">Offline &amp; Local Hardware</p>
            <h2 className="mt-1 font-display text-lg font-semibold text-[#F8FAFC]">
              100% On-Device Worker Engine &amp; 3D Graphics
            </h2>
          </div>
          <PWAInstallButton />
        </div>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-6">
          <div>
            <p className="text-xs text-[#94A3B8]">Search Worker Pool</p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#F8FAFC]">
              {computeCapabilities.workerThreads}{' '}
              {computeCapabilities.workerThreads === 1 ? 'worker' : 'workers'}
            </p>
            <p className="mt-1 text-xs text-[#94A3B8] tabular-nums">
              Concurrent analysis &amp; bot search ({computeCapabilities.cpuCores} CPU{' '}
              {computeCapabilities.cpuCores === 1 ? 'core' : 'cores'})
            </p>
          </div>
          <div>
            <p className="text-xs text-[#94A3B8]">3D Graphics Backend</p>
            <p className="mt-1 text-sm font-semibold text-[#F8FAFC] leading-snug">
              {computeCapabilities.gpuBackend}
            </p>
            <p className="mt-1 text-xs text-[#94A3B8] truncate" title={computeCapabilities.gpuLabel}>
              {computeCapabilities.gpuLabel}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#94A3B8]">Offline Playability</p>
            <p className="mt-1 text-sm font-semibold text-[#10B981] leading-snug">
              {computeCapabilities.offlineReady ? 'Ready Offline' : 'Local Storage Active'}
            </p>
            <p className="mt-1 text-xs text-[#94A3B8]">
              No internet or cloud server needed
            </p>
          </div>
        </div>
      </section>

      {/* Four Editorial Principles */}
      <div className="space-y-8">
        <article className="border-b border-slate-300/10 pb-7">
          <h2 className="font-display text-xl font-semibold text-[#F8FAFC]">
            01. Zone of Proximal Development &amp; the 85% Optimal Rule
          </h2>
          <p className="mt-2 text-sm text-[#CBD5E1] leading-relaxed max-w-3xl">
            Research on skill acquisition shows learning accelerates fastest when success hovers
            around 82–85% accuracy. Instead of pushing blindly upward every move, Simple Chess
            steers live opponent strength to keep you in the 72–86% ZPD band — accelerating when
            you exceed 86% and easing gently if repeated blunders drop you below 72%.
          </p>
        </article>

        <article className="border-b border-slate-300/10 pb-7">
          <h2 className="font-display text-xl font-semibold text-[#F8FAFC]">
            02. Bayesian CAT Uncertainty Calibration (±RD)
          </h2>
          <p className="mt-2 text-sm text-[#CBD5E1] leading-relaxed max-w-3xl">
            Inspired by Computerized Adaptive Testing and Glicko rating deviation, each profile
            tracks an explicit uncertainty interval (RD) along an internal 550–2300 difficulty
            scale controlling search depth (1–6 ply) and move-selection precision. New or inconsistent
            profiles calibrate in larger steps to find their true level quickly; as evidence
            accumulates, your baseline stabilizes against lucky streaks or isolated slips.
          </p>
        </article>

        <article className="border-b border-slate-300/10 pb-7">
          <h2 className="font-display text-xl font-semibold text-[#F8FAFC]">
            03. SM-2 Spaced Retrieval Practice (Recall Drills)
          </h2>
          <p className="mt-2 text-sm text-[#CBD5E1] leading-relaxed max-w-3xl">
            Significant live-game errors (75+ centipawn loss) are automatically saved to your
            profile&apos;s Recall Drills queue. Solving the position from memory triggers SM-2
            spaced scheduling (1 day → 3 days → expanding ease intervals) and reinforces your
            opening, tactical, or endgame skill dimensions.
          </p>
        </article>

        <article>
          <h2 className="font-display text-xl font-semibold text-[#F8FAFC]">
            04. 100% Offline, Multi-Profile Execution
          </h2>
          <p className="mt-2 text-sm text-[#CBD5E1] leading-relaxed max-w-3xl">
            Every player profile keeps its own Career Baseline, Rating Deviation, Recall Drills
            queue, and mid-game board offline on your device. Engine search and move coaching run
            concurrently in local Web Workers while Three.js hardware-renders the 3D board via WebGL2.
          </p>
        </article>
      </div>
    </div>
  );
};

