(ctx) => {
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const expanded = new Set();
  let state = [];

  // ---------- gear entry (sits just left of the quota pill when it is there) ----------
  const gear = document.createElement("div");
  gear.id = "agyc-gear";
  gear.title = "Claude 插件设置（⌥⌘,）";
  gear.setAttribute("role", "button");
  gear.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35"><circle cx="8" cy="8" r="2.1"/><path d="M8 1.6v1.6M8 12.8v1.6M14.4 8h-1.6M3.2 8H1.6M12.53 3.47l-1.13 1.13M4.6 11.4l-1.13 1.13M12.53 12.53l-1.13-1.13M4.6 4.6 3.47 3.47"/></svg>`;
  if (ctx.settings.showGear !== false) {
    ctx.addElement(gear);
    const placeGear = () => {
      const q = document.getElementById("agyc-quota");
      // (offsetParent is always null for position:fixed elements, so measure the box instead)
      const w = q ? q.getBoundingClientRect().width : 0;
      gear.style.right = `${14 + (w ? w + 6 : 0)}px`;
      if (q) gear.style.bottom = `${10 + Math.max(0, (q.getBoundingClientRect().height - 28) / 2)}px`;
    };
    placeGear();
    // The quota pill changes width as its text updates and can be (un)mounted at any time.
    let ro = null;
    const watchQuota = () => {
      const q = document.getElementById("agyc-quota");
      ro?.disconnect();
      if (q && window.ResizeObserver) { ro = new ResizeObserver(placeGear); ro.observe(q); }
      placeGear();
    };
    const mo = new MutationObserver(watchQuota);
    mo.observe(document.body, { childList: true });
    watchQuota();
    ctx.onCleanup(() => { mo.disconnect(); ro?.disconnect(); });
    ctx.on(gear, "click", (e) => { e.stopPropagation(); open(); });
  }

  // ---------- modal ----------
  const modal = document.createElement("div");
  modal.id = "agyc-settings";
  modal.innerHTML = `
    <div class="s-scrim"></div>
    <div class="s-card" role="dialog" aria-modal="true" aria-label="Claude 插件设置">
      <div class="s-head">
        <div><h2>Claude 插件</h2><p>开关插件、修改设置，改动会立即在所有窗口生效</p></div>
        <button class="s-close" title="关闭（Esc）">✕</button>
      </div>
      <div class="s-body"></div>
      <div class="s-foot"><span>也可以用命令行 <code>agy-claude list</code> 管理</span><span class="s-status"></span></div>
    </div>`;
  ctx.addElement(modal);
  const $ = (s) => modal.querySelector(s);

  let statusTimer = 0;
  function status(text, kind = "") {
    const el = $(".s-status");
    el.textContent = text;
    el.className = `s-status ${kind}`;
    clearTimeout(statusTimer);
    if (kind === "ok") statusTimer = setTimeout(() => { el.textContent = ""; }, 2500);
  }

  async function load() {
    try {
      state = await ctx.bridge("getState");
      render();
    } catch (e) {
      $(".s-body").innerHTML = `<div class="s-plugin"><div class="s-row"><div><div class="s-title">无法读取插件状态</div><div class="s-desc">${esc(e.message)}。请确认后台服务在运行：<code>agy-claude status</code></div></div></div></div>`;
    }
  }

  function control(p, key) {
    const v = p.settings[key];
    const def = p.defaults[key];
    const opts = p.options[key];
    const name = `data-id="${esc(p.id)}" data-key="${esc(key)}"`;
    if (typeof def === "boolean") return `<button class="s-switch" role="switch" aria-checked="${!!v}" ${name} data-type="boolean"></button>`;
    if (Array.isArray(opts)) return `<select ${name} data-type="option">${opts.map((o) => `<option value="${esc(o)}"${o === v ? " selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
    if (typeof def === "number") return `<input type="number" value="${esc(v)}" ${name} data-type="number">`;
    if (Array.isArray(def)) return `<input type="text" value="${esc((v || []).join(", "))}" placeholder="用逗号分隔" ${name} data-type="array" data-item="${def.length ? typeof def[0] : "string"}">`;
    return `<input type="text" value="${esc(v)}" ${name} data-type="string">`;
  }

  function render() {
    $(".s-body").innerHTML = state.map((p) => {
      const keys = Object.keys(p.defaults || {});
      return `
      <div class="s-plugin${expanded.has(p.id) ? " expanded" : ""}" data-plugin="${esc(p.id)}">
        <div class="s-row">
          <div style="flex:1;min-width:0">
            <div class="s-title">${esc(p.name)}<span class="s-tag">${esc(p.id)}${p.source === "user" ? " · 用户插件" : ""}</span></div>
            <div class="s-desc">${esc(p.description)}</div>
          </div>
          ${keys.length ? `<button class="s-more" data-toggle="${esc(p.id)}">${expanded.has(p.id) ? "收起" : "设置"}</button>` : ""}
          <button class="s-switch" role="switch" aria-checked="${p.enabled}" data-enable="${esc(p.id)}"
            ${p.core ? 'disabled title="设置面板本身只能用命令行关闭：agy-claude disable settings-panel"' : ""}></button>
        </div>
        ${keys.length ? `<div class="s-settings">
          ${keys.map((k) => `<div class="s-setting"><div class="s-label">${esc(p.labels[k] || k)}<small>${esc(k)}</small></div>${control(p, k)}</div>`).join("")}
          <button class="s-reset" data-reset="${esc(p.id)}">恢复默认设置</button>
        </div>` : ""}
      </div>`;
    }).join("");
  }

  async function apply(op, args, okText) {
    status("保存中…");
    try {
      await ctx.bridge(op, args);
      status(okText, "ok");
    } catch (e) {
      status(e.message, "err");
    }
    await load();
  }

  function parseInput(el) {
    const t = el.dataset.type;
    if (t === "number") { const n = Number(el.value); if (!Number.isFinite(n)) throw new Error("请输入数字"); return n; }
    if (t === "array") {
      const parts = el.value.split(",").map((s) => s.trim()).filter(Boolean);
      return el.dataset.item === "number" ? parts.map(Number) : el.dataset.item === "boolean" ? parts.map((s) => s === "true") : parts;
    }
    return el.value;
  }

  ctx.on(modal, "click", (e) => {
    const t = e.target;
    if (t.classList.contains("s-scrim") || t.closest(".s-close")) return close();
    const toggle = t.closest("[data-toggle]");
    if (toggle) { const id = toggle.dataset.toggle; expanded.has(id) ? expanded.delete(id) : expanded.add(id); return render(); }
    const en = t.closest("[data-enable]");
    if (en && !en.disabled) {
      const on = en.getAttribute("aria-checked") !== "true";
      en.setAttribute("aria-checked", String(on));
      return apply("setEnabled", { id: en.dataset.enable, enabled: on }, on ? "已启用" : "已停用");
    }
    const sw = t.closest('.s-switch[data-type="boolean"]');
    if (sw) {
      const on = sw.getAttribute("aria-checked") !== "true";
      sw.setAttribute("aria-checked", String(on));
      return apply("setSetting", { id: sw.dataset.id, key: sw.dataset.key, value: on }, "已保存");
    }
    const reset = t.closest("[data-reset]");
    if (reset) return apply("resetSettings", { id: reset.dataset.reset }, "已恢复默认");
  });
  // text/number/select commit on change (blur or Enter)
  ctx.on(modal, "change", (e) => {
    const el = e.target;
    if (!el.dataset || !el.dataset.key) return;
    let value;
    try { value = parseInput(el); } catch (err) { return status(err.message, "err"); }
    apply("setSetting", { id: el.dataset.id, key: el.dataset.key, value }, "已保存");
  });
  ctx.on(modal, "keydown", (e) => {
    if (e.key === "Enter" && e.target.matches("input")) e.target.blur();
  });

  function open() { modal.classList.add("open"); status(""); load(); }
  function close() { modal.classList.remove("open"); }

  ctx.on(document, "keydown", (e) => {
    if (e.key === "Escape" && modal.classList.contains("open")) { e.stopPropagation(); close(); }
    // ⌥⌘, opens the panel (⌘, is Antigravity's own settings)
    if (e.metaKey && e.altKey && !e.shiftKey && (e.code === "Comma" || e.key === ",")) { e.preventDefault(); e.stopPropagation(); modal.classList.contains("open") ? close() : open(); }
  }, true);

  window.__agyClaudeSettings = { open, close };
  ctx.onCleanup(() => { delete window.__agyClaudeSettings; });
}
