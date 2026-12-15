import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-50 inline-flex items-center gap-2 rounded-lg bg-[#1B1E23] border border-[#D4A048]/45 px-3.5 py-2 text-xs font-medium text-[#FBF8F1] shadow-[0_12px_30px_rgba(0,0,0,0.45)]"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#D4A048] shrink-0" />
      <span>Offline Mode · Playing locally on your device</span>
    </div>
  );
};
