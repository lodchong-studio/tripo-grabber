/* Tripo Grabber — hook.js (MAIN world, document_start)
 * ดัก fetch / XHR / createObjectURL ในหน้าเว็บ แล้วรายงาน URL ของไฟล์ที่โหลด
 * ไม่มีการแก้ไขข้อมูลใด ๆ ของเว็บ — เป็นการอ่านอย่างเดียว
 */
(() => {
  const FLAG = '__tripo_grabber_hook__';
  if (window[FLAG]) return;
  window[FLAG] = true;

  const EXT_RE = /\.(glb|gltf|fbx|obj|usdz|stl|ply|3mf|dae|x3d|wrl|vrm|bin|drc)(?=$|[?#])/i;
  const MODEL_CT_RE = /(gltf-binary|gltf\+json|^model\/|octet-stream|application\/draco|application\/x-draco)/i;

  const reported = new Set();

  const post = (m) => {
    try {
      window.postMessage(Object.assign({ __tg: true }, m), '*');
    } catch {}
  };

  const abs = (u) => {
    try {
      return new URL(u, location.href).href;
    } catch {
      return null;
    }
  };

  function report(url, extra, force) {
    const a = abs(url);
    if (!a) return;
    const isBlob = a.startsWith('blob:');
    const ct = (extra && extra.contentType) || '';
    if (!force && !isBlob && !EXT_RE.test(a) && !MODEL_CT_RE.test(ct)) return;

    // ใช้ URL เต็ม (รวม query) เพื่อให้ signed URL ใหม่ถูกส่งมาอัปเดตเสมอ
    if (reported.has(a)) return;
    const key = a;
    reported.add(key);

    post(Object.assign({ type: 'asset', url: a, blob: isBlob }, extra || {}));
  }

  /* ---------- GLB head parse (นับ texture ในไฟล์) ---------- */
  function glbMeta(buffer) {
    try {
      const dv = new DataView(buffer);
      if (buffer.byteLength < 20 || dv.getUint32(0, true) !== 0x46546c67) return null; // 'glTF'
      const jsonLen = dv.getUint32(12, true);
      const jsonType = dv.getUint32(16, true);
      if (jsonType !== 0x4e4f534a || jsonLen > 4194304 || 20 + jsonLen > buffer.byteLength) return null;
      const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, jsonLen)));
      const req = json.extensionsRequired || json.extensionsUsed || [];
      const pack = req.includes('EXT_meshopt_compression')
        ? 'meshopt'
        : req.includes('KHR_draco_mesh_compression')
          ? 'draco'
          : '';
      return {
        textures: (json.textures || []).length,
        meshes: (json.meshes || []).length,
        pack
      };
    } catch {
      return null;
    }
  }

  async function readHead(res, maxBytes) {
    try {
      const r2 = res.clone();
      if (!r2.body) return null;
      const reader = r2.body.getReader();
      const chunks = [];
      let total = 0;
      try {
        while (total < maxBytes) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          total += value.length;
        }
      } finally {
        try {
          reader.cancel();
        } catch {}
      }
      const head = new Uint8Array(total);
      let o = 0;
      for (const c of chunks) {
        head.set(c, o);
        o += c.length;
      }
      return head.buffer;
    } catch {
      return null;
    }
  }

  function inspectModel(res, url, ct, len) {
    (async () => {
      try {
        if (len) {
          const head = await readHead(res, 131072);
          const m = head && glbMeta(head);
          if (m) post({ type: 'asset', url, blob: false, source: 'fetch', contentType: ct, size: len, tex: m.textures, pack: m.pack });
        } else {
          // chunked ไม่มี content-length: อ่านเต็มเพื่อได้ขนาดจริง + จำนวน texture
          const b = await res.clone().arrayBuffer();
          const m = glbMeta(b);
          post({ type: 'asset', url, blob: false, source: 'fetch', contentType: ct, size: b.byteLength, tex: m ? m.textures : undefined, pack: m ? m.pack : undefined });
        }
      } catch {}
    })();
  }

  /* ---------- fetch ---------- */
  const _fetch = window.fetch;
  if (typeof _fetch === 'function') {
    window.fetch = async function (input, init) {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      let res;
      try {
        res = await _fetch.apply(this, arguments);
      } catch (err) {
        if (EXT_RE.test(url)) report(url, { source: 'fetch', error: 'request-failed' });
        throw err;
      }
      try {
        const ct = res.headers.get('content-type') || '';
        const len = parseInt(res.headers.get('content-length') || '0', 10) || undefined;
        const disp = res.headers.get('content-disposition') || '';
        if (EXT_RE.test(url) || MODEL_CT_RE.test(ct) || EXT_RE.test(disp)) {
          const a = abs(url) || url;
          report(a, { source: 'fetch', contentType: ct, size: len });
          inspectModel(res, a, ct, len);
        }
      } catch {}
      return res;
    };
  }

  /* ---------- XHR ---------- */
  const XHR = window.XMLHttpRequest;
  if (XHR && XHR.prototype) {
    const _open = XHR.prototype.open;
    const _send = XHR.prototype.send;

    XHR.prototype.open = function (method, url) {
      try {
        this.__tg_url = url;
      } catch {}
      return _open.apply(this, arguments);
    };

    XHR.prototype.send = function () {
      try {
        this.addEventListener('loadend', () => {
          try {
            const ct = this.getResponseHeader('content-type') || '';
            let len = parseInt(this.getResponseHeader('content-length') || '0', 10) || undefined;
            const u = this.responseURL || this.__tg_url;
            if (!EXT_RE.test(u || '') && !MODEL_CT_RE.test(ct)) return;

            let tex;
            let pack;
            if (this.response instanceof ArrayBuffer) {
              len = len || this.response.byteLength;
              const m = glbMeta(this.response);
              if (m) {
                tex = m.textures;
                pack = m.pack;
              }
            }
            report(u, { source: 'xhr', contentType: ct, size: len, tex, pack });
          } catch {}
        });
      } catch {}
      return _send.apply(this, arguments);
    };
  }

  /* ---------- blob URLs ---------- */
  const _createObjectURL = URL.createObjectURL;
  const _revokeObjectURL = URL.revokeObjectURL;

  if (typeof _createObjectURL === 'function') {
    URL.createObjectURL = function (obj) {
      const u = _createObjectURL.apply(this, arguments);
      try {
        if (obj instanceof Blob) {
          const type = (obj.type || '').toLowerCase();
          const looksModel = /gltf|^model\/|octet-stream/.test(type);
          const bigUnknown = !type && obj.size > 5 * 1024 * 1024;
          if (looksModel || bigUnknown) {
            report(u, { source: 'blob', contentType: obj.type || '', size: obj.size }, true);
          }
        }
      } catch {}
      return u;
    };
  }

  /* ---------- rescan (performance entries) ---------- */
  function rescan() {
    try {
      for (const r of performance.getEntriesByType('resource')) {
        const size = r.transferSize || r.decodedBodySize || 0;
        if (EXT_RE.test(r.name) || size > 1500000) {
          report(r.name, { source: 'perf', size: size || undefined }, true);
        }
      }
    } catch {}
  }

  /* ---------- download requests from the popup ---------- */
  function saveBlobUrl(url, filename, revoke) {
    try {
      const a = document.createElement('a');
      a.href = url;
      a.download = filename || 'model.glb';
      a.rel = 'noopener';
      a.style.display = 'none';
      (document.body || document.documentElement).appendChild(a);
      a.click();
      a.remove();
      post({ type: 'download-started', url, via: 'blob' });
      if (revoke) {
        setTimeout(() => {
          try {
            _revokeObjectURL.call(URL, url);
          } catch {}
        }, 120000);
      }
    } catch (err) {
      post({ type: 'download-failed', url, error: String(err) });
    }
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.__tg !== true) return;
    const d = e.data;

    if (d.type === 'rescan') {
      rescan();
      return;
    }
    if (d.type !== 'download') return;

    const url = d.url;
    const filename = d.filename || 'model.glb';
    if (!url) return;

    if (url.startsWith('blob:') || url.startsWith('data:')) {
      saveBlobUrl(url, filename, false);
      return;
    }

    // ขอ blob ใหม่ในบริบทของหน้า เพื่อให้ติด cookie/referer ของ session
    (async () => {
      try {
        const r = await _fetch(url, { credentials: 'include' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const b = await r.blob();
        const bu = _createObjectURL.call(URL, b);
        saveBlobUrl(bu, filename, true);
      } catch (err) {
        post({ type: 'download-failed', url, error: String(err) });
      }
    })();
  });

  // สแกนรอบแรกหลังโหลดหน้าเสร็จ
  if (document.readyState === 'complete') setTimeout(rescan, 1500);
  else window.addEventListener('load', () => setTimeout(rescan, 1500), { once: true });
})();
