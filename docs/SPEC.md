# 技术方案（SPEC）：agy-claude

> 状态：已实现（P0） · 对应 [PRD](PRD.md)

## 1. 总体架构

```
┌────────────────────────┐   启动时带参数：
│ Antigravity Claude.app │   --remote-debugging-port=9339
│ （启动器）              │   --remote-debugging-address=127.0.0.1
└───────────┬────────────┘
            ▼
┌────────────────────────┐   写入 DevToolsActivePort
│ Antigravity.app        │   （端口号 + 浏览器 WebSocket 路径）
│  └ UI 页面             │◀───────────────┐
│    https://127.0.0.1:* │                │ CDP：Target / Runtime / Page
└────────────────────────┘                │
                               ┌──────────┴───────────┐
   launchd（登录时启动）──────▶│ 加载程序 daemon.mjs   │
                               │ · 读取配置和插件目录 │
                               │ · 注入 host + 插件   │
                               │ · 文件变化后热更新   │
                               └──────────────────────┘
                                          ▲
                               agy-claude 命令行（修改配置）
```

关键决定：

- **不修改 Antigravity 的任何文件**，只使用它官方支持的调试端口。Antigravity 用普通方式启动时会删掉旧的端口文件，加载程序找不到端口就保持空闲，不会误连。
- 页面的 `/json` HTTP 接口返回 403，所以通过端口文件里的浏览器 WebSocket 路径连接，再用 `Target.attachToTarget`（`flatten` 模式）附加到各个页面。
- 只注入 URL 匹配 `^https://127\.0\.0\.1:\d+/` 的 `page` 类型目标，也就是 Antigravity 的主界面。内置浏览器、插件 iframe 和 `data:` 页面都不动。

## 2. 目录结构

**仓库内：**

```
agy-claude/
  bin/agy-claude          # 命令行入口（node）
  runtime/
    daemon.mjs            # 加载程序
    host.js               # 页面端插件宿主
    paths.mjs             # 路径和配置工具
    cdp.mjs               # 精简的 CDP 客户端
  plugins/
    quota/                # 额度胶囊
    claude-skin/          # Claude 皮肤
  launcher/launch.sh      # 启动器 App 的执行脚本
```

**安装后：**

| 产物 | 位置 |
|---|---|
| 程序文件 | `~/Library/Application Support/AgyClaude/app/` |
| 用户配置 | `~/Library/Application Support/AgyClaude/config.json` |
| 用户插件 | `~/Library/Application Support/AgyClaude/plugins/<id>/` |
| 日志 | `~/Library/Application Support/AgyClaude/daemon.log` |
| 后台服务 | `~/Library/LaunchAgents/local.agy-claude.plist`（RunAtLoad + KeepAlive） |
| 启动器 | `~/Applications/Antigravity Claude.app`（使用 Antigravity 的图标） |
| 命令行 | `~/.local/bin/agy-claude`（指向安装目录的软链接） |

## 3. 插件格式

```
<plugin-id>/
  plugin.json   # 清单
  index.js      # 页面端代码，一个 (ctx) => cleanup 函数表达式
  style.css     # 可选，挂载时自动注入，卸载时自动移除
```

`plugin.json`：

```json
{
  "id": "quota",
  "name": "额度胶囊",
  "description": "右下角显示 5 小时和每周额度",
  "version": "1.0.0",
  "order": 50,
  "enabledByDefault": true,
  "settings": { "pollSeconds": 60 }
}
```

`index.js` 示例：

```js
(ctx) => {
  const el = document.createElement("div");
  ctx.addElement(el);
  ctx.setInterval(() => { /* ... */ }, ctx.settings.pollSeconds * 1000);
  return () => { /* 额外清理（可选） */ };
}
```

**`ctx` 接口**（由 host 提供；通过它添加的东西，卸载时都会自动清理）：

| 成员 | 说明 |
|---|---|
| `id`, `settings` | 插件 id；合并后的设置（清单默认值 + 用户配置） |
| `addStyle(css)` | 注入样式 |
| `addElement(el, parent?)` | 挂载 DOM 元素 |
| `on(target, type, fn)` | 添加事件监听 |
| `setInterval(fn, ms)` | 添加定时器 |
| `onCleanup(fn)` | 注册自定义清理逻辑 |
| `rpc(method, body)` | 调用 `LanguageServerService/<method>`，自动带上 CSRF token |
| `log(...)` | 带插件前缀的日志 |

**隔离**：每个插件的挂载过程都包在 try/catch 里。一个插件出错只会卸载它自己，不影响其他插件。

**版本**：加载程序会对“插件代码 + 样式 + 设置”计算哈希，作为 version。内容变了就先卸载再重新挂载，没变就跳过。

## 4. 加载程序（daemon.mjs）

1. 每 3 秒检查一次端口文件；有端口就连接浏览器 WebSocket，并订阅 `Target.setDiscoverTargets`。
2. 每发现一个 UI 页面：
   - 生成注入包：`host.js` 加上每个已启用插件的 `__agyClaude.mount(id, version, settings, css, factory)`，最后调用 `__agyClaude.sync([...已启用的 id])`。
   - 用 `Page.addScriptToEvaluateOnNewDocument` 注册注入包，页面刷新后会自动重新注入；同时用 `Runtime.evaluate` 立即注入到当前页面。
3. 监听 `config.json` 和两个插件目录的变化，防抖 300ms 后重新生成注入包：
   - 对每个页面，先 `removeScriptToEvaluateOnNewDocument` 移除旧脚本、注册新脚本，再 `evaluate` 新的注入包。
   - `sync()` 会卸载已经被停用的插件。
4. 连接断开（Antigravity 退出）后回到第 1 步。
5. 日志写入 `daemon.log`，超过 1MB 时截断。
6. 运行环境：launchd 不继承 shell 的环境变量，plist 中显式设置 `NO_PROXY=127.0.0.1,localhost` 和 node 的绝对路径（安装时记录）。

## 5. 命令行

```
agy-claude install            安装或覆盖安装（可重复执行）
agy-claude uninstall          卸载，删除所有安装产物；配置默认保留，加 --purge 一起删除
agy-claude status             显示安装状态、后台服务、调试端口和已注入的页面
agy-claude list               列出插件及其开关状态
agy-claude enable <id>        启用插件
agy-claude disable <id>       停用插件
agy-claude set <id> <key> <value>   修改插件设置
agy-claude launch             等同于点击启动器
agy-claude logs               查看日志末尾
agy-claude update             从 GitHub 重新运行安装脚本
agy-claude version            显示版本
```

### 5.1 一行命令安装（install.sh，v1.1.0）

```
curl -fsSL https://raw.githubusercontent.com/ehomekevin/agy-claude/main/install.sh | bash
```

1. 检查是否为 macOS，以及 `/Applications/Antigravity.app` 是否存在。
2. **选择运行时**，按顺序：
   1. `AGY_CLAUDE_NODE` 指定的 Node；
   2. PATH 里 22 及以上版本的 `node`；
   3. Antigravity 自带的 Node：`Antigravity Helper` 加上 `ELECTRON_RUN_AS_NODE=1`。这依赖 Antigravity 开启了 `RunAsNode` fuse，实测是 Node v24.22，自带 WebSocket 和 fetch。用的是 Helper 而不是主程序，所以启动器检测 Antigravity 主进程时不会误把后台服务当成 Antigravity。
3. 从 `codeload.github.com/<repo>/tar.gz/<ref>` 下载到临时目录，安装完自动删除；也可以用 `AGY_CLAUDE_SRC` 指定本地源码。
4. 用选好的运行时执行 `agy-claude install`。安装程序会记录当前运行时，用在两个地方：
   - launchd 的 plist：`ProgramArguments[0]` 是运行时路径，需要时在 `EnvironmentVariables` 里加 `ELECTRON_RUN_AS_NODE=1`；
   - `~/.local/bin/agy-claude`：不再是软链接，而是一个带标记的 shell 包装脚本，用记录的运行时执行，所以 PATH 里没有 node 也能用。卸载时只删除带标记的包装脚本。
5. 卸载：`install.sh --uninstall`，会调用已安装的 `agy-claude uninstall`。

## 6. 启动器

用 `osacompile` 生成一个 AppleScript applet（原生 Mach-O 可执行文件），由它运行打包在 `Contents/Resources/launch.sh` 里的脚本。图标复制自 Antigravity，设置了 `LSUIElement`，所以不会在 Dock 上常驻；生成后做 ad-hoc 签名。

> 实测发现：在这台 macOS 上，可执行文件是 shell 脚本的 `.app` 包会被 LaunchServices 拒绝打开（错误 -10669），所以没有采用原定的纯脚本方案。

启动器的行为：

- Antigravity 没有运行：带调试参数启动它。
- 已经在运行，并且开着调试端口：直接把它切到前台。
- 已经在运行，但没开调试端口：用系统对话框询问“需要重启 Antigravity 才能启用 Claude 插件，现在重启吗？”，确认后退出并重新启动。
- 同时确保后台服务已加载（`launchctl kickstart`）。

## 7. 插件设计

### 7.1 quota（额度胶囊）

- 数据源：首选 `RetrieveUserQuotaSummary`，返回额度组和 bucket（`window` 为 `5h` 或 `weekly`，以及 `remainingFraction`、`resetTime`）；失败时退回 `GetUserStatus`，按剩余比例和重置时间相同来合并模型，只有 5 小时数据。
- 界面：沿用原型。右下角胶囊显示“组名 5h ▬ 95% │ 周 ▬ 47%”；点开后显示每个组的两条额度和重置时间；点击某个组可以固定显示。
- 设置：`pollSeconds`（默认 60）、`pinnedGroup`、`alerts`（默认 true）、`alertThresholds`（默认 `[0.2, 0.05]`）。
- **额度提醒（WP6.3）**：每次刷新后检查。只对第一次低于阈值的额度窗口用页面自带的 `Notification` 发通知（页面的通知权限是 `granted`）。
  - 去重的键：`组|窗口|重置时间|阈值`。只取跌破的最低一档阈值，同时把更高的阈值标记为已提醒，所以额度一下子掉过两档时只发一条。
  - 已提醒的记录存在 localStorage，到重置时间自动过期（API 没给重置时间时，一天后过期）。
  - 点击通知会把 Antigravity 切到前台，并展开额度面板。

### 7.2 claude-skin（Claude 皮肤）

- **配色**：用 `body.dark` / `body:not(.dark)` 加 `!important` 覆盖 Antigravity 的语义变量。这些变量写在 `<html>` 的内联样式上，所以要设置在 `body` 上让子元素继承。覆盖的变量包括 `--background`、`--content`、`--foreground`、`--primary`、`--cta`、`--secondary*`、`--muted*`、`--placeholder`、`--sidebar*`、`--shell`、`--card*`、`--glass*`、`--border`、`--link`、`--onyx-*`、`--editor-selection-*`、`.agy-inset-shell --shell-canvas`。
  - 暗色：底 `#262624`，侧栏 `#1F1E1D`，卡片 `#30302E`，文字 `#FAF9F5`，强调色 `#D97757`。
  - 亮色：底 `#FAF9F5`，侧栏 `#F0EEE6`，卡片 `#FFFFFF`，文字 `#141413`，强调色 `#C96442`。
- **字体**：界面使用系统无衬线字体（`-apple-system, "PingFang SC"`）。`[data-testid="agent-response"]` 里的正文改为 16px、行高 1.7，和 Claude 应用一样保持无衬线。打开 `serifResponses` 后改用衬线字体（`"Iowan Old Style", Charter, "Songti SC", Georgia, serif`）。代码始终保持等宽字体。
- **行内代码**：Antigravity 默认是冷蓝色，改为暖色（暗色 `#EBA07F`，亮色 `#B5532E`），并加浅色底。
- **消息**：`[data-testid="user-message-bubble"]` 改成圆角 16px 的气泡（暗色 `#1A1918`，亮色 `#F0EEE6`）。
- **输入框**：`.surface-composer` 是外圈 1px 描边，改为 20px 圆角加柔和阴影；`.surface-composer-card` 是内层卡片，暗色用 `#30302E`，亮色用白色。发送/语音按钮（`.bg-foreground.text-background`）改为陶土橙。
- **设置**：`serifResponses`（默认 false）、`uiFont`（`system` 或 `default`）。
- **回答正文排版**（2026-11-30 按反馈调整，数值是参照 Claude 的估计，都可以在设置面板里改）：
  - 实测 Antigravity 原来的值：16px、行高 1.7、字重 350、纯白、段落间距 8px（Markdown 容器 `.select-text.flex-col` 的 flex gap）。
  - 新的默认值：`responseFontSize` 16、`responseLineHeight` 1.65、`responseLetterSpacing` 0（单位 em）、`paragraphGap` 14（单位 px）；字重改为 400，粗体 600，颜色用 `var(--foreground)`。
  - 实现：插件把这些值转成 body 上的 CSS 变量 `--agyc-resp-*`，并限制在合理范围内。

### 7.6 smooth-stream（流式输出 L1，WP6.5）

- **信号**：
  - 最新的 `agent-response` 里有一个隐藏的 `h6`，Agent 工作时文字是“Agent working”，结束后是“Agent said”。
  - 回复文字是一块一块地写进这个元素的。实测约每 140ms 更新一次（p10 101ms，p90 196ms），每次约 36 个字符，没有段落被重建。
  - 同一个元素里的“Thinking Ns”计时器也会改变文字长度，所以判断“正在输出”时只统计 p、li、pre 等内容块里的文字，并排除按钮、折叠开关里的文字。
- **效果**：
  - 工作中但还没出字（思考阶段）：在回答下方显示一个跳动的星形，位置不会低于输入框；
  - 正在出字：光标跟在最后一个字后面；新插入的内容块用 `el.animate` 淡入；
  - 切换到另一个回答后 800ms 内不触发淡入，避免打开对话时整页一起淡入。
- **实测**：思考阶段 70 秒里星形一直显示；7 秒的输出期间触发了 22 次更新、5 次淡入，没有段落被重建。

### 7.3 reveal-in-finder（在访达中显示，WP6.1）

- **原生能力**：`window.electronNative.revealInFilePicker(fileUri)` 对应主进程里的 `shell:reveal-in-file-picker`，最终调用 Electron 的 `shell.showItemInFolder`。它只在本地窗口可用，SSH 远程窗口里是空实现，那时插件不启用。
- **找到文件路径的方法**，按顺序尝试：
  1. 元素或最近 6 层父元素上的 `data-uri`、`data-file-uri`、`data-active-file-uri`：覆盖对话里的文件引用、产物文件和展开后的改动文件列表；
  2. 最近 4 层 React 组件的 props：`uri`、`fileUri`、`path` 等字段，以及 `entry`、`file`、`node`、`item` 里的同名字段，覆盖 Files 面板（`props.entry.uri`）；
  3. 行内代码中像路径的文本：绝对路径直接使用；相对路径用对话的 `workspaceUris[0]` 拼接，工作区路径从 React 组件的 `trajectorySlice.metadata` 里找；
  4. 侧栏项目：用 `[data-sidebar-section-drop-id]` 拿到项目 id，调用 `ReadProjects {ids}` 得到 `folderUris`，结果会缓存。
- **交互**：
  - 悬停 350ms 后显示一个浮动按钮。它挂在 `document.body` 上，不插进 React 管理的 DOM；
  - 普通行：按钮放在行的右侧，避开 `[data-testid$="-actions"]` 这类操作按钮；
  - 行内的文件标签：按钮像提示框一样浮在上方；
  - ⌥+点击：在捕获阶段拦截，直接在访达中定位，不会触发 Antigravity 原来的点击行为。

### 7.5 export-markdown（导出 Markdown，WP6.4）

- **数据**：从 `location.pathname` 取 `/c/<cascadeId>`，调用 `GetCascadeTrajectory {cascadeId}` 拿到对话数据，再调用 `ConvertTrajectoryToMarkdown {trajectory}` 得到 `{markdown}`。这两个都是语言服务自带的接口。
- **后处理**：把开头的 `# Chat Conversation` 换成侧栏里这个对话的标题；删除下面没有内容的 `### …` 小标题。原生转换会给只有附件或审批操作的轮次生成空段落。
- **入口**：只在对话页显示，放在标题栏 `[data-testid="pane-titlebar-toolbar"]` 左侧的浮动按钮。它挂在 body 上，每 800ms 和窗口大小变化时重新对齐位置；快捷键是 `⌥⌘E`。
- **剪贴板**：使用 `navigator.clipboard.writeText`。它要求窗口有焦点，如果导出完成时窗口不在前台，就等 `focus` 事件之后再写入。
- **性能**：在一个很长的对话上实测，对话数据约 88 MB，转换后约 60 万字符，总共约 3.2 秒。

### 7.4 页面到后台的通道和设置面板（WP6.2）

- **通道**：后台服务附加到每个 UI 页面时，注册 CDP 绑定 `Runtime.addBinding({name: "__agyClaudeBridge"})`，页面刷新后依然有效。
  - 页面通过 `ctx.bridge(op, args)` 发送 `{id, op, args}`。
  - 后台服务收到 `Runtime.bindingCalled` 后，先确认来源是自己附加的页面，处理完再用 `Runtime.evaluate` 在同一个执行上下文里调用 `__agyClaude._reply(...)` 返回结果。页面端 10 秒内没有收到回复就报超时。
- **白名单**（`runtime/bridge.mjs`），其余操作一律拒绝：
  - `getState`：返回插件列表、开关状态、设置项、默认值、标签和可选值；
  - `setEnabled {id, enabled}`：插件必须存在，`enabled` 必须是布尔值；
  - `setSetting {id, key, value}`：设置项必须是插件清单里声明过的；值的类型必须和默认值一致（布尔、有限数字、500 字以内的文本、最多 20 项的简单值列表）；如果声明了 `settingOptions`，值必须在可选范围内；
  - `resetSettings {id}`：恢复这个插件的默认设置。
  - 页面不能读写任意文件，也不能执行命令。
- **插件清单新增字段**：
  - `settingLabels`：设置项的中文名称；
  - `settingOptions`：限定可选值，面板里显示为下拉框；
  - `core`：核心插件，面板里不能关掉。
- **页面端宿主升级**：`host.js` 带有 `HOST_VERSION`。新版本会先卸载旧版本挂载的所有插件，再接管，已经打开的窗口不用刷新也能升级。
- **设置面板**：
  - 入口：右下角的齿轮按钮，额度胶囊存在时自动排在它左边，并跟着它的宽度变化调整位置；快捷键 `⌥⌘,`（`⌘,` 是 Antigravity 自己的设置）。
  - 面板会根据设置的类型显示不同控件：开关、下拉框、数字、文本、逗号分隔的列表。
  - Esc 关闭面板。保存结果显示在底部。

## 8. 测试与验证

- 自动化：一个 `--eval` 调试命令，用来检查已挂载的插件、额度数据和关键变量的值。
- 手动：截图对比暗色和亮色两种模式；分别验证启用/停用、页面刷新、关闭窗口再打开、Antigravity 重启和卸载这几个场景。
- 卸载后检查：上面第 2 节表格里列出的产物全部不存在，Antigravity 正常启动时不带调试端口。
