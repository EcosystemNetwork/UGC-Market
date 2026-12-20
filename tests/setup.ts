import { vi } from "vitest";
import { cookieJar, afterQueue } from "./harness";

// Route handlers read the session through next/headers cookies(); back it with an in-memory jar.
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name)! } : undefined),
    set: (name: string, value: string) => void cookieJar.set(name, value),
    delete: (name: string) => void cookieJar.delete(name),
  }),
  headers: async () => new Headers(),
}));

// Capture after() callbacks so tests decide when background jobs run (flushJobs()).
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, after: (fn: () => unknown) => void afterQueue.push(fn) };
});
