# FolioIQ architecture

FolioIQ keeps the transaction ledger separate from market quotes. A missing quote does not rewrite acquisition cost, realized gains, or recorded cash.

| Layer | Responsibility |
| --- | --- |
| [React client](../client/src) | Authenticated portfolio views, CSV preview, and what-if analysis |
| [Express API](../server/app.js) | Session checks, account-scoped requests, and portfolio endpoints |
| [Shared accounting](../shared/ledger.js) | Validates transaction fields and computes positions, FIFO cost basis, gains, and cash |
| [MongoDB models](../server/models.js) | Stores account books, instruments, and owner-scoped portfolio snapshots |
| [Market adapter](../server/upstox.js) | Reads instrument metadata, quotes, and candles; the token stays on the server |
| [Socket.IO](../server/server.js) | Notifies the authenticated client when it should reload portfolio data |

## How a trade becomes a portfolio view

1. The browser validates a manual entry or CSV and submits a book update with the version it read.
2. The [API](../server/controllers.js) validates the update again and saves it only if the stored version still matches. An outdated edit receives a conflict instead of overwriting a newer change.
3. The [ledger](../shared/ledger.js) replays transactions with decimal arithmetic. For example, buying 10 test units at ₹100 and another 5 at ₹120, then selling 12 at ₹130, consumes ₹1,240 of FIFO cost basis and realizes ₹320 before fees. Three units remain at ₹120 each.
4. The dashboard combines the ledger with market observations when available. Without a fresh quote, it can still show cash and acquisition cost. The [what-if calculator](../shared/scenarios.js) does not write to the book.

## What the tests prove

[Accounting tests](../tests/finance.test.js) cover ledger behavior. [API tests](../tests/api.test.js) exercise sign-in and account-scoped operations. [Browser tests](../tests/browser.spec.js) use an isolated test account for trade edits, CSV import, theme switching, and mobile navigation. [Market tests](../tests/upstox.test.js) use controlled fixtures, not an authenticated live brokerage account.
