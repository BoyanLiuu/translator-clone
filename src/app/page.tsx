import { TranslatorLoader } from "@/components/translator-loader";

/**
 * The server-rendered shell. Everything that reads browser storage is below
 * `TranslatorLoader`, which renders in the browser only (ARCHITECTURE §5).
 */
export default function Home() {
  return (
    // Tighter on a phone: the vertical budget is the screen minus the
    // on-screen keyboard's bottom ~260 px, and padding above the panes is
    // translation the customer cannot see while typing.
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 py-6 md:gap-8 md:px-6 md:py-10">
      <h1 className="text-xl font-semibold tracking-tight md:text-2xl">
        Translator
      </h1>
      <TranslatorLoader />
    </main>
  );
}
