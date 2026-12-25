// 生产环境配置。
import type { EnvConfig } from "./types";

const config: EnvConfig = {
	baseUrl: "https://skill-chat.cn/pickpen/api",
	desktopPollIntervalMs: 20_000,
};

export default config;
