// agy-claude daemon: keeps enabled plugins injected into every Antigravity UI page.
//   node runtime/daemon.mjs            run forever (what the LaunchAgent does)
//   node runtime/daemon.mjs --once     inject once into open pages and exit
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { browserEndpoint, connect, isUiPage } from "./cdp.mjs";
import { BINDING, handleBridgeCall } from "./bridge.mjs";
import {
  APP_ROOT, DATA_DIR, CONFIG_FILE, USER_PLUGINS_DIR, BUILTIN_PLUGINS_DIR, LOG_FILE,
  loadConfig, discoverPlugins, isEnabled, pluginSettings,
} from "./paths.mjs";

const ONCE = process.argv.includes("--once");
const POLL_MS = 3000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- logging ----------
fs.mkdirSync(DATA_DIR, { recursive: true });
function log(...args) {
  const line = `${new Date().toISOString()} ${args.join(" ")}`;
  console.log(line);
  try {
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 1_000_000) fs.writeFileSync(LOG_FILE, "");
    fs.appendFileSync(LOG_FILE, line + "\n");
  } catch {}
}

// ---------- bundle ----------
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
const hash = (s) => crypto.createHash("sha1").update(s).digest("hex").slice(0, 12);

function buildBundle() {
  const host = read(path.join(APP_ROOT, "runtime/host.js"));
  const cfg = loadConfig();
  const mounts = [];
  const ids = [];
  for (const p of discoverPlugins()) {
    if (!isEnabled(p, cfg)) continue;
    const code = (read(path.join(p.dir, "index.js")) || "").trim().replace(/;\s*$/, "");
    const css = read(path.join(p.dir, "style.css")) || "";
    const settings = pluginSettings(p, cfg);
    if (code) {
      try {
        new vm.Script(`(${code})`, { filename: `${p.id}/index.js` }); // syntax check only
      } catch (e) {
        log(`plugin ${p.id}: syntax error, skipped: ${e.message}`);
        continue;
      }
    }
    const version = hash(code + "\0" + css + "\0" + JSON.stringify(settings));
    mounts.push(
      `try{A.mount(${JSON.stringify(p.id)},${JSON.stringify(version)},${JSON.stringify(settings)},` +
      `${JSON.stringify(css)},${code ? `(${code})` : "null"})}catch(e){console.error("[agy-claude] ${p.id}",e)}`
    );
    ids.push(p.id);
  }
  const source = `${host}\n;(()=>{const A=window.__agyClaude;if(!A)return;\n${mounts.join("\n")}\nA.sync(${JSON.stringify(ids)});})();`;
  return { source, ids, version: hash(source) };
}

// ---------- injection ----------
let bundle = buildBundle();
let conn = null;
const pages = new Map(); // targetId -> { sessionId, scriptId, url, version }

async function applyTo(page) {
  const { sessionId } = page;
  if (page.scriptId) {
    await conn.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: page.scriptId }, sessionId).catch(() => {});
  }
  const { identifier } = await conn.send("Page.addScriptToEvaluateOnNewDocument", { source: bundle.source }, sessionId);
  page.scriptId = identifier;
  const r = await conn.send("Runtime.evaluate", { expression: bundle.source }, sessionId);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  page.version = bundle.version;
}

function attach(t) {
  if (!isUiPage(t)) return;
  if (pages.has(t.targetId)) return pages.get(t.targetId).ready;
  const page = { sessionId: null, scriptId: null, url: t.url.replace(/[?#].*$/, ""), version: null, ready: null };
  pages.set(t.targetId, page);
  page.ready = doAttach(t, page);
  return page.ready;
}

async function doAttach(t, page) {
  try {
    const { sessionId } = await conn.send("Target.attachToTarget", { targetId: t.targetId, flatten: true });
    page.sessionId = sessionId;
    await conn.send("Page.enable", {}, sessionId);
    await conn.send("Runtime.addBinding", { name: BINDING }, sessionId); // persists across reloads
    await applyTo(page);
    log(`injected [${bundle.ids.join(", ") || "no plugins"}] into ${page.url}`);
  } catch (e) {
    pages.delete(t.targetId);
    // A page that closes while we attach is normal (window closed / navigation); not an error.
    if (!/No target with given id|Target closed|connection closed/i.test(e.message)) {
      log(`inject failed for ${page.url}: ${e.message}`);
    }
  }
}

async function reapplyAll() {
  const next = buildBundle();
  if (next.version === bundle.version) return;
  bundle = next;
  if (!conn) return;
  for (const page of pages.values()) {
    if (!page.sessionId) continue;
    try {
      await applyTo(page);
      log(`updated [${bundle.ids.join(", ") || "no plugins"}] in ${page.url}`);
    } catch (e) {
      log(`update failed for ${page.url}: ${e.message}`);
    }
  }
}

// Only answer pages we attached to ourselves (Antigravity UI pages).
async function onBridgeCall(sessionId, { payload, executionContextId }) {
  if (![...pages.values()].some((p) => p.sessionId === sessionId)) return;
  const reply = handleBridgeCall(payload);
  if (!reply) return;
  if (!reply.ok) log(`bridge rejected: ${reply.error}`);
  const expression = `window.__agyClaude && window.__agyClaude._reply(${JSON.stringify(reply)})`;
  await conn.send("Runtime.evaluate", { expression, contextId: executionContextId }, sessionId).catch(() => {});
}

async function session(url) {
  conn = connect(url);
  await conn.opened;
  log("connected to Antigravity");
  conn.on((m) => {
    if (m.method === "Runtime.bindingCalled" && m.params.name === BINDING) {
      onBridgeCall(m.sessionId, m.params);
      return;
    }
    if (m.method === "Target.targetCreated" || m.method === "Target.targetInfoChanged") attach(m.params.targetInfo);
    else if (m.method === "Target.targetDestroyed") pages.delete(m.params.targetId);
    else if (m.method === "Target.detachedFromTarget") {
      for (const [id, p] of pages) if (p.sessionId === m.params.sessionId) pages.delete(id);
    }
  });
  await conn.send("Target.setDiscoverTargets", { discover: true });
  const { targetInfos } = await conn.send("Target.getTargets");
  await Promise.all(targetInfos.map(attach));
  if (ONCE) { conn.close(); return; }
  await conn.closed;
  log("disconnected from Antigravity");
}

// ---------- watch config + plugin dirs ----------
let timer = null;
function scheduleReload(reason) {
  clearTimeout(timer);
  timer = setTimeout(() => reapplyAll().catch((e) => log(`reload failed: ${e.message}`)), 300);
}
function watch(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.watch(dir, { recursive: true }, (_e, f) => {
      if (f && /\.log$|(^|\/)\./.test(f)) return; // our own log and hidden/temp files
      scheduleReload(f);
    });
  } catch (e) {
    log(`cannot watch ${dir}: ${e.message}`);
  }
}

// ---------- main ----------
if (!ONCE) {
  watch(BUILTIN_PLUGINS_DIR);
  watch(USER_PLUGINS_DIR);
  watch(path.dirname(CONFIG_FILE)); // config.json lives here; editors replace the file
}
log(`agy-claude daemon started (plugins: ${bundle.ids.join(", ") || "none"})`);

let waiting = false;
for (;;) {
  const url = browserEndpoint();
  if (url) {
    waiting = false;
    try { await session(url); } catch (e) { log(`session error: ${e.message}`); }
    conn = null;
    pages.clear();
  } else if (!waiting) {
    waiting = true;
    log("waiting for Antigravity started with the debug port…");
  }
  if (ONCE) break;
  await sleep(POLL_MS);
}
