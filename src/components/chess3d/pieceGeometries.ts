import * as THREE from 'three';
import type { PieceColor, PieceType } from '../../types/chess';

export interface PieceAssetFactory {
  createPieceGroup: (type: PieceType, color: PieceColor) => THREE.Group;
  dispose: () => void;
}

function makeLathePoints(pairs: Array<[number, number]>): THREE.Vector2[] {
  return pairs.map(([r, y]) => new THREE.Vector2(r, y));
}

function buildKnightHeadGeometry(): THREE.ExtrudeGeometry {
  // Profile in XY plane facing -X, later rotated so muzzle faces -Z
  const s = new THREE.Shape();
  s.moveTo(-0.15, 0.0);
  s.lineTo(0.17, 0.0);
  // Muscular back of neck / arched mane curve
  s.bezierCurveTo(0.22, 0.14, 0.21, 0.34, 0.12, 0.48);
  // Crest & back of ears
  s.lineTo(0.08, 0.56);
  s.lineTo(0.03, 0.49);
  // Forehead down to nose bridge
  s.lineTo(-0.07, 0.46);
  s.lineTo(-0.22, 0.35);
  // Nostril & muzzle tip
  s.bezierCurveTo(-0.26, 0.31, -0.25, 0.25, -0.19, 0.24);
  // Lower jaw & throat curve
  s.lineTo(-0.09, 0.26);
  s.bezierCurveTo(-0.05, 0.22, -0.11, 0.14, -0.15, 0.0);

  const geom = new THREE.ExtrudeGeometry(s, {
    depth: 0.13,
    bevelEnabled: true,
    bevelThickness: 0.036,
    bevelSize: 0.028,
    bevelSegments: 4,
    curveSegments: 18,
  });
  // Center Z depth around 0, then rotate Y so -X muzzle faces -Z
  geom.translate(0, 0, -0.065);
  geom.rotateY(-Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

function buildKnightManeGeometry(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(0.13, 0.04);
  s.lineTo(0.20, 0.04);
  s.bezierCurveTo(0.25, 0.18, 0.24, 0.36, 0.15, 0.50);
  s.lineTo(0.09, 0.54);
  s.lineTo(0.10, 0.46);
  s.bezierCurveTo(0.16, 0.33, 0.17, 0.18, 0.13, 0.04);

  const geom = new THREE.ExtrudeGeometry(s, {
    depth: 0.055,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 12,
  });
  geom.translate(0, 0, -0.0275);
  geom.rotateY(-Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

function buildKnightEarGeometry(): THREE.ConeGeometry {
  const geom = new THREE.ConeGeometry(0.032, 0.10, 10);
  geom.computeVertexNormals();
  return geom;
}

export function createPieceAssetFactory(): PieceAssetFactory {
  const disposableGeometries: THREE.BufferGeometry[] = [];
  const disposableMaterials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMaterials.push(m);
    return m;
  };

  // Physically calibrated materials with clear roughness hierarchy
  const whiteBodyMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#E8D3AE'),
      roughness: 0.3,
      metalness: 0.02,
      clearcoat: 0.42,
      clearcoatRoughness: 0.26,
      reflectivity: 0.55,
    })
  );

  const blackBodyMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#202938'),
      roughness: 0.27,
      metalness: 0.08,
      clearcoat: 0.54,
      clearcoatRoughness: 0.22,
      reflectivity: 0.6,
    })
  );

  const whiteFeltMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#1B5E4B'),
      roughness: 0.92,
      metalness: 0.0,
    })
  );

  const blackFeltMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#144739'),
      roughness: 0.92,
      metalness: 0.0,
    })
  );

  const brassInlayMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#D4A64A'),
      roughness: 0.26,
      metalness: 0.85,
    })
  );

  // Shared turned base plinth & felt disc (y = 0 -> 0.14)
  const feltBaseDiscGeo = trackGeo(new THREE.CylinderGeometry(0.315, 0.325, 0.024, 32));
  feltBaseDiscGeo.translate(0, 0.012, 0);

  const pawnBodyGeo = trackGeo(
    new THREE.LatheGeometry(
      makeLathePoints([
        [0.0, 0.022],
        [0.3, 0.022],
        [0.31, 0.06],
        [0.27, 0.095],
        [0.22, 0.13],
        [0.19, 0.16],
        [0.14, 0.22],
        [0.105, 0.36],
        [0.095, 0.44],
        [0.16, 0.465],
        [0.16, 0.495],
        [0.09, 0.51],
        [0.0, 0.52],
      ]),
      36
    )
  );
  const pawnHeadGeo = trackGeo(new THREE.SphereGeometry(0.142, 28, 22));
  const pawnCollarGeo = trackGeo(new THREE.TorusGeometry(0.145, 0.02, 12, 28));
  pawnCollarGeo.rotateX(Math.PI / 2);

  // Rook: broad weighted base, turned tower column, parapet flare, 6 battlements + cap
  const rookBodyGeo = trackGeo(
    new THREE.LatheGeometry(
      makeLathePoints([
        [0.0, 0.022],
        [0.33, 0.022],
        [0.34, 0.07],
        [0.295, 0.11],
        [0.24, 0.145],
        [0.21, 0.19],
        [0.175, 0.44],
        [0.17, 0.56],
        [0.225, 0.61],
        [0.245, 0.67],
        [0.245, 0.77],
        [0.165, 0.77],
        [0.165, 0.71],
        [0.0, 0.71],
      ]),
      36
    )
  );
  const rookCollarGeo = trackGeo(new THREE.TorusGeometry(0.195, 0.022, 12, 32));
  rookCollarGeo.rotateX(Math.PI / 2);
  const rookMerlonGeo = trackGeo(new THREE.BoxGeometry(0.088, 0.095, 0.072));

  // Knight: wide Staunton base + pedestal collar + sculpted extruded horse head + mane + 2 ears
  const knightBaseGeo = trackGeo(
    new THREE.LatheGeometry(
      makeLathePoints([
        [0.0, 0.022],
        [0.33, 0.022],
        [0.34, 0.07],
        [0.295, 0.11],
        [0.235, 0.15],
        [0.205, 0.21],
        [0.185, 0.27],
        [0.215, 0.295],
        [0.18, 0.32],
        [0.0, 0.32],
      ]),
      36
    )
  );
  const knightHeadGeo = trackGeo(buildKnightHeadGeometry());
  const knightManeGeo = trackGeo(buildKnightManeGeometry());
  const knightEarGeo = trackGeo(buildKnightEarGeometry());
  const knightCollarGeo = trackGeo(new THREE.TorusGeometry(0.19, 0.022, 12, 30));
  knightCollarGeo.rotateX(Math.PI / 2);

  // Bishop: slender waist, collar ring, pointed mitre dome, diagonal cleft band, finial sphere
  const bishopBodyGeo = trackGeo(
    new THREE.LatheGeometry(
      makeLathePoints([
        [0.0, 0.022],
        [0.325, 0.022],
        [0.335, 0.068],
        [0.29, 0.105],
        [0.22, 0.145],
        [0.165, 0.22],
        [0.125, 0.42],
        [0.115, 0.54],
        [0.195, 0.575],
        [0.195, 0.605],
        [0.125, 0.63],
        [0.165, 0.72],
        [0.15, 0.81],
        [0.095, 0.88],
        [0.035, 0.915],
        [0.0, 0.92],
      ]),
      36
    )
  );
  const bishopCollarGeo = trackGeo(new THREE.TorusGeometry(0.18, 0.02, 12, 30));
  bishopCollarGeo.rotateX(Math.PI / 2);
  const bishopCleftRingGeo = trackGeo(new THREE.TorusGeometry(0.145, 0.014, 10, 24));
  const bishopFinialGeo = trackGeo(new THREE.SphereGeometry(0.052, 20, 16));

  // Queen: tall graceful waist, brass inlay collar, flared crown + 8 coronet points + finial orb
  const queenBodyGeo = trackGeo(
    new THREE.LatheGeometry(
      makeLathePoints([
        [0.0, 0.022],
        [0.355, 0.022],
        [0.365, 0.072],
        [0.315, 0.115],
        [0.25, 0.16],
        [0.185, 0.25],
        [0.14, 0.48],
        [0.128, 0.66],
        [0.215, 0.705],
        [0.215, 0.738],
        [0.14, 0.77],
        [0.19, 0.88],
        [0.235, 0.985],
        [0.165, 1.005],
        [0.11, 1.04],
        [0.0, 1.055],
      ]),
      36
    )
  );
  const queenInlayGeo = trackGeo(new THREE.TorusGeometry(0.205, 0.017, 12, 32));
  queenInlayGeo.rotateX(Math.PI / 2);
  const queenSpikeGeo = trackGeo(new THREE.ConeGeometry(0.032, 0.088, 10));
  const queenPearlGeo = trackGeo(new THREE.SphereGeometry(0.026, 14, 12));
  const queenFinialGeo = trackGeo(new THREE.SphereGeometry(0.062, 22, 18));

  // King: tallest profile, sturdy base, flared crown, brass inlay ring, rounded finial dome + 2-part beveled cross
  const kingBodyGeo = trackGeo(
    new THREE.LatheGeometry(
      makeLathePoints([
        [0.0, 0.022],
        [0.365, 0.022],
        [0.375, 0.075],
        [0.325, 0.12],
        [0.26, 0.165],
        [0.195, 0.27],
        [0.15, 0.54],
        [0.138, 0.74],
        [0.23, 0.785],
        [0.23, 0.822],
        [0.15, 0.855],
        [0.195, 0.96],
        [0.235, 1.07],
        [0.185, 1.095],
        [0.115, 1.125],
        [0.0, 1.135],
      ]),
      36
    )
  );
  const kingInlayGeo = trackGeo(new THREE.TorusGeometry(0.22, 0.019, 12, 32));
  kingInlayGeo.rotateX(Math.PI / 2);
  const kingCrossVertGeo = trackGeo(new THREE.BoxGeometry(0.048, 0.155, 0.044));
  const kingCrossHorizGeo = trackGeo(new THREE.BoxGeometry(0.128, 0.046, 0.044));

  const addShadow = (mesh: THREE.Mesh) => {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };

  const createPieceGroup = (type: PieceType, color: PieceColor): THREE.Group => {
    const group = new THREE.Group();
    group.name = `piece-${color}-${type}`;

    const bodyMat = color === 'w' ? whiteBodyMat : blackBodyMat;
    const feltMat = color === 'w' ? whiteFeltMat : blackFeltMat;

    // Felt base disc on every piece seated cleanly at y=0
    const feltMesh = new THREE.Mesh(feltBaseDiscGeo, feltMat);
    feltMesh.receiveShadow = true;
    group.add(feltMesh);

    if (type === 'p') {
      group.add(addShadow(new THREE.Mesh(pawnBodyGeo, bodyMat)));

      const collar = addShadow(new THREE.Mesh(pawnCollarGeo, bodyMat));
      collar.position.y = 0.48;
      group.add(collar);

      const head = addShadow(new THREE.Mesh(pawnHeadGeo, bodyMat));
      head.position.y = 0.595;
      group.add(head);
    } else if (type === 'r') {
      group.add(addShadow(new THREE.Mesh(rookBodyGeo, bodyMat)));

      const collar = addShadow(new THREE.Mesh(rookCollarGeo, bodyMat));
      collar.position.y = 0.59;
      group.add(collar);

      // 6 crenellations spaced around top rim
      const merlonCount = 6;
      const merlonRadius = 0.205;
      for (let i = 0; i < merlonCount; i++) {
        const angle = (i / merlonCount) * Math.PI * 2;
        const merlon = addShadow(new THREE.Mesh(rookMerlonGeo, bodyMat));
        merlon.position.set(
          Math.sin(angle) * merlonRadius,
          0.81,
          Math.cos(angle) * merlonRadius
        );
        merlon.rotation.y = angle;
        group.add(merlon);
      }
    } else if (type === 'n') {
      const knightInner = new THREE.Group();
      // White faces -Z (toward Black), Black faces +Z (toward White)
      knightInner.rotation.y = color === 'w' ? 0 : Math.PI;
      group.add(knightInner);

      knightInner.add(addShadow(new THREE.Mesh(knightBaseGeo, bodyMat)));

      const collar = addShadow(new THREE.Mesh(knightCollarGeo, bodyMat));
      collar.position.y = 0.295;
      knightInner.add(collar);

      const head = addShadow(new THREE.Mesh(knightHeadGeo, bodyMat));
      head.position.y = 0.305;
      knightInner.add(head);

      const mane = addShadow(new THREE.Mesh(knightManeGeo, bodyMat));
      mane.position.y = 0.305;
      knightInner.add(mane);

      const leftEar = addShadow(new THREE.Mesh(knightEarGeo, bodyMat));
      leftEar.position.set(-0.048, 0.875, 0.045);
      leftEar.rotation.x = -0.25;
      knightInner.add(leftEar);

      const rightEar = addShadow(new THREE.Mesh(knightEarGeo, bodyMat));
      rightEar.position.set(0.048, 0.875, 0.045);
      rightEar.rotation.x = -0.25;
      knightInner.add(rightEar);
    } else if (type === 'b') {
      group.add(addShadow(new THREE.Mesh(bishopBodyGeo, bodyMat)));

      const collar = addShadow(new THREE.Mesh(bishopCollarGeo, bodyMat));
      collar.position.y = 0.59;
      group.add(collar);

      const cleftRing = addShadow(new THREE.Mesh(bishopCleftRingGeo, brassInlayMat));
      cleftRing.position.set(0, 0.76, -0.02);
      cleftRing.rotation.x = Math.PI * 0.36;
      cleftRing.rotation.z = 0.24;
      group.add(cleftRing);

      const finial = addShadow(new THREE.Mesh(bishopFinialGeo, bodyMat));
      finial.position.y = 0.945;
      group.add(finial);
    } else if (type === 'q') {
      group.add(addShadow(new THREE.Mesh(queenBodyGeo, bodyMat)));

      const inlay = addShadow(new THREE.Mesh(queenInlayGeo, brassInlayMat));
      inlay.position.y = 0.722;
      group.add(inlay);

      const pointsCount = 8;
      const crownRadius = 0.195;
      for (let i = 0; i < pointsCount; i++) {
        const angle = (i / pointsCount) * Math.PI * 2;
        const spike = addShadow(new THREE.Mesh(queenSpikeGeo, bodyMat));
        spike.position.set(
          Math.sin(angle) * crownRadius,
          1.01,
          Math.cos(angle) * crownRadius
        );
        spike.rotation.z = -Math.sin(angle) * 0.18;
        spike.rotation.x = Math.cos(angle) * 0.18;
        group.add(spike);

        const pearl = addShadow(new THREE.Mesh(queenPearlGeo, brassInlayMat));
        pearl.position.set(
          Math.sin(angle) * (crownRadius + 0.01),
          1.055,
          Math.cos(angle) * (crownRadius + 0.01)
        );
        group.add(pearl);
      }

      const finial = addShadow(new THREE.Mesh(queenFinialGeo, bodyMat));
      finial.position.y = 1.09;
      group.add(finial);
    } else if (type === 'k') {
      group.add(addShadow(new THREE.Mesh(kingBodyGeo, bodyMat)));

      const inlay = addShadow(new THREE.Mesh(kingInlayGeo, brassInlayMat));
      inlay.position.y = 0.805;
      group.add(inlay);

      const crossVert = addShadow(new THREE.Mesh(kingCrossVertGeo, brassInlayMat));
      crossVert.position.y = 1.195;
      group.add(crossVert);

      const crossHoriz = addShadow(new THREE.Mesh(kingCrossHorizGeo, brassInlayMat));
      crossHoriz.position.y = 1.215;
      group.add(crossHoriz);
    }

    return group;
  };

  return {
    createPieceGroup,
    dispose: () => {
      for (const g of disposableGeometries) g.dispose();
      for (const m of disposableMaterials) m.dispose();
    },
  };
}
