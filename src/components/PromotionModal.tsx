import React from 'react';
import type { PieceColor, PieceType } from '../types/chess';
import { ChessPiece } from './ChessPiece';

interface PromotionModalProps {
  playerColor: PieceColor;
  tileBgClass?: string;
  onSelect: (pieceType: PieceType) => void;
  onCancel: () => void;
}

const PROMOTION_PIECES: PieceType[] = ['q', 'r', 'b', 'n'];

export const PromotionModal: React.FC<PromotionModalProps> = ({
  playerColor,
  tileBgClass = 'bg-[#EEF2F6]',
  onSelect,
  onCancel,
}) => {
  return (
    <div className="absolute inset-0 z-30 bg-[#090D13]/85 flex items-center justify-center p-4">
      <div className="bg-[#171E29] border border-slate-300/15 rounded-xl p-4 shadow-2xl max-w-xs w-full">
        <p className="text-sm font-medium text-[#F8FAFC] mb-3 text-center">
          Choose promotion piece
        </p>
        <div className="grid grid-cols-4 gap-2">
          {PROMOTION_PIECES.map((pieceType) => (
            <button
              key={pieceType}
              type="button"
              onClick={() => onSelect(pieceType)}
              className={`aspect-square rounded-lg ${tileBgClass} hover:bg-[#FDE68A] transition-colors p-2 flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]`}
              aria-label={`Promote to ${pieceType}`}
            >
              <ChessPiece type={pieceType} color={playerColor} />
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="mt-3 w-full py-1.5 text-xs text-[#94A3B8] hover:text-[#F8FAFC] transition-colors"
        >
          Cancel
        </button>
      </div>
    </div>
  );
};
