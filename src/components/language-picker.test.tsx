import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { LanguagePicker } from "@/components/language-picker";

const open = async (name: RegExp) => {
  const user = userEvent.setup();
  await user.click(screen.getByRole("combobox", { name }));
  return user;
};

describe("LanguagePicker", () => {
  it("names both the field and the current value", () => {
    render(
      <LanguagePicker label="Translate to" value="es" onChange={() => {}} />,
    );

    // Labelled only "Translate to", the control hides which language is
    // selected; labelled only "Spanish", it hides which of the two pickers it
    // is. A screen-reader user needs both, and on a trigger button there is no
    // `<label for>` to carry them.
    expect(
      screen.getByRole("combobox", { name: "Translate to Spanish" }),
    ).toBeInTheDocument();
  });

  it("finds a language by typing its name, not its code", async () => {
    const onChange = vi.fn();
    render(
      <LanguagePicker label="Translate to" value="es" onChange={onChange} />,
    );

    const user = await open(/Translate to/);
    await user.type(screen.getByPlaceholderText(/search/i), "ukrain");
    await user.click(screen.getByRole("option", { name: /Ukrainian/ }));

    // A customer searching for a language does not know it is `uk`. Filtering
    // on the code would make the search box useless for exactly the languages
    // far enough down the list to need it.
    expect(onChange).toHaveBeenCalledWith("uk");
  });

  it("offers recent languages above the rest, and only once", async () => {
    render(
      <LanguagePicker
        label="Translate to"
        value="es"
        onChange={() => {}}
        recent={["ja", "de"]}
      />,
    );

    await open(/Translate to/);

    expect(screen.getByText("Recent")).toBeInTheDocument();
    // Listed twice, `cmdk` would have two items claiming one identity — it
    // keys an item by its `value` — so search highlights both and selecting
    // becomes ambiguous.
    expect(screen.getAllByRole("option", { name: /Japanese/ })).toHaveLength(1);
  });

  it("offers `auto` only where it is valid", async () => {
    const { unmount } = render(
      <LanguagePicker
        label="Translate from"
        value="auto"
        onChange={() => {}}
        allowAuto
      />,
    );
    await open(/Translate from/);
    expect(
      screen.getByRole("option", { name: /Detect language/ }),
    ).toBeInTheDocument();
    unmount();

    render(
      <LanguagePicker label="Translate to" value="es" onChange={() => {}} />,
    );
    await open(/Translate to/);

    // `auto` is not a translation target; the endpoint rejects `to: "auto"`.
    // Offering it in the target picker would be an error the customer can only
    // discover by triggering it.
    expect(
      screen.queryByRole("option", { name: /Detect language/ }),
    ).not.toBeInTheDocument();
  });

  it("marks the selected language once, through the check the list already has", async () => {
    render(
      <LanguagePicker label="Translate to" value="es" onChange={() => {}} />,
    );

    await open(/Translate to/);

    // `ui/command.tsx` renders a check per item and keys it on `data-checked`.
    // Rendering our own alongside it gives two check slots, one of them
    // permanently invisible and permanently taking up space.
    expect(screen.getByRole("option", { name: /^Spanish$/ })).toHaveAttribute(
      "data-checked",
      "true",
    );
    expect(screen.getByRole("option", { name: /^French$/ })).toHaveAttribute(
      "data-checked",
      "false",
    );
  });

  it("gives two pickers with the same label different accessible names", () => {
    // M2's responsive language bar can render the same control twice, one
    // layout for the phone and one for the desktop. Two elements sharing an
    // `id` make both labels point at the first, so the second control has no
    // label at all for a screen reader.
    render(
      <>
        <LanguagePicker label="Translate to" value="es" onChange={() => {}} />
        <LanguagePicker label="Translate to" value="fr" onChange={() => {}} />
      </>,
    );

    expect(
      screen.getByRole("combobox", { name: "Translate to Spanish" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "Translate to French" }),
    ).toBeInTheDocument();
  });
});
