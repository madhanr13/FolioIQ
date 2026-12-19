# Architecture and operational boundaries

FolioIQ is a modular monolith. A single npm lockfile covers a Vite SPA and a separately deployed Express process. `shared` is a pure domain layer for server replay, CSV validation, analytics and hypothetical scenarios. The browser opens on a dedicated sign-in screen. There are no bundled portfolios. Only automated tests construct synthetic accounts.

## Read and write paths

`client/src/main.jsx` installs routing and a query client. `App.jsx` composes the frame, dashboard, ledger screens and lazy tools. `Dialogs.jsx` centralizes native modal focus and submit state. `state.js` bridges authenticated requests, TanStack Query, Socket.IO and Zustand. Chart-heavy dependencies have dedicated build chunks; the TradingView adapter loads only on holding inspection. CSS variables scope theme colors, typography and responsive layout. Tailwind utilities handle local composition.

`server/server.js` owns process resources and starts only after Mongo connects. `app.js` orders middleware and routes. `auth.js` verifies the cookie against an active session before controllers run. `controllers.js` accepts explicit commands, not raw database operators. Zod normalizes each entity in `shared/workspace.js` and `shared/ledger.js`. Replaying the entire ledger validates dependent rows before saving. `shared/analytics.js` computes derived rates. No editable aggregate balances exist.

## MongoDB model

| Model | Identity and access pattern | Retention |
| --- | --- | --- |
| User | unique normalized email; `_id + version` conditional update; random session, private import marker, sparse unique market-owner designation | until managed deletion |
| User.book | `transactions`, `audit`, `alerts`, `notifications`, `watch`, `journal`, `goals`, `reported`; per-record UUIDs | up to 5,000 items per mutable list, 500 newest alerts in history, book command limit 12 MB |
| Instrument | unique exchange:symbol, indexed symbol prefix, provider instrument key | refreshed by upsert on demand; old listings may remain |
| Quote | unique owner + key, replace current mark | TTL seven days after last write |
| Snapshot | unique owner + time; chronological range query | TTL 1,825 days |

The running cash ledger is projected from transaction rows. Audit before/after data shares the transaction write. Embedding avoids a distributed commit and works on standalone development MongoDB. Mongoose provides document shape/indexes and Zod validates the mixed book at the application boundary. Direct database writes bypass these guarantees. Standalone conditional `updateOne` increments `version`, preventing two writes derived from the same revision from both committing. Snapshot invalidation is a separate operation: a crash after commit can leave stale history. If interrupted, inspect the authoritative book before retrying and remove affected snapshots under controlled maintenance. For high volume, split immutable events and audit into indexed collections with replica-set transactions, pagination and versioned materializations.

## Quote delivery

The V3 daily OHLC request is separate from price fallback. Retain its bars in feed memory keyed by provider identifier. When building HTTP and socket projections, attach a bar only for a closed exchange and the current IST date. This prevents carrying yesterday's settlement into today's session. Historical charts query by instrument and closing bar revision.

The Upstox contract is `status(exchange)`, `quotes(keys)`, `candles(key)`, `stream(keys,onQuote,onClose)` returning a cancellation function. `MARKET_DATA_PROVIDER` must be `upstox`. A server-only Analytics Token is used as a bearer on HTTPS and WSS. The private importer designates the owner. At boot with a configured token and no designation, only a single existing user can be automatically selected. Multiple accounts without an owner require explicit administrative designation. A blank token skips the feed and scheduler. Public symbol mapping remains available. No order API exists.

One feed for the designated owner, independent of tabs. On restart or subscription changes, deduplicate open and completed positions, watchlist, enabled alerts and the Nifty 50 benchmark. Match the index by segment and name in the official NSE master, storing its provider key under the local `NSE:NIFTY50` alias. The combined subscription cap is 500 to fit a single full quote batch.

Binary JSON requests select LTPC. Protobuf decodes only needed fields. A ping loop terminates silent connections; reconnect uses jitter and capped exponential delay. Minute cron checks both sessions and refreshes volume and fallback prices via V2 full quotes joined to V3 LTP by instrument token. A 429 pauses polling; 401/403 stops retries until token replacement and restart. Older prices cannot displace newer ones; same-day volume has an independent clock. Incoming marks are coalesced every two seconds. Cache writes are throttled to roughly 30 seconds. A quiet period may leave the last tick absent from durable cache.

Server evaluates thresholds on sampled fresh data, records a crossing and latch together, and rearms when back outside the condition. An initial satisfied condition can notify. Very brief crossings may be missed. Socket.IO emits invalidations or versioned valuation patches. HTTP refresh recovers after loss. Scheduled 15:40 IST weekday snapshots require open holdings, no warnings and same-day marks. These are observed valuations, not certified close prices. No backfill or guaranteed job execution during downtime.

## Trust, operations and future work

The server reads the Analytics Token only at startup. Replace it and restart to rotate. Responses expose configuration status, socket and session states, the latest exchange observation, freshness, an optional expiry timestamp, an active reminder and sanitized error text. Expiry comes from an operator-confirmed timestamp or an accepted token's `exp` claim. No estimate is made from restart time. Broker credentials are not written to MongoDB. Use managed secrets and exclude private inputs from artifacts. Do not log bodies, headers, connection URLs or cookies.

Vercel serves the SPA and proxies allowlisted HTTP operations through `api/[route].js`. The host-only browser cookie stays first-party. Direct WSS uses a one-use ticket issued by the authenticated API and redeemed on the same Render instance within 30 seconds. The worker caches only the public offline page. See [deployment](DEPLOYMENT.md).

Use one always-on server. Replicas need shared limits, Socket.IO coordination, feed ownership leases and singleton job execution. Health checks currently indicate process liveness; add database readiness, provider failure metrics, backups and restore drills before treating this as an unattended financial record.

Future Gemini integration should consume a read-only, owner-scoped projection of computed metrics with valuation times, freshness and provenance. No direct database access, posting rights or model-computed balances. Require dated source URLs for research. No model service or client API key is present.
