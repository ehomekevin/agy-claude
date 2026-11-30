(ctx) => {
  // Antigravity's language server already converts a conversation ("trajectory") to Markdown;
  // the app just has no button for it. We fetch the trajectory and ask for the conversion.
  const ICON_COPY = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><rect x="5" y="5" width="8.5" height="9" rx="1.6"/><path d="M10.5 5V3.6A1.6 1.6 0 0 0 8.9 2H4.1a1.6 1.6 0 0 0-1.6 1.6v6.8A1.6 1.6 0 0 0 4.1 12H5"/></svg>`;
  const ICON_SPIN = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M8 2a6 6 0 1 1-6 6"/></svg>`;
  const LABEL = "复制为 Markdown";

  const cascadeId = () => (location.pathname.match(/^\/c\/([0-9a-f-]{36})/) || [])[1] || null;

  function conversationTitle(id) {
    const a = document.querySelector(`[data-cascade-id="${id}"] a[aria-label]`);
    return a ? a.getAttribute("aria-label").trim() : "";
  }

  async function exportMarkdown() {
    const id = cascadeId();
    if (!id) throw new Error("请先打开一个对话");
    const traj = await ctx.rpc("GetCascadeTrajectory", { cascadeId: id });
    if (!traj || !traj.trajectory) throw new Error("读取对话失败");
    const res = await ctx.rpc("ConvertTrajectoryToMarkdown", { trajectory: traj.trajectory });
    let md = res && res.markdown;
    if (typeof md !== "string" || !md) throw new Error("转换失败");
    const title = ctx.settings.useConversationTitle !== false && conversationTitle(id);
    if (title) md = md.replace(/^# Chat Conversation\s*\n/, `# ${title}\n`);
    // The native converter emits empty "### User Input" sections (e.g. turns that were only
    // attachments or tool approvals); drop headings with nothing under them.
    md = md.replace(/^### [^\n]+\n(?:[ \t]*\n)*(?=### |$(?![\s\S]))/gm, "").replace(/\n{4,}/g, "\n\n\n");
    return md;
  }

  // ---------- button in the conversation title bar ----------
  const btn = document.createElement("button");
  btn.id = "agyc-export";
  btn.title = "把当前对话复制为 Markdown（⌥⌘E）";
  btn.innerHTML = `${ICON_COPY}<span>${LABEL}</span>`;
  const label = () => btn.querySelector("span");
  if (ctx.settings.showButton !== false) ctx.addElement(btn);

  function place() {
    const tb = document.querySelector('[data-testid="pane-titlebar-toolbar"]');
    const show = !!cascadeId() && !!tb && tb.getBoundingClientRect().width > 0;
    btn.classList.toggle("show", show);
    if (!show) return;
    const r = tb.getBoundingClientRect();
    btn.style.right = `${Math.round(window.innerWidth - r.left + 6)}px`;
    btn.style.top = `${Math.round(r.top + (r.height - 28) / 2)}px`;
  }
  // The title bar re-renders on navigation and panel toggles; keep the button aligned cheaply.
  ctx.setInterval(place, 800);
  ctx.on(window, "resize", place);
  place();

  let busy = false, resetTimer = 0;
  function setState(kind, text, html) {
    btn.classList.remove("busy", "ok", "err");
    if (kind) btn.classList.add(kind);
    btn.querySelector("svg").outerHTML = html || ICON_COPY;
    label().textContent = text;
    clearTimeout(resetTimer);
    if (kind === "ok" || kind === "err") resetTimer = setTimeout(() => setState("", LABEL), kind === "err" ? 4000 : 2500);
  }

  async function run() {
    if (busy) return;
    busy = true;
    setState("busy", "导出中…", ICON_SPIN);
    try {
      const md = await exportMarkdown();
      // The clipboard only accepts writes while this window is focused. A long export can
      // finish after the user switched apps, so wait for the window to come back if needed.
      if (!document.hasFocus()) {
        setState("busy", "回到窗口后复制…", ICON_SPIN);
        await new Promise((resolve) => {
          const onFocus = () => { window.removeEventListener("focus", onFocus); resolve(); };
          window.addEventListener("focus", onFocus);
          ctx.onCleanup(() => window.removeEventListener("focus", onFocus));
        });
      }
      await navigator.clipboard.writeText(md);
      const chars = md.length >= 10000 ? `${Math.round(md.length / 1000)}k` : String(md.length);
      setState("ok", `已复制 · ${chars} 字符`);
      window.__agyClaudeExport.last = { length: md.length, head: md.slice(0, 120) };
    } catch (e) {
      ctx.log("export failed", e);
      setState("err", `失败：${e.message}`);
    } finally {
      busy = false;
    }
  }

  ctx.on(btn, "click", (e) => { e.preventDefault(); e.stopPropagation(); run(); });
  ctx.on(document, "keydown", (e) => {
    if (e.metaKey && e.altKey && !e.shiftKey && (e.code === "KeyE" || e.key === "e" || e.key === "´")) {
      if (!cascadeId()) return;
      e.preventDefault(); e.stopPropagation(); run();
    }
  }, true);

  window.__agyClaudeExport = { run, exportMarkdown, last: null };
  ctx.onCleanup(() => { delete window.__agyClaudeExport; clearTimeout(resetTimer); });
}
