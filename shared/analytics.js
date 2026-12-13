export const day = 86400000;
export function xirr(flows) {
  const sorted = [...flows].filter(([, v]) => v).sort(([a], [b]) => a - b);
  if (
    sorted.length < 2 ||
    sorted[0][1] >= 0 ||
    sorted.at(-1)[0] <= sorted[0][0]
  )
    return null;
  const npv = (r) =>
    sorted.reduce(
      (sum, [t, v]) => sum + v / (1 + r) ** ((t - sorted[0][0]) / day / 365),
      0,
    );
  let low = -0.999,
    high = 1000;
  if (!(npv(low) > 0 && npv(high) < 0)) return null;
  for (let i = 0; i < 100; i++) {
    const mid = (low + high) / 2;
    if (npv(mid) > 0) low = mid;
    else high = mid;
  }
  return low * 100;
}
export function risk(series) {
  let wealth = 1,
    peak = 1,
    drawdown = 0;
  const returns = [];
  for (let i = 1; i < series.length; i++) {
    const a = series[i - 1],
      b = series[i];
    if (a.total <= 0 || a.total == null || b.total == null)
      return { drawdown: null, twr: null, volatility: null };
    const r = (b.total - a.total - (b.capital - a.capital)) / a.total;
    returns.push(r);
    wealth *= 1 + r;
    peak = Math.max(peak, wealth);
    drawdown = Math.min(drawdown, wealth / peak - 1);
  }
  const n = returns.length,
    mean = returns.reduce((a, b) => a + b, 0) / n;
  const regular = series.every(
    (p, i) => !i || p.time - series[i - 1].time <= 4 * day,
  );
  return {
    drawdown: n ? drawdown * 100 : null,
    twr: n ? (wealth - 1) * 100 : null,
    volatility:
      n >= 20 && regular
        ? 100 *
          Math.sqrt(
            (252 * returns.reduce((s, r) => s + (r - mean) ** 2, 0)) / (n - 1),
          )
        : null,
  };
}
