import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, Square } from 'chess.js';
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  Flag,
  FlipVertical2,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ChessBoard } from './components/ChessBoard';
import { EntryFlowOverlay, type EntryScreenMode } from './components/EntryFlowOverlay';
import { GameOverModal } from './components/GameOverModal';
import { HowItAdaptsView } from './components/HowItAdaptsView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ProfilesView } from './components/ProfilesView';
import { ProgressView } from './components/ProgressView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SparklineChart } from './components/SparklineChart';
import {
  addNewPlayerProfile,
  applyRealTimeMoveAdaptation,
  deletePlayerProfile,
  finalizeGameInProfile,
  getActivePlayerProfile,
  getChallengeStageLabel,
  loadProfilesStore,
  prepareStatsForNewGame,
  renamePlayerProfile,
  resetPlayerProfileStats,
  saveProfilesStore,
  updateProfileInStore,
} from './engine/adaptiveSystem';
import { evaluatePositionWhite } from './engine/chessEngine';
import { engineClient } from './engine/engineClient';
import { gpuAccelerator } from './engine/gpuAccelerator';
import type {
  GamePhaseState,
  GameSummary,
  LocalComputeCapabilities,
  MoveQuality,
  MoveRecord,
  PieceColor,
  PieceType,
  PlayerProfile,
  ProfilesStore,
  RatingPoint,
  SavedActiveGame,
} from './types/chess';
import { soundEngine } from './utils/sound';

type ActiveTab = 'play' | 'progress' | 'profiles' | 'how';

const STARTING_COUNTS: Record<Exclude<PieceType, 'k'>, number> = {
  q: 1,
  r: 2,
  b: 2,
  n: 2,
  p: 8,
};

const MATERIAL_VALUES: Record<Exclude<PieceType, 'k'>, number> = {
  q: 9,
  r: 5,
  b: 3,
  n: 3,
  p: 1,
};

const PIECE_SYMBOLS: Record<Exclude<PieceType, 'k'>, string> = {
  q: '♛',
  r: '♜',
  b: '♝',
  n: '♞',
  p: '♟',
};

function computeMaterialSummary(fen: string) {
  const chess = new Chess(fen);
  const board = chess.board();
  const counts: Record<PieceColor, Record<Exclude<PieceType, 'k'>, number>> = {
    w: { q: 0, r: 0, b: 0, n: 0, p: 0 },
    b: { q: 0, r: 0, b: 0, n: 0, p: 0 },
  };

  let totalPieces = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = board[r][c];
      if (!cell) continue;
      totalPieces++;
      if (cell.type !== 'k') {
        counts[cell.color][cell.type]++;
      }
    }
  }

  const capturedByWhite: Exclude<PieceType, 'k'>[] = [];
  const capturedByBlack: Exclude<PieceType, 'k'>[] = [];
  let whiteMaterial = 0;
  let blackMaterial = 0;

  (['q', 'r', 'b', 'n', 'p'] as Exclude<PieceType, 'k'>[]).forEach((t) => {
    whiteMaterial += counts.w[t] * MATERIAL_VALUES[t];
    blackMaterial += counts.b[t] * MATERIAL_VALUES[t];

    const missingBlack = Math.max(0, STARTING_COUNTS[t] - counts.b[t]);
    const missingWhite = Math.max(0, STARTING_COUNTS[t] - counts.w[t]);
    for (let i = 0; i < missingBlack; i++) capturedByWhite.push(t);
    for (let i = 0; i < missingWhite; i++) capturedByBlack.push(t);
  });

  return {
    capturedByWhite,
    capturedByBlack,
    whiteDiff: whiteMaterial - blackMaterial,
    totalPieces,
  };
}

function qualityStyle(quality?: MoveQuality): { label: string; symbol: string; colorClass: string } {
  switch (quality) {
    case 'best':
      return { label: 'Best Move', symbol: '!', colorClass: 'text-[#4EA874]' };
    case 'strong':
      return { label: 'Strong', symbol: '', colorClass: 'text-[#89C7A3]' };
    case 'inaccuracy':
      return { label: 'Inaccuracy', symbol: '?!', colorClass: 'text-[#D4A048]' };
    case 'mistake':
      return { label: 'Mistake', symbol: '?', colorClass: 'text-[#DF8A4D]' };
    case 'blunder':
      return { label: 'Blunder', symbol: '??', colorClass: 'text-[#D66353]' };
    default:
      return { label: 'Evaluating', symbol: '', colorClass: 'text-[#8C939E]' };
  }
}

function buildFreshBoardState(player: PlayerProfile, chosenColor: PieceColor = 'w'): SavedActiveGame {
  const baseline = player.stats.careerRating;
  return {
    fen: new Chess().fen(),
    playerColor: chosenColor,
    orientation: chosenColor,
    moves: [],
    evalCpWhite: 0,
    gameStartRating: baseline,
    peakInGameRating: baseline,
    sessionSparkline: [
      {
        step: 0,
        rating: baseline,
        accuracy: player.stats.rollingAccuracy,
        label: 'Start',
      },
    ],
    gameState: 'PLAYING',
    lastCompletedSummary: null,
  };
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('play');
  const [entryHistory, setEntryHistory] = useState<EntryScreenMode[]>(['opening']);
  const [profilesStore, setProfilesStore] = useState<ProfilesStore>(() => loadProfilesStore());
  const [computeCapabilities, setComputeCapabilities] = useState<LocalComputeCapabilities>(() =>
    gpuAccelerator.getCapabilitiesSync()
  );

  useEffect(() => {
    let active = true;
    gpuAccelerator.initialize().then((caps) => {
      if (active) setComputeCapabilities(caps);
    });
    return () => {
      active = false;
    };
  }, []);

  const activePlayer = useMemo(
    () => getActivePlayerProfile(profilesStore),
    [profilesStore]
  );
  const profile = activePlayer.stats;

  // Hydrate initial board from active player's saved game (or start fresh at their Career Baseline)
  const initialBoard = useMemo(() => {
    const initialStore = loadProfilesStore();
    const p = getActivePlayerProfile(initialStore);
    return p.activeGame ?? buildFreshBoardState(p, 'w');
  }, []);

  // Core game state machine
  const [gameState, setGameState] = useState<GamePhaseState>(initialBoard.gameState);
  const [playerColor, setPlayerColor] = useState<PieceColor>(initialBoard.playerColor);
  const [orientation, setOrientation] = useState<PieceColor>(initialBoard.orientation);
  const [fen, setFen] = useState<string>(initialBoard.fen);
  const [moves, setMoves] = useState<MoveRecord[]>(initialBoard.moves);
  const [viewPly, setViewPly] = useState<number | null>(null);
  const [evalCpWhite, setEvalCpWhite] = useState<number>(initialBoard.evalCpWhite);
  const [isBotThinking, setIsBotThinking] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [inspectedArrow, setInspectedArrow] = useState<{
    ply: number;
    from: string;
    to: string;
  } | null>(null);
  const [gameStartRating, setGameStartRating] = useState<number>(initialBoard.gameStartRating);
  const [peakInGameRating, setPeakInGameRating] = useState<number>(initialBoard.peakInGameRating);
  const [lastCompletedSummary, setLastCompletedSummary] = useState<GameSummary | null>(
    initialBoard.lastCompletedSummary
  );
  const [showSummaryModal, setShowSummaryModal] = useState<boolean>(false);
  const [confirmingResign, setConfirmingResign] = useState<boolean>(false);
  const [sessionSparkline, setSessionSparkline] = useState<RatingPoint[]>(
    initialBoard.sessionSparkline
  );

  // Refs to prevent async race conditions & stale closures
  const sessionTokenRef = useRef<number>(1);
  const storeRef = useRef<ProfilesStore>(profilesStore);
  const boardOwnerIdRef = useRef<string>(profilesStore.activeProfileId);
  const movesRef = useRef<MoveRecord[]>(moves);
  const peakInGameRef = useRef<number>(peakInGameRating);
  const notationScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    storeRef.current = profilesStore;
    saveProfilesStore(profilesStore);
  }, [profilesStore]);

  useEffect(() => {
    movesRef.current = moves;
  }, [moves]);

  useEffect(() => {
    peakInGameRef.current = peakInGameRating;
  }, [peakInGameRating]);

  // Persist current board snapshot strictly into the profile that owns this board
  useEffect(() => {
    const ownerId = boardOwnerIdRef.current;
    const snapshot: SavedActiveGame = {
      fen,
      playerColor,
      orientation,
      moves,
      evalCpWhite,
      gameStartRating,
      peakInGameRating,
      sessionSparkline,
      gameState,
      lastCompletedSummary,
    };
    setProfilesStore((prev) => {
      if (prev.activeProfileId !== ownerId) return prev;
      return updateProfileInStore(prev, ownerId, (p) => ({
        ...p,
        activeGame: snapshot,
      }));
    });
  }, [
    fen,
    playerColor,
    orientation,
    moves,
    evalCpWhite,
    gameStartRating,
    peakInGameRating,
    sessionSparkline,
    gameState,
    lastCompletedSummary,
  ]);

  // Auto-scroll notation list on new moves
  useEffect(() => {
    if (viewPly === null && notationScrollRef.current) {
      notationScrollRef.current.scrollTop = notationScrollRef.current.scrollHeight;
    }
  }, [moves.length, viewPly]);

  const finishGame = useCallback(
    (
      result: 'win' | 'loss' | 'draw',
      endReason: string,
      finalMoves: MoveRecord[],
      color: PieceColor
    ) => {
      setGameState('GAME_OVER');
      setIsBotThinking(false);
      setConfirmingResign(false);
      soundEngine.playGameOver(result === 'win');

      const currentPlayer = getActivePlayerProfile(storeRef.current);
      const { nextProfile, summary } = finalizeGameInProfile(currentPlayer.stats, {
        playerColor: color,
        result,
        endReason,
        moves: finalMoves,
        startRating: gameStartRating,
        peakInGameRating: Math.max(peakInGameRef.current, currentPlayer.stats.challengeRating),
      });

      setProfilesStore((prev) =>
        updateProfileInStore(prev, currentPlayer.id, (p) => ({
          ...p,
          lastPlayedAt: Date.now(),
          stats: nextProfile,
        }))
      );
      setLastCompletedSummary(summary);
      setShowSummaryModal(true);
      setSessionSparkline((prev) => [
        ...prev,
        {
          step: prev.length,
          rating: nextProfile.careerRating,
          accuracy: summary.accuracy,
          label: 'Next Base',
        },
      ]);
    },
    [gameStartRating]
  );

  const checkAndHandleTerminal = useCallback(
    (chess: Chess, updatedMoves: MoveRecord[], pColor: PieceColor): boolean => {
      if (!chess.isGameOver()) return false;

      if (chess.isCheckmate()) {
        const loser = chess.turn();
        const playerWon = loser !== pColor;
        finishGame(playerWon ? 'win' : 'loss', 'Checkmate', updatedMoves, pColor);
        return true;
      }

      let reason = 'Draw';
      if (chess.isStalemate()) reason = 'Stalemate';
      else if (chess.isThreefoldRepetition()) reason = 'Threefold Repetition';
      else if (chess.isInsufficientMaterial()) reason = 'Insufficient Material';
      else reason = '50-Move Rule';

      finishGame('draw', reason, updatedMoves, pColor);
      return true;
    },
    [finishGame]
  );

  const triggerBotReply = useCallback(
    async (
      currentFen: string,
      currentMoves: MoveRecord[],
      liveRating: number,
      pColor: PieceColor,
      token: number
    ) => {
      setIsBotThinking(true);
      const startTime = Date.now();

      try {
        const sanHistory = currentMoves.map((m) => m.san);
        const botResult = await engineClient.computeBotMove({
          fen: currentFen,
          challengeRating: liveRating,
          moveHistorySan: sanHistory,
        });

        const elapsed = Date.now() - startTime;
        if (elapsed < 420) {
          await new Promise((res) => setTimeout(res, 420 - elapsed));
        }

        if (token !== sessionTokenRef.current) return;

        const chess = new Chess(currentFen);
        const applied = chess.move({
          from: botResult.from as Square,
          to: botResult.to as Square,
          promotion: botResult.promotion,
        });

        if (!applied) {
          setIsBotThinking(false);
          return;
        }

        const nextFen = chess.fen();
        const nextPly = currentMoves.length + 1;
        const botRecord: MoveRecord = {
          id: `ply_${nextPly}_${Date.now()}`,
          ply: nextPly,
          moveNumber: Math.ceil(nextPly / 2),
          color: applied.color as PieceColor,
          san: applied.san,
          from: applied.from,
          to: applied.to,
          piece: applied.piece as PieceType,
          captured: applied.captured as PieceType | undefined,
          promotion: applied.promotion as PieceType | undefined,
          fenBefore: currentFen,
          fenAfter: nextFen,
          evalCpWhite: botResult.evalAfterWhite,
          isPlayerMove: false,
          challengeRatingAfter: liveRating,
          ratingDelta: 0,
        };

        const updatedMoves = [...currentMoves, botRecord];
        setFen(nextFen);
        setMoves(updatedMoves);
        setEvalCpWhite(botResult.evalAfterWhite);
        setIsBotThinking(false);

        if (chess.inCheck()) soundEngine.playCheck();
        else if (applied.captured) soundEngine.playCapture();
        else soundEngine.playMove();

        checkAndHandleTerminal(chess, updatedMoves, pColor);
      } catch {
        if (token === sessionTokenRef.current) {
          setIsBotThinking(false);
        }
      }
    },
    [checkAndHandleTerminal]
  );

  const loadBoardIntoView = useCallback(
    (board: SavedActiveGame, player: PlayerProfile) => {
      sessionTokenRef.current += 1;
      boardOwnerIdRef.current = player.id;
      const token = sessionTokenRef.current;

      setGameState(board.gameState);
      setPlayerColor(board.playerColor);
      setOrientation(board.orientation);
      setFen(board.fen);
      setMoves(board.moves);
      setViewPly(null);
      setEvalCpWhite(board.evalCpWhite);
      setInspectedArrow(null);
      setGameStartRating(board.gameStartRating);
      setPeakInGameRating(board.peakInGameRating);
      setLastCompletedSummary(board.lastCompletedSummary);
      setShowSummaryModal(false);
      setConfirmingResign(false);
      setSessionSparkline(board.sessionSparkline);
      setIsBotThinking(false);

      // If it is currently the opponent's turn on the restored board, resume their move automatically
      if (board.gameState === 'PLAYING') {
        const chess = new Chess(board.fen);
        if (!chess.isGameOver() && chess.turn() !== board.playerColor) {
          triggerBotReply(
            board.fen,
            board.moves,
            player.stats.challengeRating,
            board.playerColor,
            token
          );
        }
      }
    },
    [triggerBotReply]
  );

  const startNewGame = useCallback(
    (chosenColor: PieceColor = 'w', explicitPlayer?: PlayerProfile) => {
      const targetPlayer = explicitPlayer ?? getActivePlayerProfile(storeRef.current);
      const resetStats = prepareStatsForNewGame(targetPlayer.stats);
      const updatedPlayer: PlayerProfile = {
        ...targetPlayer,
        lastPlayedAt: Date.now(),
        stats: resetStats,
      };
      const freshBoard = buildFreshBoardState(updatedPlayer, chosenColor);

      setProfilesStore((prev) =>
        updateProfileInStore(prev, targetPlayer.id, (p) => ({
          ...p,
          lastPlayedAt: Date.now(),
          stats: resetStats,
          activeGame: freshBoard,
        }))
      );

      setActiveTab('play');
      loadBoardIntoView(freshBoard, updatedPlayer);
    },
    [loadBoardIntoView]
  );

  // Resume opponent move on mount if restored saved board was waiting on the opponent
  useEffect(() => {
    if (initialBoard.gameState === 'PLAYING') {
      const chess = new Chess(initialBoard.fen);
      if (!chess.isGameOver() && chess.turn() !== initialBoard.playerColor) {
        const currentPlayer = getActivePlayerProfile(storeRef.current);
        triggerBotReply(
          initialBoard.fen,
          initialBoard.moves,
          currentPlayer.stats.challengeRating,
          initialBoard.playerColor,
          sessionTokenRef.current
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePlayerMove = useCallback(
    async (from: string, to: string, promotion?: PieceType) => {
      if (gameState !== 'PLAYING' || isBotThinking || viewPly !== null) return;

      const fenBefore = fen;
      const chess = new Chess(fenBefore);
      if (chess.turn() !== playerColor) return;

      const applied = chess.move({
        from: from as Square,
        to: to as Square,
        promotion,
      });
      if (!applied) return;

      const token = sessionTokenRef.current;
      const currentPlayer = getActivePlayerProfile(storeRef.current);
      const fenAfter = chess.fen();
      const nextPly = movesRef.current.length + 1;
      const moveNumber = Math.ceil(nextPly / 2);
      const immediateEval = evaluatePositionWhite(chess);

      if (chess.inCheck()) soundEngine.playCheck();
      else if (applied.captured) soundEngine.playCapture();
      else soundEngine.playMove();

      const pendingRecord: MoveRecord = {
        id: `ply_${nextPly}_${Date.now()}`,
        ply: nextPly,
        moveNumber,
        color: applied.color as PieceColor,
        san: applied.san,
        from: applied.from,
        to: applied.to,
        piece: applied.piece as PieceType,
        captured: applied.captured as PieceType | undefined,
        promotion: applied.promotion as PieceType | undefined,
        fenBefore,
        fenAfter,
        evalCpWhite: immediateEval,
        isPlayerMove: true,
        challengeRatingAfter: currentPlayer.stats.challengeRating,
        ratingDelta: 0,
      };

      const movesWithPlayer = [...movesRef.current, pendingRecord];
      setFen(fenAfter);
      setMoves(movesWithPlayer);
      setEvalCpWhite(immediateEval);
      setInspectedArrow(null);
      setConfirmingResign(false);

      let updatedRating = currentPlayer.stats.challengeRating;
      let enrichedMoves = movesWithPlayer;

      try {
        const analysis = await engineClient.analyzeMove({
          fenBefore,
          moveFrom: from,
          moveTo: to,
          movePromotion: promotion,
          playerColor,
          challengeRating: currentPlayer.stats.challengeRating,
        });

        if (token !== sessionTokenRef.current) return;

        const latestPlayer = getActivePlayerProfile(storeRef.current);
        const playerEvalCp =
          playerColor === 'w' ? analysis.evalAfterWhite : -analysis.evalAfterWhite;
        const { totalPieces } = computeMaterialSummary(fenAfter);

        const { nextProfile, ratingDelta } = applyRealTimeMoveAdaptation(latestPlayer.stats, {
          quality: analysis.quality,
          cpl: analysis.cpl,
          playerEvalCp,
          moveNumber,
          remainingPiecesCount: totalPieces,
        });

        updatedRating = nextProfile.challengeRating;
        setPeakInGameRating((prev) => Math.max(prev, nextProfile.challengeRating));
        setProfilesStore((prev) =>
          updateProfileInStore(prev, latestPlayer.id, (p) => ({
            ...p,
            lastPlayedAt: Date.now(),
            stats: nextProfile,
          }))
        );
        setEvalCpWhite(analysis.evalAfterWhite);
        setSessionSparkline((prev) => [
          ...prev,
          {
            step: prev.length,
            rating: nextProfile.challengeRating,
            accuracy: nextProfile.rollingAccuracy,
            label: `M${moveNumber}`,
          },
        ]);

        enrichedMoves = movesWithPlayer.map((m) =>
          m.id === pendingRecord.id
            ? {
                ...m,
                evalCpWhite: analysis.evalAfterWhite,
                cpl: analysis.cpl,
                quality: analysis.quality,
                bestMoveSan: analysis.bestMoveSan,
                bestMoveFrom: analysis.bestMoveFrom,
                bestMoveTo: analysis.bestMoveTo,
                coachTip: analysis.coachTip,
                challengeRatingAfter: nextProfile.challengeRating,
                ratingDelta,
              }
            : m
        );
        setMoves(enrichedMoves);
      } catch {
        // Continue game gracefully if analysis encountered an error
      }

      if (token !== sessionTokenRef.current) return;

      if (checkAndHandleTerminal(chess, enrichedMoves, playerColor)) {
        return;
      }

      triggerBotReply(fenAfter, enrichedMoves, updatedRating, playerColor, token);
    },
    [gameState, isBotThinking, viewPly, fen, playerColor, checkAndHandleTerminal, triggerBotReply]
  );

  // Profile management & entry flow handlers
  const handleCreateProfile = useCallback(
    (name: string, accentColor?: string, startingColor: PieceColor = 'w') => {
      const nextStore = addNewPlayerProfile(storeRef.current, name, accentColor);
      setProfilesStore(nextStore);
      const created = getActivePlayerProfile(nextStore);
      const freshBoard = buildFreshBoardState(created, startingColor);
      setEntryHistory([]);
      setActiveTab('play');
      loadBoardIntoView(freshBoard, created);
    },
    [loadBoardIntoView]
  );

  const handleSelectProfile = useCallback(
    (profileId: string) => {
      setEntryHistory([]);
      if (profileId === storeRef.current.activeProfileId) {
        setActiveTab('play');
        return;
      }
      const nextStore: ProfilesStore = {
        ...storeRef.current,
        activeProfileId: profileId,
      };
      saveProfilesStore(nextStore);
      setProfilesStore(nextStore);
      const targetPlayer = getActivePlayerProfile(nextStore);
      const boardToLoad = targetPlayer.activeGame ?? buildFreshBoardState(targetPlayer, 'w');
      setActiveTab('play');
      loadBoardIntoView(boardToLoad, targetPlayer);
    },
    [loadBoardIntoView]
  );

  const handleStartNewGameForProfile = useCallback(
    (profileId: string, chosenColor: PieceColor) => {
      const nextStore: ProfilesStore = {
        ...storeRef.current,
        activeProfileId: profileId,
      };
      const targetPlayer = getActivePlayerProfile(nextStore);
      const resetStats = prepareStatsForNewGame(targetPlayer.stats);
      const updatedPlayer: PlayerProfile = {
        ...targetPlayer,
        lastPlayedAt: Date.now(),
        stats: resetStats,
      };
      const freshBoard = buildFreshBoardState(updatedPlayer, chosenColor);
      const finalizedStore = updateProfileInStore(nextStore, profileId, (p) => ({
        ...p,
        lastPlayedAt: Date.now(),
        stats: resetStats,
        activeGame: freshBoard,
      }));
      setProfilesStore(finalizedStore);
      setEntryHistory([]);
      setActiveTab('play');
      loadBoardIntoView(freshBoard, updatedPlayer);
    },
    [loadBoardIntoView]
  );

  const handleRenameProfile = useCallback((profileId: string, newName: string) => {
    setProfilesStore((prev) => renamePlayerProfile(prev, profileId, newName));
  }, []);

  const handleDeleteProfile = useCallback(
    (profileId: string) => {
      const wasActive = profileId === storeRef.current.activeProfileId;
      const nextStore = deletePlayerProfile(storeRef.current, profileId);
      setProfilesStore(nextStore);
      if (wasActive) {
        const fallbackPlayer = getActivePlayerProfile(nextStore);
        const boardToLoad =
          fallbackPlayer.activeGame ?? buildFreshBoardState(fallbackPlayer, 'w');
        loadBoardIntoView(boardToLoad, fallbackPlayer);
      }
    },
    [loadBoardIntoView]
  );

  const handleResetActiveProfile = useCallback(() => {
    const activeId = storeRef.current.activeProfileId;
    const nextStore = resetPlayerProfileStats(storeRef.current, activeId);
    setProfilesStore(nextStore);
    const resetPlayer = getActivePlayerProfile(nextStore);
    const freshBoard = buildFreshBoardState(resetPlayer, 'w');
    setActiveTab('play');
    loadBoardIntoView(freshBoard, resetPlayer);
  }, [loadBoardIntoView]);

  const handleRetryLastMove = useCallback(() => {
    if (gameState !== 'PLAYING' || moves.length === 0) return;

    let lastPlayerIdx = -1;
    for (let i = moves.length - 1; i >= 0; i--) {
      if (moves[i].isPlayerMove) {
        lastPlayerIdx = i;
        break;
      }
    }
    if (lastPlayerIdx === -1) return;

    sessionTokenRef.current += 1;
    setIsBotThinking(false);

    const targetRecord = moves[lastPlayerIdx];
    const trimmedMoves = moves.slice(0, lastPlayerIdx);
    const restoredFen = targetRecord.fenBefore;
    const restoredEval =
      trimmedMoves.length > 0 ? trimmedMoves[trimmedMoves.length - 1].evalCpWhite : 0;

    setMoves(trimmedMoves);
    setFen(restoredFen);
    setEvalCpWhite(restoredEval);
    setViewPly(null);
    setInspectedArrow(null);
  }, [gameState, moves]);

  const handleToggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    soundEngine.setMuted(next);
  };

  const handleResign = () => {
    if (gameState !== 'PLAYING') return;
    sessionTokenRef.current += 1;
    finishGame('loss', 'Resignation', moves, playerColor);
  };

  // Keyboard shortcuts for reviewing moves & flipping board
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeTab !== 'play' || entryHistory.length > 0) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.key === 'f' || e.key === 'F') {
        setOrientation((o) => (o === 'w' ? 'b' : 'w'));
      } else if (e.key === 'ArrowLeft') {
        if (moves.length === 0) return;
        setInspectedArrow(null);
        setViewPly((prev) => {
          if (prev === null) return Math.max(0, moves.length - 1);
          return Math.max(0, prev - 1);
        });
      } else if (e.key === 'ArrowRight') {
        if (viewPly === null) return;
        setInspectedArrow(null);
        setViewPly((prev) => {
          if (prev === null) return null;
          return prev + 1 >= moves.length ? null : prev + 1;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, entryHistory.length, moves.length, viewPly]);

  // Derived display state
  const displayedFen = useMemo(() => {
    if (viewPly === null) return fen;
    if (viewPly === 0) return new Chess().fen();
    return moves[viewPly - 1]?.fenAfter ?? fen;
  }, [viewPly, fen, moves]);

  const displayedEval = useMemo(() => {
    if (viewPly === null) return evalCpWhite;
    if (viewPly === 0) return 0;
    return moves[viewPly - 1]?.evalCpWhite ?? evalCpWhite;
  }, [viewPly, evalCpWhite, moves]);

  const displayedLastMove = useMemo(() => {
    const targetIdx = viewPly === null ? moves.length - 1 : viewPly - 1;
    if (targetIdx < 0 || !moves[targetIdx]) return null;
    return { from: moves[targetIdx].from, to: moves[targetIdx].to };
  }, [viewPly, moves]);

  const activeCoachedMove = useMemo(() => {
    if (inspectedArrow) {
      const target = moves.find((m) => m.ply === inspectedArrow.ply);
      if (target) return target;
    }
    if (viewPly !== null && viewPly > 0) {
      const m = moves[viewPly - 1];
      if (m?.isPlayerMove) return m;
    }
    for (let i = moves.length - 1; i >= 0; i--) {
      if (moves[i].isPlayerMove) return moves[i];
    }
    return null;
  }, [moves, viewPly, inspectedArrow]);

  const coachArrow = useMemo(() => {
    if (!inspectedArrow) return null;
    return { from: inspectedArrow.from, to: inspectedArrow.to };
  }, [inspectedArrow]);

  const material = useMemo(() => computeMaterialSummary(displayedFen), [displayedFen]);

  const movePairs = useMemo(() => {
    const pairs: Array<{ moveNumber: number; white?: MoveRecord; black?: MoveRecord }> = [];
    for (let i = 0; i < moves.length; i += 2) {
      pairs.push({
        moveNumber: Math.floor(i / 2) + 1,
        white: moves[i],
        black: moves[i + 1],
      });
    }
    return pairs;
  }, [moves]);

  const inGameDelta = profile.challengeRating - gameStartRating;
  const careerClimbTotal = profile.careerRating - profile.startingRating;
  const stageLabel = getChallengeStageLabel(profile.challengeRating);
  const topColor: PieceColor = orientation === 'w' ? 'b' : 'w';
  const bottomColor: PieceColor = orientation;
  const isPlayerOnBottom = bottomColor === playerColor;

  const canRetry =
    gameState === 'PLAYING' && !isBotThinking && moves.some((m) => m.isPlayerMove);

  const handleToggleBetterArrow = () => {
    if (!activeCoachedMove || !activeCoachedMove.bestMoveFrom || !activeCoachedMove.bestMoveTo) {
      return;
    }
    if (inspectedArrow?.ply !== activeCoachedMove.ply) {
      setViewPly(activeCoachedMove.ply - 1);
      setInspectedArrow({
        ply: activeCoachedMove.ply,
        from: activeCoachedMove.bestMoveFrom,
        to: activeCoachedMove.bestMoveTo,
      });
    } else {
      setInspectedArrow(null);
      setViewPly(null);
    }
  };

  const handleInspectTurningPoint = () => {
    const tp = lastCompletedSummary?.turningPoint;
    if (!tp) return;
    setShowSummaryModal(false);
    setViewPly(tp.ply - 1);
    setInspectedArrow({
      ply: tp.ply,
      from: tp.bestFrom,
      to: tp.bestTo,
    });
  };

  const renderPlayerStrip = (sideColor: PieceColor, isOpponent: boolean) => {
    const captured = sideColor === 'w' ? material.capturedByWhite : material.capturedByBlack;
    const advantage = sideColor === 'w' ? material.whiteDiff : -material.whiteDiff;
    const isActiveTurn =
      gameState === 'PLAYING' && viewPly === null && new Chess(fen).turn() === sideColor;

    return (
      <div className="flex items-center justify-between gap-4 py-2 px-1">
        <div className="flex items-center gap-3 min-w-0">
          <span
            className={`w-3.5 h-3.5 rounded-sm border shrink-0 ${
              sideColor === 'w'
                ? 'bg-[#FAF7F0] border-white/40'
                : 'bg-[#22201E] border-white/25'
            }`}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="flex items-baseline gap-2.5 flex-wrap">
              <span className="text-sm font-semibold text-[#FBF8F1] truncate">
                {isOpponent ? 'Adaptive Opponent' : activePlayer.name}
              </span>
              {isOpponent ? (
                <span className="text-xs font-mono tabular-nums text-[#D4A048]">
                  {profile.challengeRating} · {stageLabel}
                </span>
              ) : (
                <span className="text-xs text-[#9DA3AE] flex items-center gap-2">
                  <span className="font-mono tabular-nums">
                    {profile.rollingAccuracy}% acc. · Game #{profile.totalGamesPlayed + 1}
                  </span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('profiles')}
                    className="text-[#D4A048] hover:text-[#E5B869] transition-colors whitespace-nowrap"
                  >
                    Switch Profile
                  </button>
                </span>
              )}
            </div>
            {captured.length > 0 && (
              <div className="flex items-center gap-1 mt-0.5 text-xs text-[#8C939E]">
                <span className="tracking-[-0.1em] leading-none">
                  {captured.map((p, idx) => (
                    <span key={`${p}-${idx}`}>{PIECE_SYMBOLS[p]}</span>
                  ))}
                </span>
                {advantage > 0 && (
                  <span className="font-mono text-[11px] tabular-nums text-[#C6CBD3] ml-1">
                    +{advantage}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="text-xs text-[#9DA3AE] whitespace-nowrap shrink-0">
          {isOpponent && isBotThinking ? (
            <span className="text-[#D4A048] font-medium">Calculating reply…</span>
          ) : isActiveTurn ? (
            <span className="text-[#EDEBE6] font-medium">
              {isOpponent ? 'Opponent turn' : 'Your turn'}
            </span>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#131518] text-[#EDEBE6] flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="border-b border-white/8 bg-[#131518]/95 sticky top-0 z-40">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 flex flex-col">
          {/* Top row: Brand wordmark + Primary CTA */}
          <div className="flex items-center justify-between gap-4 py-3">
            <button
              type="button"
              onClick={() => setActiveTab('play')}
              className="font-display text-xl font-semibold tracking-tight text-[#FBF8F1] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A048] rounded"
            >
              Simple Chess
            </button>

            <div className="flex items-center gap-2.5 shrink-0">
              <PWAInstallButton compact />
              <button
                type="button"
                onClick={() => setEntryHistory(['select_profile'])}
                className="px-4 py-2 text-xs sm:text-sm font-semibold text-[#14171A] bg-[#D4A048] rounded-lg hover:bg-[#DFB05C] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FBF8F1]"
              >
                New Game
              </button>
            </div>
          </div>

          {/* Second row: Full-width sliding navigation buttons */}
          <nav
            aria-label="Primary navigation"
            className="w-full flex items-center gap-6 sm:gap-8 text-sm font-medium overflow-x-auto touch-pan-x border-t border-white/8 py-2"
          >
            {(
              [
                { id: 'play', label: 'Play' },
                { id: 'progress', label: 'Progress' },
                { id: 'profiles', label: 'Profiles' },
                { id: 'how', label: 'How It Adapts' },
              ] as const
            ).map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1.5 px-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    isActive
                      ? 'text-[#FBF8F1] border-[#D4A048]'
                      : 'text-[#9DA3AE] border-transparent hover:text-[#EDEBE6]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content Workspace */}
      <main className="flex-1">
        {activeTab === 'profiles' && (
          <ProfilesView
            profiles={profilesStore.profiles}
            activeProfileId={profilesStore.activeProfileId}
            onCreateProfile={handleCreateProfile}
            onSelectProfile={handleSelectProfile}
            onRenameProfile={handleRenameProfile}
            onDeleteProfile={handleDeleteProfile}
            onReturnToBoard={() => setActiveTab('play')}
          />
        )}

        {activeTab === 'progress' && (
          <ProgressView
            player={activePlayer}
            onResetProfile={handleResetActiveProfile}
            onOpenProfiles={() => setActiveTab('profiles')}
            onReturnToBoard={() => setActiveTab('play')}
          />
        )}

        {activeTab === 'how' && (
          <HowItAdaptsView
            player={activePlayer}
            computeCapabilities={computeCapabilities}
            onReturnToBoard={() => setActiveTab('play')}
          />
        )}

        {activeTab === 'play' && (
          <div className="max-w-[1380px] mx-auto px-4 sm:px-6 py-5 sm:py-7">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 xl:gap-10 items-start">
              {/* Primary Focal Anchor: Tournament Chessboard Column */}
              <div className="lg:col-span-7 xl:col-span-7 flex flex-col max-w-[700px] w-full mx-auto lg:mx-0">
                {renderPlayerStrip(topColor, isPlayerOnBottom)}

                <div className="my-1.5">
                  <ChessBoard
                    fen={displayedFen}
                    orientation={orientation}
                    interactive={
                      gameState === 'PLAYING' && !isBotThinking && viewPly === null
                    }
                    playerColor={playerColor}
                    lastMove={displayedLastMove}
                    coachArrow={coachArrow}
                    onMove={handlePlayerMove}
                  />
                </div>

                {renderPlayerStrip(bottomColor, !isPlayerOnBottom)}

                {/* Functional Board Controls Bar */}
                <div className="mt-2 pt-3 border-t border-white/8 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <button
                      type="button"
                      onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#C6CBD3] hover:text-[#FBF8F1] hover:bg-white/5 rounded-lg transition-colors whitespace-nowrap"
                      title="Flip board (F)"
                    >
                      <FlipVertical2 className="w-3.5 h-3.5" />
                      Flip
                    </button>

                    <button
                      type="button"
                      onClick={handleRetryLastMove}
                      disabled={!canRetry}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#C6CBD3] hover:text-[#FBF8F1] hover:bg-white/5 rounded-lg transition-colors disabled:opacity-35 disabled:pointer-events-none whitespace-nowrap"
                      title="Step back to retry your last move"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Retry Move
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleMute}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#C6CBD3] hover:text-[#FBF8F1] hover:bg-white/5 rounded-lg transition-colors whitespace-nowrap"
                      aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
                    >
                      {isMuted ? (
                        <VolumeX className="w-3.5 h-3.5" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" />
                      )}
                      {isMuted ? 'Muted' : 'Sound'}
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    {moves.length === 0 && gameState === 'PLAYING' && (
                      <div className="flex items-center gap-1 p-0.5 bg-[#1B1E23] border border-white/10 rounded-lg">
                        <button
                          type="button"
                          onClick={() => startNewGame('w')}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                            playerColor === 'w'
                              ? 'bg-[#EDE2CE] text-[#14171A]'
                              : 'text-[#9DA3AE] hover:text-[#FBF8F1]'
                          }`}
                        >
                          White
                        </button>
                        <button
                          type="button"
                          onClick={() => startNewGame('b')}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                            playerColor === 'b'
                              ? 'bg-[#EDE2CE] text-[#14171A]'
                              : 'text-[#9DA3AE] hover:text-[#FBF8F1]'
                          }`}
                        >
                          Black
                        </button>
                      </div>
                    )}

                    {gameState === 'PLAYING' &&
                      moves.length > 0 &&
                      (!confirmingResign ? (
                        <button
                          type="button"
                          onClick={() => setConfirmingResign(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#9DA3AE] hover:text-[#D66353] rounded-lg transition-colors whitespace-nowrap"
                        >
                          <Flag className="w-3.5 h-3.5" />
                          Resign
                        </button>
                      ) : (
                        <div className="flex items-center gap-1.5 text-xs">
                          <button
                            type="button"
                            onClick={handleResign}
                            className="px-2.5 py-1.5 bg-[#D66353] text-[#14171A] font-semibold rounded-md hover:bg-[#e17464] transition-colors whitespace-nowrap"
                          >
                            Confirm Resign
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmingResign(false)}
                            className="px-2.5 py-1.5 text-[#9DA3AE] hover:text-[#EDEBE6] whitespace-nowrap"
                          >
                            Cancel
                          </button>
                        </div>
                      ))}

                    {gameState === 'GAME_OVER' && lastCompletedSummary && (
                      <button
                        type="button"
                        onClick={() => setShowSummaryModal(true)}
                        className="px-3.5 py-1.5 text-xs font-semibold text-[#14171A] bg-[#D4A048] rounded-lg hover:bg-[#DFB05C] transition-colors whitespace-nowrap"
                      >
                        View Match Summary
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Right Column: Dual-Layer Adaptive Strength, Live Coach & Move Sheet */}
              <aside className="lg:col-span-5 xl:col-span-5 bg-[#1B1E23] border border-white/8 rounded-xl flex flex-col overflow-hidden">
                {/* Section 1: In-Game & Multi-Game Adaptive Strength */}
                <div className="p-5 sm:p-6 border-b border-white/8">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-xs text-[#8C939E]">
                      Live Strength · {activePlayer.name}
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTab('profiles')}
                      className="text-xs text-[#9DA3AE] hover:text-[#FBF8F1] transition-colors whitespace-nowrap"
                    >
                      Profiles ({profilesStore.profiles.length})
                    </button>
                  </div>

                  <div className="mt-1.5 flex items-baseline gap-3 flex-wrap">
                    <span className="font-mono text-3xl font-semibold tabular-nums text-[#FBF8F1]">
                      {profile.challengeRating}
                    </span>
                    <span
                      className={`font-mono text-xs font-medium tabular-nums ${
                        inGameDelta > 0
                          ? 'text-[#4EA874]'
                          : inGameDelta < 0
                            ? 'text-[#D66353]'
                            : 'text-[#8C939E]'
                      }`}
                    >
                      {inGameDelta > 0
                        ? `+${inGameDelta} in-game`
                        : inGameDelta < 0
                          ? `${inGameDelta} in-game`
                          : 'Live move pressure'}
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#9DA3AE] tabular-nums">
                    <span>
                      Career Base{' '}
                      <strong className="font-mono font-medium text-[#EDEBE6]">
                        {profile.careerRating}
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[#D4A048]">
                      {careerClimbTotal >= 0 ? '+' : ''}
                      {careerClimbTotal} over {profile.totalGamesPlayed}{' '}
                      {profile.totalGamesPlayed === 1 ? 'game' : 'games'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">Floor {profile.careerFloor}</span>
                  </div>

                  {/* Real-Time Session Sparkline */}
                  <div className="mt-4">
                    <SparklineChart points={sessionSparkline} height={54} />
                  </div>
                </div>

                {/* Section 2: Live Move Coach */}
                <div className="p-5 sm:p-6 border-b border-white/8">
                  {activeCoachedMove ? (
                    <div>
                      <div className="flex items-baseline justify-between gap-3">
                        <div className="flex items-baseline gap-2 flex-wrap">
                          <span className="font-mono text-sm font-semibold text-[#FBF8F1] tabular-nums">
                            {activeCoachedMove.moveNumber}. {activeCoachedMove.san}
                          </span>
                          <span className="text-xs text-[#6F7682]" aria-hidden="true">
                            ·
                          </span>
                          <span
                            className={`text-xs font-semibold ${
                              qualityStyle(activeCoachedMove.quality).colorClass
                            }`}
                          >
                            {qualityStyle(activeCoachedMove.quality).label}
                          </span>
                        </div>
                        {activeCoachedMove.ratingDelta !== 0 && (
                          <span
                            className={`font-mono text-xs tabular-nums whitespace-nowrap ${
                              activeCoachedMove.ratingDelta > 0
                                ? 'text-[#4EA874]'
                                : 'text-[#D66353]'
                            }`}
                          >
                            {activeCoachedMove.ratingDelta > 0 ? '+' : ''}
                            {activeCoachedMove.ratingDelta} live
                          </span>
                        )}
                      </div>

                      <p className="mt-2 text-sm text-[#C6CBD3] leading-relaxed">
                        {activeCoachedMove.coachTip ?? 'Evaluating position…'}
                      </p>

                      {activeCoachedMove.bestMoveSan &&
                        activeCoachedMove.bestMoveSan !== activeCoachedMove.san &&
                        (activeCoachedMove.cpl ?? 0) >= 40 && (
                          <div className="mt-3.5 flex items-center gap-4">
                            <button
                              type="button"
                              onClick={handleToggleBetterArrow}
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4EA874] hover:text-[#66C28D] transition-colors whitespace-nowrap"
                            >
                              <Compass className="w-3.5 h-3.5" />
                              {inspectedArrow?.ply === activeCoachedMove.ply
                                ? 'Hide Arrow & Return to Live'
                                : `Show ${activeCoachedMove.bestMoveSan} on Board`}
                            </button>
                            {canRetry && viewPly === null && (
                              <button
                                type="button"
                                onClick={handleRetryLastMove}
                                className="text-xs font-medium text-[#D4A048] hover:text-[#E5B869] transition-colors whitespace-nowrap"
                              >
                                Retry Move
                              </button>
                            )}
                          </div>
                        )}
                    </div>
                  ) : (
                    <div>
                      <p className="text-sm font-medium text-[#FBF8F1]">
                        Ready for Game #{profile.totalGamesPlayed + 1} · Base {profile.careerRating}
                      </p>
                      <p className="mt-1.5 text-xs text-[#9DA3AE] leading-relaxed">
                        Make your opening move. Opponent difficulty rises both move-by-move during
                        this match and permanently across every game stored in{' '}
                        {activePlayer.name}&apos;s profile.
                      </p>
                    </div>
                  )}
                </div>

                {/* Section 3: Algebraic Notation History & Scrubbing */}
                <div className="p-5 sm:p-6 flex-1 flex flex-col min-h-[250px] max-h-[340px]">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <h2 className="text-xs font-semibold text-[#9DA3AE]">Move Sheet</h2>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={moves.length === 0 || viewPly === 0}
                        onClick={() => {
                          setInspectedArrow(null);
                          setViewPly((prev) =>
                            prev === null ? Math.max(0, moves.length - 1) : Math.max(0, prev - 1)
                          );
                        }}
                        aria-label="Previous move"
                        className="p-1.5 text-[#9DA3AE] hover:text-[#FBF8F1] hover:bg-white/5 rounded disabled:opacity-30 disabled:pointer-events-none transition-colors"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={viewPly === null}
                        onClick={() => {
                          setInspectedArrow(null);
                          setViewPly((prev) =>
                            prev === null || prev + 1 >= moves.length ? null : prev + 1
                          );
                        }}
                        aria-label="Next move"
                        className="p-1.5 text-[#9DA3AE] hover:text-[#FBF8F1] hover:bg-white/5 rounded disabled:opacity-30 disabled:pointer-events-none transition-colors"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                      {viewPly !== null && (
                        <button
                          type="button"
                          onClick={() => {
                            setInspectedArrow(null);
                            setViewPly(null);
                          }}
                          className="ml-1 px-2 py-1 text-xs font-medium text-[#D4A048] hover:text-[#E5B869] transition-colors whitespace-nowrap"
                        >
                          Live
                        </button>
                      )}
                    </div>
                  </div>

                  {movePairs.length === 0 ? (
                    <div className="flex-1 flex items-center justify-center text-xs text-[#6F7682]">
                      Moves will appear here in algebraic notation.
                    </div>
                  ) : (
                    <div
                      ref={notationScrollRef}
                      className="flex-1 overflow-y-auto pr-1 space-y-0.5 font-mono text-xs tabular-nums"
                    >
                      {movePairs.map((pair) => {
                        const renderCell = (rec?: MoveRecord) => {
                          if (!rec) return <span className="flex-1" />;
                          const isSelectedPly =
                            (viewPly === null && rec.ply === moves.length) || viewPly === rec.ply;
                          const qInfo = rec.isPlayerMove ? qualityStyle(rec.quality) : null;
                          return (
                            <button
                              type="button"
                              onClick={() => {
                                setInspectedArrow(null);
                                setViewPly(rec.ply === moves.length ? null : rec.ply);
                              }}
                              className={`flex-1 text-left px-2 py-1.5 rounded transition-colors flex items-center justify-between gap-1 ${
                                isSelectedPly
                                  ? 'bg-[#D4A048]/18 text-[#FBF8F1]'
                                  : 'text-[#C6CBD3] hover:bg-white/5'
                              }`}
                            >
                              <span>{rec.san}</span>
                              {qInfo?.symbol && (
                                <span className={`text-[11px] font-semibold ${qInfo.colorClass}`}>
                                  {qInfo.symbol}
                                </span>
                              )}
                            </button>
                          );
                        };

                        return (
                          <div
                            key={pair.moveNumber}
                            className="flex items-center gap-2 py-0.5 border-b border-white/[0.03] last:border-b-0"
                          >
                            <span className="w-7 text-[#6F7682] shrink-0 text-right pr-1">
                              {pair.moveNumber}.
                            </span>
                            {renderCell(pair.white)}
                            {renderCell(pair.black)}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </aside>
            </div>
          </div>
        )}
      </main>

      {/* Opening / Select Profile / Create Profile Flow Overlay */}
      {entryHistory.length > 0 && (
        <EntryFlowOverlay
          mode={entryHistory[entryHistory.length - 1]}
          profiles={profilesStore.profiles}
          activeProfileId={profilesStore.activeProfileId}
          canGoBack={entryHistory.length > 1}
          onChangeMode={(nextMode) => setEntryHistory((prev) => [...prev, nextMode])}
          onGoBack={() => setEntryHistory((prev) => (prev.length > 1 ? prev.slice(0, -1) : []))}
          onClose={() => setEntryHistory([])}
          onStartNewGameForProfile={handleStartNewGameForProfile}
          onResumeProfileBoard={handleSelectProfile}
          onCreateAndStartGame={(name, accentColor, color) =>
            handleCreateProfile(name, accentColor, color)
          }
        />
      )}

      {/* Post-Game Growth Modal */}
      {showSummaryModal && lastCompletedSummary && (
        <GameOverModal
          playerName={activePlayer.name}
          summary={lastCompletedSummary}
          onNextGame={(nextColor) => startNewGame(nextColor)}
          onInspectTurningPoint={handleInspectTurningPoint}
          onDismiss={() => setShowSummaryModal(false)}
        />
      )}
      {/* Offline Mode Indicator */}
      <OfflineIndicator />
    </div>
  );
}
