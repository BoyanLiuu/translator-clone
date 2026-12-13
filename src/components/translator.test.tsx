import { QueryClientProvider } from "@tanstack/react-query";
import { IDBFactory } from "fake-indexeddb";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Translator } from "@/components/translator";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MAX_CHARACTERS } from "@/lib/languages";
import { resetConnectionForTests } from "@/lib/db";
import { readHistory, recordHistory } from "@/lib/history";
import { createQueryClient } from "@/lib/query-client";
import { DEFAULT_PREFS, loadPrefs } from "@/lib/prefs";
import { readSaved } from "@/lib/saved";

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
      <TooltipProvider>
        <Translator />
        {/*
          The toaster is part of what ships (`translator-app.tsx`), so it is
          part of what is tested: a copy failure is only reported if something
          renders the toast, and asserting that `toast.error` was *called*
          would pass just as well with no toaster mounted anywhere.
        */}
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>,
  );

/**
 * Picks a language through the real picker: open the popover, click the option.
 * Since M2 there is no `<select>` to drive, and these tests go through the
 * control a customer uses rather than around it.
 */
const pickLanguage = async (field: RegExp, language: RegExp) => {
  const user = userEvent.setup();
  await user.click(screen.getByRole("combobox", { name: field }));
  await user.click(screen.getByRole("option", { name: language }));
  return user;
};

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

beforeEach(() => {
  window.localStorage.clear();
  // A fresh database per test. `fake-indexeddb`'s default instance is shared,
  // so one test's history would otherwise be the next test's starting state and
  // the order of this file would decide what passes.
  globalThis.indexedDB = new IDBFactory();
  resetConnectionForTests();
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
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
    await pickLanguage(/Translate to/, /^French$/);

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

    await pickLanguage(/Translate from/, /^German$/);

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

    const user = await pickLanguage(/Translate to/, /^Arabic$/);
    await user.type(screen.getByLabelText("Your text"), "hello");

    // Direction belongs to the pane, taken from that pane's own language. Set
    // on the document instead it would flip the heading, the pickers and the
    // textarea too, which is why the source pane is asserted as well.
    const resultText = await screen.findByText("[ar] hello", {}, DEBOUNCE_WAIT);
    expect(resultText.closest("[dir]")).toHaveAttribute("dir", "rtl");
    expect(screen.getByLabelText("Your text")).toHaveAttribute("dir", "ltr");
  });

  it("remembers the language pair, and offers it on the next visit", async () => {
    respondWith({ text: "[fr] hello" });
    const first = renderTranslator();

    await pickLanguage(/Translate to/, /^French$/);
    expect(loadPrefs()).toMatchObject({
      lastTo: "fr",
      recentLanguages: ["fr"],
    });

    first.unmount();
    renderTranslator();

    // Read during the translator's *first* render, which is the only reason
    // the whole component is browser-only: an async read would show the
    // defaults and correct itself, and a server render would disagree with the
    // browser and fail hydration (ARCHITECTURE §5).
    expect(
      screen.getByRole("combobox", { name: "Translate to French" }),
    ).toBeInTheDocument();
  });

  it("starts from the defaults when the stored pair is unreadable", () => {
    window.localStorage.setItem("prefs", "{{{ not json");
    respondWith({ text: "ignored" });

    // `loadPrefs` is called inside a render, so a throw here is a blank page
    // rather than a wrong language.
    renderTranslator();

    expect(
      screen.getByRole("combobox", { name: /Detect language/ }),
    ).toBeInTheDocument();
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
  });

  it("swaps the languages and moves the translation into the input", async () => {
    respondWith({ text: "hola", detectedFrom: "en" });
    renderTranslator();

    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Your text"), "hello");
    await screen.findByText("hola", {}, DEBOUNCE_WAIT);

    await user.click(screen.getByRole("button", { name: "Swap languages" }));

    // The detected language becomes the new target, because `auto` cannot be
    // one — and the result becomes the new input, which is how a customer
    // checks a translation by sending it back.
    expect(screen.getByLabelText("Your text")).toHaveValue("hola");
    expect(
      screen.getByRole("combobox", { name: "Translate to English" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "Translate from Spanish" }),
    ).toBeInTheDocument();
  });

  it("clears the input", async () => {
    respondWith({ text: "[es] hello" });
    renderTranslator();

    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Your text"), "hello");
    await screen.findByText("[es] hello", {}, DEBOUNCE_WAIT);

    await user.click(screen.getByRole("button", { name: "Clear text" }));

    expect(screen.getByLabelText("Your text")).toHaveValue("");
    expect(
      screen.getByText(/Translation will appear here/),
    ).toBeInTheDocument();
  });

  it("reports a refused clipboard instead of claiming success", async () => {
    respondWith({ text: "[es] hello" });
    renderTranslator();

    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Your text"), "hello");
    await screen.findByText("[es] hello", {}, DEBOUNCE_WAIT);

    // The Clipboard API is absent outside a secure context and can be refused
    // inside one. A success toast for a copy that did not happen is worse than
    // no toast: the customer pastes stale text somewhere else and blames that.
    vi.stubGlobal("navigator", {
      ...window.navigator,
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
    });
    await user.click(screen.getByRole("button", { name: "Copy translation" }));

    expect(await screen.findByText(/Could not copy/)).toBeInTheDocument();
  });

  it("will not copy a translation the pane is no longer showing", async () => {
    respondWith({ text: "hola" });
    renderTranslator();

    const writeText = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    const textarea = screen.getByLabelText("Your text");
    await user.type(textarea, "hello");
    await screen.findByText("hola", {}, DEBOUNCE_WAIT);

    await user.clear(textarea);
    vi.stubGlobal("navigator", {
      ...window.navigator,
      clipboard: { writeText },
    });

    // `keepPreviousData` leaves "hola" in `query.data` after the box is
    // cleared. Copy read from there would put text on the clipboard that is
    // nowhere on screen, and say "Translation copied" while doing it — the
    // customer finds out when they paste it into something else.
    expect(
      screen.getByRole("button", { name: "Copy translation" }),
    ).toBeDisabled();
    expect(writeText).not.toHaveBeenCalled();
  });

  it("will not copy while the pane is reporting a failure", async () => {
    respondWith({ text: "hola" });
    renderTranslator();

    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Your text"), "hello");
    await screen.findByText("hola", {}, DEBOUNCE_WAIT);

    fireEvent.change(screen.getByLabelText("Your text"), {
      target: { value: "a".repeat(MAX_CHARACTERS + 1) },
    });
    await screen.findByText(/too long to translate at once/i);

    // Same stale answer, reached a different way: the pane says the text is
    // too long while Copy would hand over the previous translation.
    expect(
      screen.getByRole("button", { name: "Copy translation" }),
    ).toBeDisabled();
  });

  it("returns focus to the textarea after clearing", async () => {
    respondWith({ text: "hola" });
    renderTranslator();

    const user = userEvent.setup();
    const textarea = screen.getByLabelText("Your text");
    await user.type(textarea, "hello");

    await user.click(screen.getByRole("button", { name: "Clear text" }));

    // The Clear button unmounts itself on click, so without this the focus it
    // was holding falls to `<body>` and the next Tab starts from the top of
    // the page. Clearing is also almost always followed by typing again.
    expect(textarea).toHaveFocus();
  });

  it("records a commit, and nothing while the customer is still typing", async () => {
    respondWith({ text: "hola" });
    renderTranslator();

    const user = userEvent.setup();
    const textarea = screen.getByLabelText("Your text");
    await user.type(textarea, "hello");
    await screen.findByText("hola", {}, DEBOUNCE_WAIT);

    // **The translation is on screen and history is still empty.** Translation
    // runs on every pause, so recording what the pane shows would fill history
    // with the prefixes of every sentence ever typed — "hel", "hell", "hello"
    // — and bury the phrases the customer meant to keep.
    await expect(readHistory()).resolves.toEqual([]);

    await user.tab();

    // Blur is the customer saying they are done with this text.
    await waitFor(async () =>
      expect(await readHistory()).toMatchObject([
        { text: "hello", result: "hola" },
      ]),
    );
  });

  it("records a commit made before its translation arrived", async () => {
    const pendingAnswer = holdNextRequest();
    renderTranslator();

    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Your text"), "hello");
    await waitFor(() => expect(pendingAnswer()).toBeDefined(), DEBOUNCE_WAIT);

    // Committing while the request is still in flight. Recording whatever was
    // on screen at this instant would store the *previous* phrase's translation
    // under this phrase's text; recording nothing would lose the entry.
    await user.tab();
    await expect(readHistory()).resolves.toEqual([]);

    pendingAnswer()!("hola");

    await waitFor(async () =>
      expect(await readHistory()).toMatchObject([
        { text: "hello", result: "hola" },
      ]),
    );
  });

  it("saves a translation with the star, and commits it to history too", async () => {
    respondWith({ text: "hola" });
    renderTranslator();

    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Your text"), "hello");
    await screen.findByText("hola", {}, DEBOUNCE_WAIT);

    await user.click(screen.getByRole("button", { name: "Save translation" }));

    await waitFor(async () =>
      expect(await readSaved()).toMatchObject([{ text: "hello" }]),
    );
    // Starring is a commit: the customer has said this one matters, so it
    // belongs in history whether or not they ever left the box.
    await expect(readHistory()).resolves.toMatchObject([{ text: "hello" }]);

    // And the star reflects it, so the same click unsaves rather than saving
    // twice.
    expect(
      await screen.findByRole("button", { name: "Remove from saved" }),
    ).toBeInTheDocument();
  });

  it("re-runs a kept translation and leaves focus in the box", async () => {
    await recordHistory({
      text: "good morning",
      result: "[fr] good morning",
      from: "en",
      to: "fr",
    });
    respondWith({ text: "[fr] good morning" });
    renderTranslator();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /History/ }));
    await user.click(
      await screen.findByRole("button", { name: /good morning/ }),
    );

    expect(screen.getByLabelText("Your text")).toHaveValue("good morning");
    expect(
      screen.getByRole("combobox", { name: "Translate to French" }),
    ).toBeInTheDocument();
    // Radix moves focus when the sheet unmounts, *after* any `focus()` the
    // click handler made — and with no `SheetTrigger` to restore to, that
    // overwrite lands on `<body>`, so the next Tab starts from the top of the
    // page. Confirmed in a browser before it was fixed.
    await waitFor(() =>
      expect(screen.getByLabelText("Your text")).toHaveFocus(),
    );
  });

  it("shows Google's attribution badge beside the result", () => {
    respondWith({ text: "[es] hello" });
    renderTranslator();

    // A licence term, not a design choice: Google's attribution requirements
    // say the graphic appears next to any translation result and links to
    // translate.google.com. It is asserted here so that the first real
    // translation (M5) cannot be served without it.
    const badge = screen.getByAltText("Powered by Google Translate");
    expect(badge).toHaveAttribute("src", "/google-translate-attribution.svg");
    expect(badge.closest("a")).toHaveAttribute(
      "href",
      "https://translate.google.com",
    );
    expect(
      screen.getByText(
        /THIS SERVICE MAY CONTAIN TRANSLATIONS POWERED BY GOOGLE/,
      ),
    ).toBeInTheDocument();
  });
});
