import type { TranslationProvider } from "@/lib/translate/service";

/**
 * The provider every screen in phase 1 is built against, and every test runs
 * against, so no part of the build spends quota or needs an API key
 * (ARCHITECTURE Appendix C).
 *
 * **It has no fake-failure switch, on purpose.** The tempting version takes a
 * `?fail=timeout` or reads an env var and produces errors to develop the error
 * states against. That is production code whose only purpose is to be switched
 * off, and the switch is one deploy away from being on. Component tests stub
 * `fetch` instead, which reaches every failure (M4) without the shipped
 * provider knowing how to fail.
 *
 * Its output is deliberately not plausible as a translation. `[es] hello` could
 * not be mistaken for Spanish, so a misconfigured deploy serving mock output is
 * obvious on sight — which is the second half of the same defence as
 * `selectProvider` failing closed.
 */
const DETECTED_WHEN_AUTO = "en";

export const mockProvider: TranslationProvider = {
  translate: async ({ text, from, to }, signal) => {
    // Checked because the real provider's `fetch` would reject here, and the
    // route handler's behaviour on an aborted request should not depend on
    // which provider is configured.
    signal.throwIfAborted();

    return {
      text: `[${to}] ${text}`,
      // Only when the caller gave no source. A provider that reports a
      // detected language even when it was told the source would hide a bug in
      // the UI, which shows "Detected: X" from this field alone.
      ...(from === undefined ? { detectedFrom: DETECTED_WHEN_AUTO } : {}),
    };
  },
};
