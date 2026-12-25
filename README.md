# Shen Sync

Obsidian 多设备同步插件（`id: ob-sync`）。基于 [Pickpen Sync](https://github.com/recurengine/pickpen)（MIT）改造：同步内核、端到端加密、冲突合并、历史版本全部沿用，订阅/付费相关功能已移除，云端指向自建服务器。

## 功能

- 桌面端 / 移动端多设备快照同步，自动检测本地与远端改动
- 端到端加密（新建仓库默认开启）：内容、文件名与目录名在本机加密后再上传，服务端只保存密文；仓库密码不上传，忘记无法恢复
- 智能冲突合并：两端改同一篇笔记先做行级合并，只有真正改到同一处才保留冲突副本
- 版本历史、已删除文件恢复、同步历史与逐文件变更
- 选择性同步：按文件类型、排除文件夹、配置文件分类（`.obsidian` 部分配置）
- 一个账号可管理多个远端仓库；本地 Vault 始终保留可直接使用的工作副本

## 使用

1. 安装并启用本插件，打开设置 → **Shen Sync**
2. 输入邮箱 → 获取验证码（邮箱收 6 位验证码）→ 登录（首次登录自动注册）
3. 绑定仓库 → 新建仓库（默认开启端到端加密，需设置仓库密码）→ 等待首次同步完成

> 本插件连接的是自建同步服务（`https://skill-chat.cn/pickpen/api`）。服务端只保存密文与元数据；账号采用邮箱白名单制，未授权邮箱无法登录。

## 开发

```bash
npm install
npm run build        # 生产构建 → main.js
npm test             # 单元测试（vitest）
npm run typecheck    # tsc --noEmit
```

目录：`src/` 插件源码（`src/sync/` 同步内核、`src/crypto/` 端到端加密、`src/gen/proto/` Connect gRPC-Web 协议代码），`config/` 环境配置（`prod.ts` 为线上地址）。

## 许可

MIT，见 [LICENSE](LICENSE)。原项目版权归 Pickpen 所有（Copyright (c) 2026 Pickpen）；第三方依赖许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。隐私说明见 [PRIVACY.md](PRIVACY.md)。
