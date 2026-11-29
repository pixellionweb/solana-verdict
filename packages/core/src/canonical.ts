/**
 * RFC 8785 (JCS) canonicalization.
 *
 * The hash of a market spec must be identical in TypeScript, Rust and Go.
 * Any deviation breaks cross-language verification, so this function is
 * covered by golden vectors in tests.
 */
export function canonicalize(value: unknown): string {
  if (value === null) return "null";
  const t = typeof value;
  if (t === "boolean") return value ? "true" : "false";
  if (t === "number") {
    const n = value as number;
    if (!Number.isFinite(n)) throw new Error("JCS: non-finite numbers are not allowed");
    // JSON.stringify already picks the shortest round-trip representation.
    return JSON.stringify(n);
  }
  if (t === "string") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return "[" + value.map((v) => canonicalize(v)).join(",") + "]";
  }
  if (t === "object") {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort(); // UTF-16 code unit order, as required by JCS
    return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalize(obj[k])).join(",") + "}";
  }
  throw new Error(`JCS: unsupported type ${t}`);
}
