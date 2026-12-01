import { fetchRawJson, pickPath, toNumber } from "./fetch.js";
import type { MetricAdapter, Reading } from "./types.js";

/**
 * Perp funding rate. Default source is Binance's public premiumIndex:
 *   GET /fapi/v1/premiumIndex?symbol=SOLUSDT -> { lastFundingRate: "-0.00008012" }
 * scale = 100 converts the raw rate into percent per interval.
 */
export const fundingAdapter: MetricAdapter = {
  kind: "funding",
  async read(spec): Promise<Reading> {
    const { raw, json, url, fetchedAt } = await fetchRawJson(spec.source.url);
    const picked = pickPath(json, spec.source.pick ?? "lastFundingRate");
    const value = toNumber(picked, "lastFundingRate") * (spec.source.scale ?? 100);
    return { value, raw, sourceUrl: url, fetchedAt };
  },
};
