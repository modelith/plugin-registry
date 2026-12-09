// io.ts の結合テスト（一時フォルダを読む）。
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadSchema, readEntries } from "./io.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "registry-io-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("readEntries", () => {
  it("reads only the .json files, as text, in name order whatever order they were written", () => {
    // Arrange: 名前の順と違う順に書く
    const names = ["m", "c", "x", "a", "q", "f", "z", "b", "k", "e"].map((n) => `com.example.${n}.json`);
    for (const name of names) writeFileSync(join(dir, name), `{"name":"${name}"}`);
    writeFileSync(join(dir, "README.md"), "not an entry");
    // Act
    const files = readEntries(dir);
    // Assert
    expect(files).toEqual([...names].sort().map((name) => ({ name, text: `{"name":"${name}"}` })));
  });

  it("reads an empty folder as no entries", () => {
    expect(readEntries(dir)).toEqual([]);
  });
});

describe("loadSchema", () => {
  it("reads plugin-sdk's registry entry schema", () => {
    expect(loadSchema()).toMatchObject({ title: expect.stringMatching(/registry entry/i) });
  });
});
