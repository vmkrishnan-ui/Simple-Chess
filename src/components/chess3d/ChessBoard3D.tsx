import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chess, Square } from 'chess.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { PieceColor, PieceType } from '../../types/chess';
import { PromotionModal } from '../PromotionModal';
import {
  buildChessBoard3D,
  FILES,
  LAYER_PIECE_PICK,
  LAYER_SQUARE_PROXY,
  RANKS_DESC,
  squareToWorldXZ,
} from './boardBuilder';
import { createPieceAssetFactory } from './pieceGeometries';

export interface ChessBoard3DProps {
  fen: string;
  orientation: PieceColor;
  interactive: boolean;
  playerColor: PieceColor;
  lastMove?: { from: string; to: string } | null;
  coachArrow?: { from: string; to: string } | null;
  resetCameraTick?: number;
  onMove: (from: string, to: string, promotion?: PieceType) => void;
}

interface ActiveFlight {
  fromX: number;
  fromZ: number;
  fromY: number;
  toX: number;
  toZ: number;
  arcHeight: number;
  leanAngle: number;
  elapsed: number;
  duration: number;
  isCaptureLanding: boolean;
  targetSquare: string;
}

interface LivePiece3D {
  square: string;
  type: PieceType;
  color: PieceColor;
  group: THREE.Group;
  flight: ActiveFlight | null;
  dragPos: THREE.Vector3 | null;
}

interface CapturedExitAnim {
  group: THREE.Group;
  clonedMaterials: THREE.Material[];
  vx: number;
  vz: number;
  spinZ: number;
  elapsed: number;
  delay: number;
  duration: number;
}

const BASE_FOV_DEG = 38;
const CLASSIC_CAMERA = { radius: 18.2, polarDeg: 45 };

function getClassicCameraSpherical(orientation: PieceColor) {
  const phi = THREE.MathUtils.degToRad(CLASSIC_CAMERA.polarDeg);
  // In Three.js spherical coordinates: x = r*sin(phi)*sin(theta), z = r*sin(phi)*cos(theta)
  // theta = 0 puts camera at +Z (White's side); theta = PI puts camera at -Z (Black's side)
  const theta = orientation === 'w' ? 0 : Math.PI;
  return { radius: CLASSIC_CAMERA.radius, phi, theta };
}

function setPiecePickLayerRecursive(obj: THREE.Object3D, square: string) {
  obj.userData.square = square;
  obj.traverse((child) => {
    child.userData.square = square;
    child.layers.enable(LAYER_PIECE_PICK);
  });
}

function cloneMaterialsForFade(group: THREE.Group): THREE.Material[] {
  const cloned: THREE.Material[] = [];
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      if (Array.isArray(child.material)) {
        const nextArr = child.material.map((m) => {
          const copy = m.clone();
          copy.transparent = true;
          copy.opacity = 1;
          cloned.push(copy);
          return copy;
        });
        child.material = nextArr;
      } else if (child.material) {
        const copy = child.material.clone();
        copy.transparent = true;
        copy.opacity = 1;
        cloned.push(copy);
        child.material = copy;
      }
      child.castShadow = false;
    }
  });
  return cloned;
}

function easeOutQuint(t: number): number {
  return 1 - Math.pow(1 - t, 5);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export const ChessBoard3D: React.FC<ChessBoard3DProps> = ({
  fen,
  orientation,
  interactive,
  playerColor,
  lastMove,
  coachArrow,
  resetCameraTick = 0,
  onMove,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{
    from: Square;
    to: Square;
  } | null>(null);

  const chess = useMemo(() => new Chess(fen), [fen]);
  const board = useMemo(() => chess.board(), [chess]);
  const turn = chess.turn() as PieceColor;

  const pieceBySquare = useMemo(() => {
    const map = new Map<string, { type: PieceType; color: PieceColor }>();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const cell = board[r][c];
        if (!cell) continue;
        map.set(`${FILES[c]}${RANKS_DESC[r]}`, {
          type: cell.type as PieceType,
          color: cell.color as PieceColor,
        });
      }
    }
    return map;
  }, [board]);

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
    for (const [sq, p] of pieceBySquare.entries()) {
      if (p.type === 'k' && p.color === turn) {
        return sq;
      }
    }
    return null;
  }, [chess, pieceBySquare, turn]);

  // Clear selection and stale promotion dialogs whenever interactivity turns off
  useEffect(() => {
    if (!interactive) {
      setSelectedSquare(null);
      setPendingPromotion(null);
    }
  }, [interactive]);

  // Mutable refs bridged into the WebGL loop without recreating the renderer
  const latestRef = useRef({
    fen,
    chessInstance: chess,
    turn,
    pieceBySquare,
    orientation,
    interactive,
    playerColor,
    lastMove: lastMove ?? null,
    coachArrow: coachArrow ?? null,
    selectedSquare,
    legalDestinations,
    checkedKingSquare,
    onMove,
  });
  latestRef.current = {
    fen,
    chessInstance: chess,
    turn,
    pieceBySquare,
    orientation,
    interactive,
    playerColor,
    lastMove: lastMove ?? null,
    coachArrow: coachArrow ?? null,
    selectedSquare,
    legalDestinations,
    checkedKingSquare,
    onMove,
  };

  const droppedMoveRef = useRef<{ from: string; to: string; dropPos: THREE.Vector3 } | null>(null);
  const hoveredSquareRef = useRef<string | null>(null);
  const syncBoardToFenRef = useRef<((nextFen: string, prevFen: string | null) => void) | null>(null);
  const cameraGoalRef = useRef<{
    active: boolean;
    radius: number;
    phi: number;
    theta: number;
  }>({
    active: false,
    ...getClassicCameraSpherical(orientation),
  });

  // Trigger smooth camera arc back to classic framing when orientation flips or 3D Classic is re-selected
  const isFirstCameraSyncRef = useRef(true);
  useEffect(() => {
    const goal = getClassicCameraSpherical(orientation);
    if (isFirstCameraSyncRef.current) {
      isFirstCameraSyncRef.current = false;
      cameraGoalRef.current = { active: false, ...goal };
      return;
    }
    cameraGoalRef.current = {
      active: true,
      ...goal,
    };
  }, [orientation, resetCameraTick]);

  // Trigger 3D piece reconciliation & move animations when FEN changes
  const prevFenRef = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevFenRef.current;
    prevFenRef.current = fen;
    setSelectedSquare(null);
    setPendingPromotion(null);
    if (syncBoardToFenRef.current) {
      syncBoardToFenRef.current(fen, prev);
    }
  }, [fen]);

  // Core Three.js scene lifecycle (runs once per mount)
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglError('3D WebGL view is unavailable in this browser context.');
      return;
    }

    const gl = renderer.getContext();
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererString = debugInfo
      ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || '')
      : '';
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(
      rendererString
    );

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = isSoftwareGl ? THREE.BasicShadowMap : THREE.PCFShadowMap;

    const initialW = Math.max(container.clientWidth, 240);
    const initialH = Math.max(container.clientHeight, 240);
    renderer.setSize(initialW, initialH, false);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0F141C');
    scene.fog = new THREE.FogExp2('#0F141C', 0.006);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.72;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const computeEffectiveFov = (aspect: number) => {
      if (aspect >= 1) return BASE_FOV_DEG;
      const halfRad = THREE.MathUtils.degToRad(BASE_FOV_DEG / 2);
      return THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(halfRad) / Math.max(aspect, 0.5)));
    };

    const initialAspect = initialW / initialH;
    const camera = new THREE.PerspectiveCamera(
      computeEffectiveFov(initialAspect),
      initialAspect,
      0.1,
      90
    );
    const initSpherical = getClassicCameraSpherical(latestRef.current.orientation);
    const tempSpherical = new THREE.Spherical(
      initSpherical.radius,
      initSpherical.phi,
      initSpherical.theta
    );
    camera.position.setFromSpherical(tempSpherical);
    camera.lookAt(0, 0.12, 0);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.12, 0);
    controls.enablePan = false;
    controls.enableZoom = true;
    controls.minDistance = 10.5;
    controls.maxDistance = 26.0;
    controls.minPolarAngle = 0.14;
    controls.maxPolarAngle = Math.PI * 0.43;
    controls.rotateSpeed = 0.72;
    controls.zoomSpeed = 0.85;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.update();

    const onControlStart = () => {
      cameraGoalRef.current.active = false;
    };
    controls.addEventListener('start', onControlStart);

    // 3-Point Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight('#DCE7F5', '#1F2937', 0.65);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#FFF5E4', 2.15);
    keyLight.position.set(5.5, 10.5, 6.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.setScalar(isSoftwareGl ? 1024 : 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 26;
    keyLight.shadow.camera.left = -5.6;
    keyLight.shadow.camera.right = 5.6;
    keyLight.shadow.camera.top = 5.6;
    keyLight.shadow.camera.bottom = -5.6;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.02;
    keyLight.shadow.radius = 2;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#93C5FD', 0.82);
    rimLight.position.set(-6.5, 5.2, -7.2);
    scene.add(rimLight);

    // Build 3D Board & Piece Asset Factory
    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const board3D = buildChessBoard3D(maxAnisotropy);
    scene.add(board3D.root);

    const pieceFactory = createPieceAssetFactory();
    const piecesRoot = new THREE.Group();
    piecesRoot.name = 'chess-pieces-layer';
    scene.add(piecesRoot);

    const livePieces = new Map<string, LivePiece3D>();
    const exitingPieces: CapturedExitAnim[] = [];

    const spawnPieceAt = (sq: string, type: PieceType, color: PieceColor): LivePiece3D => {
      const group = pieceFactory.createPieceGroup(type, color);
      const { x, z } = squareToWorldXZ(sq);
      group.position.set(x, 0, z);
      setPiecePickLayerRecursive(group, sq);
      piecesRoot.add(group);
      const entry: LivePiece3D = {
        square: sq,
        type,
        color,
        group,
        flight: null,
        dragPos: null,
      };
      livePieces.set(sq, entry);
      return entry;
    };

    const removePieceCleanly = (entry: LivePiece3D) => {
      piecesRoot.remove(entry.group);
      livePieces.delete(entry.square);
    };

    const queueCapturedExit = (
      capturedEntry: LivePiece3D,
      fromSq: string,
      toSq: string,
      delay: number
    ) => {
      livePieces.delete(capturedEntry.square);
      const fromXZ = squareToWorldXZ(fromSq);
      const toXZ = squareToWorldXZ(toSq);
      const dirX = toXZ.x - fromXZ.x;
      const dirZ = toXZ.z - fromXZ.z;
      const len = Math.hypot(dirX, dirZ) || 1;
      const nx = dirX / len;
      const nz = dirZ / len;
      // Knock captured piece outward along impact direction with slight lateral scatter
      const vx = nx * 1.45 - nz * 0.55;
      const vz = nz * 1.45 + nx * 0.55;
      const clonedMaterials = cloneMaterialsForFade(capturedEntry.group);

      exitingPieces.push({
        group: capturedEntry.group,
        clonedMaterials,
        vx,
        vz,
        spinZ: (nx >= 0 ? -1 : 1) * 0.42,
        elapsed: 0,
        delay: prefersReducedMotion ? 0 : delay,
        duration: prefersReducedMotion ? 0.01 : 0.28,
      });
    };

    const rebuildAllFromFen = (targetFen: string) => {
      livePieces.forEach((p) => piecesRoot.remove(p.group));
      livePieces.clear();
      const parsed = new Chess(targetFen);
      const grid = parsed.board();
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const cell = grid[r][c];
          if (!cell) continue;
          const sq = `${FILES[c]}${RANKS_DESC[r]}`;
          spawnPieceAt(sq, cell.type as PieceType, cell.color as PieceColor);
        }
      }
    };

    const syncBoardToFen = (nextFen: string, prevFen: string | null) => {
      const lm = latestRef.current.lastMove;
      if (!prevFen || !lm || prevFen === nextFen) {
        rebuildAllFromFen(nextFen);
        return;
      }

      // Check if previous board + lastMove matches a direct single-move transition
      try {
        const prevChess = new Chess(prevFen);
        const nextChess = new Chess(nextFen);
        const movedFrom = prevChess.get(lm.from as Square);
        const landed = nextChess.get(lm.to as Square);
        const movingEntry = livePieces.get(lm.from);

        if (!movedFrom || !landed || !movingEntry) {
          rebuildAllFromFen(nextFen);
          return;
        }

        // Verify this isn't a multi-ply jump by comparing piece counts (allow max diff of 1 capture)
        const prevCount = prevChess
          .board()
          .flat()
          .filter(Boolean).length;
        const nextCount = nextChess
          .board()
          .flat()
          .filter(Boolean).length;
        if (Math.abs(prevCount - nextCount) > 1) {
          rebuildAllFromFen(nextFen);
          return;
        }

        const dropped = droppedMoveRef.current;
        const wasDraggedHere = Boolean(
          dropped && dropped.from === lm.from && dropped.to === lm.to
        );
        droppedMoveRef.current = null;

        const fromXZ = squareToWorldXZ(lm.from);
        const toXZ = squareToWorldXZ(lm.to);
        const dist = Math.hypot(toXZ.x - fromXZ.x, toXZ.z - fromXZ.z);

        // 1. Handle captured piece (direct or en passant)
        let isCaptureMove = false;
        const directCaptured = livePieces.get(lm.to);
        if (directCaptured && directCaptured !== movingEntry) {
          isCaptureMove = true;
          queueCapturedExit(
            directCaptured,
            lm.from,
            lm.to,
            wasDraggedHere ? 0 : 0.14
          );
        } else if (movedFrom.type === 'p' && lm.from[0] !== lm.to[0]) {
          const epSq = `${lm.to[0]}${lm.from[1]}`;
          const epCaptured = livePieces.get(epSq);
          if (epCaptured) {
            isCaptureMove = true;
            queueCapturedExit(epCaptured, lm.from, lm.to, wasDraggedHere ? 0 : 0.14);
          }
        }

        // 2. Move primary piece
        livePieces.delete(lm.from);
        if (movingEntry.type !== (landed.type as PieceType)) {
          // Pawn promotion: swap to promoted piece geometry smoothly
          piecesRoot.remove(movingEntry.group);
          const promotedGroup = pieceFactory.createPieceGroup(
            landed.type as PieceType,
            landed.color as PieceColor
          );
          promotedGroup.position.copy(movingEntry.group.position);
          movingEntry.group = promotedGroup;
          movingEntry.type = landed.type as PieceType;
          piecesRoot.add(promotedGroup);
        }

        movingEntry.square = lm.to;
        setPiecePickLayerRecursive(movingEntry.group, lm.to);
        livePieces.set(lm.to, movingEntry);

        if (wasDraggedHere && dropped) {
          movingEntry.flight = {
            fromX: dropped.dropPos.x,
            fromZ: dropped.dropPos.z,
            fromY: dropped.dropPos.y,
            toX: toXZ.x,
            toZ: toXZ.z,
            arcHeight: 0.05,
            leanAngle: 0,
            elapsed: 0,
            duration: prefersReducedMotion ? 0.01 : 0.14,
            isCaptureLanding: isCaptureMove,
            targetSquare: lm.to,
          };
        } else {
          const isKnight = movedFrom.type === 'n';
          const duration = prefersReducedMotion
            ? 0.01
            : isKnight
              ? 0.40
              : 0.28 + Math.min(0.12, dist * 0.018);
          const arcHeight = isKnight ? 1.18 : movedFrom.type === 'k' ? 0.24 : 0.22;
          const leanAngle = isKnight ? 0.18 : 0.09;

          movingEntry.flight = {
            fromX: movingEntry.group.position.x,
            fromZ: movingEntry.group.position.z,
            fromY: movingEntry.group.position.y,
            toX: toXZ.x,
            toZ: toXZ.z,
            arcHeight,
            leanAngle,
            elapsed: 0,
            duration,
            isCaptureLanding: isCaptureMove,
            targetSquare: lm.to,
          };
        }

        // 3. Handle castling rook hop simultaneously
        if (movedFrom.type === 'k') {
          const fromFile = FILES.indexOf(lm.from[0] as (typeof FILES)[number]);
          const toFile = FILES.indexOf(lm.to[0] as (typeof FILES)[number]);
          if (Math.abs(fromFile - toFile) === 2) {
            const rankChar = lm.from[1];
            const isKingside = toFile > fromFile;
            const rookFromSq = `${isKingside ? 'h' : 'a'}${rankChar}`;
            const rookToSq = `${isKingside ? 'f' : 'd'}${rankChar}`;
            const rookEntry = livePieces.get(rookFromSq);
            if (rookEntry) {
              const rookToXZ = squareToWorldXZ(rookToSq);
              livePieces.delete(rookFromSq);
              rookEntry.square = rookToSq;
              setPiecePickLayerRecursive(rookEntry.group, rookToSq);
              livePieces.set(rookToSq, rookEntry);
              rookEntry.flight = {
                fromX: rookEntry.group.position.x,
                fromZ: rookEntry.group.position.z,
                fromY: rookEntry.group.position.y,
                toX: rookToXZ.x,
                toZ: rookToXZ.z,
                arcHeight: 0.92,
                leanAngle: 0.12,
                elapsed: 0,
                duration: prefersReducedMotion ? 0.01 : 0.44,
                isCaptureLanding: false,
                targetSquare: rookToSq,
              };
            }
          }
        }

        // Verify all squares align with nextChess (safety check against any edge case)
        const nextGrid = nextChess.board();
        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 8; c++) {
            const cell = nextGrid[r][c];
            const sq = `${FILES[c]}${RANKS_DESC[r]}`;
            const existing = livePieces.get(sq);
            if (!cell && existing) {
              removePieceCleanly(existing);
            } else if (cell && (!existing || existing.type !== cell.type || existing.color !== cell.color)) {
              if (existing) removePieceCleanly(existing);
              spawnPieceAt(sq, cell.type as PieceType, cell.color as PieceColor);
            }
          }
        }
      } catch {
        rebuildAllFromFen(nextFen);
      }
    };

    syncBoardToFenRef.current = syncBoardToFen;
    rebuildAllFromFen(latestRef.current.fen);
    prevFenRef.current = latestRef.current.fen;

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Pre-allocated raycasting & math temporaries (zero GC churn per frame)
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.38);
    const dragHitPoint = new THREE.Vector3();
    const _spherical = new THREE.Spherical();
    const _camOffset = new THREE.Vector3();
    const _forwardVec = new THREE.Vector3();

    const updateNdcFromClient = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    };

    const pickSquare = (preferPieces: boolean): string | null => {
      raycaster.setFromCamera(pointerNdc, camera);
      if (preferPieces) {
        raycaster.layers.set(LAYER_PIECE_PICK);
        const pieceHits = raycaster.intersectObjects(piecesRoot.children, true);
        if (pieceHits.length > 0) {
          const sq = pieceHits[0].object.userData.square as string | undefined;
          if (sq) return sq;
        }
      }
      raycaster.layers.set(LAYER_SQUARE_PROXY);
      const tileHits = raycaster.intersectObjects(board3D.proxies, false);
      if (tileHits.length > 0) {
        const sq = tileHits[0].object.userData.square as string | undefined;
        if (sq) return sq;
      }
      return null;
    };

    const isMovablePlayerPiece = (sq: string): boolean => {
      const st = latestRef.current;
      if (!st.interactive || st.turn !== st.playerColor) return false;
      const p = st.pieceBySquare.get(sq);
      return Boolean(p && p.color === st.playerColor);
    };

    const attemptMove = (fromSq: string, toSq: string, viaDrag: boolean): boolean => {
      const st = latestRef.current;
      const candidates = st.chessInstance
        .moves({ square: fromSq as Square, verbose: true })
        .filter((m) => m.to === toSq);
      if (candidates.length === 0) return false;

      if (candidates.some((m) => m.promotion)) {
        setPendingPromotion({ from: fromSq as Square, to: toSq as Square });
        setSelectedSquare(null);
        return true;
      }

      if (viaDrag) {
        const pieceEntry = livePieces.get(fromSq);
        droppedMoveRef.current = {
          from: fromSq,
          to: toSq,
          dropPos: pieceEntry
            ? pieceEntry.group.position.clone()
            : new THREE.Vector3(squareToWorldXZ(toSq).x, 0.38, squareToWorldXZ(toSq).z),
        };
      } else {
        droppedMoveRef.current = null;
      }

      setSelectedSquare(null);
      st.onMove(fromSq, toSq);
      return true;
    };

    const pointerState = {
      down: false,
      pointerId: -1,
      startX: 0,
      startY: 0,
      downSq: null as string | null,
      canDragDownSq: false,
      draggingSq: null as string | null,
      movedFar: false,
    };

    const attachActiveWindowListeners = () => {
      window.addEventListener('pointermove', onWindowPointerMove);
      window.addEventListener('pointerup', finishPointer);
      window.addEventListener('pointercancel', finishPointer);
    };

    const detachActiveWindowListeners = () => {
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', finishPointer);
      window.removeEventListener('pointercancel', finishPointer);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      updateNdcFromClient(e.clientX, e.clientY);
      const hitSq = pickSquare(true);
      const canDrag = hitSq ? isMovablePlayerPiece(hitSq) : false;

      pointerState.down = true;
      pointerState.pointerId = e.pointerId;
      pointerState.startX = e.clientX;
      pointerState.startY = e.clientY;
      pointerState.downSq = hitSq;
      pointerState.canDragDownSq = canDrag;
      pointerState.draggingSq = null;
      pointerState.movedFar = false;

      if (canDrag) {
        // Lock OrbitControls when touching a movable piece so clicking/dragging pieces never spins the board
        controls.enabled = false;
      }
      attachActiveWindowListeners();
    };

    const onDomHoverMove = (e: PointerEvent) => {
      if (pointerState.down) return;
      updateNdcFromClient(e.clientX, e.clientY);
      const hoverSq = pickSquare(true);
      hoveredSquareRef.current = hoverSq;
      if (hoverSq && isMovablePlayerPiece(hoverSq)) {
        renderer.domElement.style.cursor = 'grab';
      } else if (hoverSq && latestRef.current.legalDestinations.has(hoverSq)) {
        renderer.domElement.style.cursor = 'pointer';
      } else {
        renderer.domElement.style.cursor = 'default';
      }
    };

    const onDomPointerLeave = () => {
      if (!pointerState.down) {
        hoveredSquareRef.current = null;
        renderer.domElement.style.cursor = 'default';
      }
    };

    const onWindowPointerMove = (e: PointerEvent) => {
      if (!pointerState.down) return;
      updateNdcFromClient(e.clientX, e.clientY);

      if (pointerState.canDragDownSq && pointerState.downSq) {
        const distPx = Math.hypot(
          e.clientX - pointerState.startX,
          e.clientY - pointerState.startY
        );
        if (!pointerState.draggingSq && distPx >= 6) {
          pointerState.movedFar = true;
          pointerState.draggingSq = pointerState.downSq;
          setSelectedSquare(pointerState.downSq as Square);
          renderer.domElement.style.cursor = 'grabbing';
        }

        if (pointerState.draggingSq) {
          raycaster.setFromCamera(pointerNdc, camera);
          if (raycaster.ray.intersectPlane(dragPlane, dragHitPoint)) {
            const entry = livePieces.get(pointerState.draggingSq);
            if (entry) {
              entry.dragPos = entry.dragPos ?? new THREE.Vector3();
              entry.dragPos.set(
                THREE.MathUtils.clamp(dragHitPoint.x, -4.1, 4.1),
                0.42,
                THREE.MathUtils.clamp(dragHitPoint.z, -4.1, 4.1)
              );
            }
          }
          hoveredSquareRef.current = pickSquare(false);
        }
      } else {
        const distPx = Math.hypot(
          e.clientX - pointerState.startX,
          e.clientY - pointerState.startY
        );
        if (distPx >= 6) pointerState.movedFar = true;
      }
    };

    const finishPointer = (e: PointerEvent) => {
      if (!pointerState.down) return;
      detachActiveWindowListeners();
      controls.enabled = true;

      if (pointerState.draggingSq) {
        const dragFrom = pointerState.draggingSq;
        const entry = livePieces.get(dragFrom);
        if (entry) entry.dragPos = null;

        updateNdcFromClient(e.clientX, e.clientY);
        const dropSq = pickSquare(false);
        const isLegal = Boolean(dropSq && latestRef.current.legalDestinations.has(dropSq));

        if (dropSq && dropSq !== dragFrom && isLegal) {
          attemptMove(dragFrom, dropSq, true);
        }
        pointerState.draggingSq = null;
      } else if (!pointerState.movedFar) {
        // Quick click / tap
        updateNdcFromClient(e.clientX, e.clientY);
        const tapSq = pickSquare(true) ?? pointerState.downSq;
        const st = latestRef.current;

        if (st.interactive && tapSq) {
          const sq = tapSq as Square;
          if (st.selectedSquare === sq) {
            setSelectedSquare(null);
          } else if (st.selectedSquare && st.legalDestinations.has(sq)) {
            attemptMove(st.selectedSquare, sq, false);
          } else if (isMovablePlayerPiece(sq)) {
            setSelectedSquare(sq);
          } else {
            setSelectedSquare(null);
          }
        }
      }

      pointerState.down = false;
      pointerState.downSq = null;
      pointerState.canDragDownSq = false;
      pointerState.movedFar = false;
      renderer.domElement.style.cursor = 'default';
    };

    const domEl = renderer.domElement;
    domEl.addEventListener('pointerdown', onPointerDown);
    domEl.addEventListener('pointermove', onDomHoverMove);
    domEl.addEventListener('pointerleave', onDomPointerLeave);

    // WebGL Context Loss safety
    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setWebglError('3D graphics context paused. Restoring view...');
    };
    const onContextRestored = () => {
      setWebglError(null);
    };
    domEl.addEventListener('webglcontextlost', onContextLost);
    domEl.addEventListener('webglcontextrestored', onContextRestored);

    // ResizeObserver for crisp responsive aspect without overflow
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(Math.floor(entry.contentRect.width), 240);
        const h = Math.max(Math.floor(entry.contentRect.height), 240);
        const aspect = w / h;
        camera.aspect = aspect;
        camera.fov = computeEffectiveFov(aspect);
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      }
    });
    resizeObserver.observe(container);

    // Animation Loop
    let rafId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let elapsedTotal = 0;

    const animate = (now: number) => {
      if (disposed) return;
      rafId = requestAnimationFrame(animate);

      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(rawDt, 0.05);
      elapsedTotal += dt;

      const st = latestRef.current;

      // 1. Smooth Camera Preset / Flip Orbit
      const goal = cameraGoalRef.current;
      if (goal.active) {
        _camOffset.copy(camera.position).sub(controls.target);
        _spherical.setFromVector3(_camOffset);

        let dTheta = goal.theta - _spherical.theta;
        while (dTheta > Math.PI) dTheta -= Math.PI * 2;
        while (dTheta < -Math.PI) dTheta += Math.PI * 2;

        const speed = prefersReducedMotion ? 1 : Math.min(1, dt * 8.5);
        _spherical.theta += dTheta * speed;
        _spherical.phi += (goal.phi - _spherical.phi) * speed;
        _spherical.radius += (goal.radius - _spherical.radius) * speed;

        camera.position.setFromSpherical(_spherical).add(controls.target);
        if (
          Math.abs(dTheta) < 0.004 &&
          Math.abs(goal.phi - _spherical.phi) < 0.004 &&
          Math.abs(goal.radius - _spherical.radius) < 0.02
        ) {
          _spherical.set(goal.radius, goal.phi, goal.theta);
          camera.position.setFromSpherical(_spherical).add(controls.target);
          goal.active = false;
        }
      }

      controls.update();

      // 2. Update Live Pieces (Flights, Selection Hover Lift, Drag Follow, Settle)
      const springFactor = prefersReducedMotion ? 1 : Math.min(1, dt * 16);
      livePieces.forEach((piece) => {
        if (piece.dragPos) {
          piece.group.position.lerp(piece.dragPos, Math.min(1, dt * 24));
          piece.group.rotation.x = THREE.MathUtils.lerp(piece.group.rotation.x, 0.05, 0.2);
          piece.group.rotation.z = THREE.MathUtils.lerp(piece.group.rotation.z, 0, 0.2);
          return;
        }

        if (piece.flight) {
          const fl = piece.flight;
          fl.elapsed += dt;
          const rawT = Math.min(1, fl.elapsed / fl.duration);
          const tXZ = easeOutQuint(rawT);
          const tArc = Math.sin(easeInOutCubic(rawT) * Math.PI);

          const curX = THREE.MathUtils.lerp(fl.fromX, fl.toX, tXZ);
          const curZ = THREE.MathUtils.lerp(fl.fromZ, fl.toZ, tXZ);
          const baseY = THREE.MathUtils.lerp(fl.fromY, 0, rawT);
          const curY = baseY + tArc * fl.arcHeight;

          piece.group.position.set(curX, curY, curZ);

          // Subtle physical lean forward along direction of travel during mid-flight
          const dx = fl.toX - fl.fromX;
          const dz = fl.toZ - fl.fromZ;
          const len = Math.hypot(dx, dz) || 1;
          _forwardVec.set(dx / len, 0, dz / len);
          const leanAmt = Math.sin(rawT * Math.PI) * fl.leanAngle;
          // Note: Knight uses rotation.y for orientation; pitch/roll tilts around X/Z cleanly
          piece.group.rotation.x = _forwardVec.z * leanAmt;
          piece.group.rotation.z = -_forwardVec.x * leanAmt;

          if (rawT >= 1) {
            piece.group.position.set(fl.toX, 0, fl.toZ);
            piece.group.rotation.x = 0;
            piece.group.rotation.z = 0;
            board3D.landingRipple.trigger(fl.targetSquare, fl.isCaptureLanding);
            piece.flight = null;
          }
          return;
        }

        // Resting or selected gentle hover lift
        const { x, z } = squareToWorldXZ(piece.square);
        const isSel = st.selectedSquare === piece.square;
        const targetY = isSel
          ? 0.22 + Math.sin(elapsedTotal * 4.2) * 0.025
          : 0;
        const targetScale = isSel ? 1.04 : 1.0;

        piece.group.position.x = THREE.MathUtils.lerp(piece.group.position.x, x, springFactor);
        piece.group.position.z = THREE.MathUtils.lerp(piece.group.position.z, z, springFactor);
        piece.group.position.y = THREE.MathUtils.lerp(piece.group.position.y, targetY, springFactor);
        piece.group.rotation.x = THREE.MathUtils.lerp(piece.group.rotation.x, 0, springFactor);
        piece.group.rotation.z = THREE.MathUtils.lerp(piece.group.rotation.z, 0, springFactor);
        const curScale = THREE.MathUtils.lerp(piece.group.scale.x, targetScale, springFactor);
        piece.group.scale.setScalar(curScale);
      });

      // 3. Update Captured Pieces Knock-Off Exit Animations
      for (let i = exitingPieces.length - 1; i >= 0; i--) {
        const cap = exitingPieces[i];
        cap.elapsed += dt;
        if (cap.elapsed < cap.delay) continue;

        const t = Math.min(1, (cap.elapsed - cap.delay) / cap.duration);
        const eased = 1 - Math.pow(1 - t, 3);
        cap.group.position.x += cap.vx * dt * 2.1;
        cap.group.position.z += cap.vz * dt * 2.1;
        cap.group.position.y = Math.sin(t * Math.PI) * 0.26 - eased * 0.14;
        cap.group.rotation.z += cap.spinZ * dt * 5.0;
        const scale = 1 - eased * 0.28;
        cap.group.scale.setScalar(scale);

        const opacity = Math.max(0, 1 - t * 1.1);
        for (const m of cap.clonedMaterials) {
          m.opacity = opacity;
        }

        if (t >= 1) {
          piecesRoot.remove(cap.group);
          for (const m of cap.clonedMaterials) m.dispose();
          exitingPieces.splice(i, 1);
        }
      }

      // 4. Update Board Tile Highlights, Legal Indicators, Coach Arrow, & Landing Ripple
      board3D.updateTileHighlights({
        selectedSquare: st.selectedSquare,
        lastMove: st.lastMove,
        checkedKingSquare: st.checkedKingSquare,
        hoveredSquare: hoveredSquareRef.current,
        legalTargets: st.legalDestinations,
        dt,
        time: elapsedTotal,
      });
      board3D.legalPool.update(st.legalDestinations, hoveredSquareRef.current);
      board3D.coachArrow.setArrow(
        st.coachArrow?.from ?? null,
        st.coachArrow?.to ?? null
      );
      board3D.landingRipple.update(dt);

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.dispose();

      domEl.removeEventListener('pointerdown', onPointerDown);
      domEl.removeEventListener('pointermove', onDomHoverMove);
      domEl.removeEventListener('pointerleave', onDomPointerLeave);
      detachActiveWindowListeners();
      domEl.removeEventListener('webglcontextlost', onContextLost);
      domEl.removeEventListener('webglcontextrestored', onContextRestored);

      for (const cap of exitingPieces) {
        piecesRoot.remove(cap.group);
        for (const m of cap.clonedMaterials) m.dispose();
      }
      exitingPieces.length = 0;

      board3D.dispose();
      pieceFactory.dispose();
      envTarget.dispose();
      renderer.dispose();

      if (domEl.parentNode === container) {
        container.removeChild(domEl);
      }
    };
  }, []);

  return (
    <div className="w-full select-none">
      <div className="relative w-full aspect-square rounded-xl overflow-hidden border border-slate-300/15 shadow-[0_24px_60px_rgba(3,7,18,0.65)] bg-[#0F141C]">
        {/* Isolated Three.js Mount Point */}
        <div
          ref={mountRef}
          className="absolute inset-0"
          aria-label="Interactive 3D Chessboard. Click or drag pieces to move, or drag the board edge to orbit camera."
        />

        {/* Subtle Orbit Hint in bottom-right */}
        <div className="pointer-events-none hidden sm:block absolute bottom-3 right-3 z-10 text-[11px] text-[#94A3B8]/80 font-mono">
          Drag board to orbit · Scroll to zoom
        </div>

        {/* WebGL Fallback Notice */}
        {webglError && (
          <div className="absolute inset-0 z-20 bg-[#0F141C]/95 flex items-center justify-center p-6 text-center">
            <div className="max-w-xs">
              <p className="text-sm font-medium text-[#F8FAFC] mb-1">3D Board Unavailable</p>
              <p className="text-xs text-[#94A3B8]">{webglError}</p>
            </div>
          </div>
        )}

        {/* Pawn Promotion Modal (Solid dark scrim — no backdrop-blur over WebGL) */}
        {pendingPromotion && (
          <PromotionModal
            playerColor={playerColor}
            tileBgClass="bg-[#EEF2F6]"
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
