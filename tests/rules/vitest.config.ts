import { defineConfig } from "vitest/config";

// Separate from the project's main vitest.config.ts (which only includes src/**/*.test.ts):
// these tests need the Firebase Realtime Database emulator running, so they're run via
// `npm run test:rules`, which wraps this config in `firebase emulators:exec`, never by `npm test`.
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/rules/**/*.test.ts"],
    testTimeout: 20000,
    hookTimeout: 20000,
  },
});
