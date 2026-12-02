// テストとカバレッジ（npm run coverage）の設定。カバレッジは CI（.github/workflows/check.yml）でも表にして出す。割合では失敗にしない。
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["**/*.test.ts", "**/*.fuzz.ts"],
      reporter: ["text", "text-summary"],
    },
  },
});
