import { TranslatorLoader } from "@/components/translator-loader";

/**
 * The server-rendered shell. Everything that reads browser storage is below
 * `TranslatorLoader`, which renders in the browser only (ARCHITECTURE §5).
 */
export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-6 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Translator</h1>
      <TranslatorLoader />
    </main>
  );
}
