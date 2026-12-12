import {
  type ErrorCode,
  type TranslateRequest,
  type TranslateResponse,
  translateErrorSchema,
  translateResponseSchema,
} from "@/lib/translate/contract";

/**
 * The client's single call to the server. In M1 this becomes TanStack Query's
 * `queryFn`, which is why it takes the signal as its second argument
 * (ARCHITECTURE §6.1).
 */

/** A failure the UI can describe to the customer. */
export class TranslateRequestFailed extends Error {
  readonly code: ErrorCode | "offline" | "rate-limited";

  constructor(code: ErrorCode | "offline" | "rate-limited") {
    super(code);
    this.name = "TranslateRequestFailed";
    this.code = code;
  }
}

export const postTranslate = async (
  request: TranslateRequest,
  signal?: AbortSignal,
): Promise<TranslateResponse> => {
  let response: Response;
  try {
    response = await fetch("/api/translate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
      signal,
    });
  } catch (error) {
    // An abort must propagate rather than become an error state: the caller
    // aborted because it no longer wants this answer, and TanStack Query
    // relies on seeing the `AbortError` to leave the query alone (M1).
    if (signal?.aborted) throw error;
    throw new TranslateRequestFailed("offline");
  }

  // **429 is read from the status alone and its body is never parsed.** It
  // comes from the Vercel Firewall (M6), which answers before the handler runs
  // and does not answer in our JSON shape, so `response.json()` here would
  // throw and report a rate limit as a service error (ARCHITECTURE §6.5).
  if (response.status === 429) throw new TranslateRequestFailed("rate-limited");

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new TranslateRequestFailed("service");
  }

  if (!response.ok) {
    const error = translateErrorSchema.safeParse(body);
    throw new TranslateRequestFailed(
      error.success ? error.data.error : "service",
    );
  }

  // Parsed rather than cast: this is the one response the app receives, and a
  // shape it did not verify is a shape it does not know.
  const parsed = translateResponseSchema.safeParse(body);
  if (!parsed.success) throw new TranslateRequestFailed("service");

  return parsed.data;
};
