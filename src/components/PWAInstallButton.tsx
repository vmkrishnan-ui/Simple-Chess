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
        className={`inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#1B1E23] text-[#FBF8F1] hover:border-[#D4A048]/70 hover:bg-white/6 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A048] ${
          compact ? 'px-3 py-2 text-xs font-medium' : 'px-4 py-2 text-xs sm:text-sm font-medium'
        }`}
      >
        <Download className="w-3.5 h-3.5 text-[#D4A048]" />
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
          className={`inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#1B1E23] text-[#FBF8F1] hover:border-[#D4A048]/70 hover:bg-white/6 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A048] ${
            compact ? 'px-3 py-2 text-xs font-medium' : 'px-4 py-2 text-xs sm:text-sm font-medium'
          }`}
        >
          <Download className="w-3.5 h-3.5 text-[#D4A048]" />
          Install Offline
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D0F12]/80 backdrop-blur-[3px] p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="relative w-full max-w-sm rounded-xl bg-[#1B1E23] border border-white/12 p-6 shadow-2xl">
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Close install guide"
                className="absolute top-4 right-4 p-1 text-[#8C939E] hover:text-[#FBF8F1] rounded"
              >
                <X className="w-4 h-4" />
              </button>
              <h3 id="ios-install-title" className="font-display text-xl font-semibold text-[#FBF8F1]">
                Install Simple Chess on iOS
              </h3>
              <ol className="mt-3 space-y-2 text-sm text-[#C6CBD3] leading-relaxed list-decimal list-inside">
                <li>
                  Tap the <strong className="text-[#FBF8F1]">Share</strong> icon in Safari&apos;s
                  toolbar.
                </li>
                <li>
                  Scroll down and tap <strong className="text-[#FBF8F1]">Add to Home Screen</strong>.
                </li>
                <li>Launch from your home screen anytime — works completely offline.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-lg bg-[#D4A048] py-2 text-sm font-semibold text-[#14171A] hover:bg-[#DFB05C] transition-colors"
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
