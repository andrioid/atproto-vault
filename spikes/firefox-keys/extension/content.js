// Content script: probes what a page-side context can reach. Driven by window.postMessage.
(() => {
  const report = (k, v) => document.documentElement.setAttribute(`data-spike-${k}`, JSON.stringify(v));
  let port = null;
  report('ready', true);
  window.addEventListener('message', async (ev) => {
    if (ev.source !== window) return;
    if (ev.data === 'spike-session') {
      const out = { hasSession: typeof browser.storage?.session };
      try { out.get = await browser.storage.session.get(null); out.keys = Object.keys(out.get); out.get = Object.fromEntries(Object.entries(out.get).map(([k, v]) => [k, Object.prototype.toString.call(v)])); }
      catch (e) { out.get = `threw ${e.message}`; }
      try { await browser.storage.session.set({ fromContent: 1 }); out.set = 'ok'; } catch (e) { out.set = `threw ${e.message}`; }
      report('session', out);
    } else if (ev.data === 'spike-connect') {
      port = browser.runtime.connect({ name: 'cs' });
      port.onMessage.addListener((m) => report('port', m));
      port.postMessage('hi');
    } else if (ev.data === 'spike-hold') {
      try { report('hold', await browser.runtime.sendMessage({ type: 'hold', ms: Number(document.documentElement.dataset.holdMs) })); }
      catch (e) { report('hold', { rejected: e.message }); }
    }
  });
})();
