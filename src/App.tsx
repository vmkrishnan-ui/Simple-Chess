import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, Square } from 'chess.js';
import { Flag, FlipVertical2, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { AppHeader, type ActiveTab } from './components/AppHeader';
import { ChessBoard, type BoardRenderMode } from './components/ChessBoard';
import { EntryFlowOverlay, type EntryScreenMode } from './components/EntryFlowOverlay';
import { GameInspectorAside } from './components/GameInspectorAside';
import { GameOverModal } from './components/GameOverModal';
import { HowItAdaptsView } from './components/HowItAdaptsView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PlayerStrip } from './components/PlayerStrip';
import { PracticeDrillView } from './components/PracticeDrillView';
import { ProfilesView } from './components/ProfilesView';
import { ProgressView } from './components/ProgressView';
import {
  addNewPlayerProfile,
  applyDrillOutcomeToProfile,
  applyRealTimeMoveAdaptation,
  clearCorruptBackup,
  deletePlayerProfile,
  finalizeGameInProfile,
  getActivePlayerProfile,
  getChallengeStageLabel,
  getCorruptBackupRaw,
  getPreImportSnapshots,
  hasCorruptBackup,
  importProfilesStoreFromJson,
  loadProfilesStore,
  prepareStatsForNewGame,
  previewProfilesImportFromJson,
  renamePlayerProfile,
  resetPlayerProfileStats,
  restorePreImportSnapshot,
  revertRealTimeMoveAdaptation,
  saveProfilesStore,
  updateProfileInStore,
  type ImportPreviewResult,
  type MergeCollisionPolicy,
  type PreImportSnapshot,
} from './engine/adaptiveSystem';
import { evaluatePositionWhite } from './engine/chessEngine';
import { engineClient } from './engine/engineClient';
import { gpuAccelerator } from './engine/gpuAccelerator';
import { getDueDrills, type Sm2Grade } from './engine/spacedRepetition';
import type {
  GamePhaseState,
  GameSummary,
  LocalComputeCapabilities,
  MoveRecord,
  PieceColor,
  PieceType,
  PlayerProfile,
  ProfilesStore,
  RatingPoint,
  SavedActiveGame,
} from './types/chess';
import {
  buildFreshBoardState,
  computeMaterialSummary,
  STANDARD_START_FEN,
} from './utils/chessHelpers';
import { soundEngine } from './utils/sound';

const BOARD_MODE_STORAGE_KEY = 'simple_chess_board_mode_v1';

function loadBoardMode(): BoardRenderMode {
  try {
    const saved = window.localStorage.getItem(BOARD_MODE_STORAGE_KEY);
    return saved === '2d' ? '2d' : '3d';
  } catch {
    return '3d';
  }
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
  const [initialBoard] = useState<SavedActiveGame>(() => {
    const initialActive = getActivePlayerProfile(profilesStore);
    if (initialActive.activeGame) {
      try {
        new Chess(initialActive.activeGame.fen);
        return initialActive.activeGame;
      } catch {
        return buildFreshBoardState(initialActive, 'w');
      }
    }
    return buildFreshBoardState(initialActive, 'w');
  });

  // Core game state machine
  const [gameState, setGameState] = useState<GamePhaseState>(initialBoard.gameState);
  const [playerColor, setPlayerColor] = useState<PieceColor>(initialBoard.playerColor);
  const [orientation, setOrientation] = useState<PieceColor>(initialBoard.orientation);
  const [fen, setFen] = useState<string>(initialBoard.fen);
  const [moves, setMoves] = useState<MoveRecord[]>(initialBoard.moves);
  const [viewPly, setViewPly] = useState<number | null>(null);
  const [isBotThinking, setIsBotThinking] = useState<boolean>(false);
  const [botError, setBotError] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [hasStorageBackup, setHasStorageBackup] = useState<boolean>(() => hasCorruptBackup());
  const [preImportSnapshots, setPreImportSnapshots] = useState<PreImportSnapshot[]>(() =>
    getPreImportSnapshots()
  );
  const [confirmingBackupRestore, setConfirmingBackupRestore] = useState<{
    raw: string;
    preview: ImportPreviewResult;
  } | null>(null);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [boardMode, setBoardMode] = useState<BoardRenderMode>(() => loadBoardMode());
  const [reset3DCameraTick, setReset3DCameraTick] = useState<number>(0);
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
  const gameStateRef = useRef<GamePhaseState>(gameState);
  const peakInGameRef = useRef<number>(peakInGameRating);
  const sparklineLenRef = useRef<number>(sessionSparkline.length);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountResumedRef = useRef<boolean>(false);
  const pendingAnalysisRef = useRef<Promise<MoveRecord[]> | null>(null);

  useEffect(() => {
    storeRef.current = profilesStore;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      const res = saveProfilesStore(profilesStore);
      setStorageError(res.ok ? null : res.error ?? 'Failed to save progress locally.');
    }, 250);
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [profilesStore]);

  useEffect(() => {
    const flushStore = () => {
      saveProfilesStore(storeRef.current);
    };
    window.addEventListener('beforeunload', flushStore);
    window.addEventListener('pagehide', flushStore);
    return () => {
      window.removeEventListener('beforeunload', flushStore);
      window.removeEventListener('pagehide', flushStore);
      flushStore();
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(BOARD_MODE_STORAGE_KEY, boardMode);
    } catch {
      // Ignore storage write errors in restricted browsing contexts
    }
  }, [boardMode]);

  useEffect(() => {
    movesRef.current = moves;
  }, [moves]);

  useEffect(() => {
    gameStateRef.current = gameState;
  }, [gameState]);

  useEffect(() => {
    peakInGameRef.current = peakInGameRating;
  }, [peakInGameRating]);

  useEffect(() => {
    sparklineLenRef.current = sessionSparkline.length;
  }, [sessionSparkline.length]);

  // Persist current board snapshot strictly into the profile that owns this board
  useEffect(() => {
    const ownerId = boardOwnerIdRef.current;
    const snapshot: SavedActiveGame = {
      fen,
      playerColor,
      orientation,
      moves,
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
    gameStartRating,
    peakInGameRating,
    sessionSparkline,
    gameState,
    lastCompletedSummary,
  ]);

  const finishGame = useCallback(
    (
      result: 'win' | 'loss' | 'draw',
      endReason: string,
      finalMoves: MoveRecord[],
      color: PieceColor
    ) => {
      gameStateRef.current = 'GAME_OVER';
      pendingAnalysisRef.current = null;
      setGameState('GAME_OVER');
      setIsBotThinking(false);
      setConfirmingResign(false);
      soundEngine.playGameOver(result === 'win');

      // Strip per-move rollback snapshots once a match ends to keep localStorage lean
      const compactedMoves = finalMoves.some((m) => m.rollbackSnapshot)
        ? finalMoves.map(({ rollbackSnapshot: _snap, ...rest }) => rest)
        : finalMoves;
      if (compactedMoves !== finalMoves) {
        movesRef.current = compactedMoves;
        setMoves(compactedMoves);
      }

      const currentPlayer = getActivePlayerProfile(storeRef.current);
      const { nextProfile, summary } = finalizeGameInProfile(currentPlayer.stats, {
        playerColor: color,
        result,
        endReason,
        moves: compactedMoves,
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
      setBotError(null);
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
          setBotError('Opponent move failed validation. Click Retry to continue.');
          return;
        }

        const nextFen = chess.fen();
        const baseMoves = movesRef.current.length >= currentMoves.length ? movesRef.current : currentMoves;
        const nextPly = baseMoves.length + 1;
        const latestLiveRating = getActivePlayerProfile(storeRef.current).stats.challengeRating;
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
          challengeRatingAfter: latestLiveRating,
          ratingDelta: 0,
        };

        const updatedMoves = [...baseMoves, botRecord];
        movesRef.current = updatedMoves;
        setFen(nextFen);
        setMoves(updatedMoves);
        setIsBotThinking(false);

        if (chess.inCheck()) soundEngine.playCheck();
        else if (applied.captured) soundEngine.playCapture();
        else soundEngine.playMove();

        // Await any still-in-flight player-move analysis before finalizing the game
        if (chess.isGameOver() && pendingAnalysisRef.current) {
          await pendingAnalysisRef.current;
          if (token !== sessionTokenRef.current) return;
          const reconciledMoves = movesRef.current;
          checkAndHandleTerminal(chess, reconciledMoves, pColor);
          return;
        }

        checkAndHandleTerminal(chess, updatedMoves, pColor);
      } catch (err) {
        if (token !== sessionTokenRef.current) return;
        if (err instanceof Error && err.message === 'Search cancelled') return;
        setIsBotThinking(false);
        setBotError('Opponent calculation timed out or failed. Click Retry to continue.');
      }
    },
    [checkAndHandleTerminal]
  );

  const loadBoardIntoView = useCallback(
    (board: SavedActiveGame, player: PlayerProfile) => {
      engineClient.cancelPending();
      pendingAnalysisRef.current = null;
      sessionTokenRef.current += 1;
      boardOwnerIdRef.current = player.id;
      const token = sessionTokenRef.current;

      movesRef.current = board.moves;
      gameStateRef.current = board.gameState;
      setGameState(board.gameState);
      setPlayerColor(board.playerColor);
      setOrientation(board.orientation);
      setFen(board.fen);
      setMoves(board.moves);
      setViewPly(null);
      setInspectedArrow(null);
      setGameStartRating(board.gameStartRating);
      setPeakInGameRating(board.peakInGameRating);
      setLastCompletedSummary(board.lastCompletedSummary);
      setShowSummaryModal(false);
      setConfirmingResign(false);
      setSessionSparkline(board.sessionSparkline);
      setIsBotThinking(false);
      setBotError(null);

      // If it is currently the opponent's turn on the restored board, resume their move automatically
      if (board.gameState === 'PLAYING') {
        try {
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
        } catch {
          const cleanBoard = buildFreshBoardState(player, board.playerColor);
          movesRef.current = cleanBoard.moves;
          gameStateRef.current = cleanBoard.gameState;
          setGameState(cleanBoard.gameState);
          setFen(cleanBoard.fen);
          setMoves(cleanBoard.moves);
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
    if (mountResumedRef.current) return;
    mountResumedRef.current = true;

    if (initialBoard.gameState === 'PLAYING') {
      try {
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
      } catch {
        // Guarded cleanly; fresh board can be started anytime
      }
    }
  }, [initialBoard, triggerBotReply]);

  const handlePlayerMove = useCallback(
    async (from: string, to: string, promotion?: PieceType) => {
      if (gameState !== 'PLAYING' || isBotThinking || viewPly !== null) return;

      const fenBefore = fen;
      let chess: Chess;
      try {
        chess = new Chess(fenBefore);
      } catch {
        return;
      }
      if (chess.turn() !== playerColor) return;

      const applied = chess.move({
        from: from as Square,
        to: to as Square,
        promotion,
      });
      if (!applied) return;

      const token = sessionTokenRef.current;
      const currentPlayer = getActivePlayerProfile(storeRef.current);
      const sanHistoryBefore = movesRef.current.map((m) => m.san);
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

      // Keep rollbackSnapshot on active-game player moves so chained retries revert stats accurately
      // (all snapshots are compacted once the match ends in finishGame).
      const movesWithPlayer = [...movesRef.current, pendingRecord];
      movesRef.current = movesWithPlayer;
      setFen(fenAfter);
      setMoves(movesWithPlayer);
      setInspectedArrow(null);
      setConfirmingResign(false);
      setBotError(null);

      const analyzeAndApply = async (): Promise<MoveRecord[]> => {
        try {
          const analysis = await engineClient.analyzeMove({
            fenBefore,
            moveFrom: from,
            moveTo: to,
            movePromotion: promotion,
            playerColor,
            challengeRating: currentPlayer.stats.challengeRating,
            moveHistorySan: sanHistoryBefore,
          });

          if (token !== sessionTokenRef.current || gameStateRef.current !== 'PLAYING') {
            return movesRef.current;
          }

          const latestPlayer = getActivePlayerProfile(storeRef.current);
          const playerEvalCp =
            playerColor === 'w' ? analysis.evalAfterWhite : -analysis.evalAfterWhite;
          const { totalPieces } = computeMaterialSummary(fenAfter);

          const { nextProfile, ratingDelta, rollbackSnapshot } = applyRealTimeMoveAdaptation(
            latestPlayer.stats,
            {
              quality: analysis.quality,
              cpl: analysis.cpl,
              playerEvalCp,
              moveNumber,
              remainingPiecesCount: totalPieces,
              fenBefore,
              playerColor,
              playedSan: applied.san,
              bestMoveSan: analysis.bestMoveSan,
              bestMoveFrom: analysis.bestMoveFrom,
              bestMoveTo: analysis.bestMoveTo,
              coachTip: analysis.coachTip,
              prevPeakInGameRating: peakInGameRef.current,
              prevSparklineLength: sparklineLenRef.current,
            }
          );

          const updatedPeak = Math.max(peakInGameRef.current, nextProfile.challengeRating);
          peakInGameRef.current = updatedPeak;
          setPeakInGameRating(updatedPeak);

          setProfilesStore((prev) => {
            const nextStore = updateProfileInStore(prev, latestPlayer.id, (p) => ({
              ...p,
              lastPlayedAt: Date.now(),
              stats: nextProfile,
            }));
            storeRef.current = nextStore;
            return nextStore;
          });

          sparklineLenRef.current += 1;
          setSessionSparkline((prev) => [
            ...prev,
            {
              step: prev.length,
              rating: nextProfile.challengeRating,
              accuracy: nextProfile.rollingAccuracy,
              label: `M${moveNumber}`,
            },
          ]);

          const updatedList = movesRef.current.map((m) =>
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
                  rollbackSnapshot,
                }
              : m
          );
          movesRef.current = updatedList;
          setMoves(updatedList);
          return updatedList;
        } catch {
          return movesRef.current;
        } finally {
          if (pendingAnalysisRef.current === analysisPromise) {
            pendingAnalysisRef.current = null;
          }
        }
      };

      const analysisPromise = analyzeAndApply();
      pendingAnalysisRef.current = analysisPromise;

      // If the player's move already ended the game (checkmate/stalemate/draw),
      // wait briefly for its deterministic analysis before finalizing summary stats.
      if (chess.isGameOver()) {
        const finalMoves = await analysisPromise;
        if (token !== sessionTokenRef.current) return;
        checkAndHandleTerminal(chess, finalMoves, playerColor);
        return;
      }

      // Launch move analysis & opponent reply concurrently across the worker pool
      triggerBotReply(
        fenAfter,
        movesWithPlayer,
        currentPlayer.stats.challengeRating,
        playerColor,
        token
      );
    },
    [gameState, isBotThinking, viewPly, fen, playerColor, checkAndHandleTerminal, triggerBotReply]
  );

  // Profile management & entry flow handlers
  const handleCreateProfile = useCallback(
    (name: string, accentColor?: string, startingColor: PieceColor = 'w') => {
      const nextStore = addNewPlayerProfile(storeRef.current, name, accentColor);
      storeRef.current = nextStore;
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
      storeRef.current = nextStore;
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
      storeRef.current = finalizedStore;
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
      storeRef.current = nextStore;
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
    storeRef.current = nextStore;
    setProfilesStore(nextStore);
    const resetPlayer = getActivePlayerProfile(nextStore);
    const freshBoard = buildFreshBoardState(resetPlayer, 'w');
    setActiveTab('play');
    loadBoardIntoView(freshBoard, resetPlayer);
  }, [loadBoardIntoView]);

  const handleRecordDrillResult = useCallback((drillId: string, grade: Sm2Grade) => {
    setProfilesStore((prev) => {
      const targetId = prev.activeProfileId;
      return updateProfileInStore(prev, targetId, (p) => ({
        ...p,
        lastPlayedAt: Date.now(),
        stats: applyDrillOutcomeToProfile(p.stats, drillId, grade),
      }));
    });
  }, []);

  const handleRestoreProfilesJson = useCallback(
    (
      rawJson: string,
      mode: 'merge' | 'replace' = 'merge',
      onCollision: MergeCollisionPolicy = 'keep_current'
    ): { ok: boolean; error?: string } => {
      const res = importProfilesStoreFromJson(rawJson, {
        currentStore: storeRef.current,
        mode,
        onCollision,
        backupCurrent: true,
      });
      if (!res.ok || !res.store) {
        return { ok: false, error: res.error ?? 'Backup restore failed.' };
      }
      storeRef.current = res.store;
      setProfilesStore(res.store);
      setPreImportSnapshots(getPreImportSnapshots());
      setStorageError(null);
      setConfirmingBackupRestore(null);
      const restoredPlayer = getActivePlayerProfile(res.store);
      const boardToLoad = restoredPlayer.activeGame ?? buildFreshBoardState(restoredPlayer, 'w');
      loadBoardIntoView(boardToLoad, restoredPlayer);
      return { ok: true };
    },
    [loadBoardIntoView]
  );

  const handleUndoImport = useCallback(
    (snapshotId?: string): { ok: boolean; error?: string } => {
      const res = restorePreImportSnapshot(snapshotId);
      if (!res.ok || !res.store) {
        return { ok: false, error: res.error ?? 'Could not restore snapshot.' };
      }
      storeRef.current = res.store;
      setProfilesStore(res.store);
      setPreImportSnapshots(getPreImportSnapshots());
      setStorageError(null);
      const restoredPlayer = getActivePlayerProfile(res.store);
      const boardToLoad = restoredPlayer.activeGame ?? buildFreshBoardState(restoredPlayer, 'w');
      loadBoardIntoView(boardToLoad, restoredPlayer);
      return { ok: true };
    },
    [loadBoardIntoView]
  );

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

    engineClient.cancelPending();
    sessionTokenRef.current += 1;
    setIsBotThinking(false);
    setBotError(null);

    const targetRecord = moves[lastPlayerIdx];
    const trimmedMoves = moves.slice(0, lastPlayerIdx);
    const restoredFen = targetRecord.fenBefore;

    if (targetRecord.rollbackSnapshot) {
      const snap = targetRecord.rollbackSnapshot;
      const currentPlayer = getActivePlayerProfile(storeRef.current);
      const revertedStats = revertRealTimeMoveAdaptation(currentPlayer.stats, snap);
      peakInGameRef.current = snap.prevPeakInGameRating;
      sparklineLenRef.current = snap.prevSparklineLength;
      setPeakInGameRating(snap.prevPeakInGameRating);
      setSessionSparkline((prev) => prev.slice(0, snap.prevSparklineLength));
      setProfilesStore((prev) => {
        const next = updateProfileInStore(prev, currentPlayer.id, (p) => ({
          ...p,
          stats: revertedStats,
        }));
        storeRef.current = next;
        return next;
      });
    }

    movesRef.current = trimmedMoves;
    setMoves(trimmedMoves);
    setFen(restoredFen);
    setViewPly(null);
    setInspectedArrow(null);
  }, [gameState, moves]);

  const handleRetryBotMove = useCallback(() => {
    if (gameState !== 'PLAYING' || isBotThinking) return;
    let chess: Chess;
    try {
      chess = new Chess(fen);
    } catch {
      return;
    }
    if (chess.isGameOver() || chess.turn() === playerColor) return;
    const currentPlayer = getActivePlayerProfile(storeRef.current);
    setBotError(null);
    triggerBotReply(
      fen,
      movesRef.current,
      currentPlayer.stats.challengeRating,
      playerColor,
      sessionTokenRef.current
    );
  }, [gameState, isBotThinking, fen, playerColor, triggerBotReply]);

  const handleToggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    soundEngine.setMuted(next);
  };

  const handleResign = () => {
    if (gameState !== 'PLAYING') return;
    engineClient.cancelPending();
    sessionTokenRef.current += 1;
    setBotError(null);
    finishGame('loss', 'Resignation', moves, playerColor);
  };

  // Keyboard shortcuts for reviewing moves & flipping board
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeTab !== 'play' || entryHistory.length > 0 || showSummaryModal) return;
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
  }, [activeTab, entryHistory.length, showSummaryModal, moves.length, viewPly]);

  // Derived display state
  const displayedFen = useMemo(() => {
    if (viewPly === null) return fen;
    if (viewPly === 0) return STANDARD_START_FEN;
    return moves[viewPly - 1]?.fenAfter ?? fen;
  }, [viewPly, fen, moves]);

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
  const liveTurn = useMemo(() => {
    try {
      return new Chess(fen).turn() as PieceColor;
    } catch {
      return playerColor;
    }
  }, [fen, playerColor]);

  const inGameDelta = profile.challengeRating - gameStartRating;
  const careerClimbTotal = profile.careerRating - profile.startingRating;
  const stageLabel = getChallengeStageLabel(profile.challengeRating);
  const dueDrillsCount = useMemo(() => getDueDrills(profile.reviewQueue).length, [profile.reviewQueue]);
  const topColor: PieceColor = orientation === 'w' ? 'b' : 'w';
  const bottomColor: PieceColor = orientation;
  const isPlayerOnBottom = bottomColor === playerColor;

  const latestPlayerMove = useMemo(() => {
    for (let i = moves.length - 1; i >= 0; i--) {
      if (moves[i].isPlayerMove) return moves[i];
    }
    return null;
  }, [moves]);

  const canRetry =
    gameState === 'PLAYING' &&
    !isBotThinking &&
    latestPlayerMove !== null &&
    (typeof latestPlayerMove.cpl !== 'number' || Boolean(latestPlayerMove.rollbackSnapshot));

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

  const handleStepPrevious = () => {
    if (moves.length === 0) return;
    setInspectedArrow(null);
    setViewPly((prev) => (prev === null ? Math.max(0, moves.length - 1) : Math.max(0, prev - 1)));
  };

  const handleStepNext = () => {
    if (viewPly === null) return;
    setInspectedArrow(null);
    setViewPly((prev) => (prev === null || prev + 1 >= moves.length ? null : prev + 1));
  };

  const handleSelectPly = (ply: number | null) => {
    setInspectedArrow(null);
    setViewPly(ply);
  };

  return (
    <div className="min-h-screen bg-[#0F141C] text-[#E2E8F0] flex flex-col">
      <AppHeader
        activeTab={activeTab}
        dueDrillsCount={dueDrillsCount}
        onSelectTab={setActiveTab}
        onOpenNewGame={() => setEntryHistory(['select_profile'])}
      />

      {/* Main Content Workspace */}
      <main className="flex-1">
        {activeTab === 'drills' && (
          <PracticeDrillView
            player={activePlayer}
            boardMode={boardMode}
            onChangeBoardMode={(mode) => {
              setBoardMode(mode);
              if (mode === '3d') setReset3DCameraTick((t) => t + 1);
            }}
            onRecordDrillResult={handleRecordDrillResult}
            onReturnToBoard={() => setActiveTab('play')}
          />
        )}

        {activeTab === 'profiles' && (
          <ProfilesView
            profiles={profilesStore.profiles}
            activeProfileId={profilesStore.activeProfileId}
            preImportSnapshots={preImportSnapshots}
            onCreateProfile={handleCreateProfile}
            onSelectProfile={handleSelectProfile}
            onRenameProfile={handleRenameProfile}
            onDeleteProfile={handleDeleteProfile}
            onImportBackup={handleRestoreProfilesJson}
            onUndoImport={handleUndoImport}
            onReturnToBoard={() => setActiveTab('play')}
          />
        )}

        {activeTab === 'progress' && (
          <ProgressView
            player={activePlayer}
            onResetProfile={handleResetActiveProfile}
            onOpenProfiles={() => setActiveTab('profiles')}
            onOpenDrills={() => setActiveTab('drills')}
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
              <div className="lg:col-span-7 xl:col-span-7 flex flex-col max-w-[680px] lg:max-w-[clamp(360px,calc(100vh-250px),680px)] w-full mx-auto lg:mx-0">
                <PlayerStrip
                  sideColor={topColor}
                  isOpponent={isPlayerOnBottom}
                  playerName={activePlayer.name}
                  challengeRating={profile.challengeRating}
                  stageLabel={stageLabel}
                  rollingAccuracy={profile.rollingAccuracy}
                  totalGamesPlayed={profile.totalGamesPlayed}
                  material={material}
                  isActiveTurn={gameState === 'PLAYING' && viewPly === null && liveTurn === topColor}
                  isBotThinking={isBotThinking}
                  onOpenProfiles={() => setActiveTab('profiles')}
                />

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
                    viewMode={boardMode}
                    resetCameraTick={reset3DCameraTick}
                    onMove={handlePlayerMove}
                  />
                </div>

                <PlayerStrip
                  sideColor={bottomColor}
                  isOpponent={!isPlayerOnBottom}
                  playerName={activePlayer.name}
                  challengeRating={profile.challengeRating}
                  stageLabel={stageLabel}
                  rollingAccuracy={profile.rollingAccuracy}
                  totalGamesPlayed={profile.totalGamesPlayed}
                  material={material}
                  isActiveTurn={
                    gameState === 'PLAYING' && viewPly === null && liveTurn === bottomColor
                  }
                  isBotThinking={isBotThinking}
                  onOpenProfiles={() => setActiveTab('profiles')}
                />

                {/* Functional Board Controls Bar */}
                <div className="mt-2 pt-3 border-t border-slate-300/10 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <button
                      type="button"
                      onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#CBD5E1] hover:text-[#F8FAFC] hover:bg-white/5 rounded-lg transition-colors whitespace-nowrap"
                      title="Flip board (F)"
                    >
                      <FlipVertical2 className="w-3.5 h-3.5" />
                      Flip
                    </button>

                    <button
                      type="button"
                      onClick={handleRetryLastMove}
                      disabled={!canRetry}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#CBD5E1] hover:text-[#F8FAFC] hover:bg-white/5 rounded-lg transition-colors disabled:opacity-35 disabled:pointer-events-none whitespace-nowrap"
                      title="Step back to retry your last move"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Retry Move
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleMute}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#CBD5E1] hover:text-[#F8FAFC] hover:bg-white/5 rounded-lg transition-colors whitespace-nowrap"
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

                  <div className="flex flex-wrap items-center gap-2">
                    <div
                      className="flex items-center gap-0.5 p-0.5 bg-[#171E29] border border-slate-300/12 rounded-lg"
                      role="group"
                      aria-label="Board rendering mode"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setBoardMode('3d');
                          setReset3DCameraTick((t) => t + 1);
                        }}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          boardMode === '3d'
                            ? 'bg-[#F59E0B] text-[#0B0F17]'
                            : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                        }`}
                        title="Switch to 3D Classic board or reset 3D camera"
                      >
                        3D Classic
                      </button>
                      <button
                        type="button"
                        onClick={() => setBoardMode('2d')}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          boardMode === '2d'
                            ? 'bg-[#F59E0B] text-[#0B0F17]'
                            : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                        }`}
                        title="Switch to classic 2D board"
                      >
                        2D Classic
                      </button>
                    </div>
                    {moves.length === 0 && gameState === 'PLAYING' && (
                      <div className="flex items-center gap-1 p-0.5 bg-[#171E29] border border-slate-300/12 rounded-lg">
                        <button
                          type="button"
                          onClick={() => startNewGame('w')}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                            playerColor === 'w'
                              ? 'bg-[#EEF2F6] text-[#0F172A]'
                              : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                          }`}
                        >
                          White
                        </button>
                        <button
                          type="button"
                          onClick={() => startNewGame('b')}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                            playerColor === 'b'
                              ? 'bg-[#EEF2F6] text-[#0F172A]'
                              : 'text-[#94A3B8] hover:text-[#F8FAFC]'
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
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#94A3B8] hover:text-[#EF4444] rounded-lg transition-colors whitespace-nowrap"
                        >
                          <Flag className="w-3.5 h-3.5" />
                          Resign
                        </button>
                      ) : (
                        <div className="flex items-center gap-1.5 text-xs">
                          <button
                            type="button"
                            onClick={handleResign}
                            className="px-2.5 py-1.5 bg-[#EF4444] text-[#0B0F17] font-semibold rounded-md hover:bg-[#F87171] transition-colors whitespace-nowrap"
                          >
                            Confirm Resign
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmingResign(false)}
                            className="px-2.5 py-1.5 text-[#94A3B8] hover:text-[#E2E8F0] whitespace-nowrap"
                          >
                            Cancel
                          </button>
                        </div>
                      ))}

                    {gameState === 'GAME_OVER' && lastCompletedSummary && (
                      <button
                        type="button"
                        onClick={() => setShowSummaryModal(true)}
                        className="px-3.5 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#F59E0B] rounded-lg hover:bg-[#FBBF24] transition-colors whitespace-nowrap"
                      >
                        View Match Summary
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <GameInspectorAside
                activePlayer={activePlayer}
                profilesCount={profilesStore.profiles.length}
                inGameDelta={inGameDelta}
                careerClimbTotal={careerClimbTotal}
                dueDrillsCount={dueDrillsCount}
                sessionSparkline={sessionSparkline}
                moves={moves}
                viewPly={viewPly}
                activeCoachedMove={activeCoachedMove}
                inspectedArrowPly={inspectedArrow?.ply ?? null}
                canRetry={canRetry}
                botError={botError}
                onRetryBotMove={handleRetryBotMove}
                onOpenProfiles={() => setActiveTab('profiles')}
                onOpenDrills={() => setActiveTab('drills')}
                onToggleBetterArrow={handleToggleBetterArrow}
                onRetryLastMove={handleRetryLastMove}
                onStepPrevious={handleStepPrevious}
                onStepNext={handleStepNext}
                onSelectPly={handleSelectPly}
              />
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
      {hasStorageBackup && !storageError && (
        <div
          role="status"
          className="fixed bottom-4 right-4 z-50 max-w-md rounded-lg bg-[#171E29] border border-[#F59E0B]/45 px-3.5 py-2.5 text-xs text-[#FDE68A] shadow-[0_12px_30px_rgba(3,7,18,0.55)] space-y-2"
        >
          {!confirmingBackupRestore ? (
            <div className="flex items-center justify-between gap-3">
              <span>Previous profile data could not be parsed and was backed up locally.</span>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const raw = getCorruptBackupRaw();
                    if (!raw) return;
                    const preview = previewProfilesImportFromJson(raw, storeRef.current);
                    if (!preview.ok) {
                      setStorageError(preview.error ?? 'Could not parse backup automatically.');
                      return;
                    }
                    setConfirmingBackupRestore({ raw, preview });
                  }}
                  className="text-[#10B981] hover:text-[#34D399] font-semibold"
                >
                  Restore
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const raw = getCorruptBackupRaw();
                    if (!raw) return;
                    const blob = new Blob([raw], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'simple-chess-backup.json';
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="text-[#F59E0B] hover:text-[#FBBF24] font-semibold"
                >
                  Download
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearCorruptBackup();
                    setConfirmingBackupRestore(null);
                    setHasStorageBackup(false);
                  }}
                  className="text-[#CBD5E1] hover:text-white font-semibold"
                >
                  Dismiss
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-[#F8FAFC] leading-relaxed">
                Restore {confirmingBackupRestore.preview.profilesCount}{' '}
                {confirmingBackupRestore.preview.profilesCount === 1 ? 'profile' : 'profiles'} (
                {confirmingBackupRestore.preview.profileNames.join(', ')})? Current profiles are
                saved to a restorable pre-import snapshot, and this raw backup remains until
                dismissed.
              </p>
              {confirmingBackupRestore.preview.conflicts.length > 0 && (
                <p className="text-[11px] text-[#7DD3FC]">
                  Matching IDs:{' '}
                  {confirmingBackupRestore.preview.conflicts
                    .map((c) => `${c.name} (${c.currentGames} vs ${c.backupGames} games)`)
                    .join(', ')}
                </p>
              )}
              {confirmingBackupRestore.preview.warnings.length > 0 && (
                <p className="text-[11px] text-[#FDE68A]">
                  Repaired: {confirmingBackupRestore.preview.warnings.join(' ')}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const res = handleRestoreProfilesJson(
                      confirmingBackupRestore.raw,
                      'merge',
                      'keep_current'
                    );
                    if (!res.ok) {
                      setStorageError(res.error ?? 'Could not restore backup automatically.');
                    }
                  }}
                  className="px-2.5 py-1 bg-[#10B981] text-[#0B0F17] font-semibold rounded hover:bg-[#34D399]"
                >
                  Merge (Keep Current)
                </button>
                {confirmingBackupRestore.preview.conflicts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const res = handleRestoreProfilesJson(
                        confirmingBackupRestore.raw,
                        'merge',
                        'prefer_backup'
                      );
                      if (!res.ok) {
                        setStorageError(res.error ?? 'Could not restore backup automatically.');
                      }
                    }}
                    className="px-2.5 py-1 bg-[#38BDF8] text-[#0B0F17] font-semibold rounded hover:bg-[#7DD3FC]"
                  >
                    Merge (Backup Wins)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const res = handleRestoreProfilesJson(confirmingBackupRestore.raw, 'replace');
                    if (!res.ok) {
                      setStorageError(res.error ?? 'Could not restore backup automatically.');
                    }
                  }}
                  className="px-2.5 py-1 bg-[#F59E0B] text-[#0B0F17] font-semibold rounded hover:bg-[#FBBF24]"
                >
                  Replace All
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingBackupRestore(null)}
                  className="text-[#CBD5E1] hover:text-white"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {storageError && (
        <div
          role="status"
          className="fixed bottom-4 right-4 z-50 max-w-sm rounded-lg bg-[#171E29] border border-[#EF4444]/45 px-3.5 py-2.5 text-xs text-[#FCA5A5] shadow-[0_12px_30px_rgba(3,7,18,0.55)] flex items-center justify-between gap-3"
        >
          <span>{storageError}</span>
          <button
            type="button"
            onClick={() => setStorageError(null)}
            className="text-[#E2E8F0] hover:text-white font-semibold shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}
      {/* Offline Mode Indicator */}
      <OfflineIndicator />
    </div>
  );
}
