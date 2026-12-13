"use client";

import { ClockIcon, CopyIcon, StarIcon, XIcon } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { Attribution, TRANSLATION_DISCLAIMER } from "@/components/attribution";
import type { ListEntry } from "@/components/entry-list";
import { LanguagePicker } from "@/components/language-picker";
import { HistoryPanel, SavedPanel } from "@/components/side-panel";
import { SwapButton } from "@/components/swap-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  AUTO,
  MAX_CHARACTERS,
  languageName,
  textDirection,
} from "@/lib/languages";
import { loadPrefs, savePrefs, withRecentLanguage } from "@/lib/prefs";
import {
  type FailureCode,
  failureMessage,
} from "@/lib/translate/failure-message";
import { TranslateRequestFailed } from "@/lib/translate/post-translate";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { useTranslation } from "@/lib/use-translation";
import { useTranslationHistory } from "@/lib/use-translation-history";

/**
 * The two panes and the language bar. Translation happens as you type: there is
 * no Translate button.
 *
 * The component holds no results and no request state. `useDebouncedValue`
 * decides *when* to ask and `useTranslation` owns the answer, which leaves this
 * file with one job that is genuinely its own: **deciding what the pane is
 * allowed to say about an answer that may no longer match the question.**
 */

/** ARCHITECTURE N2: 400 ms plus the request, inside one second of the pause. */
const DEBOUNCE_MS = 400;

/**
 * Which failure the pane reports, in precedence order. Being over the cap wins
 * because no request was sent, so any error still in the query belongs to
 * earlier, shorter text.
 */
const failureFor = (overCap: boolean, error: unknown): FailureCode | null => {
  if (overCap) return "too-long";
  if (!error) return null;
  return error instanceof TranslateRequestFailed ? error.code : "service";
};

export const Translator = () => {
  const [input, setInput] = useState("");
  const textarea = useRef<HTMLTextAreaElement>(null);
  /**
   * Read once, during the first render, and never read again. This is the one
   * requirement that makes the whole translator browser-only: `localStorage` is
   * synchronous, so the pickers show the customer's own pair immediately rather
   * than rendering the defaults and correcting themselves after hydration
   * (ARCHITECTURE §5).
   */
  const [stored] = useState(loadPrefs);
  const [from, setFrom] = useState(stored.lastFrom);
  const [to, setTo] = useState(stored.lastTo);
  const [recent, setRecent] = useState(stored.recentLanguages);
  const [panel, setPanel] = useState<"history" | "saved" | null>(null);

  const debounced = useDebouncedValue(input, DEBOUNCE_MS, {
    // A flush is the customer saying they are done with this text, which is
    // exactly what history records — never the result of a pause mid-sentence.
    //
    // `commit` is declared further down, after the query it depends on. The
    // forward reference is safe because this closure only ever runs from a DOM
    // event, long after the whole render has finished; the alternative is a ref
    // written during render, which is worse.
    onFlush: () => commit({ text: input.trim(), from, to }),
  });
  const query = useTranslation({ text: debounced.value, from, to });

  const trimmed = input.trim();
  const hasText = trimmed.length > 0;
  /**
   * Over the cap, nothing is asked for at all (`useTranslation` refuses), so
   * the pane has to say why itself — otherwise it sits on the last translation
   * marked "Translating…" and never resolves. M4 adds the character counter
   * that makes this visible before the customer reaches it.
   */
  const failure = failureFor(trimmed.length > MAX_CHARACTERS, query.error);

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
      debounced.value.trim() !== trimmed);

  /** Only ever the answer to the question currently on screen. */
  const settled = hasText && !failure && !provisional ? query.data : undefined;

  const { commit, isSaved, storageUnavailable, toggleSaved } =
    useTranslationHistory({
      current: { text: trimmed, from, to },
      translation: settled
        ? {
            text: trimmed,
            result: settled.text,
            from,
            to,
            detectedFrom: settled.detectedFrom,
          }
        : undefined,
    });

  /**
   * Set when the panel is closing because an entry was re-run, so that focus
   * ends up in the box the customer is about to edit rather than wherever the
   * sheet would have put it.
   */
  const closingToRerun = useRef(false);

  /** Puts a kept translation back into the translator. */
  const rerun = (entry: ListEntry) => {
    applyLanguages({ from: entry.from, to: entry.to });
    setInput(entry.text);
    closingToRerun.current = true;
    setPanel(null);
  };

  /**
   * Radix restores focus when the sheet unmounts, which is after the close
   * animation — so focusing the textarea inside `rerun` is overwritten, and
   * because these panels have no `SheetTrigger` to restore to, focus lands on
   * `<body>`. Closing any other way keeps Radix's own behaviour, which is what
   * a customer pressing Escape expects.
   */
  const returnFocus = (event: Event) => {
    if (!closingToRerun.current) return;
    closingToRerun.current = false;
    event.preventDefault();
    textarea.current?.focus();
  };

  /**
   * Writes the pair through to `localStorage` as it changes, and moves whatever
   * actually changed to the front of the recent list. Only the changed code
   * moves: re-ranking a language the customer did not just pick would push the
   * one they did pick down the list.
   */
  const applyLanguages = (next: { from: string; to: string }) => {
    let nextRecent = recent;
    if (next.from !== from)
      nextRecent = withRecentLanguage(nextRecent, next.from);
    if (next.to !== to) nextRecent = withRecentLanguage(nextRecent, next.to);

    setFrom(next.from);
    setTo(next.to);
    setRecent(nextRecent);
    savePrefs({
      lastFrom: next.from,
      lastTo: next.to,
      recentLanguages: nextRecent,
    });
  };

  /**
   * Copies **what the pane is showing**, which is `settled` and not
   * `query.data`. `keepPreviousData` means the old answer is still in
   * `query.data` after the input is cleared or a request fails, so copying from
   * there puts text on the clipboard that is nowhere on screen — and says
   * "Translation copied" while doing it. The customer finds out when they paste
   * it somewhere else.
   */
  const copy = async () => {
    if (!settled?.text) return;

    // `navigator.clipboard` is absent outside a secure context, and its write
    // can be refused even inside one. Either way the customer is told, rather
    // than being shown a success message for something that did not happen.
    try {
      await navigator.clipboard.writeText(settled.text);
      // Copying is a commit: the customer has taken this translation somewhere
      // else, which is as clear a signal that they are done with it as blur.
      commit({ text: trimmed, from, to });
      toast.success("Translation copied");
    } catch {
      toast.error(
        "Could not copy — your browser refused access to the clipboard",
      );
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-2">
        <LanguagePicker
          label="Translate from"
          value={from}
          onChange={(code) => applyLanguages({ from: code, to })}
          allowAuto
          recent={recent}
        />
        <SwapButton
          from={from}
          to={to}
          detectedFrom={settled?.detectedFrom}
          result={settled?.text}
          onSwap={({ from: nextFrom, to: nextTo, text }) => {
            applyLanguages({ from: nextFrom, to: nextTo });
            setInput(text);
          }}
        />
        <LanguagePicker
          label="Translate to"
          value={to}
          onChange={(code) => applyLanguages({ from, to: code })}
          recent={recent}
        />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="source-text"
            className="text-xs font-medium text-muted-foreground"
          >
            Your text
          </label>
          <div className="relative">
            <Textarea
              id="source-text"
              ref={textarea}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Type something to translate"
              className="min-h-40 resize-none pe-10"
              // Per pane, from the pane's own language — never on the document,
              // which would flip the whole page (ARCHITECTURE N7).
              dir={textDirection(from)}
              {...debounced.handlers}
            />
            {hasText ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Clear text"
                className="absolute end-1 top-1"
                onClick={() => {
                  setInput("");
                  // This button disappears the moment the text is gone, so
                  // without this the keyboard focus it was holding falls to
                  // `<body>` and the next Tab starts from the top of the page.
                  // Clearing is also almost always followed by typing again.
                  textarea.current?.focus();
                }}
              >
                <XIcon aria-hidden />
              </Button>
            ) : null}
          </div>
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
            className="relative min-h-40 rounded-md border border-input bg-muted/40 p-3 text-sm"
            dir={textDirection(to)}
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

          <div className="flex items-center justify-between gap-2">
            {/* Required beside every result, by Google's terms (Attribution). */}
            <Attribution />
            <div className="flex items-center">
              <Button
                variant="ghost"
                size="icon"
                aria-label={isSaved ? "Remove from saved" : "Save translation"}
                aria-pressed={isSaved}
                disabled={!settled?.text || storageUnavailable}
                onClick={() => void toggleSaved()}
              >
                <StarIcon
                  className={isSaved ? "fill-current" : undefined}
                  aria-hidden
                />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Copy translation"
                disabled={!settled?.text}
                onClick={copy}
              >
                <CopyIcon aria-hidden />
                Copy
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/*
        Round buttons below the panes, each opening a panel over the page —
        Google Translate's own layout, and the reason there are no `/history`
        and `/favorites` routes.
      */}
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => setPanel("history")}>
          <ClockIcon aria-hidden />
          History
        </Button>
        <Button variant="outline" size="sm" onClick={() => setPanel("saved")}>
          <StarIcon aria-hidden />
          Saved
        </Button>
      </div>

      <HistoryPanel
        open={panel === "history"}
        onOpenChange={(open) => setPanel(open ? "history" : null)}
        onRerun={rerun}
        onCloseAutoFocus={returnFocus}
      />
      <SavedPanel
        open={panel === "saved"}
        onOpenChange={(open) => setPanel(open ? "saved" : null)}
        onRerun={rerun}
        onCloseAutoFocus={returnFocus}
      />

      <p className="text-[11px] tracking-wide text-muted-foreground">
        {TRANSLATION_DISCLAIMER}
      </p>
    </div>
  );
};
