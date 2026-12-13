/**
 * The "powered by Google Translate" badge.
 *
 * **This is a licence term, not a design choice.** Google's Cloud Translation
 * attribution requirements say the graphic must appear next to any translation
 * result, must link to `translate.google.com`, and must be their artwork rather
 * than a redrawn version — which is why `public/google-translate-attribution.svg`
 * is the full-colour badge copied byte for byte out of their attribution kit
 * (`google-translate-attribution.zip`, the `svg/Imported Layers + powered by`
 * file). The same terms are why this app is not called anything with Google's
 * name in it.
 *
 * It renders beside the result from M2, before Google is wired in at all, so
 * that the first real translation is never served without it.
 *
 * A plain `<img>` rather than `next/image`: the file is a fixed 176×16 vector
 * that needs no resizing, no format negotiation and no optimizer in front of
 * it.
 */
export const Attribution = () => (
  <a
    href="https://translate.google.com"
    target="_blank"
    rel="noreferrer"
    className="inline-flex shrink-0"
  >
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img
      src="/google-translate-attribution.svg"
      alt="Powered by Google Translate"
      width={176}
      height={16}
    />
  </a>
);

/**
 * The disclaimer Google's terms require to be "available on your site" when
 * unmodified Translation API results are displayed. Kept beside the badge so
 * the two obligations live in one file.
 */
export const TRANSLATION_DISCLAIMER =
  "THIS SERVICE MAY CONTAIN TRANSLATIONS POWERED BY GOOGLE.";
