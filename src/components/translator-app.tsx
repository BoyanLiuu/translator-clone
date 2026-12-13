"use client";

import { Providers } from "@/app/providers";
import { Translator } from "@/components/translator";

/**
 * The translator and the query client that serves it, in one module so that
 * **`next/dynamic` can keep both out of the server render.**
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
 */
export const TranslatorApp = () => (
  <Providers>
    <Translator />
  </Providers>
);

export default TranslatorApp;
