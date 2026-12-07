/* ตรวจโครงสร้าง GLB ว่า geometry/texture ข้างในมีอะไรบ้าง
 * ใช้: node inspect-glb.js <file.glb>
 */
const fs = require('fs');

const file = process.argv[2];
if (!file) {
  console.error('usage: node inspect-glb.js <file.glb>');
  process.exit(1);
}

const buf = fs.readFileSync(file);

if (buf.length < 20 || buf.toString('ascii', 0, 4) !== 'glTF') {
  console.error('ไม่ใช่ไฟล์ GLB (magic ไม่ตรง) — อาจเป็น Draco .drc หรือไฟล์อื่น');
  process.exit(2);
}

const version = buf.readUInt32LE(4);
const total = buf.readUInt32LE(8);

let offset = 12;
let json = null;
const chunks = [];

while (offset + 8 <= buf.length) {
  const len = buf.readUInt32LE(offset);
  const type = buf.readUInt32LE(offset + 4);
  const typeName =
    type === 0x4e4f534a ? 'JSON' : type === 0x004e4942 ? 'BIN' : '0x' + type.toString(16);
  chunks.push({ type: typeName, length: len });
  if (typeName === 'JSON' && !json) {
    json = JSON.parse(buf.toString('utf8', offset + 8, offset + 8 + len));
  }
  offset += 8 + len;
}

const g = json || {};
const images = g.images || [];
const textures = g.textures || [];
const materials = g.materials || [];
const meshes = g.meshes || [];

function bufferViewSize(i) {
  const bv = (g.bufferViews || [])[i];
  return bv ? bv.byteLength : 0;
}

console.log('file      :', file);
console.log('size      :', (buf.length / 1024 / 1024).toFixed(2), 'MB  (header says', (total / 1024 / 1024).toFixed(2), 'MB)');
console.log('glTF ver  :', version, '| generator:', (g.asset && g.asset.generator) || '?');
console.log('chunks    :', chunks.map((c) => `${c.type}:${c.length}`).join('  '));
console.log('extensions:', (g.extensionsUsed || []).join(', ') || '-');
console.log('required  :', (g.extensionsRequired || []).join(', ') || '-');

let tris = 0;
let verts = 0;
const attrSet = new Set();
for (const m of meshes) {
  for (const p of m.primitives || []) {
    const posIdx = p.attributes && p.attributes.POSITION;
    const acc = (g.accessors || [])[posIdx];
    if (acc && acc.count) verts += acc.count;
    for (const k of Object.keys(p.attributes || {})) attrSet.add(k);
    if (p.indices != null) {
      const ia = (g.accessors || [])[p.indices];
      if (ia && ia.count) tris += ia.count / 3;
    }
  }
}

console.log('attributes:', [...attrSet].join(', ') || '-');

console.log('meshes    :', meshes.length, '| verts:', verts.toLocaleString(), '| tris ~', Math.round(tris).toLocaleString());
console.log('materials :', materials.length);
for (const [i, m] of materials.entries()) {
  const pbr = m.pbrMetallicRoughness || {};
  const flags = [];
  if (pbr.baseColorTexture) flags.push('baseColorTex');
  if (pbr.metallicRoughnessTexture) flags.push('mrTex');
  if (m.normalTexture) flags.push('normalTex');
  if (m.emissiveTexture) flags.push('emissiveTex');
  if (pbr.baseColorFactor) flags.push('baseColorFactor=' + pbr.baseColorFactor.map((n) => n.toFixed(2)).join(','));
  if (m.extensions && m.extensions.KHR_materials_pbrSpecularGlossiness) flags.push('specGloss');
  console.log(`  [${i}] ${m.name || '(unnamed)'} -> ${flags.join(', ') || 'ไม่มี texture'}`);
}
console.log('textures  :', textures.length, '| images:', images.length);
for (const [i, img] of images.entries()) {
  const size = img.bufferView != null ? bufferViewSize(img.bufferView) : 0;
  console.log(`  [${i}] mime=${img.mimeType || '?'} name=${img.name || '-'} bytes=${size ? (size / 1024).toFixed(0) + ' KB' : 'n/a'}`);
}
if (!images.length) {
  console.log('  >> ไม่มีรูปภาพ/เท็กซ์เจอร์ฝังอยู่ในไฟล์เลย');
}
