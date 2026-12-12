import path from "node:path";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    // jsdom for the whole suite, not per file. Most of what this project tests
    // needs browser globals even when it renders nothing: `localStorage` for
    // the preferences and the persisted query cache, `indexedDB` for history,
    // and the debounce's `compositionstart`/`compositionend` events. The few
    // server-side tests (the route handler, the provider) are unaffected by
    // having a DOM they do not use.
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
  },
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
});
