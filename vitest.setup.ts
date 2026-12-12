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
