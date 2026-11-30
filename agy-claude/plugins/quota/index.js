(ctx) => {
  const PIN_KEY = "agyClaude.quota.pinnedGroup";

  const root = document.createElement("div");
  root.id = "agyc-quota";
  root.innerHTML = `<div class="q-item"></div><div class="q-pop"></div>`;
  ctx.addElement(root);
  const $ = (s) => root.querySelector(s);

  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const clamp = (n) => Math.max(0, Math.min(1, n === undefined ? 0 : Number(n)));
  const pct = (f) => `${Math.round(f * 100)}%`;
  const colorFor = (f) => (f <= 0.1 ? "var(--q-bad)" : f <= 0.3 ? "var(--q-warn)" : "var(--q-accent)");

  // groups: [{ name, models, buckets: [{ window: "5h" | "weekly" | ..., frac, reset }] }]
  let groups = [];
  let lastError = null;
  let lastAt = null;

  function windowLabel(w) {
    const k = String(w || "").toLowerCase();
    if (k === "weekly") return "每周";
    if (k === "daily") return "每日";
    const m = /^(\d+)([smhd])$/.exec(k);
    if (m) return `${m[1]} ${{ s: "秒", m: "分钟", h: "小时", d: "天" }[m[2]]}`;
    return w || "额度";
  }
  function shortWindow(w) {
    const k = String(w || "").toLowerCase();
    return k === "weekly" ? "周" : k === "daily" ? "日" : w;
  }
  function windowRank(w) {
    const k = String(w || "").toLowerCase();
    const m = /^(\d+)([smhd])$/.exec(k);
    if (m) return Number(m[1]) * { s: 1 / 3600, m: 1 / 60, h: 1, d: 24 }[m[2]];
    return { daily: 24, weekly: 168 }[k] ?? 1e6;
  }
  const groupName = (n) => String(n || "").replace(/\s*models?$/i, "").replace(/ and /i, " / ");

  function fmtReset(iso) {
    if (!iso) return "";
    const ms = new Date(iso).getTime() - Date.now();
    if (!isFinite(ms)) return "";
    if (ms <= 0) return "即将重置";
    const m = Math.round(ms / 60000);
    if (m < 60) return `${m} 分钟后重置`;
    const h = Math.floor(m / 60), r = m % 60;
    if (h < 24) return r ? `${h} 小时 ${r} 分后重置` : `${h} 小时后重置`;
    const d = Math.floor(h / 24), rh = h % 24;
    const when = new Date(iso).toLocaleString("zh-CN", { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false });
    return `${d} 天${rh ? ` ${rh} 小时` : ""}后重置（${when}）`;
  }

  // Preferred: the summary behind Antigravity's own Usage panel (5-hour + weekly buckets).
  function fromSummary(json) {
    const gs = json?.response?.groups || json?.groups || [];
    return gs.map((g) => ({
      name: groupName(g.displayName),
      models: String(g.description || "").replace(/^Models within this group:\s*/i, ""),
      buckets: (g.buckets || [])
        .filter((b) => !b.disabled)
        .map((b) => ({ window: b.window || b.bucketId, frac: clamp(b.remainingFraction), reset: b.resetTime || null }))
        .sort((a, b) => windowRank(a.window) - windowRank(b.window)),
    })).filter((g) => g.buckets.length);
  }

  // Fallback: per-model 5-hour quota from GetUserStatus, pooled by identical values.
  function fromUserStatus(json) {
    const pools = new Map();
    (function walk(node) {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) return node.forEach(walk);
      if (node.quotaInfo && node.label) {
        const frac = clamp(node.quotaInfo.remainingFraction);
        const reset = node.quotaInfo.resetTime || null;
        const key = `${frac.toFixed(4)}|${reset || ""}`;
        if (!pools.has(key)) pools.set(key, { frac, reset, labels: [] });
        pools.get(key).labels.push(node.label);
      }
      for (const k in node) walk(node[k]);
    })(json);
    const vendor = (l) => (/claude/i.test(l) ? "Claude" : /gpt/i.test(l) ? "GPT" : /gemini|orchestrator/i.test(l) ? "Gemini" : l);
    return [...pools.values()].map((p) => ({
      name: [...new Set(p.labels.map(vendor))].join(" / "),
      models: p.labels.join(", "),
      buckets: [{ window: "5h", frac: p.frac, reset: p.reset }],
    }));
  }

  let alive = true;
  ctx.onCleanup(() => { alive = false; });

  // ---------- low-quota alerts ----------
  // One system notification per (group, window, reset period, threshold). Remembered in
  // localStorage so restarts don't repeat it; entries expire once their reset time passes.
  const ALERT_KEY = "agyClaude.quota.alerted";
  const thresholds = () =>
    (Array.isArray(ctx.settings.alertThresholds) ? ctx.settings.alertThresholds : [0.2, 0.05])
      .map(Number).filter((t) => t > 0 && t < 1).sort((a, b) => b - a);
  function loadAlerted() {
    let m = {};
    try { m = JSON.parse(localStorage.getItem(ALERT_KEY) || "{}") || {}; } catch {}
    const now = Date.now();
    for (const [k, until] of Object.entries(m)) if (!(until > now)) delete m[k];
    return m;
  }
  function saveAlerted(m) { try { localStorage.setItem(ALERT_KEY, JSON.stringify(m)); } catch {} }

  function checkAlerts(list) {
    if (ctx.settings.alerts === false || typeof Notification === "undefined") return [];
    if (Notification.permission !== "granted") return [];
    const alerted = loadAlerted();
    const sent = [];
    for (const g of list) {
      for (const b of g.buckets) {
        // only the lowest threshold crossed, so a sudden drop sends one notification, not two
        const crossed = thresholds().filter((t) => b.frac <= t);
        if (!crossed.length) continue;
        const t = crossed[crossed.length - 1];
        const key = `${g.name}|${b.window}|${b.reset || "?"}|${t}`;
        if (alerted[key]) continue;
        // expire with the reset time (or after a day if the API gave none)
        alerted[key] = b.reset ? new Date(b.reset).getTime() + 60_000 : Date.now() + 86_400_000;
        for (const higher of thresholds().filter((x) => x > t)) alerted[`${g.name}|${b.window}|${b.reset || "?"}|${higher}`] = alerted[key];
        const others = g.buckets.filter((x) => x !== b).map((x) => `${windowLabel(x.window)}剩 ${pct(x.frac)}`).join("，");
        const n = new Notification(`${g.name} ${windowLabel(b.window)}额度只剩 ${pct(b.frac)}`, {
          body: [b.reset ? fmtReset(b.reset) : "", others].filter(Boolean).join(" · "),
          tag: `agyc-quota-${key}`,
          silent: false,
        });
        n.onclick = () => { window.focus(); root.classList.add("open"); };
        sent.push(key);
      }
    }
    saveAlerted(alerted);
    return sent;
  }

  async function refresh() {
    let next = [];
    let error = null;
    try {
      try { next = fromSummary(await ctx.rpc("RetrieveUserQuotaSummary", {})); } catch { next = []; }
      if (!next.length) {
        next = fromUserStatus(await ctx.rpc("GetUserStatus", { metadata: { ideName: "antigravity", extensionName: "antigravity" } }));
      }
      if (!next.length) error = "没有找到额度数据";
    } catch (e) {
      error = String(e.message || e);
    }
    if (!alive) return; // unmounted while the request was in flight
    groups = next;
    lastError = error;
    if (!error) { lastAt = new Date(); checkAlerts(groups); }
    render();
  }

  const lowest = (g) => Math.min(...g.buckets.map((b) => b.frac));
  function pinned() {
    let chosen = null;
    try { chosen = localStorage.getItem(PIN_KEY); } catch {}
    chosen = chosen || ctx.settings.pinnedGroup;
    return groups.find((g) => g.name === chosen) || [...groups].sort((a, b) => lowest(a) - lowest(b))[0];
  }

  function meter(f) {
    return `<span class="q-meter"><span class="q-fill" style="width:${pct(f)};background:${colorFor(f)}"></span></span>`;
  }

  function render() {
    const p = pinned();
    const item = $(".q-item");
    if (!p) {
      item.innerHTML = `<span class="q-name">额度</span><span>${lastError ? "不可用" : "…"}</span>`;
      item.title = lastError || "";
    } else {
      item.innerHTML = `<span class="q-name">${esc(p.name)}</span>` + p.buckets.map((b, i) =>
        `${i ? '<span class="q-sep"></span>' : ""}<span>${esc(shortWindow(b.window))}</span>${meter(b.frac)}<span>${pct(b.frac)}</span>`
      ).join("");
      item.title = p.buckets.map((b) =>
        `${windowLabel(b.window)}：剩余 ${pct(b.frac)}${b.frac < 1 && b.reset ? "，" + fmtReset(b.reset) : ""}`
      ).join("\n");
    }

    const body = groups.map((g) => `
      <div class="q-group${p && g.name === p.name ? " pinned" : ""}" data-name="${esc(g.name)}" title="${esc(g.models)}">
        <div class="q-gname">${esc(g.name)}</div>
        ${g.buckets.map((b) => `
          <div class="q-row">
            <span>${esc(windowLabel(b.window))}额度</span><span>剩余 ${pct(b.frac)}</span>
            ${meter(b.frac)}
            <span class="q-sub">${b.frac < 1 ? esc(fmtReset(b.reset)) : "额度充足"}</span>
          </div>`).join("")}
      </div>`).join("");
    $(".q-pop").innerHTML = `<h4>模型额度</h4>${body || `<div class="q-sub">${esc(lastError || "加载中…")}</div>`}
      <div class="q-foot">${lastAt ? `更新于 ${lastAt.toLocaleTimeString("zh-CN", { hour12: false })} · ` : ""}点击分组固定到胶囊</div>`;
  }

  ctx.on($(".q-item"), "click", (e) => {
    e.stopPropagation();
    root.classList.toggle("open");
    if (root.classList.contains("open")) refresh();
  });
  ctx.on($(".q-pop"), "click", (e) => {
    e.stopPropagation();
    const g = e.target.closest(".q-group");
    if (!g) return;
    try { localStorage.setItem(PIN_KEY, g.dataset.name); } catch {}
    render();
  });
  ctx.on(document, "click", () => root.classList.remove("open"));

  // Exposed for tests: run the alert check against given data without touching the pill.
  window.__agyClaudeQuota = { checkAlerts, resetAlerts: () => { try { localStorage.removeItem(ALERT_KEY); } catch {} } };
  ctx.onCleanup(() => { delete window.__agyClaudeQuota; });

  render();
  refresh();
  ctx.setInterval(refresh, Math.max(15, Number(ctx.settings.pollSeconds) || 60) * 1000);
  ctx.setInterval(render, 30_000);
}
