<p align="center">
  <a href="https://scream.chat">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dots-dark.svg" />
      <img width="420" alt="SC CODE" src="assets/logo-dots-light.svg" />
    </picture>
  </a>
</p>

<p align="center"><b>装在你自己电脑上的 7×24 编程 Agent。</b><br/>有问题交给他。你去忙，他接着干。数据不出本机。企业级安全。</p>

<p align="center">
  <a href="https://github.com/LIUTod/scream-code/releases/download/v0.22.2/SCCODE-V0.22.2-MAC.dmg"><img src="assets/readme/download-macos.svg" alt="macOS 下载" height="44" /></a>
  <a href="https://github.com/LIUTod/scream-code/releases/download/v0.22.2/SCCODE-V0.22.2-WINDOWS.exe"><img src="assets/readme/download-windows.svg" alt="Windows 下载" height="44" /></a>
  <a href="https://github.com/LIUTod/scream-code/releases/download/v0.22.2/SCCODE-V0.22.2-LINUX.deb"><img src="assets/readme/download-linux.svg" alt="Linux 下载" height="44" /></a>
  <a href="#命令行"><img src="assets/readme/download-cli.svg" alt="命令行安装" height="44" /></a>
</p>

<p align="center">
  桌面版 <a href="https://github.com/LIUTod/scream-code/releases/tag/v0.22.2"><b>v0.22.2</b></a>（2026-12-12）·
  <a href="README.md">English</a> · 简体中文 ·
  <a href="https://scream.chat">scream.chat</a>
</p>

<p align="center"><img src="assets/readme/hero-zh.png" width="920" alt="SC CODE 桌面版：左边是会话，中间是对话，右边是 Agent 的工作区" /></p>

<table>
<tr>
<td width="150" align="center"><a href="https://todapi.work"><img src="assets/sponsor-todapi.png" alt="todapi" width="130" /></a></td>
<td><b>赞助商 · <a href="https://todapi.work">todapi</a></b>：DeepSeek、Kimi、MiniMax 等模型<b>低至 1 折起</b>，一个网关、一个 Key 覆盖多个模型，充值即用。感谢 todapi 对本项目的赞助。</td>
</tr>
</table>

## 它能做什么

| | |
| --- | --- |
| **关了也在干** | 交给后台的活，关掉窗口和终端照样跑；断电重启后自己接着干。改代码在独立的 git worktree 里，推送这类不可逆的事先问你。 |
| **目标驱动** | 说一个目标，它一轮轮做下去，由独立的裁判 Agent 验收；打回必须指出具体缺口。 |
| **一群 Agent 一起干** | 编码、探索、验证、评审等子 Agent 并行；桌面版的协作区看得见谁在干什么、说了什么。 |
| **给 Agent 用的浏览器** | 内置浏览器：Agent 按编号点按、输入、下载，光标看得见；你随时可以接管。 |
| **越用越会干** | 永久记忆跨会话共享；每周自查并提出改进，每次改动都能回滚。 |
| **随处可达** | 飞书、微信收发消息和审批；130+ 模型商，也能接任意 OpenAI 兼容端点。 |

## 设计：持久化的 Agent 运行时

<p align="center"><img src="assets/readme/architecture-zh.png" width="920" alt="图 1：持久化的 Agent 运行时——工作不随窗口、进程和机器中断" /></p>

大多数 Agent 的工作活在启动它的窗口或终端里：窗口一关、进程一崩、网络一断，这一轮就没了。SC CODE 把工作交给**会话**而不是进程：每个会话同一时刻只有一个持有者，退出时移交给常驻后台，打开时再接管回来，状态全部落在磁盘上。

于是 Agent 能做的事变了：**无人值守的工作时长**不再受窗口、崩溃、断网和重启限制；**丢失和重复的工作**在经验证的移交模型里降为零，一个会话从不出现两个写者；**对你的打断**只剩不可撤销的那几步，其余照常推进。移交协议和进程锁都写成了可执行的模型，穷举了每一种交错执行，检验找出并修掉了旧协议里的真实竞态。

## 下载

| | 安装包 | 运行环境 |
| --- | --- | --- |
| **macOS** | [`SCCODE-V0.22.2-MAC.dmg`](https://github.com/LIUTod/scream-code/releases/download/v0.22.2/SCCODE-V0.22.2-MAC.dmg)，或用下面一行命令 | Apple 芯片 |
| **Windows** | [`SCCODE-V0.22.2-WINDOWS.exe`](https://github.com/LIUTod/scream-code/releases/download/v0.22.2/SCCODE-V0.22.2-WINDOWS.exe) | Windows 10 / 11，x64 |
| **Linux** | [`SCCODE-V0.22.2-LINUX.deb`](https://github.com/LIUTod/scream-code/releases/download/v0.22.2/SCCODE-V0.22.2-LINUX.deb) | Debian / Ubuntu，x64 |
| **命令行** | `npm install -g scream-code` | Node.js >= 22.19 |

macOS 一行命令安装（推荐，不会弹安全提示）：

```bash
curl -fsSL https://github.com/LIUTod/scream-code/releases/latest/download/install-mac.sh | bash
```

> [!NOTE]
> 桌面版暂未经平台厂商签名。从浏览器下载的 `.dmg` 第一次打开需要右键“打开”；Windows 弹出 SmartScreen 时点**更多信息 → 仍要运行**。桌面版自带运行环境，不用另装 Node.js；建议装 [Git](https://git-scm.com/downloads)（后台改代码用 worktree）。

命令行和桌面版是同一个引擎、同一个 `~/.scream-code` 家目录：会话、记忆、技能和后台服务彼此共用。历次版本见 [Releases](https://github.com/LIUTod/scream-code/releases)。

## 命令行

```bash
npm install -g scream-code
scream                 # 终端界面
scream -C              # 接着当前目录上一次的会话
scream -p "修好 lint"  # 不进界面，跑一句就退出
```

首次启动进入模型配置向导（`/config`），之后用 `/model` 随时切换。要改文件或执行命令时会先请你审批。交给后台的工作关掉终端也会接着做；想让它在电脑重启后也自己起来，运行一次 `/service`。

<details>
<summary><b>全部斜杠命令</b>（输入 <code>/</code> 也能浏览）</summary>

| 指令 | 说明 |
|------|------|
| **模式与执行** | |
| `/auto` | 切换自动权限模式 |
| `/yes`（`/yolo`） | 切换自动批准模式 |
| `/ask` | 切换只读问答模式 |
| `/bot` | 无人值守模式：可逆操作自动执行，不可逆的拦下并进"待你处理" |
| `/goal [目标]`（`/goaloff`） | 查看/管理自动目标（目标驱动循环） |
| `/wolfpack`（`/wp`） | 切换群狼协作模式，自动批准 + 批量并发 |
| `/rlm` | RLM 模式：持久 Python 工作环境，`rlm()` 派生真实递归子代理 |
| `/rlm-max-depth [N]` | 查看/设置 RLM 递归深度上限（0 = 无限，默认无限） |
| `/script` | 脚本模式：在沙箱中运行 JavaScript 批量调用工具（默认开启） |
| `/plan` | 切换计划模式 |
| `/fusionplan`（`/fp`） | 融合计划模式（多子代理并行规划） |
| `/btw` | 不打断对话，快速插一个问题 |
| `/eval` | 运行端到端测试（Agent 健康度检查） |
| **常驻与后台** | |
| `/service` | 常驻服务：开启/关闭、状态、保持唤醒、每天 token 上限 |
| `/jobs`（`/cron`） | 后台任务、本会话提醒、待你处理：列表、新建、暂停、删除、开启每周自查 |
| `/tasks`（`/task`） | 浏览本会话里正在跑的后台命令和子代理 |
| `/line` | 飞书与微信通道：配置向导 |
| **会话** | |
| `/new`（`/clear`） | 在当前工作区开启新会话 |
| `/sessions`（`/resume`） | 浏览并恢复会话 |
| `/compact` | 压缩对话上下文 |
| `/fork` | 复制当前会话并新开分支 |
| `/title`（`/rename`） | 设置或显示会话标题 |
| `/revoke [N]` | 撤回最近 N 轮对话 |
| `/export-md`（`/export`） | 导出当前会话为 Markdown |
| `/export-debug-zip` | 导出当前会话为调试 ZIP 存档 |
| `/status` | 显示当前会话和运行时状态 |
| `/usage` | 显示 token 用量和上下文窗口 |
| `/budget` | 设置本会话的 token 上限 |
| **记忆与知识** | |
| `/memory`（`/memo`、`/mem`）`[查询]` | 浏览、搜索、注入记忆备忘录；`/memory history` 看改动历史 |
| `/knowledge`（`/know`）`[查询]` | 管理本地知识库（摄入/搜索/删除/统计） |
| **模型与配置** | |
| `/model [别名]` | 切换模型 |
| `/config`（`/login`） | 配置模型服务：快速选择 / 自定义 / 生图配置（`/config image`） |
| `/logout`（`/disconnect`） | 删除已配置的模型 |
| `/language`（`/lang`） | 切换界面语言 |
| `/theme` | 设置终端界面主题 |
| `/permission` | 选择权限模式 |
| `/grants` | 查看并撤销本会话的审批授权 |
| `/editor` | 设置外部编辑器 |
| `/settings` | 打开界面设置 |
| `/like` | 设置你的偏好（昵称、语气等） |
| `/init` | 分析代码库并生成 AGENTS.md |
| `/update` | 手动更新到最新版本 |
| `/version` | 显示版本信息 |
| **扩展** | |
| `/plugin`（`/skills`、`/plugins`） | 技能中心：激活、安装、卸载；最下面是"改动历史" |
| `/extension` | 代码扩展：激活或停用插件入口 |
| `/make-skill` | 把当前会话的做法沉淀成技能 |
| `/mcp` | 管理 MCP 服务器（安装/停用/卸载） |
| **界面与工具** | |
| `/search` | 搜索当前对话（等同 `Ctrl+Shift+F`），Esc 关闭 |
| `/trace` | 查看会话工作轨迹 |
| `/sidebar`（`/sb`） | 打开/关闭会话状态（`Ctrl+X`） |
| `/hl`（`/highlight`） | 开关用户消息底色（默认开启，一层随终端背景的淡底色） |
| `/blockrows`（`/rows`） | 调整活动块行数（折叠高度 / 每个编辑的改动行数 / 工具结果行数 / 思考行数） |
| `/codebg`（`/codeblock`） | 开关代码块背景色 |
| `/mermaid`（`/diagram`） | Mermaid 图的画法：制表符边框 / ASCII 边框 / 保留源码 |
| `/snaptimer`（`/timer`） | 开关每回合耗时标记 |
| `/copy`（`/yank`） | 复制上一条回复到剪贴板 |
| `/help`（`/h`、`/?`） | 显示可用命令和快捷键 |
| `/hotkeys`（`/keys`） | 查看键盘快捷键 |
| `/exit`（`/quit`、`/q`） | 退出 |

技能也能当命令用：`/skill:<名字>`。比如配好生图后，`/image` 或直接说"画一张"。

</details>

## 文档

[后台与常驻](docs/host.md) · [飞书 / 微信](docs/line.md) · [配置](docs/configuration.md) · [技能](docs/skills.md) · [插件](docs/plugins.md) · [MCP](docs/mcp.md) · [会话](docs/sessions.md) · [架构](docs/architecture.md)

---

<p align="center">
  <a href="https://scream.chat">scream.chat</a> · <a href="LICENSE">MIT License</a> · Made with ❤️ by <a href="https://github.com/LIUTod">LIUTod</a>
</p>
