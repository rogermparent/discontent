import Link from "next/link";

export default function NotFound() {
  return (
    <>
      <h1 className="font-display text-4xl font-bold">There is no page here</h1>
      <p className="mt-4">
        It may have moved.{" "}
        <Link href="/" className="underline">
          See every article
        </Link>
        .
      </p>
    </>
  );
}
