import { SlotProbe } from "@/pwa/shellSpike/SlotProbe";

/** 70a (e1): the main slot's page; the layout holds the TEST_MODE gate. */
export default async function MainSlotPage({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;
  return <SlotProbe slot="main" name={name} />;
}
