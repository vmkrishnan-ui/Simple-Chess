import React, { Component } from 'react';
import {
  ERROR_BOUNDARY_BACKUP_KEY,
  PROFILES_STORAGE_KEY,
} from '../engine/adaptiveSystem';
import type { ProfilesStore } from '../types/chess';

interface AppErrorBoundaryProps {
  children: React.ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

export class AppErrorBoundary extends Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  state: AppErrorBoundaryState = {
    hasError: false,
    errorMessage: null,
  };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error',
    };
  }

  private handleDownloadSnapshot = () => {
    try {
      const raw = window.localStorage.getItem(PROFILES_STORAGE_KEY);
      if (!raw) return;
      const blob = new Blob([raw], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'simple-chess-recovery-backup.json';
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Ignore download failure in restricted environments
    }
  };

  private handleResetCorruptBoard = () => {
    try {
      const raw = window.localStorage.getItem(PROFILES_STORAGE_KEY);
      if (raw) {
        window.localStorage.setItem(ERROR_BOUNDARY_BACKUP_KEY, raw);
        const parsed = JSON.parse(raw) as Partial<ProfilesStore>;
        if (parsed && Array.isArray(parsed.profiles)) {
          const targetActiveId =
            typeof parsed.activeProfileId === 'string' && parsed.activeProfileId
              ? parsed.activeProfileId
              : parsed.profiles[0]?.id;
          const cleaned: Partial<ProfilesStore> = {
            ...parsed,
            profiles: parsed.profiles.map((p) => {
              if (!p || typeof p !== 'object') return p;
              // Reset only the active profile's board so other players keep their saved games
              if (p.id === targetActiveId) {
                return { ...p, activeGame: undefined };
              }
              return p;
            }),
          };
          window.localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(cleaned));
        }
      }
    } catch {
      // If JSON itself cannot be parsed, clear only active storage after preserving raw snapshot above
      try {
        window.localStorage.removeItem(PROFILES_STORAGE_KEY);
      } catch {
        // Ignore
      }
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-[#0F141C] text-[#E2E8F0] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#171E29] border border-[#EF4444]/35 rounded-xl p-6 space-y-4 shadow-[0_20px_50px_rgba(3,7,18,0.6)]">
          <h1 className="font-display text-xl font-semibold text-[#F8FAFC]">
            Unable to Load Active Board
          </h1>
          <p className="text-sm text-[#94A3B8] leading-relaxed">
            A corrupted board state prevented the active game from rendering. Your profile stats and
            other players&apos; saved boards remain untouched—reset just the active profile&apos;s
            board or download a JSON backup before reloading.
          </p>
          {this.state.errorMessage && (
            <p className="text-xs font-mono text-[#FCA5A5] bg-[#111722] border border-slate-300/10 rounded-lg px-3 py-2 break-words">
              {this.state.errorMessage}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={this.handleResetCorruptBoard}
              className="px-4 py-2 text-xs font-semibold bg-[#F59E0B] text-[#0B0F17] rounded-lg hover:bg-[#FBBF24] transition-colors"
            >
              Reset Active Board &amp; Reload
            </button>
            <button
              type="button"
              onClick={this.handleDownloadSnapshot}
              className="px-3.5 py-2 text-xs font-medium text-[#CBD5E1] border border-slate-300/15 rounded-lg hover:bg-white/5 transition-colors"
            >
              Download Profiles JSON
            </button>
          </div>
        </div>
      </div>
    );
  }
}
