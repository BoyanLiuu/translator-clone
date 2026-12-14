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
import { useOnline } from "@/lib/use-online";
import { useTranslation } from "@/lib/use-translation";
import { useTranslationHistory } from "@/lib/use-translation-history";

/**
 * The two panes and the language bar; translation happens as you type. The
 * hooks own when to ask and what the answer is, which leaves this file one job:
 * what the pane may say about an answer that might not match the question.
 */

/** ARCHITECTURE N2: 400 ms plus the request, inside one second of the pause. */
const DEBOUNCE_MS = 400;

/**
 * The failure to report, in precedence order. Over-cap and offline win because
 * no request went out, so any error left in the query belongs to older text —
 * and every code keeps its own sentence, which is why there are five.
 */
const failureFor = ({
  overCap,
  waitingForNetwork,
  error,
}: {
  overCap: boolean;
  waitingForNetwork: boolean;
  error: unknown;
}): FailureCode | null => {
  if (overCap) return "too-long";
  if (waitingForNetwork) return "offline";
  if (!error) return null;
  return error instanceof TranslateRequestFailed ? error.code : "service";
};

export const Translator = () => {
  const [input, setInput] = useState("");
  const textarea = useRef<HTMLTextAreaElement>(null);
  // Read once, on the first render. `localStorage` being synchronous is the
  // one reason this whole component is browser-only: the pickers show the
  // customer's own pair with no flash of the defaults (ARCHITECTURE §5).
  const [stored] = useState(loadPrefs);
  const [from, setFrom] = useState(stored.lastFrom);
  const [to, setTo] = useState(stored.lastTo);
  const [recent, setRecent] = useState(stored.recentLanguages);
  const [panel, setPanel] = useState<"history" | "saved" | null>(null);

  const debounced = useDebouncedValue(input, DEBOUNCE_MS, {
    // A flush is "I am done with this text", which is what history records —
    // never a mid-sentence pause. `commit` is declared below; the forward
    // reference is safe because this only runs from a DOM event.
    onFlush: () => commit({ text: input.trim(), from, to }),
  });
  const query = useTranslation({ text: debounced.value, from, to });
  const online = useOnline();

  const trimmed = input.trim();
  const hasText = trimmed.length > 0;
  const overCap = trimmed.length > MAX_CHARACTERS;

  // `paused` means this query wanted the network and there is none — a better
  // signal than `navigator.onLine`, which cannot tell a waiting translation
  // from a cached one that needs nothing.
  const failure = failureFor({
    overCap,
    waitingForNetwork: query.fetchStatus === "paused",
    error: query.error,
  });

  // The answer shown is not the answer to what is on screen: the debounce is
  // behind, or `keepPreviousData` is holding the last one. Both are deliberate,
  // and both are only honest while this is displayed.
  const provisional =
    !failure &&
    (query.isPlaceholderData ||
      query.isFetching ||
      debounced.value.trim() !== trimmed);

  /** Only ever the answer to the question currently on screen. */
  const settled = hasText && !failure && !provisional ? query.data : undefined;

  // Offline, a result can only have come from the cache — the difference
  // between "this is current" and "this is what we had" (ARCHITECTURE §6.5).
  const fromCache = !online && settled !== undefined;

  // Google answers with an empty string for punctuation and for text it has
  // nothing to do with. An empty pane is indistinguishable from a broken one.
  const emptyResult = settled !== undefined && settled.text.trim() === "";

  // The settled answer only when there is something in it. Everything that
  // *acts* on a translation reads this: `settled.text` is truthy for a
  // whitespace answer, so Copy, the star and history would all take the blank.
  const usable = emptyResult ? undefined : settled;

  /** Dims whatever is only provisionally true, in one place. */
  const dim = provisional ? "opacity-50" : "";

  // What the pane shows, in precedence order. A function rather than a
  // four-deep nested ternary; called rather than rendered, so it is not a
  // component defined inside a component and nothing can remount.
  const resultBody = () => {
    // An empty box is not an error and not a stale translation. Checked before
    // the other branches, because `keepPreviousData` would otherwise leave the
    // last result on screen next to an empty input (ARCHITECTURE §6.5).
    if (!hasText) {
      return (
        <p className="text-muted-foreground">Translation will appear here.</p>
      );
    }

    if (failure) {
      return <p className="text-destructive">{failureMessage(failure)}</p>;
    }

    if (emptyResult) {
      return (
        <p className="text-muted-foreground">
          Nothing came back for that — there may be nothing to translate.
        </p>
      );
    }

    return (
      <p className={`whitespace-pre-wrap ${dim}`}>{query.data?.text ?? ""}</p>
    );
  };

  // What a screen reader is told — empty while a translation is in flight, so
  // nothing is announced until something has settled.
  const announcement = (() => {
    if (!hasText) return "";
    if (failure) return failureMessage(failure);
    if (emptyResult) return "No translation came back.";
    if (usable === undefined) return "";
    // `fromCache` is otherwise visual only — the badge sits outside this
    // region — so the one distinction it exists to draw would not reach
    // anybody using a screen reader.
    const language = fromCache
      ? `${languageName(to)}, cached`
      : languageName(to);
    return `${language}: ${usable.text}`;
  })();

  const { commit, isSaved, storageUnavailable, toggleSaved } =
    useTranslationHistory({
      current: { text: trimmed, from, to },
      translation: usable
        ? {
            text: trimmed,
            result: usable.text,
            from,
            to,
            detectedFrom: usable.detectedFrom,
          }
        : undefined,
    });

  // Set when the panel closes because an entry was re-run, so focus lands in
  // the box the customer is about to edit.
  const closingToRerun = useRef(false);

  /** Puts a kept translation back into the translator. */
  const rerun = (entry: ListEntry) => {
    applyLanguages({ from: entry.from, to: entry.to });
    setInput(entry.text);
    closingToRerun.current = true;
    setPanel(null);
  };

  // Radix restores focus on unmount, after the close animation, overwriting
  // any `focus()` from `rerun` — and with no `SheetTrigger` to restore to it
  // lands on `<body>`. Any other close keeps Radix's behaviour.
  const returnFocus = (event: Event) => {
    if (!closingToRerun.current) return;
    closingToRerun.current = false;
    event.preventDefault();
    textarea.current?.focus();
  };

  // Writes the pair through as it changes, moving only the code that actually
  // changed to the front of the recent list — re-ranking the other one would
  // push the just-picked language down.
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

  // Copies what the pane is showing. `keepPreviousData` leaves the old answer
  // in `query.data` after a clear or a failure, so copying from there puts text
  // on the clipboard that is nowhere on screen, and claims success.
  const copy = async () => {
    if (!usable?.text) return;

    // `navigator.clipboard` is absent outside a secure context, and its write
    // can be refused even inside one. Either way the customer is told, rather
    // than being shown a success message for something that did not happen.
    try {
      await navigator.clipboard.writeText(usable.text);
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
    <div className="flex flex-col gap-3 md:gap-4">
      {/* One row even on a phone: stacked, the pickers cost ~60 px the
          translation needs to stay above the keyboard. Grid is mobile-only —
          on a wide screen `1fr auto 1fr` strands the swap button mid-page. */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2 md:flex md:flex-wrap">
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
          detectedFrom={usable?.detectedFrom}
          result={usable?.text}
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

      <div className="grid gap-3 md:grid-cols-2 md:gap-4">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <label
              htmlFor="source-text"
              className="text-xs font-medium text-muted-foreground"
            >
              Your text
            </label>
            {/* The limit made visible before it is reached. On the label's
                row because a line of its own is a line of the translation a
                phone cannot show. */}
            {/* Described by the box, not announced on its own: its own
                `aria-live` fired alongside the result region's `too-long`
                message, saying the same thing twice in two wordings. */}
            <p
              id="character-count"
              className={`text-xs ${
                overCap ? "text-destructive" : "text-muted-foreground"
              }`}
            >
              {trimmed.length} / {MAX_CHARACTERS}
            </p>
          </div>
          <div className="relative">
            <Textarea
              id="source-text"
              ref={textarea}
              aria-describedby="character-count"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Type something to translate"
              className="min-h-20 resize-none pe-10 md:min-h-40"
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
                  // The button unmounts itself, so without this the focus it
                  // held falls to `<body>` and the next Tab starts from the
                  // top of the page.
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
            <p
              id="result-language"
              className="text-xs font-medium text-muted-foreground"
            >
              {languageName(to)}
            </p>
            {hasText && debounced.composing ? (
              <Badge variant="outline">Waiting for the word to finish</Badge>
            ) : null}
            {hasText && !debounced.composing && provisional ? (
              <Badge variant="secondary">Translating…</Badge>
            ) : null}
            {fromCache ? <Badge variant="secondary">Cached</Badge> : null}
          </div>

          <div
            // A labelled region, so a screen reader can reach the translation
            // as a landmark instead of having to find it among the controls.
            role="region"
            aria-labelledby="result-language"
            className="relative min-h-24 rounded-md border border-input bg-muted/40 p-3 text-sm md:min-h-40"
            dir={textDirection(to)}
            aria-busy={hasText && provisional}
          >
            {resultBody()}
            {/* Two guards, each for its own stale state: a detected language
                only answers `auto`, and `keepPreviousData` would keep naming
                the previous key's. `dim` keeps it with the text above it. */}
            {hasText &&
            !failure &&
            from === AUTO &&
            query.data?.detectedFrom ? (
              <p className={`mt-2 text-xs text-muted-foreground ${dim}`}>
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
                disabled={!usable?.text || storageUnavailable}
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
                disabled={!usable?.text}
                onClick={copy}
              >
                <CopyIcon aria-hidden />
                Copy
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Buttons below the panes, each opening a panel over the page —
          Google Translate's layout, and why there are no `/history` and
          `/favorites` routes. */}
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

      {/* The announcement lives here, not on the pane: `aria-live` there
          fires on every keystroke's provisional data. Fed only `settled`, so
          it changes once per translation — failures included. */}
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>

      <p className="text-[11px] tracking-wide text-muted-foreground">
        {TRANSLATION_DISCLAIMER}
      </p>
    </div>
  );
};
