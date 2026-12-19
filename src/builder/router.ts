import type { Address, IInstruction, KeyPairSigner } from "@solana/kit";

export interface ArbRoute {
  swapInstructions: IInstruction[];
  lookupTableAddresses: Address[];
  expectedOutLamports: bigint;
}

/**
 * Milestone 1 stub: returns empty swap legs to test flash borrow + repay round-trip.
 * Milestone 2: replace with Jupiter `/quote` + `/swap-instructions` or direct pool swaps.
 */
export async function findArbRoute(
  _signer: KeyPairSigner,
  borrowAmountLamports: bigint,
): Promise<ArbRoute | null> {
  return {
    swapInstructions: [],
    lookupTableAddresses: [],
    expectedOutLamports: borrowAmountLamports,
  };
}
