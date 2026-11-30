(ctx) => {
  // All visual rules live in style.css and are gated on these body classes,
  // so settings can switch parts of the skin without touching the CSS.
  const classes = ["agyc-skin"];
  if (ctx.settings.serifResponses === true) classes.push("agyc-serif");
  if (ctx.settings.uiFont === "system") classes.push("agyc-sysfont");
  document.body.classList.add(...classes);
  return () => document.body.classList.remove(...classes);
}
