(ctx) => {
  // Antigravity exposes this in local windows (it's a no-op stub in SSH/remote windows).
  const native = window.electronNative;
  if (!native || typeof native.revealInFilePicker !== "function") {
    ctx.log("revealInFilePicker not available; plugin idle");
    return;
  }

  const S = ctx.settings;
  const isFileUri = (v) => typeof v === "string" && v.startsWith("file:///");
  const isAbsPath = (v) => typeof v === "string" && /^\/(Users|Volumes|private|opt|tmp|Applications|Library|usr|etc|var)\//.test(v);
  const toUri = (p) => "file://" + p.split("/").map((s) => encodeURIComponent(s)).join("/").replace(/%3A/g, ":");
  const fiberOf = (el) => { const k = Object.keys(el).find((x) => x.startsWith("__reactFiber$")); return k ? el[k] : null; };

  // ---------- resolving a file URI for an element ----------

  // 1) explicit attributes Antigravity puts on file references (chat file buttons, artifacts, changed files)
  function fromAttributes(el) {
    let e = el;
    for (let i = 0; e && i < 6; i++, e = e.parentElement) {
      if (e === document.body) break;
      for (const a of ["uri", "fileUri", "activeFileUri"]) {
        const v = e.dataset && e.dataset[a];
        if (isFileUri(v)) return v;
      }
    }
    return null;
  }

  // 2) React props of the nearest components (Files panel rows carry props.entry.uri, etc.)
  const PROP_KEYS = ["uri", "fileUri", "filePath", "path", "absolutePath", "resourceUri"];
  function fromFiber(el) {
    let f = fiberOf(el);
    for (let up = 0; f && up < 4; f = f.return, up++) {
      const p = f.memoizedProps;
      if (!p || typeof p !== "object") continue;
      for (const holder of [p, p.entry, p.file, p.node, p.item]) {
        if (!holder || typeof holder !== "object") continue;
        for (const k of PROP_KEYS) {
          const v = holder[k];
          if (isFileUri(v)) return v;
          if (isAbsPath(v)) return toUri(v);
          if (v && typeof v === "object" && isFileUri(v.uri)) return v.uri;
        }
      }
    }
    return null;
  }

  // 3) sidebar project header -> project id -> ReadProjects -> folder
  const projectCache = new Map(); // id -> Promise<uri|null>
  function projectFolder(id) {
    if (!projectCache.has(id)) {
      projectCache.set(id, ctx.rpc("ReadProjects", { ids: [id] }).then((r) => {
        const proj = (r.projects || []).find((p) => JSON.stringify(p).includes(id)) || (r.projects || [])[0];
        const m = proj && JSON.stringify(proj).match(/"(file:\/\/\/[^"]+)"/);
        return m ? m[1] : null;
      }).catch(() => { projectCache.delete(id); return null; }));
    }
    return projectCache.get(id);
  }
  function projectIdFor(el) {
    const header = el.closest('[data-testid="project-header-container"]');
    if (!header) return null;
    const section = header.closest("[data-sidebar-section-drop-id]");
    const id = section && section.dataset.sidebarSectionDropId;
    return id && /^[0-9a-f-]{36}$/.test(id) ? id : null;
  }

  // 4) path-looking text in inline code inside a response, resolved against the workspace
  function workspaceRoot(el) {
    let f = fiberOf(el);
    for (let up = 0; f && up < 60; f = f.return, up++) {
      const p = f.memoizedProps;
      const w = p && (p.trajectorySlice?.metadata?.workspaceUris || p.metadata?.workspaceUris || p.workspaceUris);
      if (Array.isArray(w) && isFileUri(w[0])) return w[0].replace(/\/$/, "");
    }
    return null;
  }
  function fromInlineCode(el) {
    if (!S.inlineCodePaths) return null;
    const code = el.closest('[data-testid="agent-response"] :not(pre) > code');
    if (!code) return null;
    let text = code.textContent.trim().replace(/:\d+(:\d+)?$/, ""); // drop :line[:col]
    if (!text || text.length > 300 || /\s/.test(text) || !text.includes("/")) return null;
    if (text.startsWith("~/")) text = "/Users/" + (workspaceRoot(code) || "").replace(/^file:\/\/\/Users\/([^/]+).*/, "$1") + text.slice(1);
    if (isAbsPath(text)) return toUri(text);
    if (/^[\w.@-][\w.@/-]*$/.test(text) && /(\.\w{1,8}|\/)$/.test(text)) {
      const root = workspaceRoot(code);
      if (root) return root + "/" + text.replace(/^\.\//, "").split("/").map(encodeURIComponent).join("/");
    }
    return null;
  }

  const cache = new WeakMap();
  function resolve(el) {
    if (!el || el.nodeType !== 1 || el.closest("#agyc-reveal, #agyc-quota")) return null;
    if (cache.has(el)) return cache.get(el);
    let r = null;
    const uri = fromAttributes(el) || fromFiber(el) || fromInlineCode(el);
    if (uri) r = { uri, anchor: anchorFor(el) };
    else {
      const pid = projectIdFor(el);
      if (pid) r = { projectId: pid, anchor: el.closest('[data-testid="project-header-container"]') };
    }
    cache.set(el, r);
    return r;
  }

  // The element we position the pill against: the row/button, not a tiny icon inside it.
  function anchorFor(el) {
    return el.closest('[data-uri], [data-file-uri], [role="treeitem"], button, a, code, li') || el;
  }

  async function uriOf(target) {
    if (target.uri) return target.uri;
    if (target.projectId) return projectFolder(target.projectId);
    return null;
  }

  async function reveal(target) {
    const uri = await uriOf(target);
    if (!uri) { ctx.log("no folder for", target); return false; }
    try { await native.revealInFilePicker(uri); return true; }
    catch (e) { ctx.log("reveal failed", e); return false; }
  }

  // ---------- hover pill ----------
  const pill = document.createElement("div");
  pill.id = "agyc-reveal";
  pill.setAttribute("role", "button");
  pill.title = "在访达中显示（也可以 ⌥+点击文件）";
  pill.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M1.75 4.25a1 1 0 0 1 1-1h3.4l1.5 1.5h5.6a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H2.75a1 1 0 0 1-1-1z"/></svg><span>在访达中显示</span>`;
  ctx.addElement(pill);

  let current = null; // { target, anchor }
  let showTimer = 0, hideTimer = 0;

  // Antigravity shows its own hover actions at the right edge of rows (e.g. project-header-actions);
  // stop the pill before them so it never covers those buttons.
  function rightEdge(anchor, r) {
    const actions = anchor.querySelector('[data-testid$="-actions"]');
    const a = actions && actions.getBoundingClientRect();
    return a && a.width > 0 && a.left > r.left ? a.left - 6 : r.right - 4;
  }

  function place(anchor) {
    const r = anchor.getBoundingClientRect();
    if (!r.width && !r.height) return false;
    const w = pill.offsetWidth || 104, h = 22;
    // Inline chips inside text (file references in a response): float above like a tooltip
    // so the file name itself stays readable.
    if (getComputedStyle(anchor).display.startsWith("inline")) {
      const top = r.top - h - 4 >= 4 ? r.top - h - 4 : r.bottom + 4;
      pill.style.left = `${Math.max(4, Math.min(r.left, window.innerWidth - w - 8))}px`;
      pill.style.top = `${top}px`;
      return true;
    }
    let left = Math.min(rightEdge(anchor, r) - w, window.innerWidth - w - 8);
    let top = r.top + (r.height - h) / 2;
    if (r.height > 60) top = r.top + 4;            // tall rows/blocks: top-right corner
    if (r.width < w + 40) { left = r.right + 6; }   // narrow chips: put the pill beside them
    if (left + w > window.innerWidth - 4) left = r.left - w - 6;
    pill.style.left = `${Math.max(4, left)}px`;
    pill.style.top = `${Math.max(4, Math.min(top, window.innerHeight - h - 4))}px`;
    return true;
  }

  function show(target) {
    clearTimeout(hideTimer);
    current = target;
    pill.classList.add("show");
    if (!place(target.anchor)) hide(true);
  }
  function hide(now) {
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    const go = () => { pill.classList.remove("show"); current = null; };
    now ? go() : (hideTimer = setTimeout(go, 250));
  }

  if (S.hoverButton !== false) {
    ctx.on(document, "mouseover", (e) => {
      if (pill.contains(e.target)) { clearTimeout(hideTimer); return; }
      const t = resolve(e.target);
      if (!t) {
        if (current && !current.anchor.contains(e.target)) hide();
        return;
      }
      if (current && current.anchor === t.anchor) { clearTimeout(hideTimer); return; }
      clearTimeout(showTimer);
      showTimer = setTimeout(() => show(t), 350);
    }, true);
    ctx.on(document, "scroll", () => hide(true), true);
    ctx.on(window, "blur", () => hide(true));
    ctx.on(pill, "mouseleave", () => hide());
    ctx.on(pill, "click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!current) return;
      pill.classList.add("flash");
      setTimeout(() => pill.classList.remove("flash"), 500);
      if (await reveal(current)) hide(true);
    });
  }

  // ---------- ⌥+click ----------
  if (S.altClick !== false) {
    ctx.on(document, "click", (e) => {
      if (!e.altKey || e.metaKey || e.ctrlKey) return;
      const t = resolve(e.target);
      if (!t) return;
      e.preventDefault();
      e.stopPropagation();
      reveal(t);
    }, true);
  }

  // Exposed for debugging / tests.
  window.__agyClaudeReveal = { resolve, uriOf };
  ctx.onCleanup(() => { delete window.__agyClaudeReveal; });
}
