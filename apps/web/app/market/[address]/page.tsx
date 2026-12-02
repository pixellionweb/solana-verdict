import { MarketView } from "@/components/MarketView";

export default async function MarketPage({
  params,
}: {
  params: Promise<{ address: string }>;
}) {
  const { address } = await params;
  return <MarketView address={address} />;
}
