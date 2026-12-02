// ファジングの的（fuzz/run.mjs が Jazzer.js で動かす。npm run fuzz）。
// 投稿された索引のファイル（どんなテキストでも）を検査して、例外を投げずに問題の一覧を返すか。
// 検査に通ったものは、索引にまとめて書き出しても形が保たれ、同じものどうしを比べた変更の検査は何も言わないか。

import type { RegistryEntry } from "modelith-plugin-sdk";
import { buildIndex, serializeIndex } from "./build.ts";
import { checkChanges } from "./changes.ts";
import { checkEntries, toMap } from "./check.ts";
import { loadSchema } from "./io.ts";

const schema = loadSchema();

/**
 * 1 つの入力を試す。決まりが破れたら例外を投げる（それがファジングの見つけたもの）。
 *
 * - 引数 `data`: ファイルの中身にするバイト列。
 *
 * 例: `fuzz(Buffer.from("{"))` → 何も投げない（「invalid JSON」の問題になるだけ）
 */
export function fuzz(data: Buffer): void {
  const text = data.toString("utf8");
  const file = { name: `${idOf(text)}.json`, text };
  if (checkEntries([file], schema).length > 0) return;
  const entry = JSON.parse(text) as RegistryEntry;
  const written = JSON.parse(serializeIndex(buildIndex([entry]))) as { plugins: unknown[] };
  if (JSON.stringify(written.plugins[0]) !== JSON.stringify(entry)) throw new Error("the index changed the entry");
  const entries = toMap([file]);
  const problems = checkChanges(entries, entries, { author: entry.publisher.github, labels: [] });
  if (problems.length > 0) throw new Error(`an unchanged entry has problems: ${JSON.stringify(problems)}`);
}

/** 入力の `id`（読めなければ `"x"`）。検査に通る入力では、ファイル名を `<id>.json` にそろえるため。 */
function idOf(text: string): string {
  try {
    const value = JSON.parse(text) as { id?: unknown };
    return typeof value.id === "string" ? value.id : "x";
  } catch {
    return "x";
  }
}
