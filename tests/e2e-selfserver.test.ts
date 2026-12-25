// 端到端自测：用插件真实同步内核（RemoteClient/SnapshotRemote/ReconcileSession）对接自建服务器
// 运行：npx vitest run tests/e2e-selfserver.test.ts
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { DatabaseSync } from "node:sqlite";

import { App, TFile, TFolder, normalizePath } from "obsidian";

import { AuthManager } from "../src/auth";
import { RemoteClient } from "../src/remote-connect";
import { SnapshotRemote } from "../src/sync/remote";
import { ReconcileSession } from "../src/sync/session";
import { BaseStore } from "../src/sync/base-store";
import { PendingStore } from "../src/sync/pending-store";
import { LocalSnapshotBuilder } from "../src/sync/local-snapshot";
import { defaultSelectiveSettings } from "../src/sync/selective";
import { createVaultKey } from "../src/crypto/vault-crypto";
import { vaultKeys } from "../src/crypto/vault-key-store";
import { createRemoteVault, fetchVaults } from "../src/vault-manager";
import { DEFAULT_SETTINGS, type PluginSettings } from "../src/types";

const PORT = 18921;
const BASE = `http://127.0.0.1:${PORT}/api`;

function mtimeNow(): number {
  return Date.now();
}

class FakeAdapter {
  constructor(readonly root: string) {}
  private abs(p: string): string {
    return path.join(this.root, p);
  }
  async exists(p: string): Promise<boolean> {
    return fs.existsSync(this.abs(p));
  }
  async stat(p: string): Promise<{ type: "file" | "folder"; ctime: number; mtime: number; size: number } | null> {
    try {
      const s = fs.statSync(this.abs(p));
      return { type: s.isDirectory() ? "folder" : "file", ctime: s.ctimeMs, mtime: s.mtimeMs, size: s.size };
    } catch {
      return null;
    }
  }
  async read(p: string): Promise<string> {
    return fs.readFileSync(this.abs(p), "utf8");
  }
  async write(p: string, data: string): Promise<void> {
    fs.mkdirSync(path.dirname(this.abs(p)), { recursive: true });
    fs.writeFileSync(this.abs(p), data, "utf8");
  }
  async readBinary(p: string): Promise<ArrayBuffer> {
    const b = fs.readFileSync(this.abs(p));
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  }
  async writeBinary(p: string, data: ArrayBuffer): Promise<void> {
    fs.mkdirSync(path.dirname(this.abs(p)), { recursive: true });
    fs.writeFileSync(this.abs(p), Buffer.from(data));
  }
  async mkdir(p: string): Promise<void> {
    fs.mkdirSync(this.abs(p), { recursive: true });
  }
  async rmdir(p: string, recursive?: boolean): Promise<void> {
    fs.rmSync(this.abs(p), { recursive: !!recursive, force: true });
  }
  async remove(p: string): Promise<void> {
    fs.rmSync(this.abs(p), { force: true });
  }
  async rename(from: string, to: string): Promise<void> {
    fs.mkdirSync(path.dirname(this.abs(to)), { recursive: true });
    fs.renameSync(this.abs(from), this.abs(to));
  }
  async list(p: string): Promise<{ files: string[]; folders: string[] }> {
    const abs = this.abs(p);
    const files: string[] = [];
    const folders: string[] = [];
    if (!fs.existsSync(abs)) return { files, folders };
    for (const name of fs.readdirSync(abs)) {
      const rel = p ? `${p}/${name}` : name;
      const st = fs.statSync(path.join(abs, name));
      if (st.isDirectory()) folders.push(rel);
      else files.push(rel);
    }
    return { files, folders };
  }
}

function makeFakeApp(root: string): App {
  const adapter = new FakeAdapter(root);
  const walk = (dir: string, rel: string, files: TFile[], folders: TFolder[]): void => {
    for (const name of fs.readdirSync(dir)) {
      const abs = path.join(dir, name);
      const p = rel ? `${rel}/${name}` : name;
      const st = fs.statSync(abs);
      if (st.isDirectory()) {
        if (name === ".obsidian") continue;
        const folder = Object.assign(new TFolder(), { path: p, name, children: [] });
        folders.push(folder);
        walk(abs, p, files, folders);
      } else {
        const f = Object.assign(new TFile(), {
          path: p,
          name,
          basename: name.includes(".") ? name.slice(0, name.lastIndexOf(".")) : name,
          extension: name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "",
          stat: { mtime: Math.round(st.mtimeMs), size: st.size, ctime: Math.round(st.ctimeMs) },
        });
        files.push(f);
      }
    }
  };
  const vault = {
    adapter,
    configDir: ".obsidian",
    getFiles(): TFile[] {
      const files: TFile[] = [];
      const folders: TFolder[] = [];
      walk(root, "", files, folders);
      return files;
    },
    getAllLoadedFiles(): Array<TFile | TFolder> {
      const files: TFile[] = [];
      const folders: TFolder[] = [];
      walk(root, "", files, folders);
      return [...folders, ...files];
    },
    getFileByPath(p: string): TFile | null {
      const abs = path.join(root, p);
      if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) return null;
      return Object.assign(new TFile(), { path: p });
    },
    getAbstractFileByPath(p: string): TFile | TFolder | null {
      const abs = path.join(root, p);
      if (!fs.existsSync(abs)) return null;
      const st = fs.statSync(abs);
      return st.isDirectory()
        ? Object.assign(new TFolder(), { path: p })
        : Object.assign(new TFile(), { path: p });
    },
    async trash(file: { path: string }): Promise<void> {
      fs.rmSync(path.join(root, file.path), { force: true });
    },
    async createBinary(p: string, data: ArrayBuffer): Promise<TFile> {
      fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
      fs.writeFileSync(path.join(root, p), Buffer.from(data));
      return Object.assign(new TFile(), { path: p });
    },
    async createFolder(p: string): Promise<TFolder> {
      fs.mkdirSync(path.join(root, p), { recursive: true });
      return Object.assign(new TFolder(), { path: p });
    },
  };
  const fileManager = {
    async trashFile(file: { path: string }): Promise<void> {
      fs.rmSync(path.join(root, file.path), { force: true });
    },
  };
  return { vault, workspace: { getLeavesOfType: () => [] }, fileManager } as unknown as App;
}

function baseSettings(overrides: Partial<PluginSettings>): PluginSettings {
  return {
    ...DEFAULT_SETTINGS,
    selective: defaultSelectiveSettings(),
    autoSync: true,
    debugLog: false,
    errorReport: false,
    errorReportNoticeShown: true,
    ...overrides,
  } as PluginSettings;
}

interface Device {
  dir: string;
  app: App;
  settings: PluginSettings;
  client: RemoteClient;
  remote: SnapshotRemote;
  session: ReconcileSession;
  baseStore: BaseStore;
  pendingStore: PendingStore;
  pluginDir: string;
}

function makeDevice(dir: string, settings: PluginSettings, onHead?: (h: unknown) => void): Device {
  fs.mkdirSync(path.join(dir, ".obsidian/plugins/pickpen-self"), { recursive: true });
  const app = makeFakeApp(dir);
  const plugin = { app, manifest: { dir: ".obsidian/plugins/pickpen-self", id: "pickpen-self" } } as never;
  const client = new RemoteClient(() => ({
    baseUrl: BASE,
    pluginVersion: "1.8.3",
    accessToken: settings.accessToken,
    accessExpiresAtMs: Number(settings.accessExpiresAtMs || 0),
    vaultId: settings.vaultId,
    onUnauthenticated: async () => false,
  }));
  client.rebuild(BASE);
  const remote = new SnapshotRemote(
    client,
    () => ({ baseUrl: BASE, accessToken: settings.accessToken, vaultId: settings.vaultId }),
    onHead,
  );
  const baseStore = new BaseStore(plugin, settings.deviceId);
  const pendingStore = new PendingStore(plugin);
  const localBuilder = new LocalSnapshotBuilder();
  const session = new ReconcileSession({
    app,
    getSettings: () => settings,
    baseStore,
    pendingStore,
    localBuilder,
    remote,
    pluginDir: ".obsidian/plugins/pickpen-self",
    pluginId: "pickpen-self",
    caseInsensitive: false,
    onStatus: (st: { lastError?: string; running?: boolean; progress?: unknown }) => {
      if (st?.lastError) console.error("[onStatus lastError]", st.lastError);
    },
  } as never);
  return { dir, app, settings, client, remote, session, baseStore, pendingStore, pluginDir: ".obsidian/plugins/pickpen-self" };
}

async function runSession(dev: Device): Promise<void> {
  dev.session.requestRun({ forceAudit: true, interactive: true });
  await dev.session.waitIdle();
}

function read(dir: string, rel: string): string {
  return fs.readFileSync(path.join(dir, rel), "utf8");
}
function exists(dir: string, rel: string): boolean {
  return fs.existsSync(path.join(dir, rel));
}
function write(dir: string, rel: string, content: string): void {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), content, "utf8");
}

async function login(client: RemoteClient, settings: PluginSettings, dataDir: string, email: string): Promise<void> {
  const auth = new AuthManager(settings, client, () => {}, () => ({}) as never);
  await auth.sendCode(email);
  const db = new DatabaseSync(path.join(dataDir, "sync.db"));
  const row = db.prepare("SELECT code FROM email_codes WHERE email=?").get(email) as { code: string };
  db.close();
  await auth.login(email, row.code);
}

describe("pickpen-self server e2e", () => {
  let child: ChildProcess;
  let dataDir: string;

  beforeAll(async () => {
    // 直传直下走 requestUrl：测试环境把它桥到真实 fetch
    const obsidianMod = (await import("obsidian")) as unknown as { setRequestUrlHandler?: (h: unknown) => void };
    obsidianMod.setRequestUrlHandler?.(async (param: { url: string; method?: string; body?: unknown; headers?: Record<string, string> }) => {
      const resp = await fetch(param.url, {
        method: param.method || "GET",
        body: param.body as BodyInit | undefined,
        headers: param.headers,
      });
      const buf = await resp.arrayBuffer();
      const text = new TextDecoder().decode(buf);
      let json: unknown = null;
      try {
        json = JSON.parse(text);
      } catch {
        /* not json */
      }
      return { status: resp.status, arrayBuffer: buf, text, json, headers: Object.fromEntries(resp.headers.entries()) };
    });
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "pickpen-e2e-"));
    child = spawn(process.execPath, [process.env.PICKPEN_SERVER_BUNDLE || "D:/hermes/group/资产管理/code/pickpen-clone/server/dist/server.mjs"], {
      env: {
        ...process.env,
        DATA_DIR: dataDir,
        PORT: String(PORT),
        PUBLIC_URL: `http://127.0.0.1:${PORT}`,
        ALLOWED_EMAILS: "e2e@example.com,e2e-enc@example.com",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stderr!.on("data", (d) => console.error("[server]", String(d).trim()));
    await new Promise<void>((resolve, reject) => {
      child.stdout!.on("data", (d) => {
        if (String(d).includes("listening")) resolve();
      });
      child.on("exit", (c) => reject(new Error(`server exited ${c}`)));
      setTimeout(() => reject(new Error("server start timeout")), 8000);
    });
  });

  afterAll(async () => {
    child?.kill();
    await new Promise((r) => setTimeout(r, 400));
    try {
      fs.rmSync(dataDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  });

  it("plain vault: two devices sync, history, conflict, delete", async () => {
    const rootA = fs.mkdtempSync(path.join(os.tmpdir(), "pickpen-devA-"));
    const rootB = fs.mkdtempSync(path.join(os.tmpdir(), "pickpen-devB-"));
    const email = "e2e@example.com";
    const settingsA = baseSettings({ deviceId: "device-aaaaaa" });
    const clientA = new RemoteClient(() => ({
      baseUrl: BASE, pluginVersion: "1.8.3", accessToken: settingsA.accessToken,
      accessExpiresAtMs: Number(settingsA.accessExpiresAtMs || 0), vaultId: settingsA.vaultId, onUnauthenticated: async () => false,
    }));
    clientA.rebuild(BASE);
    await login(clientA, settingsA, dataDir, email);
    expect(settingsA.accessToken).toBeTruthy();

    // 创建仓库并绑定
    const vault = await createRemoteVault(clientA, "e2e-vault");
    settingsA.vaultId = vault.vaultId;
    settingsA.vaultName = vault.name;
    const vaults = await fetchVaults(clientA);
    expect(vaults.length).toBeGreaterThanOrEqual(1);

    // 设备 A 本地文件
    write(rootA, "note/a.md", "# Hello\nfrom A\n");
    write(rootA, "note/sub/b.md", "nested\n");
    write(rootA, "img/pic.txt", "not an image type; other=false => excluded\n");
    const devA = makeDevice(rootA, settingsA);
    await devA.baseStore.load(settingsA.vaultId);
    await devA.pendingStore.load();
    await runSession(devA);

    const headA = await devA.remote.getHead();
    expect(headA!.revision).toBeGreaterThan(0n);
    // other 类型默认不同步
    expect(exists(rootA, "img/pic.txt")).toBe(true);

    // 设备 B（同一账号同一仓库）
    const settingsB = baseSettings({
      deviceId: "device-bbbbbb",
      accessToken: settingsA.accessToken,
      refreshToken: settingsA.refreshToken,
      accessExpiresAtMs: settingsA.accessExpiresAtMs,
      refreshExpiresAtMs: settingsA.refreshExpiresAtMs,
      userId: settingsA.userId,
      email: settingsA.email,
      vaultId: settingsA.vaultId,
      vaultName: settingsA.vaultName,
    });
    write(rootB, "note/local-b.md", "from B\n");
    const devB = makeDevice(rootB, settingsB);
    await devB.baseStore.load(settingsB.vaultId);
    await devB.pendingStore.load();
    await runSession(devB);

    expect(read(rootB, "note/a.md")).toBe("# Hello\nfrom A\n");
    expect(read(rootB, "note/sub/b.md")).toBe("nested\n");
    expect(exists(rootB, "img/pic.txt")).toBe(false);

    await runSession(devA);
    expect(read(rootA, "note/local-b.md")).toBe("from B\n");

    // 修改 → 版本历史
    write(rootA, "note/a.md", "# Hello v2\nfrom A\n");
    await runSession(devA);
    await runSession(devB);
    expect(read(rootB, "note/a.md")).toBe("# Hello v2\nfrom A\n");
    const hist = await devA.remote.listSyncHistory(50, "");
    expect(hist.records.length).toBeGreaterThanOrEqual(2);

    // 冲突：两端同时改同一文件
    write(rootA, "note/a.md", "A conflict edit\n");
    write(rootB, "note/a.md", "B conflict edit\n");
    await runSession(devA);
    await runSession(devB);
    // B 本地原路径为远端（A）内容，本地改动保存为冲突副本
    expect(read(rootB, "note/a.md")).toBe("A conflict edit\n");
    const bFiles = fs.readdirSync(path.join(rootB, "note"));
    const conflictCopy = bFiles.find((n) => n.includes("conflict"));
    expect(conflictCopy).toBeTruthy();
    expect(read(rootB, `note/${conflictCopy}`)).toBe("B conflict edit\n");

    // 同步回 A：冲突副本也传过去
    await runSession(devA);
    expect(exists(rootA, `note/${conflictCopy}`)).toBe(true);

    // 删除：B 删除 a.md → A 也删除
    fs.rmSync(path.join(rootB, "note/a.md"));
    await runSession(devB);
    const hB = await devB.remote.getHead();
    console.log("DEBUG after B delete head", hB!.revision.toString());
    await runSession(devA);
    const hA2 = await devA.remote.getHead();
    console.log("DEBUG after A head", hA2!.revision.toString(), "existsA", exists(rootA, "note/a.md"));
    expect(exists(rootA, "note/a.md")).toBe(false);

    // 已删除文件 & 版本记录
    const deleted = await devA.remote.listDeletedFiles(50, "");
    expect(deleted.files.some((f) => f.path === "note/a.md")).toBe(true);
    const versions = await devA.remote.listFileVersions(deleted.files[0].fileId, 50, "");
    expect(versions.versions.length).toBeGreaterThanOrEqual(1);
    const changes = await devA.remote.listSyncChanges(hist.records[0].id, 500, "");
    expect(changes.changes.length).toBeGreaterThanOrEqual(1);

    fs.rmSync(rootA, { recursive: true, force: true });
    fs.rmSync(rootB, { recursive: true, force: true });
  }, 60000);

  it("encrypted vault (E2EE + path encryption): two devices sync", async () => {
    const rootA = fs.mkdtempSync(path.join(os.tmpdir(), "pickpen-encA-"));
    const rootB = fs.mkdtempSync(path.join(os.tmpdir(), "pickpen-encB-"));
    const email = "e2e-enc@example.com";

    // 内存版 localStorage 供 vaultKeys 使用
    const mem = new Map<string, string>();
    const kv = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    };

    const settingsA = baseSettings({ deviceId: "device-encaaa" });
    vaultKeys.configure(kv as never, "e2e-scope-a");
    const clientA = new RemoteClient(() => ({
      baseUrl: BASE, pluginVersion: "1.8.3", accessToken: settingsA.accessToken,
      accessExpiresAtMs: Number(settingsA.accessExpiresAtMs || 0), vaultId: settingsA.vaultId, onUnauthenticated: async () => false,
    }));
    clientA.rebuild(BASE);
    await login(clientA, settingsA, dataDir, email);

    const password = "correct horse battery staple";
    const { params, dek } = await createVaultKey(password);
    const vault = await createRemoteVault(clientA, "enc-vault", params, true);
    expect(vault.encrypted).toBe(true);
    expect(vault.pathEncryptionVersion).toBe(1);
    settingsA.vaultId = vault.vaultId;
    settingsA.vaultName = vault.name;
    vaultKeys.syncRemote({
      vaultId: vault.vaultId,
      encrypted: true,
      keyVersion: vault.keyVersion,
      pathEncryptionVersion: vault.pathEncryptionVersion,
    });
    vaultKeys.setParams(vault.vaultId, vault.keyParams);
    await vaultKeys.unlock(password);
    expect(vaultKeys.isReady()).toBe(true);

    write(rootA, "secret/notes.md", "# 机密\n端到端加密内容\n");
    write(rootA, "secret/中文目录/文件.md", "中文路径测试\n");

    const devA = makeDevice(rootA, settingsA);
    await devA.baseStore.load(settingsA.vaultId);
    await devA.pendingStore.load();
    await runSession(devA);
    const head = await devA.remote.getHead();
    expect(head!.revision).toBeGreaterThan(0n);

    // 服务端清单里不应出现明文路径（直接读服务端原始 manifest）
    const rawManifest = await devA.client.syncClient.getManifest({
      vaultId: BigInt(settingsA.vaultId),
      expectedRevision: head!.revision,
      expectedRootHash: head!.rootHash,
    });
    const { gunzipSync } = await import("node:zlib");
    const rawEntries = JSON.parse(gunzipSync(Buffer.from(rawManifest.manifestJson)).toString("utf8")).entries as Record<
      string,
      { enc_path?: string }
    >;
    const keys = Object.keys(rawEntries);
    expect(keys.length).toBeGreaterThanOrEqual(2);
    expect(keys.every((k) => !k.includes("secret") && !k.includes("中文目录"))).toBe(true);
    expect(keys.every((k) => k.split("/").every((seg) => seg.length === 16))).toBe(true);
    expect(Object.values(rawEntries).every((e) => typeof e.enc_path === "string" && e.enc_path.length > 0)).toBe(true);

    // 设备 B：新 key store（模拟另一台设备，同一密码解锁）
    const memB = new Map<string, string>();
    const kvB = {
      getItem: (k: string) => memB.get(k) ?? null,
      setItem: (k: string, v: string) => void memB.set(k, v),
      removeItem: (k: string) => void memB.delete(k),
    };
    const settingsB = baseSettings({
      deviceId: "device-encbbb",
      accessToken: settingsA.accessToken,
      refreshToken: settingsA.refreshToken,
      accessExpiresAtMs: settingsA.accessExpiresAtMs,
      refreshExpiresAtMs: settingsA.refreshExpiresAtMs,
      userId: settingsA.userId,
      email: settingsA.email,
      vaultId: settingsA.vaultId,
      vaultName: settingsA.vaultName,
    });
    vaultKeys.reset();
    vaultKeys.configure(kvB as never, "e2e-scope-b");
    vaultKeys.syncRemote({
      vaultId: vault.vaultId,
      encrypted: true,
      keyVersion: vault.keyVersion,
      pathEncryptionVersion: vault.pathEncryptionVersion,
    });
    vaultKeys.setParams(vault.vaultId, vault.keyParams);
    await vaultKeys.unlock(password);

    const devB = makeDevice(rootB, settingsB);
    await devB.baseStore.load(settingsB.vaultId);
    await devB.pendingStore.load();
    await runSession(devB);
    expect(read(rootB, "secret/notes.md")).toBe("# 机密\n端到端加密内容\n");
    expect(read(rootB, "secret/中文目录/文件.md")).toBe("中文路径测试\n");

    // B 修改后同步回 A
    write(rootB, "secret/notes.md", "# 机密 v2\n");
    await runSession(devB);
    await runSession(devA);
    expect(read(rootA, "secret/notes.md")).toBe("# 机密 v2\n");
    expect(dek.length).toBe(32);

    fs.rmSync(rootA, { recursive: true, force: true });
    fs.rmSync(rootB, { recursive: true, force: true });
  }, 60000);
});
