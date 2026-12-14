import { afterEach, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { expiryTime, expiryNotice } from "../server/token.js";
import { day } from "../shared/analytics.js";
import { portfolio, transaction } from "../shared/ledger.js";
import { empty } from "../shared/workspace.js";
const sockets = [];
vi.mock("ws", () => ({
  default: class extends EventEmitter {
    constructor(url, opts) {
      super();
      this.url = url;
      this.opts = opts;
      this.readyState = 1;
      sockets.push(this);
    }
    send(bytes) {
      this.command = JSON.parse(bytes);
    }
    terminate() {
      this.readyState = 3;
      this.emit("close");
    }
    ping() {}
  },
}));
vi.mock("../server/models.js", () => ({
  Instrument: {
    bulkWrite: vi.fn(),
    find: () => ({
      lean: async () => [
        { key: "NSE:ABC", instrument: "NSE_EQ|123", name: "Test equity" },
        {
          key: "NSE:NIFTY50",
          instrument: "NSE_INDEX|fixture",
          name: "Nifty 50",
        },
      ],
    }),
  },
  Quote: { find: () => ({ lean: async () => [] }) },
  Snapshot: {},
  User: {},
}));
const secret = crypto.randomUUID();
vi.stubEnv("UPSTOX_ANALYTICS_TOKEN", secret);
const { start, market, stop } = await import("../server/market.js");
const { Upstox, feedType } = await import("../server/upstox.js");
const user = {
  _id: "test",
  marketOwner: true,
  book: {
    ...empty(),
    transactions: [
      transaction.parse({ type: "BUY", qty: 5, symbol: "ABC", price: 10 }),
    ],
  },
};
function fixtures(status = 200, session = "NORMAL_OPEN") {
  const http = vi.fn(async (url, opts) => {
    if (url.includes("assets.upstox.com")) return Response.json([]);
    expect(opts.headers.Authorization).toBe("Bearer " + secret);
    if (status !== 200) return new Response(null, { status });
    if (url.includes("market/status"))
      return Response.json({ data: { status: session } });
    if (url.includes("market-quote/ohlc"))
      return Response.json({
        data: {
          x: {
            instrument_token: "NSE_EQ|123",
            live_ohlc: {
              ts: Date.now() - 120000,
              open: 10,
              high: 15,
              low: 9,
              close: 12.5,
              volume: 125,
            },
          },
        },
      });
    if (url.includes("historical-candle"))
      return Response.json({
        data: { candles: [["2025-04-01T09:15:00+05:30", 10, 20, 9, 12, 100]] },
      });
    return Response.json({
      data: {
        abc: {
          instrument_token: "NSE_EQ|123",
          last_trade_time: String(Date.now() - 120000),
          last_price: 12,
          volume: 125,
          ohlc: { close: 12 },
          cp: 11,
        },
      },
    });
  });
  vi.stubGlobal("fetch", http);
}
afterEach(() => {
  stop("test");
  vi.unstubAllGlobals();
  vi.useRealTimers();
  sockets.length = 0;
});
it("checks expiry boundaries without inventing an issue date", () => {
  const now = Date.now();
  const jwt =
    "a." +
    Buffer.from(JSON.stringify({ exp: Math.floor(now / 1000) })).toString(
      "base64url",
    ) +
    ".b";
  expect(expiryTime(jwt, false)).toBeNull();
  expect(expiryTime(jwt, true)).toBe(Math.floor(now / 1000) * 1000);
  expect(expiryTime("opaque", true)).toBeNull();
  expect(expiryNotice(now + 31 * day, now)).toBeNull();
  for (const d of [1, 7, 30])
    expect(expiryNotice(now + d * day, now).message).toContain(`${d} day`);
  expect(expiryNotice(now, now).message).toContain("expired");
});
it("subscribes privately, falls back to REST, decodes ticks, updates gains and reconnects", async () => {
  vi.useFakeTimers();
  fixtures();
  await start(user, vi.fn());
  expect(market("test").freshness).toBe("Stale or cached");
  expect(market("test").quotes["NSE:ABC"].source).toBe("REST");
  const socket = sockets[0];
  expect(socket.opts.headers.Authorization).toBe("Bearer " + secret);
  socket.emit("open");
  expect(socket.command.data.instrumentKeys).toContain("NSE_INDEX|fixture");
  expect(market("test").quotes["NSE:ABC"].previous).toBe(11);
  expect(market("test").socket).toBe("Connected");
  expect(socket.command.data.instrumentKeys).toContain("NSE_EQ|123");
  const packet = feedType
    .encode({
      feeds: { "NSE_EQ|123": { ltpc: { ltp: 15, ltt: Date.now(), cp: 12 } } },
    })
    .finish();
  socket.emit("message", packet);
  const current = market("test");
  expect(current.status).toBe("Streaming");
  expect(current.freshness).toBe("Recent");
  expect(current.quotes["NSE:ABC"].sessionBar).toBeFalsy();
  expect(current.sessions.NSE).toBe("NORMAL_OPEN");
  expect(JSON.stringify(current)).not.toContain(secret);
  expect(market("other").quotes).toEqual({});
  const p = portfolio(user.book.transactions, current.quotes);
  expect(p.unrealized).toBe(25);
  expect(p.holdings[0].day).toBeCloseTo(25);
  socket.terminate();
  expect(market("test").status).toBe("Reconnecting");
  await vi.advanceTimersByTimeAsync(1600);
  expect(sockets).toHaveLength(2);
  sockets[1].emit("open");
  expect(sockets[1].command.data.instrumentKeys).toEqual(
    socket.command.data.instrumentKeys,
  );
  sockets[1].terminate();
  await vi.advanceTimersByTimeAsync(1700);
  expect(sockets).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(900);
  expect(sockets).toHaveLength(3);
  await vi.advanceTimersByTimeAsync(91000);
  expect(market("test").freshness).toBe("Stale or cached");
});
it("does not present an after-hours LTPC snapshot as live trading", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-03-04T18:00:00+05:30"));
  fixtures(200, "CLOSING_END");
  await start(user, vi.fn());
  sockets[0].emit("open");
  sockets[0].emit(
    "message",
    feedType
      .encode({
        feeds: { "NSE_EQ|123": { ltpc: { ltp: 13, ltt: Date.now(), cp: 11 } } },
      })
      .finish(),
  );
  expect(market("test")).toMatchObject({
    status: "Market closed",
    socket: "Connected",
    quotes: {
      "NSE:ABC": {
        price: 13,
        previous: 11,
        volume: 125,
        sessionBar: { time: "2026-03-04", close: 12.5 },
      },
    },
  });
  const p = portfolio(user.book.transactions, market("test").quotes);
  expect(p).toMatchObject({
    holdingsChange: 10,
    markedHoldings: 65,
    unrealized: 15,
  });
  await vi.advanceTimersByTimeAsync(day);
  expect(market("test").quotes["NSE:ABC"].sessionBar).toBeFalsy();
});
it("hydrates volume when a fresh stream snapshot arrives before REST", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-03-04T12:00:00+05:30"));
  fixtures();
  const time = Date.now();
  const http = globalThis.fetch;
  vi.stubGlobal("fetch", async (url, opts) => {
    if (url.endsWith("/status/NSE")) {
      const socket = sockets[0];
      socket.emit("open");
      socket.emit(
        "message",
        feedType
          .encode({
            feeds: { "NSE_EQ|123": { ltpc: { ltp: 13, ltt: time, cp: 11 } } },
          })
          .finish(),
      );
    }
    return http(url, opts);
  });
  await start(user, vi.fn());
  expect(market("test").quotes["NSE:ABC"]).toMatchObject({
    price: 13,
    volume: 125,
    volumeTime: time - 120000,
  });
});
it("surfaces denied tokens without retrying them", async () => {
  vi.useFakeTimers();
  fixtures(401);
  await start(user, vi.fn());
  expect(market("test").status).toBe("Token rejected");
  await vi.advanceTimersByTimeAsync(60000);
  expect(sockets).toHaveLength(1);
});
it("reports quota exhaustion and maps historical candles", async () => {
  fixtures(429);
  await start(user, vi.fn());
  expect(market("test").error).toMatch(/rate limit/);
  fixtures();
  expect(await new Upstox(secret).candles("NSE_EQ|123")).toEqual([
    { time: "2025-04-01", open: 10, high: 20, low: 9, close: 12, volume: 100 },
  ]);
});
