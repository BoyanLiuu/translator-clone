"use client";

import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { languageName, textDirection } from "@/lib/languages";

/**
 * One list of kept translations, used by both panels.
 *
 * **The per-entry actions arrive as a render prop rather than as flags.**
 * History rows offer delete and a star; Saved rows offer remove. A single
 * component with `showDelete` and `showStar` booleans would grow one more the
 * next time the two lists differ, and every caller would have to know which
 * combinations are meaningful. Passing the buttons in means this component owns
 * the row, and each panel owns what can be done to it.
 */
export type ListEntry = {
  id: string;
  text: string;
  result: string;
  from: string;
  to: string;
};

export const EntryList = ({
  entries,
  empty,
  onRerun,
  actions,
}: {
  entries: readonly ListEntry[];
  /** Shown instead of the list when there is nothing in it. */
  empty: string;
  /** Puts the entry back in the translator. */
  onRerun: (entry: ListEntry) => void;
  actions: (entry: ListEntry) => ReactNode;
}) => {
  if (entries.length === 0) {
    return <p className="px-4 py-6 text-sm text-muted-foreground">{empty}</p>;
  }

  return (
    <ul className="divide-y divide-border">
      {entries.map((entry) => (
        <li key={entry.id} className="flex items-start gap-1 px-4 py-3">
          {/*
            The row itself is the button that re-runs it, so the whole entry is
            one large target rather than a small "re-run" icon — and it is a
            real `<button>`, so it is reachable by keyboard and announced as
            activatable.
          */}
          <Button
            variant="ghost"
            className="h-auto flex-1 flex-col items-start gap-1 px-2 py-1 text-start whitespace-normal"
            onClick={() => onRerun(entry)}
          >
            <span className="text-xs text-muted-foreground">
              {languageName(entry.from)} → {languageName(entry.to)}
            </span>
            <span className="text-sm" dir={textDirection(entry.from)}>
              {entry.text}
            </span>
            <span
              className="text-sm text-muted-foreground"
              dir={textDirection(entry.to)}
            >
              {entry.result}
            </span>
          </Button>
          <div className="flex shrink-0 items-center">{actions(entry)}</div>
        </li>
      ))}
    </ul>
  );
};
