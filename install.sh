#!/bin/bash
# agy-claude installer — Claude-style add-ons for the standalone Antigravity app (macOS).
#
#   Install / update:  curl -fsSL https://raw.githubusercontent.com/ehomekevin/agy-claude/main/install.sh | bash
#   Uninstall:         curl -fsSL https://raw.githubusercontent.com/ehomekevin/agy-claude/main/install.sh | bash -s -- --uninstall
#
# Options (environment variables):
#   AGY_CLAUDE_REF=<branch|tag>   install another branch or tag (default: main)
#   AGY_CLAUDE_SRC=<dir>          install from a local checkout instead of downloading
#   AGY_CLAUDE_NODE=<path>        force a specific Node.js binary
#
# Nothing inside Antigravity.app is modified. Node.js is optional: without Node >= 22 the
# Node runtime bundled in Antigravity is used.
set -euo pipefail

REPO="ehomekevin/agy-claude"
REF="${AGY_CLAUDE_REF:-main}"
AGY_APP="/Applications/Antigravity.app"
AGY_NODE="$AGY_APP/Contents/Frameworks/Antigravity Helper.app/Contents/MacOS/Antigravity Helper"

say()  { printf '%s\n' "$*"; }
fail() { printf '错误：%s\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = "Darwin" ] || fail "agy-claude 只支持 macOS"
[ -d "$AGY_APP" ] || fail "没有找到 $AGY_APP，请先安装 Antigravity（https://antigravity.google）"

# ---- pick a Node runtime -------------------------------------------------------------
RUNTIME=""; RUNTIME_ENV=""
node_ok() { "$1" -e 'process.exit(parseInt(process.versions.node) >= 22 ? 0 : 1)' >/dev/null 2>&1; }
if [ -n "${AGY_CLAUDE_NODE:-}" ]; then
  node_ok "$AGY_CLAUDE_NODE" || fail "AGY_CLAUDE_NODE=$AGY_CLAUDE_NODE 不是 Node.js 22 或更高版本"
  RUNTIME="$AGY_CLAUDE_NODE"
elif command -v node >/dev/null 2>&1 && node_ok "$(command -v node)"; then
  RUNTIME="$(command -v node)"
elif [ -x "$AGY_NODE" ] && ELECTRON_RUN_AS_NODE=1 "$AGY_NODE" -e 'process.exit(typeof WebSocket === "function" ? 0 : 1)' >/dev/null 2>&1; then
  RUNTIME="$AGY_NODE"; RUNTIME_ENV="ELECTRON_RUN_AS_NODE=1"
else
  fail "需要 Node.js 22 或更高版本（也没能使用 Antigravity 自带的 Node）。可以用 brew install node 安装后重试"
fi
run_cli() { env $RUNTIME_ENV "$RUNTIME" "$SRC/agy-claude/bin/agy-claude" "$@"; }

# ---- uninstall -------------------------------------------------------------------------
if [ "${1:-}" = "--uninstall" ]; then
  CLI_APP="$HOME/Library/Application Support/AgyClaude/app/bin/agy-claude"
  [ -f "$CLI_APP" ] || fail "没有找到已安装的 agy-claude"
  shift
  env $RUNTIME_ENV "$RUNTIME" "$CLI_APP" uninstall "$@"
  exit 0
fi

# ---- get the source ----------------------------------------------------------------------
if [ -n "${AGY_CLAUDE_SRC:-}" ]; then
  SRC="$(cd "$AGY_CLAUDE_SRC" && pwd)"
  [ -f "$SRC/agy-claude/bin/agy-claude" ] || fail "$SRC 不是 agy-claude 仓库"
  say "使用本地源码：$SRC"
else
  TMP="$(mktemp -d)"
  trap 'rm -rf "$TMP"' EXIT
  URL="https://codeload.github.com/$REPO/tar.gz/$REF"
  say "下载 $REPO@$REF …"
  curl -fsSL "$URL" -o "$TMP/src.tar.gz" || fail "下载失败：$URL"
  tar -xzf "$TMP/src.tar.gz" -C "$TMP"
  SRC="$(find "$TMP" -mindepth 1 -maxdepth 1 -type d | head -1)"
  [ -f "$SRC/agy-claude/bin/agy-claude" ] || fail "下载的内容里没有 agy-claude"
fi

say "使用运行时：$RUNTIME${RUNTIME_ENV:+（Antigravity 自带的 Node）}"
AGY_CLAUDE_RUNTIME_ENV="$RUNTIME_ENV" run_cli install
