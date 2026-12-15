import React, { useState } from 'react';
import { Check, Pencil, Plus, Trash2, User } from 'lucide-react';
import { getChallengeStageLabel } from '../engine/adaptiveSystem';
import type { PlayerProfile } from '../types/chess';

interface ProfilesViewProps {
  profiles: PlayerProfile[];
  activeProfileId: string;
  onCreateProfile: (name: string) => void;
  onSelectProfile: (profileId: string) => void;
  onRenameProfile: (profileId: string, newName: string) => void;
  onDeleteProfile: (profileId: string) => void;
  onReturnToBoard: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'P';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function formatRelativeDate(ts: number): string {
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const ProfilesView: React.FC<ProfilesViewProps> = ({
  profiles,
  activeProfileId,
  onCreateProfile,
  onSelectProfile,
  onRenameProfile,
  onDeleteProfile,
  onReturnToBoard,
}) => {
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onCreateProfile(trimmed);
    setNewName('');
  };

  const startEditing = (profile: PlayerProfile) => {
    setEditingId(profile.id);
    setEditingName(profile.name);
    setDeletingId(null);
  };

  const commitRename = (profileId: string) => {
    if (editingName.trim()) {
      onRenameProfile(profileId, editingName.trim());
    }
    setEditingId(null);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/8 pb-6">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#FBF8F1]">
            Player Profiles
          </h1>
          <p className="mt-2 text-sm text-[#9DA3AE] max-w-2xl">
            Each player keeps an independent multi-game difficulty curve, skill breakdown, match
            history, and saved board state. Switch anytime without losing progress.
          </p>
        </div>
        <button
          type="button"
          onClick={onReturnToBoard}
          className="px-4 py-2 text-sm font-medium text-[#EDEBE6] border border-white/15 rounded-lg hover:bg-white/5 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          Back to Board
        </button>
      </div>

      {/* Create New Profile Bar */}
      <section className="bg-[#1B1E23] border border-white/8 rounded-xl p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#FBF8F1]">
              Create New Player Profile
            </h2>
            <p className="mt-1 text-xs text-[#8C939E]">
              Starts fresh at 650 Foundation and builds its own adaptive progression across games.
            </p>
          </div>
          <form
            onSubmit={handleCreateSubmit}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full md:w-auto"
          >
            <label htmlFor="new-player-name" className="sr-only">
              Player name
            </label>
            <input
              id="new-player-name"
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Enter player name"
              maxLength={28}
              className="px-3.5 py-2 text-sm bg-[#131518] border border-white/12 rounded-lg text-[#FBF8F1] placeholder:text-[#6F7682] focus:outline-none focus:border-[#D4A048] sm:w-60"
            />
            <button
              type="submit"
              disabled={!newName.trim()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-[#14171A] bg-[#D4A048] rounded-lg hover:bg-[#DFB05C] transition-colors disabled:opacity-40 disabled:pointer-events-none whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              New Profile
            </button>
          </form>
        </div>
      </section>

      {/* Player Roster */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-display text-xl font-semibold text-[#FBF8F1]">
            Saved Players
          </h2>
          <span className="text-xs font-mono tabular-nums text-[#8C939E]">
            {profiles.length} {profiles.length === 1 ? 'profile' : 'profiles'} stored locally
          </span>
        </div>

        <div className="divide-y divide-white/8 border border-white/8 rounded-xl bg-[#1B1E23] overflow-hidden">
          {profiles.map((player) => {
            const isActive = player.id === activeProfileId;
            const careerGrowth = player.stats.careerRating - player.stats.startingRating;
            const hasOngoingBoard =
              Boolean(player.activeGame) &&
              player.activeGame!.gameState === 'PLAYING' &&
              player.activeGame!.moves.length > 0;
            const isEditing = editingId === player.id;
            const isDeleting = deletingId === player.id;

            return (
              <div
                key={player.id}
                className={`p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5 transition-colors ${
                  isActive ? 'bg-white/[0.025]' : 'hover:bg-white/[0.015]'
                }`}
              >
                {/* Left: Identity & Multi-Game Stats */}
                <div className="flex items-start gap-4 min-w-0">
                  <div
                    className="w-11 h-11 rounded-lg flex items-center justify-center font-mono text-sm font-semibold text-[#14171A] shrink-0"
                    style={{ backgroundColor: player.accentColor }}
                    aria-hidden="true"
                  >
                    {getInitials(player.name)}
                  </div>

                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          commitRename(player.id);
                        }}
                        className="flex items-center gap-2"
                      >
                        <input
                          type="text"
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          maxLength={28}
                          autoFocus
                          className="px-2.5 py-1 text-sm bg-[#131518] border border-[#D4A048] rounded text-[#FBF8F1] focus:outline-none w-48"
                        />
                        <button
                          type="submit"
                          className="p-1.5 text-[#4EA874] hover:text-[#66C28D]"
                          aria-label="Save name"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                      </form>
                    ) : (
                      <div className="flex items-baseline gap-2.5 flex-wrap">
                        <h3 className="text-base font-semibold text-[#FBF8F1] truncate">
                          {player.name}
                        </h3>
                        {isActive && (
                          <span className="text-xs font-medium text-[#D4A048]">
                            Active Player
                          </span>
                        )}
                        <span className="text-xs text-[#6F7682]" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-xs text-[#8C939E]">
                          Last played {formatRelativeDate(player.lastPlayedAt)}
                        </span>
                      </div>
                    )}

                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#9DA3AE] font-mono tabular-nums">
                      <span>
                        Career{' '}
                        <strong className="text-[#FBF8F1] font-semibold">
                          {player.stats.careerRating}
                        </strong>{' '}
                        <span
                          className={
                            careerGrowth > 0
                              ? 'text-[#4EA874]'
                              : careerGrowth < 0
                                ? 'text-[#D66353]'
                                : 'text-[#8C939E]'
                          }
                        >
                          ({careerGrowth >= 0 ? '+' : ''}
                          {careerGrowth})
                        </span>
                      </span>
                      <span className="text-[#4B515C]" aria-hidden="true">
                        /
                      </span>
                      <span className="font-sans text-[#C6CBD3]">
                        {getChallengeStageLabel(player.stats.careerRating)}
                      </span>
                      <span className="text-[#4B515C]" aria-hidden="true">
                        /
                      </span>
                      <span>
                        {player.stats.totalGamesPlayed}{' '}
                        {player.stats.totalGamesPlayed === 1 ? 'game' : 'games'} ({player.stats.wins}–
                        {player.stats.draws}–{player.stats.losses})
                      </span>
                      <span className="text-[#4B515C]" aria-hidden="true">
                        /
                      </span>
                      <span>{player.stats.rollingAccuracy}% acc.</span>
                    </div>

                    {hasOngoingBoard && (
                      <p className="mt-1.5 text-xs text-[#8C939E]">
                        Saved game in progress · Move{' '}
                        {Math.ceil(player.activeGame!.moves.length / 2)} · Live strength{' '}
                        <span className="font-mono tabular-nums text-[#D4A048]">
                          {player.stats.challengeRating}
                        </span>
                      </p>
                    )}
                  </div>
                </div>

                {/* Right: Actions */}
                <div className="flex items-center gap-2 sm:gap-3 shrink-0 self-start lg:self-center">
                  {isActive ? (
                    <button
                      type="button"
                      onClick={onReturnToBoard}
                      className="px-4 py-2 text-xs font-semibold text-[#14171A] bg-[#D4A048] rounded-lg hover:bg-[#DFB05C] transition-colors whitespace-nowrap"
                    >
                      Continue Playing
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectProfile(player.id)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FBF8F1] border border-white/15 rounded-lg hover:bg-white/6 transition-colors whitespace-nowrap"
                    >
                      <User className="w-3.5 h-3.5" />
                      Switch & Play
                    </button>
                  )}

                  {!isEditing && (
                    <button
                      type="button"
                      onClick={() => startEditing(player)}
                      aria-label={`Rename ${player.name}`}
                      className="p-2 text-[#8C939E] hover:text-[#FBF8F1] hover:bg-white/5 rounded-lg transition-colors"
                      title="Rename profile"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {profiles.length > 1 &&
                    (!isDeleting ? (
                      <button
                        type="button"
                        onClick={() => {
                          setDeletingId(player.id);
                          setEditingId(null);
                        }}
                        aria-label={`Delete ${player.name}`}
                        className="p-2 text-[#8C939E] hover:text-[#D66353] hover:bg-white/5 rounded-lg transition-colors"
                        title="Delete profile"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setDeletingId(null);
                            onDeleteProfile(player.id);
                          }}
                          className="px-2.5 py-1.5 bg-[#D66353] text-[#14171A] font-semibold rounded-md hover:bg-[#e17464] transition-colors whitespace-nowrap"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingId(null)}
                          className="px-2 py-1.5 text-[#9DA3AE] hover:text-[#EDEBE6] whitespace-nowrap"
                        >
                          Cancel
                        </button>
                      </div>
                    ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
