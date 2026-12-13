"use client";

import { ChevronsUpDownIcon } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { AUTO, LANGUAGES, languageName } from "@/lib/languages";

/**
 * Choosing one of the two languages, from a searchable list with the
 * customer's recent languages first.
 *
 * **Searchable because the list is long and alphabetical.** Twenty-six
 * languages do not fit on a phone, and a customer who wants Ukrainian should
 * not scroll past Thai and Turkish to reach it. **Recent first because the same
 * two or three languages account for almost every use** — the list is sorted
 * for a stranger, and the top of it is sorted for this person.
 *
 * The accessible name is the label *and* the current value ("Translate to,
 * Spanish"), not one or the other. A button labelled only "Translate to" hides
 * which language is selected; one labelled only "Spanish" hides which of the
 * two pickers it is.
 */
type LanguagePickerProps = {
  /** Shown above the control, never only as a placeholder. */
  label: string;
  value: string;
  onChange: (code: string) => void;
  /** Offers "Detect language" as well as the real languages. */
  allowAuto?: boolean;
  /** Codes to offer above the full list, most recent first. */
  recent?: readonly string[];
};

const AUTO_LABEL = "Detect language";

export const LanguagePicker = ({
  label,
  value,
  onChange,
  allowAuto = false,
  recent = [],
}: LanguagePickerProps) => {
  const [open, setOpen] = useState(false);
  // `useId` rather than a slug of the label: M2's responsive language bar can
  // render the same control twice (one layout for the phone, one for the
  // desktop), and two elements sharing an `id` make both labels point at the
  // first — so the second control has no label at all for a screen reader.
  const labelId = useId();
  const valueId = useId();

  const select = (code: string) => {
    onChange(code);
    setOpen(false);
  };

  const renderItem = (code: string) => (
    <CommandItem
      // Keyed and valued by name, not code, so typing "span" finds Spanish.
      // `cmdk` filters on the item's `value`, and a customer searching for a
      // language does not know it is `es`.
      key={code}
      value={code === AUTO ? AUTO_LABEL : languageName(code)}
      onSelect={() => select(code)}
      // `ui/command.tsx` already renders a check per item and keys it on this
      // attribute. Adding our own would show two check slots, one of them
      // permanently invisible and permanently taking up space.
      data-checked={value === code}
    >
      {code === AUTO ? AUTO_LABEL : languageName(code)}
    </CommandItem>
  );

  return (
    <div className="flex flex-col gap-1.5">
      <span id={labelId} className="text-xs font-medium text-muted-foreground">
        {label}
      </span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-labelledby={`${labelId} ${valueId}`}
            className="w-48 justify-between font-normal"
          >
            <span id={valueId}>
              {value === AUTO ? AUTO_LABEL : languageName(value)}
            </span>
            <ChevronsUpDownIcon className="opacity-50" aria-hidden />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-48 p-0" align="start">
          <Command>
            <CommandInput placeholder={`Search ${label.toLowerCase()}…`} />
            <CommandList>
              <CommandEmpty>No language found.</CommandEmpty>
              {allowAuto ? (
                <CommandGroup>{renderItem(AUTO)}</CommandGroup>
              ) : null}
              {recent.length > 0 ? (
                <CommandGroup heading="Recent">
                  {recent.map(renderItem)}
                </CommandGroup>
              ) : null}
              {/*
                A recent language is listed once, here or above, never in both
                groups. `cmdk` identifies an item by its `value`, so the same
                language in two groups is two items claiming one identity —
                search highlights both and selection becomes ambiguous. The
                customer loses nothing: a recent language is at the top of the
                list and still reachable by typing its name.
              */}
              <CommandGroup
                heading={
                  recent.length > 0 ? "Other languages" : "All languages"
                }
              >
                {LANGUAGES.filter(
                  (language) => !recent.includes(language.code),
                ).map((language) => renderItem(language.code))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
};
