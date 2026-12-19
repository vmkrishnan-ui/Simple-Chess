import React, { useRef, useState } from 'react';
import { Check, Download, Pencil, Plus, RotateCcw, Trash2, Upload, User } from 'lucide-react';
import {
  getChallengeStageLabel,
  previewProfilesImportFromJson,
  type ImportPreviewResult,
  type MergeCollisionPolicy,
  type PreImportSnapshot,
} from '../engine/adaptiveSystem';
import type { PlayerProfile } from '../types/chess';
import { getProfileInitials } from '../utils/chessHelpers';

interface ProfilesViewProps {
  profiles: PlayerProfile[];
  activeProfileId: string;
  preImportSnapshots?: PreImportSnapshot[];
  onCreateProfile: (name: string) => void;
  onSelectProfile: (profileId: string) => void;
  onRenameProfile: (profileId: string, newName: string) => void;
  onDeleteProfile: (profileId: string) => void;
  onImportBackup?: (
    rawJson: string,
    mode: 'merge' | 'replace',
    onCollision?: MergeCollisionPolicy
  ) => { ok: boolean; error?: string };
  onUndoImport?: (snapshotId: string) => { ok: boolean; error?: string };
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
  preImportSnapshots = [],
  onCreateProfile,
  onSelectProfile,
  onRenameProfile,
  onDeleteProfile,
  onImportBackup,
  onUndoImport,
  onReturnToBoard,
}) => {
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string>('');
  const [pendingImport, setPendingImport] = useState<{
    rawJson: string;
    preview: ImportPreviewResult;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeSnapshot =
    preImportSnapshots.find((s) => s.id === selectedSnapshotId) ?? preImportSnapshots[0];

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportBackup) return;
    try {
      const raw = await file.text();
      const preview = previewProfilesImportFromJson(raw, {
        activeProfileId,
        profiles,
      });
      if (!preview.ok) {
        setPendingImport(null);
        setImportFeedback(preview.error ?? 'Backup file could not be imported.');
        return;
      }
      setImportFeedback(null);
      setPendingImport({ rawJson: raw, preview });
    } catch {
      setPendingImport(null);
      setImportFeedback('Could not read the selected file.');
    }
  };

  const confirmImport = (
    mode: 'merge' | 'replace',
    onCollision: MergeCollisionPolicy = 'keep_current'
  ) => {
    if (!pendingImport || !onImportBackup) return;
    const res = onImportBackup(pendingImport.rawJson, mode, onCollision);
    if (res.ok) {
      setImportFeedback(
        mode === 'merge'
          ? onCollision === 'prefer_backup'
            ? 'Backup merged (backup overwritten matching IDs).'
            : 'Backup merged while keeping your current matching profiles.'
          : 'Profiles replaced from backup (previous state backed up locally).'
      );
      setPendingImport(null);
    } else {
      setImportFeedback(res.error ?? 'Import failed.');
    }
  };

  const handleDownloadSnapshot = (snapshot: PreImportSnapshot) => {
    const blob = new Blob([snapshot.rawJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `simple-chess-pre-import-${new Date(snapshot.savedAt).toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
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
            <div className="flex flex-wrap items-center gap-3">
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

        {activeSnapshot && onUndoImport && (
          <div className="bg-[#111722] border border-slate-300/12 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#CBD5E1]">
              <span className="font-medium text-[#F8FAFC]">Pre-import snapshot</span>
              <span className="text-[#64748B]" aria-hidden="true">
                ·
              </span>
              {preImportSnapshots.length > 1 ? (
                <select
                  aria-label="Select pre-import snapshot"
                  value={activeSnapshot.id}
                  onChange={(e) => setSelectedSnapshotId(e.target.value)}
                  className="bg-[#171E29] border border-slate-300/15 rounded px-2 py-1 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#F59E0B]"
                >
                  {preImportSnapshots.map((snap) => (
                    <option key={snap.id} value={snap.id}>
                      {snap.label} ({formatRelativeDate(snap.savedAt)} · {snap.profileNames.join(', ')})
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-[#94A3B8]">
                  {activeSnapshot.label} ({formatRelativeDate(activeSnapshot.savedAt)}) ·{' '}
                  {activeSnapshot.profileNames.join(', ')}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const res = onUndoImport(activeSnapshot.id);
                  setImportFeedback(
                    res.ok
                      ? 'Restored pre-import snapshot.'
                      : res.error ?? 'Could not restore snapshot.'
                  );
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#10B981] border border-[#10B981]/30 rounded-lg hover:bg-[#10B981]/10 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Undo Import
              </button>
              <button
                type="button"
                onClick={() => handleDownloadSnapshot(activeSnapshot)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#CBD5E1] border border-slate-300/15 rounded-lg hover:text-[#F8FAFC] hover:bg-white/5 transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Download Snapshot
              </button>
            </div>
          </div>
        )}

        {pendingImport && (
          <div
            role="region"
            aria-label="Confirm backup import"
            className="bg-[#111722] border border-[#F59E0B]/40 rounded-xl p-4 sm:p-5 space-y-3"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-[#F8FAFC]">
                  Import {pendingImport.preview.profilesCount}{' '}
                  {pendingImport.preview.profilesCount === 1 ? 'profile' : 'profiles'}:{' '}
                  <span className="text-[#F59E0B]">
                    {pendingImport.preview.profileNames.join(', ')}
                  </span>
                </p>
                <p className="mt-1 text-xs text-[#94A3B8]">
                  Choose whether to merge with your current saved players or replace them. A
                  restorable pre-import snapshot of your current data is saved automatically.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => confirmImport('merge', 'keep_current')}
                  className="px-3 py-1.5 text-xs font-semibold bg-[#10B981] text-[#0B0F17] rounded-lg hover:bg-[#34D399] transition-colors whitespace-nowrap"
                >
                  Merge (Keep Current)
                </button>
                {pendingImport.preview.conflicts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => confirmImport('merge', 'prefer_backup')}
                    className="px-3 py-1.5 text-xs font-semibold bg-[#38BDF8] text-[#0B0F17] rounded-lg hover:bg-[#7DD3FC] transition-colors whitespace-nowrap"
                  >
                    Merge (Backup Wins)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => confirmImport('replace')}
                  className="px-3 py-1.5 text-xs font-semibold bg-[#F59E0B] text-[#0B0F17] rounded-lg hover:bg-[#FBBF24] transition-colors whitespace-nowrap"
                >
                  Replace All
                </button>
                <button
                  type="button"
                  onClick={() => setPendingImport(null)}
                  className="px-2.5 py-1.5 text-xs text-[#94A3B8] hover:text-[#F8FAFC] transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
            {pendingImport.preview.conflicts.length > 0 && (
              <p className="text-xs text-[#7DD3FC] border-t border-slate-300/10 pt-2">
                Matching profile IDs found:{' '}
                {pendingImport.preview.conflicts
                  .map(
                    (c) =>
                      `${c.name} (current: ${c.currentGames} games, backup: ${c.backupGames} games)`
                  )
                  .join('; ')}
                . &ldquo;Merge (Keep Current)&rdquo; keeps your existing copy on matches.
              </p>
            )}
            {pendingImport.preview.warnings.length > 0 && (
              <p className="text-xs text-[#FDE68A] border-t border-slate-300/10 pt-2">
                Repaired during validation: {pendingImport.preview.warnings.join(' ')}
              </p>
            )}
          </div>
        )}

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
