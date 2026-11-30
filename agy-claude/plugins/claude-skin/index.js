(ctx) => {
  // All visual rules live in style.css and are gated on these body classes,
  // so settings can switch parts of the skin without touching the CSS.
  const classes = ["agyc-skin"];
  if (ctx.settings.serifResponses === true) classes.push("agyc-serif");
  if (ctx.settings.uiFont === "system") classes.push("agyc-sysfont");
  document.body.classList.add(...classes);

  // Reply typography, clamped to sane ranges; exposed as CSS variables used by style.css.
  const num = (v, d, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  const s = ctx.settings;
  const vars = {
    "--agyc-resp-size": `${num(s.responseFontSize, 16, 13, 20)}px`,
    "--agyc-resp-lh": String(num(s.responseLineHeight, 1.65, 1.3, 2)),
    "--agyc-resp-ls": `${num(s.responseLetterSpacing, 0, -0.05, 0.1)}em`,
    "--agyc-para-gap": `${num(s.paragraphGap, 14, 0, 32)}px`,
  };
  for (const [k, v] of Object.entries(vars)) document.body.style.setProperty(k, v);

  return () => {
    document.body.classList.remove(...classes);
    for (const k of Object.keys(vars)) document.body.style.removeProperty(k);
  };
}
