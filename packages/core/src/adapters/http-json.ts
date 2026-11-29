import { fetchRawJson, pickPath, toNumber } from "./fetch.js";
import type { MetricAdapter, Reading } from "./types.js";

/** Generic adapter: any public JSON API + dot path + scale. */
export const httpJsonAdapter: MetricAdapter = {
  kind: "http-json",
  async read(spec): Promise<Reading> {
    const { raw, json, url, fetchedAt } = await fetchRawJson(spec.source.url);
    const picked = pickPath(json, spec.source.pick);
    const value = toNumber(picked, `pick(${spec.source.pick ?? "$"})`) * (spec.source.scale ?? 1);
    return { value, raw, sourceUrl: url, fetchedAt };
  },
};
