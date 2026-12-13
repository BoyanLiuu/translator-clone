import { z } from "zod";

import { AUTO, MAX_CHARACTERS, isLanguageCode } from "@/lib/languages";

/**
 * The wire contract of `POST /api/translate`, shared by the route handler and
 * the client.
 *
 * **It is final from M0** (ARCHITECTURE Appendix C). The mock provider answers
 * in exactly these shapes, so swapping in Google (M5) adds provider files and
 * touches neither the endpoint nor the client. Keeping request and response in
 * one module is what makes that claim checkable: there is only one place either
 * side could drift.
 */

/** A language code the picker offers, or `auto` for "detect it". */
const sourceCode = z
  .string()
  .refine((code) => code === AUTO || isLanguageCode(code), {
    message: "unsupported source language",
  });

/** A language code the picker offers. `auto` is not a translation target. */
const targetCode = z.string().refine(isLanguageCode, {
  message: "unsupported target language",
});

/**
 * The cap is checked here and not only in the UI. A counter in the browser is
 * advice; this is the enforcement, and it is the project's largest cost lever
 * because every pause resends the whole text (ARCHITECTURE §1.3).
 */
export const translateRequestSchema = z.object({
  text: z.string().min(1).max(MAX_CHARACTERS),
  from: sourceCode,
  to: targetCode,
});

export type TranslateRequest = z.infer<typeof translateRequestSchema>;

export const translateResponseSchema = z.object({
  text: z.string(),
  detectedFrom: z.string().optional(),
});

/**
 * **Bump this whenever `translateResponseSchema` changes.**
 *
 * It is the persisted query cache's `buster`: responses saved under an older
 * version are discarded rather than migrated, because a cache is disposable
 * and the cost of being wrong about its shape is one re-fetch. History and
 * saved translations are the opposite — they are upgraded, never discarded
 * (ARCHITECTURE §6.4). Forgetting to bump it means new code reading old
 * responses out of `localStorage` and trusting them.
 */
export const RESPONSE_SCHEMA_VERSION = 1;

export type TranslateResponse = z.infer<typeof translateResponseSchema>;

/**
 * The entire error vocabulary the client knows. Google's own status codes and
 * messages are normalized into one of these and never leave the server
 * (ARCHITECTURE §6.2).
 */
export const ERROR_CODES = [
  "invalid",
  "too-long",
  "daily-limit",
  "timeout",
  "service",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const translateErrorSchema = z.object({
  error: z.enum(ERROR_CODES),
});

export type TranslateError = z.infer<typeof translateErrorSchema>;

/**
 * The HTTP status each error answers with.
 *
 * **429 is deliberately not used by any of them.** It belongs to the Vercel
 * Firewall's rate-limit rule (M6), which answers before this handler runs and
 * with a body that is not our JSON. The client therefore reads a 429 as "rate
 * limited" without parsing it at all, and that only stays true while nothing
 * here also answers 429 — a daily limit would otherwise be reported to the
 * customer as "try again in a minute" when the truth is "try again tomorrow"
 * (ARCHITECTURE §6.5).
 */
export const ERROR_STATUS: Record<ErrorCode, number> = {
  invalid: 400,
  "too-long": 413,
  "daily-limit": 503,
  timeout: 504,
  service: 502,
};
