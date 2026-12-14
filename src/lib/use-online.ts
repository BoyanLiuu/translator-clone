"use client";

import { onlineManager } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

// `onlineManager` initialises to `true` and changes only on a window
// online/offline event, so a tab restored from bfcache while offline would show
// a cached translation as current. At module scope, so it is true before paint.
if (typeof navigator !== "undefined") {
  onlineManager.setOnline(navigator.onLine);
}

// Hoisted, or `useSyncExternalStore` resubscribes on every render.
const subscribe = (notify: () => void) =>
  onlineManager.subscribe(() => notify());

/**
 * Whether the browser has a network, read from the manager that also decides
 * whether a query fetches or waits — two sources of truth would mean the UI
 * saying "offline" while requests went out. Server snapshot is `true`.
 */
export const useOnline = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => onlineManager.isOnline(),
    () => true,
  );
