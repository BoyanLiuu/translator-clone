"use client";

import dynamic from "next/dynamic";

import { Skeleton } from "@/components/ui/skeleton";

/**
 * Loads the translator in the browser only, because it reads `localStorage` on
 * its first render. `ssr: false` works on the module it imports and nothing
 * else, so everything below the boundary sits behind that one import.
 */
const TranslatorApp = dynamic(
  () =>
    import("@/components/translator-app").then(
      (module) => module.TranslatorApp,
    ),
  {
    ssr: false,
    // A stub per row, at the same spacing and responsive heights, so the
    // reserved height matches the translator's within a few pixels. Measured:
    // 434 against 425 at 375 px.
    loading: () => (
      <div className="flex flex-col gap-3 md:gap-4" aria-hidden>
        <div className="grid grid-cols-[1fr_auto_1fr] gap-2 md:flex md:gap-2">
          <Skeleton className="h-14 w-full md:w-48" />
          <Skeleton className="h-9 w-9 self-end" />
          <Skeleton className="h-14 w-full md:w-48" />
        </div>
        <div className="grid gap-3 md:grid-cols-2 md:gap-4">
          <div className="flex flex-col gap-1.5">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-24 md:h-40" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Skeleton className="h-5 w-16" />
            <Skeleton className="h-24 md:h-40" />
            <Skeleton className="h-9" />
          </div>
        </div>
        <Skeleton className="h-8 w-44" />
        <Skeleton className="h-4 w-full" />
      </div>
    ),
  },
);

export const TranslatorLoader = () => <TranslatorApp />;
