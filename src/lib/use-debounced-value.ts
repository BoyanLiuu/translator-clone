"use client";

import { type KeyboardEvent, useEffect, useState } from "react";

/**
 * When to ask, which is the only part of the input path TanStack Query does not
 * own (ARCHITECTURE §6.1). It has no debounce, so this is hand-written — and it
 * needs behaviour a generic debounce does not have.
 *
 * Three rules, each paying for itself:
 *
 * 1. **Trailing edge at `delayMs`.** A request per keystroke is forty requests
 *    for a sentence, and each one carries the whole text.
 * 2. **Flush on blur and on Enter.** The delay is only tolerable because you
 *    never wait it out once you have finished: the moment you leave the box or
 *    press Enter, the current text is asked for immediately.
 * 3. **Nothing emits during an IME composition.** Typing Japanese, Chinese or
 *    Korean fires `input` on every keystroke of a word that is not a word yet,
 *    so a plain debounce translates half-formed syllables and spends quota on
 *    them. This is the most commonly missed detail in a translation UI.
 *
 * The composition rule is why this returns handlers to spread onto the input
 * rather than just a value: composition state lives on DOM events, and nothing
 * about the value itself reveals that it is mid-word.
 */
export type DebouncedValue = {
  /** The settled text — what the query key is built from. */
  value: string;
  /** True between `compositionstart` and `compositionend`. */
  composing: boolean;
  /** Spread onto the text input. */
  handlers: {
    onBlur: () => void;
    onKeyDown: (event: KeyboardEvent) => void;
    onCompositionStart: () => void;
    onCompositionEnd: () => void;
  };
};

export const useDebouncedValue = (
  value: string,
  delayMs: number,
  /**
   * Called when the value is flushed rather than debounced — on blur, or on
   * Enter outside a composition. **A flush is the customer saying they are
   * done with this text**, which is exactly the signal history needs: it
   * records commits, never the results of pauses in the middle of a sentence.
   * The hook already knows when a flush happens and under which conditions it
   * must not, so reporting it here keeps that judgement in one place instead of
   * duplicating the Enter and composition rules at the call site.
   */
  { onFlush }: { onFlush?: () => void } = {},
): DebouncedValue => {
  const [settled, setSettled] = useState(value);
  const [composing, setComposing] = useState(false);

  useEffect(() => {
    // `composing` is state, not a ref, on purpose. It is in this effect's
    // dependencies so that *starting* a composition runs the cleanup below and
    // clears a timer that was already pending — a ref would leave that timer to
    // fire mid-word. Ending one re-runs the effect and schedules from the text
    // as committed.
    if (composing) return;

    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs, composing]);

  return {
    value: settled,
    composing,
    handlers: {
      onBlur: () => {
        // **A blur mid-composition is not a finished thought either.** Leaving
        // the box while an IME candidate is still open would otherwise flush
        // the half-formed word that rule 3 exists to protect — the badge would
        // read "waiting for the word to finish" while the request was already
        // sent. The browser fires `compositionend` when focus leaves, and the
        // debounce then schedules from the committed text, so nothing is lost
        // by refusing here.
        if (composing) return;
        setSettled(value);
        onFlush?.();
      },
      onKeyDown: (event) => {
        if (event.key !== "Enter") return;
        // **Enter during a composition is not Enter.** It commits the IME's
        // highlighted candidate, so flushing on it asks for a half-finished
        // word — and does so at the exact moment the user is choosing between
        // readings. `isComposing` on the native event is the canonical check;
        // our own flag covers the handler being called directly.
        if (composing || event.nativeEvent.isComposing) return;
        setSettled(value);
        onFlush?.();
      },
      onCompositionStart: () => setComposing(true),
      onCompositionEnd: () => setComposing(false),
    },
  };
};
