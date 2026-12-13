import { gunzipSync } from "node:zlib";
import WebSocket from "ws";
import protobuf from "protobufjs";
import { Instrument } from "./models.js";
import { ist } from "../shared/ledger.js";
import { day } from "../shared/analytics.js";
const base = "https://api.upstox.com";
export const configured = Boolean(process.env.UPSTOX_ANALYTICS_TOKEN?.trim());
if ((process.env.MARKET_DATA_PROVIDER || "upstox") !== "upstox")
  throw Error("Only Upstox is supported");
let sync,
  lastSync = 0;
export function syncInstruments() {
  if (Date.now() - lastSync < 86400000) return;
  return (sync ??= (async () => {
    for (const exchange of ["NSE", "BSE"]) {
      const r = await fetch(
        `https://assets.upstox.com/market-quote/instruments/exchange/${exchange}.json.gz`,
        { signal: AbortSignal.timeout(45000) },
      );
      if (!r.ok) throw new Error("Instrument master unavailable");
      const data = Buffer.from(await r.arrayBuffer());
      const list = JSON.parse(
        (data[0] === 31 ? gunzipSync(data) : data).toString(),
      );
      const instruments = new Map();
      for (const i of list)
        if (
          i.segment === exchange + "_EQ" &&
          i.trading_symbol &&
          i.instrument_key
        ) {
          const symbol = i.trading_symbol,
            key = exchange + ":" + symbol;
          instruments.set(key, {
            symbol,
            key,
            name: i.name,
            exchange,
            instrument: i.instrument_key,
          });
        }
      await Instrument.bulkWrite(
        [...instruments].map(([key, v]) => ({
          updateOne: { filter: { key }, update: { $set: v }, upsert: true },
        })),
      );
    }
    lastSync = Date.now();
  })().finally(() => {
    sync = null;
  }));
}
// Wire-compatible LTPC subset of Upstox MarketDataFeed V3. Unknown fields are skipped.
export const feedType = protobuf
  .parse(
    `syntax="proto3";
message LTPC {double ltp=1; int64 ltt=2; double cp=4;}
message Feed {LTPC ltpc=1;}
message FeedResponse { map<string,Feed> feeds=2; int64 currentTs=3; }`,
  )
  .root.lookupType("FeedResponse");
export function subscribe(socket, instruments) {
  socket.send(
    Buffer.from(
      JSON.stringify({
        guid: crypto.randomUUID(),
        method: "sub",
        data: { mode: "ltpc", instrumentKeys: instruments },
      }),
    ),
  );
}
export class Upstox {
  constructor(token) {
    this.token = token;
  }
  async get(path) {
    const r = await fetch(base + path, {
      headers: { Authorization: "Bearer " + this.token },
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok)
      throw Object.assign(new Error("Market request failed"), {
        status: r.status,
      });
    return (await r.json()).data;
  }
  async candles(key) {
    const date = (t) => ist(t).slice(0, 10);
    const data = await this.get(
      `/v3/historical-candle/${encodeURIComponent(key)}/days/1/${date(Date.now())}/${date(Date.now() - 365 * day)}`,
    );
    return data.candles
      .map(([time, open, high, low, close, volume]) => ({
        time: time.slice(0, 10),
        open,
        high,
        low,
        close,
        volume,
      }))
      .reverse();
  }
  async status(exchange) {
    return (await this.get("/v2/market/status/" + exchange)).status;
  }
  async quotes(keys) {
    const data = await this.get(
      "/v2/market-quote/quotes?instrument_key=" +
        encodeURIComponent(keys.join(",")),
    );
    return Object.values(data).map((q) => ({
      instrument: q.instrument_token,
      price: q.last_price,
      previous: q.ohlc.close,
      time: Number(q.last_trade_time) || Date.parse(q.timestamp),
      volume: q.volume,
    }));
  }
  stream(keys, onQuote, onClose) {
    const socket = new WebSocket(
      "wss://api.upstox.com/v3/feed/market-data-feed",
      {
        headers: { Authorization: "Bearer " + this.token },
        followRedirects: true,
        handshakeTimeout: 12000,
      },
    );
    let alive = true,
      status;
    const interval = setInterval(() => {
      if (!alive) return socket.terminate();
      alive = false;
      if (socket.readyState === 1) socket.ping();
    }, 30000);
    socket.on("open", () => subscribe(socket, keys));
    socket.on("pong", () => {
      alive = true;
    });
    socket.on("message", (bytes) => {
      alive = true;
      try {
        const packet = feedType.decode(bytes);
        for (const [instrument, { ltpc }] of Object.entries(packet.feeds)) {
          if (ltpc)
            onQuote({
              instrument,
              price: ltpc.ltp,
              previous: ltpc.cp,
              time:
                Number(ltpc.ltt) ||
                (instrument.startsWith("NSE_INDEX|")
                  ? Number(packet.currentTs)
                  : 0),
            });
        }
      } catch {
        socket.terminate();
      }
    });
    socket.on("error", (err) => {
      status = Number(err.message.match(/\b(401|403|429)\b/)?.[1]) || undefined;
    });
    socket.on("close", () => {
      clearInterval(interval);
      onClose(status);
    });
    return () => socket.terminate();
  }
}
