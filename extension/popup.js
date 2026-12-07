/* Tripo Grabber — popup */

const $ = (id) => document.getElementById(id);
const hasChrome = typeof chrome !== 'undefined' && !!(chrome.tabs && chrome.runtime && chrome.runtime.sendMessage);

let tabId = null;
let items = [];
let showAux = false;
let supported = true;
let watcherState = { running: false, notInstalled: false, needReload: false };

const MODEL_KINDS = new Set(['GLB', 'GLTF', 'FBX', 'OBJ', 'USDZ', 'STL', 'PLY', '3MF', 'DAE', 'X3D', 'WRL', 'VRM', 'DRC', 'BLOB', 'MODEL']);

function fmtBytes(n) {
  if (!n) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let x = n;
  while (x >= 1024 && i < units.length - 1) {
    x /= 1024;
    i++;
  }
  return (x >= 100 ? x.toFixed(0) : x.toFixed(1)) + ' ' + units[i];
}

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

function fileNameOf(url) {
  try {
    const p = new URL(url).pathname;
    const n = decodeURIComponent(p.split('/').pop() || '');
    return n || hostOf(url) || 'file';
  } catch {
    return url.startsWith('blob:') ? 'blob (in-memory)' : url;
  }
}

function timeOf(t) {
  try {
    return new Date(t).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function kindClass(kind) {
  if (MODEL_KINDS.has(kind)) return 'model';
  if (kind === 'BLOB') return 'blob';
  if (kind === 'DRC') return 'drc';
  if (kind === 'TEX') return 'tex';
  if (kind === 'BIN') return 'bin';
  return '';
}

function visibleItems() {
  return items.filter((i) => showAux || !i.aux);
}

function render() {
  const list = $('list');
  const shown = visibleItems();

  $('count').textContent = String(items.filter((i) => !i.aux).length);
  $('downloadAll').disabled = shown.length === 0;

  $('hint').classList.toggle('hidden', shown.length > 0);

  list.textContent = '';

  if (!supported) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'แท็บนี้ไม่ใช่หน้า Tripo / Hyper3D — เปิด studio.tripo3d.ai หรือ hyper3d.ai ก่อน';
    list.appendChild(li);
    return;
  }

  if (shown.length === 0) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'ยังไม่พบไฟล์โมเดล';
    list.appendChild(li);
    return;
  }

  for (const item of shown) {
    const li = document.createElement('li');
    li.className = 'row';

    const kind = document.createElement('span');
    kind.className = 'kind ' + kindClass(item.kind);
    kind.textContent = item.kind.slice(0, 5);

    const meta = document.createElement('div');
    meta.className = 'meta';

    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = fileNameOf(item.url);
    name.title = item.url;

    const sub = document.createElement('div');
    sub.className = 'sub';
    const parts = [fmtBytes(item.size)];
    if (item.kind === 'DRC') parts.push('DRC → ต้องแปลงก่อน');
    if (item.pack === 'meshopt') {
      parts.push('meshopt ต้องแปลง');
      sub.classList.add('warn');
    }
    if (typeof item.tex === 'number') {
      parts.push(item.tex === 0 ? 'ไม่มี texture' : item.tex + ' tex');
      if (item.tex === 0) sub.classList.add('warn');
    }
    parts.push(timeOf(item.time));
    const host = hostOf(item.url);
    if (host) parts.push(host);
    sub.textContent = parts.join(' · ');

    meta.append(name, sub);

    const dl = document.createElement('button');
    dl.className = 'dl';
    dl.textContent = 'โหลด';
    dl.addEventListener('click', () => downloadItem(item, dl));

    const link = document.createElement('button');
    link.className = 'dl link';
    link.textContent = 'ลิงก์';
    link.title = 'คัดลอกลิงก์ไฟล์ (เอาไปวางใน fetch.bat)';
    link.addEventListener('click', () => copyLink(item));

    li.append(kind, meta, dl, link);

    if (item.dl && item.dl.id != null) {
      const open = document.createElement('button');
      open.className = 'dl open';
      open.textContent = 'เปิด';
      open.title = item.dl.filename || 'เปิดในโฟลเดอร์';
      open.addEventListener('click', () => openFile(item));
      li.append(open);
    }

    list.appendChild(li);
  }
}

async function copyLink(item) {
  if (!hasChrome) return;
  try {
    await navigator.clipboard.writeText(item.url);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = item.url;
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } catch {}
    ta.remove();
  }
  setStatus('คัดลอกลิงก์แล้ว — วางใน fetch.bat ได้เลย', false);
}

async function openFile(item) {
  if (!hasChrome || !item.dl) return;
  try {
    await chrome.runtime.sendMessage({ type: 'open-file', id: item.dl.id });
    setStatus('เปิดในโฟลเดอร์แล้ว', false);
  } catch (e) {
    setStatus('เปิดโฟลเดอร์ไม่สำเร็จ', true);
  }
}

async function downloadItem(item, btn) {
  if (!hasChrome || tabId == null) return;
  btn.disabled = true;
  btn.textContent = '…';
  setStatus('กำลังดาวน์โหลด ' + fileNameOf(item.url), false);

  try {
    const res = await chrome.runtime.sendMessage({
      type: 'download',
      tabId,
      url: item.url,
      filename: fileNameOf(item.url)
    });
    if (res && res.ok) {
      setStatus('เริ่มดาวน์โหลดแล้ว', false);
      setTimeout(refresh, 1500);
    } else setStatus('ล้มเหลว: ' + ((res && res.error) || 'unknown'), true);
  } catch (e) {
    setStatus('ล้มเหลว: ' + e, true);
  }

  btn.disabled = false;
  btn.textContent = 'โหลด';
}

function setStatus(text, isErr) {
  const el = $('status');
  el.textContent = text;
  el.classList.toggle('err', !!isErr);
  clearTimeout(setStatus._t);
  setStatus._t = setTimeout(() => {
    el.textContent = '';
  }, 6000);
}

async function refresh() {
  if (!hasChrome || tabId == null) return;
  try {
    const res = await chrome.runtime.sendMessage({ type: 'get-assets', tabId });
    if (res && res.ok) {
      items = res.items || [];
      supported = res.supported !== false;
      render();
    }
  } catch {}
}

function renderWatcher() {
  const dot = $('watcherDot');
  const txt = $('watcherText');
  const btn = $('watcherToggle');
  if (!dot || !txt || !btn) return;

  dot.className = 'wdot';
  btn.className = 'ghost';
  btn.disabled = false;

  if (watcherState.needReload) {
    dot.classList.add('warn');
    txt.textContent = 'Watcher: ต้อง Reload ส่วนขยายก่อน';
    btn.textContent = 'Reload';
    btn.classList.add('start');
    btn.title = 'รีโหลดส่วนขยายเพื่อรับไฟล์เวอร์ชันใหม่';
    return;
  }

  if (watcherState.notInstalled) {
    dot.classList.add('warn');
    txt.textContent = 'Watcher: ยังไม่ติดตั้ง (รัน install-native-host.bat)';
    btn.textContent = 'คัดลอก ID';
    btn.title = 'คัดลอก Extension ID เพื่อใช้กับ install-native-host.bat';
    return;
  }

  if (watcherState.running) {
    dot.classList.add('on');
    txt.textContent = 'Watcher: ทำงานเบื้องหลังอยู่';
    btn.textContent = 'หยุด Watcher';
    btn.classList.add('stop');
    btn.title = 'หยุดตัวแปลง GLB/texture เบื้องหลัง';
  } else {
    txt.textContent = 'Watcher: ปิดอยู่';
    btn.textContent = 'เปิด Watcher';
    btn.classList.add('start');
    btn.title = 'เปิด watch-fixed แบบซ่อนหน้าต่างให้ทำงานเบื้องหลัง';
  }
}

async function refreshWatcher() {
  if (!hasChrome) return;
  try {
    const res = await chrome.runtime.sendMessage({ type: 'watcher-status' });
    if (res && res.ok) {
      watcherState = { running: !!res.running, notInstalled: false, needReload: false };
    } else if (res && res.error === 'unknown-message') {
      watcherState = { running: false, notInstalled: false, needReload: true };
    } else {
      watcherState = { running: false, notInstalled: !!(res && res.notInstalled), needReload: false };
    }
  } catch {
    watcherState = { running: false, notInstalled: true, needReload: false };
  }
  renderWatcher();
}

async function init() {
  if (!hasChrome) {
    // เปิดไฟล์ตรง ๆ (โหมดดูตัวอย่าง UI)
    items = [];
    render();
    return;
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab ? tab.id : null;
  if (tab && tab.url && !/^https:\/\/([a-z0-9-]+\.)*(tripo3d\.(ai|com)|hyper3d\.(ai|com))\//i.test(tab.url)) {
    supported = false;
  }

  await refresh();
  refreshWatcher();

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg) return;
    if (msg.type === 'assets-updated' && msg.tabId === tabId) refresh();
    if (msg.type === 'downloads-updated' && msg.tabId === tabId) refresh();
    if (msg.type === 'page-download-result') {
      if (msg.ok) setStatus('ดาวน์โหลดผ่านหน้าเว็บสำเร็จ', false);
      else setStatus('โหลดไม่สำเร็จ — signed URL อาจหมดอายุ กด Export ใหม่', true);
    }
  });
}

$('watcherToggle').addEventListener('click', async () => {
  if (!hasChrome) return;
  const btn = $('watcherToggle');

  if (watcherState.needReload) {
    chrome.runtime.reload();
    return;
  }

  if (watcherState.notInstalled) {
    const id = chrome.runtime.id || '';
    try {
      await navigator.clipboard.writeText(id);
      setStatus('คัดลอก ID แล้ว (' + id + ') — รัน install-native-host.bat ครั้งเดียว', false);
    } catch {
      setStatus('รัน install-native-host.bat ในโฟลเดอร์โปรเจกต์ (ID: ' + id + ')', true);
    }
    return;
  }

  btn.disabled = true;
  const action = watcherState.running ? 'watcher-stop' : 'watcher-start';
  btn.textContent = watcherState.running ? 'กำลังหยุด…' : 'กำลังเปิด…';
  try {
    const res = await chrome.runtime.sendMessage({ type: action });
    if (res && res.ok) {
      watcherState = { running: !!res.running, notInstalled: false };
      setStatus(
        res.running
          ? 'เปิด Watcher เบื้องหลังแล้ว (ซ่อนหน้าต่างอัตโนมัติ)'
          : 'หยุด Watcher แล้ว',
        false
      );
    } else {
      watcherState = { running: false, notInstalled: !!(res && res.notInstalled) };
      setStatus('ไม่สำเร็จ: ' + ((res && res.error) || 'unknown'), true);
    }
  } catch (e) {
    setStatus('ไม่สำเร็จ: ' + e, true);
  }
  renderWatcher();
});

$('showAux').addEventListener('change', (e) => {
  showAux = e.target.checked;
  render();
});

$('rescan').addEventListener('click', async () => {
  if (!hasChrome || tabId == null) return;
  await chrome.runtime.sendMessage({ type: 'rescan', tabId }).catch(() => {});
  setStatus('สแกนไฟล์ที่โหลดแล้ว…', false);
  setTimeout(refresh, 700);
});

$('clear').addEventListener('click', async () => {
  if (!hasChrome || tabId == null) return;
  await chrome.runtime.sendMessage({ type: 'clear', tabId }).catch(() => {});
  items = [];
  render();
  setStatus('ล้างรายการแท็บนี้แล้ว', false);
});

$('clearAll').addEventListener('click', async () => {
  if (!hasChrome) return;
  try {
    const res = await chrome.runtime.sendMessage({ type: 'clear-all' });
    items = [];
    render();
    setStatus(res && res.ok ? `ล้างทั้งหมดแล้ว (${res.cleared} แท็บ)` : 'ล้างไม่สำเร็จ', !(res && res.ok));
  } catch (e) {
    setStatus('ล้างไม่สำเร็จ: ' + e, true);
  }
});

$('openFolder').addEventListener('click', async () => {
  if (!hasChrome) return;
  try {
    await chrome.runtime.sendMessage({ type: 'open-folder' });
    setStatus('เปิดโฟลเดอร์ดาวน์โหลดแล้ว', false);
  } catch (e) {
    setStatus('เปิดโฟลเดอร์ไม่สำเร็จ', true);
  }
});

$('downloadAll').addEventListener('click', async () => {
  if (!hasChrome || tabId == null) return;
  setStatus('กำลังส่งคิวดาวน์โหลด…', false);
  try {
    const res = await chrome.runtime.sendMessage({ type: 'download-all', tabId });
    if (res && res.ok) setStatus('เริ่มดาวน์โหลด ' + res.count + ' ไฟล์', false);
    else setStatus('ล้มเหลว', true);
  } catch (e) {
    setStatus('ล้มเหลว: ' + e, true);
  }
});

init();
