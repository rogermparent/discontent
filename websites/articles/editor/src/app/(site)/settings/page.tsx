import type { Metadata } from "next";
import { signedIn } from "@/auth";
import { SettingsForm } from "@/components/SettingsForm";
import { readSettings } from "../../../../controller/settings";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  await signedIn("/settings");
  return (
    <>
      <h1 className="font-display text-3xl font-bold">Settings</h1>
      <SettingsForm settings={await readSettings()} />
    </>
  );
}
