import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react({ include: /\.[jt]sx?$/ })],
  esbuild: {
    loader: "jsx",
    include: /frontend[\\/]src[\\/].*\.js$/,
    exclude: [],
  },
  server: { host: "0.0.0.0", port: 3001 },
  preview: { host: "0.0.0.0", port: 3001 },
  assetsInclude: ["**/*.xlsx"],
  resolve: {
    alias: {
      "react-csv": "react-csv/index.js",
    },
  },
  build: { outDir: "build", sourcemap: false },
  test: {
    environment: "jsdom",
    setupFiles: "./src/setupTests.js",
  },
});
