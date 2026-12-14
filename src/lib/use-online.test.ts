import { onlineManager } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * The one thing this module does besides read a value: it tells TanStack
 * Query's `onlineManager` what the browser actually says, once, when it loads.
 */
const setBrowserOnline = (online: boolean) =>
  Object.defineProperty(navigator, "onLine", {
    value: online,
    configurable: true,
  });

afterEach(() => {
  setBrowserOnline(true);
  onlineManager.setOnline(true);
});

describe("use-online", () => {
  it("corrects the manager's optimistic default from the browser", async () => {
    onlineManager.setOnline(true);
    setBrowserOnline(false);

    // The import is what runs the correction, so the module registry has to be
    // cleared first — otherwise a previous import has already done it.
    vi.resetModules();
    await import("@/lib/use-online");

    // `onlineManager` initialises to `true` and changes only when a window
    // `online`/`offline` event fires. A session that missed the event — a page
    // restored from the back/forward cache, a laptop woken from sleep — would
    // otherwise believe it is online, and a translation served from the
    // 7-day `localStorage` cache would be presented as current.
    expect(onlineManager.isOnline()).toBe(false);
  });

  it("leaves the manager online when the browser is", async () => {
    onlineManager.setOnline(false);
    setBrowserOnline(true);

    vi.resetModules();
    await import("@/lib/use-online");

    expect(onlineManager.isOnline()).toBe(true);
  });
});
