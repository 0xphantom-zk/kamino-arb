import "dotenv/config";
import bs58 from "bs58";
import {
  address,
  createKeyPairSignerFromBytes,
  createSolanaRpc,
  type Address,
  type KeyPairSigner,
} from "@solana/kit";

function requireEnv(key: string): string {
  const val = process.env[key];
  if (!val) throw new Error(`Missing required env variable: ${key}`);
  return val;
}

export const CONFIG = {
  rpcUrl: requireEnv("RPC_URL"),
  jitoBlockEngineUrl: requireEnv("JITO_BLOCK_ENGINE_URL"),
  kaminoMarketAddress: address(requireEnv("KAMINO_MARKET_ADDRESS")),
  wsolMint: address(requireEnv("WSOL_MINT")),
  usdcMint: address(requireEnv("USDC_MINT")),
  borrowAmountLamports: BigInt(
    process.env.BORROW_AMOUNT_LAMPORTS ?? "1000000000",
  ),
  minNetProfitLamports: BigInt(process.env.MIN_NET_PROFIT_LAMPORTS ?? "50000"),
  jitoTipLamports: BigInt(process.env.JITO_TIP_LAMPORTS ?? "10000"),
  cuLimit: Number(process.env.COMPUTE_UNIT_LIMIT ?? "400000"),
  cuPriceMicroLamports: BigInt(
    process.env.COMPUTE_UNIT_PRICE_MICROLAMPORTS ?? "1000",
  ),
  dryRun: process.env.DRY_RUN !== "false",
};

export const rpc = createSolanaRpc(CONFIG.rpcUrl);

export async function loadWalletSigner(): Promise<KeyPairSigner> {
  const secretBytes = bs58.decode(requireEnv("PRIVATE_KEY_BASE58"));
  return createKeyPairSignerFromBytes(secretBytes);
}
