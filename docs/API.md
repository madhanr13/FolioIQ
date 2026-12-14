# HTTP and socket contract

API base `/api`. Send `Content-Type: application/json`, `credentials: include` and the allowed browser Origin on mutations. POST `{}` when there are no fields. Responses are private/no-store. Cookie `folio` is HTTP-only and expires after twelve hours. All endpoints except health, access, registration and login require it.

| Method and path | Input → result |
| --- | --- |
| GET `/health` (outside base) | `{ok:true}` process liveness, not provider readiness |
| POST `/register`, `/login` | `{email,password}` (12–128 characters) → `{email}` plus cookie |
| POST `/logout` | `{}` → clears current session and cookie |
| GET `/book` | `{email,version,book,feed,summary,series}`. Use version on every save. |
| POST `/book` | One validated workspace command → `{ok:true}`; fetch book after success |
| GET `/access` | `{registration:boolean}` controls account creation UI |
| GET `/instruments?q=ABC` | Up to 20 `{symbol,exchange,key,name,instrument}` records from the public Upstox master; does not require a market token |
| GET `/candles?exchange=NSE&symbol=ABC` | Up to a year of daily `{time,open,high,low,close,volume}` in ascending order, `[]` if unsupported/unconnected |

### Book commands

`feed.quotes[key].sessionBar` is null or `{time,open,high,low,close,volume}`. Its `time` is an IST calendar date (`YYYY-MM-DD`), distinct from the numeric quote timestamp. Holdings expose `sessionClose` for sorting. `/candles` appends a missing newer closed-session bar for subscribed instruments; already published historical bars take precedence. An index timestamp can be the provider observation time, not a trade.

`feed.socket` describes the upstream transport. `feed.status` can be `Market closed` while that socket is `Connected`. `feed.sessions` retains exchange codes. Each `feed.quotes` entry can include `price`, `previous`, `volume`, `volumeTime`, `time`, `source`, `instrument` and `name`. Time fields are epoch milliseconds. Search `NIFTY50` for the local NSE benchmark alias. Completed-position marks are reference prices only.

`summary.holdingsChange` compares current units against previous closes. `summary.holdingsReturn` is the percentage gain on open FIFO basis. These are independent of `daily`, `total` and `returnPct`, which can remain null while the ledger needs review.

`feed` exposes `configured`, `status`, `socket`, `sessions`, `lastUpdate`, `freshness`, `expiry`, `notice`, `error` and `quotes`. Dates on this object are epoch milliseconds or null. No HTTP route accepts or returns the Analytics Token. `summary.completed` lists exited cycles with gross cost, sale proceeds, quantity and gain. `grossInvested` totals active gross FIFO lots. `markedHoldings` excludes cash. A missing mark is not replaced with acquisition price.

```json
{"version":0,"collection":"transactions","values":[
  {"type":"DEPOSIT","date":"2025-01-01T09:00","price":3000,"reference":"cash-1"},
  {"type":"BUY","symbol":"SAMPLE","exchange":"NSE","asset":"Equity","qty":4,"price":110.25,"brokerage":1,"date":"2025-01-02T11:35","reference":"trade-1"}
]}
```

Append `values` to create, supply `id` and one complete replacement to edit, or `{version,collection,id,remove:true}` to delete. IDs are server-generated UUIDs. No client owner, valuation, audit or alert state is accepted. A batch of at most 500 items is validated before one conditional document write. Duplicate references are scoped to broker. Without references the signature is type, date, exchange/symbol, quantity, price, broker and cost fields. Use distinct references on legitimate identical trades.

| `collection` | Element of `values` |
| --- | --- |
| `transactions` | Fields below |
| `watch` | `{symbol,exchange}` |
| `alerts` | `{symbol,exchange,direction:"above" or "below",metric:"price" or "percent",target,enabled}` |
| `goals` | `{name,target}` positive INR |
| `journal` | String fields `title, trade, entry, exit, thesis, target, risk, emotion, lessons, notes`; trade is a transaction ID or empty |
| `reported` | One INR number, independent statement observation; no ID |

`summary.ledger` adds signed `change`, running `balance`, checkpoint-relative `statement`, recorded `cost` and sale `gain`. `holdings` adds `grossAvg`, `grossCost`, fee-inclusive `avg`, FIFO `invested`, `value`, `pnl`, `weight`, `returnPct`, daily percent `day` and available quote fields. Unknown amounts are null or omitted. `series.time` and `feed.quotes[key].time` are Unix milliseconds. `book.audit` contains previous and new transaction records; deletion preserves the prior record.

### CSV

Optional `unverifiedPrice` is true/false; optional `cashBefore` is a reported pre-trade cash checkpoint or empty. Import assigns sequence in file order; editing retains it. Export contains sequence for reference. The independent reported ending balance is not a transaction. The local import CLI reads it from `private/statement.json`.

UTF-8, header, comma separated, ≤1 MB. Optional columns can be omitted. Use ungrouped decimal INR, integer quantities, uppercase types, local ISO IST timestamps without zone suffix. Empty dates remain unknown. Omitted charges default to zero; flag unknown costs with `review=true`. `exchange` defaults to NSE, `asset` to Equity. Use ETF explicitly. Exported text is formula-escaped.

```csv
type,symbol,exchange,asset,qty,price,date,brokerage,tax,charges,broker,reference,notes,review
DEPOSIT,,NSE,Equity,1,1000,2025-02-03T09:02,0,0,0,,fund-1,,false
BUY,SAMPLE,NSE,Equity,2,120.50,2025-02-03T11:14,1,0,0,,buy-1,,false
```

`BUY`/`SELL` require symbol, units and positive unit price. `SPLIT` uses integer multiplier ≥2, `BONUS` the newly awarded count; both require price 0. `DIVIDEND`, `FEE`, `DEPOSIT`, `WITHDRAWAL` use price as the total amount. Reference and broker are optional strings.

### Failures and real-time updates

400 malformed JSON, 401 session/credentials, 403 origin/registration/state, 409 conflict or duplicate email, 413 storage limit, 422 validation/ledger, 429 throttling, 500 internal error, 503 provider unavailable. Application errors use `{error:string}`; infrastructure/rate limits may send plain text. Reload after 409 and review the changed ledger before retrying. API limit 180/minute per IP; identity 10/10 minutes; candle requests 20/minute.

Connect Socket.IO to the API origin, path `/socket.io`, with credentials and WebSocket transport. The server assigns rooms, never accepts arbitrary subscriptions from the browser, and emits `refresh` for book invalidation and `valuation` with `{version,valuation,feed}` for the active session. Ignore updates for other revisions. A browser reconnect does not renew JWT or replace the Analytics Token.
