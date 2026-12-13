import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { SwapButton } from "@/components/swap-button";
import { TooltipProvider } from "@/components/ui/tooltip";

const renderSwap = (props: Partial<Parameters<typeof SwapButton>[0]> = {}) => {
  const onSwap = vi.fn();
  render(
    <TooltipProvider>
      <SwapButton from="en" to="es" result="hola" onSwap={onSwap} {...props} />
    </TooltipProvider>,
  );
  return {
    onSwap,
    button: screen.getByRole("button", { name: "Swap languages" }),
  };
};

describe("SwapButton", () => {
  it("exchanges both languages and both texts", async () => {
    const { onSwap, button } = renderSwap();

    await userEvent.click(button);

    // **The texts, not only the languages.** Moving the pair alone leaves the
    // original English text being translated into English — which looks like
    // the swap worked until you read the result. Swapping is how a customer
    // checks a translation by sending it back, so the result has to become the
    // new input.
    expect(onSwap).toHaveBeenCalledWith({ from: "es", to: "en", text: "hola" });
  });

  it("swaps into the detected language when the source is `auto`", async () => {
    const { onSwap, button } = renderSwap({
      from: "auto",
      to: "es",
      detectedFrom: "de",
      result: "hola",
    });

    await userEvent.click(button);

    // `auto` is a mode, not a language, so it cannot move into the target
    // slot. The language actually detected can.
    expect(onSwap).toHaveBeenCalledWith({ from: "es", to: "de", text: "hola" });
  });

  it("refuses a detected language this app cannot translate into", async () => {
    const { onSwap, button } = renderSwap({
      from: "auto",
      to: "es",
      // Google reports Hebrew under the legacy code `iw`, and detects
      // languages the picker does not list at all. A detected code is a label,
      // not automatically a valid target.
      detectedFrom: "iw",
      result: "hola",
    });

    await userEvent.click(button);

    // Accepted, `iw` would go into the target slot, the endpoint would reject
    // it as `invalid`, and `savePrefs` would store a pair `loadPrefs` then
    // refuses — resetting both languages and the recent list next visit.
    expect(onSwap).not.toHaveBeenCalled();
    expect(button).toHaveAttribute("aria-disabled", "true");
  });

  it("explains why it is unavailable, in a tooltip that can actually open", async () => {
    const { button } = renderSwap({
      from: "auto",
      to: "es",
      detectedFrom: undefined,
      result: undefined,
    });

    // `aria-disabled` rather than `disabled`: the button variant sets
    // `disabled:pointer-events-none`, so a truly disabled button receives no
    // pointer events, Radix never opens the tooltip, and the explanation is
    // dead code in the browser. jsdom does not load Tailwind, so only the
    // attribute can be asserted here.
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).not.toBeDisabled();

    await userEvent.hover(button);

    expect(
      await screen.findByText(/Translate something first/),
    ).toBeInTheDocument();
  });

  it("is unavailable while the source is `auto` with nothing detected yet", async () => {
    const { onSwap, button } = renderSwap({
      from: "auto",
      to: "es",
      detectedFrom: undefined,
      result: undefined,
    });

    // There is no language to put in the target slot. Available, this would
    // have to invent one or set the target to `auto`, which the endpoint
    // rejects.
    await userEvent.click(button);
    expect(onSwap).not.toHaveBeenCalled();
  });

  it("is unavailable before there is a translation to move", async () => {
    const { onSwap, button } = renderSwap({ result: undefined });

    await userEvent.click(button);
    expect(onSwap).not.toHaveBeenCalled();
  });
});
