/* Tripo Grabber — bridge.js (ISOLATED world)
 * สะพานระหว่าง hook (MAIN world) กับ service worker
 */
(() => {
  const send = (msg) => {
    try {
      chrome.runtime.sendMessage(msg).catch(() => {});
    } catch {}
  };

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.__tg !== true) return;
    const d = e.data;

    if (d.type === 'asset') {
      send({ type: 'asset', payload: d });
    } else if (d.type === 'download-started' || d.type === 'download-failed') {
      send({ type: 'page-download-result', payload: d });
    }
  });

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg) return;

    if (msg.type === 'page-download') {
      window.postMessage({ __tg: true, type: 'download', url: msg.url, filename: msg.filename }, '*');
      sendResponse({ ok: true });
      return true;
    }

    if (msg.type === 'rescan') {
      window.postMessage({ __tg: true, type: 'rescan' }, '*');
      sendResponse({ ok: true });
      return true;
    }
  });
})();
