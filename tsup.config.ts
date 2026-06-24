import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    "consensus/index": "src/consensus/index.ts",
    "dawidskene/index": "src/dawidskene/index.ts",
    "confusion/index": "src/confusion/index.ts",
    "vote/index": "src/vote/index.ts",
    "majority/index": "src/majority/index.ts",
    "calibration/index": "src/calibration/index.ts",
    "diversity/index": "src/diversity/index.ts",
    "online/index": "src/online/index.ts",
    "adapter/index": "src/adapter/index.ts",
    "audit/index": "src/audit/index.ts",
    "node/index": "src/node/index.ts",
    "edge/index": "src/edge/index.ts",
    "cli/index": "src/cli/index.ts",
  },
  format: ["esm", "cjs"],
  dts: true,
  clean: true,
  sourcemap: false,
  splitting: false,
  treeshake: true,
  minify: false,
  platform: "neutral",
  target: "es2023",
  outExtension({ format }) {
    return { js: format === "cjs" ? ".cjs" : ".js" };
  },
});
