export interface RawJson {
  raw: Uint8Array;
  json: unknown;
  url: string;
  fetchedAt: string;
}

/** Fetch and keep the exact bytes — they are what gets hashed as evidence. */
export async function fetchRawJson(
  url: string,
  headers?: Record<string, string>
): Promise<RawJson> {
  const res = await fetch(url, { redirect: "follow", headers });
  if (!res.ok) throw new Error(`source ${url} returned HTTP ${res.status}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  const text = new TextDecoder().decode(buf);
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`source ${url} did not return JSON`);
  }
  return { raw: buf, json, url: res.url, fetchedAt: new Date().toISOString() };
}

/** Read a dot path like "parsed.0.price.price" (arrays use numeric segments). */
export function pickPath(value: unknown, path?: string): unknown {
  if (!path) return value;
  return path.split(".").reduce<unknown>((acc, segment) => {
    if (acc === null || acc === undefined) return undefined;
    if (Array.isArray(acc)) return acc[Number(segment)];
    if (typeof acc === "object") return (acc as Record<string, unknown>)[segment];
    return undefined;
  }, value);
}

export function toNumber(value: unknown, label: string): number {
  const n = typeof value === "string" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n)) {
    throw new Error(`${label}: expected a finite number, got ${JSON.stringify(value)}`);
  }
  return n;
}
