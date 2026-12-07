/* Tripo Grabber — Chrome/Edge Native Messaging Host
 * ให้ส่วนขยายสั่งเปิด/ปิด/เช็กสถานะ watch-glb.mjs แบบซ่อนหน้าต่าง (ทำงานเบื้องหลัง)
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const WATCH_SCRIPT = path.join(HERE, 'watch-glb.mjs');
const PID_FILE = path.join(HERE, 'watch.pid');
const DEFAULT_DOWNLOADS = path.join(ROOT, 'downloads');

function isPidAlive(pid) {
  if (!pid || !Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function getRunningPid() {
  try {
    const raw = fs.readFileSync(PID_FILE, 'utf8').trim();
    const pid = parseInt(raw, 10);
    if (isPidAlive(pid)) return pid;
  } catch {}
  return null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function startWatcher(downloadsDir) {
  const existing = getRunningPid();
  if (existing) {
    return { ok: true, running: true, pid: existing, already: true };
  }

  const targetDir = downloadsDir || DEFAULT_DOWNLOADS;
  try {
    fs.mkdirSync(targetDir, { recursive: true });
  } catch {}

  const child = spawn(process.execPath, [WATCH_SCRIPT, targetDir, '--replace'], {
    cwd: ROOT,
    detached: true,
    stdio: 'ignore',
    windowsHide: true
  });
  child.unref();

  for (let i = 0; i < 15; i++) {
    await sleep(100);
    const pid = getRunningPid();
    if (pid) return { ok: true, running: true, pid };
  }

  if (isPidAlive(child.pid)) {
    return { ok: true, running: true, pid: child.pid };
  }
  return { ok: false, running: false, error: 'ไม่สามารถเริ่ม watcher ได้ (ตรวจสอบ Node.js / tools/watch.log)' };
}

function stopWatcher() {
  const pid = getRunningPid();
  if (!pid) {
    try {
      fs.unlinkSync(PID_FILE);
    } catch {}
    return { ok: true, running: false };
  }
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true });
    } else {
      process.kill(pid, 'SIGTERM');
    }
  } catch {}
  try {
    fs.unlinkSync(PID_FILE);
  } catch {}
  return { ok: true, running: false };
}

function sendMessage(obj) {
  const json = Buffer.from(JSON.stringify(obj), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(json.length, 0);
  process.stdout.write(Buffer.concat([header, json]));
}

async function handle(msg) {
  const cmd = msg && msg.cmd;
  if (cmd === 'status') {
    const pid = getRunningPid();
    return { ok: true, running: !!pid, pid };
  }
  if (cmd === 'start') {
    return await startWatcher(msg.downloadsDir);
  }
  if (cmd === 'stop') {
    return stopWatcher();
  }
  return { ok: false, error: 'unknown command: ' + String(cmd) };
}

let buf = Buffer.alloc(0);

process.stdin.on('data', (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  while (buf.length >= 4) {
    const len = buf.readUInt32LE(0);
    if (buf.length < 4 + len) break;
    const raw = buf.subarray(4, 4 + len).toString('utf8');
    buf = buf.subarray(4 + len);
    let msg = {};
    try {
      msg = JSON.parse(raw);
    } catch {}
    handle(msg)
      .then((res) => sendMessage(res))
      .catch((err) => sendMessage({ ok: false, error: String(err) }));
  }
});

process.stdin.on('end', () => process.exit(0));
