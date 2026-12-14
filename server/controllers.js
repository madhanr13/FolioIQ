import { z } from "zod";
import { User, Instrument, Snapshot } from "./models.js";
import { apply } from "../shared/workspace.js";
import { portfolio, symbol, exchange } from "../shared/ledger.js";
import { start, market, provider } from "./market.js";
import { syncInstruments, configured } from "./upstox.js";
export async function dashboard({ user }, res) {
  const owner = user._id,
    feed = market(owner);
  const series = await Snapshot.find({ owner }).sort({ time: 1 }).lean();
  res.json({
    email: user.email,
    version: user.version,
    book: user.book,
    feed,
    summary: portfolio(user.book.transactions, feed.quotes),
    series: series.map(({ total, capital, benchmark, time }) => ({
      total,
      capital,
      benchmark,
      time: +time,
    })),
  });
}
export async function save(req, res) {
  const { user, body } = req;
  const version = z.number().int().parse(body.version);
  if (version !== user.version)
    return res
      .status(409)
      .json({ error: "Portfolio changed. Refresh before saving." });
  const book = apply(user.book, body);
  if (Buffer.byteLength(JSON.stringify(book)) > 12000000)
    return res.status(413).json({ error: "Account storage limit reached" });
  const result = await User.updateOne(
    { _id: user._id, version },
    { $set: { book }, $inc: { version: 1 } },
  );
  if (!result?.modifiedCount)
    return res
      .status(409)
      .json({ error: "Portfolio changed. Refresh before saving." });
  if (body.collection === "transactions") {
    const prior = user.book.transactions.find((t) => t.id === body.id);
    const dates = [prior, ...book.audit[0].items]
      .filter(Boolean)
      .map((t) => (t.date ? new Date(t.date + "+05:30").getTime() : 0));
    await Snapshot.deleteMany({
      owner: user._id,
      time: { $gte: new Date(Math.min(...dates)) },
    });
  }
  if (["transactions", "watch", "alerts"].includes(body.collection))
    void start({ ...user, book }, req.app.locals.emit);
  req.app.locals.emit(String(user._id));
  res.json({ ok: true });
}
export async function search({ query }, res) {
  const q = symbol.parse(query.q);
  if (!(await Instrument.exists({}))) {
    try {
      await syncInstruments();
    } catch {
      return res.status(503).json({
        error:
          "Instrument list unavailable. Check network access to Upstox or enter a symbol manually.",
      });
    }
  } else void syncInstruments()?.catch(() => {});
  res.json(
    await Instrument.find({
      symbol: { $regex: "^" + q.replaceAll(".", "\\.") },
    })
      .sort({ symbol: 1 })
      .limit(20)
      .lean(),
  );
}
export async function candles({ query, user }, res) {
  const item = await Instrument.findOne({
    symbol: symbol.parse(query.symbol),
    exchange: exchange.parse(query.exchange),
  });
  if (!item || !user.marketOwner || !configured) return res.json([]);
  try {
    const history = await provider().candles(item.instrument);
    const bar = market(user._id).quotes[item.key]?.sessionBar;
    if (bar && (!history.length || history.at(-1).time < bar.time))
      history.push(bar);
    res.json(history);
  } catch {
    res
      .status(503)
      .json({ error: "Candles unavailable. Check broker authorization." });
  }
}
