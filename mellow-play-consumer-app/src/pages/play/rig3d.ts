import {
  Bone, BufferGeometry, Float32BufferAttribute, Group, Matrix4, Mesh, MeshStandardMaterial,
  Object3D, Skeleton, SkinnedMesh, Uint16BufferAttribute,
} from 'three';

export type RiggedKind = 'reindeer' | 'santa' | 'snowman';

export interface RiggedModel {
  obj: Group;
  bones: Record<string, Bone>;
  skeleton: Skeleton;
}

type WeightFn = (x: number, y: number, z: number, out: number[]) => void;

const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

interface BoneSpec {
  name: string;
  parent: string | null;
  pos: [number, number, number];
}

interface RigSpec {
  bones: BoneSpec[];
  weights: WeightFn;
}

const RIGS: Record<RiggedKind, RigSpec> = {
  reindeer: {
    bones: [
      { name: 'torso', parent: null, pos: [0, 0.34, 0] },
      { name: 'neck', parent: 'torso', pos: [0, 0.42, 0.11] },
      { name: 'tail', parent: 'torso', pos: [0, 0.40, -0.23] },
      { name: 'legFL', parent: 'torso', pos: [-0.09, 0.25, 0.11] },
      { name: 'legFR', parent: 'torso', pos: [0.09, 0.25, 0.11] },
      { name: 'legBL', parent: 'torso', pos: [-0.09, 0.25, -0.20] },
      { name: 'legBR', parent: 'torso', pos: [0.09, 0.25, -0.20] },
    ],
    weights: (x, y, z, out) => {
      // 0:torso, 1:neck, 2:tail, 3:legFL, 4:legFR, 5:legBL, 6:legBR
      const wNeck = smoothstep(0.39, 0.48, y) * smoothstep(-0.04, 0.05, z);
      const wTail = smoothstep(-0.19, -0.26, z) * smoothstep(0.30, 0.41, y);
      const legY = smoothstep(0.29, 0.16, y);
      const isFront = smoothstep(-0.07, 0.01, z);
      const isBack = 1 - isFront;
      const isRight = smoothstep(-0.02, 0.02, x);
      const isLeft = 1 - isRight;

      out[1] = wNeck;
      out[2] = wTail;
      out[3] = legY * isFront * isLeft;
      out[4] = legY * isFront * isRight;
      out[5] = legY * isBack * isLeft;
      out[6] = legY * isBack * isRight;
      const sum = out[1] + out[2] + out[3] + out[4] + out[5] + out[6];
      out[0] = Math.max(0, 1 - sum);
    },
  },
  santa: {
    bones: [
      { name: 'hips', parent: null, pos: [0.03, 0.16, 0.02] },
      { name: 'spine', parent: 'hips', pos: [0.03, 0.30, 0.02] },
      { name: 'head', parent: 'spine', pos: [0.04, 0.55, 0.02] },
      { name: 'armL', parent: 'spine', pos: [-0.20, 0.54, 0.04] },
      { name: 'armR', parent: 'spine', pos: [0.22, 0.44, 0.02] },
    ],
    weights: (x, y, z, out) => {
      // 0:hips, 1:spine, 2:head, 3:armL, 4:armR
      // Left arm is raised (-x, front of hat pom-pom which sits at z < -0.15).
      const wArmL = smoothstep(-0.17, -0.24, x) * smoothstep(0.46, 0.54, y) * smoothstep(-0.08, -0.02, z);
      const wArmR = smoothstep(0.19, 0.27, x) * smoothstep(0.51, 0.42, y);
      const wHead = smoothstep(0.49, 0.59, y) * (1 - wArmL);
      const wUpper = smoothstep(0.15, 0.27, y);
      const wSpine = Math.max(0, wUpper - wHead - wArmL - wArmR);

      out[2] = wHead;
      out[3] = wArmL;
      out[4] = wArmR;
      out[1] = wSpine;
      out[0] = Math.max(0, 1 - (out[1] + out[2] + out[3] + out[4]));
    },
  },
  snowman: {
    bones: [
      { name: 'root', parent: null, pos: [0, 0.20, 0] },
      { name: 'torso', parent: 'root', pos: [0, 0.34, 0] },
      { name: 'head', parent: 'torso', pos: [0, 0.58, 0] },
      { name: 'armL', parent: 'torso', pos: [-0.16, 0.50, 0.01] },
      { name: 'armR', parent: 'torso', pos: [0.16, 0.50, 0.01] },
    ],
    weights: (x, y, _z, out) => {
      // 0:root, 1:torso, 2:head, 3:armL, 4:armR
      const wArmL = smoothstep(-0.14, -0.21, x) * smoothstep(0.38, 0.45, y);
      const wArmR = smoothstep(0.14, 0.21, x) * smoothstep(0.38, 0.45, y);
      const wHead = smoothstep(0.55, 0.64, y) * (1 - wArmL - wArmR);
      const wUpper = smoothstep(0.28, 0.38, y);
      const wTorso = Math.max(0, wUpper - wHead - wArmL - wArmR);

      out[2] = wHead;
      out[3] = wArmL;
      out[4] = wArmR;
      out[1] = wTorso;
      out[0] = Math.max(0, 1 - (out[1] + out[2] + out[3] + out[4]));
    },
  },
};

const skinnedGeoCache = new WeakMap<Object3D, Map<RiggedKind, BufferGeometry>>();

function getRiggedGeometry(sourceRoot: Object3D, kind: RiggedKind): BufferGeometry {
  let byKind = skinnedGeoCache.get(sourceRoot);
  if (!byKind) {
    byKind = new Map();
    skinnedGeoCache.set(sourceRoot, byKind);
  }
  const cached = byKind.get(kind);
  if (cached) return cached;

  const node = sourceRoot.getObjectByName(kind);
  if (!node) throw new Error(`3D model missing node "${kind}"`);
  node.updateMatrixWorld(true);
  const invParent = new Matrix4().copy(node.matrixWorld).invert();

  let srcMesh: Mesh | null = null;
  node.traverse((o) => {
    if (!srcMesh && (o as Mesh).isMesh) srcMesh = o as Mesh;
  });
  if (!srcMesh) throw new Error(`3D model "${kind}" has no mesh`);

  const m = srcMesh as Mesh;
  const relMat = new Matrix4().multiplyMatrices(invParent, m.matrixWorld);
  const geo = m.geometry.clone();
  geo.applyMatrix4(relMat);

  const spec = RIGS[kind];
  const pos = geo.attributes.position;
  const count = pos.count;
  const nBones = spec.bones.length;
  const skinIdx = new Uint16Array(count * 4);
  const skinWts = new Float32Array(count * 4);
  const wBuf = new Array<number>(nBones).fill(0);

  for (let i = 0; i < count; i++) {
    wBuf.fill(0);
    spec.weights(pos.getX(i), pos.getY(i), pos.getZ(i), wBuf);

    // Pick top 4 bone weights per vertex and normalise.
    const top = [0, 0, 0, 0];
    const topW = [0, 0, 0, 0];
    for (let b = 0; b < nBones; b++) {
      const w = wBuf[b];
      if (w <= 0.0001) continue;
      for (let slot = 0; slot < 4; slot++) {
        if (w > topW[slot]) {
          for (let s = 3; s > slot; s--) { top[s] = top[s - 1]; topW[s] = topW[s - 1]; }
          top[slot] = b; topW[slot] = w;
          break;
        }
      }
    }
    let total = topW[0] + topW[1] + topW[2] + topW[3];
    if (total <= 0) { top[0] = 0; topW[0] = 1; total = 1; }
    const o = i * 4;
    for (let s = 0; s < 4; s++) {
      skinIdx[o + s] = top[s];
      skinWts[o + s] = topW[s] / total;
    }
  }

  geo.setAttribute('skinIndex', new Uint16BufferAttribute(skinIdx, 4));
  geo.setAttribute('skinWeight', new Float32BufferAttribute(skinWts, 4));
  byKind.set(kind, geo);
  return geo;
}

/**
 * Wraps a static GLB character mesh in a Three.js Skeleton + SkinnedMesh so its
 * limbs, head, and body animate with real articulated bone transforms in 1 draw call.
 */
export function buildRiggedCharacter(
  sourceRoot: Object3D,
  kind: RiggedKind,
  material: MeshStandardMaterial,
): RiggedModel {
  const spec = RIGS[kind];
  const geo = getRiggedGeometry(sourceRoot, kind);
  const bonesByName: Record<string, Bone> = {};
  const posByName: Record<string, [number, number, number]> = {};
  const boneList: Bone[] = [];

  for (const b of spec.bones) {
    const bone = new Bone();
    bone.name = b.name;
    bonesByName[b.name] = bone;
    posByName[b.name] = b.pos;
    boneList.push(bone);
    if (b.parent) {
      const pPos = posByName[b.parent];
      bone.position.set(b.pos[0] - pPos[0], b.pos[1] - pPos[1], b.pos[2] - pPos[2]);
      bonesByName[b.parent].add(bone);
    } else {
      bone.position.set(b.pos[0], b.pos[1], b.pos[2]);
    }
  }

  const mesh = new SkinnedMesh(geo, material);
  mesh.frustumCulled = false;
  mesh.add(boneList[0]);

  const obj = new Group();
  obj.name = kind;
  obj.add(mesh);
  // Populate every bone's matrixWorld before bind() computes boneInverses.
  obj.updateMatrixWorld(true);
  const skeleton = new Skeleton(boneList);
  mesh.bind(skeleton);
  return { obj, bones: bonesByName, skeleton };
}
