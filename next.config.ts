import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // `cacheComponents` was generated as `true` and is deliberately removed. It
  // asks for an explicit caching model — `'use cache'` with a lifetime, and
  // anything that reads the request inside `Suspense` — and there is nothing
  // here to apply it to: the page is a static shell around a browser-only
  // component, and `/api/translate` is a Route Handler, which is dynamic
  // whatever this setting says. Everything this app caches, it caches in the
  // browser (ARCHITECTURE §6.1).

  // OFF ON PURPOSE. `create-next-app` on Next 16.5 generates `true`, which
  // shows a permanent error badge in the development overlay on every page.
  // This app has one route, so there are no further segments to prefetch
  // partially — the only navigation is opening a side panel on the same page.
  partialPrefetching: false,

  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
