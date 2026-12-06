import { estimateSwapOutput, i80f48ToNumber, priceFromReserves } from "@pm-amm/sdk";

export interface MarketMetrics {
  yesProb: number;
  noProb: number;
  yesPoolUsdc: number;
  noPoolUsdc: number;
  totalPoolUsdc: number;
  lEff: number;
  xRaw: number;
  yRaw: number;
  hasLiquidity: boolean;
}

export interface SwapQuote {
  sharesOut: number;
  priceAfter: number;
  priceImpactPct: number;
  maxPayoutUsdc: number;
  feeUsdc: number;
}

const FEE_RATE = 0.02; // pm-AMM charges 2% on USDC leg (1% DAO, 1% creator)

export function computeMarketMetrics(market: any, nowSec: number): MarketMetrics {
  if (!market) {
    return {
      yesProb: 0.5,
      noProb: 0.5,
      yesPoolUsdc: 0,
      noPoolUsdc: 0,
      totalPoolUsdc: 0,
      lEff: 0,
      xRaw: 0,
      yRaw: 0,
      hasLiquidity: false,
    };
  }

  const xRaw = market.reserveYes ? i80f48ToNumber(market.reserveYes) : 0;
  const yRaw = market.reserveNo ? i80f48ToNumber(market.reserveNo) : 0;
  const lZero = market.lZero ? i80f48ToNumber(market.lZero) : 0;
  const endTs = Number(market.endTs?.toString?.() ?? 0);
  const lastAccrualTs = Number(market.lastAccrualTs?.toString?.() ?? 0);

  const remSecs =
    nowSec < endTs
      ? Math.max(1, endTs - nowSec)
      : Math.max(1, endTs - (lastAccrualTs > 0 ? lastAccrualTs : endTs - 60));

  const lEff = lZero > 0 ? lZero * Math.sqrt(remSecs) : 0;
  const hasLiquidity = lZero > 0 && (xRaw > 0 || yRaw > 0);

  let yesProb =
    typeof market.initialPriceBps === "number" && market.initialPriceBps > 0
      ? market.initialPriceBps / 10_000
      : 0.5;

  if (market.resolved) {
    yesProb = market.winningSide === 1 ? 1 : 0;
  } else if (hasLiquidity && lEff > 0) {
    const p = priceFromReserves(xRaw, yRaw, lEff);
    if (Number.isFinite(p)) {
      yesProb = Math.min(0.999, Math.max(0.001, p));
    }
  }

  const yesPoolUsdc = xRaw / 1_000_000;
  const noPoolUsdc = yRaw / 1_000_000;

  return {
    yesProb,
    noProb: 1 - yesProb,
    yesPoolUsdc,
    noPoolUsdc,
    totalPoolUsdc: yesPoolUsdc + noPoolUsdc,
    lEff,
    xRaw,
    yRaw,
    hasLiquidity,
  };
}

export function computeSwapQuote(
  metrics: MarketMetrics,
  amountUsdc: number,
  side: "yes" | "no"
): SwapQuote | null {
  if (!metrics.hasLiquidity || metrics.lEff <= 0 || !Number.isFinite(amountUsdc) || amountUsdc <= 0) {
    return null;
  }
  const feeUsdc = amountUsdc * FEE_RATE;
  const netMicro = Math.max(0, amountUsdc - feeUsdc) * 1_000_000;
  if (netMicro <= 0) return null;

  const est = estimateSwapOutput(metrics.xRaw, metrics.yRaw, metrics.lEff, netMicro, side);
  const sharesOut = est.output / 1_000_000;
  return {
    sharesOut,
    priceAfter: side === "yes" ? est.priceAfter : 1 - est.priceAfter,
    priceImpactPct: est.priceImpact * 100,
    maxPayoutUsdc: sharesOut,
    feeUsdc,
  };
}
