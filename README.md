
<p align="center">
  <img src="src/assets/logo.svg" width="128" height="128" alt="Deep AI Worker Logo" />
</p>

<h1 align="center">Deep AI Worker</h1>

<p align="center">
  <strong>Let Intelligence Work</strong>
</p>

<p align="center">
  <a href="#features">Features</a> •
  <a href="#why-deep-ai-worker">Why Deep AI Worker</a> •
  <a href="#getting-started">Getting Started</a> •
  <a href="#architecture">Architecture</a> •
  <a href="#development">Development</a> •
  <a href="#contributing">Contributing</a>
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
  English | <a href="README.zh-CN.md">简体中文</a>
</p>

---

## Overview

**Deep AI Worker** bridges the gap between powerful AI agents and everyday users. Built on top of [OpenClaw](https://github.com/OpenClaw), it transforms command-line AI orchestration into an accessible, beautiful desktop experience with a brand centered on operational intelligence.

Whether you're automating workflows, managing AI-powered channels, or scheduling intelligent tasks, Deep AI Worker provides the interface you need to put intelligence to work.

Deep AI Worker comes pre-configured with best-practice model providers and natively supports Windows as well as multi-language settings. You can also fine-tune advanced configurations via **Settings → Advanced → Developer Mode**.

---
## Screenshot

<p align="center">
  <img src="resources/screenshot/en/chat.en.png" alt="Deep AI Worker Chat Interface" style="width: 100%; height: auto; border-radius: 18px; box-shadow: 0 18px 45px rgba(15, 23, 42, 0.14), 0 6px 18px rgba(15, 23, 42, 0.08); border: 1px solid rgba(148, 163, 184, 0.22); margin: 18px 0 34px;">
  <br>
  <sub>💬 Intelligent Chat — Rich Markdown, multi-context conversations, @agent routing</sub>
</p>

<p align="center">
  <img src="resources/screenshot/en/cron.en.png" alt="Deep AI Worker Cron Automation" style="width: 100%; height: auto; border-radius: 18px; box-shadow: 0 18px 45px rgba(15, 23, 42, 0.14), 0 6px 18px rgba(15, 23, 42, 0.08); border: 1px solid rgba(148, 163, 184, 0.22); margin: 18px 0 34px;">
  <br>
  <sub>⏰ Cron Automation — Schedule tasks, run history, advanced triggers</sub>
</p>

<p align="center">
  <img src="resources/screenshot/en/skills.en.png" alt="Deep AI Worker Skills Marketplace" style="width: 100%; height: auto; border-radius: 18px; box-shadow: 0 18px 45px rgba(15, 23, 42, 0.14), 0 6px 18px rgba(15, 23, 42, 0.08); border: 1px solid rgba(148, 163, 184, 0.22); margin: 18px 0 34px;">
  <br>
  <sub>🧩 Skill System — Browse, install, and manage pre-built skills</sub>
</p>

<p align="center">
  <img src="resources/screenshot/en/channels.en.png" alt="Deep AI Worker Messaging Channels" style="width: 100%; height: auto; border-radius: 18px; box-shadow: 0 18px 45px rgba(15, 23, 42, 0.14), 0 6px 18px rgba(15, 23, 42, 0.08); border: 1px solid rgba(148, 163, 184, 0.22); margin: 18px 0 34px;">
  <br>
  <sub>📡 Multi-Channel — WeChat, Telegram, Discord and more</sub>
</p>

<p align="center">
  <img src="resources/screenshot/en/roles.en.png" alt="Deep AI Worker Agent Roles" style="width: 100%; height: auto; border-radius: 18px; box-shadow: 0 18px 45px rgba(15, 23, 42, 0.14), 0 6px 18px rgba(15, 23, 42, 0.08); border: 1px solid rgba(148, 163, 184, 0.22); margin: 18px 0 34px;">
  <br>
  <sub>🎭 Roles — Configure and manage AI agent personas</sub>
</p>

<p align="center">
  <img src="resources/screenshot/en/system monitoring.en.png" alt="Deep AI Worker System Monitoring" style="width: 100%; height: auto; border-radius: 18px; box-shadow: 0 18px 45px rgba(15, 23, 42, 0.14), 0 6px 18px rgba(15, 23, 42, 0.08); border: 1px solid rgba(148, 163, 184, 0.22); margin: 18px 0 34px;">
  <br>
  <sub>📊 System Monitoring — Real-time gateway status and diagnostics</sub>
</p>

---

## Why Deep AI Worker

Building AI agents shouldn't require mastering the command line. Deep AI Worker was designed with a simple philosophy: **powerful technology deserves an interface that respects your time.**

| Challenge | Deep AI Worker Solution |
|-----------|----------------|
| Complex CLI setup | One-click installation with guided setup wizard |
| Configuration files | Visual settings with real-time validation |
| Process management | Automatic gateway lifecycle management |
| Multiple AI providers | Unified provider configuration panel |
| Skill/plugin installation | Built-in skill marketplace and management |

### OpenClaw Inside

Deep AI Worker is built directly upon the official **OpenClaw** core. Instead of requiring a separate installation, we embed the runtime within the application to provide a seamless "battery-included" experience.

We are committed to maintaining strict alignment with the upstream OpenClaw project, ensuring that you always have access to the latest capabilities, stability improvements, and ecosystem compatibility provided by the official releases.

---

## Features

### 🎯 Zero Configuration Barrier
Complete the entire setup—from installation to your first AI interaction—through an intuitive graphical interface. No terminal commands, no YAML files, no environment variable hunting.

### 💬 Intelligent Chat Interface
Communicate with AI agents through a modern chat experience. Support for multiple conversation contexts, message history, rich content rendering with Markdown, and direct `@agent` routing in the main composer for multi-agent setups.
When you target another agent with `@agent`, Deep AI Worker switches into that agent's own conversation context directly instead of relaying through the default agent. Agent workspaces stay separate by default, and stronger isolation depends on OpenClaw sandbox settings.
Each agent can also override its own `provider/model` runtime setting; agents without overrides continue inheriting the global default model.
Sessions can now be archived from the sidebar and reviewed later in **Settings → Session Archive** without deleting messages, files, or conversation state.
Chat attachments and generated files can now preview directly inside the conversation with inline support for common documents, PDFs, images, code, spreadsheets, and presentations. Word previews use an interactive DOCX/HTML renderer with outline navigation, while Excel and CSV previews use selectable sheet tables with sheet tabs, sticky first rows, and lazy-loaded row/column windows for larger sheets instead of static page images. When you expand a preview, it opens in its own larger detachable window so you can drag it onto another screen while keeping the main chat visible, but it no longer defaults to filling the entire screen. Presentation previews also use a roomier file-size cap than the generic preview fallback, render visually as continuous vertically scrollable slide pages when slide extraction succeeds, and keep only a temporary local preview cache so the app does not treat slide images as exported user files. Deep AI Worker now uses a local LibreOffice/Impress runtime for presentation-style previews when available; if LibreOffice is missing, the preview panel prompts the user to download the runtime on demand and automatically reloads the preview after installation instead of bundling LibreOffice inside the installer.
In **Settings → General**, you can now set the OpenClaw generated-output root directly. This syncs to the OpenClaw config key `tools.media.generatedOutputRoot`, and generated files follow the path pattern `<root>/<agent>/<YYYY-MM>/<files|images|videos|music>/<filename>`, for example `/Users/hakukyu/OpenClaw Outputs/baga/2026-05/files/hello.py`. Deep AI Worker no longer manages chat upload paths separately.

### 📡 Multi-Channel Management
Configure and monitor multiple AI channels simultaneously. Each channel operates independently, allowing you to run specialized agents for different tasks.
Each channel now supports multiple accounts, per-account agent binding, and switching the channel default account directly from the Channels page. WeChat shows linked WeChat accounts without exposing internal bot IDs, and each WeChat account has its own Role binding.
Deep AI Worker now also bundles Tencent's official personal WeChat channel plugin, so you can link WeChat directly from the Channels page with an in-app QR flow.

### ⏰ Cron-Based Automation
Schedule AI tasks to run automatically. Define triggers, set intervals, and let your AI agents work around the clock without manual intervention.
The Cron workspace now includes gateway status, paginated task management, run history, detail drawers, and advanced task configuration. You can configure `at`, `every`, and cron schedules with timezone/stagger options, bind agents and session targets, choose payload behavior, inspect run errors and delivery status, and keep using external delivery directly from the task form with separate sender-account and recipient-target settings.

### 🌙 Dream Mode
Enable **Dream Mode** from **Settings → General** to surface OpenClaw memory dreaming in the client. When enabled, Deep AI Worker syncs `memory-core` dreaming into OpenClaw, shows the Dreams workspace, and exposes diary/status maintenance controls; when disabled, the Dreams UI and runtime dreaming configuration are turned off. The Dreams workspace also includes a single **Memory Promotion Speed** setting that tunes how easily information is promoted into `MEMORY.md` while keeping the lower-level thresholds and schedules hidden.

### 🧩 Extensible Skill System
Extend your AI agents with pre-built skills. Browse, install, and manage skills through the integrated skill panel—no package managers required.
Deep AI Worker also pre-bundles full document-processing skills (`pdf`, `xlsx`, `docx`, `pptx`), deploys them automatically to the managed skills directory (default `~/.openclaw/skills`) on startup, and enables them by default on first install. Additional bundled skills (`find-skills`, `self-improving-agent`, `tavily-search`, `brave-web-search`) are also enabled by default; if required API keys are missing, OpenClaw will surface configuration errors in runtime.  
The Skills page can display skills discovered from multiple OpenClaw sources (managed dir, workspace, and extra skill dirs), and now shows each skill's actual location so you can open the real folder directly.
Each skill detail page now aggregates runtime diagnostics, injected `skills.entries` values, and common local skill files such as `config.json` / `.env`, so required and optional setup can be reviewed and edited in one place.
Marketplace sources are now configured internally from `skill-sources.json`. ClawX seeds two sources by default (`ClawHub` and the current env-backed `DeepSkillHub` source with id `deepaiworker`), assigns each source its own ClawHub workdir under `~/.openclaw/skill-sources/<source-id>`, and supports both all-source search and single-source search from the Skills panel.

Environment variables for bundled search skills:
- `BRAVE_SEARCH_API_KEY` for `brave-web-search`
- `TAVILY_API_KEY` for `tavily-search` (OAuth may also be supported by upstream skill runtime)
- `find-skills` and `self-improving-agent` do not require API keys

### 🔐 Secure Provider Integration
Connect to multiple AI providers (OpenAI, Anthropic, Ciyuantong, and more) with credentials stored securely in your system's native keychain. OpenAI supports both API key and browser OAuth (Codex subscription) sign-in.
For **Custom** providers used with OpenAI-compatible gateways, you can set a custom `User-Agent` in **Settings → AI Providers → Edit Provider** for compatibility-sensitive endpoints.

### 🌙 Adaptive Theming
Light mode, dark mode, or system-synchronized themes. Deep AI Worker adapts to your preferences automatically.

### 🚀 Startup Launch Control
In **Settings → General**, you can enable **Launch at system startup** so Deep AI Worker starts automatically after login.

---

### Logs & Audit Viewer
The same panel now also exposes visible log policy controls for application log retention, audit retention, single-file size limits, log level, and audit mode, so you can tune observability without opening Developer mode.
In **Settings → Gateway**, Deep AI Worker includes a built-in **Logs & Audit** panel with local-time timestamps, keyword search, file/date filters, and export for both operational logs and audit trails.

## Getting Started

### System Requirements

- **Operating System**: macOS 11+, Windows 10+, or Linux (Ubuntu 20.04+)
- **Memory**: 4GB RAM minimum (8GB recommended)
- **Storage**: 1GB available disk space

### Installation

#### Pre-built Releases (Recommended)

Download the latest release for your platform from the [Releases](https://github.com/ValueCell-ai/ClawX/releases) page.

#### Maintainer Release Automation

Pushing a `v*` tag runs the release workflow, builds the Windows x64 installer and Linux x64 deb package, publishes GitHub Release assets, and uploads updater files to Tencent Cloud COS under `<channel>/` at the bucket root. macOS packages are currently built and uploaded from a local Mac.

To build the full local release matrix and upload it to COS:

```bash
COS_BUCKET=deep-ai-worker-1253696187 \
COS_REGION=ap-guangzhou \
COS_SECRET_ID=your-secret-id \
COS_SECRET_KEY=your-secret-key \
COS_PREFIX=latest \
pnpm run package:matrix:cos
```

If all bundled runtime files already exist locally and you do not want the packaging command to download anything, use the offline variant:

```bash
COS_BUCKET=deep-ai-worker-1253696187 \
COS_REGION=ap-guangzhou \
COS_SECRET_ID=your-secret-id \
COS_SECRET_KEY=your-secret-key \
COS_PREFIX=latest \
pnpm run package:matrix:offline:cos
```

#### Build from Source

```bash
# Clone the repository
git clone https://github.com/ValueCell-ai/ClawX.git
cd ClawX

# Initialize the project
pnpm run init

# Start in development mode
pnpm dev
```
### First Launch

When you launch Deep AI Worker for the first time, the **Setup Wizard** will guide you through:

1. **Language & Region** – Configure your preferred locale
2. **AI Provider** – Add providers with API keys or OAuth (for providers that support browser/device login)
3. **Skill Bundles** – Select pre-configured skills for common use cases
4. **Verification** – Test your configuration before entering the main interface

The wizard preselects your system language when it is supported, and falls back to English otherwise.

> Note for Moonshot (Kimi): Deep AI Worker keeps Kimi web search enabled by default.  
> When Moonshot is configured, Deep AI Worker also syncs Kimi web search to the China endpoint (`https://api.moonshot.cn/v1`) in OpenClaw config.

### Proxy Settings

Deep AI Worker includes built-in proxy settings for environments where Electron, the OpenClaw Gateway, or channels such as Telegram need to reach the internet through a local proxy client.

Open **Settings → Gateway → Proxy** and configure:

- **Proxy Server**: the default proxy for all requests
- **Bypass Rules**: hosts that should connect directly, separated by semicolons, commas, or new lines
- In **Developer Mode**, you can optionally override:
  - **HTTP Proxy**
  - **HTTPS Proxy**
  - **ALL_PROXY / SOCKS**

Recommended local examples:

```text
Proxy Server: http://127.0.0.1:7890
```
Notes:

- A bare `host:port` value is treated as HTTP.
- If advanced proxy fields are left empty, Deep AI Worker falls back to `Proxy Server`.
- Saving proxy settings reapplies Electron networking immediately and restarts the Gateway automatically.
- Deep AI Worker also syncs the proxy to OpenClaw's Telegram channel config when Telegram is enabled.
- Gateway restarts preserve an existing Telegram channel proxy if Deep AI Worker proxy is currently disabled.
- To explicitly clear Telegram channel proxy from OpenClaw config, save proxy settings with proxy disabled.
- The **OpenClaw Console** entry in the Settings Hub is treated as a developer tool. It is only shown after **Developer Mode** is enabled, and non-developer sessions do not receive the raw console URL, port, or token.
- In **Settings → Advanced → Developer**, you can run **OpenClaw Doctor** to execute `openclaw doctor --json` and inspect the diagnostic output without leaving the app.
- On packaged Windows builds, the bundled `openclaw` CLI/TUI runs via the shipped `node.exe` entrypoint to keep terminal input behavior stable.

---

## Architecture

Deep AI Worker employs a **dual-process architecture** with a unified host API layer. The renderer talks to a single client abstraction, while Electron Main owns protocol selection and process lifecycle:

```┌─────────────────────────────────────────────────────────────────┐
│                        Deep AI Worker Desktop App                         │
│                                                                  │
│  ┌────────────────────────────────────────────────────────────┐  │
│  │              Electron Main Process                          │  │
│  │  • Window & application lifecycle management               │  │
│  │  • Gateway process supervision                              │  │
│  │  • System integration (tray, notifications, keychain)       │  │
│  │  • Auto-update orchestration                                │  │
│  └────────────────────────────────────────────────────────────┘  │
│                              │                                    │
│                              │ IPC (authoritative control plane)  │
│                              ▼                                    │
│  ┌────────────────────────────────────────────────────────────┐  │
│  │              React Renderer Process                         │  │
│  │  • Modern component-based UI (React 19)                     │  │
│  │  • State management with Zustand                            │  │
│  │  • Unified host-api/api-client calls                        │  │
│  │  • Rich Markdown rendering                                  │  │
│  └────────────────────────────────────────────────────────────┘  │
└──────────────────────────────┬──────────────────────────────────┘
                               │
                               │ Main-owned transport strategy
                               │ (IPC default, optional WS/HTTP diagnostics)
                               ▼
┌─────────────────────────────────────────────────────────────────┐
│                Host API & Main Process Proxies                  │
│                                                                  │
│  • hostapi:fetch (Main proxy, avoids CORS in dev/prod)          │
│  • gateway:httpProxy (Renderer never calls Gateway HTTP direct)  │
│  • Unified error mapping & retry/backoff                         │
└──────────────────────────────┬──────────────────────────────────┘
                               │
                               │ IPC / optional WS / optional HTTP
                               ▼
┌─────────────────────────────────────────────────────────────────┐
│                     OpenClaw Gateway                             │
│                                                                  │
│  • AI agent runtime and orchestration                           │
│  • Message channel management                                    │
│  • Skill/plugin execution environment                           │
│  • Provider abstraction layer                                    │
└─────────────────────────────────────────────────────────────────┘
```
### Design Principles

- **Process Isolation**: The AI runtime operates in a separate process, ensuring UI responsiveness even during heavy computation
- **Single Entry for Frontend Calls**: Renderer requests go through host-api/api-client; protocol details are hidden behind a stable interface
- **Main-Process Transport Ownership**: Electron Main owns transport selection; runtime RPC defaults to IPC, while WS/HTTP remain available for diagnostics and compatibility work
- **Graceful Recovery**: Built-in reconnect, timeout, and backoff logic handles transient failures automatically
- **Secure Storage**: API keys and sensitive data leverage the operating system's native secure storage mechanisms
- **CORS-Safe by Design**: Local HTTP access is proxied by Main, preventing renderer-side CORS issues

### Process Model & Gateway Troubleshooting

- Deep AI Worker is an Electron app, so **one app instance normally appears as multiple OS processes** (main/renderer/zygote/utility). This is expected.
- Single-instance protection uses Electron's lock plus a local process-file lock fallback, preventing duplicate app launch in environments where desktop IPC/session bus is unstable.
- During rolling upgrades, mixed old/new app versions can still have asymmetric protection behavior. For best reliability, upgrade all desktop clients to the same version.
- The OpenClaw Gateway listener should still be **single-owner**: only one process should listen on `127.0.0.1:18789`.
- To verify the active listener:
  - macOS/Linux: `lsof -nP -iTCP:18789 -sTCP:LISTEN`
  - Windows (PowerShell): `Get-NetTCPConnection -LocalPort 18789 -State Listen`
- **Windows startup optimization**: Deep AI Worker now disables Gateway Bonjour/mDNS advertising by default on Windows unless `discovery.mdns.mode` is explicitly set in `~/.openclaw/openclaw.json`. This avoids slow startup loops caused by local network advertisement on some systems. If you rely on LAN discovery or pairing, set `discovery.mdns.mode` to `minimal` or `full`.
- **Legacy DingTalk extension**: Some hand-installed `~/.openclaw/extensions/dingtalk` builds import `openclaw/.../plugin-sdk/root-alias.cjs/telegram-core`, which newer bundled OpenClaw no longer provides. That makes Gateway plugin startup slow or stuck. On launch, Deep AI Worker detects this pattern and **renames** the folder to `dingtalk.disabled-by-clawx-*` (see logs). Reinstall a DingTalk plugin build that matches your OpenClaw version, or remove the extension if you do not use it.
- Clicking the window close button (`X`) hides Deep AI Worker to tray; it does **not** fully quit the app. Use tray menu **Quit Deep AI Worker** for complete shutdown.

---

## Use Cases

### 🤖 Personal AI Assistant
Configure a general-purpose AI agent that can answer questions, draft emails, summarize documents, and help with everyday tasks—all from a clean desktop interface.

### 📊 Automated Monitoring
Set up scheduled agents to monitor news feeds, track prices, or watch for specific events. Results are delivered to your preferred notification channel.

### 💻 Developer Productivity
Integrate AI into your development workflow. Use agents to review code, generate documentation, or automate repetitive coding tasks.

### 🔄 Workflow Automation
Chain multiple skills together to create sophisticated automation pipelines. Process data, transform content, and trigger actions—all orchestrated visually.

---

## Development

### Prerequisites

- **Node.js**: 22+ (LTS recommended)
- **Package Manager**: pnpm 9+ (recommended) or npm

### Project Structure

```deep-ai-worker/
├── electron/                 # Electron Main Process
│   ├── api/                 # Main-side API router and handlers
│   │   └── routes/          # RPC/HTTP proxy route modules
│   ├── services/            # Provider, secrets and runtime services
│   │   ├── providers/       # Provider/account model sync logic
│   │   └── secrets/         # OS keychain and secret storage
│   ├── shared/              # Shared provider schemas/constants
│   │   └── providers/
│   ├── main/                # App entry, windows, IPC registration
│   ├── gateway/             # OpenClaw Gateway process manager
│   ├── preload/             # Secure IPC bridge
│   └── utils/               # Utilities (storage, auth, paths)
├── src/                      # React Renderer Process
│   ├── lib/                 # Unified frontend API + error model
│   ├── stores/              # Zustand stores (settings/chat/gateway)
│   ├── components/          # Reusable UI components
│   ├── pages/               # Setup/Dashboard/Chat/Channels/Skills/Cron/Dream/Settings
│   ├── i18n/                # Localization resources
│   └── types/               # TypeScript type definitions
├── tests/
│   ├── e2e/                 # Playwright Electron end-to-end smoke tests
│   └── unit/                # Vitest unit/integration-like tests
├── resources/                # Static assets (icons/images)
└── scripts/                  # Build and utility scripts
```
### Available Commands

```bash
# Development
pnpm run init             # Install dependencies + download uv
pnpm dev                  # Start with hot reload (auto-prepares bundled skills if missing)

# Quality
pnpm lint                 # Run ESLint
pnpm typecheck            # TypeScript validation

# Testing
pnpm test                 # Run unit tests
pnpm run test:e2e         # Run Electron E2E smoke tests with Playwright
pnpm run test:e2e:headed  # Run Electron E2E tests with a visible window
pnpm run comms:replay     # Compute communication replay metrics
pnpm run comms:baseline   # Refresh communication baseline snapshot
pnpm run comms:compare    # Compare replay metrics against baseline thresholds

# Build & Package
pnpm run build:vite       # Build frontend only
pnpm build                # Full production build (with packaging assets)
pnpm package              # Package for current platform (includes bundled preinstalled skills)
pnpm package:mac          # Package for macOS
pnpm package:win          # Package for Windows
pnpm package:linux        # Package for Linux
```

On headless Linux, run Electron tests under a display server such as `xvfb-run -a pnpm run test:e2e`.

LibreOffice is intentionally not bundled in installers. When a presentation preview needs LibreOffice and no local runtime is found, Deep AI Worker asks the user whether to download it, shows download progress, stores the runtime under the user data directory, and reloads the preview automatically after installation.

### Communication Regression Checks

When a PR changes communication paths (gateway events, chat runtime send/receive flow, channel delivery, or transport fallback), run:

```bash
pnpm run comms:replay
pnpm run comms:compare
```

`comms-regression` in CI enforces required scenarios and threshold checks.

### Electron E2E Tests

The Playwright Electron suite launches the packaged renderer and main process
from `dist/` and `dist-electron/`, so it does not require manually running
`pnpm dev` first.

`pnpm run test:e2e` automatically:

- builds the renderer and Electron bundles with `pnpm run build:vite`
- starts Electron in an isolated E2E mode with a temporary `HOME`
- uses a temporary Deep AI Worker `userData` directory
- skips heavy startup side effects such as gateway auto-start, bundled skill
  installation, tray creation, and CLI auto-install

The first two baseline specs cover:

- first-launch setup wizard visibility on a fresh profile
- skipping setup and navigating to the Models page inside the Electron app

Add future Electron flows under `tests/e2e/` and reuse the shared fixture in
`tests/e2e/fixtures/electron.ts`.
### Tech Stack

| Layer | Technology |
|-------|------------|
| Runtime | Electron 40+ |
| UI Framework | React 19 + TypeScript |
| Styling | Tailwind CSS + shadcn/ui |
| State | Zustand |
| Build | Vite + electron-builder |
| Testing | Vitest + Playwright |
| Animation | Framer Motion |
| Icons | Lucide React |

---

## Contributing

We welcome contributions from the community! Whether it's bug fixes, new features, documentation improvements, or translations—every contribution helps make Deep AI Worker better.

### How to Contribute

1. **Fork** the repository
2. **Create** a feature branch with your own contributor prefix, such as `tommy/feature-name`, `tom/feature-name`, or `xxxxx/feature-name`
3. **Commit** your changes with clear messages
4. **Push** to your branch
5. **Open** a Pull Request

### Guidelines

- Follow the existing code style (ESLint + Prettier)
- Write tests for new functionality
- Update documentation as needed
- Keep commits atomic and descriptive

---

## Acknowledgments

Deep AI Worker is built on the shoulders of excellent open-source projects:

- [OpenClaw](https://github.com/OpenClaw) – The AI agent runtime
- [Electron](https://www.electronjs.org/) – Cross-platform desktop framework
- [React](https://react.dev/) – UI component library
- [shadcn/ui](https://ui.shadcn.com/) – Beautifully designed components
- [Zustand](https://github.com/pmndrs/zustand) – Lightweight state management

---

## License

Deep AI Worker is released under the [MIT License](LICENSE). You're free to use, modify, and distribute this software.

---

## Product Activation

The desktop client ships with a local license gate that works in both **pure-software** and **appliance** deployments. License verification runs entirely in the Electron Main process / Host API layer; the Renderer only displays `LicenseViewState` returned from Host API and triggers user-facing actions. The Renderer never inspects entitlement files, never holds a private key or shared signing secret, and never reaches Gateway directly.

### End-user flow

1. First launch / expired license: the app routes you to `/license` automatically.
2. Click **导出激活申请文件** to write `deep-ai-worker-activation-<deviceNo>.dawrequest` (contains `deviceNo`, optional `asinCode`, `deviceFingerprint`, `requestNonce`, `appVersion`, `platform`, and optional `deviceCertificate`).
3. Upload the file at the Deep AI Worker website **授权中心 (/license)**:
   - Appliance: file carries `deviceCertificate` → server issues a signed `appliance` entitlement with no `expiresAt`.
   - Pure software: log in first, consume one `manualGrantQuota` → server issues a signed `offline_license` entitlement with a 90-day `expiresAt`.
   - Admin-issued: an administrator can also pick the request from `/admin/licenses` and issue `admin_trial` / `admin_manual` entitlements with custom plan, features and validity.
4. Download the `DAW-ENTITLEMENT-v1` `.dawlicense` file and import it via **导入授权文件**. The Main process verifies the Ed25519 signature, product, `deviceNo`, `deviceFingerprint`, `requestNonce`, validity window, and stores the file under `userData/license/license-state.json`.

### Host API contract

- `GET  /api/license/status` – returns `LicenseViewState` (status / source / plan / features / expiresAt / message).
- `GET  /api/license/features` – returns the `features` map only when the entitlement is active.
- `POST /api/license/activation-request/export` – writes the activation request envelope.
- `POST /api/license/entitlement/import` – imports a `DAW-ENTITLEMENT-v1` entitlement envelope, locally verifies it, returns `LicenseViewState`.
- `POST /api/license/refresh` – re-evaluates the locally stored entitlement.
- `POST /api/license/entitlement/clear` – removes the stored entitlement (helpful for support / re-activation flows).

### Verification rules (Main process)

For every stored or imported entitlement, the Main process re-checks:

1. `product === 'deep-ai-worker'`.
2. `signatureAlgorithm === 'ed25519'` and the base64 Ed25519 signature verifies against the canonical JSON of the payload after removing only the `signature` field.
3. `deviceNo` matches the current device identity (`DEEP_AI_WORKER_ASIN` if set, otherwise the persisted `DAW-SW-*` ID).
4. `deviceFingerprint` matches `sha256(machineId : installId : product)`.
5. `requestNonce` matches a recently exported activation request (the last 5 nonces are remembered). The very first import is allowed when no activation request exists yet, to support admin reissues.
6. `validFrom` ≤ now < `expiresAt`.
7. Optional revocation list (`LICENSE_REVOCATION_URL`) marks `entitlementId` as `revoked`.
8. `storedPayloadHash` detects tampering of `license-state.json`; invalid signatures / clock rollback clear stored entitlement.
9. The injected `features` map is exposed to the Renderer only while `status === 'active'`.

### Enforcement (Plan C)

When license enforcement is enabled (default; disabled for `CLAWX_E2E=1` or `LICENSE_ENFORCEMENT=0`):

- **Host API gate** (`electron/api/license-gate.ts`): all mutating routes except `/api/license/*` and a small read-only allowlist require `assertLicenseActive(feature)`; returns HTTP 403 with `license` payload on failure.
- **Gateway** (`electron/gateway/manager.ts`): `start()` / auto-start require `core` feature.
- **Watchdog** (`electron/services/license/watchdog.ts`): re-validates every 15 minutes, syncs revocation list, stops Gateway and emits `license:lost` if entitlement becomes inactive.

| Env var | Purpose |
|---------|---------|
| `LICENSE_ENFORCEMENT=0` | Disable hard gates (dev only) |
| `LICENSE_REVOCATION_URL` | HTTPS JSON endpoint `{ revokedEntitlementIds: string[] }` |
| `CLAWX_LICENSE_STATE_READONLY=1` | Set `license-state.json` read-only after write (optional hardening) |

Local state: `%AppData%/Deep AI Worker/license/license-state.json`, `revocation-cache.json`, `audit.log`.

### License module file map

| Layer | Path |
|-------|------|
| Shared types | `shared/license.ts` |
| Main service | `electron/services/license/service.ts`, `crypto.ts`, `guard.ts`, `watchdog.ts`, `revocation.ts` |
| Host API | `electron/api/routes/license.ts`, `electron/api/license-gate.ts` |
| Renderer UI | `src/pages/License/index.tsx` |
| Unit tests | `tests/unit/license-service.test.ts`, `license-guard.test.ts`, `license-gate.test.ts` |

### Validation commands

```bash
pnpm run typecheck
pnpm test -- tests/unit/license-service.test.ts tests/unit/license-guard.test.ts tests/unit/license-gate.test.ts
pnpm run build:vite
```

`pnpm run lint` is still part of the required checks for the License module:

```bash
npx eslint electron/services/license electron/api/license-gate.ts electron/api/routes/license.ts shared/license.ts src/pages/License tests/unit/license-*.test.ts
```

Repository-wide `pnpm lint` currently has a pre-existing blocker in `resources/libreoffice/win32-x64/help/prism.js` (`regexp/no-dupe-characters-character-class` rule definition missing). This is unrelated to the License module and has not been modified in this change set.

---

<p align="center">
  <sub>Built with ❤️ by the ValueCell Team</sub>
</p>
