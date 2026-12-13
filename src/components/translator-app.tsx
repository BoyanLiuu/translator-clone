"use client";

import { useEffect } from "react";
import { toast } from "sonner";

import { Providers } from "@/app/providers";
import { Translator } from "@/components/translator";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { setMultiTabHandlers } from "@/lib/db";

/**
 * The translator and everything it needs, in one module so that
 * **`next/dynamic` can keep all of it out of the server render.**
 *
 * This file exists for a reason worth stating, because it otherwise looks like
 * a pointless wrapper. `translator-loader.tsx` holds the `ssr: false` call, and
 * `ssr: false` only removes the server render of the module it *imports* — not
 * of anything the loader imports statically alongside it. With `Providers`
 * mounted in the loader, `query-client.ts` and its `localStorage` persister
 * were in the chunks the prerendered page references, which made the loader's
 * own comment false and broke this project's rule that browser-storage readers
 * live below the boundary. Imported from here, they are reached only in the
 * browser.
 *
 * `Toaster` and `TooltipProvider` are here for the same reason rather than in
 * the root layout: the only toast is the copy confirmation and the only tooltip
 * is the swap button's, both of which are inside the translator.
 */
/**
 * The two multi-tab outcomes of an IndexedDB upgrade, which are part of the
 * design rather than edge cases (ARCHITECTURE §6.4).
 *
 * **`blocking`:** this tab holds an older version open while another tab tries
 * to upgrade. `db.ts` closes the connection so that upgrade can proceed, which
 * leaves this page running code that no longer matches the database — so it has
 * to be reloaded, and only the customer can decide when.
 *
 * **`blocked`:** the reverse. This tab is upgrading and another tab will not let
 * go. Unhandled, `openDB` simply never resolves and the panels spin forever, so
 * saying what to do is the whole fix.
 *
 * They are registered here rather than inside `db.ts` so the wording lives with
 * the UI, and once rather than per component.
 */
const MultiTabNotices = () => {
  useEffect(() => {
    setMultiTabHandlers({
      onBlocking: () =>
        toast.info("This app was updated in another tab.", {
          description: "Reload to keep your history and saved translations.",
          action: { label: "Reload", onClick: () => window.location.reload() },
          duration: Infinity,
        }),
      onBlocked: () =>
        toast.warning("Close the app's other tabs to finish updating.", {
          description:
            "Another tab is still using an older version of your stored history.",
          duration: Infinity,
        }),
    });

    return () => setMultiTabHandlers({});
  }, []);

  return null;
};

export const TranslatorApp = () => (
  <Providers>
    <TooltipProvider>
      <Translator />
      <MultiTabNotices />
      <Toaster />
    </TooltipProvider>
  </Providers>
);
