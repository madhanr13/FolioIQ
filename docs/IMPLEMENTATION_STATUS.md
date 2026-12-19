# FolioIQ implementation status

This is a local verification record. No personal identifiers, real transaction values, secret material or screenshots of a private account are included.

## Final interaction audit — 14 December 2026

Reviewed all ten authenticated routes in Chromium on the local owner account. The book compared equal before and after read-only navigation. Verified instrument search by keyboard, ETF filtering, position inspection, the prefilled sale dialog (cancelled), alert history and account controls. Editing, deletion, CSV imports, simulated price frames and historical fixtures were confined to test accounts.

| Area | Additional checks and corrections |
| --- | --- |
| Overview and holdings | Checked current allocation, live price repaint using controlled frames, stale revision rejection, sorting and mobile instrument visibility. Missing weights no longer produce a false zero. |
| Transactions | Mixed cash/trade CSVs now accept blank optional cells. Required trade fields remain validated. Checked duplicate detection, exported sequence, review flag, checkpoint, corrected price, type filtering and reported cash. |
| Analytics and risk | Exercised all chart ranges and yearly grouping against isolated history; real history remains gated. Verified benchmark return, drawdown calculations, allocation grouping and the stress slider. Losses round to paise. |
| Simulator | Checked price change, target, buy more and retained sale. Reject zero-price purchases; keep zero-price loss scenarios. Distinguish holdings projections and unknown available cash. |
| Watchlist and alerts | Checked CRUD, changing quotes, disabled-alert edits and threshold math. Editing a disabled alert now preserves its state. Actual open-session crossings remain unverified. |
| Journal and goals | Checked calendar month, search, trade linking, edits, deletion, persistence, funded progress and incomplete-book messaging. Search excludes internal IDs and field names. |
| Settings | Checked refresh, theme controls, account modal, session and provider indicators. Local acceptance uses the same login mechanism as the app and rotates the browser session. |

The opt-in `tests/accept-market.js` runner uses live Upstox connections, independent decimal totals and an authenticated browser. See README for prerequisites, exit codes and the distinction between alert-engine and persisted-notification acceptance. Start before market open; an already-open session does not prove a transition.

| Capability | Evidence | Status |
| --- | --- | --- |
| Personal owner and ledger | Local MongoDB, authenticated replay, second import, Chromium reload and comparison against owner-supplied figures | Imported; idempotent rerun verified |
| Gross/FIFO calculations, position exits, review flags and checkpoint | Decimal replay, Vitest assertions, private browser check | Verified for recorded inputs; historical data incomplete |
| Authentication and persistence | Supertest against disposable MongoDB plus Chromium registration, logout, login and edits | Passed |
| CSV, audit, deletion and socket invalidation | Production preview with isolated test account | Passed |
| Watchlist, alerts, journal, goals, simulator | Browser interaction, reload checks and domain tests | Passed for exercised paths |
| Responsive navigation, light/dark, favicon | Chromium desktop and 390px mobile viewport, real screenshot captures from synthetic automated tests | Passed |
| Upstox public instrument files | Actual NSE and BSE compressed lists downloaded and indexed; recorded symbols resolved | Verified |
| Upstox authentication and prices | 14 December 2026 after close: both sessions returned `CLOSING_END`; REST and V3 LTPC returned five instruments, with prior closes matching history | 246 historical bars plus one dated V3 daily bar per instrument; 247 unique dates through 14 December |
| Feed recovery | Deliberately disconnected a separate real provider socket; observed a second subscription and decoded snapshot | Passed outside trading hours |
| Browser delivery | Authenticated Chromium rendered real Socket.IO marks while HTTP marks were withheld. Isolated frames exercised watchlist, holdings and open details, including obsolete revisions and mobile sorting | Passed; no continuous live price changes claimed |
| Credential isolation | Exact token scan of tracked files and production assets; API, browser console and incoming frames checked during owner verification | No matches; private development-server paths denied |
| Missing/rejected credentials, quota and expiry | Isolated browser, mocked HTTP and clock-controlled tests | Passed without revoking the actual credential or exhausting quotas |
| Toolchain | `npm run lint`, `npm test`, `npm run build`, `npm run e2e`, `npm audit --audit-level=high` | Lint and build passed; 31 Vitest and 7 Chromium tests passed; audit reported zero vulnerabilities |
| Repeatable after-hours check | `npm run accept:market -- --closed` | Passed both real secondary-socket recovery and closed-session browser valuation. Neither live mode was verified outside normal trading. |
| Cloud deployment | Vercel, Render and CI configuration provided | Not deployed or verified in hosted environments |

## Remaining acceptance

The [deployment runbook](DEPLOYMENT.md) covers owner-only production access, first-party HTTP, WSS tickets and migration. Local Chromium tests cover HTTPS, restart recovery and offline fallback. Hosted infrastructure, physical mobile installation and Atlas restore remain unverified.

1. Observe the transition into normal trading, consecutive changing ticks and an authorized price alert during an open session. Snapshot receipt while closed verifies connectivity, not continuous movement.
2. Reconcile missing timestamps, price uncertainty, charges and funding against statements. Ledger and checkpoint balances remain separate. No automatic deduction or top-up is posted.
3. Historical portfolio metrics need sufficient qualifying snapshots. A token alone cannot restore missing transaction dates or historical marks. A process that sleeps cannot guarantee alerts or closing observations.

The account is personal and single-owner for market licensing. There is no bundled portfolio, alternative provider, broker trading endpoint or AI-generated financial calculation.
