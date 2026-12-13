import { QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";

import { getDb, resetConnectionForTests } from "@/lib/db";
import { type CommittedTranslation, readHistory } from "@/lib/history";
import { createQueryClient } from "@/lib/query-client";
import { useTranslationHistory } from "@/lib/use-translation-history";

/**
 * The one rule this hook exists to keep: **history holds commits, never the
 * results of pauses.**
 *
 * Driven through the hook rather than the whole component, because the
 * interesting cases are about the gap between committing and the answer
 * arriving — a sequence that is three props here and a page of orchestration
 * in a component test.
 */
type Props = {
  current: { text: string; from: string; to: string };
  translation: CommittedTranslation | undefined;
};

const renderHarness = (initial: Props) => {
  const commits: ((c: { text: string; from: string; to: string }) => void)[] =
    [];

  const toggles: (() => Promise<void>)[] = [];

  const Harness = ({ current, translation }: Props) => {
    const { commit, toggleSaved } = useTranslationHistory({
      current,
      translation,
    });
    commits.push(commit);
    toggles.push(toggleSaved);
    return null;
  };

  const client = createQueryClient();
  const view = render(
    <QueryClientProvider client={client}>
      <Harness {...initial} />
    </QueryClientProvider>,
  );

  return {
    /** Calls the latest `commit` the hook handed out. */
    commit: (text: string, from = "en", to = "es") =>
      commits.at(-1)!({ text, from, to }),
    toggleSaved: () => toggles.at(-1)!(),
    update: (props: Props) =>
      view.rerender(
        <QueryClientProvider client={client}>
          <Harness {...props} />
        </QueryClientProvider>,
      ),
  };
};

const settled = (text: string, result: string): CommittedTranslation => ({
  text,
  result,
  from: "en",
  to: "es",
});

const typing = (text: string) => ({ text, from: "en", to: "es" });

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  resetConnectionForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
  // Sonner's toasts live in a module-level store and outlive unmounting.
  toast.dismiss();
});

describe("useTranslationHistory", () => {
  it("records a commit whose translation is already on screen", async () => {
    const harness = renderHarness({
      current: typing("hello"),
      translation: settled("hello", "hola"),
    });

    harness.commit("hello");

    await waitFor(async () =>
      expect(await readHistory()).toMatchObject([{ text: "hello" }]),
    );
  });

  it("records a commit made before its translation arrived", async () => {
    const harness = renderHarness({
      current: typing("hello"),
      translation: undefined,
    });

    // Blur while the request is still in flight. Recording whatever was on
    // screen would store the previous phrase's translation under this phrase's
    // text; recording nothing would lose the entry.
    harness.commit("hello");
    await expect(readHistory()).resolves.toEqual([]);

    harness.update({
      current: typing("hello"),
      translation: settled("hello", "hola"),
    });

    await waitFor(async () =>
      expect(await readHistory()).toMatchObject([
        { text: "hello", result: "hola" },
      ]),
    );
  });

  it("forgets a commit the customer typed away from, and does not record a later pause", async () => {
    const harness = renderHarness({
      current: typing("hello"),
      translation: undefined,
    });

    // Committed, then abandoned before the answer came back.
    harness.commit("hello");
    harness.update({ current: typing("hello world"), translation: undefined });

    // The customer now deletes back to "hello" and simply *pauses* — no blur,
    // no Enter, no copy, no star. Translation runs on every pause, so this
    // answer settles.
    harness.update({
      current: typing("hello"),
      translation: settled("hello", "hola"),
    });

    // **Nothing may be recorded.** With the abandoned id still waiting, this
    // pause is mistaken for the earlier commit — which turns the hook's rule
    // inside out, and does it most often for exactly the half-finished phrases
    // the rule exists to keep out.
    await new Promise((done) => setTimeout(done, 50));
    await expect(readHistory()).resolves.toEqual([]);
  });

  it("reports a failed star instead of leaving an unhandled rejection", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const harness = renderHarness({
      current: typing("hello"),
      translation: settled("hello", "hola"),
    });

    const db = await getDb();
    vi.spyOn(db, "put").mockRejectedValue(
      new DOMException("quota exceeded", "QuotaExceededError"),
    );

    // Called as `void toggleSaved()` from a click handler, so anything it
    // rethrows is an unhandled rejection the customer never sees — and because
    // starring does two writes, the second can fail after the first landed.
    await expect(harness.toggleSaved()).resolves.toBeUndefined();
    await expect(readHistory()).resolves.toEqual([]);
  });

  it("ignores a commit of empty text", async () => {
    const harness = renderHarness({
      current: typing(""),
      translation: undefined,
    });

    // Blurring an empty box is the most common blur there is.
    harness.commit("");
    harness.update({ current: typing(""), translation: undefined });

    await new Promise((done) => setTimeout(done, 50));
    await expect(readHistory()).resolves.toEqual([]);
  });
});
