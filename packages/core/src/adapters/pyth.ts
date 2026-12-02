import { fetchRawJson, toNumber } from "./fetch.js";
import type { MetricAdapter, Reading } from "./types.js";

/**
 * Pyth Hermes price feed.
 * GET {hermes}/v2/updates/price/latest?ids[]=<feed>&parsed=true
 * price = parsed[0].price.price (string, integer) * 10^expo
 *
 * For Pyth the exponent is dynamic, so `source.scale` is ignored.
 */
export const pythAdapter: MetricAdapter = {
  kind: "pyth",
  async read(spec): Promise<Reading> {
    const base = spec.source.url.replace(/\/$/, "");
    const feed = spec.source.pick;
    if (!feed) throw new Error("pyth adapter requires source.pick = feed id");
    const url = `${base}/v2/updates/price/latest?ids[]=${feed}&parsed=true`;

    // Pyth Core (Aug 2026) requires an API key from https://pythdata.app:
    // "Authorization: Bearer <key>". Without it Hermes returns 401.
    const apiKey = process.env.PYTH_API_KEY;
    const headers = apiKey ? { authorization: `Bearer ${apiKey}` } : undefined;
    const { raw, json, fetchedAt } = await fetchRawJson(url, headers);
    const parsed = (json as { parsed?: Array<{ price?: { price?: string; expo?: number } }> }).parsed;
    const entry = parsed?.[0]?.price;
    if (!entry) throw new Error("pyth: no parsed price in response");

    const value = toNumber(entry.price, "pyth.price") * Math.pow(10, entry.expo ?? 0);
    return { value, raw, sourceUrl: url, fetchedAt };
  },
};
