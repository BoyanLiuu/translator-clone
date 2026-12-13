# Translator Clone

Type in one language and read it in another as you type. No account, no
server-side database: the source language is detected when you do not pick one,
and your history, your saved translations and your last-used language pair stay
in the browser you typed them in.

The interesting part is not the translation — a provider does that. It is
everything around the call that makes it feel instant and keeps it cheap: when
the page decides to send a request, what happens to the requests it no longer
needs, how the same text is never paid for twice, and how the server behaves
when the provider is slow or failing.

> **Status: M1 of M0–M6.** Translation happens as you type — one request per
> pause, superseded requests cancelled, repeated text answered from a cache that
> survives a reload, and nothing sent mid-word while an IME composition is open.
> The provider is still the **mock**, which answers `[es] hello`. The language
> bar, history, the full set of error states and the real provider are M2
> onward. Nothing is deployed yet.

## Running it

```bash
pnpm install
cp .env.example .env.local   # TRANSLATE_PROVIDER=mock needs no key
pnpm dev                     # http://localhost:3038
```

`pnpm check` is the gate: typecheck, lint, format check, unit tests, production
build.

## How a translation travels

```
browser ──POST /api/translate──▶ Route Handler ──▶ provider ──▶ upstream API
          (only on a cache miss)   Zod · 500-char cap        (mock, for now)
```

One endpoint, and the browser reaches the server by exactly one path. The
provider is chosen by `TRANSLATE_PROVIDER` and **fails closed**: an unknown or
missing value answers an error rather than falling back to the mock, so a
misconfigured deploy can never quietly serve invented translations.

## Layout

| Path                                   | What lives there                                                                                                                                 |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/app/api/translate/route.ts`       | The only endpoint. Parses the body, enforces the 500-character cap, normalizes every failure into one of five error codes                        |
| `src/lib/translate/contract.ts`        | The wire contract, shared by the endpoint and the client — final since M0                                                                        |
| `src/lib/translate/service.ts`         | Picks the provider from the environment and fails closed                                                                                         |
| `src/lib/translate/mock.ts`            | The provider every screen and every test is built against, so none of them spends quota                                                          |
| `src/lib/use-debounced-value.ts`       | When to ask: 400 ms after the last keystroke, at once on blur or Enter, and never mid-word during an IME composition                             |
| `src/lib/use-translation.ts`           | The answer. TanStack Query owns the cache, the cancelling of superseded requests, and the rule that an older response never replaces a newer one |
| `src/lib/query-client.ts`              | That cache's settings and its `localStorage` persister, including the parse of everything read back out of storage                               |
| `src/lib/languages.ts`                 | The supported languages, as a static module rather than a request                                                                                |
| `src/components/translator-loader.tsx` | The browser-only boundary. Everything that reads browser storage sits below it, behind one dynamic import                                        |
| `src/components/ui/`                   | shadcn/ui as installed, not restyled                                                                                                             |

The architecture document, the build plan and the UX renders are kept outside
this repository and are not published, so they are described here rather than
linked.

## Attribution

Once the real provider is wired in (M5), translations are powered by
[Google Cloud Translation](https://cloud.google.com/translate), and every result
carries the "powered by Google Translate" badge their terms require. This project
is not affiliated with or endorsed by Google, which is also why its name does
not contain theirs.
