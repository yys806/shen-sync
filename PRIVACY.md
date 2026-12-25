# Shen Sync Privacy Policy / 隐私政策

## 中文

本插件（`yys-sync`，显示名 Shen Sync）是一款 Obsidian 同步插件，连接到自建同步服务（`https://skill-chat.cn/pickpen/api`）。

### 处理的数据

- 账号与会话：邮箱地址、用户标识、访问/刷新令牌、设备标识、插件版本。
- 同步数据：仓库标识与名称；文件路径、文件内容、内容哈希、时间戳、文件标识、快照元数据与保留的历史版本。启用端到端加密的仓库，文件内容、文件名与目录名在本机加密后上传，服务端只保存密文与必要的元数据。
- 诊断信息：发生未捕获异常或同步/网络失败时，默认发送最小化的错误诊断信息（不含文件内容、文件名、仓库名、邮箱或令牌），可在「设置 → 诊断」中关闭。

### 用途与存储

数据仅用于提供同步服务；存储在自建服务器上，不提供给第三方，不含广告、统计或行为追踪。

## English

Shen Sync (`yys-sync`) is an Obsidian sync plugin that connects to a self-hosted sync service (`https://skill-chat.cn/pickpen/api`).

- Account and session data: email address, user identifier, access/refresh tokens, device identifier, plugin version.
- Sync data: vault identifiers and names; file paths, contents, hashes, timestamps, file identifiers, snapshot metadata and retained history. For vaults with end-to-end encryption enabled, contents, file names and folder names are encrypted on-device before upload; the server stores only ciphertext and required metadata.
- Diagnostics: on unexpected errors or sync/network failures, minimal diagnostic data (no file contents, file names, vault names, emails or tokens) is sent by default and can be disabled in Settings → Diagnostics.

Data is used only to provide sync, stored on the self-hosted server, not shared with third parties, with no ads, analytics or tracking.
