/* เฝ้าโฟลเดอร์ดาวน์โหลด: เจอ GLB ใหม่ที่เป็น meshopt/draco → แปลงเป็น *_fixed.glb ให้อัตโนมัติ
 * ใช้: node tools/watch-glb.mjs [โฟลเดอร์] [--all]
 *      (ไม่ใส่โฟลเดอร์ = <project>\downloads)
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX_SCRIPT = path.join(HERE, 'fix-glb.mjs');
const LOG_FILE = path.join(HERE, 'watch.log');
const args = process.argv.slice(2);
const CONVERT_ALL = args.includes('--all');
const REPLACE = args.includes('--replace');
const ROOT = path.resolve(args.find((a) => !a.startsWith('--')) || path.join(HERE, '..', 'downloads'));
const POLL_MS = 2500;
const MAX_DEPTH = 2;

/** @type {Map<string, number>} path -> mtime ที่จัดการไปแล้ว */
const handled = new Map();
/** @type {Map<string, {size:number, mtimeMs:number}>} */
const seen = new Map();
const running = new Set();

const log = (...a) => {
  const line = `[${new Date().toLocaleTimeString('th-TH', { hour12: false })}] ${a.join(' ')}`;
  console.log(line);
  try {
    fs.appendFileSync(LOG_FILE, line + '\n');
  } catch {}
};

function listGlbs(dir, depth = 0, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (depth < MAX_DEPTH) listGlbs(p, depth + 1, out);
    } else if (/\.glb$/i.test(e.name) && !/(_fixed|_original)(_\d+)?\.glb$/i.test(e.name)) {
      out.push(p);
    }
  }
  return out;
}

function readExtensions(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(20);
    if (fs.readSync(fd, head, 0, 20, 0) < 20) return null;
    if (head.toString('ascii', 0, 4) !== 'glTF') return null;
    const jsonLen = head.readUInt32LE(12);
    if (!jsonLen || jsonLen > 8 * 1024 * 1024) return null;
    const json = Buffer.alloc(jsonLen);
    let off = 0;
    while (off < jsonLen) {
      const n = fs.readSync(fd, json, off, jsonLen - off, 20 + off);
      if (!n) return null;
      off += n;
    }
    const g = JSON.parse(json.toString('utf8'));
    return new Set([...(g.extensionsRequired || []), ...(g.extensionsUsed || [])]);
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
  }
}

function targetDirFor(file) {
  const dir = path.dirname(file);
  const base = path.basename(file).replace(/\.glb$/i, '');
  const dirName = path.basename(dir).toLowerCase();
  // อยู่ในโฟลเดอร์ของตัวเองแล้ว (รวมกรณี Chrome เติม " (1)" ให้ชื่อไฟล์)
  const sameFolder = dirName.length > 2 && base.toLowerCase().startsWith(dirName);
  return { targetDir: sameFolder ? dir : path.join(dir, base), base };
}

function convert(file) {
  running.add(file);
  const { targetDir, base } = targetDirFor(file);
  log('ต้องคลาย:', path.basename(file));

  try {
    fs.mkdirSync(targetDir, { recursive: true });
  } catch {}

  const fixArgs = [FIX_SCRIPT, file, '--out', targetDir, '--texdir', path.join(targetDir, 'textures')];

  execFile(process.execPath, fixArgs, { windowsHide: true }, (err, stdout, stderr) => {
    running.delete(file);
    if (err) {
      const msg = String(stderr || err.message || '').trim().split('\n').pop();
      log('แปลงไม่สำเร็จ:', path.basename(file), '-', msg);
      return;
    }

    const fixed = path.join(targetDir, `${base}_fixed.glb`);
    const finalPath = path.join(targetDir, `${base}.glb`);
    const texCount = (String(stdout).match(/\n\s+- /g) || []).length;

    try {
      if (REPLACE) {
        let backup = path.join(targetDir, `${base}_original.glb`);
        if (fs.existsSync(backup)) backup = path.join(targetDir, `${base}_original_${Date.now()}.glb`);
        const source = path.resolve(file) === path.resolve(finalPath) ? finalPath : file;
        fs.renameSync(source, backup);
        fs.renameSync(fixed, finalPath);

        const st = fs.statSync(finalPath);
        handled.set(finalPath, st.mtimeMs);
        seen.set(finalPath, { size: st.size, mtimeMs: st.mtimeMs });
        if (path.resolve(file) !== path.resolve(finalPath)) {
          handled.delete(file);
          seen.delete(file);
        }
        log(`เสร็จ → ${path.relative(ROOT, targetDir)}\\ (texture ${texCount} ไฟล์)`);
      } else {
        log('แปลงเสร็จ →', path.basename(fixed));
      }
    } catch (e) {
      log('จัดโฟลเดอร์ไม่สำเร็จ:', path.basename(file), '-', String((e && e.message) || e));
    }
  });
}

function scan() {
  if (!fs.existsSync(ROOT)) return;
  const files = listGlbs(ROOT);
  const present = new Set(files);
  for (const f of [...seen.keys()]) if (!present.has(f)) seen.delete(f);

  for (const f of files) {
    if (running.has(f)) continue;

    let st;
    try {
      st = fs.statSync(f);
    } catch {
      continue;
    }
    if (!st.size) continue;

    if (handled.get(f) === st.mtimeMs) continue;

    const prev = seen.get(f);
    seen.set(f, { size: st.size, mtimeMs: st.mtimeMs });
    if (!prev || prev.size !== st.size || prev.mtimeMs !== st.mtimeMs) continue; // รอให้นิ่ง 2 รอบ

    const ext = readExtensions(f);
    if (!ext) continue; // ยังเขียนไม่เสร็จ หรือไม่ใช่ GLB → ลองรอบหน้า

    handled.set(f, st.mtimeMs);
    if (ext.has('EXT_meshopt_compression')) convert(f);
    else if (ext.has('KHR_draco_mesh_compression')) log('ข้าม (Draco เปิดใน Blender ได้อยู่แล้ว):', path.basename(f));
    else log('ไม่ต้องแปลง (GLB ปกติ):', path.basename(f));
  }
}

if (!fs.existsSync(FIX_SCRIPT)) {
  console.error('ไม่พบ tools/fix-glb.mjs');
  process.exit(1);
}

console.log('');
console.log('  Tripo Grabber - auto GLB fixer');
console.log(`  เฝ้าโฟลเดอร์: ${ROOT}`);
console.log('  ไฟล์ GLB ใหม่ที่มี meshopt/draco → แปลงให้เอง');
if (REPLACE) {
  console.log('  โหมด --replace: สลับไฟล์ที่แปลงแล้วทับชื่อเดิม (เก็บต้นฉบับเป็น *_original.glb)');
}
console.log('  log: tools\\watch.log');
console.log('  ปิดหน้าต่างนี้ = หยุดทำงาน');
console.log('');

const PID_FILE = path.join(HERE, 'watch.pid');

// กันเปิด watcher ซ้อน (สองตัวจะแย่งกันแปลงไฟล์เดียวกัน)
try {
  const oldPid = parseInt(fs.readFileSync(PID_FILE, 'utf8'), 10);
  if (oldPid && oldPid !== process.pid) {
    try {
      process.kill(oldPid, 0);
      console.error(`มี watcher รันอยู่แล้ว (PID ${oldPid}) — ปิดตัวเดิมก่อน หรือใช้ stop-watcher.bat`);
      process.exit(3);
    } catch {}
  }
} catch {}

const initial = listGlbs(ROOT);
try {
  fs.writeFileSync(PID_FILE, String(process.pid));
} catch {}
if (!CONVERT_ALL) {
  for (const f of initial) {
    try {
      const st = fs.statSync(f);
      handled.set(f, st.mtimeMs);
      seen.set(f, { size: st.size, mtimeMs: st.mtimeMs });
    } catch {}
  }
}
log(`พร้อมทำงาน (ข้ามไฟล์เดิม ${CONVERT_ALL ? 0 : initial.length} ไฟล์)`);

scan();
setInterval(scan, POLL_MS);

process.on('SIGINT', () => {
  console.log('\nหยุด watcher แล้ว');
  process.exit(0);
});
