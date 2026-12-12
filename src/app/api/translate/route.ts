import { NextResponse } from "next/server";

import { AUTO } from "@/lib/languages";
import {
  ERROR_STATUS,
  type ErrorCode,
  translateRequestSchema,
  translateResponseSchema,
} from "@/lib/translate/contract";
import { TranslationFailure, translate } from "@/lib/translate/service";

/**
 * The app's only endpoint, and the only thing the server does.
 *
 * It is a **Route Handler rather than a Server Action** because the client
 * needs an abortable `fetch`: a Server Action call takes no `AbortSignal`, and
 * cancelling a request the user has already typed past is the core requirement
 * of this project (ARCHITECTURE §3).
 *
 * It is a **POST even though it changes nothing**, because the body carries up
 * to 500 characters of text, which does not belong in a URL.
 */

const fail = (code: ErrorCode) =>
  NextResponse.json({ error: code }, { status: ERROR_STATUS[code] });

export const POST = async (request: Request) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("invalid");
  }

  const parsed = translateRequestSchema.safeParse(body);

  if (!parsed.success) {
    // `too-long` is its own code because the customer can act on it — split the
    // text — while `invalid` means the client sent something it should not have
    // and there is nothing to do about it. They are told apart by which rule
    // failed rather than by re-measuring the text, so the cap lives in exactly
    // one place (`translateRequestSchema`).
    const tooLong = parsed.error.issues.some(
      (issue) =>
        issue.code === "too_big" &&
        issue.path.length === 1 &&
        issue.path[0] === "text",
    );
    return fail(tooLong ? "too-long" : "invalid");
  }

  const { text, from, to } = parsed.data;

  try {
    const result = await translate(
      // `auto` is the wire's way of saying "detect it"; the provider interface
      // says it by leaving `from` out (ARCHITECTURE Appendix C).
      { text, from: from === AUTO ? undefined : from, to },
      request.signal,
    );

    // The response is parsed on the way out, not just on the way in. A
    // provider returns whatever the upstream gave it, and `google.ts` (M5)
    // reads an API with fields this contract does not name; forwarding them
    // would put Google's own response shape — and whatever it grows next — in
    // front of the browser. Zod's object parse keeps the named fields and drops
    // the rest, so the contract is what the endpoint actually answers with.
    const safe = translateResponseSchema.safeParse(result);
    if (!safe.success) {
      console.error("[translate] provider returned an off-contract response");
      return fail("service");
    }

    return NextResponse.json(safe.data);
  } catch (error) {
    if (error instanceof TranslationFailure) return fail(error.code);

    // Only reachable when the client aborted: `translate` normalizes every
    // other failure. Nobody is waiting for this response, so the status is
    // only for the log.
    return new Response(null, { status: 499 });
  }
};
