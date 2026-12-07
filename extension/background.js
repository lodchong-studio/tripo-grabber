/* Tripo Grabber — background service worker
 * รวมรายการไฟล์ที่ดักได้ต่อแท็บ แล้วสั่งดาวน์โหลดผ่าน chrome.downloads
 * ถ้าโหลดตรงไม่ผ่าน (เช่น signed URL ต้องมี referer) จะ fallback ไปดึงในหน้าเว็บ
 */

const MAX_PER_TAB = 400;
const SUPPORTED_URL_RE = /^https:\/\/([a-z0-9-]+\.)*(tripo3d\.(ai|com)|hyper3d\.(ai|com))\//i;

const EXT_KIND = {
  glb: 'GLB', gltf: 'GLTF', fbx: 'FBX', obj: 'OBJ', usdz: 'USDZ',
  stl: 'STL', ply: 'PLY', '3mf': '3MF', dae: 'DAE', x3d: 'X3D',
  wrl: 'WRL', vrm: 'VRM', bin: 'BIN', drc: 'DRC'
};
const MODEL_EXT_RE = /\.(glb|gltf|fbx|obj|usdz|stl|ply|3mf|dae|x3d|wrl|vrm|bin|drc)(?=$|[?#])/i;
const MODEL_CT_RE = /(gltf-binary|gltf\+json|^model\/|octet-stream)/i;

/** @type {Map<number, Map<string, any>>} */
const state = new Map();
/** @type {Map<number, {url:string, filename:string, tabId:number}>} */
const pendingDownloads = new Map();
/** @type {Map<number, boolean>} */
const supportedTab = new Map();

/* ---------- helpers ---------- */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function tabIdOf(sender) {
  return sender && sender.tab ? sender.tab.id : undefined;
}

function extOf(url) {
  try {
    const m = new URL(url).pathname.toLowerCase().match(/\.([a-z0-9]{2,5})$/);
    return m ? m[1] : '';
  } catch {
    return '';
  }
}

function classify(item) {
  if (item.blob) return 'BLOB';
  const ext = extOf(item.url);
  if (EXT_KIND[ext]) return EXT_KIND[ext];
  const ct = (item.contentType || '').toLowerCase();
  if (ct.includes('gltf-binary')) return 'GLB';
  if (ct.includes('gltf+json')) return 'GLTF';
  if (ct.startsWith('model/')) return 'MODEL';
  if (ct.startsWith('image/')) return 'TEX';
  return 'FILE';
}

function keyFor(item) {
  if (!item.url) return '';
  if (item.url.startsWith('blob:')) return item.url;
  try {
    const u = new URL(item.url);
    return u.origin + u.pathname;
  } catch {
    return item.url;
  }
}

function filenameFrom(url, fallbackExt) {
  try {
    const u = new URL(url);
    let name = decodeURIComponent((u.pathname.split('/').pop() || '').trim());
    name = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').slice(0, 120);
    if (!/\.[a-z0-9]{2,5}$/i.test(name)) name = (name || 'model') + (fallbackExt || '.glb');
    return name || 'model.glb';
  } catch {
    return 'model' + (fallbackExt || '.glb');
  }
}

const MODEL_FILE_RE = /\.(glb|gltf|fbx|obj|usdz|stl|ply|3mf|dae|x3d|wrl|vrm|drc)$/i;
const GENERIC_BASE = new Set(['model', 'scene', 'mesh', 'asset', 'untitled', 'download', 'file']);

// โมเดล 1 ชิ้น = 1 โฟลเดอร์ (watcher จะเติม textures/ เข้าไปในโฟลเดอร์เดียวกัน)
function packagePath(filename) {
  if (!MODEL_FILE_RE.test(filename)) return 'tripo-grabber/' + filename;
  const base = filename.replace(/\.[a-z0-9]{2,5}$/i, '');
  let dir = base;
  if (GENERIC_BASE.has(base.toLowerCase())) {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    dir = `${base}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  }
  return `tripo-grabber/${dir}/${filename}`;
}

async function isSupportedTab(tabId) {
  if (tabId == null || tabId < 0) return false;
  if (supportedTab.has(tabId)) return supportedTab.get(tabId);
  let v = false;
  try {
    const t = await chrome.tabs.get(tabId);
    v = SUPPORTED_URL_RE.test(t.url || '');
  } catch {
    v = false;
  }
  supportedTab.set(tabId, v);
  return v;
}

/* ---------- state ---------- */

async function loadTab(tabId) {
  if (state.has(tabId)) return state.get(tabId);
  const m = new Map();
  const key = 'tab:' + tabId;
  try {
    const obj = await chrome.storage.session.get(key);
    for (const item of obj[key] || []) m.set(item.key, item);
  } catch {}
  state.set(tabId, m);
  return m;
}

async function persist(tabId) {
  const m = state.get(tabId);
  if (!m) return;
  const arr = [...m.values()].sort((a, b) => b.time - a.time).slice(0, MAX_PER_TAB);
  try {
    await chrome.storage.session.set({ ['tab:' + tabId]: arr });
  } catch {}
}

function modelItems(m) {
  return [...m.values()].filter((i) => !i.aux);
}

async function updateBadge(tabId) {
  const m = state.get(tabId);
  if (!m) return;
  const n = modelItems(m).length;
  try {
    await chrome.action.setBadgeBackgroundColor({ tabId, color: '#2f6bff' });
    await chrome.action.setBadgeText({ tabId, text: n ? String(Math.min(n, 99)) : '' });
  } catch {}
}

function notify(tabId) {
  chrome.runtime.sendMessage({ type: 'assets-updated', tabId }).catch(() => {});
}

function isSceneHelper(url) {
  try {
    const u = new URL(url);
    if (!/^([a-z0-9-]+\.)*(hyper3d\.(ai|com)|tripo3d\.(ai|com))$/i.test(u.host)) return false;
    const base = (u.pathname.split('/').pop() || '').toLowerCase();
    return /^(ground|grid|floor|stage|environment|backdrop|plane|shadow)\.(glb|gltf|fbx|obj|usdz)$/.test(base);
  } catch {
    return false;
  }
}

async function addItem(tabId, raw) {
  if (tabId == null || tabId < 0 || !raw || !raw.url) return;
  if (!(await isSupportedTab(tabId))) return;

  const kind = classify(raw);
  const size = Number(raw.size) || 0;
  const tex = typeof raw.tex === 'number' ? raw.tex : undefined;
  const pack = typeof raw.pack === 'string' ? raw.pack : undefined;

  // กรอง noise: ไฟล์ generic ที่เล็กเกินไปไม่เก็บ
  if (kind === 'FILE' && size > 0 && size < 100000) return;
  if (kind === 'TEX' && size > 0 && size < 20000) return;

  const m = await loadTab(tabId);
  const key = keyFor(raw);
  const prev = m.get(key);

  if (
    prev &&
    prev.kind === kind &&
    prev.size === size &&
    prev.url === raw.url &&
    (tex === undefined || prev.tex === tex) &&
    (pack === undefined || prev.pack === pack)
  ) {
    return;
  }

  const item = {
    key,
    // เก็บ URL ล่าสุดเสมอ — signed URL เก่าจะหมดอายุ
    url: raw.url,
    kind,
    contentType: raw.contentType || (prev && prev.contentType) || '',
    size: size || (prev && prev.size) || 0,
    tex: tex !== undefined ? tex : prev ? prev.tex : undefined,
    pack: pack !== undefined ? pack : prev ? prev.pack : undefined,
    source: raw.source || 'net',
    aux: kind === 'TEX' || kind === 'BIN' || isSceneHelper(raw.url),
    time: (prev && prev.time) || Date.now()
  };

  m.delete(key);
  m.set(key, item);

  while (m.size > MAX_PER_TAB) {
    const oldest = [...m.values()].sort((a, b) => a.time - b.time)[0];
    if (!oldest) break;
    m.delete(oldest.key);
  }

  await persist(tabId);
  await updateBadge(tabId);
  notify(tabId);
}

/* ---------- download ---------- */

/** @type {Map<string, {key:string, id:number, filename:string, time:number}>} */
const recentDownloads = new Map();
let downloadsLoaded = false;

async function loadDownloads() {
  if (downloadsLoaded) return;
  downloadsLoaded = true;
  try {
    const obj = await chrome.storage.session.get('downloads');
    for (const d of obj.downloads || []) recentDownloads.set(d.key, d);
  } catch {}
}

async function persistDownloads() {
  const arr = [...recentDownloads.values()].sort((a, b) => b.time - a.time).slice(0, 100);
  try {
    await chrome.storage.session.set({ downloads: arr });
  } catch {}
}

async function startDownload(tabId, url, filename) {
  const safeName = filename || filenameFrom(url);
  const path = packagePath(safeName);

  if (url.startsWith('blob:') || url.startsWith('data:')) {
    try {
      await chrome.tabs.sendMessage(tabId, { type: 'page-download', url, filename: safeName });
      return { ok: true, via: 'page-blob' };
    } catch (err) {
      return { ok: false, error: 'ไม่พบสคริปต์ในหน้านี้ — reload หน้าแล้วลองใหม่' };
    }
  }

  try {
    const id = await chrome.downloads.download({
      url,
      filename: path,
      conflictAction: 'uniquify',
      saveAs: false
    });
    pendingDownloads.set(id, { url, filename: safeName, tabId, key: keyFor({ url }) });
    return { ok: true, via: 'downloads', id };
  } catch (err) {
    await chrome.tabs.sendMessage(tabId, { type: 'page-download', url, filename: safeName });
    return { ok: true, via: 'page-fetch', note: String(err) };
  }
}

chrome.downloads.onChanged.addListener((delta) => {
  if (!delta.state) return;
  const p = pendingDownloads.get(delta.id);
  if (!p) return;

  if (delta.state.current === 'complete') {
    pendingDownloads.delete(delta.id);
    (async () => {
      let filename = p.filename;
      try {
        const [info] = await chrome.downloads.search({ id: delta.id });
        if (info && info.filename) filename = info.filename;
      } catch {}
      await loadDownloads();
      recentDownloads.set(p.key, { key: p.key, id: delta.id, filename, time: Date.now() });
      await persistDownloads();
      chrome.runtime.sendMessage({ type: 'downloads-updated', tabId: p.tabId }).catch(() => {});
    })();
    return;
  }
  if (delta.state.current === 'interrupted') {
    pendingDownloads.delete(delta.id);
    chrome.tabs
      .sendMessage(p.tabId, { type: 'page-download', url: p.url, filename: p.filename })
      .catch(() => {});
  }
});

/* ---------- network capture ---------- */

chrome.webRequest.onHeadersReceived.addListener(
  (d) => {
    if (d.tabId == null || d.tabId < 0) return;

    const headers = {};
    for (const h of d.responseHeaders || []) headers[h.name.toLowerCase()] = h.value;
    const ct = headers['content-type'] || '';
    const len = parseInt(headers['content-length'] || '0', 10) || 0;
    const disposition = headers['content-disposition'] || '';
    const url = d.url || '';

    const byUrl = MODEL_EXT_RE.test(url);
    const byCt = MODEL_CT_RE.test(ct);
    const byDisposition = MODEL_EXT_RE.test(disposition);

    if (!byUrl && !byCt && !byDisposition) return;
    // octet-stream ที่ไม่มีนามสกุลและเล็กมาก = ไม่ใช่โมเดล
    if (!byUrl && /octet-stream/i.test(ct) && !byDisposition && len > 0 && len < 50000) return;

    addItem(d.tabId, { url, contentType: ct, size: len || undefined, source: 'net' }).catch(() => {});
  },
  { urls: ['<all_urls>'] }
);

/* ---------- tab lifecycle ---------- */

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!changeInfo.url && changeInfo.status !== 'complete') return;
  const url = changeInfo.url || (tab && tab.url) || '';
  supportedTab.set(tabId, SUPPORTED_URL_RE.test(url));
});

chrome.tabs.onActivated.addListener((info) => {
  updateBadge(info.tabId).catch(() => {});
});

chrome.tabs.onRemoved.addListener((tabId) => {
  supportedTab.delete(tabId);
  state.delete(tabId);
  chrome.storage.session.remove('tab:' + tabId).catch(() => {});
});

const NATIVE_HOST = 'com.tripo_grabber.watcher';

function callNativeHost(cmd) {
  return new Promise((resolve) => {
    if (!chrome.runtime || !chrome.runtime.sendNativeMessage) {
      resolve({ ok: false, notInstalled: true, error: 'nativeMessaging ไม่พร้อมใช้งาน' });
      return;
    }
    try {
      chrome.runtime.sendNativeMessage(NATIVE_HOST, { cmd }, (res) => {
        const err = chrome.runtime.lastError;
        if (err) {
          const msg = err.message || String(err);
          const notInstalled = /not found|forbidden|exited|access/i.test(msg);
          resolve({ ok: false, notInstalled, error: msg });
        } else {
          resolve(res || { ok: false, error: 'empty-response' });
        }
      });
    } catch (e) {
      resolve({ ok: false, notInstalled: true, error: String(e) });
    }
  });
}

/* ---------- messages ---------- */

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      switch (msg && msg.type) {
        case 'asset': {
          const tabId = tabIdOf(sender);
          if (tabId != null) await addItem(tabId, msg.payload || {});
          sendResponse({ ok: true });
          break;
        }
        case 'get-assets': {
          const tabId = msg.tabId;
          const m = await loadTab(tabId);
          await loadDownloads();
          sendResponse({
            ok: true,
            supported: await isSupportedTab(tabId),
            items: [...m.values()]
              .sort((a, b) => b.time - a.time)
              .map((it) => ({ ...it, dl: recentDownloads.get(it.key) || null }))
          });
          break;
        }
        case 'download': {
          sendResponse(await startDownload(msg.tabId, msg.url, msg.filename));
          break;
        }
        case 'download-all': {
          const m = await loadTab(msg.tabId);
          const list = modelItems(m).sort((a, b) => a.time - b.time);
          let n = 0;
          for (const it of list) {
            try {
              await startDownload(msg.tabId, it.url, filenameFrom(it.url));
              n++;
              await sleep(200);
            } catch {}
          }
          sendResponse({ ok: true, count: n });
          break;
        }
        case 'clear': {
          state.delete(msg.tabId);
          await chrome.storage.session.remove('tab:' + msg.tabId);
          await updateBadge(msg.tabId);
          sendResponse({ ok: true });
          break;
        }
        case 'clear-all': {
          const all = await chrome.storage.session.get(null);
          const ids = new Set([...state.keys()]);
          for (const k of Object.keys(all)) {
            const m = k.match(/^tab:(\d+)$/);
            if (m) ids.add(Number(m[1]));
          }
          state.clear();
          const keys = Object.keys(all).filter((k) => k.startsWith('tab:'));
          if (keys.length) await chrome.storage.session.remove(keys);
          for (const id of ids) {
            try {
              await chrome.action.setBadgeText({ tabId: id, text: '' });
            } catch {}
          }
          sendResponse({ ok: true, cleared: ids.size });
          break;
        }
        case 'open-file': {
          try {
            if (msg.id != null) {
              await chrome.downloads.show(msg.id);
            } else {
              chrome.downloads.showDefaultFolder();
            }
            sendResponse({ ok: true });
          } catch (e) {
            chrome.downloads.showDefaultFolder();
            sendResponse({ ok: true, fallback: true });
          }
          break;
        }
        case 'open-folder': {
          chrome.downloads.showDefaultFolder();
          sendResponse({ ok: true });
          break;
        }
        case 'watcher-status': {
          sendResponse(await callNativeHost('status'));
          break;
        }
        case 'watcher-start': {
          sendResponse(await callNativeHost('start'));
          break;
        }
        case 'watcher-stop': {
          sendResponse(await callNativeHost('stop'));
          break;
        }
        case 'rescan': {
          try {
            await chrome.tabs.sendMessage(msg.tabId, { type: 'rescan' });
          } catch {}
          sendResponse({ ok: true });
          break;
        }
        case 'page-download-result': {
          const p = msg.payload || {};
          chrome.runtime
            .sendMessage({
              type: 'page-download-result',
              ok: p.type === 'download-started',
              error: p.error || '',
              url: p.url || ''
            })
            .catch(() => {});
          sendResponse({ ok: true });
          break;
        }
        default:
          sendResponse({ ok: false, error: 'unknown-message' });
      }
    } catch (e) {
      sendResponse({ ok: false, error: String(e) });
    }
  })();
  return true;
});
