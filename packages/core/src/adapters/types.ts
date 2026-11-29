/**
 * A metric source. Adapters are pure I/O: fetch a value, return the raw bytes
 * exactly as received so the evidence hash can be recomputed by anyone.
 */
export interface Reading {
  /** Normalized numeric value (already scaled, see Spec.source.scale). */
  value: number;
  /** Raw bytes of the upstream response. evidence_hash = sha256(raw). */
  raw: Uint8Array;
  /** URL actually fetched (for auditing). */
  sourceUrl: string;
  /** ISO timestamp of the fetch. */
  fetchedAt: string;
}

export interface MetricAdapter {
  readonly kind: string;
  read(spec: {
    source: { url: string; pick?: string; scale?: number; at?: string };
    rule: { op: "gte" | "lte" | "eq"; threshold: number };
  }): Promise<Reading>;
}
