import type { TranslateRequestFailed } from "@/lib/translate/post-translate";

/**
 * What the customer reads for each failure.
 *
 * The five wire codes are not customer-facing text — they are an API
 * vocabulary, and showing one ("too-long") says nothing a person can act on.
 * The wording is kept here rather than inside a component because M4 needs the
 * same strings in more than one place, and because the point of having five
 * distinct codes is lost if two of them end up sharing a sentence: the customer
 * has to be able to tell "wait a minute" from "wait until tomorrow" from "check
 * your connection" (ARCHITECTURE §6.5).
 */
export type FailureCode = TranslateRequestFailed["code"];

const MESSAGES: Record<FailureCode, string> = {
  invalid: "Something about that request was wrong. Try different text.",
  "too-long": "That is too long to translate at once. Try a shorter passage.",
  "daily-limit": "Today's translation limit is used up. Try again tomorrow.",
  timeout: "Translation is taking too long. Try again.",
  service: "Translation is unavailable right now. Try again.",
  offline: "You appear to be offline. New text cannot be translated.",
  "rate-limited": "Too many requests — try again in a minute.",
};

export const failureMessage = (code: FailureCode): string => MESSAGES[code];
