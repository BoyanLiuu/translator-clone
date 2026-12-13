import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import { toast } from "sonner";
import userEvent from "@testing-library/user-event";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HistoryPanel, SavedPanel } from "@/components/side-panel";
import { getDb, resetConnectionForTests } from "@/lib/db";
import { readHistory, recordHistory } from "@/lib/history";
import { Toaster } from "@/components/ui/sonner";
import { createQueryClient } from "@/lib/query-client";
import { readSaved, saveTranslation } from "@/lib/saved";

/**
 * The two panels: what they show, what they let the customer do to it, and what
 * they say when nothing can be stored at all.
 */
const renderPanel = (
  Panel: typeof HistoryPanel | typeof SavedPanel,
  onRerun = vi.fn(),
) => {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <Panel open onOpenChange={() => {}} onRerun={onRerun} />
    </QueryClientProvider>,
  );
  return { onRerun };
};

const translation = (text: string, to = "es") => ({
  text,
  result: `[${to}] ${text}`,
  from: "en",
  to,
});

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  resetConnectionForTests();
});

/**
 * Makes the next write fail, the way a full quota does.
 *
 * **It breaks the write rather than the connection.** Swapping
 * `globalThis.indexedDB` mid-test makes the panel's own read fail too, which
 * empties the list and removes the buttons the test is about — and `delete
 * globalThis.indexedDB` is worse still: assigning a fresh `IDBFactory` in
 * `beforeEach` does not undo it, so the *next* test runs with no IndexedDB and
 * fails somewhere unrelated. Both were tried before this.
 */
const failWrites = async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const db = await getDb();
  vi.spyOn(db, "put").mockRejectedValue(
    new DOMException("quota exceeded", "QuotaExceededError"),
  );
  vi.spyOn(db, "delete").mockRejectedValue(
    new DOMException("quota exceeded", "QuotaExceededError"),
  );
};

afterEach(() => {
  vi.restoreAllMocks();
  // **Sonner keeps toasts in a module-level store, so they outlive unmounting.**
  // A toast raised by one test reappears in the next one's `<Toaster />` — and
  // because sonner renders each toast as an `<li>`, it counts as a list item.
  // `findAllByRole("listitem")` then resolves on the stray toast instead of the
  // history row, and the test proceeds before the list has loaded.
  toast.dismiss();
});

describe("HistoryPanel", () => {
  it("lists what was kept, newest first", async () => {
    await recordHistory(translation("first"));
    await recordHistory(translation("second"));

    renderPanel(HistoryPanel);

    const entries = await screen.findAllByRole("listitem");
    expect(entries[0]).toHaveTextContent("second");
    expect(entries[1]).toHaveTextContent("first");
  });

  it("does not claim the history is empty before it has been read", async () => {
    await recordHistory(translation("hello"));
    renderPanel(HistoryPanel);

    // Asserted synchronously, before the IndexedDB read can resolve. Two
    // states were collapsed into one here: with no pending branch the panel
    // says "No past translations." over a full database — and in the blocked
    // multi-tab case, where `openDB` never resolves at all, it says it forever.
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    expect(screen.queryByText("No past translations.")).not.toBeInTheDocument();

    expect(await screen.findByText("hello")).toBeInTheDocument();
  });

  it("keeps Clear all available when the search matches nothing", async () => {
    await recordHistory(translation("hello"));
    renderPanel(HistoryPanel);
    await screen.findAllByRole("listitem");

    await userEvent.type(screen.getByLabelText("Search history"), "zzz");

    await screen.findByText("Nothing in history matches that.");
    // Gated on the filtered list, Clear all greys out exactly when a customer
    // might give up on searching and clear the lot.
    expect(screen.getByRole("button", { name: "Clear all" })).toBeEnabled();
  });

  it("reports a write that fails instead of silently doing nothing", async () => {
    await recordHistory(translation("hello"));
    render(
      <QueryClientProvider client={createQueryClient()}>
        <HistoryPanel open onOpenChange={() => {}} onRerun={vi.fn()} />
        <Toaster />
      </QueryClientProvider>,
    );
    await screen.findByText("hello");

    await failWrites();

    await userEvent.click(
      screen.getByRole("button", { name: "Delete from history" }),
    );

    // Unhandled, this rejection leaves the list unchanged with no explanation,
    // and the customer presses the button again.
    expect(await screen.findByText(/could not be saved/)).toBeInTheDocument();
  });

  it("reports a failed star the same way as a failed delete", async () => {
    await recordHistory(translation("hello"));
    render(
      <QueryClientProvider client={createQueryClient()}>
        <HistoryPanel open onOpenChange={() => {}} onRerun={vi.fn()} />
        <Toaster />
      </QueryClientProvider>,
    );
    await screen.findByText("hello");

    await failWrites();

    // The star and the delete button sit in the same row and do the same kind
    // of work. One of them going through the catching path and the other not
    // is the sort of difference nobody notices until a write fails.
    await userEvent.click(
      screen.getByRole("button", { name: "Save translation" }),
    );

    expect(await screen.findByText(/could not be saved/)).toBeInTheDocument();
  });

  it("says something, rather than claiming emptiness, on an unexpected read failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // A failure *after* the database opened, so it is neither
    // `StorageUnavailable` nor `NeedsReload` — IndexedDB's own errors reach the
    // query raw, and a missing store after a half-finished upgrade is exactly
    // this shape. The connection is memoised, so spying on it is what the
    // panel will use.
    const db = await getDb();
    vi.spyOn(db, "getAllFromIndex").mockRejectedValue(
      new DOMException("store not found", "NotFoundError"),
    );

    renderPanel(HistoryPanel);

    // Unclassified, this renders the empty state — "No past translations." over
    // a database that may be full, which is the exact reading the panel's
    // loading states exist to prevent.
    expect(await screen.findByText(/could not be read/)).toBeInTheDocument();
    expect(screen.queryByText("No past translations.")).not.toBeInTheDocument();
  });

  it("says that nothing is kept yet, and where what is kept lives", async () => {
    renderPanel(HistoryPanel);

    expect(
      await screen.findByText("No past translations."),
    ).toBeInTheDocument();
    // The app has no accounts, so a customer who assumes otherwise loses their
    // history the first time they clear site data or open it on their phone.
    expect(screen.getByText(/Kept in this browser only/)).toBeInTheDocument();
  });

  it("puts an entry back in the translator when it is clicked", async () => {
    await recordHistory(translation("good morning", "fr"));
    const { onRerun } = renderPanel(HistoryPanel);

    await userEvent.click(
      await screen.findByRole("button", { name: /good morning/ }),
    );

    expect(onRerun).toHaveBeenCalledWith(
      expect.objectContaining({ text: "good morning", to: "fr" }),
    );
  });

  it("filters on the text and on the translation", async () => {
    await recordHistory(translation("good morning"));
    await recordHistory(translation("good night"));
    renderPanel(HistoryPanel);
    await screen.findAllByRole("listitem");

    await userEvent.type(screen.getByLabelText("Search history"), "morning");

    await waitFor(() =>
      expect(screen.getAllByRole("listitem")).toHaveLength(1),
    );
    expect(screen.getByRole("list")).toHaveTextContent("good morning");
  });

  it("deletes one entry", async () => {
    await recordHistory(translation("keep"));
    await recordHistory(translation("remove"));
    renderPanel(HistoryPanel);
    await screen.findAllByRole("listitem");

    const rows = screen.getAllByRole("listitem");
    const removeRow = rows.find((row) => row.textContent?.includes("remove"))!;
    await userEvent.click(
      within(removeRow).getByRole("button", { name: "Delete from history" }),
    );

    await waitFor(() =>
      expect(screen.getAllByRole("listitem")).toHaveLength(1),
    );
    await expect(readHistory()).resolves.toMatchObject([{ text: "keep" }]);
  });

  it("clears everything only after it is confirmed", async () => {
    await recordHistory(translation("hello"));
    renderPanel(HistoryPanel);
    await screen.findAllByRole("listitem");

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Clear all" }));

    // Cancelling must be harmless: there is no server copy to restore from, so
    // this is the one action in the panel that cannot be undone.
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await expect(readHistory()).resolves.toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Clear all" }));
    await user.click(screen.getByRole("button", { name: "Clear history" }));

    await waitFor(async () => expect(await readHistory()).toEqual([]));
  });

  it("stars an entry from the list", async () => {
    await recordHistory(translation("hello"));
    renderPanel(HistoryPanel);
    await screen.findAllByRole("listitem");

    await userEvent.click(
      screen.getByRole("button", { name: "Save translation" }),
    );

    await waitFor(async () =>
      expect(await readSaved()).toMatchObject([{ text: "hello" }]),
    );
  });

  it("says nothing can be kept when the browser refuses storage", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // Replaced rather than deleted: `delete globalThis.indexedDB` is not undone
    // by assigning a fresh factory in `beforeEach`, so it poisons every test
    // that follows.
    globalThis.indexedDB = {
      open: () => {
        throw new DOMException("The operation is insecure.", "SecurityError");
      },
    } as unknown as IDBFactory;
    resetConnectionForTests();

    renderPanel(HistoryPanel);

    // Without this the panel would sit on an empty list, which reads as "you
    // have no history" rather than "this browser will not keep any".
    expect(
      await screen.findByText(/will not let the app store anything/),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Search history")).not.toBeInTheDocument();
  });
});

describe("SavedPanel", () => {
  it("lists saved translations and removes one", async () => {
    await saveTranslation(translation("hello"));
    renderPanel(SavedPanel);
    await screen.findAllByRole("listitem");

    await userEvent.click(
      screen.getByRole("button", { name: "Remove from saved" }),
    );

    await waitFor(async () => expect(await readSaved()).toEqual([]));
  });

  it("has its own empty state", async () => {
    renderPanel(SavedPanel);

    expect(
      await screen.findByText("No saved translations."),
    ).toBeInTheDocument();
  });
});
