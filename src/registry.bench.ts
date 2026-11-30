// 性能テスト（Vitest の bench。npm run bench。設定は vitest.bench.config.ts）。登録簿の大きさ（エントリ 10・100・1000 件）を変えて、
// エントリの検査・PR の差分の検査・索引の組み立ての時間を測る。速さでは失敗にしない（実行環境で揺れるため）。
// 入力は、ここで組み立てる合成のエントリ（どれも検査に通る形）。
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { RegistryEntry } from "modelith-plugin-sdk";
import { describe, test } from "vitest";
import { buildIndex, serializeIndex } from "./build.ts";
import { checkChanges } from "./changes.ts";
import { checkEntries } from "./check.ts";

const schema = JSON.parse(
  readFileSync(createRequire(import.meta.url).resolve("modelith-plugin-sdk/schema/registry-entry.schema.json"), "utf8"),
) as object;

const SIZES = [10, 100, 1000];

/** i 番目の合成のエントリ（版は 3 つ）。 */
function entry(i: number): RegistryEntry {
  const owner = `owner${i}`;
  return {
    id: `com.example.plugin${i}`,
    name: `Plugin ${i}`,
    publisher: { name: `Owner ${i}`, github: owner },
    repository: `https://github.com/${owner}/plugin`,
    apiVersion: "0",
    runtime: "rules",
    license: "MIT",
    pricing: "free",
    versions: ["0.1.0", "0.2.0", "1.0.0"].map((v) => ({
      version: v,
      url: `https://github.com/${owner}/plugin/releases/download/v${v}/plugin.zip`,
      sha256: "0".repeat(64),
    })),
  };
}

for (const n of SIZES) {
  const entries = Array.from({ length: n }, (_, i) => entry(i));
  const files = entries.map((e) => ({ name: `${e.id}.json`, text: JSON.stringify(e) }));
  const before = new Map(entries.map((e) => [`${e.id}.json`, e]));
  // PR で 1 件に版を足した後
  const after = new Map(before);
  const last = entries[n - 1] ?? entry(0);
  after.set(`${last.id}.json`, { ...last, versions: [...last.versions, { ...last.versions[0]!, version: "2.0.0" }] });

  describe(`entries: ${n}`, () => {
    test("checkEntries", async ({ bench }) => {
      await bench(`checkEntries ${n}`, () => {
        checkEntries(files, schema);
      }).run();
    });
    test("checkChanges", async ({ bench }) => {
      await bench(`checkChanges ${n}`, () => {
        checkChanges(before, after, { author: "owner0", labels: [] });
      }).run();
    });
    test("buildIndex + serializeIndex", async ({ bench }) => {
      await bench(`buildIndex ${n}`, () => {
        serializeIndex(buildIndex(entries));
      }).run();
    });
  });
}
