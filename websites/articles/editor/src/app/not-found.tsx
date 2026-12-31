import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto w-full max-w-2xl p-4">
      <h1 className="font-display text-3xl font-bold">There is no page here</h1>
      <p className="mt-3">
        <Link href="/" className="underline">
          Back to the articles
        </Link>
      </p>
    </main>
  );
}
