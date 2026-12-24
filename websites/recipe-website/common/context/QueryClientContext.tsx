"use client";

import React, { ReactNode } from "react";
import {
  QueryClient,
  QueryClientProvider as TanstackQueryClientProvider,
} from "@tanstack/react-query";

// Create a singleton QueryClient instance
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      refetchOnWindowFocus: false,
      /* 71a: ask even when the browser says it is offline — the service
       * worker answers what it kept, and what it didn't fails and says so.
       * The default pauses the query, which then reads as "Searching…"
       * for good. */
      networkMode: "always",
    },
  },
});

export function QueryClientProvider({ children }: { children: ReactNode }) {
  return (
    <TanstackQueryClientProvider client={queryClient}>
      {children}
    </TanstackQueryClientProvider>
  );
}

export function useQueryClient() {
  return queryClient;
}

/** The same singleton, for code outside React (67r's `refreshContent`). */
export function getQueryClient(): QueryClient {
  return queryClient;
}
