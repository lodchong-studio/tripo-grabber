/* คลาย GLB ที่บีบอัดด้วย meshopt / draco + แยกไฟล์ texture ออกมาเป็นไฟล์จริง
 * ใช้: node tools/fix-glb.mjs <file.glb> [more.glb ...] [--out <dir>] [--texdir <dir>]
 *
 * ค่าเริ่มต้น: เขียน *_fixed.glb ข้างไฟล์เดิม และแยก texture ไปที่ <โฟลเดอร์เดิม>/<ชื่อ>_textures
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import draco3d from 'draco3d';
import fs from 'node:fs';
import path from 'node:path';

const STORAGE_EXT = ['EXT_meshopt_compression', 'KHR_draco_mesh_compression'];
const argv = process.argv.slice(2);

function argValue(flag) {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : null;
}

const outDirOpt = argValue('--out');
const texDirOpt = argValue('--texdir');
const TEX_ONLY = argv.includes('--textures-only');

const skipIdx = new Set();
for (const flag of ['--out', '--texdir']) {
  const i = argv.indexOf(flag);
  if (i >= 0) {
    skipIdx.add(i);
    skipIdx.add(i + 1);
  }
}
const files = argv.filter((a, i) => !skipIdx.has(i) && !a.startsWith('--') && /\.glb$/i.test(a));

if (!files.length) {
  console.error('usage: node tools/fix-glb.mjs <file.glb> [more.glb ...] [--out <dir>] [--texdir <dir>]');
  process.exit(1);
}

const EXT_BY_MIME = [
  ['jpeg', '.jpg'],
  ['jpg', '.jpg'],
  ['png', '.png'],
  ['webp', '.webp'],
  ['ktx2', '.ktx2'],
  ['basis', '.basis'],
  ['ktx', '.ktx']
];

function extForMime(mime) {
  const m = (mime || '').toLowerCase();
  for (const [k, v] of EXT_BY_MIME) if (m.includes(k)) return v;
  return '.bin';
}

function cleanName(s) {
  return String(s || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
    .slice(0, 100);
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.decoder': MeshoptDecoder,
  'draco3d.decoder': await draco3d.createDecoderModule()
});

let failed = 0;

for (const file of files) {
  if (!fs.existsSync(file)) {
    console.error(`[skip] ไม่พบไฟล์: ${file}`);
    failed++;
    continue;
  }

  try {
    const doc = await io.read(file);
    const root = doc.getRoot();
    const before = root.listExtensionsUsed().map((e) => e.extensionName);

    // ถอด extension ที่เป็นแค่ "การบีบอัดตอนเก็บ" ออก ข้อมูลถูก decode ไปแล้วตอน read
    for (const ext of [...root.listExtensionsUsed()]) {
      if (STORAGE_EXT.includes(ext.extensionName)) ext.dispose();
    }

    const after = root.listExtensionsUsed().map((e) => e.extensionName);
    const base = path.basename(file).replace(/\.glb$/i, '');

    const out = outDirOpt
      ? path.join(path.resolve(outDirOpt), `${base}_fixed.glb`)
      : path.join(path.dirname(file), `${base}_fixed.glb`);

    const texDir = texDirOpt
      ? path.resolve(texDirOpt)
      : outDirOpt
        ? path.join(path.resolve(outDirOpt), `${base}_textures`)
        : path.join(path.dirname(file), `${base}_textures`);

    if (outDirOpt) fs.mkdirSync(path.resolve(outDirOpt), { recursive: true });

    // ---- แยก texture เป็นไฟล์จริง ----
    const textures = root.listTextures().filter((t) => t.getImage());
    const written = [];
    if (textures.length) {
      fs.mkdirSync(texDir, { recursive: true });
      const used = new Set();
      textures.forEach((tex, i) => {
        const img = tex.getImage();
        if (!img) return;
        const ext = extForMime(tex.getMimeType() || tex.getURI());
        let name = cleanName(tex.getName() || `texture_${i}`);
        name = name.replace(/\.[a-z0-9]{2,5}$/i, '');
        let fname = `${name}${ext}`;
        let n = 1;
        while (used.has(fname.toLowerCase())) fname = `${name}_${n++}${ext}`;
        used.add(fname.toLowerCase());
        fs.writeFileSync(path.join(texDir, fname), Buffer.from(img));
        written.push(fname);
      });
    }

    await (TEX_ONLY ? Promise.resolve() : io.write(out, doc));

    let primitives = 0;
    let verts = 0;
    for (const mesh of root.listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        primitives++;
        const pos = prim.getAttribute('POSITION');
        if (pos) verts += pos.getCount();
      }
    }

    console.log(`[ok] ${path.basename(file)}`);
    console.log(`     ext before : ${before.join(', ') || '-'}`);
    console.log(`     ext after  : ${after.join(', ') || '-'}`);
    console.log(`     primitives : ${primitives} | verts: ${verts.toLocaleString()} | textures: ${written.length}`);
    if (written.length) {
      console.log(`     texdir     : ${texDir}`);
      for (const f of written) console.log(`       - ${f}`);
    } else {
      console.log('     texdir     : ไม่มี texture ในไฟล์');
    }
    if (TEX_ONLY) {
      console.log('     (textures-only: ไม่ได้เขียนไฟล์ GLB)');
    } else {
      console.log(`     -> OPEN THIS IN BLENDER: ${out} (${(fs.statSync(out).size / 1024 / 1024).toFixed(2)} MB)`);
    }
  } catch (err) {
    failed++;
    console.error(`[fail] ${file}\n     ${err instanceof Error ? err.message : String(err)}`);
  }
}

process.exit(failed ? 2 : 0);
