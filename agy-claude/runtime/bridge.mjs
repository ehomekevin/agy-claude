// Page -> daemon bridge. The UI page calls window.__agyClaudeBridge(json) (a CDP
// Runtime binding); the daemon runs one of the whitelisted operations below and replies.
// Anything not listed here is rejected: the page can only read plugin state and change
// plugin switches / declared settings, never touch arbitrary files or run commands.
import { loadConfig, saveConfig, discoverPlugins, isEnabled, pluginSettings } from "./paths.mjs";

export const BINDING = "__agyClaudeBridge";
const MAX_STRING = 500;
const MAX_ARRAY = 20;

const fail = (msg) => { throw new Error(msg); };

function findPlugin(id) {
  if (typeof id !== "string" || !id) fail("missing plugin id");
  return discoverPlugins().find((p) => p.id === id) || fail(`unknown plugin: ${id}`);
}

// A setting value must have the same shape as the plugin's declared default.
function checkValue(def, value) {
  if (typeof def === "boolean") return typeof value === "boolean" || fail("expected true/false");
  if (typeof def === "number") return (typeof value === "number" && Number.isFinite(value)) || fail("expected a number");
  if (typeof def === "string") return (typeof value === "string" && value.length <= MAX_STRING) || fail("expected text");
  if (Array.isArray(def)) {
    if (!Array.isArray(value) || value.length > MAX_ARRAY) fail("expected a list");
    const t = def.length ? typeof def[0] : null;
    for (const v of value) {
      if (!["string", "number", "boolean"].includes(typeof v)) fail("list items must be simple values");
      if (t && typeof v !== t) fail(`list items must be ${t}`);
      if (typeof v === "string" && v.length > MAX_STRING) fail("list item too long");
    }
    return true;
  }
  fail("this setting cannot be changed from the panel");
}

const ops = {
  getState() {
    const cfg = loadConfig();
    return discoverPlugins().map((p) => ({
      id: p.id,
      name: p.name || p.id,
      description: p.description || "",
      version: p.version || "",
      source: p.source,
      core: !!p.core,
      enabled: isEnabled(p, cfg),
      defaults: p.settings || {},
      settings: pluginSettings(p, cfg),
      labels: p.settingLabels || {},
      options: p.settingOptions || {},
    }));
  },

  setEnabled({ id, enabled }) {
    const p = findPlugin(id);
    if (typeof enabled !== "boolean") fail("enabled must be true/false");
    const cfg = loadConfig();
    cfg.plugins ??= {};
    cfg.plugins[p.id] = { ...(cfg.plugins[p.id] || {}), enabled };
    saveConfig(cfg);
    return { id: p.id, enabled };
  },

  setSetting({ id, key, value }) {
    const p = findPlugin(id);
    const decl = p.settings || {};
    if (typeof key !== "string" || !Object.prototype.hasOwnProperty.call(decl, key)) fail(`unknown setting: ${key}`);
    checkValue(decl[key], value);
    const options = p.settingOptions?.[key];
    if (Array.isArray(options) && !options.includes(value)) fail(`value must be one of: ${options.join(", ")}`);
    const cfg = loadConfig();
    cfg.plugins ??= {};
    const cur = cfg.plugins[p.id] || {};
    cfg.plugins[p.id] = { ...cur, settings: { ...(cur.settings || {}), [key]: value } };
    saveConfig(cfg);
    return { id: p.id, key, value };
  },

  resetSettings({ id }) {
    const p = findPlugin(id);
    const cfg = loadConfig();
    if (cfg.plugins?.[p.id]) { delete cfg.plugins[p.id].settings; saveConfig(cfg); }
    return { id: p.id };
  },
};

// payload: JSON string {id, op, args}. Returns {id, ok, value} or {id, ok:false, error}.
export function handleBridgeCall(payload) {
  let msg;
  try { msg = JSON.parse(payload); } catch { return null; }
  if (!msg || typeof msg !== "object" || typeof msg.id !== "number") return null;
  try {
    if (typeof msg.op !== "string" || !Object.prototype.hasOwnProperty.call(ops, msg.op)) fail(`operation not allowed: ${msg.op}`);
    return { id: msg.id, ok: true, value: ops[msg.op](msg.args || {}) };
  } catch (e) {
    return { id: msg.id, ok: false, error: e.message };
  }
}
