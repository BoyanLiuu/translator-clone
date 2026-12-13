"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { StarIcon, StarOffIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { EntryList, type ListEntry } from "@/components/entry-list";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { NeedsReload, StorageUnavailable } from "@/lib/db";
import {
  clearHistory,
  deleteHistoryEntry,
  filterEntries,
  readHistory,
} from "@/lib/history";
import { readSaved, saveTranslation, unsaveTranslation } from "@/lib/saved";
import {
  HISTORY_QUERY_KEY,
  SAVED_QUERY_KEY,
} from "@/lib/use-translation-history";

/**
 * History and Saved, each in a sheet over the translator.
 *
 * **A panel on the same page rather than a `/history` route**, following Google
 * Translate: glancing at what you kept should not navigate away from the text
 * you are in the middle of. The cost, accepted, is that neither list has a link
 * of its own.
 *
 * Both panels say plainly that what they hold lives in this browser only. That
 * is not a disclaimer for its own sake — the app has no accounts, so a customer
 * who assumes otherwise loses their history the first time they clear site data
 * or open the app on their phone.
 */
const BROWSER_ONLY_NOTE =
  "Kept in this browser only. Clearing site data or using another browser starts again.";

const STORAGE_UNAVAILABLE_NOTE =
  "This browser will not let the app store anything, so nothing can be kept here. Translation still works.";

const NEEDS_RELOAD_NOTE =
  "Another tab updated the stored history. Reload the page to see it.";

const UNKNOWN_FAILURE_NOTE =
  "What you have kept could not be read. Reload the page to try again.";

/**
 * The two failures worth naming, or `undefined` for anything else.
 *
 * They are deliberately not collapsed into "something went wrong": they tell
 * the customer whether to reload or to stop expecting anything to be kept, and
 * reporting a reload as "this browser refuses storage" would be a lie told over
 * intact data.
 */
const knownObstacle = (error: unknown): string | undefined => {
  if (error instanceof NeedsReload) return NEEDS_RELOAD_NOTE;
  if (error instanceof StorageUnavailable) return STORAGE_UNAVAILABLE_NOTE;
  return undefined;
};

/**
 * Why a panel cannot show its list, if it cannot.
 *
 * **Anything unrecognised still has to say something**, which is why this does
 * not simply return `knownObstacle`. IndexedDB's own errors reach the query raw
 * — a missing store after a half-finished upgrade, a disk failure — and with
 * `undefined` returned for those the panel renders its empty state instead:
 * "No past translations." over a database that may be full, which is the exact
 * reading its loading states exist to prevent.
 */
const obstacle = (error: unknown): string | undefined =>
  error === null || error === undefined
    ? undefined
    : (knownObstacle(error) ?? UNKNOWN_FAILURE_NOTE);

/**
 * Runs a write and refreshes the lists, reporting a failure instead of leaving
 * an unhandled rejection. Without it a quota-exceeded write, or any write after
 * another tab has upgraded the database, silently does nothing: the list never
 * refreshes and the customer is told neither that it failed nor why.
 */
const applyChange = async (
  change: Promise<unknown>,
  refresh: () => Promise<unknown>,
) => {
  try {
    await change;
    await refresh();
  } catch (error) {
    // `knownObstacle`, not `obstacle`: the unknown-read wording would tell a
    // customer whose *write* failed that something could not be read.
    toast.error(knownObstacle(error) ?? "That change could not be saved.");
  }
};

type PanelProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Puts an entry back into the translator. */
  onRerun: (entry: ListEntry) => void;
  /**
   * Where focus goes once the panel has closed.
   *
   * It has to be handled here, at the sheet, rather than by whoever called
   * `onRerun`: Radix moves focus when the content unmounts, which is *after*
   * the close animation and therefore after any `focus()` the caller made — so
   * a caller's choice is silently overwritten. These panels are opened from
   * buttons the translator controls rather than from a `SheetTrigger`, so with
   * nothing to restore to, the overwrite lands on `<body>`.
   */
  onCloseAutoFocus?: (event: Event) => void;
};

const PanelShell = ({
  open,
  onOpenChange,
  onCloseAutoFocus,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
  title: string;
  description: string;
  children: React.ReactNode;
}) => (
  <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetContent
      className="flex w-full flex-col gap-0 sm:max-w-md"
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <SheetHeader>
        <SheetTitle>{title}</SheetTitle>
        <SheetDescription>{description}</SheetDescription>
      </SheetHeader>
      <div className="flex-1 overflow-y-auto">{children}</div>
    </SheetContent>
  </Sheet>
);

export const HistoryPanel = ({
  open,
  onOpenChange,
  onRerun,
  onCloseAutoFocus,
}: PanelProps) => {
  const [search, setSearch] = useState("");
  const queryClient = useQueryClient();

  const history = useQuery({
    queryKey: HISTORY_QUERY_KEY,
    queryFn: readHistory,
    // Only read while the panel is open: a closed sheet still renders its
    // children, and reading IndexedDB on every page load for a list nobody is
    // looking at buys nothing. Searching does not refetch — the store is
    // capped, so it is filtered in memory.
    enabled: open,
  });

  const saved = useQuery({
    queryKey: [...SAVED_QUERY_KEY, "list"],
    queryFn: readSaved,
    enabled: open,
  });

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: HISTORY_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: SAVED_QUERY_KEY }),
    ]);

  const savedIds = new Set(saved.data?.map((entry) => entry.id));
  const blocked = obstacle(history.error);
  const entries = filterEntries(history.data ?? [], search);

  return (
    <PanelShell
      open={open}
      onOpenChange={onOpenChange}
      onCloseAutoFocus={onCloseAutoFocus}
      title="History"
      description={blocked ?? BROWSER_ONLY_NOTE}
    >
      {blocked ? null : (
        <>
          <div className="flex items-center gap-2 px-4 pb-3">
            <Input
              aria-label="Search history"
              placeholder="Search history"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  // The *unfiltered* count. Read from the filtered list, Clear
                  // all greys out whenever the search matches nothing, which is
                  // exactly when a customer might want to give up and clear.
                  disabled={!history.data?.length}
                >
                  Clear all
                </Button>
              </AlertDialogTrigger>
              {/*
                Behind a confirmation because it is the one action here that
                cannot be undone — there is no server copy to restore from.
              */}
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Clear all history?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Every past translation in this browser is deleted. Saved
                    translations are kept. This cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => void applyChange(clearHistory(), refresh)}
                  >
                    Clear history
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>

          <EntryList
            entries={entries}
            // **Three states, not two.** While the read is in flight there is
            // nothing to show but nothing is known either — and in the blocked
            // multi-tab case `openDB` never resolves, so "No past
            // translations." would sit there permanently over a full database.
            empty={
              history.isPending
                ? "Loading…"
                : search.trim()
                  ? "Nothing in history matches that."
                  : "No past translations."
            }
            onRerun={onRerun}
            actions={(entry) => (
              <>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={
                    savedIds.has(entry.id)
                      ? "Remove from saved"
                      : "Save translation"
                  }
                  onClick={() =>
                    void applyChange(
                      savedIds.has(entry.id)
                        ? unsaveTranslation(entry.id)
                        : saveTranslation(entry),
                      refresh,
                    )
                  }
                >
                  {savedIds.has(entry.id) ? (
                    <StarIcon className="fill-current" aria-hidden />
                  ) : (
                    <StarIcon aria-hidden />
                  )}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Delete from history"
                  onClick={() =>
                    void applyChange(deleteHistoryEntry(entry.id), refresh)
                  }
                >
                  <Trash2Icon aria-hidden />
                </Button>
              </>
            )}
          />
        </>
      )}
    </PanelShell>
  );
};

export const SavedPanel = ({
  open,
  onOpenChange,
  onRerun,
  onCloseAutoFocus,
}: PanelProps) => {
  const queryClient = useQueryClient();

  const saved = useQuery({
    queryKey: [...SAVED_QUERY_KEY, "list"],
    queryFn: readSaved,
    enabled: open,
  });

  const blocked = obstacle(saved.error);

  return (
    <PanelShell
      open={open}
      onOpenChange={onOpenChange}
      onCloseAutoFocus={onCloseAutoFocus}
      title="Saved"
      description={blocked ?? BROWSER_ONLY_NOTE}
    >
      {blocked ? null : (
        <EntryList
          entries={saved.data ?? []}
          empty={saved.isPending ? "Loading…" : "No saved translations."}
          onRerun={onRerun}
          actions={(entry) => (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Remove from saved"
              onClick={() =>
                void applyChange(unsaveTranslation(entry.id), () =>
                  queryClient.invalidateQueries({ queryKey: SAVED_QUERY_KEY }),
                )
              }
            >
              <StarOffIcon aria-hidden />
            </Button>
          )}
        />
      )}
    </PanelShell>
  );
};
