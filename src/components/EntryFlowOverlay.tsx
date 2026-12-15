import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Plus, UserPlus, X } from 'lucide-react';
import { getChallengeStageLabel, PROFILE_ACCENTS } from '../engine/adaptiveSystem';
import type { PieceColor, PlayerProfile } from '../types/chess';
import { ChessPiece } from './ChessPiece';

export type EntryScreenMode = 'opening' | 'select_profile' | 'create_profile';

interface EntryFlowOverlayProps {
  mode: EntryScreenMode;
  profiles: PlayerProfile[];
  activeProfileId: string;
  canGoBack: boolean;
  onChangeMode: (next: EntryScreenMode) => void;
  onGoBack: () => void;
  onClose: () => void;
  onStartNewGameForProfile: (profileId: string, color: PieceColor) => void;
  onResumeProfileBoard: (profileId: string) => void;
  onCreateAndStartGame: (name: string, accentColor: string, color: PieceColor) => void;
}

const ACCENT_LABELS: Record<string, string> = {
  '#D4A048': 'Brass',
  '#4EA874': 'Sage',
  '#7D9BC1': 'Slate',
  '#C87D65': 'Clay',
  '#A78BB8': 'Plum',
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'P';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export const EntryFlowOverlay: React.FC<EntryFlowOverlayProps> = ({
  mode,
  profiles,
  activeProfileId,
  canGoBack,
  onChangeMode,
  onGoBack,
  onClose,
  onStartNewGameForProfile,
  onResumeProfileBoard,
  onCreateAndStartGame,
}) => {
  const [selectedColor, setSelectedColor] = useState<PieceColor>('w');
  const [newName, setNewName] = useState('');
  const [selectedAccent, setSelectedAccent] = useState<string>(
    PROFILE_ACCENTS[profiles.length % PROFILE_ACCENTS.length]
  );

  // Allow closing with Escape key
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const activePlayer = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];

  const handleSaveNewProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onCreateAndStartGame(trimmed, selectedAccent, selectedColor);
    setNewName('');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0D0F12]/86 backdrop-blur-[4px] flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={
        mode === 'opening'
          ? 'Simple Chess Opening Screen'
          : mode === 'select_profile'
            ? 'Select Player Profile'
            : 'Create New Player Profile'
      }
    >
      <div className="relative w-full max-w-xl bg-[#1B1E23] border border-white/12 rounded-2xl shadow-[0_28px_70px_rgba(0,0,0,0.65)] overflow-hidden">
        {/* Top Bar inside Screen: subtle Back link (left) and small Close indicator (top-right) */}
        <div className="flex items-center justify-between px-6 pt-5 pb-2">
          <div>
            {mode !== 'opening' && canGoBack ? (
              <button
                type="button"
                onClick={onGoBack}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9DA3AE] hover:text-[#FBF8F1] transition-colors whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>
            ) : (
              <span className="text-xs font-mono text-[#7E8591]">Simple Chess</span>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close screen"
            title="Close"
            className="inline-flex items-center gap-1 px-2 py-1 text-xs text-[#8C939E] hover:text-[#FBF8F1] hover:bg-white/6 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A048]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* SCREEN 1: OPENING SCREEN */}
        {mode === 'opening' && (
          <div className="px-7 sm:px-9 pt-4 pb-9">
            <div className="w-12 h-12 rounded-xl bg-[#131518] border border-white/10 p-2 mb-5 flex items-center justify-center">
              <ChessPiece type="k" color="w" />
            </div>

            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#FBF8F1] text-balance">
              Chess that rises with you.
            </h1>
            <p className="mt-3 text-sm text-[#A5ACB8] leading-relaxed max-w-md">
              No difficulty menus. Opponent strength climbs move by move during every game and
              permanently across matches inside your player profile.
            </p>

            {/* Primary Links: New Game & New Profile */}
            <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <button
                type="button"
                onClick={() => onChangeMode('select_profile')}
                className="group flex items-center justify-between gap-3 px-5 py-4 rounded-xl bg-[#D4A048] text-[#14171A] hover:bg-[#DFB05C] transition-colors text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FBF8F1]"
              >
                <div>
                  <span className="block text-sm font-semibold whitespace-nowrap">New Game</span>
                  <span className="block text-xs text-[#14171A]/75 mt-0.5">
                    Select a profile to play
                  </span>
                </div>
                <ArrowRight className="w-4 h-4 shrink-0 transition-transform group-hover:translate-x-0.5" />
              </button>

              <button
                type="button"
                onClick={() => onChangeMode('create_profile')}
                className="group flex items-center justify-between gap-3 px-5 py-4 rounded-xl bg-[#131518] border border-white/12 text-[#FBF8F1] hover:border-[#D4A048]/60 hover:bg-white/[0.03] transition-colors text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A048]"
              >
                <div>
                  <span className="block text-sm font-semibold whitespace-nowrap">New Profile</span>
                  <span className="block text-xs text-[#8C939E] mt-0.5">
                    Start a fresh player curve
                  </span>
                </div>
                <UserPlus className="w-4 h-4 text-[#D4A048] shrink-0" />
              </button>
            </div>

            {activePlayer && (
              <div className="mt-7 pt-5 border-t border-white/8 flex items-center justify-between gap-4 text-xs text-[#8C939E]">
                <span className="truncate">
                  Current profile:{' '}
                  <strong className="text-[#EDEBE6] font-medium">{activePlayer.name}</strong> ·
                  Career{' '}
                  <span className="font-mono tabular-nums text-[#D4A048]">
                    {activePlayer.stats.careerRating}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={onClose}
                  className="text-[#C6CBD3] hover:text-[#FBF8F1] transition-colors whitespace-nowrap shrink-0"
                >
                  Continue Board
                </button>
              </div>
            )}
          </div>
        )}

        {/* SCREEN 2: SELECT PROFILE TO CONTINUE (OR CREATE NEW PROFILE) */}
        {mode === 'select_profile' && (
          <div className="px-7 sm:px-8 pt-2 pb-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#FBF8F1]">
                  Select Profile
                </h2>
                <p className="mt-1 text-xs text-[#9DA3AE]">
                  Choose a player to start a new game at their career rating, or create a new
                  profile.
                </p>
              </div>

              {/* Piece color selector */}
              <div
                className="flex items-center gap-1 p-0.5 bg-[#131518] border border-white/10 rounded-lg self-start shrink-0"
                role="group"
                aria-label="Choose piece color"
              >
                <button
                  type="button"
                  onClick={() => setSelectedColor('w')}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    selectedColor === 'w'
                      ? 'bg-[#EDE2CE] text-[#14171A]'
                      : 'text-[#9DA3AE] hover:text-[#FBF8F1]'
                  }`}
                >
                  White
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedColor('b')}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    selectedColor === 'b'
                      ? 'bg-[#EDE2CE] text-[#14171A]'
                      : 'text-[#9DA3AE] hover:text-[#FBF8F1]'
                  }`}
                >
                  Black
                </button>
              </div>
            </div>

            {/* Profile selection list */}
            <div className="mt-5 max-h-[300px] overflow-y-auto divide-y divide-white/8 border border-white/10 rounded-xl bg-[#131518]/80">
              {profiles.map((player) => {
                const hasSavedGame =
                  Boolean(player.activeGame) &&
                  player.activeGame!.gameState === 'PLAYING' &&
                  player.activeGame!.moves.length > 0;
                const careerGrowth = player.stats.careerRating - player.stats.startingRating;

                return (
                  <div
                    key={player.id}
                    className="p-3.5 sm:p-4 flex items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div
                        className="w-9 h-9 rounded-lg flex items-center justify-center font-mono text-xs font-semibold text-[#14171A] shrink-0"
                        style={{ backgroundColor: player.accentColor }}
                        aria-hidden="true"
                      >
                        {getInitials(player.name)}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#FBF8F1] truncate">
                          {player.name}
                        </p>
                        <p className="text-xs text-[#8C939E] font-mono tabular-nums mt-0.5">
                          Career {player.stats.careerRating}{' '}
                          <span className={careerGrowth >= 0 ? 'text-[#4EA874]' : 'text-[#D66353]'}>
                            ({careerGrowth >= 0 ? '+' : ''}
                            {careerGrowth})
                          </span>{' '}
                          · {getChallengeStageLabel(player.stats.careerRating)} ·{' '}
                          {player.stats.totalGamesPlayed}{' '}
                          {player.stats.totalGamesPlayed === 1 ? 'game' : 'games'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {hasSavedGame && (
                        <button
                          type="button"
                          onClick={() => onResumeProfileBoard(player.id)}
                          className="px-2.5 py-1.5 text-xs font-medium text-[#C6CBD3] hover:text-[#FBF8F1] transition-colors whitespace-nowrap"
                        >
                          Resume
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onStartNewGameForProfile(player.id, selectedColor)}
                        className="px-3.5 py-1.5 text-xs font-semibold text-[#14171A] bg-[#D4A048] rounded-lg hover:bg-[#DFB05C] transition-colors whitespace-nowrap"
                      >
                        Start Game
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Secondary action: Create New Profile */}
            <div className="mt-5 pt-4 border-t border-white/8 flex items-center justify-between gap-4">
              <span className="text-xs text-[#8C939E]">Playing for the first time?</span>
              <button
                type="button"
                onClick={() => onChangeMode('create_profile')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FBF8F1] border border-white/15 rounded-lg hover:border-[#D4A048]/60 hover:bg-white/5 transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-[#D4A048]" />
                Create New Profile
              </button>
            </div>
          </div>
        )}

        {/* SCREEN 3: CREATE NEW PROFILE SCREEN */}
        {mode === 'create_profile' && (
          <form onSubmit={handleSaveNewProfile} className="px-7 sm:px-8 pt-2 pb-8 space-y-6">
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#FBF8F1]">
                Create New Profile
              </h2>
              <p className="mt-1 text-xs text-[#9DA3AE]">
                Stores your independent career rating, game archive, and real-time progress curve.
                Starts at 650 Foundation and launches directly into a new game once saved.
              </p>
            </div>

            {/* Live Preview + Name Field */}
            <div className="flex items-center gap-4">
              <div
                className="w-12 h-12 rounded-xl flex items-center justify-center font-mono text-base font-semibold text-[#14171A] shrink-0 transition-colors"
                style={{ backgroundColor: selectedAccent }}
                aria-hidden="true"
              >
                {getInitials(newName || 'NP')}
              </div>
              <div className="flex-1">
                <label
                  htmlFor="create-profile-name"
                  className="block text-xs font-medium text-[#C6CBD3] mb-1.5"
                >
                  Player Name
                </label>
                <input
                  id="create-profile-name"
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g., Maya, Alex, Grandmaster"
                  maxLength={28}
                  autoFocus
                  required
                  className="w-full px-3.5 py-2.5 text-sm bg-[#131518] border border-white/15 rounded-lg text-[#FBF8F1] placeholder:text-[#6F7682] focus:outline-none focus:border-[#D4A048]"
                />
              </div>
            </div>

            {/* Monogram Color & Starting Side */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-1">
              <div>
                <p className="text-xs font-medium text-[#C6CBD3] mb-2">Profile Color</p>
                <div className="flex items-center gap-2.5">
                  {PROFILE_ACCENTS.map((hex) => {
                    const isPicked = selectedAccent === hex;
                    return (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setSelectedAccent(hex)}
                        aria-label={`Select ${ACCENT_LABELS[hex] ?? 'color'} accent`}
                        aria-pressed={isPicked}
                        className={`w-7 h-7 rounded-md transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FBF8F1] ${
                          isPicked ? 'ring-2 ring-[#FBF8F1] ring-offset-2 ring-offset-[#1B1E23] scale-105' : 'opacity-80 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-[#C6CBD3] mb-2">First Game Side</p>
                <div
                  className="inline-flex items-center gap-1 p-0.5 bg-[#131518] border border-white/10 rounded-lg"
                  role="group"
                  aria-label="Choose starting side"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedColor('w')}
                    className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      selectedColor === 'w'
                        ? 'bg-[#EDE2CE] text-[#14171A]'
                        : 'text-[#9DA3AE] hover:text-[#FBF8F1]'
                    }`}
                  >
                    Play White
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedColor('b')}
                    className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      selectedColor === 'b'
                        ? 'bg-[#EDE2CE] text-[#14171A]'
                        : 'text-[#9DA3AE] hover:text-[#FBF8F1]'
                    }`}
                  >
                    Play Black
                  </button>
                </div>
              </div>
            </div>

            {/* Submit Actions */}
            <div className="pt-4 border-t border-white/8 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={canGoBack ? onGoBack : onClose}
                className="px-4 py-2 text-xs font-medium text-[#9DA3AE] hover:text-[#FBF8F1] transition-colors whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!newName.trim()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#14171A] bg-[#D4A048] rounded-lg hover:bg-[#DFB05C] transition-colors disabled:opacity-40 disabled:pointer-events-none whitespace-nowrap"
              >
                Save &amp; Start New Game
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
