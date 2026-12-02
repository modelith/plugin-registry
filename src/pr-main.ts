// PR の検査の入口: `node src/pr-main.ts <main のフォルダ> <PR の後のフォルダ>`。
// PR を出した人とラベルは環境変数 PR_AUTHOR と PR_LABELS（JSON の文字列の配列）で受け取る。
// このファイルは main から動かし、PR の側のファイルはデータとして読むだけにする（PR の中のコードは動かさない）。

import { join } from "node:path";
import { checkChanges } from "./changes.ts";
import { checkEntries, toMap } from "./check.ts";
import { loadSchema, readEntries } from "./io.ts";

const [beforeDir = "plugins", afterDir = "pr/plugins"] = process.argv.slice(2);
const author = process.env.PR_AUTHOR ?? "";
const labels = JSON.parse(process.env.PR_LABELS ?? "[]") as string[];
const after = readEntries(afterDir);
const problems = checkEntries(after, loadSchema());
const changes = problems.length > 0 ? [] : checkChanges(toMap(readEntries(beforeDir)), toMap(after), { author, labels });
for (const p of [...problems, ...changes]) console.error(`${join("plugins", p.file)}: ${p.message}`);
console.log(`${after.length} entries checked against main, ${problems.length + changes.length} problems`);
process.exitCode = problems.length + changes.length > 0 ? 1 : 0;
