import { defineConfig } from "vitest/config";

export default defineConfig({ test: { include: ["repros/wait-for-event-mock/*.test.ts"] } });
