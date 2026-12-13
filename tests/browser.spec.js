import { test, expect } from "@playwright/test";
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
  expect((await download).suggestedFilename()).toMatch(/\.csv$/);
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
  await navigate("Goals");
  await expect(page.getByText("Long term")).toBeVisible();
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
  await page.setViewportSize({ width: 390, height: 844 });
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
    await page.getByRole("navigation").getByText(name, { exact: true }).click();
    await expect(page.locator("h1")).toContainText(
      name === "Overview" ? "Portfolio overview" : name,
    );
    await expect(page.locator("main .panel").first()).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      name,
    ).toBeLessThanOrEqual(390);
    if (name === "Overview") await page.screenshot({ path: "docs/mobile.png" });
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
