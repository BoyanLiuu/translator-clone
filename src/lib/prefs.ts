import { z } from "zod";

import {
  AUTO,
  DEFAULT_SOURCE,
  DEFAULT_TARGET,
  isLanguageCode,
} from "@/lib/languages";

/**
 * The language pair the customer last used, and the languages they reach for.
 *
 * **In `localStorage` rather than IndexedDB, because `localStorage` is
 * synchronous.** The translator reads this during its *first* render, so the
 * pickers are already showing the right pair with no flash of the defaults —
 * and that single requirement is why the whole translator is browser-only
 * (ARCHITECTURE §5). An async read would put a loading state on the one part of
 * the page that must be there immediately.
 *
 * There is no upgrade mechanism here, unlike IndexedDB's versioned stores
 * (§6.4). A value that cannot be read is replaced by the defaults, because the
 * most a customer loses is the two languages they had selected — and they are
 * one click from fixing it. History is the opposite, which is why it gets real
 * migrations.
 */
const KEY = "prefs";

/** How many recently used languages the picker offers before the full list. */
const RECENT_LIMIT = 5;

const prefsSchema = z.object({
  /** `auto` or a supported code. */
  lastFrom: z.string().refine((code) => code === AUTO || isLanguageCode(code)),
  /** A supported code. `auto` is not a translation target. */
  lastTo: z.string().refine(isLanguageCode),
  /**
   * Filtered rather than rejected. A language dropped from `languages.ts`
   * leaves a code that is no longer offered, which is an expected consequence
   * of shipping a static list — not a corrupt file, and no reason to throw
   * away a valid pair alongside it.
   */
  recentLanguages: z
    .array(z.string())
    .catch([])
    .transform((codes) => codes.filter(isLanguageCode).slice(0, RECENT_LIMIT)),
});

export type Prefs = z.infer<typeof prefsSchema>;

export const DEFAULT_PREFS: Prefs = {
  lastFrom: DEFAULT_SOURCE,
  lastTo: DEFAULT_TARGET,
  recentLanguages: [],
};

/**
 * Reads the stored preferences, falling back to the defaults on anything it
 * cannot make sense of: absent, not JSON, the wrong shape, or a language code
 * this build no longer offers. Never throws, because it is called during a
 * render — a throw here is a blank page, and the thing at stake is which two
 * languages are pre-selected.
 */
export const loadPrefs = (): Prefs => {
  try {
    // One `try` for both throwing steps, because both end the same way.
    // `getItem` itself can throw — Safari's private mode has historically done
    // so rather than returning null — and `JSON.parse` throws on anything that
    // is not JSON.
    const stored = window.localStorage.getItem(KEY);
    if (stored === null) return DEFAULT_PREFS;

    const parsed = prefsSchema.safeParse(JSON.parse(stored));
    return parsed.success ? parsed.data : DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
};

export const savePrefs = (prefs: Prefs): void => {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // A full or unavailable `localStorage` costs the customer their remembered
    // pair on the next visit. Not worth interrupting them for.
  }
};

/**
 * Moves `code` to the front of the recent list, without duplicating it and
 * without growing past the limit. `auto` never enters the list: it is a mode,
 * not a language, and it is always offered at the top of the source picker
 * anyway.
 */
export const withRecentLanguage = (
  recent: readonly string[],
  code: string,
): string[] =>
  code === AUTO
    ? [...recent]
    : [code, ...recent.filter((existing) => existing !== code)].slice(
        0,
        RECENT_LIMIT,
      );
