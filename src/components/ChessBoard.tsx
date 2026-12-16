import React from 'react';
import { ChessBoard2D } from './ChessBoard2D';
import { ChessBoard3D, type ChessBoard3DProps } from './chess3d/ChessBoard3D';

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

  return <ChessBoard3D {...boardProps} resetCameraTick={resetCameraTick} />;
};
