# FolioIQ: internal working and interview guide

## 1–3. Motivation, stack and system boundary

A broker quote tells me the latest traded price, but not whether wealth changed because I deposited money, traded well or paid fees. The core problem is reconstructing these effects from an incomplete chronology without pretending missing marks or funding are known.

React handles tables, modals and interactive SVGs. Express exposes a compact JSON boundary; Node handles outbound HTTP, binary feeds and inbound browser sockets in one process. MongoDB's single-document atomic writes fit a bounded personal ledger. JavaScript ESM allows the same replay function to run for authenticated requests, private import, CSV validation and automated tests. The server independently validates everything it receives.

```mermaid
flowchart LR
  Browser[React and Router] --> Query[TanStack Query]
  Browser --> UI[Zustand]
  Query -->|HTTPS| API[Express]
  API --> Domain[Shared replay and validation]
  API --> DB[(MongoDB)]
  Upstox --> Market[Market service]
  Market --> Domain
  Market --> DB
  Market -->|Socket.IO| Query
```

## 4–6. Components, request handling and persistence

`main.jsx` renders a query provider and browser router. `App` chooses the loading shell, unavailable-session recovery or the portfolio frame. Sidebar URLs drive the displayed page, so reload and back work. The dashboard composes metrics, performance, allocation and ledger previews. Dedicated ledger views share those table components. `Tools` loads on secondary routes. `Dialogs` mounts a native dialog with a field set selected by the requested operation.

Consider editing a purchase. The browser sends the entire replacement, record UUID and expected version. Helmet, CORS, cookies, rate limits, the mutation-origin check and JSON size limit run before the controller. Protected requests load a user from the signed cookie. The controller checks revision, applies the command in memory, validates the resulting chronology and conditionally commits. Known domain failures produce actionable 422s; a stale version returns 409. No user-supplied Mongo query or update operator goes to the database.

```mermaid
erDiagram
  USER ||--|| BOOK : embeds
  BOOK ||--o{ TRANSACTION : records
  BOOK ||--o{ AUDIT : preserves
  BOOK ||--o{ JOURNAL : contains
  BOOK ||--o{ GOAL : tracks
  BOOK ||--o{ WATCH : monitors
  BOOK ||--o{ ALERT : evaluates
  BOOK ||--o{ NOTIFICATION : stores
  USER ||--o{ QUOTE : caches
  USER ||--o{ SNAPSHOT : observes
  INSTRUMENT ||--o{ QUOTE : identifies
```

`BOOK` and its child nodes are logical subdocuments, not separate physical collections. A journal entry can reference a transaction UUID without a foreign key constraint. Deleting the transaction leaves the journal intact. Quotes and snapshots are separate because their write frequency, retention and access patterns differ from ledger revisions. Indexes and size boundaries are in [ARCHITECTURE.md](ARCHITECTURE.md).

## 7. Authentication and authorization

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as Express
  participant M as MongoDB
  B->>A: POST login with allowed Origin
  A->>M: Find normalized email
  A->>A: scrypt and timing-safe comparison
  A->>M: Replace random session identifier
  A-->>B: HTTP-only JWT cookie
  B->>A: GET book with cookie
  A->>A: Verify signature and expiration
  A->>M: Match subject AND active session
  A-->>B: Authorized projection
  B->>A: POST logout
  A->>M: Unset current session
  A-->>B: Clear cookie
```

A unique random salt and scrypt slow offline password guessing. JWT claims include the account ID and a random session value, never broker credentials. The database check makes logout and login rotation effective before expiration. It deliberately costs a lookup and permits only one active session per user. The browser stores a sign-in hint, not the JWT, in local storage. SameSite=Lax, strict Origin and JSON checks protect mutations. The API exposes only a boolean registration capability before sign-in.

## 8–11. Broker integration and live updates

The user generates a read-only Analytics Token in Upstox Developer Apps and places it in the backend environment. A restart loads the new value. `runJobs` selects the designated owner; no token means no outbound quote connection. Public instrument files still support symbol lookup. `Upstox` sends the bearer only to provider endpoints. It is separate from FolioIQ session authentication and is never serialized into the browser book. A missing quote produces a dash and an explicit acquisition-cost view rather than a made-up return.

The expiry helper uses an explicitly confirmed ISO timestamp or the `exp` claim after the broker accepts a request. It does not infer a date for opaque tokens. The API derives the most urgent applicable reminder at 30, 7 or 1 day, or an expiration notice. These are in-app notices, not push deliveries. Replacing the secret requires a restart. A 401 or 403 stops automatic reattempts; REST 429 responses suspend polling for two minutes.

```mermaid
sequenceDiagram
  participant U as Upstox
  participant P as Provider
  participant M as Market service
  participant D as MongoDB
  participant B as Browser
  M->>D: Load owner, cached prices and instrument keys
  M->>P: Start LTPC feed
  P->>U: Authorized WSS and binary subscription
  U-->>P: Protobuf quote
  P-->>M: Normalize LTP, previous close, time
  M->>M: Reject older marks and coalesce changes
  M->>D: Read book revision
  M->>M: Check alerts and recompute valuation
  M-->>B: Session-scoped valuation or refresh
  B->>B: Merge only matching revisions
  opt Feed silent or disconnected
    M->>P: REST fallback and reconnect
  end
```

There are two different sockets. `ws` connects outward to the broker using its protocol. Socket.IO connects inward from the authenticated browser and has its own events, reconnection and room rules. The server, not the client, picks rooms. The owner room receives invalidation signals. A random session room receives actual values. Session expiry closes sockets; rotation changes which room gets subsequent data.

The provider decodes a wire-compatible LTPC subset, not the full order book. Market code joins keys to exchange and symbol. Price changes do not change lots. Every dirty flush reads the current ledger, checks alerts and either invalidates after changing alert state or emits fresh valuation fields while leaving the browser's transaction ledger intact. A revision mismatch is ignored; polling fetches a complete projection. No update is a promise of tick-by-tick delivery.

## 12–15. Transactions, lots, profit and reconciliation

```mermaid
flowchart TD
  A[Form or CSV preview] --> B[Authenticate and check version]
  B --> C[Parse command and validate rows]
  C --> D[Reject duplicate identities]
  D --> E[Stable chronological replay]
  E -->|Oversell| F[Reject entire command]
  E -->|Valid| G[Prepare audit and updated book]
  G --> H{Conditional write succeeds?}
  H -->|No| I[409 and re-read]
  H -->|Yes| J[Invalidate affected snapshots]
  J --> K[Rebuild subscriptions and refresh]
```

Replay starts with zero cash and a map keyed by exchange and symbol. Each buy updates two moving averages (gross and including known charges) and appends a FIFO lot. Partial sells consume the oldest basis first, not the display average. Gross FIFO excludes fees; net FIFO includes allocated buy and current sale costs. A partial allocation rounds to paise and the remaining lot retains the residual. A complete exit records a completed cycle and resets the effect of old cost on a future entry.

The private importer verifies the owner's password, refuses nonempty books and saves the import marker in the same versioned write as the book. The importer may create an account only when explicitly requested on an empty database. Sequence survives edits: while any date is missing, all rows follow this order; with complete dates execution time takes precedence. A cash checkpoint starts a second comparison from the observed balance before a transaction. It never changes ledger cash. A provisional book can display marked securities but withholds net portfolio value until reconciled.

Unrealized P&L compares marked holdings with remaining FIFO basis. Dividend income and separately paid costs pass through cash. Net worth minus net external contributions is the independent lifetime profit measure. The running balance can go negative when deposits are missing; warnings are preserved, not repaired with invented cash. A reported statement balance is a comparison value only. Unknown dates have explicit ordering, not made-up timestamps. See the worked example and limitations in [FINANCIAL_CALCULATIONS.md](FINANCIAL_CALCULATIONS.md).

## 16–17. Snapshots, analytics and risk

Node-cron attempts a weekday observation at 15:40 Asia/Kolkata. Open positions must be priced that day and replay must be free of warnings. An owner/time upsert prevents multiple rows at one instant. Editing a past trade deletes subsequent observations rather than pretending to know historical marks. The historical candle endpoint is for an individual instrument, not a historical portfolio reconstruction.

We estimate interval performance after subtracting net contributions. Multiplying successive return factors gives a flow-adjusted index. Compare each level with its previous maximum to compute drawdown. Volatility needs a sample of at least 20 intervals with bounded gaps. An empty chart or dash is often the correct answer. XIRR instead weighs the actual timing of external flows and solves discounted net present value numerically. Monthly results and the calendar answer different questions: observed wealth returns versus dated realized sales.

The stress tool applies a deterministic percentage change, holds cash constant and shows single-position contribution. The simulator compares alternate marks, purchases or retained sales. No simulator path issues a book command. Opportunity cost is not recorded as an actual loss.

## 18–20. State, caching and failure recovery

Zustand owns theme, menu and dialog selection. TanStack Query owns the authenticated account response, historical candles and searches. On identity changes the query cache clears. Signed-in books use ten seconds of freshness and periodic thirty-second fetching. Document visibility, network state and browser throttling can delay polling.

On the server a per-owner map holds current quotes. Persisting every tick would create unnecessary writes; a dirty-set flush and periodic `bulkWrite` replace current marks. TTL indexes remove old documents asynchronously. Heartbeats detect dead connections; a capped exponential retry with jitter reduces synchronized reconnects. Authorization failures require user action. The stale indication depends on the observation timestamp, not the age of the HTTP response. An offline banner warns when previously fetched values remain visible.

## 21–23. Security, tests and deployment

Trust is established server-side. The API validates JWT algorithm, session and ownership, restricts origin, hashes passwords, rate-limits requests and returns selected projections. An owner cannot request someone else's book by guessing an ID. Secrets do not belong in Vite variables, screenshots or logs. A leaked browser script could still initiate authorized actions despite HTTP-only cookies, so deployment headers and dependency review matter.

Tests use synthetic rows, local MongoDB, mocked HTTP, a binary Protobuf fixture and a real Chromium process. They distinguish protocol shape from live authorization. The browser suite exercises a production build, signs in, edits and reloads a transaction, manages a watchlist, checks mobile navigation, switches themes, imports CSV and exercises planning tools. It records console errors and screenshots. Actual exchange entitlements, Atlas networking and managed-host behavior require separate acceptance.

```mermaid
flowchart LR
  Git[Git repository] --> CI[GitHub Actions]
  Git --> V[Vercel static SPA]
  Git --> R[Render Node process]
  B[Browser] -->|HTTPS app domain| V
  B -->|HTTPS and WSS API domain| R
  R -->|TLS| A[(MongoDB Atlas)]
  R -->|HTTPS and WSS| U[Upstox]
```

Use sibling HTTPS domains under one registrable domain to preserve SameSite behavior. The frontend cannot host a persistent market worker. A sleeping API will miss threshold crossings and scheduled observations. Run a single always-on instance until feed ownership and scheduling are coordinated across replicas.

## 24–26. Implementation lessons, trade-offs and scaling

- A regression test showed that treating missing timestamps as epoch zero could move an undated sale ahead of a dated purchase. Independent sequence numbers preserve the recorded order throughout partial reconciliation. The trade-off is that a newly entered older transaction does not sort by date until all dates are supplied.

- A stale duplicate command initially returned 422 because replay validation happened before comparing the supplied revision. An integration test exposed the ordering. The controller now rejects stale revisions early and still uses a conditional write for races after the read.
- The lint plugin's peer dependencies did not accept the newest ESLint major. The lockfile uses the compatible major rather than ignoring peer validation. Upgrade with a compatible JSX lint setup.
- A second Vite development process conflicted with the existing project lock during browser testing. Playwright now starts an independent production preview and isolated API ports. This also tests the bundled application.
- The first build combined charts and routing in a large entry chunk. Explicit vendor groups and lazy secondary screens separate loading boundaries. No latency improvement is assumed without measurements.
- Embedding keeps the personal ledger and its audit atomic but increases response size and replay cost. Before multi-tenant growth, move immutable transactions to indexed collections, use a replica-set transaction for event/audit changes, add pagination and test rebuilds from checkpoints. Isolate broker sessions, license data appropriately and coordinate background work.

## Interview rehearsal

### 30 seconds

“FolioIQ is a personal investment tracker for Indian stocks and ETFs. I built it around a transaction ledger so it can explain cash, holdings and profit instead of just showing prices. It separates FIFO profit from display averages and flags incomplete records. React renders the portfolio; Express and MongoDB store the ledger, and a read-only Upstox adapter supplies prices when authorized.”

### 60 seconds

"FolioIQ separates deposits from investment returns. Ledger edits use versioned MongoDB writes, and an independent Upstox service reprices open lots without changing realized results. I verified authentication, after-hours REST and binary snapshots, recovery from a dropped connection and browser delivery. I used controlled frames to test changing valuations because the exchanges were closed. Hosted deployment and continuous trading-session acceptance remain separate."

### Integration walkthrough: why the closing price was wrong

**How did we verify the whole path?** In a private Chromium run, intercept only the browser's book responses and withhold their marks. The real Socket.IO valuation then populated the initially unpriced dashboard. Independently sum units times LTP and compare the rendered total, unrealized profit and previous-close movement to the delivered values. No injected ticks are needed for this after-hours check.

**Why separate three prices?** `last_trade_time` dates the last equity trade. V3 `cp` is the comparison base. The `live_ohlc` daily bar has its own session date, and its close is displayed only after the exchange closes. When the historical endpoint lagged one session, the dated V3 bar completed the chart without synthesizing a candle. An exact threshold test also exposed a floating-point error: a 15% move could be just below 15 in binary arithmetic. Shared decimal math now handles percentage comparisons.

1. The server loads the Analytics Token at startup. It sends a bearer header to Upstox, follows the authorized WebSocket redirect and sends binary JSON `sub` in `ltpc` mode. The exchange masters supply the wire identifiers, including the Nifty 50 index. Neither bearer nor authorized URL belongs in a browser event.
2. Decode `FeedResponse.feeds` by instrument. `ltpc.ltp` is the mark, `ltt` the trade timestamp and `cp` the prior close. The index can fall back to the provider packet timestamp. The server rejects invalid or older marks. A heartbeat detects silent connections; the next connection sends the current subscription again. A forced interruption produced a second subscription and real snapshot.
3. After settlement, the full quote's `ohlc.close` matched the latest price across the tested securities. Using it would erase the session change. V3 LTP `cp` agreed with LTPC and the preceding historical daily candle. Join V3 and full quotes by instrument token, not response ordering. Volume has a separate clock: a slower REST sample may fill same-day volume without replacing a newer streamed price.
4. Every two seconds the dirty feed can replay the current owner ledger. A holding is current units times mark; unrealized gain subtracts remaining FIFO basis. For provisional books the comparison against prior closes holds current quantities fixed. It cannot establish true daily account performance. Alerts require fresh noncached quotes during normal trading.
5. The server emits a versioned `valuation` to the authenticated session room. React merges matching revisions into TanStack Query; the open position dialog looks up its current holding rather than keeping the initial price. A real browser received a post-close valuation. An isolated test exercised changing prices and ignored an obsolete revision without refreshing the page.

### Detailed walkthrough

Open `tests/finance.test.js` and calculate a partial sale by hand. Follow the same row through `Dialogs.jsx`, `state.js`, `controllers.save`, `workspace.apply` and `ledger.portfolio`. Show the conditional MongoDB filter, then `dashboard` and its redacted response. Change only the quote input and explain why realized P&L stays fixed. Trace `Upstox.stream` → `market.flush` → the session room → the query-cache merge. Finish by disconnecting the broker and explaining what the application can still know.

### Questions and answers

**Why not store a mutable portfolio value?** It would become a second source of truth. Replaying inputs allows corrections and reproducible tests. Observations are dated evidence, not editable balances.

**Why REST plus sockets?** REST provides authenticated initial state, commands and recovery. Sockets reduce the need to poll for every price change. The revision connects the two ordering domains.

**What happens when two tabs edit the same revision?** The write predicate includes the version. Only one update can increment it from that value. The second client must reconcile and retry.

**Why MongoDB rather than a relational ledger?** A bounded document provides atomic mutation and audit without a replica set. SQL or an append-only collection becomes attractive when cross-account reporting, relational constraints or event volume dominate.

**How do you prevent duplicate alerts?** A persisted boolean records whether the last sampled price met the threshold. Only a transition into the condition appends history. This is sampling, not guaranteed detection of every tick.

**Can the displayed average determine a realized sale?** No. It is a moving average. FIFO gains match actual remaining lot costs, so the two can diverge after partial sales.

**What prevents floating-point drift?** Monetary replay uses decimal arithmetic and paise allocation with a final residual. Analytics and scenario percentages use approximate numbers. The application is not a tax-reporting system.

**Can the browser read the Analytics Token?** No. The Upstox client receives it from the server environment. Only status and selected market fields cross the browser boundary. The personal app cookie is independent and HTTP-only.

**What if the token has no readable expiration?** The backend accepts an optional portal-confirmed expiry timestamp. Otherwise expiration is unknown; a rejection stops retries and prompts replacement.

**Does a connected socket mean a live price?** No. A transport can be healthy while an instrument has no recent trade. Timestamp, source and exchange status must be interpreted together.

**What if the service is down at close?** There is no snapshot for that day. Recovery does not manufacture one. A backfill would need validated historical prices, corporate actions and as-of ledger replay.

**What would you improve first?** Validate a real read-only broker account, add operational monitoring and recovery drills, measure replay latency, then address durable invalidation and distributed scheduling if demand requires it.

**Likely follow-ups:** How would you handle reverse splits? How do deposits during a missing interval bias TWR? How do you rotate an Analytics Token? Which index supports an owner's history scan? How could a worker detect missed or out-of-order messages? Which checks would you require before multiple accounts could share infrastructure?
