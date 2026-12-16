import React, { useEffect, useMemo, useState } from 'react';
import { Chess, Square } from 'chess.js';
import type { PieceColor, PieceType } from '../types/chess';
import { ChessPiece } from './ChessPiece';
import { PromotionModal } from './PromotionModal';

export interface ChessBoard2DProps {
  fen: string;
  orientation: PieceColor;
  interactive: boolean;
  playerColor: PieceColor;
  lastMove?: { from: string; to: string } | null;
  coachArrow?: { from: string; to: string } | null;
  onMove: (from: string, to: string, promotion?: PieceType) => void;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;

function squareToGridCoords(square: string, orientation: PieceColor): { x: number; y: number } {
  const fileIdx = FILES.indexOf(square[0] as (typeof FILES)[number]);
  const rankIdx = RANKS.indexOf(square[1] as (typeof RANKS)[number]);
  const col = orientation === 'w' ? fileIdx : 7 - fileIdx;
  const row = orientation === 'w' ? rankIdx : 7 - rankIdx;
  return { x: col * 100 + 50, y: row * 100 + 50 };
}

export const ChessBoard2D: React.FC<ChessBoard2DProps> = ({
  fen,
  orientation,
  interactive,
  playerColor,
  lastMove,
  coachArrow,
  onMove,
}) => {
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [dragOrigin, setDragOrigin] = useState<Square | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{
    from: Square;
    to: Square;
  } | null>(null);

  useEffect(() => {
    setSelectedSquare(null);
    setDragOrigin(null);
    setPendingPromotion(null);
  }, [fen, interactive]);

  const chess = useMemo(() => new Chess(fen), [fen]);
  const board = useMemo(() => chess.board(), [chess]);

  const legalDestinations = useMemo(() => {
    if (!selectedSquare || !interactive) return new Map<string, boolean>();
    const moves = chess.moves({ square: selectedSquare, verbose: true });
    const map = new Map<string, boolean>();
    for (const m of moves) {
      map.set(m.to, Boolean(m.captured));
    }
    return map;
  }, [chess, selectedSquare, interactive]);

  const checkedKingSquare = useMemo(() => {
    if (!chess.inCheck()) return null;
    const turn = chess.turn();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = board[r][c];
        if (piece && piece.type === 'k' && piece.color === turn) {
          return `${FILES[c]}${RANKS[r]}`;
        }
      }
    }
    return null;
  }, [chess, board]);

  const attemptMove = (from: Square, to: Square) => {
    const candidates = chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
    if (candidates.length === 0) return false;

    const isPromotion = candidates.some((m) => m.promotion);
    if (isPromotion) {
      setPendingPromotion({ from, to });
      setSelectedSquare(null);
      return true;
    }

    setSelectedSquare(null);
    onMove(from, to);
    return true;
  };

  const handleSquareClick = (sq: Square) => {
    if (!interactive) return;

    if (selectedSquare === sq) {
      setSelectedSquare(null);
      return;
    }

    if (selectedSquare && legalDestinations.has(sq)) {
      attemptMove(selectedSquare, sq);
      return;
    }

    const piece = chess.get(sq);
    if (piece && piece.color === playerColor && chess.turn() === playerColor) {
      setSelectedSquare(sq);
    } else {
      setSelectedSquare(null);
    }
  };

  const handleDragStart = (e: React.DragEvent, sq: Square) => {
    if (!interactive) {
      e.preventDefault();
      return;
    }
    const piece = chess.get(sq);
    if (!piece || piece.color !== playerColor || chess.turn() !== playerColor) {
      e.preventDefault();
      return;
    }
    setDragOrigin(sq);
    setSelectedSquare(sq);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', sq);
  };

  const handleDrop = (e: React.DragEvent, targetSq: Square) => {
    e.preventDefault();
    const fromSq = (dragOrigin || e.dataTransfer.getData('text/plain')) as Square;
    setDragOrigin(null);
    if (!fromSq || !interactive || fromSq === targetSq) return;
    attemptMove(fromSq, targetSq);
  };

  const displayRanks = orientation === 'w' ? RANKS : [...RANKS].reverse();
  const displayFiles = orientation === 'w' ? FILES : [...FILES].reverse();

  const arrowCoords = coachArrow
    ? {
        from: squareToGridCoords(coachArrow.from, orientation),
        to: squareToGridCoords(coachArrow.to, orientation),
      }
    : null;

  return (
    <div className="w-full select-none">
      <div className="relative w-full aspect-square rounded-xl overflow-hidden border border-slate-300/15 shadow-[0_24px_60px_rgba(3,7,18,0.6)] bg-[#1E293B]">
        <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
          {displayRanks.map((rank, rowIndex) =>
            displayFiles.map((file, colIndex) => {
              const sq = `${file}${rank}` as Square;
              const boardRow = RANKS.indexOf(rank);
              const boardCol = FILES.indexOf(file);
              const piece = board[boardRow][boardCol];
              const isLight = (boardRow + boardCol) % 2 === 0;

              const isSelected = selectedSquare === sq;
              const isLastMoveFrom = lastMove?.from === sq;
              const isLastMoveTo = lastMove?.to === sq;
              const isCheckedKing = checkedKingSquare === sq;
              const isLegalTarget = legalDestinations.has(sq);
              const isCaptureTarget = legalDestinations.get(sq) === true;

              let squareBg = isLight ? 'bg-[#DCE4EE]' : 'bg-[#4B7399]';
              if (isLastMoveFrom || isLastMoveTo) {
                squareBg = isLight ? 'bg-[#DCE7A5]' : 'bg-[#6F9176]';
              }
              if (isSelected) {
                squareBg = isLight ? 'bg-[#FDE68A]' : 'bg-[#C49238]';
              }

              const showRankLabel = colIndex === 0;
              const showFileLabel = rowIndex === 7;
              const coordColor = isLight ? 'text-[#3B5B7A]' : 'text-[#DCE6F0]';
              const canGrabPiece =
                interactive && piece && piece.color === playerColor && chess.turn() === playerColor;

              return (
                <button
                  key={sq}
                  type="button"
                  onClick={() => handleSquareClick(sq)}
                  onDragOver={(e) => {
                    if (interactive) e.preventDefault();
                  }}
                  onDrop={(e) => handleDrop(e, sq)}
                  aria-label={`${sq}${piece ? ` ${piece.color === 'w' ? 'white' : 'black'} ${piece.type}` : ''}`}
                  className={`relative w-full h-full flex items-center justify-center p-0.5 sm:p-1 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#F59E0B] ${squareBg} ${
                    canGrabPiece
                      ? 'cursor-grab active:cursor-grabbing'
                      : isLegalTarget
                        ? 'cursor-pointer'
                        : 'cursor-default'
                  }`}
                >
                  {isCheckedKing && (
                    <span
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background:
                          'radial-gradient(circle at center, rgba(239, 68, 68, 0.88) 0%, rgba(220, 38, 38, 0.45) 56%, transparent 80%)',
                      }}
                    />
                  )}

                  {showRankLabel && (
                    <span
                      className={`absolute top-0.5 left-1 font-mono text-[10px] sm:text-[11px] font-semibold leading-none pointer-events-none ${coordColor}`}
                    >
                      {rank}
                    </span>
                  )}

                  {showFileLabel && (
                    <span
                      className={`absolute bottom-0.5 right-1 font-mono text-[10px] sm:text-[11px] font-semibold leading-none pointer-events-none ${coordColor}`}
                    >
                      {file}
                    </span>
                  )}

                  {isLegalTarget && !isCaptureTarget && (
                    <span className="w-[28%] h-[28%] rounded-full bg-[#0F172A]/28 pointer-events-none" />
                  )}

                  {isLegalTarget && isCaptureTarget && (
                    <span className="absolute inset-[7%] rounded-full border-[4px] sm:border-[5px] border-[#0F172A]/32 pointer-events-none" />
                  )}

                  {piece && (
                    <div
                      draggable={Boolean(canGrabPiece)}
                      onDragStart={(e) => handleDragStart(e, sq)}
                      className={`w-[88%] h-[88%] relative z-10 transition-transform duration-150 ease-out transform-gpu ${
                        isSelected
                          ? 'scale-110 -translate-y-1'
                          : canGrabPiece
                            ? 'hover:-translate-y-0.5 hover:scale-[1.03]'
                            : ''
                      }`}
                    >
                      <ChessPiece type={piece.type as PieceType} color={piece.color as PieceColor} />
                    </div>
                  )}
                </button>
              );
            })
          )}
        </div>

        {arrowCoords && (
          <svg
            viewBox="0 0 800 800"
            className="absolute inset-0 w-full h-full pointer-events-none z-20"
            aria-hidden="true"
          >
            <defs>
              <marker
                id="coach-arrowhead-2d"
                markerWidth="4.5"
                markerHeight="4.5"
                refX="2.4"
                refY="2.25"
                orient="auto"
              >
                <polygon points="0 0, 4.5 2.25, 0 4.5" fill="#10B981" />
              </marker>
            </defs>
            <line
              x1={arrowCoords.from.x}
              y1={arrowCoords.from.y}
              x2={arrowCoords.to.x}
              y2={arrowCoords.to.y}
              stroke="#10B981"
              strokeWidth="16"
              strokeLinecap="round"
              strokeOpacity="0.86"
              markerEnd="url(#coach-arrowhead-2d)"
            />
          </svg>
        )}

        {pendingPromotion && (
          <PromotionModal
            playerColor={playerColor}
            tileBgClass="bg-[#DCE4EE]"
            onSelect={(pieceType) => {
              const { from, to } = pendingPromotion;
              setPendingPromotion(null);
              onMove(from, to, pieceType);
            }}
            onCancel={() => setPendingPromotion(null)}
          />
        )}
      </div>
    </div>
  );
};
