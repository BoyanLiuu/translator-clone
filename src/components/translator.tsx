"use client";

import { useState } from "react";

import { LanguagePicker } from "@/components/language-picker";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  AUTO,
  DEFAULT_SOURCE,
  DEFAULT_TARGET,
  isRtl,
  languageName,
} from "@/lib/languages";
import {
  type FailureCode,
  failureMessage,
} from "@/lib/translate/failure-message";
import {
  TranslateRequestFailed,
  postTranslate,
} from "@/lib/translate/post-translate";

/**
 * The two panes, the two pickers and, for M0 only, a Translate button.
 *
 * **M1 deletes the button.** This component's job in M0 is to prove the whole
 * path end to end — browser to Route Handler to provider and back — with the
 * simplest possible trigger, so that M1 can change *when* a request is sent
 * without also being the first thing to send one. Nothing here manages
 * cancellation, caching or retries; that is M1's work and TanStack Query's
 * (ARCHITECTURE §6.1), which is why the fetch is a bare call and not a
 * hand-rolled version of what the library will own.
 */

/**
 * What was asked for, as one comparable value.
 *
 * It is the same tuple that becomes TanStack Query's key in M1 — `['translate',
 * text, from, to]` — and it is here for the same reason: **a result is only
 * shown while it still belongs to what is on screen.** Without it the pane
 * heading changes with the target language while the body keeps the previous
 * language's translation, which is a confidently wrong answer rather than a
 * missing one.
 *
 * `\u0000` cannot appear in a language code or in text a textarea produces, so
 * no two different requests can collide on one key.
 */
const requestKey = (text: string, from: string, to: string) =>
  `${text}\u0000${from}\u0000${to}`;

type Settled = {
  /** The request this answer belongs to. */
  key: string;
  result?: { text: string; detectedFrom?: string };
  failure?: FailureCode;
};

export const Translator = () => {
  const [input, setInput] = useState("");
  // M2 replaces both defaults with the pair read from `localStorage` on this
  // component's first render, which is the whole reason it is browser-only.
  const [from, setFrom] = useState<string>(DEFAULT_SOURCE);
  const [to, setTo] = useState<string>(DEFAULT_TARGET);
  const [settled, setSettled] = useState<Settled | null>(null);
  const [pending, setPending] = useState(false);

  const currentKey = requestKey(input, from, to);
  // Derived during render rather than cleared by an effect: editing the text or
  // changing a language makes the old answer stale in the same tick, with no
  // frame in between where the screen contradicts itself.
  const shown = settled?.key === currentKey ? settled : null;

  const onTranslate = async () => {
    const key = currentKey;
    setPending(true);
    try {
      setSettled({
        key,
        result: await postTranslate({ text: input, from, to }),
      });
    } catch (failure) {
      setSettled({
        key,
        failure:
          failure instanceof TranslateRequestFailed ? failure.code : "service",
      });
    } finally {
      setPending(false);
    }
  };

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
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-medium text-muted-foreground">
            {languageName(to)}
          </p>
          <div
            className="min-h-40 rounded-md border border-input bg-muted/40 p-3 text-sm"
            dir={isRtl(to) ? "rtl" : "ltr"}
          >
            {shown?.failure ? (
              <p className="text-destructive">
                {failureMessage(shown.failure)}
              </p>
            ) : (
              <p className="whitespace-pre-wrap">{shown?.result?.text ?? ""}</p>
            )}
            {shown?.result?.detectedFrom ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Detected: {languageName(shown.result.detectedFrom)}
              </p>
            ) : null}
          </div>
        </div>
      </div>

      <div>
        <Button
          onClick={onTranslate}
          disabled={pending || input.trim().length === 0}
        >
          {pending ? "Translating…" : "Translate"}
        </Button>
      </div>
    </div>
  );
};
