// Opt-in local acceptance. No test marks, ledger changes or alert writes.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import mongoose from "mongoose";
import Decimal from "decimal.js";
import { checkAlerts, empty } from "../shared/workspace.js";
const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
}).format;

const smoke = process.argv.includes("--closed");
const persisted = process.argv.includes("--saved-alert");
const minutes = Number(
  process.argv.find((v) => v.startsWith("--minutes="))?.split("=")[1] ?? 45,
);
const required = smoke
  ? ["recovery", "closed valuation"]
  : [
      "recovery",
      "opening",
      "changing valuation",
      persisted ? "saved alert crossing" : "in-memory alert crossing",
    ];
const passed = new Set();
function pass(name) {
  if (!passed.has(name)) console.log("PASS:", name);
  passed.add(name);
}
// Use the production reconnect loop in this process only. Interrupt the
// secondary subscription once, after receiving its first decoded LTPC.
async function recovery(email) {
  const { User } = await import("../server/models.js");
  const { start, stop } = await import("../server/market.js");
  const { Upstox } = await import("../server/upstox.js");
  await mongoose.connect(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 5000,
  });
  const user = await User.findOne({ email, marketOwner: true })
    .select("book marketOwner")
    .lean();
  if (!user) throw Error();
  const original = Upstox.prototype.stream;
  let attempts = 0,
    first,
    timer;
  const recovered = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(Error()), 90000);
    Upstox.prototype.stream = function (keys, receive, ...callbacks) {
      const attempt = ++attempts;
      const close = original.call(
        this,
        keys,
        (tick) => {
          receive(tick);
          if (!first) {
            first = tick.instrument;
            close();
          } else if (
            attempt > 1 &&
            first === tick.instrument &&
            tick.price > 0 &&
            tick.time > 0
          )
            resolve();
        },
        ...callbacks,
      );
      return close;
    };
  });
  try {
    await Promise.all([start(user, () => {}), recovered]);
    pass("recovery");
  } finally {
    clearTimeout(timer);
    stop(user._id);
    Upstox.prototype.stream = original;
  }
}

function verifyTotals(p, feed) {
  let value = new Decimal(0),
    basis = new Decimal(0),
    change = new Decimal(0);
  for (const h of p.holdings) {
    const q = feed.quotes[h.key];
    if (!q?.previous || q.price !== h.price || q.time !== h.time) throw Error();
    value = value.plus(new Decimal(q.price).times(h.qty));
    basis = basis.plus(h.invested);
    change = change.plus(new Decimal(q.price).minus(q.previous).times(h.qty));
  }
  if (
    !value.toDP(2).eq(p.markedHoldings) ||
    !value.minus(basis).toDP(2).eq(p.unrealized) ||
    !change.toDP(2).eq(p.holdingsChange)
  )
    throw Error();
  return inr(p.complete ? value.plus(p.cash).toNumber() : value.toNumber());
}

let browser,
  stage = "startup";
try {
  if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 600) throw Error();
  browser = await chromium.launch();
  process.loadEnvFile(".env");
  const { email, password } = JSON.parse(
    readFileSync("private/owner.json", "utf8"),
  );
  const origin = "http://localhost:5173";
  const page = await browser.newPage({ baseURL: origin });
  stage = "local authentication";
  const login = await page.request.post("/api/login", {
    headers: { Origin: origin },
    data: { email, password },
    maxRedirects: 0,
  });
  if (!login.ok()) throw Error();
  const getBook = async () => {
    const response = await page.request.get("/api/book");
    if (!response.ok()) throw Error();
    return response.json();
  };
  const initial = await getBook();
  if (!initial.feed.configured || !initial.summary.holdings.length)
    throw Error();
  const alerts = initial.book.alerts.filter(
    (a) => a.enabled && a.metric === "price" && a.exchange === "NSE",
  );
  if (!smoke && persisted && !alerts.length)
    console.log(
      "No enabled NSE price alert: crossing cannot pass. Configure one before starting.",
    );
  let prior = initial.feed.sessions.NSE;
  let last,
    failed = false;
  const armed = new Map();
  let probe;
  const frames = [];
  page.on("pageerror", () => {
    failed = true;
  });
  page.on("websocket", (ws) =>
    ws.on("framereceived", ({ payload }) => {
      if (typeof payload === "string" && payload.startsWith('42["valuation"')) {
        frames.push(JSON.parse(payload.slice(2))[1]);
        if (frames.length > 10) frames.shift();
      }
    }),
  );
  await page.addInitScript(() => {
    localStorage.signedIn = "1";
  });
  await page.goto("/");
  stage = "secondary Upstox reconnect";
  await recovery(email);
  await mongoose.disconnect();
  stage = "session and browser observations";
  const deadline = Date.now() + (smoke ? 90000 : minutes * 60000);
  let nextRead = 0;
  while (Date.now() < deadline && !required.every((k) => passed.has(k))) {
    if (failed) throw Error();
    if (Date.now() >= nextRead) {
      const account = await getBook();
      if (
        JSON.stringify(account.book.transactions) !==
        JSON.stringify(initial.book.transactions)
      )
        throw Error();
      for (const n of account.book.notifications) {
        const a = alerts.find((a) => a.id === n.id);
        if (
          a &&
          n.at > armed.get(a.id) &&
          n.target === a.target &&
          n.direction === a.direction &&
          (a.direction === "above" ? n.value >= a.target : n.value <= a.target)
        )
          pass("saved alert crossing");
      }
      nextRead = Date.now() + 10000;
    }
    const message = frames.shift();
    if (!message) {
      await page.waitForTimeout(500);
      continue;
    }
    const { feed, valuation: p } = message;
    const session = feed.sessions.NSE;
    if (session === "NORMAL_OPEN" && prior && prior !== "NORMAL_OPEN")
      pass("opening");
    if (session) prior = session;
    if (
      feed.socket !== "Connected" ||
      p.markedHoldings == null ||
      p.holdingsChange == null
    )
      continue;
    const text = verifyTotals(p, feed);
    const fresh = (q) => q?.source === "stream" && Date.now() - q.time <= 90000;
    if (!smoke && session === "NORMAL_OPEN") {
      // Arm both directions one paisa away from the first genuine trade.
      // The alert engine only sees provider prices; nothing is persisted.
      if (!persisted && !passed.has("in-memory alert crossing")) {
        const h = p.holdings.find(
          (h) =>
            h.exchange === "NSE" && fresh(h) && (!probe || probe.key === h.key),
        );
        if (h && !probe) {
          const alerts = ["above", "below"].map((direction) => ({
            symbol: h.symbol,
            exchange: h.exchange,
            enabled: true,
            direction,
            metric: "price",
            target: new Decimal(h.price)
              .plus(direction === "above" ? 0.01 : -0.01)
              .toNumber(),
          }));
          probe = {
            key: h.key,
            time: h.time,
            book: checkAlerts({ ...empty(), alerts }, feed.quotes),
          };
        } else if (h && h.time > probe.time) {
          const result = checkAlerts(probe.book, feed.quotes);
          if (
            result.notifications.some(
              (n) =>
                n.value === h.price &&
                (n.direction === "above"
                  ? n.value >= n.target
                  : n.value <= n.target),
            )
          )
            pass("in-memory alert crossing");
        }
      }
      for (const a of alerts) {
        const q = feed.quotes["NSE:" + a.symbol];
        if (
          fresh(q) &&
          !armed.has(a.id) &&
          (a.direction === "above" ? q.price < a.target : q.price > a.target)
        )
          armed.set(a.id, Date.now());
      }
      const changed =
        last &&
        last.markedHoldings !== p.markedHoldings &&
        p.holdings.some(
          (h) =>
            h.exchange === "NSE" &&
            fresh(h) &&
            last.holdings.some(
              (old) =>
                old.key === h.key &&
                fresh(old) &&
                old.price !== h.price &&
                old.time < h.time,
            ),
        );
      if (
        changed &&
        last.realized === p.realized &&
        last.gross === p.gross &&
        last.invested === p.invested &&
        (await page
          .locator(".cards")
          .getByText(text, { exact: true })
          .isVisible())
      )
        pass("changing valuation");
      last = p;
    } else if (smoke && feed.status === "Market closed") {
      await page
        .locator(".cards")
        .getByText(text, { exact: true })
        .waitFor({ timeout: 5000 });
      pass("closed valuation");
    }
  }
  for (const name of required)
    if (!passed.has(name)) {
      console.log("NOT OBSERVED:", name);
      process.exitCode = 2;
    }
} catch {
  console.error("Acceptance failed at:", stage);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await mongoose.disconnect();
}
