import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sleep } from "./sleep";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("resolves after the given time", async () => {
  const done = vi.fn();
  sleep(500).then(done);
  await vi.advanceTimersByTimeAsync(499);
  expect(done).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(done).toHaveBeenCalled();
});

it("rejects when aborted", async () => {
  const controller = new AbortController();
  const promise = sleep(1000, controller.signal);
  controller.abort(new Error("stop"));
  await expect(promise).rejects.toThrow("stop");
});

it("removes its abort listener once it resolves", async () => {
  const listeners = new Set<unknown>();
  const signal = {
    aborted: false,
    reason: undefined,
    addEventListener: (_type: string, listener: unknown) => void listeners.add(listener),
    removeEventListener: (_type: string, listener: unknown) => void listeners.delete(listener),
  } as unknown as AbortSignal;
  const promise = sleep(100, signal);
  await vi.advanceTimersByTimeAsync(100);
  await promise;
  expect(listeners.size).toBe(0);
});
