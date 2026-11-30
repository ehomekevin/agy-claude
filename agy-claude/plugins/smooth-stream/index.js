(ctx) => {
  // Streaming polish. Never writes to Antigravity's React-managed DOM:
  //  - fade-in uses the Web Animations API (el.animate), which leaves no attributes behind;
  //  - the caret / working spark is our own fixed-position element.
  //
  // Signals (from Antigravity's UI code and live observation):
  //  - the latest agent-response carries a hidden <h6> "Agent working" while the agent runs;
  //  - reply text streams into that agent-response; a "Thinking Ns" counter also ticks there,
  //    so we only measure text inside content blocks and ignore buttons/toggles.
  const S = ctx.settings;
  const fadeMs = Math.min(600, Math.max(80, Number(S.fadeMs) || 220));
  const reduced = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const BLOCK = "p, li, pre, table, blockquote, h1, h2, h3, h4, h5, h6, hr";
  const CONTENT = "p, li, pre, td, th, blockquote, h1, h2, h3, h4, h5";
  const STREAM_IDLE_MS = 1200;
  const SETTLE_MS = 800; // ignore the burst of nodes right after switching to another response

  const lastResponse = () => {
    const all = document.querySelectorAll('[data-testid="agent-response"]');
    return all.length ? all[all.length - 1] : null;
  };
  const inChrome = (el) => !!el.closest('button, [role="button"], summary, [aria-expanded]');

  function contentLength(resp) {
    let n = 0;
    for (const el of resp.querySelectorAll(CONTENT)) if (!inChrome(el)) n += el.textContent.length;
    return n;
  }

  function isWorking(resp) {
    if (!resp) return false;
    for (const h of resp.querySelectorAll("h6")) if (/working/i.test(h.textContent)) return true;
    return false;
  }

  // ---------- state ----------
  let lastResp = null, lastLen = 0, respSince = 0, streamingUntil = 0;
  const isStreaming = () => performance.now() < streamingUntil;
  const stats = { growthEvents: 0, chars: 0, gaps: [], lastGrowAt: 0 };

  function update() {
    const r = lastResponse();
    if (r !== lastResp) {
      lastResp = r;
      respSince = performance.now();
      lastLen = r ? contentLength(r) : 0;
      return false;
    }
    if (!r) return false;
    const len = contentLength(r);
    const grew = len > lastLen;
    if (grew) {
      const now = performance.now();
      streamingUntil = now + STREAM_IDLE_MS;
      stats.growthEvents++; stats.chars += len - lastLen;
      if (stats.lastGrowAt) stats.gaps.push(Math.round(now - stats.lastGrowAt));
      if (stats.gaps.length > 400) stats.gaps.shift();
      stats.lastGrowAt = now;
    }
    lastLen = len;
    return grew;
  }

  // ---------- fade-in of newly inserted blocks ----------
  const animated = new WeakSet();
  function fade(el) {
    if (animated.has(el) || reduced || S.fadeIn === false || inChrome(el)) return;
    animated.add(el);
    try {
      el.animate(
        [{ opacity: 0, transform: "translateY(3px)" }, { opacity: 1, transform: "none" }],
        { duration: fadeMs, easing: "cubic-bezier(.2,.7,.2,1)" }
      );
    } catch {}
  }

  const view = () => document.querySelector('[data-testid="conversation-view"]') || document.body;
  let observed = null;
  const mo = new MutationObserver((muts) => {
    update();
    const resp = lastResp;
    if (!resp) return;
    const live = isStreaming() || isWorking(resp);
    if (!live || performance.now() - respSince < SETTLE_MS) return; // history, navigation, virtualization
    for (const m of muts) {
      if (m.type !== "childList") continue;
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1 || !resp.contains(n)) continue;
        if (n.matches(BLOCK)) fade(n);
        else for (const b of n.querySelectorAll(BLOCK)) fade(b);
      }
    }
  });
  function observe() {
    const v = view();
    if (v === observed) return;
    mo.disconnect();
    observed = v;
    mo.observe(v, { subtree: true, childList: true, characterData: true });
    update();
  }
  observe();
  ctx.setInterval(observe, 1000); // the conversation view is replaced when switching conversations
  ctx.onCleanup(() => mo.disconnect());

  // ---------- caret (writing) / spark (working, not writing yet) ----------
  const caret = document.createElement("div");
  caret.id = "agyc-caret";
  caret.innerHTML = `<svg viewBox="0 0 10 10"><path fill="currentColor" d="M5 0 6.1 3.9 10 5 6.1 6.1 5 10 3.9 6.1 0 5 3.9 3.9z"/></svg>`;
  if (S.caret !== false) ctx.addElement(caret);

  function lastTextRect(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (t) => (t.data.trim() && !t.parentElement.closest('button, [role="button"], summary, svg, [aria-hidden="true"], h6') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP),
    });
    let t = null, n;
    while ((n = walker.nextNode())) t = n;
    if (!t) return null;
    const end = t.data.replace(/\s+$/, "").length;
    if (!end) return null;
    const range = document.createRange();
    range.setStart(t, end - 1);
    range.setEnd(t, end);
    const rects = range.getClientRects();
    return rects.length ? rects[rects.length - 1] : null;
  }

  function sparkSpot(resp) {
    // Below the last visible piece of the working response, kept above the composer.
    const r = resp.getBoundingClientRect();
    const composer = document.querySelector('[data-testid="agent-input-box"]');
    const limit = composer ? composer.getBoundingClientRect().top - 18 : window.innerHeight - 18;
    return { left: r.left + 2, top: Math.min(r.bottom + 6, limit) };
  }

  let raf = 0;
  function tick() {
    raf = requestAnimationFrame(tick);
    if (S.caret === false) return;
    const resp = lastResp && document.contains(lastResp) ? lastResp : null;
    if (!resp) { caret.classList.remove("show"); return; }
    if (isStreaming()) {
      const r = lastTextRect(resp);
      if (r && r.bottom > 0 && r.top < window.innerHeight) {
        caret.style.left = `${Math.round(r.right + 3)}px`;
        caret.style.top = `${Math.round(r.top + (r.height - 10) / 2)}px`;
        caret.classList.add("show");
        caret.dataset.mode = "writing";
        return;
      }
    }
    if (S.workingSpark !== false && isWorking(resp)) {
      const p = sparkSpot(resp);
      caret.style.left = `${Math.round(p.left)}px`;
      caret.style.top = `${Math.round(p.top)}px`;
      caret.classList.add("show");
      caret.dataset.mode = "working";
      return;
    }
    caret.classList.remove("show");
  }
  raf = requestAnimationFrame(tick);
  ctx.onCleanup(() => cancelAnimationFrame(raf));

  window.__agyClaudeStream = {
    isStreaming,
    isWorking: () => isWorking(lastResp),
    stats: () => ({ ...stats, gaps: stats.gaps.slice(-200), streaming: isStreaming(), working: isWorking(lastResp), lastLen }),
    resetStats: () => { stats.growthEvents = 0; stats.chars = 0; stats.gaps = []; stats.lastGrowAt = 0; },
  };
  ctx.onCleanup(() => { delete window.__agyClaudeStream; });
}
