import type { Metadata } from "next";
import { signedIn } from "@/auth";
import { BuildForm } from "@/components/BuildForm";

export const metadata: Metadata = { title: "Build" };

export default async function BuildPage() {
  await signedIn("/build");
  return (
    <>
      <h1 className="font-display text-3xl font-bold">Build</h1>
      <p className="mt-3">
        Makes the public site from the published articles. Drafts and cases are
        left out, and nothing is sent anywhere.
      </p>
      <BuildForm />
    </>
  );
}
