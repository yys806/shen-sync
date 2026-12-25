// 设置页「关于与反馈」区块：产品简介、项目主页、问题反馈、版本状态。
import { Notice, Setting } from "obsidian";

import { openExternal } from "./external-link";
import type PickpenPlugin from "./index";
import { openCommunityPluginPage } from "./system-settings";
import { shouldNotifyVersion } from "./version-check";

const REPO_URL = "https://github.com/yys806/ob-sync";
const ISSUES_URL = "https://github.com/yys806/ob-sync/issues";

// renderVersionStatus 版本状态行：仅有新版本或需要升级时出现，按钮直接打开社区插件页。
function renderVersionStatus(root: HTMLElement, plugin: PickpenPlugin): void {
	const status = plugin.versionStatus;
	if (status.level === "ok" || !status.targetVersion) return;
	const forced = status.level === "force";
	if (!forced && !shouldNotifyVersion(status.targetVersion, plugin.sessionStore.versionNoticeVersion)) return;
	const setting = new Setting(root)
		.setName(forced ? "需要升级" : "有新版本")
		.setDesc(
			forced
				? `当前版本 ${plugin.manifest.version} 已不再受支持，请升级到 ${status.targetVersion}；升级前同步仍可正常使用，本地笔记不会丢失。`
				: `当前版本 ${plugin.manifest.version}，最新版本 ${status.targetVersion}。`,
		)
		.addButton((btn) =>
			btn.setButtonText("前往更新").setCta().onClick(() => {
				if (!openCommunityPluginPage(plugin.app, plugin.manifest.id)) {
					new Notice("无法自动打开插件详情页：请打开「设置 → 第三方插件」手动检查更新。");
				}
			}),
		);
	setting.settingEl.addClass("pickpen-version-status");
}

export function renderAboutAndFeedback(containerEl: HTMLElement, plugin: PickpenPlugin): void {
	const root = containerEl.createDiv({ cls: "pickpen-about pickpen-settings-section" });

	renderVersionStatus(root, plugin);

	const introSetting = new Setting(root).setName("Shen Sync");
	introSetting.descEl.createDiv({
		cls: "pickpen-about-intro",
		text: "Obsidian 笔记的多端快照同步插件（基于 Shen Sync，MIT 许可）：同一账号多设备同时使用、端到端加密、自动合并冲突并保留副本、支持版本历史与已删除文件恢复。",
	});

	new Setting(root)
		.setName("项目主页")
		.setDesc(REPO_URL)
		.addButton((btn) => btn.setButtonText("打开").onClick(() => openExternal(REPO_URL)));

	new Setting(root)
		.setName("问题反馈")
		.setDesc("在 GitHub 提交 issue，附上复现步骤与报错信息。")
		.addButton((btn) =>
			btn.setButtonText("提交 issue").setCta().onClick(() => {
				try {
					openExternal(ISSUES_URL);
				} catch {
					new Notice(`无法打开浏览器，请手动访问 ${ISSUES_URL}`);
				}
			}),
		);
}
