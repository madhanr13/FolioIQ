import cron from "node-cron";
import { Instrument, Quote, Snapshot, User } from "./models.js";
import { expiryTime, expiryNotice } from "./token.js";
import { Upstox, syncInstruments, configured } from "./upstox.js";
import { portfolio, keyOf, ist } from "../shared/ledger.js";
import { checkAlerts } from "../shared/workspace.js";
const feeds = new Map();
const token = process.env.UPSTOX_ANALYTICS_TOKEN?.trim();
const problems = {
  "Token rejected":
    "Upstox rejected the token. Check expiry or revocation, replace UPSTOX_ANALYTICS_TOKEN and restart.",
  "Setup failed":
    "Instrument mapping failed. Check network access to Upstox and the 500-key limit. Retrying automatically.",
  Reconnecting:
    "Stream interrupted. Retrying with backoff and using REST where available.",
};
const benchmark = {
  key: "NIFTY",
  instrument: "NSE_INDEX|Nifty 50",
  name: "Nifty 50",
};
export function stop(owner) {
  const f = feeds.get(String(owner));
  if (f) {
    f.stopped = true;
    clearTimeout(f.timer);
    f.close?.();
    feeds.delete(String(owner));
  }
}
export function market(owner) {
  const f = feeds.get(String(owner));
  const status = f?.status || (configured ? "Owner only" : "Not configured");
  const expiry = f
    ? expiryTime(token, f.accepted, process.env.UPSTOX_TOKEN_EXPIRES_AT)
    : null;
  const quotes = f?.quotes || {};
  const lastUpdate =
    Math.max(0, ...Object.values(quotes).map((q) => q.time || 0)) || null;
  const stale = Object.values(quotes).some(
    (q) => Date.now() - q.time > 90000 || q.source === "cached",
  );
  return {
    configured: !!f && configured,
    status,
    expiry,
    notice: expiryNotice(expiry),
    error: problems[status] || f?.error || null,
    lastUpdate,
    freshness: lastUpdate
      ? stale
        ? "Stale or cached"
        : "Recent"
      : "No observations",
    socket: f?.socket || "Disconnected",
    sessions: f?.sessions || {},
    quotes,
  };
}
export function provider() {
  return new Upstox(token);
}
export async function start(user, emit) {
  const owner = String(user._id);
  stop(owner);
  if (!configured || !user.marketOwner) return;
  const f = {
    status: "Connecting",
    sessions: {},
    quotes: {},
    dirty: new Set(),
    attempt: 0,
  };
  feeds.set(owner, f);
  try {
    f.api = provider();
    const { book } = user;
    const keys = [
      ...new Set(
        [
          ...portfolio(book.transactions).holdings,
          ...book.transactions.filter(
            (t) => t.type === "SELL" && t.date.startsWith(ist().slice(0, 10)),
          ),
          ...book.watch,
          ...book.alerts.filter((a) => a.enabled),
        ].map(keyOf),
      ),
    ];
    for (const row of await Quote.find({
      owner,
      key: { $in: [...keys, "NIFTY"] },
    }).lean())
      f.quotes[row.key] = { ...row.data, source: "cached" };
    try {
      await syncInstruments();
    } catch {
      if (!(await Instrument.exists({}))) throw Error("Mapping unavailable");
      f.mappingWarning =
        "Using saved instrument mapping. Check connectivity to Upstox.";
    }
    const instruments = await Instrument.find({ key: { $in: keys } }).lean();
    const lookup = new Map(
      [...instruments, benchmark].map((i) => [i.instrument, i]),
    );
    f.keys = [...lookup.keys()];
    if (f.keys.length > 500) {
      f.keys = null;
      throw new Error("Subscription limit");
    }
    f.receive = (tick, source) => {
      if (
        f.stopped ||
        !Number.isFinite(tick.time) ||
        tick.time <= 0 ||
        tick.time > Date.now() + 30000 ||
        !Number.isFinite(tick.price) ||
        !(tick.price > 0)
      )
        return;
      const item = lookup.get(tick.instrument);
      if (!item || f.quotes[item.key]?.time > tick.time) return;
      f.quotes[item.key] = {
        ...f.quotes[item.key],
        ...tick,
        name: item.name,
        source,
      };
      f.dirty.add(item.key);
    };
    const connect = () => {
      if (f.stopped || f.status === "Token rejected") return;
      f.socket = "Connecting";
      f.close = f.api.stream(
        f.keys,
        (t) => {
          f.status = "Streaming";
          f.socket = "Connected";
          f.accepted = true;
          f.attempt = 0;
          f.receive(t, "stream");
        },
        (code) => {
          if (f.stopped) return;
          f.socket = "Disconnected";
          if ([401, 403].includes(code) || f.status === "Token rejected") {
            f.status = "Token rejected";
            emit(owner);
            return;
          }
          f.status = "Reconnecting";
          f.timer = setTimeout(
            connect,
            (code === 429 ? 120000 : Math.min(60000, 1000 * 2 ** f.attempt++)) +
              Math.random() * 500,
          );
        },
      );
    };
    connect();
    await refresh(f);
    emit(owner);
  } catch {
    f.status = "Setup failed";
  }
}
async function refresh(f) {
  if (
    !f.keys ||
    f.stopped ||
    f.status === "Token rejected" ||
    f.retry > Date.now()
  )
    return;
  try {
    f.error = f.mappingWarning || null;
    if (
      f.status !== "Streaming" ||
      Object.keys(f.quotes).length < f.keys.length ||
      Object.values(f.quotes).some((q) => Date.now() - q.time > 90000)
    ) {
      for (const tick of await f.api.quotes(f.keys)) f.receive(tick, "REST");
      f.accepted = true;
    }
    for (const ex of ["NSE", "BSE"]) f.sessions[ex] = await f.api.status(ex);
  } catch (e) {
    f.sessions = {};
    if ([401, 403].includes(e.status)) {
      f.status = "Token rejected";
      f.close?.();
      return;
    }
    if (e.status === 429) {
      f.retry = Date.now() + 120000;
      f.error = "Upstox rate limit reached. Polling paused for two minutes.";
    } else
      f.error =
        "REST update unavailable. Check connectivity; polling retries automatically.";
  }
}
async function flush(owner, f, emit) {
  if (!f.dirty.size || f.busy) return;
  f.busy = true;
  const keys = [...f.dirty];
  f.dirty.clear();
  try {
    const user = await User.findById(owner)
      .select("book version session")
      .lean();
    if (!user || f.stopped) return;
    const next = checkAlerts(user.book, f.quotes);
    if (JSON.stringify(next.alerts) !== JSON.stringify(user.book.alerts)) {
      const result = await User.updateOne(
        { _id: owner, version: user.version },
        { $set: { book: next }, $inc: { version: 1 } },
      );
      if (!result.modifiedCount) keys.forEach((k) => f.dirty.add(k));
      emit(owner);
    } else {
      const { ledger: _, ...valuation } = portfolio(
        user.book.transactions,
        f.quotes,
      );
      emit(owner, user.session, {
        version: user.version,
        valuation,
        feed: market(owner),
      });
    }
    if (!f.saved || Date.now() - f.saved > 30000) {
      await Quote.bulkWrite(
        Object.entries(f.quotes).map(([key, data]) => ({
          updateOne: {
            filter: { owner, key },
            update: { $set: { data, updatedAt: new Date() } },
            upsert: true,
          },
        })),
      );
      f.saved = Date.now();
    }
  } catch {
    keys.forEach((k) => f.dirty.add(k));
  } finally {
    f.busy = false;
  }
}
async function snapshot(owner, f) {
  const user = await User.findById(owner).lean();
  if (!user || f.stopped) return;
  const p = portfolio(user.book.transactions, f.quotes);
  if (
    !p.holdings.length ||
    p.warnings.length ||
    p.holdings.some((h) => ist(h.time).slice(0, 10) !== ist().slice(0, 10))
  )
    return;
  const time = new Date(ist().slice(0, 10) + "T15:40:00+05:30");
  await Snapshot.updateOne(
    { owner, time },
    {
      $set: {
        capital: p.capital,
        total: p.total,
        benchmark:
          f.quotes.NIFTY?.time &&
          ist(f.quotes.NIFTY.time).slice(0, 10) === ist().slice(0, 10)
            ? f.quotes.NIFTY.price
            : null,
      },
    },
    { upsert: true },
  );
}
export async function runJobs(emit) {
  if (!configured) return;
  let owner = await User.findOne({ marketOwner: true }).lean();
  if (!owner && (await User.countDocuments()) === 1)
    owner = await User.findOneAndUpdate(
      {},
      { $set: { marketOwner: true } },
      { new: true },
    ).lean();
  if (owner) void start(owner, emit);
  setInterval(() => {
    for (const [owner, f] of feeds) void flush(owner, f, emit);
  }, 2000);
  cron.schedule(
    "* * * * *",
    async () => {
      for (const [owner, f] of feeds) {
        if (f.status === "Setup failed") {
          const user = await User.findById(owner).lean();
          if (user) void start(user, emit);
        } else await refresh(f);
      }
    },
    { noOverlap: true },
  );
  cron.schedule(
    "40 15 * * 1-5",
    async () => {
      for (const [owner, f] of feeds) await snapshot(owner, f);
    },
    { timezone: "Asia/Kolkata" },
  );
}
