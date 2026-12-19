// Run only against a unique loopback test database. No local .env is loaded.
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import https from "node:https";
import http from "node:http";
import tls from "node:tls";
import express from "express";
import mongoose from "mongoose";
import { chromium } from "playwright";
import { io } from "socket.io-client";
import gateway from "../api/[route].js";
import { hashPassword, nonce } from "../server/auth.js";
import { User } from "../server/models.js";
const tmp = mkdtempSync(join(tmpdir(), "folio-"));
const db = "folioiq_prod_test_" + nonce().slice(0, 12);
const uri = "mongodb://127.0.0.1:27017/" + db;
const origin = "https://localhost:5199",
  remote = "https://127.0.0.1:4199";
const env = {
  ...process.env,
  PORT: "4198",
  NODE_ENV: "production",
  APP_ORIGIN: origin,
  MONGODB_URI: uri,
  JWT_SECRET: nonce(),
  UPSTOX_ANALYTICS_TOKEN: "",
  REGISTRATION: "true",
};
let child, browser, front, back;
async function start() {
  child = spawn(process.execPath, ["server/server.js"], {
    env,
    stdio: "ignore",
  });
  for (let i = 0; i < 60; i++) {
    if (child.exitCode != null) throw Error("Startup failed");
    if (
      await fetch("http://127.0.0.1:4198/ready")
        .then((r) => r.ok)
        .catch(() => false)
    )
      return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw Error("Not ready");
}
async function stop() {
  if (child && child.exitCode === null && !child.killed) {
    const done = once(child, "exit");
    child.kill();
    await done;
  }
}
try {
  const key = join(tmp, "tls.key"),
    cert = join(tmp, "tls.pem");
  const win = "D:/Program Files/Git/usr/bin/openssl.exe";
  execFileSync(
    existsSync(win) ? win : "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=localhost",
      "-addext",
      "subjectAltName=DNS:localhost,IP:127.0.0.1",
      "-keyout",
      key,
      "-out",
      cert,
    ],
    { stdio: "ignore" },
  );
  const options = { key: readFileSync(key), cert: readFileSync(cert) };
  tls.setDefaultCACertificates([options.cert.toString()]);
  const dist = join(tmp, "dist");
  execFileSync(
    process.execPath,
    ["node_modules/vite/bin/vite.js", "build", "client", "--outDir", dist],
    { env: { ...env, VITE_API_URL: remote } },
  );
  assert.notEqual(spawnSyncMissing(), 0);
  function spawnSyncMissing() {
    try {
      execFileSync(process.execPath, ["server/server.js"], {
        env: { ...env, JWT_SECRET: "" },
        stdio: "ignore",
        timeout: 5000,
      });
      return 0;
    } catch (e) {
      return e.status ?? 0;
    }
  }
  await mongoose.connect(uri);
  const password = nonce(),
    email = "mobile@example.org";
  await User.create({
    email,
    password: await hashPassword(password),
    marketOwner: true,
  });
  await start();
  process.env.API_ORIGIN = remote;
  back = https.createServer(options, (req, res) => {
    const out = http.request(
      {
        host: "127.0.0.1",
        port: 4198,
        path: req.url,
        method: req.method,
        headers: req.headers,
      },
      (r) => {
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      },
    );
    out.on("error", () => res.writeHead(503).end());
    req.pipe(out);
  });
  back.on("upgrade", (req, socket, head) => {
    const out = http.request({
      host: "127.0.0.1",
      port: 4198,
      path: req.url,
      headers: req.headers,
    });
    out.on("upgrade", (r, peer, extra) => {
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\n" +
          Object.entries(r.headers)
            .map(([k, v]) => `${k}: ${v}`)
            .join("\r\n") +
          "\r\n\r\n",
      );
      peer.write(head);
      socket.write(extra);
      peer.pipe(socket).pipe(peer);
      peer.on("error", () => socket.destroy());
      socket.on("error", () => peer.destroy());
      peer.on("close", () => socket.destroy());
      socket.on("close", () => peer.destroy());
    });
    out.on("error", () => socket.destroy());
    out.on("response", () => socket.destroy());
    out.end();
  });
  back.listen(4199, "127.0.0.1");
  await once(back, "listening");
  const app = express();
  app.use(express.json());
  app.all("/api/:route", gateway);
  app.use(express.static(dist));
  app.get("/{*path}", (_, res) => res.sendFile(join(dist, "index.html")));
  front = https.createServer(options, app).listen(5199, "127.0.0.1");
  await once(front, "listening");
  const denied = io(remote, {
    transports: ["websocket"],
    extraHeaders: { Origin: origin },
    reconnection: false,
    rejectUnauthorized: false,
    timeout: 5000,
  });
  const [err] = await once(denied, "connect_error");
  denied.close();
  assert.equal(err.message, "Unauthorized");
  browser = await chromium.launch({ args: ["--ignore-certificate-errors"] });
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    hasTouch: true,
    viewport: { width: 360, height: 800 },
  });
  const page = await context.newPage();
  assert.equal((await page.request.get(origin + "/api/book")).status(), 401);
  assert.equal(
    (
      await page.request.post(origin + "/api/login", {
        headers: { Origin: "https://wrong.example" },
        data: { email, password },
      })
    ).status(),
    403,
  );
  await page.goto(origin + "/settings");
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, {
    timeout: 8000,
  });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).tap();
  await page.getByText("Portfolio overview").waitFor();
  const cookie = (await context.cookies()).find((c) => c.name === "folio");
  assert(
    cookie.secure &&
      cookie.httpOnly &&
      cookie.sameSite === "Lax" &&
      cookie.domain === "localhost",
  );
  await page.goto(origin + "/settings");
  const socket = page.getByText("Connected", { exact: true });
  await socket.waitFor();
  await stop();
  await socket.waitFor({ state: "hidden" });
  await start();
  await socket.waitFor();
  await page.reload();
  await socket.waitFor();
  await page.getByRole("button", { name: "Open navigation" }).tap();
  await page.locator(".profile").tap();
  await page.getByText("Sign out", { exact: true }).tap();
  await page.getByText("Welcome back").waitFor();
  assert.equal((await page.request.get(origin + "/api/book")).status(), 401);
  const paths = await page.evaluate(async () =>
    Promise.all(
      (await caches.keys()).map(async (k) =>
        (await (await caches.open(k)).keys()).map(
          (r) => new URL(r.url).pathname,
        ),
      ),
    ),
  );
  assert.deepEqual(paths.flat(), ["/offline.html"]);
  await context.setOffline(true);
  await page.goto(origin + "/transactions");
  await page.getByText("You’re offline").waitFor();
  console.log(
    "PASS: production owner login, TLS cookie, origin rejection, WSS auth/restart, deep links, touch logout, cache isolation and offline fallback",
  );
} finally {
  await browser?.close();
  front?.close();
  back?.close();
  await stop();
  if (mongoose.connection.name === db) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  rmSync(tmp, { recursive: true, force: true });
}
