import { QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MAX_CHARACTERS } from "@/lib/languages";
import { createQueryClient } from "@/lib/query-client";
import { useTranslation } from "@/lib/use-translation";

/**
 * The race, and the cache.
 *
 * TanStack Query provides both guarantees, which is exactly why these tests
 * exist: a property nothing in this codebase implements is a property nothing
 * in this codebase defends. If a future version of the library changes when it
 * cancels an unobserved query, this file is the only thing that will say so.
 *
 * The suite uses the project's own `createQueryClient`, not a hand-tuned test
 * client, so `staleTime: Infinity` and `retry: false` are the real settings
 * under test rather than ones restated here.
 */

type Pending = {
  text: string;
  signal: AbortSignal | undefined;
  respond: (translated: string) => void;
};

/**
 * A `fetch` whose every call is held open until the test answers it, in the
 * order the test chooses. Answering the first call after the second is the
 * whole scenario of §6.1 and cannot be produced on a fast network.
 */
const holdEveryRequest = () => {
  const pending: Pending[] = [];

  vi.stubGlobal(
    "fetch",
    vi.fn((_url: string, init: RequestInit) => {
      const { text } = JSON.parse(String(init.body)) as { text: string };

      return new Promise<Response>((resolve, reject) => {
        pending.push({
          text,
          signal: init.signal ?? undefined,
          respond: (translated) =>
            resolve(
              new Response(JSON.stringify({ text: translated }), {
                status: 200,
                headers: { "content-type": "application/json" },
              }),
            ),
        });

        // The real `fetch` rejects with an `AbortError` when its signal fires.
        // Without this the stub would quietly out-live a cancellation and the
        // abort tests would pass against code that never cancelled anything.
        init.signal?.addEventListener("abort", () =>
          reject(new DOMException("The operation was aborted.", "AbortError")),
        );
      });
    }),
  );

  return pending;
};

/**
 * Records what the hook handed the component on **every** render, not just the
 * renders that survived to the DOM. "An old response is never rendered" is a
 * claim about each render, so reading the final DOM alone would miss a stale
 * value that appeared for one commit and was replaced.
 */
const renderHarness = (initialText: string) => {
  const rendered: (string | undefined)[] = [];
  const queryClient = createQueryClient();

  const Harness = ({ text }: { text: string }) => {
    const query = useTranslation({ text, from: "en", to: "es" });
    rendered.push(query.data?.text);
    return <p>{query.data?.text ?? ""}</p>;
  };

  const view = render(
    <QueryClientProvider client={queryClient}>
      <Harness text={initialText} />
    </QueryClientProvider>,
  );

  return {
    rendered,
    retype: (text: string) =>
      view.rerender(
        <QueryClientProvider client={queryClient}>
          <Harness text={text} />
        </QueryClientProvider>,
      ),
    container: view.container,
  };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useTranslation", () => {
  it("never renders a delayed early response after a later one", async () => {
    const pending = holdEveryRequest();
    const { rendered, retype, container } = renderHarness("hello wor");

    await waitFor(() => expect(pending).toHaveLength(1));

    // The user keeps typing before the first answer comes back.
    retype("hello world");
    await waitFor(() => expect(pending).toHaveLength(2));

    // The later request answers first, which is the ordinary case.
    pending[1].respond("hola mundo");
    await waitFor(() => expect(container).toHaveTextContent("hola mundo"));

    // And now the earlier one arrives — a slow network delivering a translation
    // of text the user has already changed.
    pending[0].respond("hola mun");
    await new Promise((done) => setTimeout(done, 10));

    expect(container).toHaveTextContent("hola mundo");
    expect(rendered).not.toContain("hola mun");
  });

  it("aborts the earlier request's signal when the key changes", async () => {
    const pending = holdEveryRequest();
    const { retype } = renderHarness("hello wor");

    await waitFor(() => expect(pending).toHaveLength(1));
    expect(pending[0].signal?.aborted).toBe(false);

    retype("hello world");

    // The old key loses its only observer, so the library cancels its request.
    // This is the economy rather than the correctness — an abort cannot recall
    // characters the upstream already received — but it is the difference
    // between paying for one translation per pause and paying for all of them.
    await waitFor(() => expect(pending[0].signal?.aborted).toBe(true));
  });

  it("makes no second request for input it has already translated", async () => {
    const pending = holdEveryRequest();
    const { retype, container } = renderHarness("hello");

    await waitFor(() => expect(pending).toHaveLength(1));
    pending[0].respond("hola");
    await waitFor(() => expect(container).toHaveTextContent("hola"));

    // Type a character, then delete it again — which is most of what editing
    // is. With `staleTime: Infinity` the return trip is free.
    retype("hello!");
    await waitFor(() => expect(pending).toHaveLength(2));
    pending[1].respond("¡hola!");
    await waitFor(() => expect(container).toHaveTextContent("¡hola!"));

    retype("hello");
    await waitFor(() => expect(container).toHaveTextContent("hola"));

    expect(pending).toHaveLength(2);
  });

  it("sends trimmed text, so trailing spaces are not a second cache entry", async () => {
    const pending = holdEveryRequest();
    const { retype } = renderHarness("hello");

    await waitFor(() => expect(pending).toHaveLength(1));
    expect(pending[0].text).toBe("hello");
    pending[0].respond("hola");

    retype("hello ");
    await new Promise((done) => setTimeout(done, 10));

    // A space the customer did not mean to send would otherwise be a fresh key,
    // a fresh request, and six more characters billed.
    expect(pending).toHaveLength(1);
  });

  it("sends no request for text over the character cap", async () => {
    const pending = holdEveryRequest();
    const { retype } = renderHarness("a".repeat(MAX_CHARACTERS));

    await waitFor(() => expect(pending).toHaveLength(1));

    // One character over. The endpoint would answer `too-long` whatever the
    // client does, so asking is a request that can only fail — and since M1
    // asks on every pause, editing a long passage would post a guaranteed 413
    // repeatedly until the firewall's 30-per-minute budget was gone and the
    // pane started reporting a rate limit instead of the real problem.
    retype("a".repeat(MAX_CHARACTERS + 1));
    await new Promise((done) => setTimeout(done, 10));

    expect(pending).toHaveLength(1);
  });

  it("sends no request for empty or whitespace-only text", async () => {
    const pending = holdEveryRequest();
    const { retype } = renderHarness("");

    retype("   ");
    await new Promise((done) => setTimeout(done, 10));

    expect(pending).toHaveLength(0);
  });
});
