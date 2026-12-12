import type { ErrorCode } from "@/lib/translate/contract";
import { mockProvider } from "@/lib/translate/mock";

/**
 * The seam the whole build order rests on (ARCHITECTURE Appendix C).
 *
 * Everything above this interface — the route handler, the client, every screen
 * — is written once, in phase 1, against the `mock` provider. Phase 2 (M5) adds
 * `google.ts` behind the same interface and changes nothing else.
 *
 * `from` is optional rather than `'auto'`: "detect it" is the absence of a
 * source, which is how Google's v2 API models it too.
 */
export type TranslationProvider = {
  translate(
    request: { text: string; from?: string; to: string },
    signal: AbortSignal,
  ): Promise<{ text: string; detectedFrom?: string }>;
};

/**
 * The only way a provider reports failure. Anything else it throws is a bug,
 * and the service turns it into `service` rather than letting it reach the
 * client in the provider's own shape.
 */
export class TranslationFailure extends Error {
  readonly code: Extract<ErrorCode, "daily-limit" | "timeout" | "service">;

  constructor(
    code: Extract<ErrorCode, "daily-limit" | "timeout" | "service">,
    /** For the server log only. Never sent to the client. */
    detail?: string,
  ) {
    super(detail ?? code);
    this.name = "TranslationFailure";
    this.code = code;
  }
}

/**
 * Chooses the provider from the environment, **and fails closed.**
 *
 * An unknown value, a missing one, or `google` before M5 exists all return
 * `null`, which the caller answers as `service`. The alternative — defaulting
 * to `mock` — means a deploy with a typo'd or forgotten environment variable
 * serves invented translations that look exactly like real ones, which is the
 * one failure a customer cannot detect.
 */
const selectProvider = (): TranslationProvider | null => {
  switch (process.env.TRANSLATE_PROVIDER) {
    case "mock":
      return mockProvider;
    default:
      return null;
  }
};

/**
 * Translates through the configured provider, normalizing every failure into
 * one of the three codes a provider is allowed to produce.
 */
export const translate = async (
  request: { text: string; from?: string; to: string },
  signal: AbortSignal,
): Promise<{ text: string; detectedFrom?: string }> => {
  const provider = selectProvider();

  if (!provider) {
    console.error(
      `[translate] no provider for TRANSLATE_PROVIDER=${process.env.TRANSLATE_PROVIDER ?? "(unset)"}`,
    );
    throw new TranslationFailure("service", "no provider configured");
  }

  try {
    return await provider.translate(request, signal);
  } catch (error) {
    if (error instanceof TranslationFailure) throw error;

    // The client gave up — the user typed on, so this request's answer is
    // already unwanted (ARCHITECTURE §6.2). Rethrown untouched so the caller
    // can tell this apart from a failure: it is not a provider fault, there is
    // nobody left to answer, and logging it as an error would make ordinary
    // typing look like an outage.
    if (signal.aborted) throw error;

    // A provider that throws anything else has a bug. The detail is logged
    // here and dropped, because Google's error text can carry the project id
    // and the request, and neither belongs in a response.
    console.error("[translate] provider threw an unexpected error", error);
    throw new TranslationFailure("service", "unexpected provider error");
  }
};
