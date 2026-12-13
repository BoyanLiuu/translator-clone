// Loaded before every test file, to extend `expect` with jest-dom's DOM
// matchers (`toBeInTheDocument`, `toHaveAttribute`, and the rest).
import "@testing-library/jest-dom/vitest";

import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Unmounting between tests is normally automatic, but **only when Vitest's
// globals are enabled.** Testing Library registers its own `afterEach` through
// the global `afterEach`, and this project imports from `vitest` explicitly
// instead, so that registration never happens. Without this hook every
// `render` in a file stacks up in the same document and a query that should
// find one control finds one per test — which reads as "multiple elements
// found" in a test that looks perfectly correct.
afterEach(cleanup);

// jsdom implements no `ResizeObserver`, and `cmdk` — the list inside the
// language picker's popover — constructs one on mount. Without this, every test
// that opens the picker fails with `ResizeObserver is not defined` from inside
// a dependency, which reads as a broken component rather than a missing browser
// API. A no-op is enough: nothing under test depends on being told about a
// resize, because nothing in jsdom ever lays anything out.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// Same gap, same reason: jsdom has no layout, so it implements no
// `scrollIntoView`, and `cmdk` calls it to keep the highlighted language in
// view as the list filters.
Element.prototype.scrollIntoView ??= () => {};
