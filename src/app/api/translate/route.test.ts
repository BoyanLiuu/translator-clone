import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MAX_CHARACTERS } from "@/lib/languages";
import { mockProvider } from "@/lib/translate/mock";

import { POST } from "./route";

/**
 * The endpoint's own enforcement, which is the only enforcement that counts.
 *
 * Most of these exist because the UI will also check the same things — a
 * character counter (M4) and a picker that only offers real languages (M2) —
 * and a check in the UI protects nobody: the endpoint is public, and anyone can
 * post to it directly. The last two are about the other boundary, where the
 * provider's answer becomes the customer's.
 */
const post = (body: unknown) =>
  POST(
    new Request("http://localhost:3038/api/translate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );

describe("POST /api/translate", () => {
  beforeEach(() => {
    vi.stubEnv("TRANSLATE_PROVIDER", "mock");
  });

  it("rejects a 501-character body", async () => {
    const response = await post({
      text: "a".repeat(MAX_CHARACTERS + 1),
      from: "en",
      to: "es",
    });

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({ error: "too-long" });
  });

  it("accepts a body at exactly the cap", async () => {
    // The boundary, because an off-by-one in the cap is the likely way the
    // previous test passes while the real limit is 499 or 501.
    const response = await post({
      text: "a".repeat(MAX_CHARACTERS),
      from: "en",
      to: "es",
    });

    expect(response.status).toBe(200);
  });

  it("rejects an unknown language code", async () => {
    const response = await post({ text: "hello", from: "en", to: "klingon" });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "invalid" });
  });

  it("rejects `auto` as a target", async () => {
    // `auto` is a valid source and never a target. One schema shared by both
    // fields would accept it here and send `target=auto` to Google.
    const response = await post({ text: "hello", from: "en", to: "auto" });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "invalid" });
  });

  it("reports the detected language when the source is `auto`", async () => {
    const response = await post({ text: "hello", from: "auto", to: "es" });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      text: "[es] hello",
      detectedFrom: "en",
    });
  });

  it("reports no detected language when the source was given", async () => {
    const response = await post({ text: "hello", from: "en", to: "es" });

    await expect(response.json()).resolves.toEqual({ text: "[es] hello" });
  });

  describe("the provider's answer", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("does not forward a field the contract does not name", async () => {
      // M5's Google provider reads an API with fields this contract has no
      // opinion about — the model used, the raw detection confidence. Passing
      // the provider's object straight to `NextResponse.json` would publish
      // whatever it carries, and the client's own parse ignores unknown keys,
      // so nothing downstream would notice.
      vi.spyOn(mockProvider, "translate").mockResolvedValue({
        text: "[es] hello",
        detectedFrom: "en",
        internalQuotaUsed: 5,
      } as Awaited<ReturnType<typeof mockProvider.translate>>);

      const response = await post({ text: "hello", from: "auto", to: "es" });

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({
        text: "[es] hello",
        detectedFrom: "en",
      });
    });

    it("answers `service` when the provider returns the wrong shape", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      vi.spyOn(mockProvider, "translate").mockResolvedValue({
        text: 42,
      } as unknown as Awaited<ReturnType<typeof mockProvider.translate>>);

      const response = await post({ text: "hello", from: "en", to: "es" });

      expect(response.status).toBe(502);
      await expect(response.json()).resolves.toEqual({ error: "service" });
    });
  });
});
