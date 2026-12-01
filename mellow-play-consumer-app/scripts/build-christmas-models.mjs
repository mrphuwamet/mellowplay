// Builds the game's compact 3D asset from the full "Stylized Christmas Pack" FBX.
//
//   node scripts/build-christmas-models.mjs
//
// The pack ships as one 19.6 MB FBX holding ~100 meshes (trains, track kits,
// sleighs…). The game needs about ten of them, so this picks those, normalises
// each (gifts centred at unit size, characters standing on y=0 at unit height),
// welds and simplifies them, quantises the vertex data, and writes one small
// GLB (~1.5 MB) plus a copy of the gradient-palette texture. Re-run it if the
// pack or the selection below changes; the outputs in src/assets/play/ are what
// the app actually bundles.
//
// The FBX itself is not bundled and need not be committed: it is only read here.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const PACK = path.resolve(here, '../src/assets/stylized-christmas-pack');
const OUT = path.resolve(here, '../src/assets/play');
const ZIP = path.join(PACK, 'source/WBA_Christmas_Pack_Sketchfab_Upload.zip');
const ATLAS = path.join(PACK, 'textures/WBA_GradientAtlas_Christmas_v1.png');

// three's loaders expect a browser; the FBX parser only needs these stubs because
// we never load its textures (the app applies the atlas itself).
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_v) {} }) };
globalThis.FileReader = class {
  readAsArrayBuffer(b) { b.arrayBuffer().then((r) => { this.result = r; this.onloadend && this.onloadend(); }); }
  readAsDataURL(b) { b.arrayBuffer().then((r) => { this.result = 'data:application/octet-stream;base64,' + Buffer.from(r).toString('base64'); this.onloadend && this.onloadend(); }); }
};

const THREE = await import('three');
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
const { NodeIO } = await import('@gltf-transform/core');
const { KHRMeshQuantization } = await import('@gltf-transform/extensions');
const { weld, simplify, quantize, prune, dedup } = await import('@gltf-transform/functions');
const { MeshoptSimplifier } = await import('meshoptimizer');

// output node name → source meshes, and how to normalise.
//   center: centred on the origin, longest side = 1   (things that tumble)
//   base:   standing on y=0, centred in x/z, height = 1 (things that stand)
const SPEC = {
  gift_1: { from: ['WBA_Prop_GiftBox_01'], mode: 'center' },
  gift_2: { from: ['WBA_Prop_GiftBox_02'], mode: 'center' },
  gift_3: { from: ['WBA_Prop_GiftBox_03'], mode: 'center' },
  gift_4: { from: ['WBA_Prop_GiftBox_04'], mode: 'center' },
  gift_5: { from: ['WBA_Prop_GiftBox_05'], mode: 'center' },
  gift_6: { from: ['WBA_Prop_GiftBag_01'], mode: 'center' },
  santa: { from: ['WBA_Character_Santa'], mode: 'base' },
  snowman: { from: ['WBA_Character_Snowman'], mode: 'base' },
  reindeer: { from: ['WBA_Character_Reindeer'], mode: 'base' },
  sleigh: { from: ['WBA_Vehicle_SantaSleigh'], mode: 'base' },
  tree: {
    from: [
      'WBA_Environment_ChristmasTree_Tree', 'WBA_Environment_ChristmasTree_Star',
      // The garland (~12k triangles) is left out: it is barely visible at the size the
      // trees are shown and costs as much as the rest of the tree combined.
      'WBA_Environment_ChristmasTree_Ornaments',
    ],
    mode: 'base',
  },
};

// 1. read the FBX straight out of the pack's zip (the zip is the pack's own source file)
const tmp = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TEMP || '/tmp'), 'xmas-'));
const { execFileSync } = await import('node:child_process');
if (process.platform === 'win32') {
  execFileSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${ZIP}' -DestinationPath '${tmp}' -Force`]);
} else {
  execFileSync('unzip', ['-q', '-o', ZIP, '-d', tmp]);
}
const fbxPath = fs.readdirSync(tmp).map((f) => path.join(tmp, f)).find((f) => f.endsWith('.fbx'));
const buf = fs.readFileSync(fbxPath);
const root = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
root.updateMatrixWorld(true);
const byName = {};
root.traverse((o) => { if (o.isMesh) byName[o.name] = o; });

// 2. pick + normalise
const scene = new THREE.Scene();
const mat = new THREE.MeshStandardMaterial({ name: 'atlas' });
for (const [name, spec] of Object.entries(SPEC)) {
  const geos = spec.from.map((n) => {
    const m = byName[n];
    if (!m) throw new Error(`missing mesh ${n}`);
    const g = m.geometry.clone();
    g.applyMatrix4(m.matrixWorld);
    return g;
  });
  const box = new THREE.Box3();
  geos.forEach((g) => { g.computeBoundingBox(); box.union(g.boundingBox); });
  const size = box.getSize(new THREE.Vector3());
  const c = box.getCenter(new THREE.Vector3());
  const s = spec.mode === 'center' ? 1 / Math.max(size.x, size.y, size.z) : 1 / size.y;
  const group = new THREE.Group();
  group.name = name;
  spec.from.forEach((n, i) => {
    const g = geos[i];
    if (spec.mode === 'center') g.translate(-c.x, -c.y, -c.z); else g.translate(-c.x, -box.min.y, -c.z);
    g.scale(s, s, s);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = name + (spec.from.length > 1 ? '__' + n.split('_').pop() : '');
    group.add(mesh);
  });
  scene.add(group);
}
const raw = await new Promise((res, rej) => new GLTFExporter().parse(scene, res, rej, { binary: true }));
const rawPath = path.join(tmp, 'raw.glb');
fs.writeFileSync(rawPath, Buffer.from(raw));

// 3. shrink: weld, simplify, quantise. keepAttributes matters — the material has no
//    texture at this point, so a plain prune would throw away the UVs the atlas needs.
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions([KHRMeshQuantization]);
const doc = await io.read(rawPath);
await doc.transform(
  weld({ tolerance: 0.0001 }),
  simplify({ simplifier: MeshoptSimplifier, ratio: 0.7, error: 0.002, lockBorder: false }),
  dedup(),
  prune({ keepAttributes: true }),
  quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 14 }),
);
fs.mkdirSync(OUT, { recursive: true });
const outGlb = path.join(OUT, 'christmas.glb');
await io.write(outGlb, doc);
fs.copyFileSync(ATLAS, path.join(OUT, 'christmas-atlas.png'));
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`wrote ${outGlb} (${(fs.statSync(outGlb).size / 1e6).toFixed(2)} MB)`);
