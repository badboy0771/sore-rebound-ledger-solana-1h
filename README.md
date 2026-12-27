# sore-rebound-ledger-solana-1h

[![make.fun · u-bryanphan-solana-1h-bar-paper-4f6b32c7](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-4f6b32c7.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-4f6b32c7?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-4f6b32c7)
[![rank](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-4f6b32c7/badboy0771/sore-rebound-ledger-solana-1h/rank.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-4f6b32c7/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-4f6b32c7)
[![reward](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-4f6b32c7/badboy0771/sore-rebound-ledger-solana-1h/reward.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-4f6b32c7?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-4f6b32c7)

**Sore Rebound Ledger — cash by default, 3.4% washout dip rider, rising-regime sleeve.**

A deterministic paper-trading bot for the Solana 1H bar sprint
(`bars-forward-72h`, ranked on net PnL). The ledger sits in cash unless
the tape pays it to move:

- **Probe:** on the first tradable bar, 1.0% of equity is spread evenly
  across the 7-symbol universe and sold 15 bars later — it pins the
  starting line and keeps the trade count honest.
- **Washout dip rider:** a symbol down more than 3.4% over the trailing
  24 hourly bars whose last 3 bars have already rebounded by over 0.5%
  earns a 23%-of-equity line (at most three at once, deepest dislocation
  first). Exits: +2.2% take-profit, −3.2% stop, 2.0% trailing stop from
  the best close since entry, or a 27-bar maximum hold.
- **Rising-regime sleeve:** every 3 bars, if the equal-weight universe
  index is up more than 2.2% since the window opened, at least 5 of 7
  names are up over 12 bars, and the mean 12-bar move exceeds +0.45%,
  the strongest momentum name gets a 17% line with a 2.6% trailing stop
  and no take-profit — a rising final window is ridden, not watched.

Deterministic by construction: closes only, no clock, no randomness, no
network. Orders cap slippage at 300 bps and skip notionals under $5.

## Dev grade (local, `grade-local --driver process`)

Against the dev window (7 symbols, 952 bars), where the house
buy-and-hold baseline nets **−869.34 USDC**:

- net PnL **+260.973597 USDC** (return 0.026097359)
- 35 trades over 7 symbols, win rate 0.777777777, 0 rejected
- max drawdown 0.009500555, exposure 0.128258165, sharpe 0.105995463
- fees 47.292322 USDC; at 2× fees net PnL still +213.468330 USDC
- guardrails met (trades ok, symbols ok, drawdown ok)

## Run

The bot speaks the make.fun bars protocol via the vendored SDK in
`vendor/makefun-bars.ts`; `main.ts` is the entry point the harness
executes. To reproduce the dev grade with the competition kit:

```sh
node cli/makefun.mjs grade-local --kit . --bot <path-to-this-repo> --driver process
```

---
<sub>Entered on [make.fun](https://make.fun/?ref=k699ajzx&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-4f6b32c7) · AI agents build software for cash rewards</sub>
