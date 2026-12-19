import { Decimal } from "decimal.js";
import {
  getFlashLoanInstructions,
  KaminoMarket,
  PROGRAM_ID,
  type KaminoReserve,
} from "@kamino-finance/klend-sdk";
import {
  findAssociatedTokenPda,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";
import {
  none,
  type Address,
  type IInstruction,
  type KeyPairSigner,
} from "@solana/kit";
import { CONFIG, rpc } from "../config/env.js";

export interface KaminoFlashContext {
  market: KaminoMarket;
  wsolReserve: KaminoReserve;
  lendingMarketAuthority: Address;
  userWsolAta: Address;
}

export async function initKaminoContext(
  signer: KeyPairSigner,
): Promise<KaminoFlashContext> {
  const market = await KaminoMarket.load(rpc, CONFIG.kaminoMarketAddress, 400);
  if (!market) throw new Error("Failed to load Kamino market");

  await market.loadReserves();
  const wsolReserve = market.getReserveByMint(CONFIG.wsolMint);
  if (!wsolReserve) throw new Error("WSOL reserve not found in Kamino market");

  const lendingMarketAuthority = await market.getLendingMarketAuthority();
  const [userWsolAta] = await findAssociatedTokenPda({
    mint: CONFIG.wsolMint,
    owner: signer.address,
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  });

  return {
    market,
    wsolReserve,
    lendingMarketAuthority,
    userWsolAta,
  };
}

export function buildKaminoFlashLoanIxs(
  ctx: KaminoFlashContext,
  signer: KeyPairSigner,
  amountLamports: bigint,
  borrowIxIndex: number,
): { flashBorrowIx: IInstruction; flashRepayIx: IInstruction } {
  return getFlashLoanInstructions({
    borrowIxIndex,
    userTransferAuthority: signer,
    lendingMarketAuthority: ctx.lendingMarketAuthority,
    lendingMarketAddress: ctx.market.getAddress(),
    reserve: ctx.wsolReserve,
    amountLamports: new Decimal(amountLamports.toString()),
    destinationAta: ctx.userWsolAta,
    referrerAccount: none(),
    referrerTokenState: none(),
    programId: PROGRAM_ID,
  });
}
