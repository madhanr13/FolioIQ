import { it, expect } from "vitest";
import { portfolio, transaction } from "../shared/ledger.js";
import { risk, xirr } from "../shared/analytics.js";
import { apply, empty } from "../shared/workspace.js";
import { project } from "../shared/scenarios.js";
it("keeps a cash checkpoint separate from actual cash and rounds scenarios once", () => {
  const p = portfolio([
    { ...row("BUY", 3, 10, 1), cashBefore: 50 },
    row("BUY", 2, 12),
  ]);
  expect(p).toMatchObject({ statement: -5, cash: -55 });
  expect(p.ledger[0].statement).toBe(19);
  const h = p.holdings[0];
  expect(
    project({ mode: "Buy more", position: h, quantity: 1, price: 12 }),
  ).toMatchObject({ average: 11, amount: 12, portfolio: null });
  expect(
    project({ mode: "Target price", position: h, price: 12 }),
  ).toMatchObject({ difference: 6, amount: 60 });
  expect(h.qty).toBe(5);
});
const row = (type, qty, price, brokerage = 0) =>
  transaction.parse({
    type,
    qty,
    price,
    brokerage,
    symbol: "ABC",
    date: "2024-05-15T10:30",
  });
const buys = [row("BUY", 2, 10, 1), row("BUY", 2, 20)];
const quotes = { "NSE:ABC": { price: 25, previous: 22 } };
it("rejects a zero-cost simulated purchase but allows a total loss", () => {
  const position = portfolio(buys, quotes).holdings[0];
  expect(
    project({ mode: "Buy more", quantity: 1, price: 0, position }),
  ).toEqual({});
  expect(project({ mode: "Target price", price: 0, position }).amount).toBe(0);
});
it("keeps settlement prices out of live valuation and daily gain", () => {
  const p = portfolio([row("DEPOSIT", 1, 500), row("BUY", 3, 90)], {
    "NSE:ABC": { price: 115, previous: 100, sessionBar: { close: 114 } },
  });
  expect(p).toMatchObject({
    daily: 45,
    total: 575,
    holdingsChange: 45,
    unrealized: 75,
    holdings: [{ day: 15, sessionClose: 114 }],
  });
});
it("revalues undated exposure without inventing cash returns or changing exits", () => {
  const rows = [...buys, { ...row("SELL", 1, 18), date: "" }];
  const p = portfolio(rows, quotes);
  expect(p).toMatchObject({
    markedHoldings: 75,
    holdingsChange: 9,
    daily: null,
    total: null,
  });
  expect(p.holdingsReturn).toBeCloseTo((75 / 50.5 - 1) * 100);
  expect(p.holdings[0].weight).toBe(100);
  const next = portfolio(rows, { "NSE:ABC": { price: 24 } });
  expect(next.holdingsChange).toBeNull();
  expect(next.realized).toBe(p.realized);
});
it("keeps the recorded sequence while dates are missing, and reports gross cost independently", () => {
  const input = {
    collection: "transactions",
    values: [
      row("BUY", 2, 10, 1),
      { ...row("SELL", 2, 15), date: "" },
      row("BUY", 4, 25, 2),
    ],
  };
  const first = apply(empty(), input);
  const edited = apply(first, {
    collection: "transactions",
    id: first.transactions[2].id,
    values: [row("BUY", 5, 25, 2)],
  });
  const p = portfolio(edited.transactions);
  expect(p.ledger.map((t) => t.sequence)).toEqual([1, 2, 3]);
  expect(p.completed[0]).toMatchObject({
    qty: 2,
    cost: 20,
    proceeds: 30,
    gross: 10,
  });
  expect(p.holdings[0]).toMatchObject({
    grossAvg: 25,
    grossCost: 125,
    invested: 127,
  });
  expect(p.grossInvested).toBe(125);
  expect(p.total).toBeNull();
});
it("keeps FIFO separate from moving average and reconciles net wealth", () => {
  const p = portfolio(
    [row("DEPOSIT", 1, 100), ...buys, row("SELL", 1, 30, 1)],
    quotes,
  );
  expect(p).toMatchObject({
    capital: 100,
    cash: 68,
    fees: 2,
    realized: 18.5,
    invested: 50.5,
    unrealized: 24.5,
    total: 143,
    profit: 43,
  });
  expect(p.holdings[0]).toMatchObject({ avg: 15.25, qty: 3 });
});
it("handles split, bonus, full exit, re-entry and fractional paise", () => {
  const p = portfolio(
    [
      row("BUY", 3, 1, 1),
      row("SPLIT", 2, 0),
      row("BONUS", 1, 0),
      row("SELL", 1, 2),
      row("SELL", 6, 2),
      row("BUY", 1, 3),
    ],
    quotes,
  );
  expect(p).toMatchObject({ realized: 10, invested: 3 });
  expect(p.holdings[0].avg).toBe(3);
});
it("rejects oversells and nonpositive buys", () => {
  expect(() => portfolio([row("SELL", 1, 5)])).toThrow(/shares/);
  expect(() => row("BUY", 1, 0)).toThrow();
});
it("withholds missing marks and flags cash deficits", () => {
  const p = portfolio(buys);
  expect(p.total).toBeNull();
  expect(p.warnings.length).toBeGreaterThan(0);
});
it("nets distributions, withdrawals and standalone charges", () => {
  expect(
    portfolio([
      row("DEPOSIT", 1, 100),
      row("WITHDRAWAL", 1, 15),
      row("DIVIDEND", 1, 5),
      row("FEE", 1, 2),
    ]),
  ).toMatchObject({ cash: 88, profit: 3, capital: 85 });
});
it("accounts for cash in weights", () => {
  expect(
    portfolio([row("DEPOSIT", 1, 35), row("BUY", 1, 10)], quotes).holdings[0]
      .weight,
  ).toBe(50);
});
it("adjusts drawdown for deposits", () => {
  expect(
    risk([
      { total: 100, capital: 100 },
      { total: 180, capital: 200 },
    ]).drawdown,
  ).toBeCloseTo(-20);
  expect(risk([]).volatility).toBeNull();
});
it("annualizes and refuses insufficient flows", () => {
  expect(
    xirr([
      [0, -100],
      [365 * 86400000, 110],
    ]),
  ).toBeCloseTo(10);
  expect(xirr([])).toBeNull();
});
it("subtracts opening value and excludes deposits from trading-day change", () => {
  const trade = { ...row("SELL", 1, 24, 1), date: "2024-05-16T11:00" };
  const flow = { ...row("DEPOSIT", 1, 500), date: "2024-05-16T10:00" };
  const p = portfolio(
    [...buys, trade, flow],
    quotes,
    Date.parse("2024-05-16T10:00Z"),
  );
  expect(p.daily).toBe(10);
});
it("matches a sale across lots and charges fees exactly once", () => {
  const p = portfolio([...buys, row("SELL", 3, 16, 2)], quotes);
  expect(p).toMatchObject({
    gross: 8,
    realized: 5,
    invested: 20,
    fees: 3,
    profit: 10,
  });
});
it("handles decimal money and refuses invalid ledger inputs", () => {
  const p = portfolio([row("DEPOSIT", 1, 0.3), row("BUY", 3, 0.1)]);
  expect(p.cash).toBe(0);
  expect(p.returnPct).toBeNull();
  expect(() => row("BUY", 1.5, 4)).toThrow();
  expect(() => row("BUY", 1, 20, -1)).toThrow();
  expect(() => row("BUY", 1, 1.005)).toThrow();
  expect(() => row("SPLIT", 1, 0)).toThrow();
  expect(() =>
    transaction.parse({ type: "BUY", symbol: "ABC", price: 2 }),
  ).toThrow();
  expect(() => transaction.parse({ type: "DEPOSIT", price: true })).toThrow();
});
it("rejects a duplicate import as a whole and preserves the source", () => {
  const source = empty();
  expect(() =>
    apply(source, { collection: "transactions", values: [...buys, buys[0]] }),
  ).toThrow(/Duplicate/);
  expect(source.transactions).toHaveLength(0);
});
it("flags review records, suppresses XIRR, and keeps reported cash separate", () => {
  const item = { ...row("DEPOSIT", 1, 100), review: true };
  const book = apply(
    { ...empty(), transactions: [item] },
    { collection: "reported", values: [123] },
  );
  expect(portfolio(book.transactions)).toMatchObject({ cash: 100, xirr: null });
});
it("returns sample volatility only after enough observations", () => {
  const list = Array.from({ length: 21 }, (_, i) => ({
    total: 100 + (i % 2),
    capital: 100,
    time: i * 86400000,
  }));
  expect(risk(list).volatility).toBeGreaterThan(0);
  expect(risk(list.slice(1)).volatility).toBeNull();
});
