import { z } from "zod";
import {
  portfolio,
  transaction,
  Invalid,
  keyOf,
  symbol,
  exchange,
} from "./ledger.js";
const item = z.object({ id: z.uuid().optional() });
const instrument = item.extend({ symbol, exchange });
export const validators = {
  transactions: transaction,
  watch: instrument,
  alerts: instrument
    .extend({
      direction: z.enum(["above", "below"]),
      metric: z.enum(["price", "percent"]),
      target: z.coerce.number().min(-100).max(1e9),
      enabled: z.boolean().default(true),
    })
    .refine(
      (a) => a.metric === "percent" || a.target > 0,
      "Positive price required",
    ),
  goals: item.extend({
    name: z.string().trim().min(1).max(80),
    target: z.coerce.number().positive().max(1e12),
  }),
  journal: item.extend({
    title: z.string().trim().min(1).max(100),
    trade: z.string().max(40),
    ...Object.fromEntries(
      [
        "entry",
        "exit",
        "thesis",
        "target",
        "risk",
        "emotion",
        "lessons",
        "notes",
      ].map((k) => [k, z.string().max(2000)]),
    ),
  }),
};
export function empty() {
  return {
    transactions: [],
    watch: [],
    goals: [],
    alerts: [],
    journal: [],
    audit: [],
    notifications: [],
    reported: null,
  };
}
export const command = z.object({
  collection: z.enum([...Object.keys(validators), "reported"]),
  id: z.uuid().optional(),
  remove: z.boolean().optional(),
  values: z.array(z.unknown()).max(500).default([]),
});
export function apply(current, input) {
  const { collection, id, remove, values } = command.parse(input);
  const state = { ...current },
    at = Date.now();
  if (collection === "reported") {
    state.reported = z.coerce.number().min(-1e12).max(1e12).parse(values[0]);
    return state;
  }
  const rows = [...state[collection]],
    index = rows.findIndex((r) => r.id === id);
  if (id && index < 0) throw new Invalid("Record not found");
  if (remove ? !id : !values.length || (id && values.length !== 1))
    throw new Invalid("Invalid selection");
  const before = rows[index];
  if (collection === "transactions") {
    rows.forEach((row, i) => {
      if (!row.sequence) rows[i] = { ...row, sequence: i + 1 };
    });
    state.nextSequence ??= Math.max(0, ...rows.map((t) => t.sequence)) + 1;
  }
  const items = remove
    ? []
    : values.map((v) => ({
        ...validators[collection].parse(v),
        ...(collection === "transactions"
          ? { sequence: id ? rows[index].sequence : state.nextSequence++ }
          : {}),
        id: id || crypto.randomUUID(),
        at,
      }));
  if (id) rows.splice(index, 1, ...items);
  else rows.push(...items);
  if (rows.length > 5000) throw new Invalid("Workspace limit reached");
  if (collection === "watch" && new Set(rows.map(keyOf)).size !== rows.length)
    throw new Invalid("Already watching this symbol");
  if (collection === "transactions") {
    const seen = new Set();
    for (const t of rows) {
      const key = t.reference
        ? JSON.stringify([t.broker, t.reference])
        : JSON.stringify([
            t.type,
            t.date,
            keyOf(t),
            t.qty,
            t.price,
            t.broker,
            t.brokerage,
            t.tax,
            t.charges,
          ]);
      if (seen.has(key))
        throw new Invalid(
          "Duplicate transaction. Use unique broker references for identical trades.",
        );
      seen.add(key);
    }
    portfolio(rows);
    state.audit = [
      {
        at,
        before,
        items,
        action: remove ? "Deleted" : id ? "Edited" : "Added",
      },
      ...state.audit,
    ];
  }
  state[collection] = rows;
  return state;
}
export function checkAlerts(state, quotes) {
  const notifications = [];
  const alerts = state.alerts.map((a) => {
    const q = quotes[keyOf(a)];
    if (!a.enabled || !q || Date.now() - q.time > 90000) return a;
    const value =
      a.metric === "price"
        ? q.price
        : q.previous
          ? (q.price / q.previous - 1) * 100
          : null;
    if (value == null) return a;
    const hit = a.direction === "above" ? value >= a.target : value <= a.target;
    if (hit && !a.hit) notifications.push({ ...a, at: Date.now(), value });
    return { ...a, hit };
  });
  return {
    ...state,
    alerts,
    notifications: [...notifications, ...state.notifications].slice(0, 500),
  };
}
