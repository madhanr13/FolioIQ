import Decimal from "decimal.js";
import { z } from "zod";
import { xirr } from "./analytics.js";
const D = Decimal.clone({ precision: 38 });
const round = (n) => new D(n).toDP(2).toNumber();
const numeric = z
  .union([
    z.number(),
    z
      .string()
      .trim()
      .regex(/^\d+(\.\d+)?$/),
  ])
  .pipe(z.coerce.number());
const money = numeric.pipe(
  z
    .number()
    .min(0)
    .max(1e10)
    .refine((n) => new D(n).dp() <= 2, "Use at most two decimal places"),
);
export const types = [
  "BUY",
  "SELL",
  "DEPOSIT",
  "WITHDRAWAL",
  "DIVIDEND",
  "FEE",
  "SPLIT",
  "BONUS",
];
export const symbol = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9&._-]{0,39}$/);
export const exchange = z.enum(["NSE", "BSE"]).default("NSE");
export const transaction = z
  .object({
    type: z.enum(types),
    symbol: z.union([symbol, z.literal("")]).default(""),
    exchange,
    asset: z.enum(["Equity", "ETF"]).default("Equity"),
    qty: numeric.pipe(z.number().int().positive().max(1e8)).optional(),
    price: money,
    brokerage: money.default(0),
    cashBefore: z.union([z.literal(""), money]).default(""),
    tax: money.default(0),
    charges: money.default(0),
    date: z
      .union([
        z.iso
          .datetime({ local: true })
          .refine(
            (s) => !s.endsWith("Z") && Date.parse(s + "+05:30") <= Date.now(),
            "Enter a past IST time",
          ),
        z.literal(""),
      ])
      .default(""),
    broker: z.string().max(100).default(""),
    reference: z.string().trim().max(120).default(""),
    notes: z.string().max(1500).default(""),
    review: z
      .union([
        z.boolean(),
        z.enum(["true", "false"]).transform((v) => v === "true"),
      ])
      .default(false),
    unverifiedPrice: z
      .union([
        z.boolean(),
        z.enum(["true", "false"]).transform((v) => v === "true"),
      ])
      .default(false),
  })
  .superRefine((t, ctx) => {
    const action = ["BONUS", "SPLIT"].includes(t.type);
    if ((action || ["BUY", "SELL"].includes(t.type)) && !t.symbol)
      ctx.addIssue({ code: "custom", message: "Instrument required" });
    if (action ? t.price !== 0 : t.price <= 0)
      ctx.addIssue({
        code: "custom",
        message: action
          ? "Action price must be zero"
          : "Positive price required",
      });
    if ((action || ["BUY", "SELL"].includes(t.type)) && !t.qty)
      ctx.addIssue({ code: "custom", message: "Quantity required" });
    if (new D(t.price).times(t.qty ?? 1).gt(1e12))
      ctx.addIssue({
        code: "custom",
        message: "Transaction exceeds supported amount",
      });
    if (t.type === "SPLIT" && t.qty < 2)
      ctx.addIssue({
        code: "custom",
        message: "Split multiplier must be at least 2",
      });
  })
  .transform((t) => ({ ...t, qty: t.qty ?? 1 }));
export const keyOf = (t) => `${t.exchange}:${t.symbol}`;
export const sessionChange = (q) =>
  q?.previous > 0 && q.price > 0
    ? D(q.price).minus(q.previous).times(100).div(q.previous).toNumber()
    : null;
export const timestamp = (t) => (t.date ? Date.parse(t.date + "+05:30") : 0);
export const ist = (ms = Date.now()) =>
  new Date(ms + 19800000).toISOString().slice(0, 16);
export class Invalid extends Error {}
export function portfolio(rows, quotes = {}, now = Date.now()) {
  const positions = new Map(),
    flows = [],
    ledger = [],
    warnings = new Set();
  let cash = D(0),
    capital = D(0),
    realized = D(0),
    gross = D(0),
    fees = D(0),
    income = D(0),
    todayCash = D(0),
    complete = true;
  const opening = new Map();
  let statement = null;
  const today = ist(now).slice(0, 10);
  const completed = [],
    cycles = new Map();
  const missingDate = rows.some((t) => !t.date);
  const ordered = [...rows].sort(
    (a, b) =>
      (missingDate ? 0 : timestamp(a) - timestamp(b)) ||
      (a.sequence ?? 0) - (b.sequence ?? 0),
  );
  for (const t of ordered) {
    if (!t.date || t.review || t.unverifiedPrice) {
      complete = false;
      warnings.add("Records need review. Cash and returns are provisional.");
    }
    const key = keyOf(t),
      qty = t.qty,
      amount = D(t.price),
      cost = D(t.brokerage).plus(t.tax).plus(t.charges);
    fees = fees.plus(cost);
    let change = cost.neg(),
      gain = null;
    if (t.type === "DEPOSIT" || t.type === "WITHDRAWAL") {
      const value = t.type === "DEPOSIT" ? amount : amount.neg();
      capital = capital.plus(value);
      flows.push([timestamp(t), value.neg().toNumber()]);
      change = change.plus(value);
    } else if (t.type === "FEE") {
      fees = fees.plus(amount);
      change = change.minus(amount);
    } else if (t.type === "DIVIDEND") {
      income = income.plus(amount);
      change = change.plus(amount);
    } else {
      if (!positions.has(key))
        positions.set(key, {
          key,
          symbol: t.symbol,
          exchange: t.exchange,
          asset: t.asset,
          qty: 0,
          lots: [],
          avg: D(0),
          grossAvg: D(0),
        });
      const p = positions.get(key);
      if (!p.qty)
        cycles.set(key, { cost: D(0), proceeds: D(0), qty: 0, review: false });
      const cycle = cycles.get(key);
      cycle.review ||= !!(t.review || !t.date || t.unverifiedPrice);
      p.review = cycle.review;
      const value = amount.times(qty);
      if (t.type === "BUY") {
        cycle.cost = cycle.cost.plus(value);
        p.grossAvg = p.grossAvg
          .times(p.qty)
          .plus(value)
          .div(p.qty + qty);
        if (!p.qty) {
          p.unverifiedPrice = false;
          p.asset = t.asset;
        }
        p.unverifiedPrice ||= !!t.unverifiedPrice;
        const basis = value.plus(cost);
        p.avg = p.avg
          .times(p.qty)
          .plus(basis)
          .div(p.qty + qty);
        p.qty += qty;
        p.lots.push({ qty, basis, raw: value });
        change = basis.neg();
      } else if (t.type === "SELL") {
        if (qty > p.qty) throw new Invalid(`Insufficient shares: ${key}`);
        let left = qty,
          net = value.minus(cost),
          before = value;
        while (left > 0) {
          const lot = p.lots[0],
            take = Math.min(left, lot.qty);
          for (const field of ["basis", "raw"]) {
            const allocated =
              take === lot.qty
                ? lot[field]
                : lot[field].times(take).div(lot.qty).toDP(2);
            lot[field] = lot[field].minus(allocated);
            if (field === "basis") net = net.minus(allocated);
            else before = before.minus(allocated);
          }
          lot.qty -= take;
          left -= take;
          if (!lot.qty) p.lots.shift();
        }
        p.qty -= qty;
        cycle.proceeds = cycle.proceeds.plus(value);
        cycle.qty += qty;
        if (!p.qty)
          completed.push({
            key,
            symbol: t.symbol,
            qty: cycle.qty,
            cost: round(cycle.cost),
            proceeds: round(cycle.proceeds),
            gross: round(cycle.proceeds.minus(cycle.cost)),
            review: cycle.review,
            date: t.date,
            id: t.id,
          });
        gross = gross.plus(before);
        realized = realized.plus(net);
        gain = round(net);
        change = value.minus(cost);
      } else {
        if (!p.qty) throw new Invalid(`No shares for ${key}`);
        const total = t.type === "SPLIT" ? p.qty * qty : p.qty + qty;
        if (t.type === "SPLIT")
          p.lots.forEach((l) => {
            l.qty *= qty;
          });
        else p.lots.push({ qty, basis: D(0), raw: D(0) });
        p.avg = p.avg.times(p.qty).div(total);
        p.grossAvg = p.grossAvg.times(p.qty).div(total);
        p.qty = total;
      }
      if (p.qty > 1e9) throw new Invalid("Unsupported position size");
    }
    cash = cash.plus(change);
    if (t.cashBefore !== undefined && t.cashBefore !== "")
      statement = D(t.cashBefore);
    if (statement !== null) statement = statement.plus(change);
    if (cash.lt(0))
      warnings.add("Negative book cash detected. Check deposits and charges.");
    if (t.date.slice(0, 10) === today) {
      todayCash = todayCash.plus(
        ["DEPOSIT", "WITHDRAWAL"].includes(t.type) ? cost.neg() : change,
      );
    } else if (positions.has(key)) opening.set(key, positions.get(key).qty);
    ledger.push({
      ...t,
      change: round(change),
      balance: round(cash),
      statement: statement === null ? null : round(statement),
      cost: round(cost),
      gain,
    });
  }
  let invested = D(0),
    market = D(0),
    daily = D(0),
    priced = true,
    hasDay = true;
  const holdings = [];
  let grossInvested = D(0);
  for (const { lots, avg, grossAvg, ...p } of positions.values()) {
    if (!p.qty) continue;
    const q = quotes[p.key] || {},
      basis = lots.reduce((s, l) => s.plus(l.basis), D(0));
    invested = invested.plus(basis);
    const raw = lots.reduce((s, l) => s.plus(l.raw), D(0));
    grossInvested = grossInvested.plus(raw);
    const value = q.price != null ? D(q.price).times(p.qty) : null;
    if (value) market = market.plus(value);
    else priced = false;
    if (value) daily = daily.plus(value);
    else hasDay = false;
    holdings.push({
      ...p,
      ...q,
      sessionClose: q.sessionBar?.close ?? null,
      avg: round(avg),
      grossAvg: round(grossAvg),
      grossCost: round(raw),
      grossAverageExact: grossAvg.toString(),
      invested: round(basis),
      value: value ? round(value) : null,
      pnl: value ? round(value.minus(basis)) : null,
      returnPct:
        value && basis.gt(0)
          ? value.div(basis).minus(1).times(100).toNumber()
          : null,
      day: sessionChange(q),
    });
  }
  if (!priced)
    warnings.add("Prices unavailable. Connect Upstox to value open positions.");
  const total = priced && complete ? round(market.plus(cash)) : null,
    profit = priced ? round(market.plus(cash).minus(capital)) : null;
  const exposure = total ?? (priced ? market.toNumber() : null);
  for (const h of holdings)
    h.weight = exposure > 0 ? (h.value / exposure) * 100 : null;
  // Mark today's quantities against prior closes independently of cash flows.
  const prior =
    priced && holdings.length && holdings.every((h) => h.previous > 0)
      ? holdings.reduce((sum, h) => sum.plus(D(h.previous).times(h.qty)), D(0))
      : null;
  for (const [key, qty] of opening) {
    if (!qty) continue;
    const q = quotes[key];
    if (!q?.previous) hasDay = false;
    else daily = daily.minus(D(q.previous).times(qty));
  }
  const actionToday = ledger.some(
    (t) => t.date.startsWith(today) && ["SPLIT", "BONUS"].includes(t.type),
  );
  return {
    holdings,
    completed,
    grossInvested: round(grossInvested),
    complete,
    missingDate,
    markedHoldings: priced ? round(market) : null,
    holdingsChange: prior ? round(market.minus(prior)) : null,
    holdingsReturn:
      priced && invested.gt(0)
        ? market.div(invested).minus(1).times(100).toNumber()
        : null,
    ledger,
    warnings: [...warnings],
    capital: round(capital),
    cash: round(cash),
    statement: statement === null ? null : round(statement),
    income: round(income),
    fees: round(fees),
    gross: round(gross),
    realized: round(realized),
    invested: round(invested),
    unrealized: priced ? round(market.minus(invested)) : null,
    total,
    profit: complete ? profit : null,
    returnPct:
      complete && priced && capital.gt(0)
        ? (profit / Number(capital)) * 100
        : null,
    daily:
      complete && hasDay && !actionToday ? round(daily.plus(todayCash)) : null,
    xirr:
      complete && total > 0 && cash.gte(0)
        ? xirr([...flows, [now, total]])
        : null,
  };
}
