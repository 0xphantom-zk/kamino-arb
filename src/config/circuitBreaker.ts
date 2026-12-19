export class CircuitBreaker {
  private consecutiveFailures = 0;
  private cumulativeLossLamports = 0n;
  private trippedReason: string | null = null;

  constructor(
    private readonly maxConsecutiveFailures = 5,
    private readonly maxDailyLossLamports = 50_000_000n, // 0.05 SOL cap
  ) {}

  canExecute(): boolean {
    return this.trippedReason === null;
  }

  getStatus(): string {
    return this.trippedReason ?? "OK";
  }

  recordSuccess(netProfitLamports: bigint) {
    this.consecutiveFailures = 0;
    if (netProfitLamports < 0n) {
      this.cumulativeLossLamports += -netProfitLamports;
      if (this.cumulativeLossLamports >= this.maxDailyLossLamports) {
        this.trippedReason = `Max daily loss reached (${this.cumulativeLossLamports} lamports)`;
      }
    }
  }

  recordFailure(err: unknown) {
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= this.maxConsecutiveFailures) {
      this.trippedReason = `Tripped after ${this.consecutiveFailures} consecutive failures: ${String(err)}`;
    }
  }
}
