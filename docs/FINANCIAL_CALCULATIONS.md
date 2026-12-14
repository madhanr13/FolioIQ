# Accounting policy

This is a long-only INR tracker, not a broker settlement or tax engine. Quantities are whole units. Execution amounts are positive, with direction encoded by type. Parse monetary input to at most two decimal places; Decimal.js uses 38 significant digits and round-half-up in replay. JSON stores validated numeric amounts; convert to decimal before arithmetic. Round partial FIFO allocations to paise and leave the residual on the final units. Statistical analytics, chart axes and percentages use approximate JS numbers and never post to the ledger.

## Replay

While any date is missing, replay the entire book by recorded sequence. Sequence is assigned on insertion and retained on correction. Once all dates are supplied, replay by IST time with sequence as tie-breaker. `review`, `unverifiedPrice` or missing dates mark a provisional book, suppress net portfolio value, cash-based return, XIRR and daily P&L, and prevent snapshots. Open securities can still be marked separately from cash. Use `NSE:SYMBOL` or `BSE:SYMBOL` as the position identity. Cross-exchange transfers are not inferred.

For each row let `F = brokerage + tax + charges`.

| Row | Cash movement | Inventory |
| --- | --- | --- |
| Deposit / withdrawal | ±amount − F | external capital changes by ±amount |
| Buy | −(units × price + F) | append lot with raw and fee-inclusive basis |
| Sell | units × price − F | consume oldest units first; reject oversell |
| Dividend | amount − F | gross income tracked separately |
| Fee | −amount − F | standalone costs, no allocation |
| Split / bonus | −F | multiply lot quantities / append zero-basis units |

Book cash starts at zero and sums signed movements. A negative intermediate balance warns even after recovery; investigate missing funding. Reported minus book cash is an unexplained difference, never an automatic journal entry. Charges omitted from provisional rows are not proof of zero actual cost.

`cashBefore` starts a separate observation immediately before that row. Add subsequent known cash movements, including the starting row, to derive expected checkpoint cash. Reported ending cash minus this figure isolates the discrepancy since the most recent checkpoint. This does not replace the running book or alter invested capital.

Active gross cost sums unconsumed raw lots. Gross average weights gross buy amounts by units and preserves the average on sales. Each complete exit closes a cycle and records its aggregate purchases, proceeds and gross result, independent of future re-entry. The unverified-price flag follows its open position and may be cleared by editing the originating purchase.

### Example

Buy 2 at ₹10 plus ₹1 fee, then 2 at ₹20. Moving average `(21+40)/4 = ₹15.25`. Sell 1 at ₹30 with ₹1 fee. Gross gain `30−10 = ₹20`; net `29−10.50 = ₹18.50`. FIFO remaining cost `10.50+40 = ₹50.50`. A sale does not change moving average, so multiplying ₹15.25 by 3 **does not** recover FIFO cost. After a complete exit the next buy starts a new average. Splits redistribute the same basis over more units; a bonus creates a distinct zero-cost lot.

With ₹100 initially deposited, book cash is ₹68. At ₹25 per unit, equity value is ₹75, unrealized gain ₹24.50, total ₹143, net gain ₹43. Lifetime gain reconciles to realized plus unrealized plus distributions less separately expensed charges. Never subtract aggregate fees a second time.

## Valuation and performance

`sessionChange` uses decimal `(LTP − previous close) × 100 / previous close` for the holding, watchlist and percentage alerts. Compare the unrounded result to the threshold. A current-session daily OHLC close is for the chart and the session-close column, not the prior-close denominator or a replacement for LTP.

For provisional books with all open marks, weights use marked securities only. Open return = `(marked holdings / open fee-inclusive FIFO basis − 1) × 100` for positive basis. Holdings change = sum of current units times `(price − previous close)`; a missing prior close suppresses this comparison. It is not cash-flow-adjusted daily profit. A new mark never alters realized gains or completed sales. V3 LTPC and REST LTP provide `cp`; the full quote's OHLC close can already be the latest settlement. Cumulative traded volume is sampled separately from price.

- Invested = open fee-inclusive FIFO basis. Value = cash + sum(units × mark). Missing any mark makes portfolio valuation and dependent metrics unknown. Cached marks can be used with a warning. Position weight = market value / positive total. The allocation donut excludes cash and groups small positions when necessary.
- Net external capital = deposits − withdrawals. Lifetime profit = value − net capital. Simple return = profit / positive net capital; this is not annualized and can become extreme after withdrawals.
- Daily change = current positions − opening quantities at previous close + today's non-external cash movements, including fees. Unknown previous closes and same-day actions can suppress it. Percentage uses `(current value − daily change)` as base, so same-day external funding affects the denominator. After market close this is a last-session comparison.
- XIRR solves `Σ flow_i / (1+r)^((time_i−time_0)/365 days) = 0` with deposits negative, withdrawals positive, terminal value positive. Bisection on [−0.999,1000], 100 steps. Requires a negative first flow, positive terminal valuation, nonnegative ending cash, distinct times and sign bracket. Nonconventional cash flows may have multiple roots; no uniqueness guarantee.
- Observed interval return `r = (end value − start value − change in net capital) / start value` assumes end-of-interval flows. Time-weighted estimate `Π(1+r)−1`. Monthly/yearly rows group by ending date and show observed bounds. Gaps are not filled. Nifty comparison is unadjusted price return between available endpoints, not total return.
- Drawdown is the minimum of compounded wealth / running peak − 1, starting at 1. Volatility = sample standard deviation of interval returns × √252 after 20 intervals with no gaps over four days. Holidays and irregular observations can affect it. A nonpositive opening value invalidates the sequence.
- Each sale is one result, including partial exits. Win rate = positive sales / all sales, flat sales included in denominator. Calendar groups net gains by known IST sale day. Costs include standalone fee amounts.
- Without marks, a clearly labelled cost view shows gross acquisition exposure and applies hypothetical declines to cost. This is not a current valuation or observed loss. Scenario arithmetic uses Decimal.js, retains the unrounded gross average and rounds displayed INR to paise.
- Stress loss = marked exposure × decline; cash unchanged. Buy-more projects a weighted average and debits purchase cash. A retained sale compares target with original execution price times sold units, ignoring fees, subsequent actions and reinvestment. Opportunity differences are hypothetical. Goal progress uses current value; capital and growth are displayed separately.
