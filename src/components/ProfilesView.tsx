import React, { useRef, useState } from 'react';
import { Check, Pencil, Plus, Trash2, Upload, User } from 'lucide-react';
import { getChallengeStageLabel } from '../engine/adaptiveSystem';
import type { PlayerProfile } from '../types/chess';
import { getProfileInitials } from '../utils/chessHelpers';

interface ProfilesViewProps {
  profiles: PlayerProfile[];
  activeProfileId: string;
  onCreateProfile: (name: string) => void;
  onSelectProfile: (profileId: string) => void;
  onRenameProfile: (profileId: string, newName: string) => void;
  onDeleteProfile: (profileId: string) => void;
  onImportBackup?: (rawJson: string) => { ok: boolean; error?: string };
  onReturnToBoard: () => void;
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
  onImportBackup,
  onReturnToBoard,
}) => {
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportBackup) return;
    try {
      const raw = await file.text();
      const res = onImportBackup(raw);
      setImportFeedback(res.ok ? 'Backup restored successfully.' : res.error ?? 'Import failed.');
    } catch {
      setImportFeedback('Could not read the selected file.');
    }
  };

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
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-300/10 pb-6">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#F8FAFC]">
            Player Profiles
          </h1>
          <p className="mt-2 text-sm text-[#94A3B8] max-w-2xl">
            Each player keeps an independent multi-game difficulty curve, skill breakdown, match
            history, and saved board state. Switch anytime without losing progress.
          </p>
        </div>
        <button
          type="button"
          onClick={onReturnToBoard}
          className="px-4 py-2 text-sm font-medium text-[#E2E8F0] border border-slate-300/15 rounded-lg hover:bg-white/5 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          Back to Board
        </button>
      </div>

      {/* Create New Profile Bar */}
      <section className="bg-[#171E29] border border-slate-300/10 rounded-xl p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#F8FAFC]">
              Create New Player Profile
            </h2>
            <p className="mt-1 text-xs text-[#94A3B8]">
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
              className="px-3.5 py-2 text-sm bg-[#111722] border border-slate-300/15 rounded-lg text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#F59E0B] sm:w-60"
            />
            <button
              type="submit"
              disabled={!newName.trim()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-[#0B0F17] bg-[#F59E0B] rounded-lg hover:bg-[#FBBF24] transition-colors disabled:opacity-40 disabled:pointer-events-none whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              New Profile
            </button>
          </form>
        </div>
      </section>

      {/* Player Roster */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-baseline gap-3">
            <h2 className="font-display text-xl font-semibold text-[#F8FAFC]">
              Saved Players
            </h2>
            <span className="text-xs font-mono tabular-nums text-[#94A3B8]">
              {profiles.length} {profiles.length === 1 ? 'profile' : 'profiles'} stored locally
            </span>
          </div>
          {onImportBackup && (
            <div className="flex items-center gap-3">
              {importFeedback && (
                <span className="text-xs text-[#F59E0B]">{importFeedback}</span>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#CBD5E1] border border-slate-300/15 rounded-lg hover:text-[#F8FAFC] hover:bg-white/5 transition-colors whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Import Backup
              </button>
            </div>
          )}
        </div>

        <div className="divide-y divide-slate-300/10 border border-slate-300/10 rounded-xl bg-[#171E29] overflow-hidden">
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
                  isActive ? 'bg-[#1F2837]/60' : 'hover:bg-white/[0.02]'
                }`}
              >
                {/* Left: Identity & Multi-Game Stats */}
                <div className="flex items-start gap-4 min-w-0">
                  <div
                    className="w-11 h-11 rounded-lg flex items-center justify-center font-mono text-sm font-semibold text-[#0B0F17] shrink-0"
                    style={{ backgroundColor: player.accentColor }}
                    aria-hidden="true"
                  >
                    {getProfileInitials(player.name)}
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
                          className="px-2.5 py-1 text-sm bg-[#111722] border border-[#F59E0B] rounded text-[#F8FAFC] focus:outline-none w-48"
                        />
                        <button
                          type="submit"
                          className="p-1.5 text-[#10B981] hover:text-[#34D399]"
                          aria-label="Save name"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                      </form>
                    ) : (
                      <div className="flex items-baseline gap-2.5 flex-wrap">
                        <h3 className="text-base font-semibold text-[#F8FAFC] truncate">
                          {player.name}
                        </h3>
                        {isActive && (
                          <span className="text-xs font-medium text-[#F59E0B]">
                            Active Player
                          </span>
                        )}
                        <span className="text-xs text-[#64748B]" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-xs text-[#94A3B8]">
                          Last played {formatRelativeDate(player.lastPlayedAt)}
                        </span>
                      </div>
                    )}

                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#94A3B8] font-mono tabular-nums">
                      <span>
                        Career{' '}
                        <strong className="text-[#F8FAFC] font-semibold">
                          {player.stats.careerRating}
                        </strong>{' '}
                        <span
                          className={
                            careerGrowth > 0
                              ? 'text-[#10B981]'
                              : careerGrowth < 0
                                ? 'text-[#EF4444]'
                                : 'text-[#94A3B8]'
                          }
                        >
                          ({careerGrowth >= 0 ? '+' : ''}
                          {careerGrowth})
                        </span>
                      </span>
                      <span className="text-[#475569]" aria-hidden="true">
                        /
                      </span>
                      <span className="font-sans text-[#CBD5E1]">
                        {getChallengeStageLabel(player.stats.careerRating)}
                      </span>
                      <span className="text-[#475569]" aria-hidden="true">
                        /
                      </span>
                      <span>
                        {player.stats.totalGamesPlayed}{' '}
                        {player.stats.totalGamesPlayed === 1 ? 'game' : 'games'} ({player.stats.wins}–
                        {player.stats.draws}–{player.stats.losses})
                      </span>
                      <span className="text-[#475569]" aria-hidden="true">
                        /
                      </span>
                      <span>{player.stats.rollingAccuracy}% acc.</span>
                    </div>

                    {hasOngoingBoard && (
                      <p className="mt-1.5 text-xs text-[#94A3B8]">
                        Saved game in progress · Move{' '}
                        {Math.ceil(player.activeGame!.moves.length / 2)} · Live strength{' '}
                        <span className="font-mono tabular-nums text-[#F59E0B]">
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
                      className="px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#F59E0B] rounded-lg hover:bg-[#FBBF24] transition-colors whitespace-nowrap"
                    >
                      Continue Playing
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectProfile(player.id)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#F8FAFC] border border-slate-300/15 rounded-lg hover:bg-white/6 transition-colors whitespace-nowrap"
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
                      className="p-2 text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/5 rounded-lg transition-colors"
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
                        className="p-2 text-[#94A3B8] hover:text-[#EF4444] hover:bg-white/5 rounded-lg transition-colors"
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
                          className="px-2.5 py-1.5 bg-[#EF4444] text-[#0B0F17] font-semibold rounded-md hover:bg-[#F87171] transition-colors whitespace-nowrap"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingId(null)}
                          className="px-2 py-1.5 text-[#94A3B8] hover:text-[#E2E8F0] whitespace-nowrap"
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
