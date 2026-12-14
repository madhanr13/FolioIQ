import Decimal from "decimal.js";
export function project({ mode, position, quantity, price, change, total }) {
  if (!position) return {};
  const sale = mode === "Kept after sale",
    buy = mode === "Buy more";
  const baseline =
    position.price ?? position.grossAverageExact ?? position.grossAvg;
  const target =
    mode === "Price change"
      ? new Decimal(baseline).times(100 + change).div(100)
      : price !== "" && Number.isFinite(+price) && +price >= 0 && +price <= 1e10
        ? new Decimal(price)
        : null;
  if (
    !target ||
    (buy && target.isZero()) ||
    (target.dp() > 2 && mode !== "Price change") ||
    (buy && (!Number.isInteger(quantity) || quantity < 1 || quantity > 1e8))
  )
    return {};
  const money = (x) => x.toDP(2).toNumber();
  const amount = target.times(buy ? quantity : position.qty);
  const difference = buy
    ? new Decimal(baseline).minus(target).times(quantity)
    : target.minus(baseline).times(position.qty);
  return {
    target: money(target),
    amount: money(amount),
    difference: money(difference),
    average: buy
      ? money(
          new Decimal(position.grossAverageExact ?? position.grossAvg)
            .times(position.qty)
            .plus(amount)
            .div(position.qty + quantity),
        )
      : null,
    portfolio:
      total == null || (!sale && position.price == null)
        ? null
        : money(difference.plus(total)),
  };
}
