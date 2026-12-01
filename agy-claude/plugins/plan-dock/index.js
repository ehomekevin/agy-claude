(ctx) => {
  // Claude-style plan experience for Antigravity, docked above the composer:
  //  1) Plan card  — the agent's own `update_steps` checklist, styled like Claude's task list,
  //                  plus a live status line ("⁘ 正在运行命令 12s").
  //  2) Approval card — when the latest turn ended with `exit_plan_mode`, show the plan with
  //                  "批准并执行 / 继续修改" actions (they type into Antigravity's own composer).
  // Data: React state of the reply turns (trajectorySlice.stepsInSlice, protobuf steps) with a
  // fallback to the native plan card in the page. Only data attributes are written to Antigravity's DOM.
  const S = ctx.settings;
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fiberOf = (el) => { const k = Object.keys(el).find((x) => x.startsWith("__reactFiber$")); return k ? el[k] : null; };
  const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const responses = () => [...document.querySelectorAll('[data-testid="agent-response"]')].filter(visible);
  const isWorking = () => { const r = responses().pop(); return !!r && [...r.querySelectorAll("h6")].some((h) => /working/i.test(h.textContent)); };

  // ---------------------------------------------------------------- state access
  function sliceOf(resp) {
    let f = fiberOf(resp);
    for (let up = 0; f && up < 40; f = f.return, up++) { const ts = f.memoizedProps && f.memoizedProps.trajectorySlice; if (ts) return ts; }
    return null;
  }
  const stepsOf = (ts) => { const bag = (ts && ts.stepsInSlice) || {}; return Object.keys(bag).map(Number).filter((n) => !Number.isNaN(n)).sort((a, b) => a - b).map((k) => ({ k, s: bag[k] })); };
  const toolOf = (s) => (s && s.metadata && s.metadata.toolCall) || null;
  // finished steps keep parsed args in step.value.args (argumentsJson is emptied); live ones only have argumentsJson
  const argsOf = (s) => {
    const v = s && s.step && s.step.value; if (v && v.args && typeof v.args === "object" && Object.keys(v.args).length) return v.args;
    const tc = toolOf(s); try { return tc && tc.argumentsJson ? JSON.parse(tc.argumentsJson) : null; } catch { return null; }
  };

  // latest update_steps (newest turn first), else the native card
  function readChecklist() {
    const seen = new Set();
    for (const resp of responses().reverse()) {
      const ts = sliceOf(resp); if (!ts || seen.has(ts)) continue; seen.add(ts);
      const steps = stepsOf(ts);
      for (let i = steps.length - 1; i >= 0; i--) {
        const tc = toolOf(steps[i].s); if (!tc || tc.name !== "update_steps") continue;
        const a = argsOf(steps[i].s); if (!a || !Array.isArray(a.steps) || !a.steps.length) continue;
        return { items: a.steps.map((x) => ({ title: String(x.title || ""), status: String(x.status || "pending") })), src: "state", id: `${ts.trajectoryId || ts.conversationId}:${steps[i].k}` };
      }
    }
    const cards = document.querySelectorAll('[data-testid="step-plan"]'); const card = cards[cards.length - 1];
    if (!card) return null;
    const items = [...card.querySelectorAll('[data-testid="step-plan-item"]')].map((li) => ({ title: (li.querySelector("span[title]") || li).getAttribute("title") || li.textContent.trim(), status: li.dataset.status || "pending" }));
    return items.length ? { items, src: "dom", id: "dom:" + items.map((i) => i.title).join("|").slice(0, 200) } : null;
  }

  // plan waiting for approval: the newest turn contains exit_plan_mode and the agent has stopped
  // Strict: the plan counts as "waiting" only if exit_plan_mode is the last tool call of the newest turn and
  // nothing but the agent's own text / system notes came after it (no newer user message, no other tool).
  const hash = (t) => { let h = 5381; for (let i = 0; i < t.length; i++) h = (h * 33 + t.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
  function readApproval() {
    const resp = responses().pop(); if (!resp || isWorking()) return null;
    const ts = sliceOf(resp); if (!ts) return null;
    const steps = stepsOf(ts);
    for (let i = steps.length - 1; i >= 0; i--) {
      const s = steps[i].s; const tc = toolOf(s); const kind = s && s.step && s.step.case;
      if (!tc) { if (kind === "plannerResponse" || kind === "systemMessage") continue; return null; }
      if (tc.name !== "exit_plan_mode") return null;
      const a = argsOf(s); const plan = a && typeof a.plan === "string" ? a.plan.trim() : "";
      return plan ? { plan, id: `${location.pathname}|${hash(plan)}` } : null;
    }
    return null;
  }

  // what the agent is doing right now (for the status line)
  const ACT = { run_command: "正在运行命令", read_file: "正在读取文件", view_file: "正在读取文件", edit_file: "正在编辑文件", write_file: "正在写入文件",
    search_web: "正在搜索网页", invoke_subagent: "正在调用子 Agent", manage_subagents: "正在协调子 Agent", call_mcp_tool: "正在调用工具",
    exit_plan_mode: "正在整理计划", enter_plan_mode: "正在进入计划模式", ask_question: "等待你的回答", manage_task: "正在管理任务" };
  const firstSeen = new Map();
  function readActivity() {
    if (!isWorking()) return null;
    const resp = responses().pop(); const ts = resp && sliceOf(resp);
    const steps = stepsOf(ts); const last = steps[steps.length - 1];
    const key = last ? `${ts.trajectoryId}:${last.k}` : "thinking";
    if (!firstSeen.has(key)) { firstSeen.set(key, performance.now()); if (firstSeen.size > 200) firstSeen.delete(firstSeen.keys().next().value); }
    const tc = last && toolOf(last.s);
    // update_steps finishes instantly; after it (or after the agent's own text) it is thinking or writing
    const writing = window.__agyClaudeStream && window.__agyClaudeStream.isStreaming && window.__agyClaudeStream.isStreaming();
    const label = writing ? "正在输出" : tc && ACT[tc.name] ? ACT[tc.name] : tc && tc.name !== "update_steps" ? "正在调用工具" : "思考中";
    return { label, secs: Math.floor((performance.now() - firstSeen.get(key)) / 1000) };
  }

  // ---------------------------------------------------------------- tiny markdown renderer (plan text)
  function md(src) {
    const inline = (s) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
    const out = []; let list = null;
    const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
    for (const raw of src.split("\n")) {
      const line = raw.replace(/\s+$/, "");
      let m;
      if (!line.trim()) { close(); continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { close(); out.push("<hr>"); continue; }
      if ((m = /^(#{1,4})\s+(.*)/.exec(line))) { close(); out.push(`<div class="a-h a-h${m[1].length}">${inline(m[2])}</div>`); continue; }
      if ((m = /^\s*\d+[.)]\s+(.*)/.exec(line))) { if (list !== "ol") { close(); out.push("<ol>"); list = "ol"; } out.push(`<li>${inline(m[1])}</li>`); continue; }
      if ((m = /^\s*[-*]\s+(.*)/.exec(line))) { if (list !== "ul") { close(); out.push("<ul>"); list = "ul"; } out.push(`<li>${inline(m[1])}</li>`); continue; }
      close(); out.push(`<p>${inline(line)}</p>`);
    }
    close(); return out.join("");
  }

  // ---------------------------------------------------------------- dock DOM
  const dock = document.createElement("div");
  dock.id = "agyc-plan";
  dock.innerHTML = `
    <div class="p-card p-checklist"><ol class="p-list"></ol><div class="p-done"></div></div>
    <div class="p-card p-approve">
      <div class="a-head"><span class="a-ic"></span><span class="a-title">计划已就绪 · 等你批准</span><button class="a-more">展开全文</button></div>
      <div class="a-body"></div>
      <div class="a-actions"><button class="a-ok">批准并执行 <kbd>⌘↩</kbd></button><button class="a-edit">继续修改</button></div>
    </div>
    <div class="p-status"><span class="p-dots"><i></i><i></i><i></i><i></i></span><span class="p-act"></span><span class="p-secs"></span></div>`;
  ctx.addElement(dock);
  const $ = (s) => dock.querySelector(s);
  $(".a-ic").innerHTML = `<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="2" width="10" height="12" rx="2"/><path d="M5.8 5.5h4.4M5.8 8h4.4M5.8 10.5h2.6"/></svg>`;

  const ICON = {
    done: `<svg width="18" height="18" viewBox="0 0 18 18"><circle cx="9" cy="9" r="7.2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M5.9 9.2l2.1 2.1 4.1-4.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    in_progress: `<svg width="18" height="18" viewBox="0 0 18 18"><circle cx="9" cy="9" r="6.6" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>`,
    pending: `<svg width="18" height="18" viewBox="0 0 18 18"><circle cx="9" cy="9" r="7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="3.2 2.6"/></svg>`,
    skipped: `<svg width="18" height="18" viewBox="0 0 18 18"><circle cx="9" cy="9" r="7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="1.4 2.6"/><path d="M5.5 9h7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
    failed: `<svg width="18" height="18" viewBox="0 0 18 18"><circle cx="9" cy="9" r="7.2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M6.6 6.6l4.8 4.8M11.4 6.6l-4.8 4.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,
  };

  // ---------------------------------------------------------------- composer actions (approval)
  const composerBox = () => [...document.querySelectorAll('[data-testid="agent-input-box"]')].find(visible) || null;
  const editor = () => { const b = composerBox(); return b && b.querySelector('[contenteditable="true"]'); };
  function fillComposer(text) {
    const ed = editor(); if (!ed) return false;
    ed.focus();
    const sel = window.getSelection(); sel.selectAllChildren(ed); sel.collapseToEnd();
    document.execCommand("insertText", false, text);
    return true;
  }
  async function sendComposer(text) {
    const path = location.pathname;
    if (!fillComposer(text)) return;
    await new Promise((r) => setTimeout(r, 180));
    // only send if we are still in the same conversation and the composer holds exactly our text
    const ed = editor();
    if (location.pathname !== path || !ed || ed.textContent.trim() !== text.trim()) { ctx.log("approve: composer changed, not sending"); return; }
    const box = composerBox(); const btn = box && box.querySelector('[data-testid="chat-composer-send-wrapper"] button:not([disabled])');
    if (btn) btn.click();
    else ed.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
  }
  // plans already answered (per conversation + plan text), so the card never comes back for them
  const HKEY = "agyc-plan-answered";
  const answered = new Set((() => { try { return JSON.parse(localStorage.getItem(HKEY) || "[]"); } catch { return []; } })());
  const markAnswered = (id) => { answered.add(id); try { localStorage.setItem(HKEY, JSON.stringify([...answered].slice(-200))); } catch {} };
  let approval = null, approvalOpen = false;
  const approvalShown = () => !!approval && !answered.has(approval.id) && dock.classList.contains("approving");
  ctx.on($(".a-ok"), "click", (e) => { e.preventDefault(); if (!approvalShown()) return; markAnswered(approval.id); render(); sendComposer(S.approveText || "批准，按这个计划执行。"); });
  ctx.on($(".a-edit"), "click", (e) => { e.preventDefault(); if (!approvalShown()) return; markAnswered(approval.id); render(); fillComposer("修改计划："); });
  ctx.on($(".a-more"), "click", (e) => { e.preventDefault(); approvalOpen = !approvalOpen; render(true); });
  ctx.on(document, "keydown", (e) => {
    if (!(e.metaKey && e.key === "Enter") || !approvalShown()) return;
    const ed = editor(); if (!ed || document.activeElement !== ed || ed.textContent.trim()) return; // only from the empty composer
    e.preventDefault(); e.stopPropagation(); $(".a-ok").click();
  }, true);

  // ---------------------------------------------------------------- render
  let plan = null, lastPath = location.pathname, doneAt = 0, prevStatus = [], listOpen = null;
  // listOpen: null = automatic, true = user expanded, false = user collapsed
  ctx.on($(".p-done"), "click", () => { listOpen = dock.classList.contains("collapsed"); render(true); });

  function render(force = false) {
    const showApproval = !!approval && !answered.has(approval.id);
    const act = readActivity();
    const hasPlan = !!plan;
    dock.classList.toggle("show", showApproval || hasPlan);
    dock.classList.toggle("approving", showApproval);

    // checklist card
    if (hasPlan && !showApproval) {
      const n = (s) => plan.items.filter((i) => i.status === s).length;
      const done = n("done"), total = plan.items.length - n("skipped");
      const allDone = total > 0 && done >= total;
      if (allDone && !doneAt) doneAt = performance.now(); if (!allDone) doneAt = 0;
      const auto = S.autoCollapse !== false && doneAt && performance.now() - doneAt > 2500;
      const collapsed = allDone && (listOpen === false || (listOpen !== true && auto));
      dock.classList.toggle("collapsed", !!collapsed);
      dock.classList.toggle("alldone", allDone);
      const chev = collapsed ? "展开" : "收起";
      if (force || $(".p-done").dataset.k !== done + chev) { $(".p-done").dataset.k = done + chev; $(".p-done").innerHTML = `${ICON.done}<span>${done} 个步骤已完成</span><span class="p-chev">${chev}</span>`; }
      const sig = plan.items.map((i) => i.status + i.title).join("\n");
      const list = $(".p-list");
      if (force || list.dataset.sig !== sig) {
        list.dataset.sig = sig;
        list.innerHTML = plan.items.map((it, i) => {
          const popped = prevStatus[i] && prevStatus[i] !== "done" && it.status === "done" ? " pop" : "";
          return `<li data-s="${esc(it.status)}" class="${popped}"><span class="p-ic">${ICON[it.status] || ICON.pending}</span><span class="p-tx" title="${esc(it.title)}">${esc(it.title)}</span></li>`;
        }).join("");
        prevStatus = plan.items.map((i) => i.status);
      }
    }
    // approval card
    if (showApproval) {
      const body = $(".a-body");
      if (force || body.dataset.id !== approval.id) { body.dataset.id = approval.id; body.innerHTML = md(approval.plan); }
      dock.classList.toggle("a-open", approvalOpen);
      $(".a-more").textContent = approvalOpen ? "收起" : "展开全文";
      $(".a-more").style.display = body.scrollHeight > 230 || approvalOpen ? "" : "none";
    }
    // status line (only while the agent works and a plan is shown)
    const st = $(".p-status");
    st.style.display = act && hasPlan && !showApproval ? "" : "none";
    if (act) { $(".p-act").textContent = act.label; $(".p-secs").textContent = `${act.secs}s`; }
    place();
  }

  // ---------------------------------------------------------------- placement above the composer
  let padEl = null;
  function scroller() {
    let e = responses().pop();
    while (e && e !== document.body) { const s = getComputedStyle(e); if (/auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 4) return e; e = e.parentElement; }
    return null;
  }
  function setPad(h) {
    const sc = h ? scroller() : null;
    if (padEl && padEl !== sc) { padEl.removeAttribute("data-agyc-plan-pad"); padEl = null; }
    if (!sc || !h) { document.body.style.removeProperty("--agyc-plan-pad"); return; }
    const nearBottom = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 48;
    if (!sc.hasAttribute("data-agyc-plan-pad")) { sc.dataset.agycPlanBase = parseFloat(getComputedStyle(sc).paddingBottom) || 0; sc.setAttribute("data-agyc-plan-pad", ""); }
    const want = `${(Number(sc.dataset.agycPlanBase) || 0) + h + 14}px`;
    if (document.body.style.getPropertyValue("--agyc-plan-pad") !== want) { document.body.style.setProperty("--agyc-plan-pad", want); if (nearBottom) sc.scrollTop = sc.scrollHeight; }
    padEl = sc;
  }
  ctx.addStyle(`[data-agyc-plan-pad]{padding-bottom:var(--agyc-plan-pad,0px)!important}`);
  function place() {
    // Anchor to the whole composer area: Antigravity shows its own panels (queued messages, background
    // tasks, progress) in a slot above the input surface, and the dock must sit above those, not on them.
    const box = composerBox();
    if (!box || !dock.classList.contains("show")) { setPad(0); if (!box) dock.classList.remove("show"); return; }
    const surf = box.querySelector(".surface-composer") || box;
    const sr = surf.getBoundingClientRect();
    let top = sr.top;
    for (const k of box.querySelectorAll(":scope > *, :scope > * > *")) { const r = k.getBoundingClientRect(); if (r.width > 0 && r.height > 0 && r.top < top) top = r.top; }
    Object.assign(dock.style, { left: `${sr.left}px`, width: `${sr.width}px`, bottom: `${window.innerHeight - top + 10}px` });
    setPad(dock.getBoundingClientRect().height);
  }

  // ---------------------------------------------------------------- native cards: one list only
  function foldNativeCards() {
    const cards = [...document.querySelectorAll('[data-testid="step-plan"]')];
    const dockLive = dock.classList.contains("show") && !dock.classList.contains("collapsed") && !dock.classList.contains("approving");
    cards.forEach((c, i) => {
      const newest = i === cards.length - 1;
      const fold = newest ? S.foldCurrentCard !== false && dockLive : S.collapseOldCards !== false;
      const items = c.querySelectorAll('[data-testid="step-plan-item"]'); const done = c.querySelectorAll('[data-status="done"]').length;
      const label = newest ? `当前计划（${done}/${items.length}）· 见输入框上方` : `计划已更新（${done}/${items.length}）· 点击展开`;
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

  // ---------------------------------------------------------------- loop
  function tick() {
    if (location.pathname !== lastPath) { lastPath = location.pathname; plan = null; approval = null; doneAt = 0; prevStatus = []; listOpen = null; approvalOpen = false; }
    if (!/^\/c\//.test(location.pathname)) { plan = null; approval = null; render(); return; }
    const p = readChecklist();
    if (p && (!plan || p.id !== plan.id || JSON.stringify(p.items) !== JSON.stringify(plan.items))) { if (!plan || p.id !== plan.id) listOpen = null; plan = p; }
    // keep the last checklist of this conversation when Antigravity folds a finished turn away
    approval = S.approvalCard === false ? null : readApproval();
    render();
    foldNativeCards();
  }
  tick();
  ctx.setInterval(tick, 400);
  ctx.on(window, "resize", place);

  window.__agyClaudePlan = { readChecklist, readApproval, readActivity, state: () => ({ plan, approval: approval && { id: approval.id, len: approval.plan.length }, src: plan && plan.src }) };
  ctx.onCleanup(() => { delete window.__agyClaudePlan; });
}
