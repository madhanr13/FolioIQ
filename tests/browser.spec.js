import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import Papa from "papaparse";
import { portfolio } from "../shared/ledger.js";
const errors = [];
test.beforeEach(async ({ page }, testInfo) => {
  errors.length = 0;
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto("/");
  if (testInfo.title.startsWith("register")) return;
  await page.getByRole("button", { name: "Create account" }).click();
  await page
    .getByLabel("Email")
    .fill(`test-${crypto.randomUUID()}@example.org`);
  await page.getByLabel("Password", { exact: true }).fill(crypto.randomUUID());
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Portfolio overview")).toBeVisible();
});
test.afterEach(() => expect(errors).toEqual([]));
test("valuation frames update the dashboard and open details without a book reload", async ({
  page,
}) => {
  const response = await page.request.post("/api/book", {
    headers: { Origin: "http://localhost:5187" },
    data: {
      collection: "transactions",
      version: 0,
      values: [{ type: "BUY", symbol: "ORBIT", qty: 3, price: 10 }],
    },
  });
  expect(response.ok()).toBeTruthy();
  const watch = await page.request.post("/api/book", {
    headers: { Origin: "http://localhost:5187" },
    data: { collection: "watch", version: 1, values: [{ symbol: "ORBIT" }] },
  });
  expect(watch.ok()).toBeTruthy();
  const { version, book, feed } = await (
    await page.request.get("/api/book")
  ).json();
  let socket;
  await page.routeWebSocket(/\/socket\.io\//, (ws) => {
    socket = ws;
    ws.connectToServer();
  });
  await page.reload();
  await page.locator(".instrument").click();
  await expect.poll(() => !!socket).toBe(true);
  const mark = (price, revision = version) => {
    const quotes = {
      "NSE:ORBIT": {
        price,
        previous: 10,
        sessionBar: { close: 14 },
        volume: 2345,
        time: Date.now(),
      },
    };
    socket.send(
      "42" +
        JSON.stringify([
          "valuation",
          {
            version: revision,
            feed: { ...feed, quotes },
            valuation: portfolio(book.transactions, quotes),
          },
        ]),
    );
  };
  mark(12);
  await expect(page.locator("dialog")).toContainText("₹12.00");
  mark(15);
  await expect(page.locator("dialog")).toContainText("₹15.00");
  mark(18, version - 1);
  await page.keyboard.press("Escape");
  await expect(page.locator(".cards")).toContainText("₹45.00");
  await expect(page.locator(".cards")).toContainText("+50.00%");
  await page.getByRole("link", { name: "Watchlist" }).click();
  const quote = page.locator(".row").filter({ hasText: "NSE:ORBIT" });
  await expect(quote).toContainText("LTP ₹15.00");
  await expect(quote).toContainText("Previous close ₹10.00");
  await expect(quote).toContainText("Session close ₹14.00");
  await expect(quote).toContainText("Vol 2,345");
  mark(16);
  await expect(quote).toContainText("+60.00%");
  await page.getByRole("link", { name: "Holdings", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Session close" }).click();
  await expect(page.locator(".instrument")).toBeInViewport();
  await expect(
    page.getByRole("columnheader", { name: "Session close" }),
  ).toHaveAttribute("aria-sort", "ascending");
});
test("authenticated socket refresh, corrected ledger, export and deletion", async ({
  page,
}) => {
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Transactions", exact: true }).click();
  const headers = { Origin: "http://localhost:5187" };
  const response = await page.request.post("/api/book", {
    headers,
    data: {
      collection: "transactions",
      version: 0,
      values: [
        { type: "DEPOSIT", price: 2000 },
        {
          type: "BUY",
          price: 100,
          symbol: "ALPHA",
          qty: 4,
          cashBefore: 1700,
          review: true,
          unverifiedPrice: true,
        },
      ],
    },
  });
  expect(response.ok()).toBe(true);
  await expect(page.getByText("ALPHA")).toBeVisible({ timeout: 5000 });
  await expect(page.getByText("₹1,300.00").first()).toBeVisible();
  await page.getByRole("button", { name: "Edit", exact: true }).first().click();
  await page.getByLabel("Price per unit").fill("110");
  await page.getByLabel("Price unverified").uncheck();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("₹1,260.00").first()).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export" }).click();
  const csv = await download;
  expect(csv.suggestedFilename()).toMatch(/\.csv$/);
  const exported = Papa.parse(await readFile(await csv.path(), "utf8"), {
    header: true,
  });
  expect(exported.data[1]).toMatchObject({
    symbol: "ALPHA",
    price: "110",
    cashBefore: "1700",
    unverifiedPrice: "false",
    sequence: "2",
  });
  await page.getByRole("button", { name: "Delete" }).first().click();
  await page.getByRole("button", { name: "Confirm delete" }).click();
  await expect(page.getByText("ALPHA")).toHaveCount(0);
  await page.getByRole("button", { name: "Audit" }).click();
  await expect(page.getByText(/Deleted 1/)).toBeVisible();
});
test("CSV preview, duplicate prevention, goals and journal", async ({
  page,
}) => {
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const navigate = (name) =>
    page.getByRole("navigation").getByText(name, { exact: true }).click();
  const file = {
    name: "sample.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("type,price,reference\nDEPOSIT,250,unique-qa-1\n"),
  };
  await navigate("Transactions");
  await btn("Import CSV").click();
  await page.getByLabel("CSV file").setInputFiles(file);
  await btn("Import 1 rows").click();
  await expect(page.getByText("Needs review")).toBeVisible();
  await btn("Import CSV").click();
  await page.getByLabel("CSV file").setInputFiles(file);
  await expect(page.getByRole("alert")).toContainText("Duplicate");
  await btn("Close").click();
  await navigate("Goals");
  await btn("New goal").click();
  await page.getByLabel("Goal name").fill("Long term");
  await page.getByLabel("Target (₹)").fill("900000");
  await btn("Save").click();
  await expect(page.getByText("Long term")).toBeVisible();
  await navigate("Trading journal");
  await btn("New entry").click();
  await page.getByLabel("Title", { exact: true }).fill("Exit review");
  await page.getByLabel("Mistakes & lessons").fill("Compare costs");
  await btn("Save").click();
  await expect(page.getByText("Exit review")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Exit review")).toBeVisible();
  await page.getByLabel("Search journal").fill("emotion");
  await expect(page.getByText("No matching journal entries.")).toBeVisible();
  await page.getByLabel("Search journal").fill("compare costs");
  await btn("Edit").click();
  await page.getByLabel("Linked transaction").selectOption({ index: 1 });
  await page.getByLabel("Title", { exact: true }).fill("Funding review");
  await btn("Save").click();
  await expect(page.getByText("Funding review")).toBeVisible();
  await btn("Delete").click();
  await btn("Confirm delete").click();
  await expect(page.getByText("Funding review")).toHaveCount(0);
  await navigate("Goals");
  await expect(page.getByText("Long term")).toBeVisible();
  await btn("Edit").click();
  await page.getByLabel("Goal name").fill("Revised goal");
  await btn("Save").click();
  await expect(page.getByText("Revised goal")).toBeVisible();
  await btn("Delete").click();
  await btn("Confirm delete").click();
  await expect(page.getByText("Revised goal")).toHaveCount(0);
});
test("authenticated themes, navigation, simulator and mobile layout", async ({
  page,
}) => {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const icon = await page.locator("link[rel=icon]").getAttribute("href");
  expect((await page.request.get(icon)).headers()["content-type"]).toContain(
    "image/svg+xml",
  );
  const current = await (await page.request.get("/api/book")).json();
  const values = [
    { type: "DEPOSIT", price: 80000 },
    { type: "BUY", symbol: "ORBIT", price: 560, qty: 10 },
    { type: "SELL", symbol: "ORBIT", price: 696, qty: 10 },
    { type: "BUY", symbol: "VISTA", price: 825, qty: 35 },
    { type: "BUY", symbol: "EMBER", price: 337, qty: 48 },
    { type: "BUY", symbol: "NORTH", price: 283, qty: 24, asset: "ETF" },
  ];
  const result = await page.request.post("/api/book", {
    headers: { Origin: "http://localhost:5187" },
    data: { version: current.version, collection: "transactions", values },
  });
  expect(result.ok()).toBeTruthy();
  await page.reload();
  await expect(page.getByText("VISTA").first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: "docs/overview.png" });
  await button("Toggle theme").click();
  await expect(page.locator("html")).toHaveClass("dark");
  await page.screenshot({ path: "docs/dark.png" });
  await button("Toggle theme").click();
  await page.getByText("Simulator", { exact: true }).click();
  await page.getByLabel("Scenario").selectOption("Buy more");
  await page.getByLabel("Execution price").fill("999");
  await expect(page.getByText("New average")).toBeVisible();
  await expect(page.getByText("₹829.83")).toBeVisible();
  test.setTimeout(120000);
  for (const width of [360, 390, 430, 768]) {
    await page.setViewportSize({ width, height: 844 });
    if (width === 430 || width === 768) await button("Toggle theme").click();
    for (const name of [
      "Overview",
      "Holdings",
      "Transactions",
      "Watchlist",
      "Analytics",
      "Risk analyser",
      "Simulator",
      "Trading journal",
      "Goals",
      "Settings",
    ]) {
      await button("Open navigation").click();
      await page
        .getByRole("navigation")
        .getByText(name, { exact: true })
        .click();
      await expect(page.locator("h1")).toContainText(
        name === "Overview" ? "Portfolio overview" : name,
      );
      await expect(page.locator("main .panel").first()).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        name,
      ).toBeLessThanOrEqual(width);
      if (name === "Overview")
        await page.screenshot({
          path: width === 390 ? "docs/mobile.png" : `docs/mobile-${width}.png`,
          animations: "disabled",
        });
      if (name === "Transactions") {
        await button("Add transaction").click();
        expect(
          await page
            .locator("dialog")
            .evaluate((d) => d.scrollWidth <= d.clientWidth),
        ).toBeTruthy();
        await button("Close").click();
      }
    }
  }
});
test("register, login, persist a purchase, edit and watch", async ({
  page,
}) => {
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const email = `qa-${crypto.randomUUID()}@example.org`;
  const password = crypto.randomUUID();
  async function credentials() {
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
  }
  await btn("Create account").click();
  await credentials();
  await btn("Create account").click();
  await expect(page.getByText("Personal account")).toBeVisible();
  await page.locator(".profile").click();
  await btn("Sign out").click();
  await expect(page.getByText("Welcome back")).toBeVisible();
  await credentials();
  await btn("Sign in").click();
  await expect(page.getByText("Personal account")).toBeVisible();
  await btn("Add transaction").click();
  await page.getByLabel("Symbol", { exact: true }).fill("EXAMPLE");
  await page.getByLabel("Price per unit").fill("15.25");
  await btn("Save").click();
  await page.getByRole("link", { name: "Transactions", exact: true }).click();
  await btn("Edit").click();
  await page.getByLabel("Quantity").fill("4");
  await btn("Save").click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await page.reload();
  await page.getByRole("link", { name: "Holdings", exact: true }).click();
  await expect(page.getByText("₹61.00", { exact: true }).first()).toBeVisible();
  await page.getByRole("link", { name: "Watchlist" }).click();
  await btn("Add symbol").click();
  await page.getByLabel("Symbol", { exact: true }).fill("DEMO");
  await btn("Save").click();
  await expect(page.getByText("NSE:DEMO")).toBeVisible();
  await page.reload();
  await expect(page.getByText("NSE:DEMO")).toBeVisible();
  await btn("Set alert").click();
  await page.getByLabel("Threshold").fill("45");
  await btn("Save").click();
  await expect(page.getByText(/NSE:DEMO above/)).toBeVisible();
  await btn("Disable").click();
  await expect(btn("Enable")).toBeVisible();
  await btn("Edit").last().click();
  await page.getByLabel("Threshold").fill("46");
  await btn("Save").click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(btn("Enable")).toBeVisible();
  await btn("Delete").last().click();
  await btn("Confirm delete").click();
  await expect(btn("Enable")).toHaveCount(0);
  await btn("Delete").click();
  await btn("Confirm delete").click();
  await expect(page.getByText("NSE:DEMO")).toHaveCount(0);
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(
    page.getByText(/Upstox Analytics Token is not configured/),
  ).toBeVisible();
});
test("mixed CSV, filters, cash, analytics, risk and all scenario modes", async ({
  page,
}) => {
  const go = (name) =>
    page.getByRole("navigation").getByText(name, { exact: true }).click();
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await go("Transactions");
  await click("Import CSV");
  await page.getByLabel("CSV file").setInputFiles({
    name: "mixed.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "type,symbol,qty,price,date,charges\nDEPOSIT,,,500,2025-01-01T10:00,\nBUY,XTEST,4,50,2025-01-02T10:00,1\nSELL,XTEST,2,60,2025-01-03T10:00,1",
    ),
  });
  await click("Import 3 rows");
  await click("Record balance");
  await page.locator("[name=amount]").fill("418");
  await click("Save");
  await expect(page.getByText("₹418.00").first()).toBeVisible();
  await page.getByLabel("Transaction type").selectOption("SELL");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await go("Analytics");
  await page.getByLabel("Period").selectOption("Yearly");
  await expect(page.getByText("₹18.50").first()).toBeVisible();
  await go("Risk analyser");
  await page.getByLabel(/Market decline/).fill("25");
  await expect(page.getByText("₹75.00")).toBeVisible();
  await page.getByLabel("Group allocation").selectOption("Asset class");
  await expect(page.getByText("Equity", { exact: true })).toBeVisible();
  await go("Simulator");
  await page.getByRole("slider").fill("20");
  await expect(page.getByText("₹120.00")).toBeVisible();
  for (const mode of ["Target price", "Kept after sale"]) {
    await page
      .getByRole("combobox", { name: "Scenario", exact: true })
      .selectOption(mode);
    await page.getByRole("spinbutton", { name: "Target price" }).fill("70");
    await expect(
      page.getByText(mode === "Target price" ? "+₹40.00" : "+₹20.00"),
    ).toBeVisible();
  }
  await go("Trading journal");
  await page.getByLabel("Calendar month").fill("2025-01");
  await expect(page.locator(".calendar")).toContainText("+₹18.50");
  await go("Settings");
  await click("Refresh status");
  await click("Use dark mode");
  await click("Use light mode");
  await click("Account");
  await page.keyboard.press("Escape");
  await click("Notifications");
  await expect(page.getByText("No activity yet.")).toBeVisible();
});
test("funded goals and observed history ranges", async ({ page }) => {
  const data = await (await page.request.get("/api/book")).json();
  const headers = { Origin: "http://localhost:5187" };
  const result = await page.request.post("/api/book", {
    headers,
    data: {
      version: data.version,
      collection: "transactions",
      values: [{ type: "DEPOSIT", price: 500, date: "2025-01-01T10:00" }],
    },
  });
  expect(result.ok()).toBeTruthy();
  await page.goto("/goals");
  await page.getByRole("button", { name: "New goal" }).click();
  await page.getByLabel("Goal name").fill("Reserve");
  await page.locator("input[name=target]").fill("1000");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("₹500.00 remaining")).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveAttribute("value", "500");
  await page.route("**/api/book", async (route) => {
    const res = await route.fetch();
    const account = await res.json();
    const series = Array.from({ length: 370 }, (_, i) => ({
      time: Date.UTC(2025, 0, 1 + i),
      total: 500 + i,
      capital: 500,
      benchmark: 1000 + i,
    }));
    await route.fulfill({ json: { ...account, series } });
  });
  await page.goto("/analytics");
  for (const name of ["1D", "1W", "1M", "3M", "6M", "1Y", "ALL"]) {
    const range = page.getByRole("button", { name, exact: true });
    await range.click();
    await expect(range).toHaveAttribute("aria-pressed", "true");
  }
  await page.getByLabel("Period").selectOption("Yearly");
  await expect(page.getByText("+36.90%")).toBeVisible();
  await expect(page.getByText("+73.80%").first()).toBeVisible();
});
