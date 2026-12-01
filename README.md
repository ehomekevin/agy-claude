<div align="center">

# agy-claude

**让 Google Antigravity 用起来像 Claude**

暖色皮肤 · 计划清单与审批卡 · 平滑流式输出 · 额度胶囊与提醒 · 在访达中显示 · 一键导出 Markdown · 可插拔插件系统

![macOS](https://img.shields.io/badge/macOS-only-1f1e1d?logo=apple&logoColor=white)
![version](https://img.shields.io/badge/version-1.1.0-d97757)
![license](https://img.shields.io/badge/license-MIT-262624)
![no app patching](https://img.shields.io/badge/Antigravity.app-untouched-6a8a3f)

[English](#english) · [安装](#安装) · [功能](#功能) · [工作原理](#工作原理) · [常见问题](#常见问题)

<img src="docs/images/after-claude-dark.png" alt="装上 agy-claude 之后的 Antigravity（暗色）" width="860">

</div>

---

## 安装

需要 macOS 和 [Antigravity](https://antigravity.google)。**不用另外装 Node.js**。

```bash
curl -fsSL https://raw.githubusercontent.com/ehomekevin/agy-claude/main/install.sh | bash
```

装完以后，把 `~/Applications` 里的 **Antigravity Claude** 拖到 Dock，以后都用它打开 Antigravity。

<sub>想先看脚本内容再运行：[install.sh](install.sh) · 更新：`agy-claude update` · 卸载：`agy-claude uninstall`</sub>

## 对比

<table>
<tr><th>原版 Antigravity</th><th>装上 agy-claude</th></tr>
<tr>
<td><img src="docs/images/before-stock-dark.png" alt="原版"></td>
<td><img src="docs/images/after-claude-dark.png" alt="agy-claude 暗色"></td>
</tr>
<tr><td colspan="2" align="center"><img src="docs/images/after-claude-light.png" alt="agy-claude 亮色" width="70%"><br><sub>亮色模式：跟随 Antigravity 自己的外观设置</sub></td></tr>
</table>

## 功能

| 插件 | 做什么 |
|---|---|
| 🎨 **Claude 皮肤** | 暖色配色（`#262624` / `#FAF9F5`）、陶土橙强调色、Claude 式的正文排版（字号、行高、段落间距可调）、消息气泡、圆角输入框；跟随亮色/暗色 |
| 📋 **计划清单** | Agent 做计划时，输入框上方固定一份 Claude 式任务清单：实时打勾、当前步骤高亮，下面一行“正在运行命令 12s”的实时状态，完成后自动收起 |
| ✅ **计划审批卡** | 计划模式结束时，输入框上方显示整理好的计划，一键「批准并执行」（`⌘↩`）或「继续修改」 |
| ✨ **流式输出** | 思考时显示跳动的星形；输出时把 Antigravity 一块块推送的文字**平滑逐字放出**，光标跟随，新段落淡入 |
| 📊 **额度胶囊** | 右下角常驻 5 小时额度和每周额度，点开看各额度组和重置时间；**额度低于 20% / 5% 时发系统通知** |
| 📁 **在访达中显示** | 侧栏项目、对话里的文件、改动列表、Files 面板：悬停出现按钮，或者 ⌥+点击直接在访达里定位 |
| 📋 **导出 Markdown** | 对话页标题栏一键复制整段对话（`⌥⌘E`） |
| ⚙️ **设置面板** | 右下角齿轮或 `⌥⌘,`：开关插件、改设置，所有窗口立即生效 |

<table>
<tr>
<td width="50%" align="center"><img src="docs/images/quota.png" alt="额度胶囊" width="340"><br><sub>额度胶囊：5 小时 + 每周额度</sub></td>
<td width="50%" align="center"><img src="docs/images/settings.png" alt="设置面板" width="380"><br><sub>设置面板：所有插件和选项</sub></td>
</tr>
</table>

> 💡 **任务完成通知**是 Antigravity 自带的功能：在 **Settings → Notifications** 里打开“Enable notifications for agent”即可。

## 工作原理

```
Antigravity Claude.app ──▶ 启动 Antigravity（带 --remote-debugging-port，只监听 127.0.0.1）
                                   │
后台服务（launchd，登录后自动运行）──▶ 通过调试端口把插件注入 Antigravity 的界面页面
                                   │
插件 ──▶ 改样式 / 调用 Antigravity 自己的本地接口（额度、导出、项目路径）
```

- **不修改 Antigravity.app 里的任何文件**。卸载后，用普通方式打开 Antigravity 就和原来一模一样。
- 插件之间互相隔离：一个插件出错，只会卸载它自己。停用插件后，它加的东西会全部清理掉。
- 皮肤优先覆盖 Antigravity 的语义 CSS 变量。流式平滑用的是 CSS 高亮接口，不改动页面节点。所以 Antigravity 更新后就算有失效，也只会退回原样，不会把界面弄坏。
- 后台服务只允许页面执行白名单里的操作：读取插件状态、开关插件、修改插件声明过的设置。

需求、技术方案和开发记录：[PRD](docs/PRD.md) · [SPEC](docs/SPEC.md) · [WP](docs/WP.md)

## 常见问题

<details>
<summary><b>为什么要用“Antigravity Claude”来打开？</b></summary>

插件需要 Antigravity 开启本机调试端口才能注入。直接点原版图标打开时端口不会开，插件就不生效。如果 Antigravity 已经以普通方式开着，启动器会问你要不要重启。
</details>

<details>
<summary><b>安全吗？</b></summary>

调试端口只监听 `127.0.0.1`，外部网络访问不到。但它开着时，本机的其他程序也能控制 Antigravity，请知悉。不用了可以卸载，或者直接用原版图标打开 Antigravity。
</details>

<details>
<summary><b>需要 Node.js 吗？</b></summary>

不需要。电脑上有 Node.js 22 以上版本就用它，没有的话会使用 Antigravity 自带的 Node（Electron 的 `ELECTRON_RUN_AS_NODE`）。
</details>

<details>
<summary><b>Antigravity 更新后还能用吗？</b></summary>

额度、导出、在访达中显示用的是 Antigravity 自己的接口，比较稳定。皮肤依赖它的 CSS 变量和 `data-testid` 标记，个别样式可能需要跟着更新。遇到问题欢迎提 issue。
</details>

## 命令

| 命令 | 作用 |
|---|---|
| `agy-claude status` | 查看版本、运行时、后台服务、窗口里已挂载的插件 |
| `agy-claude list` | 列出插件、开关和设置 |
| `agy-claude enable` / `disable <插件>` | 启用或停用插件，约 1 秒后生效 |
| `agy-claude set <插件> <设置> <值>` | 修改设置，例如 `set claude-skin paragraphGap 16` |
| `agy-claude update` | 从 GitHub 更新到最新版 |
| `agy-claude uninstall [--purge]` | 卸载；`--purge` 同时删除配置和用户插件 |
| `agy-claude launch` / `logs` / `version` | 打开 Antigravity / 查看后台日志 / 查看版本 |

<details>
<summary><b>各插件的设置项</b></summary>

| 插件 | 设置 |
|---|---|
| `claude-skin` | `serifResponses`、`uiFont`（`system` / `default`）、`responseFontSize`、`responseLineHeight`、`responseLetterSpacing`、`paragraphGap` |
| `smooth-stream` | `smoothReveal`、`fadeIn`、`fadeMs`、`caret`、`workingSpark` |
| `plan-dock` | `collapseOldCards`、`foldCurrentCard`、`autoCollapse`、`approvalCard`、`approveText` |
| `quota` | `pollSeconds`、`pinnedGroup`、`alerts`、`alertThresholds`（默认 `[0.2, 0.05]`） |
| `reveal-in-finder` | `hoverButton`、`altClick`、`inlineCodePaths` |
| `export-markdown` | `showButton`、`useConversationTitle` |
| `settings-panel` | `showGear`（面板本身只能用命令行关闭） |

这些设置都可以在设置面板里改，也可以用 `agy-claude set` 修改。
</details>

<details>
<summary><b>自己写插件</b></summary>

在 `~/Library/Application Support/AgyClaude/plugins/<插件 id>/` 下放这几个文件，保存后会自动加载：

```
plugin.json   {"id": "my-plugin", "name": "我的插件", "settings": {}, "settingLabels": {}, "settingOptions": {}}
index.js      (ctx) => { /* 页面里运行的代码 */ return () => { /* 可选的清理 */ } }
style.css     可选
```

`ctx` 提供这些方法：
- `addStyle`、`addElement`、`on`、`setInterval`、`onCleanup`：插件停用时自动清理；
- `rpc(method, body)`：调用 Antigravity 本地服务的接口；
- `bridge(op, args)`：请后台服务执行白名单里的操作；
- `settings`：插件设置；
- `log`：带插件名前缀的日志。

详见 [SPEC §3](docs/SPEC.md)。如果 id 和内置插件相同，会覆盖内置插件。
</details>

<details>
<summary><b>从源码安装 / 开发</b></summary>

```bash
git clone https://github.com/ehomekevin/agy-claude.git && cd agy-claude
node agy-claude/bin/agy-claude install     # 或：AGY_CLAUDE_SRC="$PWD" bash install.sh
```

安装脚本还支持两个环境变量：`AGY_CLAUDE_REF=<分支或标签>` 安装指定版本，`AGY_CLAUDE_NODE=<路径>` 指定使用哪个 Node。
</details>

## 附：Claude Theme（给 Antigravity IDE / VS Code）

仓库根目录还有一个 VS Code 配色主题，包含 **Claude Light** 和 **Claude Dark**，适用于 Antigravity IDE（编辑器版）。

```bash
npx @vscode/vsce package --allow-missing-repository
"/Applications/Antigravity IDE.app/Contents/Resources/app/bin/antigravity-ide" --install-extension claude-theme-0.1.0.vsix
```

安装后按 `Cmd+K Cmd+T` 选择主题。颜色定义在 `scripts/build-themes.js` 里，修改后运行 `node scripts/build-themes.js` 重新生成。

---

## English

**agy-claude** makes the standalone [Google Antigravity](https://antigravity.google) app on macOS look and feel like Claude:

- warm Claude-style skin with comfortable reading typography;
- a Claude-style pinned task list and a plan approval card for plan mode;
- smooth character-by-character streaming;
- a quota pill (5-hour and weekly limits) with low-quota alerts;
- Reveal in Finder everywhere;
- one-click Markdown export;
- an in-app settings panel.

It runs as pluggable add-ons injected through Antigravity's own opt-in debug port (localhost only). Nothing inside `Antigravity.app` is modified, and Node.js is optional.

```bash
curl -fsSL https://raw.githubusercontent.com/ehomekevin/agy-claude/main/install.sh | bash
```

Then open Antigravity with **Antigravity Claude** (in `~/Applications`). Update with `agy-claude update`, remove with `agy-claude uninstall`. The UI is in Chinese for now.

---

<sub>非官方社区项目，与 Anthropic、Google 均无关联。“Claude”和“Antigravity”是各自所有者的商标，这里只用来说明设计灵感和适用对象。· MIT License</sub>
