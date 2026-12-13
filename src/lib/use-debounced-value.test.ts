import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useDebouncedValue } from "@/lib/use-debounced-value";

/**
 * When the app is allowed to ask.
 *
 * Fake timers rather than real waiting: the behaviour under test is entirely
 * about *which* moment a value becomes settled, and a test that sleeps 400 ms
 * to find out is both slow and unable to assert what happened at 399.
 *
 * **Every re-render and every clock advance is its own `act`, and that is not
 * stylistic.** React flushes effects when an `act` scope exits, so advancing
 * the clock in the same `act` as the re-render that schedules the timer
 * advances it *before* the timer exists — and the test then measures the
 * previous keystroke's timer. The same trap makes a composition appear not to
 * cancel anything: `setComposing(true)` has not been committed yet, so the
 * effect cleanup that clears the pending timer has not run.
 */
const DELAY = 400;

const enterEvent = (isComposing = false) =>
  ({
    key: "Enter",
    nativeEvent: { isComposing },
  }) as unknown as Parameters<
    ReturnType<typeof useDebouncedValue>["handlers"]["onKeyDown"]
  >[0];

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useDebouncedValue", () => {
  it("turns a burst of keystrokes into one value", () => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebouncedValue(value, DELAY),
      { initialProps: { value: "" } },
    );

    const seen = new Set<string>([result.current.value]);

    // Typing "hello" one character at a time, 50 ms apart — eight times faster
    // than the debounce, which is an ordinary typing speed.
    for (const value of ["h", "he", "hel", "hell", "hello"]) {
      act(() => rerender({ value }));
      act(() => vi.advanceTimersByTime(50));
      seen.add(result.current.value);
    }

    // Still nothing one millisecond before the delay elapses: a timer that
    // restarts on every keystroke is the whole mechanism, and an off-by-one
    // here means five requests instead of one. The last iteration already
    // advanced 50 of the 400 ms.
    act(() => vi.advanceTimersByTime(DELAY - 51));
    expect(result.current.value).toBe("");

    act(() => vi.advanceTimersByTime(1));
    expect(result.current.value).toBe("hello");

    seen.add(result.current.value);
    // The empty start and the finished word, and nothing in between. Every
    // other member of this set would have been a request for a prefix of a
    // word, carrying the whole text each time.
    expect([...seen]).toEqual(["", "hello"]);
  });

  it("emits nothing between compositionstart and compositionend", () => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebouncedValue(value, DELAY),
      { initialProps: { value: "" } },
    );

    act(() => result.current.handlers.onCompositionStart());

    // A Japanese IME fires `input` for each keystroke of a word that is not a
    // word yet: "に" then "にほ" then "にほん". A plain debounce translates
    // every one of them.
    for (const value of ["に", "にほ", "にほん"]) {
      act(() => rerender({ value }));
      act(() => vi.advanceTimersByTime(DELAY * 2));
      expect(result.current.value).toBe("");
    }

    act(() => result.current.handlers.onCompositionEnd());
    act(() => vi.advanceTimersByTime(DELAY));

    expect(result.current.value).toBe("にほん");
  });

  it("cancels a timer that was already pending when a composition starts", () => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebouncedValue(value, DELAY),
      { initialProps: { value: "" } },
    );

    act(() => rerender({ value: "に" }));
    act(() => vi.advanceTimersByTime(DELAY - 10));

    // The timer from that keystroke is 10 ms from firing when the composition
    // starts. This is why `composing` is state in the effect's dependencies
    // rather than a ref: the cleanup has to run and clear it, or the half-word
    // is translated anyway.
    act(() => result.current.handlers.onCompositionStart());
    act(() => vi.advanceTimersByTime(1000));

    expect(result.current.value).toBe("");
  });

  it("flushes immediately on blur", () => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebouncedValue(value, DELAY),
      { initialProps: { value: "" } },
    );

    act(() => {
      rerender({ value: "hello" });
    });
    act(() => {
      result.current.handlers.onBlur();
    });

    // No timer advanced. Waiting out the debounce after the user has visibly
    // finished is the thing the flush exists to avoid.
    expect(result.current.value).toBe("hello");
  });

  it("flushes immediately on Enter", () => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebouncedValue(value, DELAY),
      { initialProps: { value: "" } },
    );

    act(() => {
      rerender({ value: "hello" });
    });
    act(() => {
      result.current.handlers.onKeyDown(enterEvent());
    });

    expect(result.current.value).toBe("hello");
  });

  it("does not flush on blur during a composition", () => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebouncedValue(value, DELAY),
      { initialProps: { value: "" } },
    );

    act(() => result.current.handlers.onCompositionStart());
    act(() => rerender({ value: "にほ" }));
    act(() => result.current.handlers.onBlur());

    // Leaving the box with an IME candidate still open is not a finished
    // thought. Flushing here would send the half-formed word while the UI still
    // says it is waiting for the word to finish — the hook's third rule
    // defeated by its own second one.
    expect(result.current.value).toBe("");
  });

  it("does not flush on an Enter that commits an IME candidate", () => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebouncedValue(value, DELAY),
      { initialProps: { value: "" } },
    );

    act(() => {
      result.current.handlers.onCompositionStart();
      rerender({ value: "にほん" });
    });
    act(() => {
      result.current.handlers.onKeyDown(enterEvent(true));
    });

    // Enter inside a composition is how the candidate list is confirmed, not
    // how a sentence is finished. Flushing on it asks for whichever reading
    // happened to be highlighted.
    expect(result.current.value).toBe("");
  });
});
