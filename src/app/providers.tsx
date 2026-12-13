"use client";

import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { type ReactNode, useState } from "react";

import { createQueryClient, persistOptions } from "@/lib/query-client";

/**
 * Holds the query client and restores its persisted cache before anything
 * queries.
 *
 * `useState` rather than a module-level client: a client created at module
 * scope is shared by every render of every request, which on a server is other
 * people's data. Here there is no server-side querying to leak, but the habit
 * is worth keeping and costs one hook.
 *
 * `PersistQueryClientProvider` rather than `QueryClientProvider` plus a manual
 * restore, because it holds queries back until the restore finishes. Without
 * that, the first render fires a request for text whose answer is already in
 * `localStorage`, and the persisted cache saves nothing on the load that
 * matters most.
 */
export const Providers = ({ children }: { children: ReactNode }) => {
  const [queryClient] = useState(createQueryClient);

  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={persistOptions}
    >
      {children}
    </PersistQueryClientProvider>
  );
};
