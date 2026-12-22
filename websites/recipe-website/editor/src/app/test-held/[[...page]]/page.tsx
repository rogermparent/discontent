/** What Next renders for the URL, under the held shell; gated by the layout. */
export default async function HeldPage({
  params,
}: {
  params: Promise<{ page?: string[] }>;
}) {
  const { page = ["views"] } = await params;
  return <p>held page {page.join("/")}</p>;
}
