"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { MAX_CHARACTERS } from "@/lib/languages";
import { postTranslate } from "@/lib/translate/post-translate";

/**
 * The translation of a settled piece of text, and the whole of the race
 * protection (ARCHITECTURE §6.1).
 *
 * The rule it implements, which is the project's reason to exist:
 *
 * > The UI settles only on the result for the current input. Every other
 * > in-flight request is aborted, and its response, if it arrives, is never
 * > rendered.
 *
 * Almost none of that is code here, and that is the point of using the library.
 * The text is the key, so a new pause is a new key; the old key loses its only
 * observer and TanStack Query cancels its request through the `signal` the
 * `queryFn` receives. The pane reads `data` for the *current* key, so an older
 * key's response has nowhere to render even if the abort lost the race and it
 * arrives anyway.
 *
 * Aborting is the economy and reading the current key is the correctness. An
 * abort stops the browser waiting and, through `request.signal`, can stop the
 * server waiting too — but it cannot recall characters the upstream already
 * received and billed.
 *
 * Because the guarantee is the library's, this hook's tests are the only thing
 * standing between us and an assumption about a dependency: `use-translation.test.tsx`
 * delays an early response past a later one and asserts the early text never
 * renders.
 */
/**
 * The first element of every translation query key, and the one thing that
 * decides what gets persisted to `localStorage` (`query-client.ts`). Exported
 * so that renaming the key cannot quietly switch the whole cache off.
 */
export const TRANSLATE_QUERY_PREFIX = "translate";

export const translateQueryKey = (text: string, from: string, to: string) =>
  [TRANSLATE_QUERY_PREFIX, text, from, to] as const;

export const useTranslation = ({
  text,
  from,
  to,
}: {
  text: string;
  from: string;
  to: string;
}) => {
  // Trimmed before it becomes the key, so "hello" and "hello " are one cache
  // entry and one request rather than two, and the request carries no
  // characters the customer did not mean to send.
  const trimmed = text.trim();

  return useQuery({
    queryKey: translateQueryKey(trimmed, from, to),
    queryFn: ({ signal }) => postTranslate({ text: trimmed, from, to }, signal),
    /**
     * **Over the cap, nothing is sent.** The endpoint rejects a long body with
     * `too-long` whatever the client does, so the request can only ever fail —
     * and since M1 asks on every pause, editing a long passage would post a
     * guaranteed 413 again and again. Around thirty of those exhaust the
     * firewall's 30-per-minute budget (M6), at which point the pane stops
     * saying "that is too long to translate" and starts saying "too many
     * requests", which is true and useless.
     */
    enabled: trimmed.length > 0 && trimmed.length <= MAX_CHARACTERS,
    /**
     * Keeps the previous key's answer on screen while the next one loads, so
     * the pane never flickers to empty between pauses. **It is only safe
     * because the caller marks it**: `isPlaceholderData` says the text belongs
     * to a question that is no longer being asked, and a result shown without
     * that marker is a wrong answer presented as a right one.
     */
    placeholderData: keepPreviousData,
  });
};
