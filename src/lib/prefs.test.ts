import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_PREFS,
  loadPrefs,
  savePrefs,
  withRecentLanguage,
} from "@/lib/prefs";

/**
 * What happens when the value in `localStorage` is not what this build expects.
 *
 * It is read **during a render**, so every failure here is a blank page rather
 * than a degraded one — and the thing at stake is only which two languages are
 * pre-selected, which the customer can fix in one click. That asymmetry is why
 * every branch falls back to the defaults instead of trying to recover.
 */
const KEY = "prefs";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("loadPrefs", () => {
  it("round-trips what savePrefs wrote", () => {
    // The control. Without it every test below passes against a `loadPrefs`
    // that returns the defaults unconditionally.
    savePrefs({ lastFrom: "de", lastTo: "ja", recentLanguages: ["ja", "de"] });

    expect(loadPrefs()).toEqual({
      lastFrom: "de",
      lastTo: "ja",
      recentLanguages: ["ja", "de"],
    });
  });

  it("falls back to the defaults when there is nothing stored", () => {
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
  });

  it.each([
    ["not JSON at all", "{{{"],
    ["JSON that is not an object", '"es"'],
    ["an object missing both languages", '{"recentLanguages":[]}'],
    [
      "a source language this build does not offer",
      '{"lastFrom":"klingon","lastTo":"es","recentLanguages":[]}',
    ],
    [
      "a target language this build does not offer",
      '{"lastFrom":"en","lastTo":"klingon","recentLanguages":[]}',
    ],
    // `auto` is a source mode, never a target. A stored value that has it the
    // wrong way round would otherwise send `target=auto` to the provider.
    [
      "`auto` as the target",
      '{"lastFrom":"en","lastTo":"auto","recentLanguages":[]}',
    ],
  ])("falls back to the defaults for %s", (_label, stored) => {
    window.localStorage.setItem(KEY, stored);

    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
  });

  it("keeps a valid pair when only the recent list is unusable", () => {
    window.localStorage.setItem(
      KEY,
      '{"lastFrom":"de","lastTo":"ja","recentLanguages":"not an array"}',
    );

    // A recent list is a convenience; the pair is the thing worth keeping.
    // Throwing the pair away because of it would be a worse trade.
    expect(loadPrefs()).toEqual({
      lastFrom: "de",
      lastTo: "ja",
      recentLanguages: [],
    });
  });

  it("drops a recent language this build no longer offers", () => {
    window.localStorage.setItem(
      KEY,
      '{"lastFrom":"en","lastTo":"es","recentLanguages":["ja","klingon","de"]}',
    );

    // Removing a language from `languages.ts` is an ordinary change, and it
    // must not make the picker offer a code nothing can translate into.
    expect(loadPrefs().recentLanguages).toEqual(["ja", "de"]);
  });

  it("returns the defaults when localStorage throws on access", () => {
    vi.spyOn(window.localStorage, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });

    // Safari's private mode has historically thrown rather than returning
    // null. A throw inside a render is a blank page.
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
  });
});

describe("savePrefs", () => {
  it("does not throw when localStorage is full", () => {
    vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });

    // The cost of failing is that the pair is not remembered next visit. That
    // is not worth interrupting a translation for.
    expect(() =>
      savePrefs({ lastFrom: "en", lastTo: "es", recentLanguages: [] }),
    ).not.toThrow();
  });
});

describe("withRecentLanguage", () => {
  it("moves an existing language to the front without duplicating it", () => {
    expect(withRecentLanguage(["ja", "de", "fr"], "de")).toEqual([
      "de",
      "ja",
      "fr",
    ]);
  });

  it("caps the list", () => {
    const full = ["a", "b", "c", "d", "e"];

    // Unbounded, this grows until it fills the picker and stops being "recent".
    expect(withRecentLanguage(full, "ja")).toHaveLength(5);
    expect(withRecentLanguage(full, "ja")[0]).toBe("ja");
  });

  it("never records `auto`", () => {
    // It is a mode rather than a language, and the source picker always offers
    // it at the top anyway. In the list it would take a slot from a real one.
    expect(withRecentLanguage(["ja"], "auto")).toEqual(["ja"]);
  });
});
