# Antigravity 的 Claude 体验插件

本仓库包含两部分：

| 部分 | 作用于 | 内容 |
|---|---|---|
| [`agy-claude/`](agy-claude/) | **Antigravity 独立版**（`/Applications/Antigravity.app`） | 可插拔的插件系统：Claude 皮肤、流式输出、额度胶囊与提醒、在访达中显示、导出 Markdown、设置面板 |
| 根目录（VS Code 主题） | **Antigravity IDE**（以及 VS Code） | Claude Light / Claude Dark 配色主题 |

需求、技术方案和工作分解见 [docs/PRD.md](docs/PRD.md)、[docs/SPEC.md](docs/SPEC.md)、[docs/WP.md](docs/WP.md)。

> 这是一个非官方的社区项目，与 Anthropic 和 Google 均无关联。“Claude”和“Antigravity”是各自所有者的商标，这里只用来说明本项目的设计灵感和适用对象。

---

## 一、agy-claude（Antigravity 独立版）

不修改 Antigravity 的任何文件。它的工作方式是：用 Antigravity 官方支持的 `--remote-debugging-port`（只监听 127.0.0.1）启动它，再由一个后台服务把插件注入到界面里。

### 安装

需要 macOS，并且已经安装了 Antigravity。**不需要另外装 Node.js**：如果你的电脑上有 Node.js 22 以上版本就用它，没有的话会自动使用 Antigravity 自带的 Node。

在终端运行：

```bash
curl -fsSL https://raw.githubusercontent.com/ehomekevin/agy-claude/main/install.sh | bash
```

安装完成后：

1. 在 `~/Applications` 里找到 **Antigravity Claude**，拖到 Dock，替换原来的 Antigravity 图标；
2. 以后都**用它来打开 Antigravity**。如果 Antigravity 当时已经以普通方式开着，它会问你要不要重启。

安装脚本会做这几件事：
- 从 GitHub 下载最新代码到临时目录；
- 把程序复制到 `~/Library/Application Support/AgyClaude/app`；
- 注册后台服务，登录后自动运行，崩溃后自动重启；
- 生成启动器 `~/Applications/Antigravity Claude.app`；
- 安装 `agy-claude` 命令到 `~/.local/bin`。

Antigravity 的任何文件都不会被修改。安装可以重复执行，你的配置会保留。

> 想先看看脚本内容再运行，可以打开 [install.sh](install.sh)。也可以安装某个分支或标签：`AGY_CLAUDE_REF=<分支或标签>`；或者从本地克隆安装：`AGY_CLAUDE_SRC=/path/to/agy-claude bash install.sh`。

### 更新

```bash
agy-claude update
```

### 卸载

```bash
agy-claude uninstall
```

这会删除后台服务、启动器、命令行和程序文件，打开的 Antigravity 窗口会立即恢复原样。配置和用户插件默认保留，加 `--purge` 会一起删除。

如果 `agy-claude` 命令已经找不到了，也可以用安装脚本卸载：

```bash
curl -fsSL https://raw.githubusercontent.com/ehomekevin/agy-claude/main/install.sh | bash -s -- --uninstall
```

### 开发

修改代码后，在仓库根目录运行下面的命令，用本地代码重新安装：

```bash
node agy-claude/bin/agy-claude install
```

### 命令

| 命令 | 作用 |
|---|---|
| `agy-claude status` | 查看安装、后台服务、Antigravity 和窗口里已挂载的插件 |
| `agy-claude list` | 列出插件、开关和设置 |
| `agy-claude enable <插件>` / `disable <插件>` | 启用或停用插件，打开的窗口会在约 1 秒内更新 |
| `agy-claude set <插件> <设置> <值>` | 修改设置，例如 `set claude-skin serifResponses true` |
| `agy-claude launch` | 用插件模式打开 Antigravity |
| `agy-claude logs [行数]` | 查看后台日志 |
| `agy-claude eval <js>` | 在 Antigravity 窗口里执行 JS（调试用） |

### 内置插件

**`claude-skin`：Claude 皮肤**
- 暖色配色，跟随 Antigravity 自己的亮色/暗色设置：
  - 暗色：底 `#262624`，侧栏 `#1F1E1D`；
  - 亮色：底 `#FAF9F5`，侧栏 `#F0EEE6`。
- 陶土橙强调色和发送按钮，暖色的行内代码，用户消息气泡，圆角输入框。
- 回答正文：16px、行高 1.65、常规字重 400、暖白色、段落间距 14px，默认无衬线字体。
- 设置：
  - `serifResponses`（默认 `false`）：回答正文改用衬线字体；
  - `uiFont`（默认 `"system"`）：界面字体，`system` 表示使用系统无衬线字体（苹方），`default` 表示保留 Antigravity 原来的字体；
  - `responseFontSize`、`responseLineHeight`、`responseLetterSpacing`、`paragraphGap`：回答正文的字号、行高、字间距和段落间距。

**`smooth-stream`：流式输出**
- Agent 思考时，对话末尾显示一个 Claude 风格的跳动星形。
- Agent 输出时：
  - **平滑逐字显现**：Antigravity 大约每 140ms 一次推送约 36 个字，插件把这些字匀速放出来，大约每 50ms 显示 9 个字，只比真实文字晚约 0.17 秒；
  - 光标跟着最后显示出来的字走；
  - 新段落轻微淡入。
- 用的是 CSS 高亮接口和 Web 动画接口，不改动 Antigravity 页面的任何节点。
- 设置：`smoothReveal`、`fadeIn`、`fadeMs`、`caret`、`workingSpark`。

> **任务完成通知**：Antigravity 已经自带这个功能，不需要插件。在 Antigravity 的 **Settings → Notifications** 里打开“Enable notifications for agent”，Agent 完成任务或需要你处理时，就会弹系统通知（窗口不在前台时才会弹）。同一页里还可以打开提示音。

**`quota`：额度胶囊**
- 右下角显示额度组，比如 `Gemini 5h ▬ 90% │ 周 ▬ 45%`。点开能看到每个额度组的 5 小时额度、每周额度和重置时间，点击某个组可以把它固定到胶囊上。
- 数据来自 Antigravity 自己“Usage”面板用的接口（`RetrieveUserQuotaSummary`），读取失败时退回 `GetUserStatus`（只有 5 小时额度）。
- **额度提醒**：剩余额度第一次低于阈值时发系统通知，例如“Gemini 每周额度只剩 18%”，通知里会写重置时间；点击通知会打开额度面板。每个额度窗口、每个阈值在一个重置周期内只提醒一次；额度一下子掉过两个阈值时只发一条。
- 设置：`pollSeconds`（刷新间隔，默认 `60`）、`pinnedGroup`（默认固定显示的组名）、`alerts`（默认 `true`）、`alertThresholds`（默认 `[0.2, 0.05]`）。

**`reveal-in-finder`：在访达中显示**
- 鼠标悬停在文件或文件夹上，旁边会出现“在访达中显示”按钮；按住 ⌥ 点击，会直接在访达中定位，不会在 Antigravity 里打开文件。
- 生效的位置：侧栏的项目文件夹、对话里的文件引用和行内代码里的路径、改动文件列表、右侧 Files 面板。
- 调用的是 Antigravity 自带的原生接口，所以 SSH 远程窗口里不生效。
- 设置：`hoverButton`、`altClick`、`inlineCodePaths`，默认都是 `true`。

**`export-markdown`：导出 Markdown**
- 在对话页，点标题栏的“复制为 Markdown”或按 `⌥⌘E`，会把整个对话转成 Markdown 复制到剪贴板。
- 转换用的是 Antigravity 本地服务自带的接口。导出时把开头的“Chat Conversation”换成对话标题，并去掉空的段落。
- 长对话大约需要 3 秒。如果导出完成时 Antigravity 不在前台，会等你回到窗口后再复制。
- 设置：`showButton`、`useConversationTitle`，默认都是 `true`。

**`settings-panel`：设置面板**
- 点右下角的齿轮按钮，或者按 `⌥⌘,`，会打开“Claude 插件”面板。在面板里可以开关每个插件、修改设置、恢复默认，改动会立即在所有窗口生效。
- 面板通过后台服务修改配置，只允许开关已有的插件和修改插件声明过的设置，并且会检查值的类型。
- 面板本身只能用命令行关闭：`agy-claude disable settings-panel`。
- 设置：`showGear`（默认 `true`），控制是否显示齿轮按钮。

### 自己写插件

在 `~/Library/Application Support/AgyClaude/plugins/<插件 id>/` 下放这几个文件：

```
plugin.json   {"id": "my-plugin", "name": "我的插件", "settings": {}, "settingLabels": {}, "settingOptions": {}}
index.js      (ctx) => { /* 页面里运行的代码 */ return () => { /* 可选的清理 */ } }
style.css     可选
```

保存后会自动加载。如果 id 和内置插件相同，会覆盖内置插件。`ctx` 提供这些方法：

- `addStyle`、`addElement`、`on`、`setInterval`、`onCleanup`：通过它们添加的东西，插件停用时都会自动清理；
- `rpc(method, body)`：调用 Antigravity 本地服务的接口，自动带上认证 token；
- `bridge(op, args)`：请后台服务执行白名单里的操作（`getState`、`setEnabled`、`setSetting`、`resetSettings`）；
- `settings`：合并后的插件设置；
- `log`：带插件名前缀的日志。

一个插件出错不会影响其他插件。完整说明见 [SPEC §3](docs/SPEC.md)。

### 注意事项

- **必须通过启动器打开**，插件才会生效；直接点原版 Antigravity 图标打开时，调试端口不会开启，插件不起作用。
- **安全**：调试端口开着时，本机的其他程序也能控制 Antigravity（只限本机，外部网络访问不到）。不用了请卸载。
- **Antigravity 更新**：皮肤依赖 Antigravity 的语义 CSS 变量和 `data-testid` 标记。如果更新后某处样式失效，那一处只会退回原样，不会坏掉界面。额度胶囊用的是接口数据，更稳定。

---

## 二、Claude Theme（Antigravity IDE / VS Code）

为 Antigravity IDE（以及 VS Code）提供接近 Claude 应用观感的配色：

- **Claude Light**：`#FAF9F5` 纸白底，`#C96442` 陶土橙
- **Claude Dark**：`#262624` 暖炭黑底，`#D97757` 陶土橙

所有颜色都在 `scripts/build-themes.js` 的 `palettes` 里，改完后重新生成主题文件：

```bash
node scripts/build-themes.js
```

打包：

```bash
npx @vscode/vsce package --allow-missing-repository
```

安装：

```bash
"/Applications/Antigravity IDE.app/Contents/Resources/app/bin/antigravity-ide" --install-extension claude-theme-0.1.0.vsix
```

在 Antigravity IDE 里按 `Cmd+K Cmd+T`，选择 **Claude Light** 或 **Claude Dark**。

主题改不了字体。想让排版更接近 Claude，可以在 settings.json 里手动加：

```jsonc
{
  "editor.fontFamily": "'JetBrains Mono', 'SF Mono', Menlo, monospace",
  "editor.fontSize": 14,
  "editor.lineHeight": 1.6,
  "editor.cursorSmoothCaretAnimation": "on",
  "window.autoDetectColorScheme": true,
  "workbench.preferredLightColorTheme": "Claude Light",
  "workbench.preferredDarkColorTheme": "Claude Dark"
}
```
