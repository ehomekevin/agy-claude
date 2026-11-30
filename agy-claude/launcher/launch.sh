#!/bin/zsh
# "Antigravity Claude" launcher: start Antigravity with its opt-in DevTools port so
# the agy-claude daemon can inject plugins. Nothing inside Antigravity.app is changed.
AGY="/Applications/Antigravity.app"
BIN="$AGY/Contents/MacOS/Antigravity"
PORT=9339
LABEL="local.agy-claude"
ARGS=(--remote-debugging-port=$PORT --remote-debugging-address=127.0.0.1)

# Make sure the daemon is up (no-op if it is already running).
launchctl kickstart "gui/$(id -u)/$LABEL" >/dev/null 2>&1

is_running()  { pgrep -f "^$BIN( |$)" >/dev/null 2>&1; }   # main process only, not helpers
has_port()    { pgrep -f "^$BIN .*--remote-debugging-port=" >/dev/null 2>&1; }

if [[ ! -d "$AGY" ]]; then
  osascript -e 'display alert "没有找到 Antigravity" message "请先安装 /Applications/Antigravity.app。" as warning' >/dev/null
  exit 1
fi

if ! is_running; then
  open -a "$AGY" --args "${ARGS[@]}"
  exit 0
fi

if has_port; then
  open -a "$AGY"   # already plugin-ready: just bring it to the front
  exit 0
fi

answer=$(osascript -e 'button returned of (display dialog "Antigravity 正在以普通方式运行，需要重启它才能启用 Claude 插件。\n\n正在运行的 Agent 任务会被中断。现在重启吗？" buttons {"取消", "重启"} default button "重启" cancel button "取消" with title "Antigravity Claude" with icon caution)' 2>/dev/null)
[[ "$answer" == "重启" ]] || exit 0

osascript -e 'quit app "Antigravity"' >/dev/null 2>&1
for _ in {1..60}; do is_running || break; sleep 0.25; done
if is_running; then
  osascript -e 'display alert "Antigravity 没有退出" message "请手动退出 Antigravity 后再打开 Antigravity Claude。" as warning' >/dev/null
  exit 1
fi
open -a "$AGY" --args "${ARGS[@]}"
