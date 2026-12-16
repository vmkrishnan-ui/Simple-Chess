import React, { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center gap-1.5 rounded-lg border border-slate-300/15 bg-[#171E29] text-[#F8FAFC] hover:border-[#F59E0B]/70 hover:bg-[#1F2837] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B] ${
          compact ? 'px-3 py-2 text-xs font-medium' : 'px-4 py-2 text-xs sm:text-sm font-medium'
        }`}
      >
        <Download className="w-3.5 h-3.5 text-[#F59E0B]" />
        Install Offline App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center gap-1.5 rounded-lg border border-slate-300/15 bg-[#171E29] text-[#F8FAFC] hover:border-[#F59E0B]/70 hover:bg-[#1F2837] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B] ${
            compact ? 'px-3 py-2 text-xs font-medium' : 'px-4 py-2 text-xs sm:text-sm font-medium'
          }`}
        >
          <Download className="w-3.5 h-3.5 text-[#F59E0B]" />
          Install Offline
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#090D13]/82 backdrop-blur-[4px] p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="relative w-full max-w-sm rounded-xl bg-[#171E29] border border-slate-300/15 p-6 shadow-2xl">
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Close install guide"
                className="absolute top-4 right-4 p-1 text-[#94A3B8] hover:text-[#F8FAFC] rounded"
              >
                <X className="w-4 h-4" />
              </button>
              <h3 id="ios-install-title" className="font-display text-xl font-semibold text-[#F8FAFC]">
                Install Simple Chess on iOS
              </h3>
              <ol className="mt-3 space-y-2 text-sm text-[#CBD5E1] leading-relaxed list-decimal list-inside">
                <li>
                  Tap the <strong className="text-[#F8FAFC]">Share</strong> icon in Safari&apos;s
                  toolbar.
                </li>
                <li>
                  Scroll down and tap <strong className="text-[#F8FAFC]">Add to Home Screen</strong>.
                </li>
                <li>Launch from your home screen anytime — works completely offline.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-lg bg-[#F59E0B] py-2 text-sm font-semibold text-[#0B0F17] hover:bg-[#FBBF24] transition-colors"
              >
                Got It
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
