// Page-side plugin host for agy-claude. Injected into the Antigravity UI before any plugin.
// Plugins are mounted/unmounted live; everything a plugin adds is tracked and removed on unmount.
(() => {
  if (window.__agyClaude) return;

  const mounted = new Map(); // id -> { version, cleanups: [] }

  function csrfToken() {
    const fromConfig = window.__APP_CONFIG__ && window.__APP_CONFIG__.csrfToken;
    if (fromConfig) return fromConfig;
    try { return localStorage.getItem("agy_session_csrf_token") || ""; } catch { return ""; }
  }

  async function rpc(method, body = {}) {
    const token = csrfToken();
    const res = await fetch(`/exa.language_server_pb.LanguageServerService/${method}`, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        "Connect-Protocol-Version": "1",
        ...(token && { "x-codeium-csrf-token": token }),
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${method}: HTTP ${res.status}`);
    return res.json();
  }

  function whenBody(fn) {
    if (document.body) return fn();
    document.addEventListener("DOMContentLoaded", fn, { once: true });
  }

  function mount(id, version, settings, css, factory) {
    whenBody(() => {
      const cur = mounted.get(id);
      if (cur && cur.version === version) return;
      if (cur) unmount(id);
      const entry = { version, cleanups: [] };
      mounted.set(id, entry);
      const ctx = {
        id,
        settings: settings || {},
        rpc,
        csrfToken,
        addStyle(text) {
          const s = document.createElement("style");
          s.dataset.agyPlugin = id;
          s.textContent = text;
          document.head.appendChild(s);
          entry.cleanups.push(() => s.remove());
          return s;
        },
        addElement(el, parent = document.body) {
          el.dataset.agyPlugin = id;
          parent.appendChild(el);
          entry.cleanups.push(() => el.remove());
          return el;
        },
        onCleanup(fn) { entry.cleanups.push(fn); },
        setInterval(fn, ms) { const t = setInterval(fn, ms); entry.cleanups.push(() => clearInterval(t)); return t; },
        on(target, type, fn, opts) { target.addEventListener(type, fn, opts); entry.cleanups.push(() => target.removeEventListener(type, fn, opts)); },
        log: (...a) => console.log(`[agy-claude:${id}]`, ...a),
      };
      try {
        if (css) ctx.addStyle(css);
        const ret = factory && factory(ctx);
        if (typeof ret === "function") entry.cleanups.push(ret);
      } catch (e) {
        console.error(`[agy-claude:${id}] mount failed`, e);
        unmount(id);
      }
    });
  }

  function unmount(id) {
    const entry = mounted.get(id);
    if (!entry) return;
    mounted.delete(id);
    for (const fn of entry.cleanups.reverse()) { try { fn(); } catch (e) { console.error(e); } }
  }

  // Keep exactly the given set of plugin ids mounted.
  function sync(ids) {
    for (const id of [...mounted.keys()]) if (!ids.includes(id)) unmount(id);
  }

  window.__agyClaude = {
    mount, unmount, sync, rpc, csrfToken,
    get mounted() { return [...mounted.entries()].map(([id, e]) => ({ id, version: e.version })); },
  };
})();
