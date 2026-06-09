
<p align="center">
  <img src="src/assets/logo.svg" width="128" height="128" alt="Deep AI Worker Logo" />
</p>

<h1 align="center">Deep AI Worker</h1>

<p align="center">
  <strong>Let Intelligence Work</strong>
</p>

<p align="center">
  <a href="#功能特性">功能特性</a> •
  <a href="#为什么选择-deep-ai-worker">为什么选择 Deep AI Worker</a> •
  <a href="#快速上手">快速上手</a> •
  <a href="#系统架构">系统架构</a> •
  <a href="#开发指南">开发指南</a> •
  <a href="#参与贡献">参与贡献</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/platform-MacOS%20%7C%20Windows%20%7C%20Linux-blue" alt="Platform" />
  <img src="https://img.shields.io/badge/electron-40+-47848F?logo=electron" alt="Electron" />
  <img src="https://img.shields.io/badge/react-19-61DAFB?logo=react" alt="React" />
  <a href="https://discord.com/invite/84Kex3GGAh" target="_blank">
  <img src="https://img.shields.io/discord/1399603591471435907?logo=discord&labelColor=%20%235462eb&logoColor=%20%23f5f5f5&color=%20%235462eb" alt="chat on Discord" />
  </a>
  <img src="https://img.shields.io/github/downloads/ValueCell-ai/ClawX/total?color=%23027DEB" alt="Downloads" />
  <img src="https://img.shields.io/badge/license-MIT-green" alt="License" />
</p>

<p align="center">
  <a href="README.md">English</a> | 简体中文
</p>

---

## 概述

**Deep AI Worker** 是连接强大 AI 智能体与普通用户之间的桥梁。基于 [OpenClaw](https://github.com/OpenClaw) 构建，它将命令行式的 AI 编排转变为易用、美观、强调业务运行能力的桌面体验。

无论是自动化工作流、连接通讯软件，还是调度智能定时任务，Deep AI Worker 都能提供高效易用的图形界面，帮助你真正把智能能力投入工作。

Deep AI Worker 预置了最佳实践的模型供应商配置，原生支持 Windows 平台以及多语言设置。当然，你也可以通过 **设置 → 高级 → 开发者模式** 来进行更细致的高级配置。

---

## 截图预览

<div align="center">
  <img
    src="resources/screenshot/zh/chat.cn.png"
    alt="Deep AI Worker 聊天"
    style="max-width:100%;border-radius:12px;box-shadow:0 2px 16px rgba(0,0,0,.08),0 0 0 1px rgba(0,0,0,.04);margin:20px 0"
  />
</div>

<div align="center">
  <img
    src="resources/screenshot/zh/cron.cn.png"
    alt="Deep AI Worker 定时任务"
    style="max-width:100%;border-radius:12px;box-shadow:0 2px 16px rgba(0,0,0,.08),0 0 0 1px rgba(0,0,0,.04);margin:20px 0"
  />
</div>

<div align="center">
  <img
    src="resources/screenshot/zh/skills.cn.png"
    alt="Deep AI Worker 技能"
    style="max-width:100%;border-radius:12px;box-shadow:0 2px 16px rgba(0,0,0,.08),0 0 0 1px rgba(0,0,0,.04);margin:20px 0"
  />
</div>

<div align="center">
  <img
    src="resources/screenshot/zh/channels.cn.png"
    alt="Deep AI Worker 通道"
    style="max-width:100%;border-radius:12px;box-shadow:0 2px 16px rgba(0,0,0,.08),0 0 0 1px rgba(0,0,0,.04);margin:20px 0"
  />
</div>

<div align="center">
  <img
    src="resources/screenshot/zh/roles.cn.png"
    alt="Deep AI Worker 角色"
    style="max-width:100%;border-radius:12px;box-shadow:0 2px 16px rgba(0,0,0,.08),0 0 0 1px rgba(0,0,0,.04);margin:20px 0"
  />
</div>

<div align="center">
  <img
    src="resources/screenshot/zh/system monitoring.cn.png"
    alt="Deep AI Worker 系统监控"
    style="max-width:100%;border-radius:12px;box-shadow:0 2px 16px rgba(0,0,0,.08),0 0 0 1px rgba(0,0,0,.04);margin:20px 0"
  />
</div>

---

## 为什么选择 Deep AI Worker

构建 AI 智能体不应该需要精通命令行。Deep AI Worker 的设计理念很简单：**强大的技术值得拥有一个尊重用户时间的界面。**

| 痛点 | Deep AI Worker 解决方案 |
|------|----------------|
| 复杂的命令行配置 | 一键安装，配合引导式设置向导 |
| 手动编辑配置文件 | 可视化设置界面，实时校验 |
| 进程管理繁琐 | 自动管理网关生命周期 |
| 多 AI 供应商切换 | 统一的供应商配置面板 |
| 技能/插件安装复杂 | 内置技能市场与管理界面 |

### 内置 OpenClaw 核心

Deep AI Worker 直接基于官方 **OpenClaw** 核心构建。无需单独安装，我们将运行时嵌入应用内部，提供开箱即用的无缝体验。

我们致力于与上游 OpenClaw 项目保持严格同步，确保你始终可以使用官方发布的最新功能、稳定性改进和生态兼容性。

---

## 功能特性

### 🎯 零配置门槛
从安装到第一次 AI 对话，全程通过直观的图形界面完成。无需终端命令，无需 YAML 文件，无需到处寻找环境变量。

### 💬 智能聊天界面
通过现代化的聊天体验与 AI 智能体交互。支持多会话上下文、消息历史记录、Markdown 富文本渲染，以及在多 Agent 场景下通过主输入框中的 `@agent` 直接路由到目标智能体。
当你使用 `@agent` 选择其他智能体时，Deep AI Worker 会直接切换到该智能体自己的对话上下文，而不是经过默认智能体转发。各 Agent 工作区默认彼此分离，但更强的运行时隔离仍取决于 OpenClaw 的 sandbox 配置。
每个 Agent 还可以单独覆盖自己的 `provider/model` 运行时设置；未覆盖的 Agent 会继续继承全局默认模型。
现在也支持从侧边栏归档会话，并在 **设置 → 会话归档** 中统一查看和恢复，归档不会删除消息、文件或会话内容。
聊天中的附件和生成文件现在默认仍可在会话页右侧分栏预览，常见文档、PDF、图片、代码、表格和演示文稿都支持内嵌查看。Word 使用可交互的 DOCX/HTML 渲染并保留目录定位，Excel 和 CSV 使用可选择的 sheet 表格、sheet 标签页、固定首行，并在大表时滚动到边缘自动加载行/列窗口，而不是静态页图。点击放大后，会打开一个较大的独立预览窗口，方便拖到副屏或软件外单独查看，但不会默认整屏，同时保留下载等操作。演示文稿预览还单独放宽了文件体积阈值；当可视化渲染成功时，会按连续纵向翻页的方式展示更接近真实幻灯片的页面内容，并只保留临时本地预览缓存，不会把这些页图当作用户导出的图片长期保存。Deep AI Worker 现在会使用本地 LibreOffice / Impress 运行时处理演示文稿类预览；如果用户机器未检测到 LibreOffice，会在预览时弹窗提示用户按需下载，下载完成后自动重新加载预览，不再把 LibreOffice 内置进安装包。
在 **设置 → 通用** 中，你现在可以直接设置 OpenClaw 的模型输出根目录。该设置会同步到 OpenClaw 配置项 `tools.media.generatedOutputRoot`，模型生成文件后会按 `<root>/<agent>/<YYYY-MM>/<files|images|videos|music>/<filename>` 的结构落盘，例如 `/Users/hakukyu/OpenClaw Outputs/baga/2026-05/files/hello.py`。聊天中的附件上传路径不再由 Deep AI Worker 单独接管。

### 📡 多通道管理
同时配置和监控多个 AI 通道。每个通道独立运行，允许你为不同任务运行专门的智能体。
现在每个通道支持多个账号，并可在 Channels 页面直接完成账号绑定到 Agent 与默认账号切换。微信通道会显示已连接的微信账号，不暴露内部 bot ID；每个微信账号都有独立的 Role 绑定。
Deep AI Worker 现在还内置了腾讯官方个人微信通道插件，可直接在 Channels 页面通过内置二维码流程完成微信连接。

### ⏰ 定时任务自动化
调度 AI 任务自动执行。定义触发器、设置时间间隔，让 AI 智能体 7×24 小时不间断工作。
现在定时任务工作台包含网关状态、分页任务管理、运行历史、详情抽屉和高级任务配置。你可以配置 `at`、`every`、cron 调度及时区/错峰选项，绑定 Agent 与会话目标，选择 payload 执行方式，查看运行错误和投递状态，并继续在任务表单中直接配置外部投递的发送账号与接收目标。

### 🌙 梦境模式
在 **设置 → 通用** 中开启 **梦境模式** 后，客户端会把 OpenClaw `memory-core` 的 dreaming 配置同步到核心运行时，并显示梦境工作区、梦境日志、状态与维护操作。关闭后，梦境相关入口会隐藏，OpenClaw dreaming 配置也会被写为关闭。梦境工作区还提供单一的 **记忆沉淀速度** 配置，用来控制信息进入 `MEMORY.md` 的难易快慢，底层阈值和计划由系统统一映射。

### 🧩 可扩展技能系统
通过预构建的技能扩展 AI 智能体的能力。在集成的技能面板中浏览、安装和管理技能——无需包管理器。
Deep AI Worker 还会内置预装完整的文档处理技能（`pdf`、`xlsx`、`docx`、`pptx`），在启动时自动部署到托管技能目录（默认 `~/.openclaw/skills`），并在首次安装时默认启用。额外预装技能（`find-skills`、`self-improving-agent`、`tavily-search`、`brave-web-search`）也会默认启用；若缺少必需的 API Key，OpenClaw 会在运行时给出配置错误提示。
Skills 页面可展示来自多个 OpenClaw 来源的技能（托管目录、workspace、额外技能目录），并显示每个技能的实际路径，便于直接打开真实安装位置。
技能详情页现在会聚合运行时诊断、注入到 `skills.entries` 的配置值，以及常见的本地技能文件（如 `config.json` / `.env`），让用户可以在一个界面里查看并补齐必填或选填配置。
Marketplace 来源现在通过内部的 `skill-sources.json` 管理。ClawX 默认会初始化两个来源（`ClawHub` 与当前环境变量导入的 `DeepSkillHub` 来源，id 为 `deepaiworker`），并为每个来源分配独立的 ClawHub workdir（位于 `~/.openclaw/skill-sources/<source-id>`）；Skills 页面支持“全部来源搜索”和“按单一来源搜索”。

重点搜索技能所需环境变量：
- `BRAVE_SEARCH_API_KEY`：用于 `brave-web-search`
- `TAVILY_API_KEY`：用于 `tavily-search`（上游运行时也可能支持 OAuth）

### 🔐 安全的供应商集成
连接多个 AI 供应商（OpenAI、Anthropic、词元通等），凭证安全存储在系统原生密钥链中。OpenAI 同时支持 API Key 与浏览器 OAuth（Codex 订阅）登录。
如果你通过 **自定义（Custom）Provider** 对接 OpenAI-compatible 网关，可以在 **设置 → AI Providers → 编辑 Provider** 中配置自定义 `User-Agent`，以提高兼容性。

### 🌙 自适应主题
支持浅色模式、深色模式或跟随系统主题。Deep AI Worker 自动适应你的偏好设置。

### 🚀 开机启动控制
在 **设置 → 通用** 中，你可以开启 **开机自动启动**，让 Deep AI Worker 在系统登录后自动启动。

### 日志与审计面板
在 **设置 → 网关** 中，Deep AI Worker 内置了 **日志与审计** 面板，支持以本地时间查看运行日志和审计留痕，并按关键词、文件、时间范围进行筛选和导出。
同一个面板里还可以直接调整应用日志保留天数、审计日志保留天数、单文件大小上限、日志级别和审计模式，不需要再进入开发者模式。

---

## 快速上手

### 系统要求

- **操作系统**：macOS 11+、Windows 10+ 或 Linux（Ubuntu 20.04+）
- **内存**：最低 4GB RAM（推荐 8GB）
- **存储空间**：1GB 可用磁盘空间

### 安装方式

#### 预构建版本（推荐）

从 [Releases](https://github.com/ValueCell-ai/ClawX/releases) 页面下载适用于你平台的最新版本。

#### 维护者发布自动化

推送 `v*` tag 会触发 release workflow，自动构建 Windows x64 安装包和 Linux x64 deb 包，发布 GitHub Release 资产，并把更新文件上传到腾讯云 COS bucket 根目录下的 `<channel>/` 路径。macOS 安装包目前由本地 Mac 打包并上传。

在本地按完整发布矩阵构建并上传到 COS：

```bash
COS_BUCKET=deep-ai-worker-1253696187 \
COS_REGION=ap-guangzhou \
COS_SECRET_ID=your-secret-id \
COS_SECRET_KEY=your-secret-key \
COS_PREFIX=latest \
pnpm run package:matrix:cos
```

如果本地已经有完整的内置 runtime 资源，并且不希望打包命令再下载任何东西，使用离线版本：

```bash
COS_BUCKET=deep-ai-worker-1253696187 \
COS_REGION=ap-guangzhou \
COS_SECRET_ID=your-secret-id \
COS_SECRET_KEY=your-secret-key \
COS_PREFIX=latest \
pnpm run package:matrix:offline:cos
```

#### 从源码构建

```bash
# 克隆仓库
git clone https://github.com/ValueCell-ai/ClawX.git
cd ClawX

# 初始化项目
pnpm run init

# 以开发模式启动
pnpm dev
```
### 首次启动

首次启动 Deep AI Worker 时，**设置向导** 将引导你完成以下步骤：

1. **语言与区域** – 配置你的首选语言和地区
2. **AI 供应商** – 通过 API 密钥或 OAuth（支持浏览器/设备登录的供应商）添加账号
3. **技能包** – 选择适用于常见场景的预配置技能
4. **验证** – 在进入主界面前测试你的配置

如果系统语言在支持列表中，向导会默认选中该语言；否则回退到英文。

> Moonshot（Kimi）说明：Deep AI Worker 默认保持开启 Kimi 的 web search。  
> 当配置 Moonshot 后，Deep AI Worker 也会将 OpenClaw 配置中的 Kimi web search 同步到中国区端点（`https://api.moonshot.cn/v1`）。

### 代理设置

Deep AI Worker 内置了代理设置，适用于需要通过本地代理客户端访问外网的场景，包括 Electron 本身、OpenClaw Gateway，以及 Telegram 这类通道的联网请求。

打开 **设置 → 网关 → 代理**，配置以下内容：

- **代理服务器**：所有请求默认使用的代理
- **绕过规则**：需要直连的主机，使用分号、逗号或换行分隔
- 在 **开发者模式** 下，还可以单独覆盖：
  - **HTTP 代理**
  - **HTTPS 代理**
  - **ALL_PROXY / SOCKS**

本地代理的常见填写示例：

```text
代理服务器: http://127.0.0.1:7890
```
说明：

- 只填写 `host:port` 时，会按 HTTP 代理处理。
- 高级代理项留空时，会自动回退到“代理服务器”。
- 保存代理设置后，Electron 网络层会立即重新应用代理，并自动重启 Gateway。
- 如果启用了 Telegram，Deep AI Worker 还会把代理同步到 OpenClaw 的 Telegram 通道配置中。
- 当 Deep AI Worker 代理处于关闭状态时，Gateway 的常规重启会保留已有的 Telegram 通道代理配置。
- 如果你要明确清空 OpenClaw 中的 Telegram 代理，请在关闭代理后点一次“保存代理设置”。
- 设置中心里的 **OpenClaw Console** 入口属于开发者工具，只有开启 **开发者模式** 后才会显示；非开发者模式下也不会返回原始控制台 URL、端口或 token。
- 在 **设置 → 高级 → 开发者** 中，可以直接运行 **OpenClaw Doctor**，执行 `openclaw doctor --json` 并在应用内查看诊断输出。
- 在 Windows 打包版本中，内置的 `openclaw` CLI/TUI 会通过随包分发的 `node.exe` 入口运行，以保证终端输入行为稳定。

---

## 系统架构

Deep AI Worker 采用 **双进程 + Host API 统一接入架构**。渲染进程只调用统一客户端抽象，协议选择与进程生命周期由 Electron 主进程统一管理：

```┌─────────────────────────────────────────────────────────────────┐
│                        Deep AI Worker 桌面应用                             │
│                                                                  │
│  ┌────────────────────────────────────────────────────────────┐  │
│  │              Electron 主进程                                 │  │
│  │  • 窗口与应用生命周期管理                                      │  │
│  │  • 网关进程监控                                               │  │
│  │  • 系统集成（托盘、通知、密钥链）                                │  │
│  │  • 自动更新编排                                               │  │
│  └────────────────────────────────────────────────────────────┘  │
│                              │                                    │
│                              │ IPC（权威控制面）                    │
│                              ▼                                    │
│  ┌────────────────────────────────────────────────────────────┐  │
│  │              React 渲染进程                                   │  │
│  │  • 现代组件化 UI（React 19）                                   │  │
│  │  • Zustand 状态管理                                           │  │
│  │  • 统一 host-api/api-client 调用                               │  │
│  │  • Markdown 富文本渲染                                        │  │
│  └────────────────────────────────────────────────────────────┘  │
└──────────────────────────────┬──────────────────────────────────┘
                               │
                               │ 主进程统一传输策略
                               │（默认 IPC，WS/HTTP 用于诊断与兼容场景）
                               ▼
┌─────────────────────────────────────────────────────────────────┐
│                  Host API 与主进程代理层                          │
│                                                                  │
│  • hostapi:fetch（主进程代理，规避开发/生产 CORS）                │
│  • gateway:httpProxy（渲染进程不直连 Gateway HTTP）               │
│  • 统一错误映射与重试/退避策略                                     │
└──────────────────────────────┬──────────────────────────────────┘
                               │
                               │ IPC / 可选 WS / 可选 HTTP
                               ▼
┌─────────────────────────────────────────────────────────────────┐
│                     OpenClaw 网关                                 │
│                                                                  │
│  • AI 智能体运行时与编排                                          │
│  • 消息通道管理                                                   │
│  • 技能/插件执行环境                                              │
│  • 供应商抽象层                                                   │
└─────────────────────────────────────────────────────────────────┘
```
### 设计原则

- **进程隔离**：AI 运行时在独立进程中运行，确保即使在高负载计算期间 UI 也能保持响应
- **前端调用单一入口**：渲染层统一走 host-api/api-client，不感知底层协议细节
- **主进程掌控传输策略**：运行时 RPC 默认走 IPC，WS/HTTP 由主进程按诊断或兼容需要启用，稳定性优先
- **优雅恢复**：内置重连、超时、退避逻辑，自动处理瞬时故障
- **安全存储**：API 密钥和敏感数据利用操作系统原生的安全存储机制
- **CORS 安全**：本地 HTTP 请求由主进程代理，避免渲染进程跨域问题

### 进程模型与 Gateway 排障

- Deep AI Worker 基于 Electron，**单个应用实例出现多个系统进程是正常现象**（main/renderer/zygote/utility）。
- 单实例保护同时使用 Electron 自带锁与本地进程文件锁回退机制，可在桌面会话总线异常时避免重复启动。
- 滚动升级期间若新旧版本混跑，单实例保护仍可能出现不对称行为。为保证稳定性，建议桌面客户端尽量统一升级到同一版本。
- 但 OpenClaw Gateway 监听应始终保持**单实例**：`127.0.0.1:18789` 只能有一个监听者。
- 可用以下命令确认监听进程：
  - macOS/Linux：`lsof -nP -iTCP:18789 -sTCP:LISTEN`
  - Windows（PowerShell）：`Get-NetTCPConnection -LocalPort 18789 -State Listen`
- **Windows 启动优化**：Deep AI Worker 现在会在 Windows 上默认关闭 Gateway 的 Bonjour/mDNS 广播，除非你已经在 `~/.openclaw/openclaw.json` 中显式设置了 `discovery.mdns.mode`。这样可以避免部分系统因为本地网络广播反复重试而导致 Gateway 启动很慢。如果你依赖局域网发现或配对，请将 `discovery.mdns.mode` 设置为 `minimal` 或 `full`。
- **旧版钉钉扩展**：部分手工安装的 `~/.openclaw/extensions/dingtalk` 会引用 `openclaw/.../plugin-sdk/root-alias.cjs/telegram-core`，而当前捆绑的 OpenClaw 已不再提供该子路径，导致 Gateway 插件阶段长时间卡住。应用启动前会自动检测并将该目录**重命名**为 `dingtalk.disabled-by-clawx-*`（见日志）。若仍需钉钉通道，请安装与当前 OpenClaw 版本匹配的插件，或删除该扩展。
- 点击窗口关闭按钮（`X`）默认只是最小化到托盘，并不会完全退出应用。请在托盘菜单中选择 **Quit Deep AI Worker** 执行完整退出。

---

## 使用场景

### 🤖 个人 AI 助手
配置一个通用 AI 智能体，可以回答问题、撰写邮件、总结文档并协助处理日常任务——全部通过简洁的桌面界面完成。

### 📊 自动化监控
设置定时智能体来监控新闻动态、追踪价格变动或监听特定事件。结果将推送到你偏好的通知通道。

### 💻 开发者效率工具
将 AI 融入你的开发工作流。使用智能体进行代码审查、生成文档或自动化重复性编码任务。

### 🔄 工作流自动化
将多个技能串联起来，创建复杂的自动化流水线。处理数据、转换内容、触发操作——全部通过可视化方式编排。

---

## 开发指南

### 前置要求

- **Node.js**：22+（推荐 LTS 版本）
- **包管理器**：pnpm 9+（推荐）或 npm

### 项目结构

```deep-ai-worker/
├── electron/                 # Electron 主进程
│   ├── api/                 # 主进程 API 路由与处理器
│   │   └── routes/          # RPC/HTTP 代理路由模块
│   ├── services/            # Provider、Secrets 与运行时服务
│   │   ├── providers/       # Provider/account 模型同步逻辑
│   │   └── secrets/         # 系统钥匙串与密钥存储
│   ├── shared/              # 共享 Provider schema/常量
│   │   └── providers/
│   ├── main/                # 应用入口、窗口、IPC 注册
│   ├── gateway/             # OpenClaw 网关进程管理
│   ├── preload/             # 安全 IPC 桥接
│   └── utils/               # 工具模块（存储、认证、路径）
├── src/                      # React 渲染进程
│   ├── lib/                 # 前端统一 API 与错误模型
│   ├── stores/              # Zustand 状态仓库（settings/chat/gateway）
│   ├── components/          # 可复用 UI 组件
│   ├── pages/               # Setup/Dashboard/Chat/Channels/Skills/Cron/Dream/Settings
│   ├── i18n/                # 国际化资源
│   └── types/               # TypeScript 类型定义
├── tests/
│   ├── e2e/                 # Playwright Electron 端到端冒烟测试
│   └── unit/                # Vitest 单元/集成型测试
├── resources/                # 静态资源（图标、图片）
└── scripts/                  # 构建与工具脚本
```
### 常用命令

```bash
# 开发
pnpm run init             # 安装依赖并下载 uv
pnpm dev                  # 以热重载模式启动（若缺失会自动准备预装技能包）

# 代码质量
pnpm lint                 # 运行 ESLint 检查
pnpm typecheck            # TypeScript 类型检查

# 测试
pnpm test                 # 运行单元测试
pnpm run test:e2e         # 运行 Electron E2E 冒烟测试
pnpm run test:e2e:headed  # 以可见窗口运行 Electron E2E 测试
pnpm run comms:replay     # 计算通信回放指标
pnpm run comms:baseline   # 刷新通信基线快照
pnpm run comms:compare    # 将回放指标与基线阈值对比

# 构建与打包
pnpm run build:vite       # 仅构建前端
pnpm build                # 完整生产构建（含打包资源）
pnpm package              # 为当前平台打包（包含预装技能资源）
pnpm package:mac          # 为 macOS 打包
pnpm package:win          # 为 Windows 打包
pnpm package:linux        # 为 Linux 打包
```

在无头 Linux 环境下，Electron 测试需要显示服务；可使用 `xvfb-run -a pnpm run test:e2e`。

LibreOffice 不会随安装包内置。演示文稿预览需要 LibreOffice 且本机未检测到运行时时，Deep AI Worker 会提示用户是否下载，展示下载进度，并把运行时安装到用户数据目录；安装完成后会自动重新加载预览窗口。

### 通信回归检查

当 PR 涉及通信链路（Gateway 事件、Chat 收发流程、Channel 投递、传输回退）时，建议执行：

```bash
pnpm run comms:replay
pnpm run comms:compare
```

CI 中的 `comms-regression` 会校验必选场景与阈值。
### 技术栈

| 层级 | 技术 |
|------|------|
| 运行时 | Electron 40+ |
| UI 框架 | React 19 + TypeScript |
| 样式 | Tailwind CSS + shadcn/ui |
| 状态管理 | Zustand |
| 构建工具 | Vite + electron-builder |
| 测试 | Vitest + Playwright |
| 动画 | Framer Motion |
| 图标 | Lucide React |

---

## 参与贡献

我们欢迎社区的各种贡献！无论是修复 Bug、开发新功能、改进文档还是翻译——每一份贡献都让 Deep AI Worker 变得更好。

### 如何贡献

1. **Fork** 本仓库
2. **创建** 带有个人或团队标识前缀的功能分支，例如 `tommy/feature-name`、`tom/feature-name` 或 `xxxxx/feature-name`
3. **提交** 清晰描述的变更
4. **推送** 到你的分支
5. **创建** Pull Request

### 贡献规范

- 遵循现有代码风格（ESLint + Prettier）
- 为新功能编写测试
- 按需更新文档
- 保持提交原子化且描述清晰

---

## 致谢

Deep AI Worker 构建于以下优秀的开源项目之上：

- [OpenClaw](https://github.com/OpenClaw) – AI 智能体运行时
- [Electron](https://www.electronjs.org/) – 跨平台桌面框架
- [React](https://react.dev/) – UI 组件库
- [shadcn/ui](https://ui.shadcn.com/) – 精美设计的组件库
- [Zustand](https://github.com/pmndrs/zustand) – 轻量级状态管理

---

## 许可证

Deep AI Worker 基于 [MIT 许可证](LICENSE) 发布。你可以自由地使用、修改和分发本软件。

---

<p align="center">
  <sub>由 ValueCell 团队用 ❤️ 打造</sub>
</p>
