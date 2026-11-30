import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

export const HOME = os.homedir();
export const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DATA_DIR = path.join(HOME, "Library/Application Support/AgyClaude");
export const CONFIG_FILE = path.join(DATA_DIR, "config.json");
export const USER_PLUGINS_DIR = path.join(DATA_DIR, "plugins");
export const BUILTIN_PLUGINS_DIR = path.join(APP_ROOT, "plugins");
export const LOG_FILE = path.join(DATA_DIR, "daemon.log");
export const AGY_APP = "/Applications/Antigravity.app";
export const AGY_PORT_FILE = path.join(HOME, "Library/Application Support/Antigravity/DevToolsActivePort");
export const DEBUG_PORT = 9339;
export const LAUNCH_AGENT_LABEL = "local.agy-claude";
export const LAUNCH_AGENT_FILE = path.join(HOME, "Library/LaunchAgents", `${LAUNCH_AGENT_LABEL}.plist`);
export const LAUNCHER_APP = path.join(HOME, "Applications/Antigravity Claude.app");

export function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

export function loadConfig() {
  return readJSON(CONFIG_FILE, { plugins: {} });
}

export function saveConfig(cfg) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2) + "\n");
}

// Discover plugins: built-in first, user plugins (same id) override them.
export function discoverPlugins() {
  const found = new Map();
  for (const [dir, source] of [[BUILTIN_PLUGINS_DIR, "builtin"], [USER_PLUGINS_DIR, "user"]]) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch { continue; }
    for (const name of names) {
      const pdir = path.join(dir, name);
      const manifest = readJSON(path.join(pdir, "plugin.json"), null);
      if (!manifest || !manifest.id) continue;
      found.set(manifest.id, { ...manifest, dir: pdir, source });
    }
  }
  return [...found.values()].sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
}

export function isEnabled(plugin, cfg) {
  const p = cfg.plugins?.[plugin.id];
  return p?.enabled ?? plugin.enabledByDefault ?? true;
}

export function pluginSettings(plugin, cfg) {
  return { ...(plugin.settings || {}), ...(cfg.plugins?.[plugin.id]?.settings || {}) };
}
