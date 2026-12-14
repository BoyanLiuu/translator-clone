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
 * One of the two languages, searchable, recent first — the list is alphabetical
 * for a stranger and the top of it is for this person. The accessible name is
 * the label *and* the value; either alone hides something the other needs.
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
      // Valued by name, not code: `cmdk` filters on `value`, and nobody
      // searching for Spanish knows it is `es`.
      key={code}
      value={code === AUTO ? AUTO_LABEL : languageName(code)}
      onSelect={() => select(code)}
      // `ui/command.tsx` renders its own check and keys it on this. A second
      // one would sit there permanently invisible, taking up space.
      data-checked={value === code}
    >
      {code === AUTO ? AUTO_LABEL : languageName(code)}
    </CommandItem>
  );

  return (
    // `min-w-0`: the phone layout's `1fr` track is `minmax(auto, 1fr)`, so the
    // trigger's `whitespace-nowrap` would set its floor to the longest language
    // name — two of those overflow 375 px. Measured at 408 px without it.
    <div className="flex min-w-0 flex-col gap-1.5">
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
            className="w-full justify-between font-normal md:w-48"
          >
            <span id={valueId} className="truncate">
              {value === AUTO ? AUTO_LABEL : languageName(value)}
            </span>
            <ChevronsUpDownIcon className="opacity-50" aria-hidden />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          className="w-[min(18rem,calc(100vw-2rem))] p-0"
          align="start"
        >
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
                Listed once, here or above. `cmdk` identifies an item by its
                `value`, so the same language twice is two items claiming one
                identity — search highlights both and selecting is ambiguous.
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
