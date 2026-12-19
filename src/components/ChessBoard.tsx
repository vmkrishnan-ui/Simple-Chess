import React, { lazy, Suspense } from 'react';
import { ChessBoard2D } from './ChessBoard2D';
import type { ChessBoard3DProps } from './chess3d/ChessBoard3D';

const LazyChessBoard3D = lazy(() =>
  import('./chess3d/ChessBoard3D').then((m) => ({ default: m.ChessBoard3D }))
);

export type BoardRenderMode = '3d' | '2d';

export interface ChessBoardProps extends ChessBoard3DProps {
  viewMode?: BoardRenderMode;
}

export const ChessBoard: React.FC<ChessBoardProps> = ({
  viewMode = '3d',
  resetCameraTick,
  ...boardProps
}) => {
  if (viewMode === '2d') {
    return <ChessBoard2D {...boardProps} />;
  }

  return (
    <Suspense
      fallback={
        <div className="w-full aspect-square rounded-xl border border-slate-300/15 bg-[#0F141C] flex items-center justify-center text-xs text-[#94A3B8]">
          Loading 3D board…
        </div>
      }
    >
      <LazyChessBoard3D {...boardProps} resetCameraTick={resetCameraTick} />
    </Suspense>
  );
};
