// Content script: never sees key material. Asks the SW for suggestions for
// this page and fills only on a trusted user action (Alt+Shift+F here).
(() => {
  const report = (k, v) => { document.documentElement.setAttribute(`data-spike-${k}`, JSON.stringify(v)); };
  report('ready', true);

  document.addEventListener('keydown', async (ev) => {
    if (!(ev.altKey && ev.shiftKey && ev.code === 'KeyF')) return;
    if (!ev.isTrusted) { report('fill', { ok: false, error: 'untrusted-event' }); return; }
    const sug = await chrome.runtime.sendMessage({ type: 'suggest' });
    if (!sug?.ok || sug.suggestions.length === 0) { report('fill', { ...sug, filled: false }); return; }
    // Real UI: user picks a suggestion. Spike: take the top-ranked one.
    const res = await chrome.runtime.sendMessage({ type: 'fill', id: sug.suggestions[0].id });
    if (res?.ok) {
      const u = document.querySelector('input[name=username]');
      const p = document.querySelector('input[type=password]');
      if (u) u.value = res.username;
      if (p) p.value = res.password;
    }
    report('fill', { suggestions: sug.suggestions, filledMatch: res?.match, ok: res?.ok, swBootId: res?.swBootId });
  }, true);

  // TEST-ONLY hook: lets the verifier make this content script try to talk to
  // the offscreen document directly, bypassing the SW.
  window.addEventListener('message', async (ev) => {
    if (ev.source !== window || ev.data !== 'spike-direct-offscreen') return;
    const out = {};
    try { out.suggest = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'offscreen:suggest', origin: 'http://login.example.test:47815' }); }
    catch (e) { out.suggest = `threw ${e.message}`; }
    try { out.probe = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'offscreen:probe' }); }
    catch (e) { out.probe = `threw ${e.message}`; }
    if (out.probe?.apis) delete out.probe.apis;
    report('direct', out);
  });
})();
