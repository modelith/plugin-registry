// プロパティベーステスト（fast-check）。どんな入力でも成り立つはずの性質を書き、入力は fast-check が作る。
// 登録簿のエントリは、だれでも PR で出せる信頼できない入力なので、壊れた入力でも検査が止まらないことを特に確かめる。
// 破れる入力が見つかったら、fast-check がそれを小さく縮めて示す（失敗の表示に、もう一度試すための seed と path が出る）。
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import fc from "fast-check";
import type { RegistryEntry } from "modelith-plugin-sdk";
import { describe, expect, it } from "vitest";
import { buildIndex } from "./build.ts";
import { checkEntries, checkHttps, checkVersions } from "./check.ts";

const schema = JSON.parse(
  readFileSync(createRequire(import.meta.url).resolve("modelith-plugin-sdk/schema/registry-entry.schema.json"), "utf8"),
) as object;

const SHA = "0".repeat(64);
const label = fc.stringMatching(/^[a-z][a-z0-9-]{0,6}$/);
const pluginId = fc.array(label, { minLength: 2, maxLength: 3 }).map((parts) => parts.join("."));

/** ID だけを変えた、正しい形のエントリ。 */
function entry(id: string): RegistryEntry {
  return {
    id,
    name: "Example",
    publisher: { name: "Example Inc.", github: "example-inc" },
    repository: "https://github.com/example-inc/plugin",
    apiVersion: "0",
    runtime: "rules",
    license: "MIT",
    pricing: "free",
    versions: [{ version: "0.1.0", url: "https://github.com/example-inc/plugin/releases/download/v0.1.0/plugin.zip", sha256: SHA }],
  };
}

describe("checkEntries（プロパティ）", () => {
  it("ファイルの中身が何であっても例外を投げず、問題は渡したファイルのものだけ", () => {
    const text = fc.oneof(fc.string(), fc.json(), pluginId.map((id) => JSON.stringify(entry(id))));
    const files = fc.array(fc.record({ name: fc.string(), text }), { maxLength: 4 });
    fc.assert(
      fc.property(files, (fs) => {
        // Arrange
        const names = new Set(fs.map((f) => f.name));
        // Act
        const problems = checkEntries(fs, schema);
        // Assert
        expect(problems.every((p) => names.has(p.file))).toBe(true);
      }),
    );
  });

  it("正しい形のエントリは、ファイル名が <id>.json のときだけ通る", () => {
    fc.assert(
      fc.property(pluginId, fc.boolean(), (id, rightName) => {
        // Arrange
        const name = rightName ? `${id}.json` : `${id}x.json`;
        // Act
        const problems = checkEntries([{ name, text: JSON.stringify(entry(id)) }], schema);
        // Assert
        expect(problems.length === 0).toBe(rightName);
      }),
    );
  });
});

describe("checkHttps（プロパティ）", () => {
  it("https の URL だけを通し、ほかの方式は通さない", () => {
    fc.assert(
      fc.property(fc.webUrl({ validSchemes: ["https", "http", "ftp"] }), (url) => {
        // Arrange
        const https = url.startsWith("https:");
        // Act
        const problems = checkHttps("repository", url);
        // Assert
        expect(problems.length === 0).toBe(https);
      }),
    );
  });
});

describe("checkVersions（プロパティ）", () => {
  it("同じ版を 2 回書くと、2 回目を知らせる", () => {
    const version = fc.tuple(fc.nat(20), fc.nat(20), fc.nat(20)).map(([a, b, c]) => `${a}.${b}.${c}`);
    fc.assert(
      fc.property(fc.uniqueArray(version, { minLength: 1, maxLength: 5 }), fc.nat(), (versions, pick) => {
        // Arrange
        const dup = versions[pick % versions.length] ?? "0.0.0";
        const list = [...versions, dup].map((v) => ({ version: v, url: "https://example.com/p.zip", sha256: SHA }));
        // Act
        const problems = checkVersions(list);
        // Assert
        expect(problems).toEqual([`versions[${versions.length}]: "${dup}" is listed twice`]);
      }),
    );
  });
});

describe("buildIndex（プロパティ）", () => {
  it("並べる前の順によらず、同じ ID の順の索引になり、入力は変えない", () => {
    fc.assert(
      fc.property(fc.uniqueArray(pluginId, { maxLength: 8 }), (ids) => {
        // Arrange
        const entries = ids.map(entry);
        const before = entries.map((e) => e.id);
        // Act
        const a = buildIndex(entries);
        const b = buildIndex([...entries].reverse());
        // Assert
        expect(a).toEqual(b);
        expect(a.plugins.map((e) => e.id)).toEqual([...ids].sort());
        expect(entries.map((e) => e.id)).toEqual(before);
      }),
    );
  });
});
