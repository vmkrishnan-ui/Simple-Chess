import * as THREE from 'three';

export const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
export const RANKS_DESC = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;

export const LAYER_RENDER = 0;
export const LAYER_SQUARE_PROXY = 1;
export const LAYER_PIECE_PICK = 2;

export function squareToWorldXZ(square: string): { x: number; z: number } {
  const fileIdx = FILES.indexOf(square[0] as (typeof FILES)[number]);
  const rankIdx = RANKS_DESC.indexOf(square[1] as (typeof RANKS_DESC)[number]);
  return {
    x: fileIdx - 3.5,
    z: rankIdx - 3.5,
  };
}

export function isLightSquare(square: string): boolean {
  const fileIdx = FILES.indexOf(square[0] as (typeof FILES)[number]);
  const rankIdx = RANKS_DESC.indexOf(square[1] as (typeof RANKS_DESC)[number]);
  return (fileIdx + rankIdx) % 2 === 0;
}

export interface BoardTileEntry {
  square: string;
  isLight: boolean;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  targetColor: THREE.Color;
  targetEmissive: THREE.Color;
  targetEmissiveIntensity: number;
}

export interface LegalIndicatorPool {
  update: (legalMap: Map<string, boolean>, hoveredSquare: string | null) => void;
}

export interface CoachArrowController {
  setArrow: (from: string | null, to: string | null) => void;
}

export interface BuiltBoard3D {
  root: THREE.Group;
  tiles: Map<string, BoardTileEntry>;
  proxies: THREE.Mesh[];
  legalPool: LegalIndicatorPool;
  coachArrow: CoachArrowController;
  landingRipple: {
    trigger: (square: string, isCapture: boolean) => void;
    update: (dt: number) => void;
  };
  updateTileHighlights: (params: {
    selectedSquare: string | null;
    lastMove: { from: string; to: string } | null;
    checkedKingSquare: string | null;
    hoveredSquare: string | null;
    legalTargets: Map<string, boolean>;
    dt: number;
    time: number;
  }) => void;
  dispose: () => void;
}

// Color-science calibrated 3D square tones (cool matte slate-mist vs warm satin ivory pieces)
const COL_LIGHT_BASE = new THREE.Color('#CBD7E4');
const COL_DARK_BASE = new THREE.Color('#3D6184');
const COL_LIGHT_LAST = new THREE.Color('#C4D99B');
const COL_DARK_LAST = new THREE.Color('#5A8268');
const COL_LIGHT_SEL = new THREE.Color('#F2CF6E');
const COL_DARK_SEL = new THREE.Color('#B58129');
const COL_CHECK = new THREE.Color('#DC4A4A');
const COL_BLACK = new THREE.Color('#000000');
const COL_HOVER_EMISSIVE = new THREE.Color('#F59E0B');

function createBoardFrameWoodTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#18202C';
    ctx.fillRect(0, 0, 512, 512);

    // Subtle brushed slate-ebony grain bands
    for (let y = 0; y < 512; y += 2) {
      const n = Math.sin(y * 0.08) * 6 + Math.cos(y * 0.23) * 4;
      const alpha = 0.025 + Math.abs(n) * 0.003;
      ctx.fillStyle = n > 0 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha * 1.4})`;
      ctx.fillRect(0, y, 512, 2);
    }
    // Fine micro-grain speckle
    for (let i = 0; i < 2400; i++) {
      const x = (i * 197) % 512;
      const y = (i * 313) % 512;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.04)';
      ctx.fillRect(x, y, 3, 1);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createCoordinateStripTexture(
  labels: string[],
  vertical: boolean,
  rotated180: boolean,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = vertical ? 128 : 1024;
  canvas.height = vertical ? 1024 : 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#9FB0C4';
    ctx.font = '600 44px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const count = labels.length;
    for (let i = 0; i < count; i++) {
      const label = labels[i];
      ctx.save();
      if (!vertical) {
        const x = ((i + 0.5) / count) * canvas.width;
        const y = canvas.height / 2;
        ctx.translate(x, y);
        if (rotated180) ctx.rotate(Math.PI);
      } else {
        const x = canvas.width / 2;
        const y = ((i + 0.5) / count) * canvas.height;
        ctx.translate(x, y);
        if (rotated180) ctx.rotate(Math.PI);
      }
      ctx.fillText(label, 0, 2);
      ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function buildChessBoard3D(maxAnisotropy: number): BuiltBoard3D {
  const root = new THREE.Group();
  root.name = 'chessboard-assembly';

  const disposableGeometries: THREE.BufferGeometry[] = [];
  const disposableMaterials: THREE.Material[] = [];
  const disposableTextures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMaterials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    disposableTextures.push(t);
    return t;
  };

  // 1. Dark slate-walnut beveled outer board plinth
  const frameTex = trackTex(createBoardFrameWoodTexture(maxAnisotropy));
  const frameMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: frameTex,
      roughness: 0.56,
      metalness: 0.1,
    })
  );

  // Main outer body (sits slightly below tiles at top y = -0.004 so tiles stand crisply flush)
  const plinthUpperGeo = trackGeo(new THREE.BoxGeometry(9.12, 0.24, 9.12));
  const plinthUpper = new THREE.Mesh(plinthUpperGeo, frameMat);
  plinthUpper.position.y = -0.125;
  plinthUpper.receiveShadow = true;
  plinthUpper.castShadow = true;
  root.add(plinthUpper);

  // Lower stepped base bevel
  const plinthLowerGeo = trackGeo(new THREE.BoxGeometry(9.36, 0.14, 9.36));
  const plinthLower = new THREE.Mesh(plinthLowerGeo, frameMat);
  plinthLower.position.y = -0.295;
  plinthLower.receiveShadow = true;
  plinthLower.castShadow = true;
  root.add(plinthLower);

  // Grout bed right beneath squares
  const groutMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#0E1520'),
      roughness: 0.85,
      metalness: 0.05,
    })
  );
  const groutGeo = trackGeo(new THREE.BoxGeometry(8.02, 0.06, 8.02));
  const groutBed = new THREE.Mesh(groutGeo, groutMat);
  groutBed.position.y = -0.032;
  groutBed.receiveShadow = true;
  root.add(groutBed);

  // Subtle brass inlay trim framing the 64 squares
  const trimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#C89B3C'),
      roughness: 0.28,
      metalness: 0.85,
    })
  );
  const trimBars: Array<[number, number, number, number, number]> = [
    [8.12, 0.03, 0.04, 0, -4.04],
    [8.12, 0.03, 0.04, 0, 4.04],
    [0.04, 0.03, 8.04, -4.04, 0],
    [0.04, 0.03, 8.04, 4.04, 0],
  ];
  for (const [w, h, d, x, z] of trimBars) {
    const barGeo = trackGeo(new THREE.BoxGeometry(w, h, d));
    const bar = new THREE.Mesh(barGeo, trimMat);
    bar.position.set(x, -0.008, z);
    bar.receiveShadow = true;
    root.add(bar);
  }

  // Soft shadow-catching studio surface underneath the board
  const floorGeo = trackGeo(new THREE.PlaneGeometry(26, 26));
  floorGeo.rotateX(-Math.PI / 2);
  const floorMat = trackMat(
    new THREE.ShadowMaterial({
      opacity: 0.42,
    })
  );
  const floorShadow = new THREE.Mesh(floorGeo, floorMat);
  floorShadow.position.y = -0.366;
  floorShadow.receiveShadow = true;
  root.add(floorShadow);

  // 2. Engraved Coordinate Strips (upright from BOTH White's side and Black's side)
  const addCoordStrip = (
    labels: string[],
    vertical: boolean,
    rotated180: boolean,
    posX: number,
    posZ: number,
    planeW: number,
    planeH: number
  ) => {
    const tex = trackTex(
      createCoordinateStripTexture(labels, vertical, rotated180, maxAnisotropy)
    );
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      })
    );
    const geo = trackGeo(new THREE.PlaneGeometry(planeW, planeH));
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(posX, -0.003, posZ);
    root.add(mesh);
  };

  // South edge (White's bottom) & North edge (Black's bottom)
  addCoordStrip([...FILES], false, false, 0, 4.30, 8.0, 0.46);
  addCoordStrip([...FILES], false, true, 0, -4.30, 8.0, 0.46);
  // West edge (White's left) & East edge (Black's left)
  addCoordStrip([...RANKS_DESC], true, false, -4.30, 0, 0.46, 8.0);
  addCoordStrip([...RANKS_DESC], true, true, 4.30, 0, 0.46, 8.0);

  // 3. 64 Board Square Tiles + 64 Invisible Raycast Proxy Planes on Layer 1
  const tileGeo = trackGeo(new THREE.BoxGeometry(0.994, 0.1, 0.994));
  const proxyGeo = trackGeo(new THREE.PlaneGeometry(1.0, 1.0));
  proxyGeo.rotateX(-Math.PI / 2);
  const proxyMat = trackMat(
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
  );

  const tiles = new Map<string, BoardTileEntry>();
  const proxies: THREE.Mesh[] = [];

  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = `${FILES[f]}${RANKS_DESC[r]}`;
      const light = isLightSquare(sq);
      const { x, z } = squareToWorldXZ(sq);

      const tileMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: (light ? COL_LIGHT_BASE : COL_DARK_BASE).clone(),
          roughness: light ? 0.58 : 0.48,
          metalness: 0.03,
          emissive: new THREE.Color('#000000'),
          emissiveIntensity: 0,
        })
      );

      const tileMesh = new THREE.Mesh(tileGeo, tileMat);
      tileMesh.position.set(x, -0.05, z);
      tileMesh.receiveShadow = true;
      tileMesh.userData.square = sq;
      root.add(tileMesh);

      const proxy = new THREE.Mesh(proxyGeo, proxyMat);
      proxy.position.set(x, 0.004, z);
      proxy.layers.set(LAYER_SQUARE_PROXY);
      proxy.userData.square = sq;
      proxies.push(proxy);
      root.add(proxy);

      tiles.set(sq, {
        square: sq,
        isLight: light,
        mesh: tileMesh,
        material: tileMat,
        targetColor: (light ? COL_LIGHT_BASE : COL_DARK_BASE).clone(),
        targetEmissive: COL_BLACK.clone(),
        targetEmissiveIntensity: 0,
      });
    }
  }

  // 4. Legal Move Indicators Pool (up to 32 simultaneous markers)
  const dotGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.165, 0.028, 24));
  const dotMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#10B981'),
      emissive: new THREE.Color('#059669'),
      emissiveIntensity: 0.45,
      roughness: 0.3,
      metalness: 0.1,
      transparent: true,
      opacity: 0.88,
    })
  );
  const ringGeo = trackGeo(new THREE.TorusGeometry(0.365, 0.032, 12, 36));
  ringGeo.rotateX(Math.PI / 2);
  const ringMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#F59E0B'),
      emissive: new THREE.Color('#D97706'),
      emissiveIntensity: 0.5,
      roughness: 0.3,
      metalness: 0.15,
      transparent: true,
      opacity: 0.9,
    })
  );

  const dotsPool: THREE.Mesh[] = [];
  const ringsPool: THREE.Mesh[] = [];
  for (let i = 0; i < 32; i++) {
    const dot = new THREE.Mesh(dotGeo, dotMat);
    dot.visible = false;
    dot.position.y = 0.015;
    root.add(dot);
    dotsPool.push(dot);

    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.visible = false;
    ring.position.y = 0.02;
    root.add(ring);
    ringsPool.push(ring);
  }

  const legalPool: LegalIndicatorPool = {
    update: (legalMap, hoveredSquare) => {
      let dotIdx = 0;
      let ringIdx = 0;
      legalMap.forEach((isCapture, sq) => {
        const { x, z } = squareToWorldXZ(sq);
        const isHovered = hoveredSquare === sq;
        if (isCapture) {
          if (ringIdx < ringsPool.length) {
            const mesh = ringsPool[ringIdx++];
            mesh.position.set(x, 0.022, z);
            const scale = isHovered ? 1.09 : 1.0;
            mesh.scale.set(scale, 1, scale);
            mesh.visible = true;
          }
        } else {
          if (dotIdx < dotsPool.length) {
            const mesh = dotsPool[dotIdx++];
            mesh.position.set(x, 0.016, z);
            const scale = isHovered ? 1.24 : 1.0;
            mesh.scale.set(scale, 1, scale);
            mesh.visible = true;
          }
        }
      });
      for (let i = dotIdx; i < dotsPool.length; i++) dotsPool[i].visible = false;
      for (let i = ringIdx; i < ringsPool.length; i++) ringsPool[i].visible = false;
    },
  };

  // 5. Landing Contact Ripple
  const rippleGeo = trackGeo(new THREE.RingGeometry(0.24, 0.36, 36));
  rippleGeo.rotateX(-Math.PI / 2);
  const rippleMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#F59E0B'),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const rippleMesh = new THREE.Mesh(rippleGeo, rippleMat);
  rippleMesh.position.y = 0.012;
  rippleMesh.visible = false;
  root.add(rippleMesh);

  let rippleProgress = 1;
  const rippleDuration = 0.38;

  const landingRipple = {
    trigger: (square: string, isCapture: boolean) => {
      const { x, z } = squareToWorldXZ(square);
      rippleMesh.position.set(x, 0.012, z);
      rippleMat.color.set(isCapture ? '#EF4444' : '#F59E0B');
      rippleProgress = 0;
      rippleMesh.visible = true;
      rippleMesh.scale.setScalar(0.65);
      rippleMat.opacity = 0.72;
    },
    update: (dt: number) => {
      if (rippleProgress >= 1) {
        if (rippleMesh.visible) rippleMesh.visible = false;
        return;
      }
      rippleProgress = Math.min(1, rippleProgress + dt / rippleDuration);
      const eased = 1 - Math.pow(1 - rippleProgress, 3);
      const s = 0.65 + eased * 0.82;
      rippleMesh.scale.setScalar(s);
      rippleMat.opacity = (1 - eased) * 0.72;
    },
  };

  // 6. 3D Coach Suggestion Arrow
  const arrowGroup = new THREE.Group();
  arrowGroup.visible = false;
  root.add(arrowGroup);

  const arrowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#10B981'),
      emissive: new THREE.Color('#059669'),
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.15,
      transparent: true,
      opacity: 0.9,
    })
  );
  let arrowMesh: THREE.Mesh | null = null;
  let lastArrowKey = '';

  const coachArrow: CoachArrowController = {
    setArrow: (from, to) => {
      if (!from || !to) {
        arrowGroup.visible = false;
        lastArrowKey = '';
        return;
      }
      const key = `${from}-${to}`;
      if (key === lastArrowKey) {
        arrowGroup.visible = true;
        return;
      }
      lastArrowKey = key;

      if (arrowMesh) {
        arrowGroup.remove(arrowMesh);
        arrowMesh.geometry.dispose();
        arrowMesh = null;
      }

      const start = squareToWorldXZ(from);
      const end = squareToWorldXZ(to);
      const dx = end.x - start.x;
      const dz = end.z - start.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.1) return;

      const angle = Math.atan2(dx, dz);
      const shaftLen = Math.max(0.25, dist - 0.34);
      const halfShaft = 0.085;
      const headWidth = 0.22;
      const headLen = 0.34;

      const shape = new THREE.Shape();
      shape.moveTo(-halfShaft, 0);
      shape.lineTo(halfShaft, 0);
      shape.lineTo(halfShaft, shaftLen);
      shape.lineTo(headWidth, shaftLen);
      shape.lineTo(0, shaftLen + headLen);
      shape.lineTo(-headWidth, shaftLen);
      shape.lineTo(-halfShaft, shaftLen);
      shape.closePath();

      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.045,
        bevelEnabled: true,
        bevelThickness: 0.012,
        bevelSize: 0.012,
        bevelSegments: 2,
      });
      // Rotate so shape +Y points along +Z and thickness is vertical
      geo.rotateX(Math.PI / 2);
      geo.computeVertexNormals();

      arrowMesh = new THREE.Mesh(geo, arrowMat);
      arrowMesh.position.set(start.x, 0.16, start.z);
      arrowMesh.rotation.y = angle;
      arrowMesh.castShadow = true;
      arrowGroup.add(arrowMesh);
      arrowGroup.visible = true;
    },
  };

  // Smooth tile highlight updater (zero per-frame allocations)
  const updateTileHighlights: BuiltBoard3D['updateTileHighlights'] = ({
    selectedSquare,
    lastMove,
    checkedKingSquare,
    hoveredSquare,
    legalTargets,
    dt,
    time,
  }) => {
    const blend = Math.min(1, dt * 14);
    const checkPulse = 0.45 + 0.35 * Math.sin(time * 5.2);

    tiles.forEach((entry, sq) => {
      const isSelected = selectedSquare === sq;
      const isLast = lastMove ? lastMove.from === sq || lastMove.to === sq : false;
      const isChecked = checkedKingSquare === sq;
      const isHoveredLegal = hoveredSquare === sq && legalTargets.has(sq);

      if (isSelected) {
        entry.targetColor.copy(entry.isLight ? COL_LIGHT_SEL : COL_DARK_SEL);
        entry.targetEmissive.copy(COL_HOVER_EMISSIVE);
        entry.targetEmissiveIntensity = 0.16;
      } else if (isChecked) {
        entry.targetColor.copy(COL_CHECK);
        entry.targetEmissive.copy(COL_CHECK);
        entry.targetEmissiveIntensity = checkPulse;
      } else if (isLast) {
        entry.targetColor.copy(entry.isLight ? COL_LIGHT_LAST : COL_DARK_LAST);
        entry.targetEmissive.copy(COL_BLACK);
        entry.targetEmissiveIntensity = 0;
      } else {
        entry.targetColor.copy(entry.isLight ? COL_LIGHT_BASE : COL_DARK_BASE);
        entry.targetEmissive.copy(isHoveredLegal ? COL_HOVER_EMISSIVE : COL_BLACK);
        entry.targetEmissiveIntensity = isHoveredLegal ? 0.18 : 0;
      }

      entry.material.color.lerp(entry.targetColor, blend);
      entry.material.emissive.lerp(entry.targetEmissive, blend);
      entry.material.emissiveIntensity +=
        (entry.targetEmissiveIntensity - entry.material.emissiveIntensity) * blend;
    });
  };

  return {
    root,
    tiles,
    proxies,
    legalPool,
    coachArrow,
    landingRipple,
    updateTileHighlights,
    dispose: () => {
      if (arrowMesh) arrowMesh.geometry.dispose();
      for (const g of disposableGeometries) g.dispose();
      for (const m of disposableMaterials) m.dispose();
      for (const t of disposableTextures) t.dispose();
    },
  };
}
