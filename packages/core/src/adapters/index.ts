import type { MetricAdapter } from "./types.js";
import { pythAdapter } from "./pyth.js";
import { fundingAdapter } from "./funding.js";
import { httpJsonAdapter } from "./http-json.js";

export const adapters: Record<string, MetricAdapter> = {
  pyth: pythAdapter,
  funding: fundingAdapter,
  "http-json": httpJsonAdapter,
};

export function getAdapter(kind: string): MetricAdapter {
  const adapter = adapters[kind];
  if (!adapter) throw new Error(`unknown adapter: ${kind}`);
  return adapter;
}
