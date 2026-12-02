// Fuzzing: runs each fuzz target (src/*.fuzz.ts) with Jazzer.js, which changes the input while watching the coverage.
//
//   npm run fuzz -- [<seconds>] [<target>...]
//
// It compiles the TypeScript to reports/fuzz/js first (Jazzer.js instruments JavaScript only), then runs each target
// for <seconds> (default 60). Seeds are fuzz/<target>/seed-* (committed); inputs found while fuzzing go to
// reports/fuzz/corpus/<target>/ and an input that breaks a target to reports/fuzz/artifacts/<target>/ (not committed).
// It exits with 1 if any target broke: unlike the measurements, a breaking input is a defect.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = "reports/fuzz/js";
const [first, ...rest] = process.argv.slice(2);
const seconds = first !== undefined && /^\d+$/.test(first) ? Number(first) : 60;
const named = first !== undefined && !/^\d+$/.test(first) ? [first, ...rest] : rest;
const targets = named.length > 0 ? named : readdirSync(`${root}src`).filter((f) => f.endsWith(".fuzz.ts")).map((f) => f.slice(0, -".fuzz.ts".length));

/**
 * Runs a command in the repository root, with its output shown.
 *
 * @param {string} command - the program
 * @param {string[]} args - its arguments
 * @returns {number} its exit status (1 if it did not start)
 * @example run("node", ["--version"]) // → 0
 */
function run(command, args) {
  return spawnSync(command, args, { cwd: root, stdio: "inherit" }).status ?? 1;
}

rmSync(`${root}${out}`, { recursive: true, force: true });
const compiled = run("node_modules/.bin/tsc", ["-p", "tsconfig.json", "--noEmit", "false", "--outDir", out, "--rootDir", "src", "--rewriteRelativeImportExtensions", "--declaration", "false"]);
if (compiled !== 0) process.exit(compiled);
// The compiled tests are not needed, and the test runner would find and run them
for (const file of readdirSync(join(root, out), { recursive: true, encoding: "utf8" })) {
  if (/\.(test|bench)\.js$/.test(file)) rmSync(join(root, out, file));
}

const broken = targets.filter((target) => {
  console.log(`==> ${target} (${seconds} s)`);
  const corpus = `reports/fuzz/corpus/${target}`;
  const artifacts = `reports/fuzz/artifacts/${target}/`;
  mkdirSync(`${root}${corpus}`, { recursive: true });
  mkdirSync(`${root}${artifacts}`, { recursive: true });
  const seeds = existsSync(`${root}fuzz/${target}`) ? [`fuzz/${target}`] : [];
  const args = [`${out}/${target}.fuzz.js`, "--sync", "-i", out, "--", corpus, ...seeds, `-max_total_time=${seconds}`, `-artifact_prefix=${artifacts}`];
  return run("node_modules/.bin/jazzer", args) !== 0;
});
if (broken.length > 0) {
  console.error(`broken: ${broken.join(", ")} (inputs in reports/fuzz/artifacts/)`);
  process.exit(1);
}
