# Import transactions from CSV

Go to **Transactions → Import CSV**. Use a header row and at most 500 transactions per file. The browser rejects files larger than 1 MB. Preview and verify the rows before confirming.

```csv
type,price,symbol,qty,date,reference
DEPOSIT,2000,,1,2026-01-12T09:00,demo-deposit
BUY,100,EXAMPLE,4,2026-01-12T10:00,demo-buy
SELL,120,EXAMPLE,2,2026-01-13T10:00,demo-sell
```

These rows and the symbol are synthetic. All prices are in INR. For a trade, `price` is the per-unit execution price and `qty` is the number of units. For a cash deposit or withdrawal, `price` is the amount. Dates are optional local IST timestamps without a time-zone suffix; leave an unknown date blank rather than inventing it. Where relevant, include actual `brokerage`, `tax`, and `charges`.

The other accepted entry types are `DIVIDEND`, `FEE`, `SPLIT`, and `BONUS`. See the [transaction schema](../shared/ledger.js) for their validation rules and optional fields. Keep real statements and exports private.
