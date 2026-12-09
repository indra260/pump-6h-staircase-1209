// Entrypoint for the Pump.fun 6H paper sprint bot.
//
// Wire contract (agent-fun/replay/v2): the harness sends one JSON
// object per line on stdin — a hello, then a batch per slot, then a
// done — and expects exactly one reply line per batch on stdout,
// echoing that batch's seq. The words hello, batch, orders and slot
// are the whole conversation; everything else is strategy.
//
// This file only translates between wire JSON and the strategy's order
// objects. Client ids are assigned inside strategy.ts so its pending
// order bookkeeping matches what goes on the wire. Nothing here reads
// a clock, the environment, or a random source, so two executions on
// the same batches produce byte-identical replies.

import { createInterface } from 'node:readline';
import { createStrategy } from './strategy.ts';

const strategy = createStrategy();

function toWire(order: {
  side: 'buy' | 'sell';
  client_id: string;
  mint: string;
  quote_lamports?: bigint;
  token_amount?: bigint;
  max_slippage_bps: number;
}): Record<string, unknown> {
  const base = {
    side: order.side,
    client_id: order.client_id,
    mint: order.mint,
    max_slippage_bps: order.max_slippage_bps,
  };
  if (order.side === 'buy') {
    return { ...base, quote_lamports: (order.quote_lamports ?? 0n).toString() };
  }
  return { ...base, token_amount: (order.token_amount ?? 0n).toString() };
}

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });

lines.on('line', (line) => {
  const text = line.trim();
  if (!text) return;
  const message = JSON.parse(text);
  if (message.type === 'hello') {
    strategy.onHello(message);
    return;
  }
  if (message.type === 'done') {
    lines.close();
    return;
  }
  if (message.type !== 'batch') return;
  const orders = strategy.onBatch(message).map(toWire);
  process.stdout.write(JSON.stringify({ type: 'reply', seq: message.seq, orders }) + '\n');
});
