// 入口（main.ts・pr-main.ts・build-main.ts）の結合テスト。一時フォルダに索引を置き、入口をこのプロセスの中で動かして、
// 出力・終了コード・書いたファイルを確かめる（別のプロセスで動かすと、ミューテーションテストが入口の中を数えられないため）。
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RegistryEntry } from "modelith-plugin-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VERIFIED_LABEL } from "./changes.ts";
import { toMap } from "./check.ts";

const ENTRIES = {
  main: () => import("./main.ts"),
  pr: () => import("./pr-main.ts"),
  build: () => import("./build-main.ts"),
};

function entry(id: string, owner = "example-inc"): RegistryEntry {
  return {
    id,
    name: id,
    publisher: { name: owner, github: owner },
    repository: `https://github.com/${owner}/${id}`,
    apiVersion: "0",
    runtime: "rules",
    license: "MIT",
    pricing: "free",
    versions: [{ version: "0.1.0", url: `https://github.com/${owner}/${id}/releases/download/v0.1.0/plugin.zip`, sha256: "0".repeat(64) }],
  };
}

// 入口は相対パスを process.cwd() から解く。作業フォルダは変えられない（Stryker はテストを worker で動かす）ので、process.cwd() を一時フォルダに差し替える
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "registry-entry-"));
  vi.spyOn(process, "cwd").mockReturnValue(dir);
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

/** 一時フォルダの中の `folder` に、エントリを `<id>.json` として書く（`raw` はそのままの中身で書く）。 */
function writeFolder(folder: string, entries: RegistryEntry[], raw: Record<string, string> = {}): void {
  mkdirSync(join(dir, folder), { recursive: true });
  for (const e of entries) writeFileSync(join(dir, folder, `${e.id}.json`), JSON.stringify(e));
  for (const [name, text] of Object.entries(raw)) writeFileSync(join(dir, folder, name), text);
}

/** 入口を 1 回動かし、標準出力・標準エラーの行と終了コードを返す。 */
async function run(name: keyof typeof ENTRIES, args: string[], env: Record<string, string> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const log = vi.spyOn(console, "log").mockImplementation((m: unknown) => void out.push(String(m)));
  const error = vi.spyOn(console, "error").mockImplementation((m: unknown) => void err.push(String(m)));
  const argv = process.argv;
  process.argv = ["node", name, ...args];
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  process.exitCode = undefined;
  try {
    vi.resetModules();
    await ENTRIES[name]();
    return { out, err, exitCode: process.exitCode };
  } finally {
    process.argv = argv;
    process.exitCode = undefined;
    log.mockRestore();
    error.mockRestore();
    vi.unstubAllEnvs();
  }
}

describe("main.ts（登録簿の検査）", () => {
  it("checks plugins/ when no folder is given, and succeeds when every entry passes", async () => {
    writeFolder("plugins", [entry("com.example.a"), entry("com.example.b")], { "README.md": "not an entry" });
    expect(await run("main", [])).toEqual({ out: ["2 entries checked, 0 problems"], err: [], exitCode: 0 });
  });

  it("prints each problem with its path and fails", async () => {
    writeFolder("other", [entry("com.example.a")], { "com.example.b.json": JSON.stringify(entry("com.example.c")) });
    const result = await run("main", ["other"]);
    expect(result).toEqual({
      out: ["2 entries checked, 1 problems"],
      err: [`${join("other", "com.example.b.json")}: file name must be "com.example.c.json"`],
      exitCode: 1,
    });
  });
});

describe("pr-main.ts（PR の検査）", () => {
  it("compares pr/plugins with plugins by default, so an unchanged entry passes whoever sends the pull request", async () => {
    writeFolder("plugins", [entry("com.example.a")]);
    writeFolder("pr/plugins", [entry("com.example.a")]);
    const result = await run("pr", [], { PR_AUTHOR: "mallory", PR_LABELS: "[]" });
    expect(result).toEqual({ out: ["1 entries checked against main, 0 problems"], err: [], exitCode: 0 });
  });

  it("accepts the publisher's own new entry", async () => {
    writeFolder("plugins", [entry("com.example.a")]);
    writeFolder("pr/plugins", [entry("com.example.a"), entry("com.example.b")]);
    const result = await run("pr", [], { PR_AUTHOR: "example-inc", PR_LABELS: "[]" });
    expect(result).toEqual({ out: ["2 entries checked against main, 0 problems"], err: [], exitCode: 0 });
  });

  it("rejects an entry added by someone else, naming the file under plugins/", async () => {
    writeFolder("before", []);
    writeFolder("after", [entry("com.example.b")]);
    const result = await run("pr", ["before", "after"], { PR_AUTHOR: "mallory", PR_LABELS: "[]" });
    expect(result.exitCode).toBe(1);
    expect(result.out).toEqual(["1 entries checked against main, 1 problems"]);
    expect(result.err).toEqual([expect.stringMatching(new RegExp(`^${join("plugins", "com.example.b.json")}: only "example-inc" can add`))]);
  });

  it("reads the labels, so a maintainer's label lets the entry in", async () => {
    writeFolder("before", []);
    writeFolder("after", [entry("com.example.b")]);
    const result = await run("pr", ["before", "after"], { PR_AUTHOR: "mallory", PR_LABELS: JSON.stringify([VERIFIED_LABEL]) });
    expect(result.exitCode).toBe(0);
  });

  it("treats a missing author and labels as an unknown person without labels", async () => {
    writeFolder("before", []);
    writeFolder("after", [entry("com.example.b")]);
    const result = await run("pr", ["before", "after"]);
    expect(result.err).toEqual([expect.stringContaining('(this pull request is by "")')]);
  });

  it("reports a broken file once, without comparing", async () => {
    writeFolder("before", [entry("com.example.a")]);
    writeFolder("after", [], { "com.example.a.json": "{" });
    const result = await run("pr", ["before", "after"], { PR_AUTHOR: "mallory" });
    expect(result.exitCode).toBe(1);
    expect(result.err).toEqual([expect.stringMatching(/: invalid JSON: /)]);
  });
});

describe("build-main.ts（公開する索引を作る）", () => {
  it("writes dist/index.json from plugins/ by default, sorted by id", async () => {
    writeFolder("plugins", [entry("com.example.b"), entry("com.example.a")]);
    const result = await run("build", []);
    expect(result).toEqual({ out: [`${join("dist", "index.json")}: 2 plugins`], err: [], exitCode: undefined });
    const index = JSON.parse(readFileSync(join(dir, "dist", "index.json"), "utf8")) as { plugins: RegistryEntry[] };
    expect(index.plugins.map((p) => p.id)).toEqual(["com.example.a", "com.example.b"]);
  });

  it("makes the output folder, with its parents", async () => {
    writeFolder("in", [entry("com.example.a")]);
    await run("build", ["in", "site/registry"]);
    expect(JSON.parse(readFileSync(join(dir, "site", "registry", "index.json"), "utf8"))).toEqual({ plugins: [entry("com.example.a")] });
  });

  it("writes nothing and fails when an entry has a problem", async () => {
    writeFolder("in", [], { "com.example.a.json": "{" });
    const result = await run("build", ["in", "out"]);
    expect(result.exitCode).toBe(1);
    expect(result.err).toEqual([expect.stringMatching(new RegExp(`^${join("in", "com.example.a.json")}: invalid JSON: `))]);
    expect(() => readFileSync(join(dir, "out", "index.json"))).toThrow();
  });
});

describe("toMap", () => {
  it("maps file names to entries and skips files that are not JSON", () => {
    const a = entry("com.example.a");
    const map = toMap([
      { name: "com.example.a.json", text: JSON.stringify(a) },
      { name: "broken.json", text: "{" },
    ]);
    expect([...map]).toEqual([["com.example.a.json", a]]);
  });
});
