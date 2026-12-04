import path from "path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    include: ["snippets/**/*.test.ts", "scripts/**/*.test.ts", "src/**/*.test.ts"],
    environment: "node",
  },
});
