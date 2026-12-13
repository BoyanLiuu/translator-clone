import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Translator } from "@/components/translator";
import { MAX_CHARACTERS } from "@/lib/languages";
import { createQueryClient } from "@/lib/query-client";

/**
 * What the result pane is allowed to say.
 *
 * Every test here names a way the pane can be confidently *wrong* rather than
 * empty — which is the failure mode that matters, because a customer cannot
 * tell a stale translation from a fresh one. Since M1 the pane deliberately
 * *keeps* the previous answer while the next loads, so "wrong" and "right" are
 * now separated by a marker rather than by the text, and these tests are what
 * hold the marker in place.
 *
 * Real timers and the real 400 ms debounce: the timing itself is covered in
 * `use-debounced-value.test.ts`, and here it is only a thing to wait out.
 */
const DEBOUNCE_WAIT = { timeout: 2000 };

const renderTranslator = () =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <Translator />
    </QueryClientProvider>,
  );

const respondWith = (body: unknown, status = 200) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        }),
    ),
  );

/** A `fetch` the test answers by hand, to hold the pane in its loading state. */
const holdNextRequest = () => {
  let answer: ((translated: string) => void) | undefined;

  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          answer = (translated) =>
            resolve(
              new Response(JSON.stringify({ text: translated }), {
                status: 200,
                headers: { "content-type": "application/json" },
              }),
            );
        }),
    ),
  );

  return () => answer;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Translator", () => {
  it("translates as the user types, with no button to press", async () => {
    respondWith({ text: "[es] hello", detectedFrom: "en" });
    renderTranslator();

    await userEvent.type(screen.getByLabelText("Your text"), "hello");

    expect(
      screen.queryByRole("button", { name: /translate/i }),
    ).not.toBeInTheDocument();
    expect(
      await screen.findByText("[es] hello", {}, DEBOUNCE_WAIT),
    ).toBeInTheDocument();
    expect(screen.getByText(/Detected: English/)).toBeInTheDocument();
  });

  it("shows the prompt, not the last translation, once the text is cleared", async () => {
    respondWith({ text: "[es] hello" });
    renderTranslator();

    const user = userEvent.setup();
    const textarea = screen.getByLabelText("Your text");
    await user.type(textarea, "hello");
    await screen.findByText("[es] hello", {}, DEBOUNCE_WAIT);

    await user.clear(textarea);

    // `keepPreviousData` would otherwise leave the Spanish text sitting beside
    // an empty box, which reads as a translation of nothing.
    expect(screen.queryByText("[es] hello")).not.toBeInTheDocument();
    expect(
      screen.getByText(/Translation will appear here/),
    ).toBeInTheDocument();
  });

  it("marks the previous result as provisional while the next one loads", async () => {
    const pendingAnswer = holdNextRequest();
    renderTranslator();

    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Your text"), "hello");
    await waitFor(() => expect(pendingAnswer()).toBeDefined(), DEBOUNCE_WAIT);
    pendingAnswer()!("hola");
    await screen.findByText("hola");

    // Changing the target language makes a new key, and the Spanish answer is
    // held on screen while French loads. That is deliberate — the alternative
    // is a flicker to empty on every pause — but a kept answer beside a heading
    // that now says "French" is only honest while it is marked.
    await user.selectOptions(screen.getByLabelText("Translate to"), "fr");

    expect(await screen.findByText("Translating…")).toBeInTheDocument();
    expect(screen.getByText("hola")).toBeInTheDocument();

    pendingAnswer()!("bonjour");

    expect(await screen.findByText("bonjour")).toBeInTheDocument();
    expect(screen.queryByText("hola")).not.toBeInTheDocument();
    expect(screen.queryByText("Translating…")).not.toBeInTheDocument();
  });

  it("sends no request while an IME composition is in progress", async () => {
    respondWith({ text: "[es] にほん" });
    renderTranslator();

    const textarea = screen.getByLabelText("Your text");
    fireEvent.compositionStart(textarea);
    fireEvent.change(textarea, { target: { value: "にほ" } });

    // Longer than the debounce. A plain debounce would have fired by now, on a
    // word that is not a word yet.
    await new Promise((done) => setTimeout(done, 600));
    expect(fetch).not.toHaveBeenCalled();

    fireEvent.compositionEnd(textarea);

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1), DEBOUNCE_WAIT);
  });

  it("stops naming a detected language once the source is chosen", async () => {
    respondWith({ text: "[es] hello", detectedFrom: "en" });
    renderTranslator();

    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Your text"), "hello");
    await screen.findByText(/Detected: English/, {}, DEBOUNCE_WAIT);

    await user.selectOptions(screen.getByLabelText("Translate from"), "de");

    // A detected language only answers "work it out from the text". Beside a
    // source explicitly set to German it describes a question nobody asked —
    // and `keepPreviousData` keeps handing it over, because it belongs to the
    // previous key.
    await waitFor(() =>
      expect(screen.queryByText(/Detected: English/)).not.toBeInTheDocument(),
    );
  });

  it("says why, rather than hanging, when the text is over the cap", async () => {
    respondWith({ text: "ignored" });
    renderTranslator();

    const textarea = screen.getByLabelText("Your text");
    fireEvent.change(textarea, {
      target: { value: "a".repeat(MAX_CHARACTERS + 1) },
    });

    // No request is sent at all (`useTranslation` refuses), so the pane has to
    // explain itself. Without this it would sit on the previous translation
    // marked "Translating…" and never resolve.
    expect(
      await screen.findByText(
        /too long to translate at once/i,
        {},
        DEBOUNCE_WAIT,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("Translating…")).not.toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not mark a cleared pane as busy", async () => {
    respondWith({ text: "[es] hello" });
    renderTranslator();

    const user = userEvent.setup();
    const textarea = screen.getByLabelText("Your text");
    await user.type(textarea, "hello");
    await screen.findByText("[es] hello", {}, DEBOUNCE_WAIT);

    await user.clear(textarea);

    // The pane showing "Translation will appear here" is not loading anything.
    // `aria-busy` left on makes a screen reader announce an empty pane as
    // working, and it stays that way until the debounce catches up.
    expect(
      screen.getByText(/Translation will appear here/).closest("[dir]"),
    ).toHaveAttribute("aria-busy", "false");
  });

  it("shows wording the customer can act on, not the wire error code", async () => {
    respondWith({ error: "too-long" }, 413);
    renderTranslator();

    await userEvent.type(screen.getByLabelText("Your text"), "hello");

    expect(
      await screen.findByText(
        /too long to translate at once/i,
        {},
        DEBOUNCE_WAIT,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("too-long")).not.toBeInTheDocument();
  });

  it("lays the result pane out right to left for an Arabic target", async () => {
    respondWith({ text: "[ar] hello" });
    renderTranslator();

    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText("Translate to"), "ar");
    await user.type(screen.getByLabelText("Your text"), "hello");

    // Direction belongs to the pane, taken from that pane's own language. Set
    // on the document instead it would flip the heading, the pickers and the
    // textarea too, which is why the source pane is asserted as well.
    const resultText = await screen.findByText("[ar] hello", {}, DEBOUNCE_WAIT);
    expect(resultText.closest("[dir]")).toHaveAttribute("dir", "rtl");
    expect(screen.getByLabelText("Your text")).toHaveAttribute("dir", "ltr");
  });
});
