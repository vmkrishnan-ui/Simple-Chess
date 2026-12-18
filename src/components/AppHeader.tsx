import React from 'react';
import { PWAInstallButton } from './PWAInstallButton';

export type ActiveTab = 'play' | 'drills' | 'progress' | 'profiles' | 'how';

interface AppHeaderProps {
  activeTab: ActiveTab;
  dueDrillsCount?: number;
  onSelectTab: (tab: ActiveTab) => void;
  onOpenNewGame: () => void;
}

const NAV_TABS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'play', label: 'Play' },
  { id: 'drills', label: 'Recall Drills' },
  { id: 'progress', label: 'Progress' },
  { id: 'profiles', label: 'Profiles' },
  { id: 'how', label: 'How It Adapts' },
];

export const AppHeader: React.FC<AppHeaderProps> = ({
  activeTab,
  dueDrillsCount = 0,
  onSelectTab,
  onOpenNewGame,
}) => {
  return (
    <header className="border-b border-slate-300/10 bg-[#0F141C]/95 backdrop-blur-sm sticky top-0 z-40">
      <div className="max-w-[1380px] mx-auto px-4 sm:px-6 flex flex-col">
        {/* Top row: Brand wordmark + Primary CTA */}
        <div className="flex items-center justify-between gap-4 py-3">
          <button
            type="button"
            onClick={() => onSelectTab('play')}
            className="font-display text-xl font-semibold tracking-tight text-[#F8FAFC] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B] rounded"
          >
            Simple Chess
          </button>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={onOpenNewGame}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-[#0B0F17] bg-[#F59E0B] rounded-lg hover:bg-[#FBBF24] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F8FAFC]"
            >
              New Game
            </button>
          </div>
        </div>

        {/* Second row: Full-width sliding navigation buttons */}
        <nav
          aria-label="Primary navigation"
          className="w-full flex items-center gap-6 sm:gap-8 text-sm font-medium overflow-x-auto touch-pan-x border-t border-slate-300/10 py-2"
        >
          {NAV_TABS.map((item) => {
            const isActive = activeTab === item.id;
            const label =
              item.id === 'drills' && dueDrillsCount > 0
                ? `${item.label} (${dueDrillsCount})`
                : item.label;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`py-1.5 px-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  isActive
                    ? 'text-[#F8FAFC] border-[#F59E0B]'
                    : 'text-[#94A3B8] border-transparent hover:text-[#E2E8F0]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
};
