"use client";

import { useId } from "react";

import { AUTO, LANGUAGES } from "@/lib/languages";

/**
 * Choosing one of the two languages.
 *
 * **A native `<select>` for now, by design.** M2 replaces its internals with a
 * searchable shadcn `Command` in a `Popover` with recently used languages
 * first; this component's props are the seam that keeps that change local. A
 * native select is also the one control that is already keyboard- and
 * screen-reader-correct with no work, which is the right default to iterate
 * away from rather than towards.
 */
type LanguagePickerProps = {
  /** Shown above the control, never only as a placeholder. */
  label: string;
  value: string;
  onChange: (code: string) => void;
  /** Offers "Detect language" as well as the real languages. */
  allowAuto?: boolean;
};

export const LanguagePicker = ({
  label,
  value,
  onChange,
  allowAuto = false,
}: LanguagePickerProps) => {
  // `useId` rather than a slug of the label: M2's responsive language bar can
  // render the same control twice (one layout for the phone, one for the
  // desktop), and two elements sharing an `id` make both labels point at the
  // first — so the second control has no label at all for a screen reader.
  const id = useId();

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 rounded-md border border-input bg-background px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        {allowAuto ? <option value={AUTO}>Detect language</option> : null}
        {LANGUAGES.map((language) => (
          <option key={language.code} value={language.code}>
            {language.name}
          </option>
        ))}
      </select>
    </div>
  );
};
