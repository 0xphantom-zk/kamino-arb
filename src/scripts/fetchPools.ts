import { rename, writeFile } from "node:fs/promises";
import path from "node:path";

const WSOL_MINT = "So11111111111111111111111111111111111111112";
const RAYDIUM_CPMM_PROGRAM = "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C";
const MIN_TVL_USD = 75_000;
const MAX_PAIRS = 12;

export type DexName = "raydium_cpmm" | "meteora_dlmm" | "pumpswap";

export interface SavedPool {
  pairSymbol: string;
  tokenMint: string;
  wsolMint: string;
  dex: DexName;
  poolAddress: string;
  feeBps: number;
  tvlUsd: number;
  volume24hUsd: number;
}

export interface SavedPoolsFile {
  updatedAt: string;
  totalPairs: number;
  totalPools: number;
  pools: SavedPool[];
}

interface RawPool {
  tokenMint: string;
  tokenSymbol: string;
  dex: DexName;
  poolAddress: string;
  feeBps: number;
  tvlUsd: number;
  volume24hUsd: number;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * 1. Raydium CPMM (API v3)
 * Use /pools/info/mint to filter by WSOL, poolType=all then filter programId.
 */
async function fetchRaydiumCpmm(): Promise<RawPool[]> {
  const url = new URL("https://api-v3.raydium.io/pools/info/mint");
  url.searchParams.set("mint1", WSOL_MINT);
  url.searchParams.set("poolType", "all");
  url.searchParams.set("poolSortField", "liquidity");
  url.searchParams.set("sortType", "desc");
  url.searchParams.set("pageSize", "100");
  url.searchParams.set("page", "1");

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`Raydium HTTP ${res.status}`);
  const json = asRecord(await res.json());
  const data = asRecord(json?.data);
  const rows = data?.data;
  if (!Array.isArray(rows)) {
    throw new Error("Raydium returned an invalid pools response");
  }

  const pools: RawPool[] = [];
  for (const value of rows) {
    const p = asRecord(value);
    if (!p || p.programId !== RAYDIUM_CPMM_PROGRAM) continue;

    const mintA = asRecord(p.mintA);
    const mintB = asRecord(p.mintB);
    const mintAAddress = mintA?.address;
    const mintBAddress = mintB?.address;
    if (typeof mintAAddress !== "string" || typeof mintBAddress !== "string") {
      continue;
    }

    const isMintA = mintAAddress === WSOL_MINT;
    const isMintB = mintBAddress === WSOL_MINT;
    if (isMintA === isMintB) continue;

    const counter = isMintA ? mintB : mintA;
    const tokenMint = isMintA ? mintBAddress : mintAAddress;
    const poolAddress = p.id;
    const tvlUsd = Number(p.tvl ?? 0);
    const feeRate = Number(p.feeRate ?? 0.0025);
    const volume24hUsd = Number(asRecord(p.day)?.volume ?? 0);

    if (
      typeof poolAddress !== "string" ||
      !poolAddress ||
      tvlUsd < MIN_TVL_USD ||
      !Number.isFinite(tvlUsd) ||
      !Number.isFinite(feeRate) ||
      !Number.isFinite(volume24hUsd)
    ) {
      continue;
    }

    pools.push({
      tokenMint,
      tokenSymbol:
        typeof counter?.symbol === "string" && counter.symbol
          ? counter.symbol
          : tokenMint.slice(0, 6),
      dex: "raydium_cpmm",
      poolAddress,
      feeBps: Number((feeRate * 10_000).toFixed(2)),
      tvlUsd: Math.round(tvlUsd),
      volume24hUsd: Math.round(volume24hUsd),
    });
  }
  return pools;
}

/**
 * 2. Meteora DLMM (Data API)
 * Use the Data API's supported filtering and sorting parameter names.
 */
async function fetchMeteoraDlmm(): Promise<RawPool[]> {
  const url = new URL("https://dlmm.datapi.meteora.ag/pools");
  url.searchParams.set("search_term", WSOL_MINT);
  url.searchParams.set("page_size", "100");
  url.searchParams.set("sort_key", "tvl");
  url.searchParams.set("order_by", "desc");

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`Meteora HTTP ${res.status}`);
  const json = asRecord(await res.json());
  const rows = Array.isArray(json?.data) ? json.data : [];

  const pools: RawPool[] = [];
  for (const value of rows) {
    const p = asRecord(value);
    if (!p) continue;

    const tokenX = asRecord(p.token_x);
    const tokenY = asRecord(p.token_y);
    const mintX = tokenX?.address;
    const mintY = tokenY?.address;
    if (
      typeof mintX !== "string" ||
      typeof mintY !== "string" ||
      typeof p.address !== "string"
    ) {
      continue;
    }

    const isMintX = mintX === WSOL_MINT;
    const isMintY = mintY === WSOL_MINT;
    if (!isMintX && !isMintY) continue;

    const counterToken = isMintX ? tokenY : tokenX;
    const counterMint = isMintX ? mintY : mintX;
    const tvlUsd = Number(p.tvl ?? 0);
    if (!counterMint || tvlUsd < MIN_TVL_USD) continue;

    const parts = String(p.name ?? "").split("-");
    const symbol =
      typeof counterToken?.symbol === "string" && counterToken.symbol
        ? counterToken.symbol
        : parts.find((s) => s !== "SOL" && s !== "WSOL") ||
          counterMint.slice(0, 6);

    const config = asRecord(p.pool_config);
    const baseFeePct = Number(config?.base_fee_pct ?? 0.2);
    const volumeObj = asRecord(p.volume);
    const vol24 = Number(volumeObj?.["24h"] ?? 0);

    pools.push({
      tokenMint: counterMint,
      tokenSymbol: symbol,
      dex: "meteora_dlmm",
      poolAddress: p.address,
      feeBps: Number((baseFeePct * 100).toFixed(2)),
      tvlUsd: Math.round(tvlUsd),
      volume24hUsd: Math.round(vol24),
    });
  }
  return pools;
}

/**
 * 3. PumpSwap (DexPaprika Solana Pools Search)
 */
async function fetchPumpSwap(): Promise<RawPool[]> {
  const url = new URL(
    "https://api.dexpaprika.com/networks/solana/pools/search",
  );
  url.searchParams.set("token_address", WSOL_MINT);
  url.searchParams.set("dex_name", "pumpswap");
  url.searchParams.set("order_by", "liquidity_usd");
  url.searchParams.set("sort", "desc");
  url.searchParams.set("limit", "100");

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`DexPaprika HTTP ${res.status}`);
  const json = asRecord(await res.json());
  const rows = Array.isArray(json?.results) ? json.results : [];

  const pools: RawPool[] = [];
  for (const value of rows) {
    const p = asRecord(value);
    if (!p) continue;

    const tokens = Array.isArray(p.tokens)
      ? p.tokens.map(asRecord).filter((token) => token !== undefined)
      : [];
    const hasWsol = tokens.some((token) => token.id === WSOL_MINT);
    const counter = tokens.find(
      (token) => typeof token.id === "string" && token.id !== WSOL_MINT,
    );
    const counterAddr = counter?.id;
    const poolAddress = p.id;
    const tvlUsd = Number(p.liquidity_usd ?? 0);
    const vol24 = Number(p.volume_usd_24h ?? 0);
    if (
      !hasWsol ||
      typeof counterAddr !== "string" ||
      typeof poolAddress !== "string" ||
      !poolAddress ||
      !Number.isFinite(tvlUsd) ||
      tvlUsd < MIN_TVL_USD ||
      !Number.isFinite(vol24)
    ) {
      continue;
    }

    pools.push({
      tokenMint: counterAddr,
      tokenSymbol: counterAddr.slice(0, 6),
      dex: "pumpswap",
      poolAddress,
      feeBps: 25, // PumpSwap standard 0.25%
      tvlUsd: Math.round(tvlUsd),
      volume24hUsd: Math.round(vol24),
    });
  }
  return pools;
}

export async function fetchAndSavePools(): Promise<SavedPoolsFile> {
  const [rayRes, metRes, pumpRes] = await Promise.allSettled([
    fetchRaydiumCpmm(),
    fetchMeteoraDlmm(),
    fetchPumpSwap(),
  ]);

  const raydiumPools = rayRes.status === "fulfilled" ? rayRes.value : [];
  const meteoraPools = metRes.status === "fulfilled" ? metRes.value : [];
  const pumpPools = pumpRes.status === "fulfilled" ? pumpRes.value : [];

  if (rayRes.status === "rejected")
    console.warn("[Raydium] Warning:", rayRes.reason);
  if (metRes.status === "rejected")
    console.warn("[Meteora] Warning:", metRes.reason);
  if (pumpRes.status === "rejected")
    console.warn("[PumpSwap] Warning:", pumpRes.reason);

  if (
    rayRes.status === "rejected" &&
    metRes.status === "rejected" &&
    pumpRes.status === "rejected"
  ) {
    throw new Error(
      "All pool providers failed; pools.config.json was not updated",
    );
  }

  const byToken = new Map<string, RawPool[]>();
  for (const pool of [...raydiumPools, ...meteoraPools, ...pumpPools]) {
    const list = byToken.get(pool.tokenMint) ?? [];
    list.push(pool);
    byToken.set(pool.tokenMint, list);
  }

  const matchedPairs: Array<{
    tokenMint: string;
    tokenSymbol: string;
    combinedTvlUsd: number;
    pools: RawPool[];
  }> = [];

  for (const [tokenMint, list] of byToken.entries()) {
    const bestPerDex = new Map<DexName, RawPool>();
    for (const p of list) {
      const existing = bestPerDex.get(p.dex);
      if (!existing || p.tvlUsd > existing.tvlUsd) {
        bestPerDex.set(p.dex, p);
      }
    }

    if (bestPerDex.size >= 2) {
      const selected = [...bestPerDex.values()];
      matchedPairs.push({
        tokenMint,
        tokenSymbol: selected[0].tokenSymbol,
        combinedTvlUsd: selected.reduce((sum, p) => sum + p.tvlUsd, 0),
        pools: selected,
      });
    }
  }

  matchedPairs.sort((a, b) => b.combinedTvlUsd - a.combinedTvlUsd);
  const topPairs = matchedPairs.slice(0, MAX_PAIRS);

  const savedPools: SavedPool[] = topPairs.flatMap((pair) =>
    pair.pools.map((p) => ({
      pairSymbol: `WSOL/${pair.tokenSymbol}`,
      tokenMint: pair.tokenMint,
      wsolMint: WSOL_MINT,
      dex: p.dex,
      poolAddress: p.poolAddress,
      feeBps: p.feeBps,
      tvlUsd: p.tvlUsd,
      volume24hUsd: p.volume24hUsd,
    })),
  );

  const output: SavedPoolsFile = {
    updatedAt: new Date().toISOString(),
    totalPairs: topPairs.length,
    totalPools: savedPools.length,
    pools: savedPools,
  };

  const finalPath = path.resolve(process.cwd(), "pools.config.json");
  const tempPath = path.resolve(process.cwd(), "pools.config.tmp.json");
  await writeFile(tempPath, JSON.stringify(output, null, 2), "utf8");
  await rename(tempPath, finalPath);

  console.table(
    savedPools.map((p) => ({
      Pair: p.pairSymbol,
      DEX: p.dex,
      Pool: `${p.poolAddress.slice(0, 6)}...${p.poolAddress.slice(-6)}`,
      "Fee (bps)": p.feeBps,
      "TVL ($)": p.tvlUsd.toLocaleString(),
      "24h Vol ($)": p.volume24hUsd.toLocaleString(),
    })),
  );

  console.log(
    `✅ Atomically saved ${savedPools.length} pools (${topPairs.length} pairs) to ${finalPath}`,
  );
  return output;
}

fetchAndSavePools().catch((err) => {
  console.error("Pool fetch failed:", err);
  process.exit(1);
});
