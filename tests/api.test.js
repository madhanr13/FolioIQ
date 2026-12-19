import { afterAll, beforeAll, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import request from "supertest";
import { createApp } from "../server/app.js";
import { User } from "../server/models.js";
import { nonce } from "../server/auth.js";
import { Upstox, subscribe, feedType } from "../server/upstox.js";
import { checkAlerts, empty } from "../shared/workspace.js";
const origin = "http://localhost:5173",
  app = createApp(origin);
const credentials = { email: "user@example.org", password: nonce() };
const agent = request.agent(app);
const post = (url, body) =>
  agent
    .post("/api/" + url)
    .set("Origin", origin)
    .send(body);
beforeAll(async () => {
  process.env.JWT_SECRET = nonce();

  process.env.REGISTRATION = "true";
  await mongoose.connect(
    "mongodb://127.0.0.1:27017/folioiq_test_" + nonce().slice(0, 10),
    { serverSelectionTimeoutMS: 4000 },
  );
  await User.init();
});
afterAll(async () => {
  if (mongoose.connection.name?.startsWith("folioiq_test_"))
    await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});
it("rejects unauthenticated, cross-site and injected bodies", async () => {
  await agent.get("/api/book").expect(401);
  await agent.post("/api/register").send(credentials).expect(403);
  await post("login", { ...credentials, email: { $ne: null } }).expect(422);
});
it("persists a ledger through edit, concurrent conflict, relogin and deletion", async () => {
  const res = await post("register", credentials).expect(200);
  expect(res.headers["set-cookie"][0]).toContain("HttpOnly");
  const payload = {
    collection: "transactions",
    values: [{ type: "BUY", symbol: "TEST", price: 14, qty: 3 }],
    version: 0,
  };
  await post("book", payload).expect(200);
  await post("book", payload).expect(409);
  await post("book", { ...payload, version: 1 }).expect(422);
  const {
    body: { book, summary },
  } = await agent.get("/api/book").expect(200);
  expect(summary.invested).toBe(42);
  const id = book.transactions[0].id;
  await post("book", {
    ...payload,
    id,
    version: 1,
    values: [{ ...payload.values[0], qty: 2 }],
  }).expect(200);
  await post("logout", {}).expect(200);
  await agent.get("/api/book").expect(401);
  await post("login", credentials).expect(200);
  expect((await agent.get("/api/book")).body.summary.invested).toBe(28);
  const other = request.agent(app);
  await other
    .post("/api/register")
    .set("Origin", origin)
    .send({ ...credentials, email: "other@example.org" })
    .expect(200);
  expect((await other.get("/api/book")).body.book.transactions).toEqual([]);
  await post("book", {
    collection: "transactions",
    id,
    remove: true,
    version: 2,
  }).expect(200);
  const deleted = (await agent.get("/api/book")).body;
  expect(deleted.summary.invested).toBe(0);
  expect(deleted.book.audit).toHaveLength(3);
}, 15000);
it("fails closed in production even with registration enabled", async () => {
  vi.stubEnv("NODE_ENV", "production");
  try {
    const prod = request(createApp(origin));
    await prod.get("/api/access").expect({ registration: false });
    await prod
      .post("/api/register")
      .set("Origin", origin)
      .send(credentials)
      .expect(403);
    await prod
      .post("/api/login")
      .set("Origin", origin)
      .send(credentials)
      .expect(401);
    await prod.get("/ready").expect(503);
  } finally {
    vi.unstubAllEnvs();
  }
});
it("normalizes provider quotes and surfaces throttling", async () => {
  const mock = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        data: {
          A: {
            instrument_token: "NSE_EQ|A",
            last_price: 12,
            ohlc: { close: 12 },
            last_trade_time: "1000",
          },
        },
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ data: { A: { instrument_token: "NSE_EQ|A", cp: 10 } } }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 429 }));
  vi.stubGlobal("fetch", mock);
  try {
    const provider = new Upstox("test");
    expect(await provider.quotes(["NSE_EQ|A"])).toMatchObject([
      { price: 12, previous: 10, time: 1000 },
    ]);
    await expect(provider.status("NSE")).rejects.toMatchObject({ status: 429 });
  } finally {
    vi.unstubAllGlobals();
  }
});
it("subscribes in binary LTPC mode and decodes a wire fixture", () => {
  const socket = { send: vi.fn() };
  subscribe(socket, ["test"]);
  const bytes = socket.send.mock.calls[0][0];
  expect(Buffer.isBuffer(bytes)).toBe(true);
  expect(JSON.parse(bytes)).toMatchObject({
    method: "sub",
    data: { mode: "ltpc", instrumentKeys: ["test"] },
  });
  expect(
    feedType.decode(Buffer.from("12100a0141120b0a09090000000000002940", "hex"))
      .feeds.A.ltpc.ltp,
  ).toBe(12.5);
});
it("alerts once on crossing and rearms only after reset", () => {
  let book = {
    ...empty(),
    alerts: [
      {
        symbol: "ABC",
        exchange: "NSE",
        direction: "above",
        metric: "price",
        target: 10,
        enabled: true,
      },
    ],
  };
  for (const price of [9, 10, 11, 9, 12, 13])
    book = checkAlerts(book, { "NSE:ABC": { time: Date.now(), price } });
  expect(book.notifications).toHaveLength(2);
});
it("triggers an exact percentage threshold using the prior close rather than the session bar", () => {
  const book = {
    ...empty(),
    alerts: [
      {
        symbol: "ABC",
        exchange: "NSE",
        direction: "above",
        metric: "percent",
        target: 15,
        enabled: true,
      },
    ],
  };
  const q = {
    price: 115,
    previous: 100,
    sessionBar: { close: 114 },
    time: Date.now(),
  };
  expect(checkAlerts(book, { "NSE:ABC": q }).notifications[0]?.value).toBe(15);
  expect(
    checkAlerts(book, { "NSE:ABC": { ...q, time: Date.now() - 91000 } })
      .notifications,
  ).toHaveLength(0);
});
