import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TranslationFailure, translate } from "@/lib/translate/service";

/**
 * The provider selection, which is a security and correctness control rather
 * than configuration.
 *
 * The failure these tests exist to prevent: a deploy where
 * `TRANSLATE_PROVIDER` is missing or misspelled serves the mock's invented
 * translations, which look exactly like real ones to the customer and are
 * wrong. Failing closed makes that deploy visibly broken instead of quietly
 * lying.
 */
describe("translate", () => {
  beforeEach(() => {
    // `translate` logs the misconfiguration before throwing; the log is the
    // point, but it should not litter the test output.
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const request = { text: "hello", to: "es" };

  it.each([
    ["unset", undefined],
    ["an unknown provider", "deepl"],
    ["an empty string", ""],
    // `google` is a real value from M5 onward, but there is no provider behind
    // it yet. Until there is, it has to fail like any other unknown value
    // rather than fall through to the mock.
    ["google before its provider exists", "google"],
  ])(
    "answers `service` when TRANSLATE_PROVIDER is %s",
    async (_label, value) => {
      vi.stubEnv("TRANSLATE_PROVIDER", value);

      await expect(
        translate(request, AbortSignal.timeout(1000)),
      ).rejects.toMatchObject({ code: "service" });
    },
  );

  it("never falls back to the mock when misconfigured", async () => {
    vi.stubEnv("TRANSLATE_PROVIDER", "mok");

    const failure = await translate(request, AbortSignal.timeout(1000)).then(
      (result) => result,
      (error: unknown) => error,
    );

    // Asserted as "not a translation" as well as "a failure": a fallback to the
    // mock would resolve, and a test that only checked the rejection reason
    // would pass against code that resolved instead.
    expect(failure).toBeInstanceOf(TranslationFailure);
    expect(failure).not.toHaveProperty("text");
  });

  it("translates through the mock provider when configured for it", async () => {
    vi.stubEnv("TRANSLATE_PROVIDER", "mock");

    await expect(
      translate(request, AbortSignal.timeout(1000)),
    ).resolves.toEqual({
      text: "[es] hello",
      detectedFrom: "en",
    });
  });
});
