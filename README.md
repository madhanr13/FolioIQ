# <img src="client/public/logo.svg" width="34" alt=""> FolioIQ

Personal investment accounting and market monitoring for Indian equities and ETFs. A price screen alone cannot distinguish portfolio growth from new money or explain a cash discrepancy. FolioIQ reconstructs positions, FIFO gains and a running cash ledger from transactions, then applies separately sourced prices.

![FolioIQ overview, synthetic account](docs/overview.png)

[Dark theme](docs/dark.png) · [Mobile](docs/mobile.png) · [Implementation status](docs/IMPLEMENTATION_STATUS.md) · [Architecture](docs/ARCHITECTURE.md) · [Interview guide](docs/INTERNAL_WORKING.md) · [API](docs/API.md) · [Accounting](docs/FINANCIAL_CALCULATIONS.md)

## What works

- Account registration and sign-in, browser-session authentication, isolated MongoDB portfolios, light/dark responsive navigation.
- Buy/sell and cash entries, fees, dividends, forward splits and bonus issues. Edit, delete, audit, preview and export CSV. Compare reported cash with ledger cash.
- Holdings, performance and invested-asset breakdown, daily observations, flow-adjusted analytics, benchmark, goals, journal and realized-sale calendar. Scenario and stress tools do not submit ledger changes.
- Read-only Upstox Analytics Token: authenticated REST, exchange sessions, daily candles, V3 LTPC snapshots and resubscription verified against Upstox after close on 14 December 2026. Continuous open-session ticks and exchange-triggered alerts remain to be observed.
- A connected socket can coexist with **Market closed**. The dashboard shows last prices, market allocation and open-position returns separately from cash-inclusive metrics. Select a holding for its IST timestamp, prior close, volume and dated candles.
- **LTP** values open units. **Previous close** uses Upstox V3 `cp` for changes and percentage alerts. **Session close** uses the dated V3 daily OHLC bar after close. An unavailable close stays blank. The chart appends that bar only when history does not yet contain its date.
- Authenticated portfolios only. While prices are unavailable, the dashboard shows gross acquisition cost, cost allocation, completed cycles and statement cash. Screenshots come from an isolated automated test account.

### Repeatable market acceptance

Start MongoDB, `npm start` and `npm run dev` locally. Keep the owner login in the ignored `private/owner.json`. The script signs in to localhost, rotating the existing session; sign in again after the run. Do not edit the book or sign in elsewhere during the test. Leave room for a second Upstox socket. The script interrupts only its own secondary connection.

```sh
npm run accept:market -- --closed
npm run accept:market -- --minutes=45
npm run accept:market -- --minutes=45 --saved-alert
```

Run **one** command per check. The first checks reconnection and the closed-session browser valuation. Start either live command around 09:05 IST on a trading day, before normal trading. A live pass requires the observed NSE transition into `NORMAL_OPEN`, two fresh streamed observations with a changing holding price and valuation, matching dashboard value, stable realized profit and basis, and a real price crossing. The default checks the production alert function in memory, one paisa either side of the first observed trade. It does not test durable notification delivery. For the third command, first enable an NSE price alert in Watchlist. A saved test requires a non-triggering streamed observation followed by a new matching account notification. It cannot guarantee that price will cross. No credential, price or account data is printed. Exit codes: 0 all requested checks passed; 1 setup or verification failure; 2 required event not observed.

## Local installation

Node.js 24, npm and MongoDB 8 locally or MongoDB Atlas. Run commands from the repository root.

```sh
npm ci
npm run setup
npm start
```

`setup` creates `.env` with a random session signing key and refuses to replace an existing file. Skip it on an existing installation. Run `npm run dev` in another terminal. Visit **http://localhost:5173** (use exactly this origin). Sign in with your account. On a fresh database, create an account while registration is enabled or use the private provisioning procedure below. Disable registration and restart after onboarding.

For Atlas, create a database user restricted to read/write on `folioiq`, allow the API host's outbound address, and replace `MONGODB_URI` with the Atlas SRV URI including the database name and URL-encoded password. Use separate databases for development and production. The server connects before it accepts traffic and Mongoose builds indexes. No seeding is automatic.

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | MongoDB database; local default `mongodb://127.0.0.1:27017/folioiq` |
| `APP_ORIGIN`, `PORT` | Exact UI origin without trailing slash; HTTP port (default 4000) |
| `JWT_SECRET` | Random signing secret, minimum 32 characters |
| `REGISTRATION` | Exactly `true` to allow new accounts |
| `NODE_ENV` | `production` enables Secure cookies and one trusted proxy hop |
| `MARKET_DATA_PROVIDER` | `upstox` only |
| `UPSTOX_ANALYTICS_TOKEN` | Backend-only read-only token; leave blank until available |
| `UPSTOX_TOKEN_EXPIRES_AT` | Optional verified expiry from Developer Apps, ISO format with timezone. Clear or update when replacing the token. |
| `VITE_API_URL` | Optional **public origin** of API, no `/api` suffix; set at client build time on Vercel or in `client/.env.local`. Omit locally for proxy. |

## Market setup

1. Generate the free read-only [Analytics Token](https://upstox.com/developer/api-documentation/analytics-token/) in Upstox Developer Apps → Analytics. The documented lifetime is one year from generation. Market quotes, historical data, market information and WebSockets do not require static IP whitelisting under the documented policy.
2. Set `UPSTOX_ANALYTICS_TOKEN` in the root `.env` and restart `npm start`. No code or frontend change is required. The backend connects for the private owner, or designates the only existing user at startup if necessary. Never share one token across independent users.
3. Check **Settings → Market data connection**. Compare exchange status, timestamp, previous close, price and candles with Upstox. A connected stream does not imply fresh trades. The app flags marks older than 90 seconds, including after close. Alerts require an awake API and fresh quotes.
4. Replace the token and restart after expiration or revocation. In-app reminders use a known expiry at 30, 7 and 1 day. An opaque token without a confirmed expiry shows Unknown. Without a token, stock lookup uses public Upstox instrument files; no prices are generated.

Official references: [limits](https://upstox.com/developer/api-documentation/rate-limiting/), [instruments](https://upstox.com/developer/api-documentation/instruments/), [status](https://upstox.com/developer/api-documentation/get-market-status/), [quotes](https://upstox.com/developer/api-documentation/get-full-market-quote/), [stream](https://upstox.com/developer/api-documentation/v3/get-market-data-feed/), [wire format](https://assets.upstox.com/feed/market-data-feed/v3/MarketDataFeed.proto), [candles](https://upstox.com/developer/api-documentation/v3/get-historical-candle-data/).

## Private records

Use **Transactions → Import CSV** with the [CSV format](docs/API.md). The ledger preserves entry sequence while dates are missing. Verify dates and costs before clearing the review and price flags. A reported statement balance is separate from ledger cash. Enter an optional cash checkpoint before a trade to reconcile subsequent movements independently.

The one-time CLI reads `private/history.csv`, `private/statement.json` (`reported` plus optional `cashCheckpoint` with `sequence` and `before`) and `private/owner.json` (`email`, `password`). All are ignored. On an empty database only, `npm run import:private -- --create` can provision a local account and generate the credentials file. For an existing empty account supply matching credentials and run `npm run import:private`. The importer checks the password, refuses nonempty books and stores an import marker with the ledger. Repeating the command does not replay or replace corrections. Secure the generated login in a password manager and remove the local plaintext copy when no longer needed.

## Development

React/Vite, JavaScript, Tailwind, shadcn-style JS primitives, React Router, Zustand, TanStack Query, Recharts, [TradingView Lightweight Charts](https://www.tradingview.com/lightweight-charts/), Lucide and Socket.IO. Express uses Mongoose, Zod, JWT, scrypt, Decimal.js, ws/Protobuf and node-cron. The local shadcn configuration is in `client/components.json`.

| Path | Responsibility |
| --- | --- |
| `client/src` | Authentication, pages, dialogs, browser state and design tokens |
| `shared` | Validation, pure ledger, workspace commands and analytics |
| `server` | HTTP, identity, persistence, provider and scheduling |
| `tests` | Vitest, Supertest, Chromium workflows |
| `docs` | Technical reference and synthetic screenshots |

```sh
npm run lint
npm test
npm run build
npx playwright install chromium
npm run e2e
npm audit --audit-level=high
```

Tests require local MongoDB on 27017. Integration tests create and drop a randomized database. Browser tests run a production preview on 5187 and API on 4017, write synthetic users to `folioiq_browser_test`, and regenerate screenshots. Never use that database for real records. `npm run format` formats application and test sources. GitHub Actions runs the checks on pushes and PRs.

## Deployment

Use sibling HTTPS domains such as `app.example.com` and `api.example.com` so SameSite cookies work. Import the repository root on Vercel (`vercel.json`), set `VITE_API_URL` and rebuild. Create a Render Web Service from `render.yaml`, choose always-on hosting for monitoring, configure backend environment variables and Atlas network access, and attach the API domain. Confirm one trusted proxy hop or adapt Express before exposing it. Enable registration only during controlled onboarding. Verify `/health`, cookies, WebSocket upgrades and Settings after DNS/TLS setup. Local setup does not publish your database or deploy the application.

## Scope and next steps

Single API instance, one active login per account, bounded embedded ledger. No historical reconstruction before observed snapshots, guaranteed tick capture, broker statement synchronization, intraday portfolio history, tax filing, order placement or AI. Analytics need sufficient observations. Broker integration, Atlas and cloud deployments require environment-specific verification. Future work: corporate-action variants, historical replay from verified candles, durable feed workers, account recovery and optional sourced research using server-computed facts.
