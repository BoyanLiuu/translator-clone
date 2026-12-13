import {
  type PersistedClient,
  persistQueryClientRestore,
} from "@tanstack/react-query-persist-client";
import { dehydrate } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createQueryClient, persistOptions } from "@/lib/query-client";
import { translateQueryKey } from "@/lib/use-translation";

/**
 * The persisted cache's one safety property: **old responses are discarded, not
 * hydrated.**
 *
 * The test writes the payload into `localStorage` by hand rather than going
 * through the persister's save path, because the thing under test is what an
 * *older deploy* left behind — a cache written by code that is no longer
 * running. Driving the save would only prove the library's round trip.
 */
const KEY = "REACT_QUERY_OFFLINE_CACHE";

const leaveAPersistedCache = (buster: string) => {
  const writer = createQueryClient();
  writer.setQueryData(translateQueryKey("hello", "en", "es"), {
    text: "hola",
  });

  const persisted: PersistedClient = {
    buster,
    timestamp: Date.now(),
    clientState: dehydrate(writer),
  };

  window.localStorage.setItem(KEY, JSON.stringify(persisted));
};

const restoreInto = async (queryClient: ReturnType<typeof createQueryClient>) =>
  persistQueryClientRestore({ ...persistOptions, queryClient });

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  window.localStorage.clear();
});

describe("the persisted query cache", () => {
  it("restores a cache saved under the current buster", async () => {
    // The control. Without it, the next test passes equally well against a
    // persister that restores nothing ever.
    leaveAPersistedCache(persistOptions.buster!);

    const queryClient = createQueryClient();
    await restoreInto(queryClient);

    expect(
      queryClient.getQueryData(translateQueryKey("hello", "en", "es")),
    ).toEqual({ text: "hola" });
  });

  it("discards a cache saved under a different buster", async () => {
    leaveAPersistedCache("v0");

    const queryClient = createQueryClient();
    await restoreInto(queryClient);

    // Hydrating it instead would put a response written against an older shape
    // into code that expects the current one — and because it comes from
    // storage rather than the network, nothing would parse it on the way in.
    expect(
      queryClient.getQueryData(translateQueryKey("hello", "en", "es")),
    ).toBeUndefined();
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("discards a cache older than maxAge", async () => {
    leaveAPersistedCache(persistOptions.buster!);
    const stale = JSON.parse(
      window.localStorage.getItem(KEY)!,
    ) as PersistedClient;
    stale.timestamp = Date.now() - (persistOptions.maxAge! + 1);
    window.localStorage.setItem(KEY, JSON.stringify(stale));

    const queryClient = createQueryClient();
    await restoreInto(queryClient);

    expect(
      queryClient.getQueryData(translateQueryKey("hello", "en", "es")),
    ).toBeUndefined();
  });

  it("drops an unreadable entry and keeps the readable ones", async () => {
    const writer = createQueryClient();
    writer.setQueryData(translateQueryKey("hello", "en", "es"), {
      text: "hola",
    });
    // What a hand-edited value, a half-written entry from a tab killed
    // mid-write, or anything else sharing the origin can leave behind.
    writer.setQueryData(translateQueryKey("broken", "en", "es"), {
      text: 42,
    });

    window.localStorage.setItem(
      KEY,
      JSON.stringify({
        buster: persistOptions.buster!,
        timestamp: Date.now(),
        clientState: dehydrate(writer),
      } satisfies PersistedClient),
    );

    const queryClient = createQueryClient();
    await restoreInto(queryClient);

    // `postTranslate`'s parse guards the network, not `localStorage`, so
    // without a parse here a `text` that is a number renders into the pane and
    // throws — on this load and on every reload after it, because the bad entry
    // is still in storage.
    expect(
      queryClient.getQueryData(translateQueryKey("broken", "en", "es")),
    ).toBeUndefined();
    // And one bad row is not a reason to re-pay for every other translation.
    expect(
      queryClient.getQueryData(translateQueryKey("hello", "en", "es")),
    ).toEqual({ text: "hola" });
  });

  it("discards the whole cache when the envelope itself is malformed", async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ buster: "v1", nope: 1 }));

    const queryClient = createQueryClient();
    await expect(restoreInto(queryClient)).rejects.toThrow();

    // Fail-safe, and it must not recur: a structure that cannot be read at all
    // is removed, so the next load starts clean instead of throwing again.
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("persists translations and nothing else", () => {
    const client = createQueryClient();
    client.setQueryData(translateQueryKey("hello", "en", "es"), {
      text: "hola",
    });
    // What M3 added to this client: reads *of* IndexedDB, which is the durable
    // copy. Persisted, they would be written into `localStorage` under a
    // second, unversioned format, competing for the same quota as the
    // translation cache and restored stale after another tab changed them.
    client.setQueryData(["history"], [{ text: "hello" }]);
    client.setQueryData(["saved", "list"], [{ text: "hello" }]);

    const keys = dehydrate(client, persistOptions.dehydrateOptions).queries.map(
      (query) => query.queryKey[0],
    );

    expect(keys).toEqual(["translate"]);
  });

  it("keeps gcTime no shorter than the persister's maxAge", () => {
    // Not a behaviour but an invariant, and one that fails silently: with a
    // shorter `gcTime`, entries are dropped from memory — and therefore from
    // the next write — before the persister would have expired them, so the
    // cache looks configured and restores almost nothing.
    const { gcTime } = createQueryClient().getDefaultOptions().queries ?? {};

    expect(gcTime).toBeGreaterThanOrEqual(persistOptions.maxAge!);
  });
});
