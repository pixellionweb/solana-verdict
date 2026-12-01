# Specs

Each file is a market resolution spec. The spec is canonicalized with
RFC 8785 (JCS) and hashed; only `sha256(JCS(spec))` is stored on-chain in the
`Spec` account. The keeper matches on-chain specs to these files by hash.

Rules:

- `market` must be the pm-AMM market PDA the spec belongs to;
- `source.kind` is one of `pyth`, `funding`, `http-json`;
- `source.scale` converts the raw source value to human units;
- `rule.threshold` is in human units; the contract stores readings in
  micro-units (value × 1e6);
- `disputeSecs` is the challenge window after the attestation.

`pyth` currently needs a Hermes API key (`PYTH_HERMES_API_KEY`), because the
public endpoint started returning 401; `funding` (Binance) and `http-json` work
without credentials. The `pyth` sample is kept as the integration target.

The keeper writes raw upstream responses to `evidence/<sha256>.json` and the
signed payload to `evidence/<sha256>.attestation.json`; anyone can check them
with `pnpm verify <spec> <evidence> <attestation>`.
