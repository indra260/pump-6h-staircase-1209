// Staircase-6H round two, fourth revision: same entry family as
// v3, but the bleed is cut where the v3 grade actually lost it —
// a 34-probe funnel cap, a 25% trail armed at 1.25x, a -20% hard
// stop that also covers added positions, a 0.8 SOL committed cap
// per coin, and +10% pyramid steps. See VALIDATION.md for the
// sweep table; every chosen value sits on a positive plateau of
// neighbouring settings, not on a single-window spike.
//
// Thesis in one line: in a six-hour pump.fun replay only a handful of
// coins climb far enough to pay for everything else, so spend tiny
// probes only on young coins whose early flow is broad, one-sided
// and persistent, cut a probe early when its flow dies, and keep
// adding size only while fresh flow keeps confirming the climb.
//
// Grade history of this edition: v1 net -1.10 SOL (78 round trips,
// 21.8% win rate); v2 net -0.39 SOL, net at 2x fees -0.47, 57 round
// trips, win rate only 7.0%, max drawdown 4.4%, fees 0.078. Pacing
// and probe size were fixed in v2, but selection got worse, not
// better: compared with the previous edition's design (grade-local
// +1.86 SOL), v2 demanded more buyers, a cleaner sell ratio, more
// recent flow over a longer window, capped the top buyer at 45% of
// buy flow (excluding whale-led tail coins), counted every creator
// buy against the launch instead of only the create-slot buy, cut
// any probe not up 15% after 300 slots (killing slow starters),
// exited on a creator sell below 1.25x, floored pyramid adds at
// 0.03 instead of 0.05 SOL, stopped adds above 45 SOL of reserves,
// armed the trail later, and carried tighter slippage caps. Almost
// every probe died and the top-3 gains were too small to pay.
//
// This revision therefore restores the proven core parameters
// (12 buyers, sell/buy <= 0.35, run-up 1.12-4.5x, +0.4 SOL net flow
// over 70 slots, create-slot creator buy <= 4 SOL, 0.015 SOL probe,
// pyramid adds of ~90% of committed floored at 0.05 SOL every +8%
// up to 1.6 SOL with confirming flow, 42% trail armed at 1.4x, half
// off at 3x, no fixed take-profit, wide slippage caps so orders
// fill), keeps v2's pacing cap of 58 probes, and adds three entry
// discriminators aimed at the 7% win rate rather than at volume:
// flow must persist across both halves of the recent window with
// several distinct recent buyers (not one spike), ownership must
// not be a one-wallet launch (top buyer <= 60%, concentration
// penalised in ranking instead of hard-excluded at 45%), and price
// must sit near its young peak with recent sells a minority of
// recent buys (overhang already exhausted, not distribution into
// our probe). Losers whose flow dies are cut around -10..-15%
// instead of riding to the -28% hard stop.
//
// Determinism: no clock, no randomness, no environment reads. Every
// decision is a pure function of the hello/batch lines received so far,
// and ties are broken by mint string so iteration order cannot leak in.

export interface OrderOut {
  side: 'buy' | 'sell';
  client_id: string;
  mint: string;
  quote_lamports?: bigint;
  token_amount?: bigint;
  max_slippage_bps: number;
}

interface FlowTick {
  slot: number;
  net: number; // buy SOL minus sell SOL for one trade
  buy: number;
  user: string;
}

interface Coin {
  mint: string;
  creator: string;
  bornSlot: number;
  firstPrice: number;
  price: number;
  realSol: number;
  buySol: number;
  sellSol: number;
  buyers: Map<string, number>;
  creatorBuySol: number; // create-slot creator buy only (launch load)
  creatorSold: boolean;
  complete: boolean;
  trades: number;
  peakPrice: number;
  lastTradeSlot: number;
  recent: FlowTick[];
}

interface Position {
  mint: string;
  entrySlot: number;
  probePrice: number;
  lastBuyPrice: number;
  peakPrice: number;
  committed: number; // SOL of buys sent for this coin
  adds: number;
  lastAddSlot: number;
  partialDone: boolean;
  buyPending: boolean;
  sellPending: boolean;
}

interface Pending {
  mint: string;
  side: 'buy' | 'sell';
  sol: number;
  kind: 'probe' | 'add' | 'partial' | 'exit';
}

const SOL = 1_000_000_000;

// Funnel pacing: a small opening allowance, then about one fresh
// probe per 3200 slots, with an absolute cap of 34 probes. The v3
// grade (58 round trips, net -0.357 SOL) showed each marginal probe
// beyond the mid-thirties bleeding more than its tail chance paid:
// shrinking the funnel to 40 and then 34 round trips improved net
// at every step while the same top coins were still caught, and
// 34 keeps a buffer above the 20-mint guardrail and inside the
// 30-60 funnel band even if candidates run scarce in the final.
// Recent flow is judged over a short window: acceleration now is
// the signal, not flow spread over the coin's whole short life.
const PACE_OPENING = 8;
const PACE_SLOTS_PER_PROBE = 3200;
const MAX_PROBES_TOTAL = 34;
const RECENT_WINDOW = 70; // slots of flow treated as "recent"
const PROBE_SOL = 0.015; // flat tiny ticket; losers must stay cheap

export function createStrategy() {
  const coins = new Map<string, Coin>();
  const positions = new Map<string, Position>();
  const pending = new Map<string, Pending>();
  const tried = new Set<string>();
  const tradedMints = new Set<string>();
  let orderSeq = 0;
  let probesSent = 0;
  let firstSlot = -1;
  let cashSol = 10;
  let peakEquity = 10;
  let equity = 10;
  const heldTokens = new Map<string, bigint>();
  const heldCost = new Map<string, number>();

  function priceOf(virtSol: string, virtTok: string): number {
    const tok = Number(virtTok);
    if (!(tok > 0)) return 0;
    return Number(virtSol) / tok;
  }

  // Recent flow split into two halves: a climber keeps buying across
  // both, a one-spike launch shows all its flow in the older half and
  // silence (or distribution) in the newer one. Distinct recent
  // buyers separate broad demand from one wallet painting the tape.
  function recentFlow(coin: Coin, slot: number): {
    net: number;
    buy: number;
    ticks: number;
    olderNet: number;
    newerNet: number;
    recentBuyers: number;
  } {
    let net = 0;
    let buy = 0;
    let ticks = 0;
    let olderNet = 0;
    let newerNet = 0;
    const buyers = new Set<string>();
    for (const t of coin.recent) {
      const age = slot - t.slot;
      if (age > RECENT_WINDOW) continue;
      net += t.net;
      buy += t.buy;
      ticks += 1;
      if (age <= RECENT_WINDOW / 2) newerNet += t.net;
      else olderNet += t.net;
      if (t.buy > 0 && t.user !== coin.creator) buyers.add(t.user);
    }
    return { net, buy, ticks, olderNet, newerNet, recentBuyers: buyers.size };
  }

  function onHello(_hello: unknown): void {
    // Caps and fees are fixed by the competition bundle; nothing in the
    // hello line changes a decision, so it is accepted and ignored.
  }

  function ingest(batch: any): void {
    cashSol = Number(batch.account?.cash_lamports ?? 0) / SOL;
    heldTokens.clear();
    heldCost.clear();
    for (const p of batch.account?.positions ?? []) {
      const tokens = BigInt(p.token_amount);
      if (tokens > 0n) {
        heldTokens.set(p.mint, tokens);
        heldCost.set(p.mint, Number(p.cost_lamports) / SOL);
      }
    }
    for (const fill of batch.fills ?? []) {
      const pend = pending.get(fill.client_id);
      if (pend) pending.delete(fill.client_id);
      const pos = positions.get(fill.mint);
      if (fill.status === 'filled' && fill.side === 'buy') {
        tradedMints.add(fill.mint);
        if (pos) pos.buyPending = false;
      } else if (fill.status !== 'filled' && fill.side === 'buy') {
        // A refused or failed buy frees the coin to be judged again
        // later, but the probe budget it consumed stays consumed.
        if (pos) {
          pos.buyPending = false;
          pos.committed = Math.max(0, pos.committed - (pend?.sol ?? 0));
          if (pos.committed <= 0 && !heldTokens.has(fill.mint)) {
            positions.delete(fill.mint);
            tried.delete(fill.mint);
          }
        }
      } else if (fill.side === 'sell') {
        if (pos) {
          pos.sellPending = false;
          if (fill.status !== 'filled' && pend?.kind === 'partial') {
            pos.partialDone = false; // let the partial be tried again
          }
        }
        if (fill.status === 'filled') tradedMints.add(fill.mint);
      }
      if (typeof fill.client_id === 'string' && fill.client_id.startsWith('_')) {
        positions.delete(fill.mint);
      }
    }
    for (const mark of batch.marks ?? []) {
      const coin = coins.get(mark.mint);
      if (!coin) continue;
      coin.price = priceOf(mark.virtual_quote_reserves, mark.virtual_token_reserves);
      coin.realSol = Number(mark.real_quote_reserves) / SOL;
    }
    for (const ev of batch.events ?? []) {
      if (ev.event === 'CreateEvent') {
        if (!coins.has(ev.mint)) {
          const price = priceOf(ev.virtual_quote_reserves, ev.virtual_token_reserves);
          coins.set(ev.mint, {
            mint: ev.mint,
            creator: ev.creator ?? ev.user ?? '',
            bornSlot: ev.slot,
            firstPrice: price,
            price,
            realSol: 0,
            buySol: 0,
            sellSol: 0,
            buyers: new Map(),
            creatorBuySol: 0,
            creatorSold: false,
            complete: false,
            trades: 0,
            peakPrice: price,
            lastTradeSlot: ev.slot,
            recent: [],
          });
        }
      } else if (ev.event === 'TradeEvent') {
        let coin = coins.get(ev.mint);
        if (!coin) {
          const price = priceOf(ev.virtual_quote_reserves, ev.virtual_token_reserves);
          coin = {
            mint: ev.mint,
            creator: ev.creator ?? '',
            bornSlot: ev.slot,
            firstPrice: price,
            price,
            realSol: Number(ev.real_quote_reserves) / SOL,
            buySol: 0,
            sellSol: 0,
            buyers: new Map(),
            creatorBuySol: 0,
            creatorSold: false,
            complete: false,
            trades: 0,
            peakPrice: price,
            lastTradeSlot: ev.slot,
            recent: [],
          };
          coins.set(ev.mint, coin);
        }
        coin.price = priceOf(ev.virtual_quote_reserves, ev.virtual_token_reserves);
        if (coin.price > coin.peakPrice) coin.peakPrice = coin.price;
        coin.realSol = Number(ev.real_quote_reserves) / SOL;
        coin.lastTradeSlot = ev.slot;
        coin.trades += 1;
        const sol = Number(ev.quote_amount ?? ev.sol_amount ?? 0) / SOL;
        if (ev.is_buy) {
          coin.buySol += sol;
          if (ev.user !== coin.creator) {
            coin.buyers.set(ev.user, (coin.buyers.get(ev.user) ?? 0) + sol);
          } else if (ev.slot === coin.bornSlot) {
            // Only the create-slot buy is launch load; a creator who
            // keeps buying later is supporting the coin, not loading
            // an exit. v2 counted both and excluded supported coins.
            coin.creatorBuySol += sol;
          }
          coin.recent.push({ slot: ev.slot, net: sol, buy: sol, user: ev.user ?? '' });
        } else {
          coin.sellSol += sol;
          if (ev.user === coin.creator) coin.creatorSold = true;
          coin.recent.push({ slot: ev.slot, net: -sol, buy: 0, user: ev.user ?? '' });
        }
        while (coin.recent.length > 0 && ev.slot - coin.recent[0].slot > RECENT_WINDOW) {
          coin.recent.shift();
        }
      } else if (ev.event === 'CompleteEvent') {
        const coin = coins.get(ev.mint);
        if (coin) coin.complete = true;
      }
    }
    // A position whose tokens are gone and which has nothing in flight
    // is closed; dropping it frees one of the five position slots.
    for (const pos of [...positions.values()]) {
      if (!heldTokens.has(pos.mint) && !pos.buyPending && !pos.sellPending) {
        positions.delete(pos.mint);
      }
    }
  }

  function markEquity(): void {
    let value = cashSol;
    for (const [mint, tokens] of heldTokens) {
      const coin = coins.get(mint);
      if (coin && coin.price > 0) value += (Number(tokens) * coin.price) / SOL;
      else value += heldCost.get(mint) ?? 0;
    }
    equity = value;
    if (equity > peakEquity) peakEquity = equity;
  }

  function freeCash(): number {
    let free = cashSol;
    for (const p of pending.values()) if (p.side === 'buy') free -= p.sol;
    return free;
  }

  function sendBuy(orders: OrderOut[], coin: Coin, sol: number, kind: 'probe' | 'add'): void {
    const lamports = BigInt(Math.floor(sol * SOL));
    if (lamports <= 0n) return;
    orderSeq += 1;
    const clientId = `o${orderSeq}`;
    pending.set(clientId, { mint: coin.mint, side: 'buy', sol, kind });
    orders.push({
      side: 'buy',
      client_id: clientId,
      mint: coin.mint,
      quote_lamports: lamports,
      // Wide enough that a fast-moving coin still fills; a refused
      // buy costs the move, and size is already capped by reserves.
      max_slippage_bps: 4000,
    });
  }

  function sendSell(orders: OrderOut[], pos: Position, fraction: number): void {
    const tokens = heldTokens.get(pos.mint);
    if (!tokens || tokens <= 0n || pos.sellPending) return;
    let amount = fraction >= 1 ? tokens : (tokens * BigInt(Math.round(fraction * 100))) / 100n;
    if (amount <= 0n) amount = tokens;
    orderSeq += 1;
    const clientId = `o${orderSeq}`;
    pending.set(clientId, {
      mint: pos.mint,
      side: 'sell',
      sol: 0,
      kind: fraction >= 1 ? 'exit' : 'partial',
    });
    pos.sellPending = true;
    orders.push({
      side: 'sell',
      client_id: clientId,
      mint: pos.mint,
      token_amount: amount,
      // Exits must fill in a dump: an unfilled sell at a tight cap
      // bleeds far more than the extra slippage ever would.
      max_slippage_bps: 9000,
    });
  }

  function exitCheck(orders: OrderOut[], slot: number): void {
    for (const pos of [...positions.values()]) {
      const coin = coins.get(pos.mint);
      if (!coin || coin.complete) continue;
      if (!heldTokens.has(pos.mint)) continue;
      if (coin.price > pos.peakPrice) pos.peakPrice = coin.price;
      const flow = recentFlow(coin, slot);
      const age = slot - pos.entrySlot;
      const mult = pos.probePrice > 0 ? coin.price / pos.probePrice : 1;
      // Exit order matters: bank half a triple first, then the
      // proven trail, then loser cuts. v2's extra cuts (creator sell
      // below 1.25x, stall exit at 300 slots, unconfirmed-adds exit)
      // are gone — they sold slow starters before the climb that
      // pays for the funnel. In their place, a probe whose flow has
      // died is cut around -10..-15% instead of riding to the hard
      // stop: price down, newer-half flow negative, and almost no
      // fresh buyers means nobody is coming to lift it.
      const flowDead =
        age > 60 &&
        pos.adds === 0 &&
        flow.newerNet < -0.15 &&
        flow.recentBuyers <= 1;
      if (!pos.partialDone && mult >= 3) {
        pos.partialDone = true;
        sendSell(orders, pos, 0.5); // bank half a triple, ride the rest
      } else if (pos.peakPrice >= pos.probePrice * 1.25 && coin.price <= pos.peakPrice * 0.75) {
        // 25% trailing stop armed from 1.25x. v3 armed at 1.4x with
        // a 42% drop, giving back most of a modest climb before
        // exiting; tightening the trail was the single largest
        // net improvement in the v4 sweep (+0.17 SOL alone), and
        // neighbouring settings (20-35% drops) stayed positive.
        sendSell(orders, pos, 1);
      } else if (coin.creatorSold && mult < 1.1 && age > 40) {
        sendSell(orders, pos, 1); // creator out before it paid: leave
      } else if (mult <= 0.85 && flowDead) {
        sendSell(orders, pos, 1); // flow died: cut at -15%, not -28%
      } else if (mult <= 0.9 && flow.net <= -0.6 && flow.recentBuyers <= 2) {
        sendSell(orders, pos, 1); // distribution, not a dip
      } else if (mult <= 0.8) {
        // Hard stop at -20% for every position, added or not. v3
        // only hard-stopped un-added probes at -28%, so a probe
        // that took one pyramid add and reversed (the modal big
        // loser: three fills, -0.02..-0.04 SOL) rode down until a
        // flow or time exit fired. -15% was tested and killed
        // winners before their adds; -20% and -25% both paid.
        sendSell(orders, pos, 1);
      } else if (flow.net <= -1.2 && mult < 1.25) {
        sendSell(orders, pos, 1); // flow has turned hard against us
      } else if (age > 450 && mult < 1.6) {
        sendSell(orders, pos, 1); // time stop unless well in profit
      } else if (slot - coin.lastTradeSlot > 700 && mult < 1.3) {
        sendSell(orders, pos, 1); // dead coin, take what is left
      }
      if (orders.length >= 15) return;
    }
  }

  function pyramidCheck(orders: OrderOut[], slot: number, riskScale: number): void {
    for (const pos of [...positions.values()]) {
      const coin = coins.get(pos.mint);
      if (!coin || coin.complete || coin.creatorSold) continue;
      if (pos.buyPending || pos.sellPending) continue;
      if (!heldTokens.has(pos.mint)) continue;
      // Adds are usually capped by the 1-percent-of-reserves order
      // limit rather than by the desired size, so allow many small
      // steps — but only into strength the market is still confirming
      // right now, including the newer half of the flow window: an
      // add into a climb whose fresh flow already stopped is how a
      // winner turns into the biggest loser. No reserve ceiling on
      // adds: the tail that pays lives late on the curve, and the
      // per-order reserve cap already bounds each step.
      // Committed cap 0.8 SOL, not v3's 1.6: past roughly 0.8 the
      // reserve-bound adds mostly manufactured fees (the best v3
      // coin paid 0.030 SOL of fees) and reversal exposure, while
      // caps from 0.65 to 1.0 all graded net-positive at 2x fees.
      if (pos.adds >= 14 || pos.committed >= 0.8) continue;
      if (slot - pos.lastAddSlot < 10) continue; // cooldown between adds
      // +10% step between adds (8-12% graded as a plateau; 15%
      // starved the staircase and net went negative again).
      if (coin.price < pos.lastBuyPrice * 1.1) continue;
      const flow = recentFlow(coin, slot);
      if (flow.net < 0.3 || flow.newerNet < 0) continue;
      const cap = coin.realSol * 0.0095;
      // Floor the desired add at 0.05: 90% of a 0.015 probe is only
      // 0.0135, so a pure fraction (or v2's 0.03 floor) staircases
      // too slowly for the tail position to reach paying size.
      const want = Math.max(0.05, pos.committed * 0.9) * riskScale;
      let add = Math.min(want, cap, 0.8 - pos.committed);
      add = Math.min(add, Math.max(0, freeCash() - 0.4));
      if (add < 0.012) continue; // cap-bound dust only manufactures fees
      pos.committed += add;
      pos.adds += 1;
      pos.lastAddSlot = slot;
      pos.lastBuyPrice = coin.price;
      pos.buyPending = true;
      sendBuy(orders, coin, add, 'add');
      if (orders.length >= 15) return;
    }
  }

  function probeCheck(orders: OrderOut[], slot: number, riskScale: number): void {
    const elapsed = firstSlot < 0 ? 0 : slot - firstSlot;
    const paceCap = Math.min(
      MAX_PROBES_TOTAL,
      PACE_OPENING + Math.floor(elapsed / PACE_SLOTS_PER_PROBE),
    );
    if (probesSent >= paceCap) return;
    const openCount = new Set([...positions.keys(), ...[...pending.values()].filter((p) => p.side === 'buy').map((p) => p.mint)]).size;
    const slotsFree = 5 - openCount;
    if (slotsFree <= 0) return;
    // Guardrail rescue only very late and only if the 20-coin bar is
    // genuinely at risk; loosening early just buys bleed.
    const behind = elapsed > 40_000 && tradedMints.size + positions.size < 18;
    const minBuyers = behind ? 9 : 12;
    const minBuySol = behind ? 4 : 6;
    const maxSellRatio = behind ? 0.45 : 0.35;
    const minMult = behind ? 1.08 : 1.12;

    interface Candidate { coin: Coin; score: number }
    const candidates: Candidate[] = [];
    for (const coin of coins.values()) {
      if (tried.has(coin.mint) || coin.complete || coin.creatorSold) continue;
      const age = slot - coin.bornSlot;
      if (age < 4 || age > 900) continue; // young coins only, entered early
      if (coin.trades < 6) continue;
      if (coin.buyers.size < minBuyers) continue;
      if (coin.buySol < minBuySol) continue;
      if (coin.sellSol > coin.buySol * maxSellRatio) continue;
      if (coin.creatorBuySol > 4) continue; // creator-loaded launch: skip
      if (coin.firstPrice <= 0) continue;
      const mult = coin.price / coin.firstPrice;
      if (mult < minMult || mult > 4.5) continue;
      if (coin.realSol < 1.2 || coin.realSol > 30) continue;
      // Overhang exhaustion: price still near its young peak means
      // early sellers have been absorbed; a coin already 15%+ off
      // its peak is being distributed into, however good cumulative
      // flow looks.
      if (coin.peakPrice > 0 && coin.price < coin.peakPrice * 0.85) continue;
      let topBuyer = 0;
      for (const v of coin.buyers.values()) if (v > topBuyer) topBuyer = v;
      const topShare = coin.buySol > 0 ? topBuyer / coin.buySol : 1;
      // Dispersion as a ranking penalty, not v2's 45% hard cap: the
      // whale-led coins supply much of the right tail. Only a true
      // one-wallet launch (top buyer over 60% of buy flow) is out.
      if (topShare > 0.6) continue;
      const flow = recentFlow(coin, slot);
      if (flow.net < 0.4) continue; // accelerating now
      // Persistence: both halves of the window must be buying, from
      // several distinct wallets, with recent sells a minority of
      // recent buys. One spike then silence is the shape that died
      // at a 7% win rate in v2.
      if (!behind && (flow.newerNet < 0.1 || flow.olderNet < -0.1)) continue;
      if (!behind && flow.recentBuyers < 4) continue;
      if (flow.buy > 0 && flow.net < flow.buy * 0.4) continue;
      const score =
        flow.net * 2 +
        coin.buyers.size * 0.05 +
        Math.min(mult, 3) -
        (coin.sellSol / Math.max(coin.buySol, 0.001)) * 2 +
        Math.min(0.5, flow.newerNet) -
        Math.max(0, topShare - 0.3);
      candidates.push({ coin, score });
    }
    candidates.sort((a, b) => b.score - a.score || (a.coin.mint < b.coin.mint ? -1 : 1));

    let placed = 0;
    for (const { coin } of candidates) {
      // At most two fresh probes per batch: five simultaneous entries
      // on one slot's information is how a funnel buys a whole dip.
      if (placed >= Math.min(slotsFree, 2) || orders.length >= 15) break;
      if (probesSent >= paceCap) break;
      const cap = coin.realSol * 0.0095;
      let size = PROBE_SOL * riskScale;
      size = Math.min(size, cap, Math.max(0, freeCash() - 0.5));
      if (size < 0.012) continue; // below the round-trip bar, skip it
      tried.add(coin.mint);
      probesSent += 1;
      placed += 1;
      positions.set(coin.mint, {
        mint: coin.mint,
        entrySlot: slot,
        probePrice: coin.price,
        lastBuyPrice: coin.price,
        peakPrice: coin.price,
        committed: size,
        adds: 0,
        lastAddSlot: slot,
        partialDone: false,
        buyPending: true,
        sellPending: false,
      });
      sendBuy(orders, coin, size, 'probe');
    }
  }

  function prune(slot: number): void {
    if (coins.size < 4000) return;
    for (const coin of [...coins.values()]) {
      if (slot - coin.bornSlot > 2600 && !positions.has(coin.mint)) {
        coins.delete(coin.mint);
      }
    }
  }

  function onBatch(batch: any): OrderOut[] {
    const slot: number = batch.slot;
    if (firstSlot < 0) firstSlot = slot;
    ingest(batch);
    markEquity();
    const drawdown = peakEquity > 0 ? 1 - equity / peakEquity : 0;
    // Catastrophe brake only. v2 braked at -12% marked equity, but
    // its max drawdown was 4.4%: the binding problem was selection,
    // not size, and shrinking probes/adds in a normal dip only
    // shrinks the tail that repairs equity. Probes stop at -35%
    // (guardrail is -50%); winner adds halve past -25%.
    const probeScale = drawdown > 0.35 ? 0 : 1;
    const addScale = drawdown > 0.4 ? 0 : drawdown > 0.25 ? 0.5 : 1;
    const orders: OrderOut[] = [];
    exitCheck(orders, slot);
    if (addScale > 0) pyramidCheck(orders, slot, addScale);
    if (probeScale > 0) probeCheck(orders, slot, probeScale);
    prune(slot);
    return orders.slice(0, 16);
  }

  return { onHello, onBatch };
}
