(ctx) => {
  // Claude-style pinned task list for Antigravity's own `update_steps` plans.
  // Source 1: React state of the reply turns (trajectorySlice.stepsInSlice) -> latest update_steps args.
  // Source 2 (fallback): the newest native plan card in the page ([data-testid="step-plan"]).
  // Never writes to React-managed nodes except a data attribute on old native cards / the scroller.
  const S = ctx.settings;
  const LABEL = { pending: "未开始", in_progress: "进行中", done: "已完成", skipped: "已跳过", failed: "失败" };
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fiberOf = (el) => { const k = Object.keys(el).find((x) => x.startsWith("__reactFiber$")); return k ? el[k] : null; };
  const responses = () => [...document.querySelectorAll('[data-testid="agent-response"]')];
  const isWorking = () => { const r = responses().pop(); return !!r && [...r.querySelectorAll("h6")].some((h) => /working/i.test(h.textContent)); };

  // ---------- reading the plan ----------
  function sliceOf(resp) {
    let f = fiberOf(resp);
    for (let up = 0; f && up < 40; f = f.return, up++) { const ts = f.memoizedProps && f.memoizedProps.trajectorySlice; if (ts) return ts; }
    return null;
  }
  function fromState() {
    const seen = new Set();
    for (const resp of responses().reverse()) {
      const ts = sliceOf(resp); if (!ts || seen.has(ts)) continue; seen.add(ts);
      const bag = ts.stepsInSlice || {};
      const keys = Object.keys(bag).map(Number).filter((n) => !Number.isNaN(n)).sort((a, b) => b - a);
      for (const k of keys) {
        const tc = bag[k] && bag[k].metadata && bag[k].metadata.toolCall;
        if (!tc || tc.name !== "update_steps") continue;
        try {
          const steps = JSON.parse(tc.argumentsJson || "{}").steps;
          if (Array.isArray(steps) && steps.length) return { items: steps.map((s) => ({ title: String(s.title || ""), status: String(s.status || "pending") })), src: "state", id: `${ts.trajectoryId || ts.conversationId}:${k}` };
        } catch { /* still streaming the arguments; keep the previous plan */ }
      }
    }
    return null;
  }
  function fromDom() {
    const cards = document.querySelectorAll('[data-testid="step-plan"]'); const card = cards[cards.length - 1];
    if (!card) return null;
    const items = [...card.querySelectorAll('[data-testid="step-plan-item"]')].map((li) => ({ title: (li.querySelector("span[title]") || li).getAttribute("title") || li.textContent.trim(), status: li.dataset.status || "pending" }));
    return items.length ? { items, src: "dom", id: "dom:" + items.map((i) => i.title).join("|").slice(0, 200) } : null;
  }
  const readPlan = () => fromState() || fromDom();

  // ---------- dock ----------
  const dock = document.createElement("div");
  dock.id = "agyc-plan";
  dock.innerHTML = `<div class="p-h"><span class="p-ring"></span><span class="p-title">计划</span><span class="p-count"></span><span class="p-cur"></span>
    <svg class="p-chev" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4 10l4-4 4 4"/></svg></div>
    <div class="p-bar"><i></i></div><ol class="p-list"></ol>`;
  ctx.addElement(dock);
  const $ = (s) => dock.querySelector(s);

  const ICON = {
    done: `<svg width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M4.8 8.2l2.1 2.1 4.3-4.5" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    pending: `<svg width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>`,
    skipped: `<svg width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="3 2.5"/></svg>`,
    failed: `<svg width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M5.5 5.5l5 5M10.5 5.5l-5 5" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg>`,
    paused: `<svg width="16" height="16" viewBox="0 0 16 16"><rect x="5" y="4.5" width="2" height="7" rx=".8" fill="currentColor"/><rect x="9" y="4.5" width="2" height="7" rx=".8" fill="currentColor"/></svg>`,
  };
  const ring = (done, total) => { const c = 2 * Math.PI * 6, k = total ? done / total : 0;
    return `<svg width="18" height="18" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-opacity=".22" stroke-width="2.2"/><circle cx="8" cy="8" r="6" fill="none" stroke="var(--p-accent)" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="${k * c} ${c}" transform="rotate(-90 8 8)"/></svg>`; };

  let plan = null, lastPath = location.pathname, open = true, userToggled = false, doneAt = 0, prevStatus = [];
  ctx.on($(".p-h"), "click", () => { open = !open; userToggled = true; render(true); });

  function stats(items) { const n = (s) => items.filter((i) => i.status === s).length; const skipped = n("skipped"); return { done: n("done"), total: items.length - skipped, failed: n("failed") }; }

  function render(force = false) {
    if (!plan) { dock.classList.remove("show"); setPad(0); return; }
    const { done, total } = stats(plan.items);
    const allDone = total > 0 && done >= total;
    const running = isWorking();
    const cur = plan.items.find((i) => i.status === "in_progress") || plan.items.find((i) => i.status === "pending");
    if (allDone && !doneAt) doneAt = performance.now();
    if (!allDone) doneAt = 0;
    const mini = allDone && S.autoCollapse !== false && doneAt && performance.now() - doneAt > 3000 && !userToggled;
    dock.classList.toggle("mini", !!mini);
    dock.classList.toggle("open", open && !mini);
    $(".p-ring").innerHTML = ring(done, total);
    $(".p-title").textContent = allDone ? "✓ 计划完成" : "计划";
    $(".p-count").textContent = `${done} / ${total}`;
    $(".p-cur").textContent = !allDone && cur ? `· ${cur.status === "in_progress" ? "" : "下一步："}${cur.title}` : "";
    $(".p-bar i").style.width = `${total ? (done / total) * 100 : 0}%`;
    const list = $(".p-list");
    const sig = plan.items.map((i) => i.status + i.title).join("\n") + running;
    if (force || list.dataset.sig !== sig) {
      list.dataset.sig = sig;
      list.innerHTML = plan.items.map((it, i) => {
        const icon = it.status === "in_progress" ? (running ? `<span class="p-spin"></span>` : ICON.paused) : (ICON[it.status] || ICON.pending);
        const popped = prevStatus[i] && prevStatus[i] !== "done" && it.status === "done" ? " pop" : "";
        return `<li data-s="${esc(it.status)}" class="${popped}"><span class="p-ic">${icon}</span><span class="p-tx" title="${esc(it.title)}">${esc(it.title)}</span><span class="p-st">${it.status === "in_progress" && !running ? "已暂停" : LABEL[it.status] || ""}</span></li>`;
      }).join("");
      prevStatus = plan.items.map((i) => i.status);
    }
    dock.classList.add("show");
    place();
  }

  // ---------- placement: above the composer, same width; reserve space in the scroller ----------
  let padEl = null;
  function scroller() {
    let e = responses().pop();
    while (e && e !== document.body) { const s = getComputedStyle(e); if (/auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 4) return e; e = e.parentElement; }
    return null;
  }
  function setPad(h) {
    const sc = h ? scroller() : null;
    if (padEl && padEl !== sc) { padEl.removeAttribute("data-agyc-plan-pad"); padEl = null; }
    if (sc && h) {
      const nearBottom = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 48;
      if (!sc.hasAttribute("data-agyc-plan-pad")) { sc.dataset.agycPlanBase = parseFloat(getComputedStyle(sc).paddingBottom) || 0; sc.setAttribute("data-agyc-plan-pad", ""); }
      const want = `${(Number(sc.dataset.agycPlanBase) || 0) + h + 14}px`;
      if (document.body.style.getPropertyValue("--agyc-plan-pad") !== want) {
        document.body.style.setProperty("--agyc-plan-pad", want);
        if (nearBottom) sc.scrollTop = sc.scrollHeight; // keep following the conversation's end
      }
      padEl = sc;
    }
  }
  ctx.addStyle(`[data-agyc-plan-pad]{padding-bottom:var(--agyc-plan-pad,0px)!important}`);
  function place() {
    const box = document.querySelector('[data-testid="agent-input-box"] .surface-composer') || document.querySelector('[data-testid="agent-input-box"]');
    if (!box) { dock.classList.remove("show"); return; }
    const r = box.getBoundingClientRect();
    Object.assign(dock.style, { left: `${r.left}px`, width: `${r.width}px`, bottom: `${window.innerHeight - r.top + 10}px` });
    setPad(dock.getBoundingClientRect().height);
  }

  // ---------- old native cards: keep the newest, fold the rest ----------
  function foldOldCards() {
    const cards = [...document.querySelectorAll('[data-testid="step-plan"]')];
    // While the dock shows the live plan, the newest native card is an exact duplicate: fold it too.
    const dockLive = dock.classList.contains("show") && !dock.classList.contains("mini");
    cards.forEach((c, i) => {
      const newest = i === cards.length - 1;
      const fold = newest ? S.foldCurrentCard !== false && dockLive : S.collapseOldCards !== false;
      const items = c.querySelectorAll('[data-testid="step-plan-item"]'); const done = c.querySelectorAll('[data-status="done"]').length;
      const label = newest ? `当前计划（${done}/${items.length}）· 见输入框上方的清单` : `计划已更新（${done}/${items.length}）· 点击展开`;
      if (fold) { if (c.getAttribute("data-agyc-old") !== label) c.setAttribute("data-agyc-old", label); }
      else if (c.hasAttribute("data-agyc-old")) { c.removeAttribute("data-agyc-old"); c.removeAttribute("data-agyc-open"); }
    });
  }
  ctx.on(document, "click", (e) => {
    const c = e.target.closest && e.target.closest('[data-testid="step-plan"][data-agyc-old]');
    if (!c) return;
    if (c.hasAttribute("data-agyc-open")) c.removeAttribute("data-agyc-open"); else c.setAttribute("data-agyc-open", "");
  }, true);
  ctx.onCleanup(() => {
    document.querySelectorAll("[data-agyc-old],[data-agyc-open]").forEach((c) => { c.removeAttribute("data-agyc-old"); c.removeAttribute("data-agyc-open"); });
    document.querySelectorAll("[data-agyc-plan-pad]").forEach((e) => e.removeAttribute("data-agyc-plan-pad"));
    document.body.style.removeProperty("--agyc-plan-pad");
  });

  // ---------- loop ----------
  function tick() {
    if (location.pathname !== lastPath) { lastPath = location.pathname; plan = null; open = true; userToggled = false; doneAt = 0; prevStatus = []; }
    if (!/^\/c\//.test(location.pathname)) { plan = null; render(); return; }
    const p = readPlan();
    if (p && (!plan || p.id !== plan.id || JSON.stringify(p.items) !== JSON.stringify(plan.items))) {
      const isNew = !plan || p.id !== plan.id;
      plan = p;
      if (isNew && !userToggled) open = true; // a new plan from the agent opens the list
    }
    // No plan readable right now (e.g. Antigravity folded the finished turn's steps away): keep the
    // last plan of this conversation so the "✓ 计划完成" pill stays instead of vanishing.
    render();
    foldOldCards();
  }
  tick();
  ctx.setInterval(tick, 400);
  ctx.on(window, "resize", place);

  window.__agyClaudePlan = { readPlan, state: () => ({ plan, open, src: plan && plan.src }) };
  ctx.onCleanup(() => { delete window.__agyClaudePlan; });
}
