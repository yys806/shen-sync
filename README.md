# YYS Sync

YYS Sync is an Obsidian plugin that keeps your vault in sync across devices (Windows, macOS, iOS, Android). It is a fork of [Pickpen Sync](https://github.com/recurengine/pickpen) (MIT): the sync engine, end-to-end encryption, conflict merging and version history are kept as-is, the subscription features are removed, and the cloud backend points to a self-hosted sync service.

## Features

- Multi-device snapshot sync for desktop and mobile, with automatic detection of local and remote changes
- End-to-end encryption, enabled by default for new vaults: file contents, file names and folder names are encrypted on-device before upload; the vault password never leaves your device
- Smart conflict merging: concurrent edits to the same note are merged line by line, and a conflict copy is kept only when both sides changed the same lines
- Version history, deleted file recovery, sync history and per-file change lists
- Selective sync: filter by file type, exclude folders, and choose which config categories are synced
- Multiple vaults per account; your local vault always stays a normal, usable folder

## Usage

1. Install and enable YYS Sync, then open **Settings → YYS Sync**.
2. Enter your email. First-time users also enter an **activation code** (one-time, bound to your email and valid forever after) — the server only sends a login code after the activation code is accepted. Select **Send code**, type the 6-digit code from your inbox, and sign in (the first sign-in creates your account).
3. Bind a vault, create a new vault (end-to-end encryption is on by default; choose a vault password), and wait for the first sync to finish.

> The plugin connects to a self-hosted sync service (`https://skill-chat.cn/pickpen/api`). The server stores only ciphertext and sync metadata. Accounts are restricted to an email allowlist.

## Development

```bash
npm install
npm run build        # production build -> main.js
npm test             # unit tests (vitest)
npm run typecheck    # tsc --noEmit
```

Layout: `src/` plugin source (`src/sync/` sync engine, `src/crypto/` end-to-end encryption, `src/gen/proto/` Connect gRPC-Web protocol code), `config/` build-time settings (`prod.ts` holds the service URL).

## License

MIT, see [LICENSE](LICENSE). Original work Copyright (c) 2026 Pickpen. Third-party notices are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). See [PRIVACY.md](PRIVACY.md) for the privacy policy.

## 中文说明

YYS Sync 是一款 Obsidian 多端同步插件（桌面端与移动端）。它基于 Pickpen Sync（MIT 许可）改造：同步内核、端到端加密、冲突合并、历史版本全部保留，订阅相关功能已移除，云端指向自建同步服务。

- 新建仓库默认开启端到端加密，文件内容、文件名与目录名在本机加密后上传，服务端只保存密文
- 自动合并两端改动，只有改到同一处才保留冲突副本
- 支持版本历史、已删除文件恢复、同步历史、选择性同步（文件类型 / 排除文件夹 / 配置分类）
- 设置 → YYS Sync：邮箱 + 激活码（首次登录必填，一次性、绑定邮箱后长期有效）→ 获取验证码 → 登录（首次登录自动注册）→ 绑定仓库 → 新建仓库并设置仓库密码 → 等待首次同步
