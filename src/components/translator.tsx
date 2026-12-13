"use client";

import { useState } from "react";

import { LanguagePicker } from "@/components/language-picker";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  AUTO,
  DEFAULT_SOURCE,
  DEFAULT_TARGET,
  MAX_CHARACTERS,
  isRtl,
  languageName,
} from "@/lib/languages";
import {
  type FailureCode,
  failureMessage,
} from "@/lib/translate/failure-message";
import { TranslateRequestFailed } from "@/lib/translate/post-translate";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { useTranslation } from "@/lib/use-translation";

/**
 * The two panes and the language bar. Translation happens as you type: there is
 * no Translate button, and M0's one is gone.
 *
 * The component holds no results and no request state. `useDebouncedValue`
 * decides *when* to ask and `useTranslation` owns the answer, which leaves this
 * file with one job that is genuinely its own: **deciding what the pane is
 * allowed to say about an answer that may no longer match the question.**
 */

/** ARCHITECTURE N2: 400 ms plus the request, inside one second of the pause. */
const DEBOUNCE_MS = 400;

export const Translator = () => {
  const [input, setInput] = useState("");
  // M2 replaces both defaults with the pair read from `localStorage` on this
  // component's first render, which is the whole reason it is browser-only.
  const [from, setFrom] = useState<string>(DEFAULT_SOURCE);
  const [to, setTo] = useState<string>(DEFAULT_TARGET);

  const debounced = useDebouncedValue(input, DEBOUNCE_MS);
  const query = useTranslation({ text: debounced.value, from, to });

  const hasText = input.trim().length > 0;
  /**
   * Over the cap, nothing is asked for at all (`useTranslation` refuses), so
   * the pane has to say why itself — otherwise it sits on the last translation
   * marked "Translating…" and never resolves. M4 adds the character counter
   * that makes this visible before the customer reaches it.
   */
  const overCap = input.trim().length > MAX_CHARACTERS;

  const failure: FailureCode | null = overCap
    ? "too-long"
    : query.error
      ? query.error instanceof TranslateRequestFailed
        ? query.error.code
        : "service"
      : null;

  /**
   * The answer on screen is not the answer to what is on screen. Either the
   * debounce has not caught up with the typing, or TanStack Query is holding
   * the previous key's data while the current key loads. Both are deliberate —
   * the pane keeps the last translation instead of flickering to empty — and
   * **both are only honest while this is shown.**
   */
  const provisional =
    !failure &&
    (query.isPlaceholderData ||
      query.isFetching ||
      debounced.value.trim() !== input.trim());

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-4">
        <LanguagePicker
          label="Translate from"
          value={from}
          onChange={setFrom}
          allowAuto
        />
        <LanguagePicker label="Translate to" value={to} onChange={setTo} />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="source-text"
            className="text-xs font-medium text-muted-foreground"
          >
            Your text
          </label>
          <Textarea
            id="source-text"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Type something to translate"
            className="min-h-40 resize-none"
            // Per pane, from the pane's own language — never on the document,
            // which would flip the whole page (ARCHITECTURE N7).
            dir={from !== AUTO && isRtl(from) ? "rtl" : "ltr"}
            {...debounced.handlers}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex min-h-5 items-center gap-2">
            <p className="text-xs font-medium text-muted-foreground">
              {languageName(to)}
            </p>
            {hasText && debounced.composing ? (
              <Badge variant="outline">Waiting for the word to finish</Badge>
            ) : null}
            {hasText && !debounced.composing && provisional ? (
              <Badge variant="secondary">Translating…</Badge>
            ) : null}
          </div>

          <div
            className="min-h-40 rounded-md border border-input bg-muted/40 p-3 text-sm"
            dir={isRtl(to) ? "rtl" : "ltr"}
            aria-busy={hasText && provisional}
          >
            {!hasText ? (
              // An empty box is not an error and not a stale translation. Said
              // before the other branches, because `keepPreviousData` would
              // otherwise leave the last result on screen next to an empty
              // input (ARCHITECTURE §6.5).
              <p className="text-muted-foreground">
                Translation will appear here.
              </p>
            ) : failure ? (
              <p className="text-destructive">{failureMessage(failure)}</p>
            ) : (
              <p
                className={`whitespace-pre-wrap ${provisional ? "opacity-50" : ""}`}
              >
                {query.data?.text ?? ""}
              </p>
            )}
            {/*
              Two guards, each for its own stale state. `from === AUTO` because
              a detected language is only an answer to "work it out from the
              text" — with the source explicitly set, `keepPreviousData` would
              otherwise keep naming the language detected for the *previous*
              key, which describes a question nobody asked. And `provisional`
              dims it with the text above it, because a line left at full
              strength beside dimmed text reads as the one part still current.
            */}
            {hasText &&
            !failure &&
            from === AUTO &&
            query.data?.detectedFrom ? (
              <p
                className={`mt-2 text-xs text-muted-foreground ${provisional ? "opacity-50" : ""}`}
              >
                Detected: {languageName(query.data.detectedFrom)}
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};
