import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Translator } from "@/components/translator";

/**
 * What the result pane is allowed to say.
 *
 * Every test here names a way the pane can be confidently *wrong* rather than
 * empty, which is the failure mode that matters: a customer cannot tell a stale
 * translation from a fresh one, and cannot act on an error phrased as an API
 * code. The wording of each individual error is M4's business; this file only
 * holds that it is wording at all.
 */
const respondWith = (body: unknown, status = 200) => {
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
};

const typeAndTranslate = async (text: string) => {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Your text"), text);
  await user.click(screen.getByRole("button", { name: "Translate" }));
  return user;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Translator", () => {
  it("stops showing a result once the target language changes", async () => {
    respondWith({ text: "[es] hello" });
    render(<Translator />);

    const user = await typeAndTranslate("hello");
    expect(await screen.findByText("[es] hello")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Translate to"), "fr");

    // The pane heading now says French. A body still reading the Spanish
    // translation is a wrong answer presented as a right one — worse than the
    // empty pane the customer gets instead.
    expect(screen.queryByText("[es] hello")).not.toBeInTheDocument();
  });

  it("stops showing a result once the text changes", async () => {
    respondWith({ text: "[es] hello" });
    render(<Translator />);

    const user = await typeAndTranslate("hello");
    expect(await screen.findByText("[es] hello")).toBeInTheDocument();

    await user.clear(screen.getByLabelText("Your text"));

    expect(screen.queryByText("[es] hello")).not.toBeInTheDocument();
  });

  it("stops showing a detected language once the source is chosen", async () => {
    respondWith({ text: "[es] hello", detectedFrom: "en" });
    render(<Translator />);

    const user = await typeAndTranslate("hello");
    expect(await screen.findByText(/Detected: English/)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Translate from"), "de");

    // "Detected: English" beside a source explicitly set to German describes a
    // request that was never made.
    expect(screen.queryByText(/Detected: English/)).not.toBeInTheDocument();
  });

  it("shows wording the customer can act on, not the wire error code", async () => {
    respondWith({ error: "too-long" }, 413);
    render(<Translator />);

    await typeAndTranslate("hello");

    expect(
      await screen.findByText(/too long to translate at once/i),
    ).toBeInTheDocument();
    expect(screen.queryByText("too-long")).not.toBeInTheDocument();
  });

  it("lays the result pane out right to left for an Arabic target", async () => {
    respondWith({ text: "[ar] hello" });
    render(<Translator />);

    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText("Translate to"), "ar");
    await user.type(screen.getByLabelText("Your text"), "hello");
    await user.click(screen.getByRole("button", { name: "Translate" }));

    // Direction belongs to the pane, taken from that pane's own language. Set
    // on the document instead it would flip the heading, the pickers and the
    // button too, which is why the source pane is asserted as well.
    const resultText = await screen.findByText("[ar] hello");
    expect(resultText.closest("[dir]")).toHaveAttribute("dir", "rtl");
    expect(screen.getByLabelText("Your text")).toHaveAttribute("dir", "ltr");
  });
});
