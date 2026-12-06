export type MarketCategory = "funding" | "price" | "custom";

export function detectMarketCategory(specJson: any): MarketCategory {
  const kind = specJson?.source?.kind;
  const url = String(specJson?.source?.url ?? "").toLowerCase();
  if (kind === "funding" || url.includes("funding") || url.includes("premiumindex")) {
    return "funding";
  }
  if (
    kind === "pyth" ||
    url.includes("coingecko") ||
    url.includes("pyth") ||
    String(specJson?.question ?? "").includes("$")
  ) {
    return "price";
  }
  return "custom";
}

export function categoryMeta(category: MarketCategory): {
  label: string;
  icon: string;
  accent: string;
} {
  switch (category) {
    case "funding":
      return {
        label: "Perps Funding",
        icon: "/images/icon-funding.webp",
        accent: "mint",
      };
    case "price":
      return {
        label: "Spot Oracle",
        icon: "/images/icon-price.webp",
        accent: "violet",
      };
    case "custom":
      return {
        label: "Custom JSON",
        icon: "/images/icon-json.webp",
        accent: "cyan",
      };
  }
}

export const STATE_LABELS = ["Open", "Attested", "Disputed", "Finalized", "Void"] as const;

export function stateClass(state: number): string {
  return ["open", "attested", "disputed", "finalized", "void"][state] ?? "open";
}

export function fmtDateUtc(ts: number): string {
  return `${new Date(ts * 1000).toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  })} UTC`;
}

export function fmtDurationCompact(totalSecs: number): string {
  const secs = Math.max(0, Math.floor(totalSecs));
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ${secs % 60}s`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `${hrs}h ${mins % 60}m`;
  const days = Math.floor(hrs / 24);
  return `${days}d ${hrs % 24}h`;
}

export function decodeOnchainName(name: number[] | undefined): string {
  if (!name) return "";
  return Buffer.from(name).toString("utf8").replace(/\0+$/, "");
}

export function shortKey(value: string, head = 4, tail = 4): string {
  if (value.length <= head + tail + 1) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}
