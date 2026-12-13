"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";

import { toast } from "sonner";

import { NeedsReload, StorageUnavailable } from "@/lib/db";
import {
  type CommittedTranslation,
  entryId,
  recordHistory,
} from "@/lib/history";
import {
  isSaved as readIsSaved,
  saveTranslation,
  unsaveTranslation,
} from "@/lib/saved";

/**
 * Deciding what goes into History, and keeping the star in step with Saved.
 *
 * It is a hook rather than part of the component because the interesting rule
 * is not layout: **a commit and a translation do not arrive at the same
 * moment.** The customer commits by blurring the box or pressing Enter, which
 * can happen while the request for that text is still in flight. Recording
 * whatever is on screen at that instant would store the *previous* phrase's
 * translation under the new phrase's text. So a commit is remembered as an
 * intention, and written only once the answer for that exact text and language
 * pair has settled.
 */
export const HISTORY_QUERY_KEY = ["history"] as const;
export const SAVED_QUERY_KEY = ["saved"] as const;

export const useTranslationHistory = ({
  /** The settled translation for what is currently on screen, if any. */
  translation,
  /**
   * What is in the box *now*, settled or not. The hook needs this as well as
   * the translation: an awaited commit has to be abandoned the moment the
   * customer moves off the text they committed, and `translation` alone cannot
   * say that — it is `undefined` both while a request is in flight and after
   * the text has changed.
   */
  current,
}: {
  translation: CommittedTranslation | undefined;
  current: { text: string; from: string; to: string };
}) => {
  const queryClient = useQueryClient();
  /**
   * The id of a translation the customer has committed but which had not
   * settled yet.
   *
   * **A ref, not state, because nothing renders from it.** It exists only to
   * let one later write happen, and holding it in state would mean calling
   * `setAwaiting` inside the effect that consumes it — a cascading render for
   * no visible change, which this project's lint rules reject and which would
   * be wrong even if they did not.
   */
  const awaiting = useRef<string | null>(null);

  const currentId = translation ? entryId(translation) : undefined;
  const typingId = entryId(current);

  const savedState = useQuery({
    queryKey: [...SAVED_QUERY_KEY, "entry", currentId],
    queryFn: () => (currentId ? readIsSaved(currentId) : false),
    enabled: currentId !== undefined,
  });

  const storageUnavailable = savedState.error instanceof StorageUnavailable;

  const write = useCallback(
    async (record: CommittedTranslation) => {
      try {
        await recordHistory(record);
        await queryClient.invalidateQueries({ queryKey: HISTORY_QUERY_KEY });
      } catch (error) {
        // A browser that refuses IndexedDB must still translate. The panels say
        // that nothing can be kept here; a failed write is not worth a toast on
        // top of that, and certainly not worth throwing during an effect.
        if (!(error instanceof StorageUnavailable)) throw error;
      }
    },
    [queryClient],
  );

  /**
   * The settled translation arriving for something already committed — the only
   * path that writes history late; `commit` writes immediately when the answer
   * is already there.
   *
   * It also drops an awaited commit the customer has moved off.
   * **An abandoned commit must not sit there waiting:** committing "hello" and
   * then typing on means its answer may never settle, and a stale id would
   * still be waiting when the customer later *paused* on "hello" without
   * committing it — recording a pause as a commit, which is the one rule this
   * hook exists to keep.
   */
  useEffect(() => {
    if (awaiting.current === null) return;

    if (awaiting.current !== typingId) {
      awaiting.current = null;
      return;
    }

    if (
      translation === undefined ||
      entryId(translation) !== awaiting.current
    ) {
      return;
    }

    // Cleared first, so a re-run of this effect cannot write the same entry
    // twice.
    awaiting.current = null;
    void write(translation);
  }, [typingId, translation, write]);

  return {
    /**
     * Records the translation on screen, or remembers the intention until the
     * answer for the committed text arrives.
     */
    commit: (committed: { text: string; from: string; to: string }) => {
      if (committed.text.trim().length === 0) return;

      const id = entryId(committed);
      if (translation && entryId(translation) === id) {
        void write(translation);
        return;
      }

      awaiting.current = id;
    },

    isSaved: savedState.data === true,
    storageUnavailable,

    /**
     * Stars or unstars what is on screen, and commits it to history too.
     *
     * **It reports rather than throws, and refreshes whatever landed.** It is
     * called as `void toggleSaved()` from a click handler, so a rethrow is an
     * unhandled rejection the customer never sees — and because starring does
     * two writes, the second can fail after the first succeeded. Invalidating
     * in `finally` is what stops the star showing the opposite of what is
     * stored when that happens.
     */
    toggleSaved: async () => {
      if (!translation || !currentId) return;

      try {
        if (savedState.data === true) {
          await unsaveTranslation(currentId);
        } else {
          await saveTranslation(translation);
          // Saving is a commit: the customer has said this one matters, so it
          // belongs in history as well whether or not they blurred the box.
          await recordHistory(translation);
        }
      } catch (error) {
        toast.error(
          error instanceof NeedsReload
            ? "Another tab updated your saved translations. Reload the page."
            : "That could not be saved.",
        );
      } finally {
        await queryClient.invalidateQueries({ queryKey: SAVED_QUERY_KEY });
        await queryClient.invalidateQueries({ queryKey: HISTORY_QUERY_KEY });
      }
    },
  };
};
