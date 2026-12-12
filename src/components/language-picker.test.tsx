import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LanguagePicker } from "@/components/language-picker";

describe("LanguagePicker", () => {
  it("gives two pickers with the same label different ids", () => {
    // M2's responsive language bar can render the same control twice, one
    // layout for the phone and one for the desktop. Two elements sharing an
    // `id` make both labels point at the first, so the second control has no
    // label at all for a screen reader — and `getAllByLabelText` is how that
    // shows up: two controls, one of them unreachable by its name.
    render(
      <>
        <LanguagePicker label="Translate to" value="es" onChange={() => {}} />
        <LanguagePicker label="Translate to" value="fr" onChange={() => {}} />
      </>,
    );

    const [first, second] = screen.getAllByLabelText("Translate to");

    expect(first.id).not.toEqual(second.id);
    expect(first).toHaveValue("es");
    expect(second).toHaveValue("fr");
  });
});
