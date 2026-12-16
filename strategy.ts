// Pullback-entry momentum bot for the Dec 15 pump.fun paper sprint.
//
// The shape of this market drives every choice below. A buy in one
// batch may spend at most 1% of a coin's real SOL reserve, so a
// position is never opened at full size: it is assembled tranche by
// tranche across batches while the move is still alive. Starting
// capital is 10 SOL and the score is net PnL, so the only path to a
// large number is to find a coin that is already moving violently,
// get a seed into it, and then let banked profit from that same coin
// fund a much larger cost basis in it. Spreading thin across many
// quiet coins cannot compound; the per-batch cap starves it.
//
// Entry therefore demands proof of violence plus a small give-back:
// price at least 120% above where it sat roughly 200 slots ago, yet
// currently 8-15% below its peak print. Buying the peak print itself
// means paying the top tick of the first buying wave and absorbing
// the first pullback at full seed size. Waiting for a deeper dip is
// worse, not safer: on a bonding curve a coin that has surrendered
// more than ~15% of its peak is usually starting its dump, and the
// forward return of deep-dip coins is negative. The narrow band is
// the point. Most batches nothing qualifies, and that is expected —
// the signal is scarce, so entries are scarce.
//
// Around that core sit four supporting mechanisms:
//   * a breadth lane that seeds small positions in merely-active
//     coins until 24 coins have round-tripped, purely so the
//     20-coin guardrail is never the reason a good window scores 0;
//   * winner tiers: the cost target for a held coin steps up as a
//     fraction of marked equity each time its best mark multiple
//     crosses a rung, so size follows demonstrated payoff instead
//     of hope;
//   * partial banks at mark rungs plus a small periodic skim once
//     the mark is well over cost, recycling cash for the next seed
//     while a stub keeps riding;
//   * exits that cut losers (hard stop vs cost, reserve collapse,
//     flow reversal, stale tape, time stop) and a trailing exit
//     that only arms after the position has already proven itself.
//
// A drawdown brake shrinks cost targets when marked equity falls
// well below its running peak. It sizes risk down; it does not
// force exits, because the trough is usually a mark plunge on open
// positions and selling into it locks in exactly the loss the
// trailing exit exists to avoid.
//
// Sells are chunked so the quoted SOL out stays under the coin's
// real reserve; the harness rejects a sell whose quote exceeds it.
// Decisions read batch slots and events only — no clock, no
// environment, no randomness, no network — so a replay of the same
// batches always produces the same orders.

import type { Batch, BotState, OrderInput } from './vendor/makefun-bot.ts';

export interface Params {
  // Main entry filter. Sentinels: maxAge 0 = no age limit,
  // ret50Min / ret200Min / flowRMin at -9 = that check is off.
  rMin: number;
  rMax: number;
  minTrades: number;
  minBuyers: number;
  minBuyShare: number;
  flowMin: number;
  flowHalfLife: number;
  maxAge: number;
  launchMultMin: number;
  dipMin: number;
  dipMax: number;
  ret50Min: number;
  ret200Min: number;
  flowRMin: number;
  maxPositions: number;
  reentryCooldown: number;
  // Sizing. A fresh position targets seedFrac of marked equity
  // (seedFloor SOL at minimum); tierFracs[i] replaces that fraction
  // once the best mark multiple has reached tierMarks[i].
  seedFrac: number;
  seedFloor: number;
  tierMarks: number[];
  tierFracs: number[];
  capUse: number;
  buyEvery: number;
  addMaxMult: number;
  addFlowMin: number;
  addDipMax: number;
  cashReserveFrac: number;
  // Profit taking. bankFrac of the position is sold the first time
  // the mark crosses each bankMarks rung; rungs may repeat after a
  // further bankRepeatMult price push, at least bankRepeatEvery
  // slots apart. Skim sells skimFrac every skimEvery slots while
  // the mark is at least skimArmMult and skimPct over cost.
  bankMarks: number[];
  bankFrac: number;
  skimPct: number;
  skimArmMult: number;
  skimFrac: number;
  skimEvery: number;
  bankRepeat: number;
  bankRepeatMult: number;
  bankRepeatEvery: number;
  // Exits.
  stopMult: number;
  trailArmMult: number;
  trailDrop: number;
  rExit: number;
  flowExit: number;
  staleSlots: number;
  timeStop: number;
  timeStopMult: number;
  // Breadth lane for the round-trip guardrail. breadthScoreFlow 1
  // ranks breadth candidates by flow instead of sending them last.
  breadthTarget: number;
  breadthFrac: number;
  breadthFlow: number;
  breadthTrades: number;
  breadthBuyers: number;
  breadthRMin: number;
  breadthRMax: number;
  breadthAge: number;
  breadthScoreFlow: number;
  // Drawdown brake: cost targets scale by brakeF1 once equity
  // drawdown passes brakeDd1, by brakeF2 past brakeDd2. New entries
  // stop entirely past entryDdStop (9 = never).
  brakeDd1: number;
  brakeF1: number;
  brakeDd2: number;
  brakeF2: number;
  entryDdStop: number;
}

export const DEFAULT_PARAMS: Params = {
  // Violent momentum, bought on the 8-15% pullback, on a coin with
  // 4-60 SOL of real reserve: below 4 the 1% cap makes tranches
  // too small to matter, above 60 the move is usually mature.
  rMin: 4,
  rMax: 60,
  minTrades: 25,
  minBuyers: 15,
  minBuyShare: 0.5,
  flowMin: 0.8,
  flowHalfLife: 250,
  maxAge: 3000,
  launchMultMin: 1,
  dipMin: 0.85,
  dipMax: 0.92,
  ret50Min: -9,
  ret200Min: 1.2,
  flowRMin: -9,
  maxPositions: 5,
  reentryCooldown: 400,
  // Seed at a quarter of equity; a proven runner may grow to 180%
  // of equity in cost. Adds stop once price is over 1.65x the
  // position's average cost — late tranches bought near the top
  // are the ones underwater when the trailing exit fires — and
  // adds need live inflow, not just a high mark.
  seedFrac: 0.25,
  seedFloor: 2,
  tierMarks: [1.4, 2.0, 3.0, 4.5],
  tierFracs: [0.12, 0.35, 0.9, 1.8],
  capUse: 1.0,
  buyEvery: 1,
  addMaxMult: 1.65,
  addFlowMin: 0.5,
  addDipMax: 0.7,
  cashReserveFrac: 0.03,
  // Bank 30% at each rung from 1.5x up; skim a further 15% every
  // 3 slots once the mark is past 1.8x. Harvesting earlier or
  // harder starves the compounding that pays for everything.
  bankMarks: [1.5, 2, 3, 5, 8],
  bankFrac: 0.3,
  skimPct: 0.1,
  skimArmMult: 1.8,
  skimFrac: 0.15,
  skimEvery: 3,
  bankRepeat: 1,
  bankRepeatMult: 1.25,
  bankRepeatEvery: 20,
  // Cut at 0.68x cost. Trail 25% under peak price, but only after
  // a 1.8x best mark: entries start below the peak, so a tighter
  // or earlier trail reads a normal second pullback as reversal.
  stopMult: 0.68,
  trailArmMult: 1.8,
  trailDrop: 0.25,
  rExit: 1.2,
  flowExit: -8,
  staleSlots: 3000,
  timeStop: 350,
  timeStopMult: 1.05,
  breadthTarget: 24,
  breadthFrac: 0.02,
  breadthFlow: 0.8,
  breadthTrades: 25,
  breadthBuyers: 15,
  breadthRMin: 4,
  breadthRMax: 60,
  breadthAge: 3000,
  breadthScoreFlow: 0,
  brakeDd1: 0.2,
  brakeF1: 0.4,
  brakeDd2: 0.32,
  brakeF2: 0.2,
  entryDdStop: 9,
};

const LAMPORTS = 1e9;
const NEVER = -1e9;

// Everything the bot remembers about one mint across batches.
interface CoinTrack {
  bornSlot: number;
  launchPx: number;
  tradeCount: number;
  buyCount: number;
  buyerSet: Set<string>;
  // Signed SOL flow, exponentially decayed toward the slot it was
  // last updated at; read it through flowAt() for the current slot.
  flowSol: number;
  flowAtSlot: number;
  peakPx: number;
  lastTradeAt: number;
  // Position bookkeeping, reset each time a fresh entry is opened.
  enteredAt: number;
  lastBuyAt: number;
  lastSkimAt: number;
  exitedAt: number;
  heldBefore: boolean;
  bestMarkMult: number;
  bankedRungs: Set<number>;
  lastBankPx: number;
  lastBankAt: number;
  cooldownSlots: number;
  // Recent trade prices for lookback returns. pxHist[histStart..]
  // is the live window; older entries are pruned lazily.
  pxHist: { slot: number; price: number }[];
  histStart: number;
}

function freshTrack(slot: number): CoinTrack {
  return {
    bornSlot: slot,
    launchPx: 0,
    tradeCount: 0,
    buyCount: 0,
    buyerSet: new Set(),
    flowSol: 0,
    flowAtSlot: slot,
    peakPx: 0,
    lastTradeAt: slot,
    enteredAt: -1,
    lastBuyAt: NEVER,
    lastSkimAt: NEVER,
    exitedAt: NEVER,
    heldBefore: false,
    bestMarkMult: 0,
    bankedRungs: new Set(),
    lastBankPx: 0,
    lastBankAt: NEVER,
    cooldownSlots: 400,
    pxHist: [],
    histStart: 0,
  };
}

// Return of `price` against the last trade at or before
// slot-horizon, or -9 when the tape does not reach that far back.
function lookbackReturn(t: CoinTrack, slot: number, horizon: number, price: number): number {
  const target = slot - horizon;
  let lo = t.histStart;
  let hi = t.pxHist.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (t.pxHist[mid]!.slot <= target) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (found < 0) return -9;
  const base = t.pxHist[found]!.price;
  return base > 0 ? price / base - 1 : -9;
}

export function createStrategy(p: Params) {
  const tracks = new Map<string, CoinTrack>();
  const roundTripped = new Set<string>();
  let peakEquity = 10;

  function track(mint: string, slot: number): CoinTrack {
    let t = tracks.get(mint);
    if (!t) {
      t = freshTrack(slot);
      tracks.set(mint, t);
    }
    return t;
  }

  return (state: BotState, batch: Batch): OrderInput[] => {
    const slot = batch.slot;
    const orders: OrderInput[] = [];
    const txFee = Number(state.txFeeLamports()) / LAMPORTS;

    // Fold this batch's events into the per-coin tracks. Only mints
    // that actually traded in this batch can become entry
    // candidates later: a setup that qualified a few batches ago
    // and went quiet is stale, because the live flow that justified
    // it is gone even if the lookback numbers still pass.
    const tradedNow: string[] = [];
    for (const e of batch.events) {
      const t = track(e.mint, slot);
      if (e.event === 'CreateEvent') {
        t.bornSlot = slot;
        const vt = Number(BigInt(e.virtual_token_reserves));
        t.launchPx = vt > 0 ? Number(BigInt(e.virtual_quote_reserves)) / vt : 0;
        continue;
      }
      if (e.event !== 'TradeEvent') continue;
      tradedNow.push(e.mint);
      const amt = Number(BigInt(e.quote_amount)) / LAMPORTS;
      t.flowSol =
        t.flowSol * Math.pow(0.5, (slot - t.flowAtSlot) / p.flowHalfLife) +
        (e.is_buy ? amt : -amt);
      t.flowAtSlot = slot;
      t.tradeCount += 1;
      if (e.is_buy) {
        t.buyCount += 1;
        t.buyerSet.add(e.user);
      }
      t.lastTradeAt = slot;
      const vt = Number(BigInt(e.virtual_token_reserves));
      const px = vt > 0 ? Number(BigInt(e.virtual_quote_reserves)) / vt : 0;
      if (px > t.peakPx) t.peakPx = px;
      t.pxHist.push({ slot, price: px });
      while (t.histStart < t.pxHist.length && t.pxHist[t.histStart]!.slot < slot - 400) {
        t.histStart += 1;
      }
      if (t.histStart > 512) {
        t.pxHist.splice(0, t.histStart);
        t.histStart = 0;
      }
    }
    for (const f of batch.fills) {
      if (f.side === 'sell' && f.status === 'filled' && !state.positions.has(f.mint)) {
        roundTripped.add(f.mint);
      }
    }

    // Curve readers. Prices are virtual-quote over virtual-token
    // reserves; reserve is the real SOL the curve actually holds.
    const priceOf = (mint: string): number => {
      const c = state.curves.get(mint);
      if (!c || c.virtual_token_reserves === 0n) return 0;
      return Number(c.virtual_quote_reserves) / Number(c.virtual_token_reserves);
    };
    const reserveOf = (mint: string): number => {
      const c = state.curves.get(mint);
      return c ? Number(c.real_quote_reserves) / LAMPORTS : 0;
    };
    // SOL the curve would pay for `tokens`, after its 1.25% fee.
    // Positions are marked at this quote, never at spot times
    // tokens: spot overstates a big position on a thin curve and
    // would let tier targets size off money that is not there.
    const sellQuote = (mint: string, tokens: bigint): number => {
      const c = state.curves.get(mint);
      if (!c) return 0;
      const vq = Number(c.virtual_quote_reserves) / LAMPORTS;
      const vt = Number(c.virtual_token_reserves);
      const n = Number(tokens);
      if (vt <= 0 || n <= 0) return 0;
      return ((n * vq) / (vt + n)) * 0.9875;
    };
    // Largest token amount whose quote stays under 92% of the real
    // reserve, so a chunked sell is never rejected for quoting
    // more SOL than the curve holds.
    const sellableTokens = (mint: string, tokens: bigint): bigint => {
      const c = state.curves.get(mint);
      if (!c) return tokens;
      const vq = Number(c.virtual_quote_reserves) / LAMPORTS;
      const vt = Number(c.virtual_token_reserves);
      const capQ = 0.92 * (Number(c.real_quote_reserves) / LAMPORTS);
      if (vq <= capQ) return tokens;
      const tMax = (capQ * vt) / (vq - capQ);
      return tMax >= Number(tokens) ? tokens : BigInt(Math.max(0, Math.floor(tMax)));
    };
    const flowAt = (t: CoinTrack): number =>
      t.flowSol * Math.pow(0.5, (slot - t.flowAtSlot) / p.flowHalfLife);

    // Marked equity and the drawdown brake. peakEquity only
    // ratchets up inside a run, matching the peak the drawdown
    // guardrail measures from.
    let equity = Number(state.cash) / LAMPORTS;
    for (const [mint, h] of state.positions) equity += sellQuote(mint, h.token_amount);
    if (equity > peakEquity) peakEquity = equity;
    const dd = peakEquity > 0 ? 1 - equity / peakEquity : 0;
    const brake = dd > p.brakeDd2 ? p.brakeF2 : dd > p.brakeDd1 ? p.brakeF1 : 1;

    // Cash and commitments after accounting for orders still in
    // flight: a pending buy already spends its SOL and occupies
    // its position slot, a pending sell blocks a second sell.
    let free = Number(state.freeCashLamports()) / LAMPORTS;
    const pendingBuySol = new Map<string, number>();
    const pendingSell = new Set<string>();
    for (const pend of state.pending.values()) {
      if (pend.order.side === 'buy') {
        pendingBuySol.set(
          pend.order.mint,
          (pendingBuySol.get(pend.order.mint) ?? 0) +
            Number(BigInt(pend.order.quote_lamports)) / LAMPORTS,
        );
      } else {
        pendingSell.add(pend.order.mint);
      }
    }
    const committed = new Set<string>([...state.positions.keys(), ...pendingBuySol.keys()]);

    const queueSell = (mint: string, tokens: bigint): boolean => {
      if (tokens <= 0n || orders.length >= 16) return false;
      const n = sellableTokens(mint, tokens);
      if (n <= 0n) return false;
      orders.push({ side: 'sell', mint, token_amount: n, max_slippage_bps: 10_000 });
      pendingSell.add(mint);
      return true;
    };
    const queueBuy = (mint: string, wantSol: number): boolean => {
      if (orders.length >= 16) return false;
      const cap = Number(state.maxBuyLamports(mint)) / LAMPORTS;
      const amt = Math.min(wantSol, cap * p.capUse, free - txFee);
      if (amt < 0.011) return false;
      orders.push({
        side: 'buy',
        mint,
        quote_lamports: BigInt(Math.floor(amt * LAMPORTS)),
        max_slippage_bps: 10_000,
      });
      free -= amt + txFee;
      const t = track(mint, slot);
      t.lastBuyAt = slot;
      if (!committed.has(mint)) {
        // Fresh entry: the mark ladder and bank rungs start over.
        t.enteredAt = slot;
        t.bestMarkMult = 0;
        t.bankedRungs.clear();
      }
      t.heldBefore = true;
      committed.add(mint);
      return true;
    };

    // Held positions first, in a fixed order per position: exit,
    // then bank/skim, then pyramid add. A position that hit its
    // stop must not also bank or add in the same batch; a banked
    // rung should be able to fund its own next tranche, so adds
    // read the cash left after sells queued above.
    for (const [mint, h] of state.positions) {
      const t = track(mint, slot);
      const c = state.curves.get(mint);
      if (!c || c.complete) continue;
      const price = priceOf(mint);
      const cost = Number(h.cost_lamports) / LAMPORTS;
      const mark = sellQuote(mint, h.token_amount);
      const markMult = cost > 0 ? mark / cost : 0;
      // The best mark only ratchets up: tier unlocks and the trail
      // arm latch on what the position has proven, so a pullback
      // does not un-prove a runner that already doubled.
      if (markMult > t.bestMarkMult) t.bestMarkMult = markMult;
      const avgPx = h.token_amount > 0n ? (cost * LAMPORTS) / Number(h.token_amount) : 0;
      const reserve = reserveOf(mint);
      const flow = flowAt(t);

      // Flow exit needs both deeply negative decayed flow and price
      // well under peak; flow alone dips on every quiet batch and
      // would shake out positions that are merely pausing.
      const trailHit =
        t.bestMarkMult >= p.trailArmMult &&
        t.peakPx > 0 &&
        price <= t.peakPx * (1 - p.trailDrop);
      const shouldExit =
        mark <= cost * p.stopMult ||
        trailHit ||
        reserve < p.rExit ||
        (flow < p.flowExit && price < t.peakPx * 0.85) ||
        slot - t.lastTradeAt > p.staleSlots ||
        (p.timeStop > 0 &&
          t.enteredAt > 0 &&
          slot - t.enteredAt > p.timeStop &&
          mark < cost * p.timeStopMult);
      if (shouldExit) {
        if (!pendingSell.has(mint) && queueSell(mint, h.token_amount)) {
          t.exitedAt = slot;
          t.enteredAt = -1;
          t.cooldownSlots = p.reentryCooldown;
        }
        continue;
      }

      // Profit taking. At most one rung banks per batch — the
      // lowest unbanked rung the mark has crossed — and a bank
      // suppresses the skim that batch, since the rung takes the
      // larger piece anyway.
      if (!pendingSell.has(mint)) {
        let banked = false;
        for (let i = 0; i < p.bankMarks.length; i++) {
          const repeatOk =
            p.bankRepeat === 1 &&
            t.bankedRungs.has(i) &&
            slot - t.lastBankAt >= p.bankRepeatEvery &&
            (t.lastBankPx === 0 || price >= t.lastBankPx * p.bankRepeatMult);
          if (markMult >= p.bankMarks[i]! && (!t.bankedRungs.has(i) || repeatOk)) {
            const n = BigInt(Math.floor(Number(h.token_amount) * p.bankFrac));
            if (n > 0n && queueSell(mint, n)) {
              t.bankedRungs.add(i);
              t.lastSkimAt = slot;
              t.lastBankPx = price;
              t.lastBankAt = slot;
              banked = true;
            }
            break;
          }
        }
        if (
          !banked &&
          markMult >= p.skimArmMult &&
          mark >= cost * (1 + p.skimPct) &&
          slot - t.lastSkimAt >= p.skimEvery
        ) {
          const n = BigInt(Math.floor(Number(h.token_amount) * p.skimFrac));
          if (n > 0n && sellQuote(mint, n) > 0.02 && queueSell(mint, n)) {
            t.lastSkimAt = slot;
          }
        }
      }

      // Pyramid toward the tier target the best mark has unlocked.
      // The last matching rung wins; before any rung the target is
      // the seed fraction, which is also how breadth seeds get
      // built up to full seed size tranche by tranche.
      let targetFrac = p.seedFrac;
      for (let i = 0; i < p.tierMarks.length; i++) {
        if (t.bestMarkMult >= p.tierMarks[i]!) targetFrac = p.tierFracs[i]!;
      }
      const target = Math.max(p.seedFloor, targetFrac * brake * equity);
      const inFlight = pendingBuySol.get(mint) ?? 0;
      if (
        cost + inFlight < target &&
        slot - t.lastBuyAt >= p.buyEvery &&
        flow >= p.addFlowMin &&
        (avgPx === 0 || price <= avgPx * p.addMaxMult) &&
        (t.peakPx === 0 || price >= t.peakPx * p.addDipMax) &&
        free > equity * p.cashReserveFrac
      ) {
        queueBuy(mint, target - cost - inFlight);
      }
    }

    // New entries from this batch's tape, strongest first. Score is
    // decayed flow times sqrt(reserve): flow ranks demand, reserve
    // ranks how much size the 1%-of-reserve cap lets through per
    // batch. A violent coin on a 4 SOL reserve can only take
    // 0.04 SOL a batch and cannot reach seed target before the
    // move ends; the square root keeps reserve a tiebreak without
    // letting a big sleepy reserve outrank live flow. Breadth
    // candidates score negative and sort last, so they never take
    // a slot a real momentum candidate wanted in the same batch.
    // Re-entry waits out the cooldown after an exit on the same
    // mint: a coin that just stopped us out and bounces is the
    // same knife with a new print, not a fresh setup.
    const seen = new Set<string>();
    const candidates: { mint: string; score: number }[] = [];
    for (const mint of tradedNow) {
      if (seen.has(mint) || committed.has(mint)) continue;
      seen.add(mint);
      const t = tracks.get(mint)!;
      const c = state.curves.get(mint);
      if (!c || c.complete) continue;
      const reserve = reserveOf(mint);
      const price = priceOf(mint);
      const flow = flowAt(t);
      const mainLane =
        reserve >= p.rMin &&
        reserve <= p.rMax &&
        t.tradeCount >= p.minTrades &&
        t.buyerSet.size >= p.minBuyers &&
        t.tradeCount > 0 &&
        t.buyCount / t.tradeCount >= p.minBuyShare &&
        flow >= p.flowMin &&
        (p.maxAge === 0 || slot - t.bornSlot <= p.maxAge) &&
        (t.launchPx === 0 || price >= t.launchPx * p.launchMultMin) &&
        (t.peakPx === 0 ||
          (price <= t.peakPx * p.dipMax && price >= t.peakPx * p.dipMin)) &&
        (p.ret50Min <= -9 || lookbackReturn(t, slot, 50, price) >= p.ret50Min) &&
        (p.ret200Min <= -9 || lookbackReturn(t, slot, 200, price) >= p.ret200Min) &&
        (p.flowRMin <= -9 || (reserve > 0 && flow / reserve >= p.flowRMin)) &&
        slot - t.exitedAt > t.cooldownSlots;
      if (mainLane) {
        candidates.push({ mint, score: flow * Math.sqrt(reserve) });
      } else if (
        roundTripped.size + committed.size < p.breadthTarget &&
        !t.heldBefore &&
        reserve >= p.breadthRMin &&
        reserve <= p.breadthRMax &&
        t.tradeCount >= p.breadthTrades &&
        t.buyerSet.size >= p.breadthBuyers &&
        flow >= p.breadthFlow &&
        slot - t.bornSlot <= p.breadthAge
      ) {
        candidates.push({
          mint,
          score:
            p.breadthScoreFlow === 1
              ? -0.9 + Math.min(0.8, flow * Math.sqrt(reserve) * 0.01)
              : -1,
        });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    for (const cand of candidates) {
      if (dd > p.entryDdStop) break;
      if (committed.size >= p.maxPositions) break;
      if (free <= equity * p.cashReserveFrac) break;
      const want =
        cand.score < 0
          ? Math.max(0.05, p.breadthFrac * equity)
          : Math.max(p.seedFloor, p.seedFrac * brake * equity);
      queueBuy(cand.mint, want);
    }

    return orders;
  };
}
