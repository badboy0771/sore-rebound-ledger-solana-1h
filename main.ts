// Sore Rebound Ledger — hourly Solana paper bot (bars-replay/v1).
//
// The ledger stays in cash unless the tape pays it to move. On the first
// tradable bar a 1.0% probe is spread evenly across the universe and sold
// 15 bars later: it pins the starting line and keeps the trade ledger
// honest without risking real size. Real money only follows a washout —
// a symbol that has slid more than 3.4% across the trailing 24 hourly
// bars and whose last 3 bars have already rebounded by over 0.5% earns a
// 23%-of-equity line (three at most, deepest dislocation first). A dip
// line is closed on +2.2% take-profit, -3.2% stop, a 2.0% trailing stop
// from the best close since entry, or after 27 bars, whichever hits
// first.
//
// Afternoon-regime sleeve: every 3 bars the bot checks whether the whole
// universe is actually rising — equal-weight index up more than 2.2%
// since the window opened, at least 5 of 7 names up over 12 bars, mean
// 12-bar move above +0.45%. When all three hold, the strongest momentum
// name gets a 17% line with a 2.6% trailing stop and no take-profit, so
// a rising final window is ridden rather than watched from cash. In a
// falling window that gate stays shut and the ledger waits.
//
// Deterministic by construction: closes only, no clock, no randomness,
// no network, no lookahead beyond the bars already delivered.
import { runBars, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const PROBE_TOTAL = 0.010; // fraction of equity spread over the universe
const PROBE_HOLD = 15; // bars before the probe is sold
const DIP_LOOKBACK = 24; // bars over which the washout is measured
const DIP_DROP = 0.034; // required trailing drop before a dip qualifies
const DIP_TURN = 0.005; // required 3-bar rebound before buying the dip
const DIP_SIZE = 0.23; // fraction of equity per dip line (cap is 25%)
const MAX_LINES = 3; // concurrent non-probe lines
const TAKE_PROFIT = 0.022;
const STOP_LOSS = 0.032;
const TRAIL_DIP = 0.020;
const TRAIL_MOM = 0.026;
const MAX_HOLD = 27;
const MOM_SIZE = 0.17;
const MOM_EVERY = 3; // regime check cadence, in bars
const SLIPPAGE_BPS = 300;
const MIN_NOTIONAL = 5_000_000n; // under $5 the fees eat the idea

type Kind = 'probe' | 'dip' | 'mom';
interface Line { kind: Kind; seq: number; price: number; peak: number }

const closes = new Map<string, number[]>(); // symbol -> closes, one per batch
const firstClose = new Map<string, number>();
const lines = new Map<string, Line>();
let probed = false;

/** Trailing return over `bars` closes, or null without enough history. */
function trailing(symbol: string, bars: number): number | null {
  const h = closes.get(symbol) ?? [];
  if (h.length <= bars || h[h.length - 1 - bars] <= 0) return null;
  return h[h.length - 1] / h[h.length - 1 - bars] - 1;
}

await runBars({
  onBatch(state: BarsState) {
    const symbols = state.hello.symbols.map((s) => s.symbol);
    for (const symbol of symbols) {
      const close = state.close(symbol);
      if (close !== null) {
        const h = closes.get(symbol) ?? [];
        h.push(Number(close));
        closes.set(symbol, h);
        if (!firstClose.has(symbol)) firstClose.set(symbol, Number(close));
      }
    }
    if (state.warmingUp) return [];
    const seq = state.seq;
    const equity = Number(state.equity);
    const orders: OrderInput[] = [];
    const exiting = new Set<string>();

    // Refresh peaks and close any line whose exit rule has fired.
    for (const [symbol, rec] of [...lines]) {
      const held = state.positions.get(symbol);
      const closeBig = state.close(symbol);
      if (!held || held.qty <= 0n || closeBig === null) {
        // A fill can lag one bar behind the order; only drop stale lines.
        if (seq - rec.seq > 1) lines.delete(symbol);
        continue;
      }
      const close = Number(closeBig);
      rec.peak = Math.max(rec.peak, close);
      const gain = rec.price > 0 ? close / rec.price - 1 : 0;
      const trail = rec.kind === 'dip' ? TRAIL_DIP : TRAIL_MOM;
      const age = seq - rec.seq;
      const leave =
        (rec.kind === 'dip' && gain >= TAKE_PROFIT) ||
        (rec.kind !== 'probe' && gain <= -STOP_LOSS) ||
        (rec.kind !== 'probe' && close / rec.peak - 1 <= -trail) ||
        age >= (rec.kind === 'probe' ? PROBE_HOLD : MAX_HOLD);
      if (leave) {
        orders.push({ side: 'sell', symbol, qty: held.qty, max_slippage_bps: SLIPPAGE_BPS });
        exiting.add(symbol);
        lines.delete(symbol);
      }
    }
    const buy = (symbol: string, fraction: number, kind: Kind): boolean => {
      const room = state.weightRoom(symbol);
      let notional = BigInt(Math.floor(equity * fraction));
      if (notional > room) notional = room;
      if (notional > state.cash) notional = state.cash;
      if (notional < MIN_NOTIONAL) return false;
      const closeBig = state.close(symbol);
      if (closeBig === null) return false;
      orders.push({ side: 'buy', symbol, notional_quote_units: notional, max_slippage_bps: SLIPPAGE_BPS });
      const close = Number(closeBig);
      lines.set(symbol, { kind, seq, price: close, peak: close });
      return true;
    };

    // First tradable bar: the small equal-weight probe across the universe.
    if (!probed) {
      const priced = symbols.filter((s) => state.close(s) !== null);
      if (priced.length > 0) {
        probed = true;
        for (const symbol of priced) buy(symbol, PROBE_TOTAL / priced.length, 'probe');
      }
      return orders;
    }

    const active = [...lines.keys()].filter((s) => !exiting.has(s));
    let slots = MAX_LINES - active.filter((s) => lines.get(s)!.kind !== 'probe').length;
    const probeGone = [...lines.values()].every((rec) => rec.kind !== 'probe');

    // Washout entries: deepest 24-bar dislocation first, rebound confirmed.
    if (probeGone && slots > 0) {
      const candidates: { drop: number; symbol: string }[] = [];
      for (const symbol of symbols) {
        if (lines.has(symbol)) continue;
        const drop = trailing(symbol, DIP_LOOKBACK);
        const turn = trailing(symbol, 3);
        if (drop !== null && turn !== null && drop < -DIP_DROP && turn > DIP_TURN) {
          candidates.push({ drop, symbol });
        }
      }
      candidates.sort((a, b) => a.drop - b.drop || (a.symbol < b.symbol ? -1 : 1));
      for (const { symbol } of candidates.slice(0, slots)) {
        if (buy(symbol, DIP_SIZE, 'dip')) slots -= 1;
      }
    }

    // Rising-regime sleeve: ride the strongest name while breadth confirms.
    if (probeGone && slots > 0 && seq % MOM_EVERY === 0) {
      const moves = new Map(symbols.map((s) => [s, trailing(s, 12)] as const));
      const known = [...moves.values()].filter((m): m is number => m !== null);
      if (known.length === symbols.length) {
        const breadth = known.filter((m) => m > 0).length;
        const meanMove = known.reduce((a, b) => a + b, 0) / known.length;
        let indexSum = 0;
        let indexCount = 0;
        for (const s of symbols) {
          const first = firstClose.get(s);
          const closeBig = state.close(s);
          if (first !== undefined && closeBig !== null) {
            indexSum += Number(closeBig) / first - 1;
            indexCount += 1;
          }
        }
        const index = indexCount > 0 ? indexSum / indexCount : 0;
        if (breadth >= 5 && meanMove > 0.0045 && index > 0.022) {
          const ranked = [...symbols].sort((a, b) => (moves.get(b) ?? 0) - (moves.get(a) ?? 0));
          for (const symbol of ranked) {
            if (slots <= 0) break;
            if (!lines.has(symbol) && buy(symbol, MOM_SIZE, 'mom')) slots -= 1;
          }
        }
      }
    }
    return orders;
  },
});
