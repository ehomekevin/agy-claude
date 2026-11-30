// Minimal Chrome DevTools Protocol client for Antigravity's opt-in debug port.
// Antigravity answers 403 on the /json HTTP endpoints, so we always go through the
// browser WebSocket path written to DevToolsActivePort and attach with flat sessions.
import fs from "node:fs";
import { AGY_PORT_FILE } from "./paths.mjs";

// Never route localhost through a user's HTTP proxy (Clash etc. set these globally).
for (const k of ["NO_PROXY", "no_proxy"]) {
  const cur = process.env[k] ? process.env[k].split(",") : [];
  for (const h of ["127.0.0.1", "localhost"]) if (!cur.includes(h)) cur.push(h);
  process.env[k] = cur.filter(Boolean).join(",");
}

export const isUiPage = (t) => t.type === "page" && /^https:\/\/127\.0\.0\.1:\d+\//.test(t.url);

export function browserEndpoint() {
  try {
    const [port, wsPath] = fs.readFileSync(AGY_PORT_FILE, "utf8").split("\n");
    if (!port || !wsPath) return null;
    return `ws://127.0.0.1:${Number(port)}${wsPath.trim()}`;
  } catch {
    return null;
  }
}

export function connect(url) {
  const ws = new WebSocket(url);
  let nextId = 0;
  const pending = new Map();
  const listeners = new Set();

  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id !== undefined && pending.has(msg.id)) {
      const { ok, bad } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? bad(new Error(msg.error.message)) : ok(msg.result);
    } else if (msg.method) {
      for (const fn of listeners) fn(msg);
    }
  };

  const opened = new Promise((ok, bad) => {
    ws.onopen = () => ok();
    ws.onerror = () => bad(new Error("cannot connect to Antigravity debug port"));
  });
  const closed = new Promise((ok) => {
    ws.onclose = () => {
      for (const { bad } of pending.values()) bad(new Error("connection closed"));
      pending.clear();
      ok();
    };
  });

  function send(method, params = {}, sessionId) {
    return new Promise((ok, bad) => {
      if (ws.readyState !== WebSocket.OPEN) return bad(new Error("connection closed"));
      const id = ++nextId;
      pending.set(id, { ok, bad });
      ws.send(JSON.stringify({ id, method, params, ...(sessionId && { sessionId }) }));
    });
  }

  return {
    opened,
    closed,
    send,
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    close() { try { ws.close(); } catch {} },
  };
}

// One-shot helper: evaluate an expression in every Antigravity UI page.
export async function evalInUi(expression, { timeoutMs = 15000, userGesture = false } = {}) {
  const url = browserEndpoint();
  if (!url) throw new Error("Antigravity is not running with the debug port");
  const c = connect(url);
  await c.opened;
  try {
    const { targetInfos } = await c.send("Target.getTargets");
    const results = [];
    for (const t of targetInfos.filter(isUiPage)) {
      const { sessionId } = await c.send("Target.attachToTarget", { targetId: t.targetId, flatten: true });
      let timer;
      const r = await Promise.race([
        c.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture }, sessionId),
        new Promise((_, bad) => { timer = setTimeout(() => bad(new Error("evaluate timed out")), timeoutMs); }),
      ]).finally(() => clearTimeout(timer));
      await c.send("Target.detachFromTarget", { sessionId }).catch(() => {});
      results.push({
        url: t.url.replace(/[?#].*$/, ""),
        value: r.exceptionDetails ? { error: r.exceptionDetails.exception?.description || r.exceptionDetails.text } : r.result?.value,
      });
    }
    return results;
  } finally {
    c.close();
  }
}
