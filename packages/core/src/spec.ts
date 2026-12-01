import { z } from "zod";
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex } from "@noble/hashes/utils";
import { canonicalize } from "./canonical.js";

export const SourceSchema = z.object({
  kind: z.enum(["pyth", "funding", "http-json"]),
  url: z.string().url(),
  /** Dot path to the value inside the JSON response, e.g. "parsed.0.price.price". */
  pick: z.string().optional(),
  /** Multiply the raw value by this before comparing (e.g. 100 for a rate -> %). */
  scale: z.number().positive().default(1),
  /** ISO timestamp the reading must be taken at. */
  at: z.string().datetime(),
});

export const RuleSchema = z.object({
  op: z.enum(["gte", "lte", "eq"]),
  threshold: z.number(),
});

export const SpecSchema = z.object({
  v: z.literal(1),
  market: z.string().min(32),
  question: z.string().min(8).max(200),
  source: SourceSchema,
  rule: RuleSchema,
  disputeSecs: z.number().int().min(60).max(7 * 24 * 3600),
});

export type Spec = z.infer<typeof SpecSchema>;

/**
 * The on-chain `reading: i64` and every rule threshold are expressed in
 * micro-units of the normalized value: reading = round(value * 1e6).
 * Integer comparison keeps TS, Rust and Go results identical.
 */
export const READING_SCALE = 1_000_000;

export function readingFromValue(value: number): number {
  const scaled = Math.round(value * READING_SCALE);
  if (!Number.isSafeInteger(scaled)) {
    throw new Error(`reading ${value} is outside the safe integer range`);
  }
  return scaled;
}

export function thresholdReading(threshold: number): number {
  return Math.round(threshold * READING_SCALE);
}

/** sha256(JCS(spec)) — the value stored on-chain. */
export function hashSpec(spec: Spec): string {
  return bytesToHex(sha256(new TextEncoder().encode(canonicalize(spec))));
}

export function parseSpec(input: unknown): Spec {
  return SpecSchema.parse(input);
}

/** Apply the rule to a reading already expressed in micro-units. */
export function applyRule(reading: number, rule: Spec["rule"]): 0 | 1 {
  const threshold = thresholdReading(rule.threshold);
  switch (rule.op) {
    case "gte":
      return reading >= threshold ? 1 : 0;
    case "lte":
      return reading <= threshold ? 1 : 0;
    case "eq":
      return reading === threshold ? 1 : 0;
  }
}
