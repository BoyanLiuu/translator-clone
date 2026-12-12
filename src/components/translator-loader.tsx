"use client";

import dynamic from "next/dynamic";

import { Skeleton } from "@/components/ui/skeleton";

/**
 * Loads the translator in the browser only.
 *
 * **Why this file exists at all.** The translator reads the last-used language
 * pair from `localStorage` on its first render (M2). A client component is
 * still rendered on the server first, where there is no `localStorage`, so
 * reading it during that render either flashes the default languages or fails
 * hydration. `ssr: false` removes the server render, and the translator's first
 * render already has the saved pair (ARCHITECTURE §5).
 *
 * **Why it is a separate component.** In the App Router, `ssr: false` is only
 * allowed inside a client component, so the server page cannot hold the
 * `next/dynamic` call itself. This is the smallest possible client boundary
 * around it: the page's heading stays server-rendered.
 *
 * It lands in M0, before anything reads browser storage, because a hydration
 * mismatch introduced in M2 would present as a rendering bug rather than as the
 * storage decision that caused it.
 */
const Translator = dynamic(
  () => import("@/components/translator").then((module) => module.Translator),
  {
    ssr: false,
    loading: () => (
      <div className="flex flex-col gap-4" aria-hidden>
        <div className="flex gap-4">
          <Skeleton className="h-9 w-40" />
          <Skeleton className="h-9 w-40" />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      </div>
    ),
  },
);

export const TranslatorLoader = () => <Translator />;
