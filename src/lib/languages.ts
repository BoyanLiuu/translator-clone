/**
 * The supported languages, as a static module rather than an endpoint.
 *
 * Google's v2 API can list its supported languages, but that would be a request
 * on every page load for a list that changes a few times a year, and the picker
 * needs the list before the first translation (ARCHITECTURE §2). The cost is
 * that adding a language is a deploy.
 *
 * `rtl` is carried here because the direction of a pane is a property of its
 * language, not of the page: an Arabic result renders right to left while the
 * page around it stays left to right (ARCHITECTURE N7, built in M2).
 */
export type Language = {
  /** The code Google's v2 API expects as `source` or `target`. */
  readonly code: string;
  /** The name shown in the picker, in English. */
  readonly name: string;
  /** Whether text in this language reads right to left. */
  readonly rtl?: true;
};

export const LANGUAGES: readonly Language[] = [
  { code: "ar", name: "Arabic", rtl: true },
  { code: "bn", name: "Bengali" },
  { code: "zh-CN", name: "Chinese (Simplified)" },
  { code: "zh-TW", name: "Chinese (Traditional)" },
  { code: "nl", name: "Dutch" },
  { code: "en", name: "English" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
  { code: "el", name: "Greek" },
  { code: "he", name: "Hebrew", rtl: true },
  { code: "hi", name: "Hindi" },
  { code: "id", name: "Indonesian" },
  { code: "it", name: "Italian" },
  { code: "ja", name: "Japanese" },
  { code: "ko", name: "Korean" },
  { code: "fa", name: "Persian", rtl: true },
  { code: "pl", name: "Polish" },
  { code: "pt", name: "Portuguese" },
  { code: "ru", name: "Russian" },
  { code: "es", name: "Spanish" },
  { code: "sv", name: "Swedish" },
  { code: "th", name: "Thai" },
  { code: "tr", name: "Turkish" },
  { code: "uk", name: "Ukrainian" },
  { code: "ur", name: "Urdu", rtl: true },
  { code: "vi", name: "Vietnamese" },
];

/**
 * The value the source picker uses to mean "work it out from the text". It is
 * not a language, so it is only ever valid as a source.
 */
export const AUTO = "auto" as const;

const BY_CODE = new Map(LANGUAGES.map((language) => [language.code, language]));

export const isLanguageCode = (code: string): boolean => BY_CODE.has(code);

/**
 * Narrows "a language code the provider used" to "a language this app offers",
 * which are **not the same set**.
 *
 * Google detects languages this app does not list, and reports some it does
 * under codes it does not use — Hebrew comes back as the legacy `iw` rather
 * than `he`. A detected code is therefore a label, safe to show, and not
 * automatically something that can be sent back as a `target`: the endpoint
 * rejects an unknown one, and anything that persisted it would store a
 * preference that fails to load next visit.
 */
export const asSupportedLanguage = (
  code: string | undefined,
): string | undefined =>
  code !== undefined && BY_CODE.has(code) ? code : undefined;

export const languageName = (code: string): string =>
  BY_CODE.get(code)?.name ?? code;

const isRtl = (code: string): boolean => BY_CODE.get(code)?.rtl === true;

/**
 * The text direction of a pane showing this language. `auto` resolves to `ltr`,
 * which is correct by construction rather than by accident: it is a mode, not a
 * language, so it is not in the table and has no direction of its own.
 */
export const textDirection = (code: string): "ltr" | "rtl" =>
  isRtl(code) ? "rtl" : "ltr";

export const DEFAULT_SOURCE = AUTO;
export const DEFAULT_TARGET = "es";

/** The per-request character cap (ARCHITECTURE §1.3, N4). */
export const MAX_CHARACTERS = 500;
