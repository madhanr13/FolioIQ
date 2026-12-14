import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Area,
  ComposedChart,
  CartesianGrid,
  Line,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
} from "recharts";
import {
  Wallet,
  Layers,
  TrendingUp,
  ChartCandlestick,
  ArrowUpRight,
  ArrowDownRight,
  ArrowRight,
  ChevronDown,
  Info,
} from "lucide-react";
import { useBook } from "./state";
import { date, inr, pct, signed, tone, colors } from "./utils";
import { day } from "../../shared/analytics";
import { Holdings, Transactions } from "./Ledger";
import { CostSummary, Completed } from "./CostSummary";
export function Metrics({ rows }) {
  return (
    <div className="metrics panel">
      {rows.map(([label, value, tip]) => (
        <div key={label}>
          <span title={tip} tabIndex={tip ? 0 : undefined}>
            {label}
            {tip && <Info />}
          </span>
          <strong>{value}</strong>
        </div>
      ))}
    </div>
  );
}
function Cards() {
  const { summary: p } = useBook();
  const daily =
    p.daily != null && p.total > p.daily
      ? (p.daily / (p.total - p.daily)) * 100
      : null;
  const cards = [
    [
      p.complete ? "Portfolio value" : "Holdings value",
      Wallet,
      inr(p.complete ? p.total : p.markedHoldings),
      p.returnPct,
      p.complete ? "All time" : "Excludes cash",
    ],
    [
      "Invested capital",
      Layers,
      inr(p.invested),
      null,
      `${p.holdings.length} active holdings`,
    ],
    p.complete
      ? [
          "Total P&L",
          TrendingUp,
          signed(p.profit),
          p.returnPct,
          "Overall return",
        ]
      : [
          "Unrealized P&L",
          TrendingUp,
          signed(p.unrealized),
          p.holdingsReturn,
          "Open positions",
        ],
    p.complete
      ? ["Today's change", ChartCandlestick, signed(p.daily), daily, "Today"]
      : [
          "Holdings change",
          ChartCandlestick,
          signed(p.holdingsChange),
          null,
          "Current units vs prior close",
        ],
  ];
  return (
    <div className="cards">
      {cards.map(([label, Icon, value, change, text], i) => (
        <section key={label} className="panel kpi">
          <div className="kpiLabel">
            <span>
              <Icon />
            </span>
            {label}
          </div>
          <strong
            className={
              i >= 2
                ? tone(
                    i === 2
                      ? (p.profit ?? p.unrealized)
                      : (p.daily ?? p.holdingsChange),
                  )
                : ""
            }
          >
            {value}
          </strong>
          <div className="flex items-center gap-2">
            {change != null && (
              <b className={"chip " + tone(change)}>
                {change < 0 ? <ArrowDownRight /> : <ArrowUpRight />}
                {pct(change)}
              </b>
            )}
            {text}
          </div>
        </section>
      ))}
    </div>
  );
}
const ranges = {
  "1D": 1,
  "1W": 7,
  "1M": 30,
  "3M": 90,
  "6M": 180,
  "1Y": 365,
  ALL: Infinity,
};
function Hover({ active, payload }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="tooltip">
      {date(payload[0].payload.time)}
      {payload.map((v) => (
        <div key={v.name}>
          {v.name} <b>{inr(v.value)}</b>
        </div>
      ))}
    </div>
  );
}
const short = (n) =>
  Math.abs(n) >= 100000
    ? "₹" + +(n / 100000).toFixed(2) + "L"
    : Math.abs(n) >= 1000
      ? "₹" + +(n / 1000).toFixed(1) + "k"
      : "₹" + n;
export function Performance() {
  const { series } = useBook();
  const [range, setRange] = useState("3M");
  const span =
    series.length > 1 ? (series.at(-1).time - series[0].time) / day : 0;
  const active = span >= ranges[range] ? range : "ALL";
  const data = series.filter(
    (s) => series.at(-1).time - s.time <= ranges[active] * day,
  );
  const ticks = Array.from(
    { length: Math.min(6, data.length) },
    (_, i) =>
      data[
        Math.floor(
          (i * (data.length - 1)) / Math.max(1, Math.min(5, data.length - 1)),
        )
      ].time,
  );
  return (
    <section className="panel performance">
      <div className="between">
        <h2>Portfolio performance</h2>
        <div className="ranges">
          {Object.entries(ranges).map(([r, n]) => (
            <button
              key={r}
              disabled={
                span === 0 ||
                (r !== "ALL" &&
                  (span < n ||
                    series.filter((s) => series.at(-1).time - s.time <= n * day)
                      .length < 2))
              }
              aria-pressed={r === active}
              onClick={() => setRange(r)}
            >
              {r}
            </button>
          ))}
        </div>
      </div>
      <div className="legend flex gap-5">
        <span>
          <i />
          Portfolio value
        </span>
        <span>
          <i />
          Net deposits
        </span>
      </div>
      {data.length < 2 ? (
        <p className="empty">Performance appears after two daily valuations.</p>
      ) : (
        <div className="plot">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={data}
              margin={{ top: 10, left: 0, right: 16, bottom: 0 }}
            >
              <defs>
                <linearGradient id="wash" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="#3674ff" stopOpacity=".24" />
                  <stop offset="100%" stopColor="#3674ff" stopOpacity=".015" />
                </linearGradient>
              </defs>
              <CartesianGrid
                vertical={false}
                stroke="var(--line)"
                strokeDasharray="4 4"
              />
              <XAxis
                dataKey="time"
                ticks={ticks}
                tickFormatter={(t) =>
                  new Date(t).toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "short",
                    timeZone: "Asia/Kolkata",
                  })
                }
                axisLine={false}
                tickLine={false}
                tickMargin={11}
                height={32}
                minTickGap={20}
              />
              <YAxis
                domain={["auto", "auto"]}
                tickFormatter={short}
                axisLine={false}
                tickLine={false}
                width={58}
                tickMargin={10}
                tickCount={6}
              />
              <Tooltip content={<Hover />} />
              <Area
                name="Portfolio value"
                type="linear"
                dataKey="total"
                isAnimationActive={false}
                stroke="#3069fc"
                strokeWidth={2.6}
                fill="url(#wash)"
                dot={false}
              />
              <Line
                name="Net deposits"
                type="stepAfter"
                dataKey="capital"
                stroke="#98a5ba"
                strokeWidth={1.8}
                strokeDasharray="6 5"
                isAnimationActive={false}
                dot={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
export function Allocation() {
  const { summary: p } = useBook();
  const [group, setGroup] = useState("Holdings");
  const map = new Map();
  for (const h of p.holdings) {
    const name = group === "Holdings" ? h.symbol : h.asset;
    map.set(
      name,
      (map.get(name) || 0) + (p.markedHoldings == null ? h.grossCost : h.value),
    );
  }
  const list = Array.from(map, ([name, value]) => ({ name, value })).sort(
    (a, b) => b.value - a.value,
  );
  if (list.length > 6)
    list.push({
      name: "Others",
      value: list.splice(5).reduce((n, x) => n + x.value, 0),
    });
  const data = list.map((v, i) => ({ ...v, fill: colors[i] }));
  const total = data.reduce((s, v) => s + v.value, 0);
  return (
    <section className="panel allocation">
      <div className="between">
        <h2>
          {p.markedHoldings == null ? "Cost allocation" : "Asset allocation"}
        </h2>
        <label className="groupSelect">
          <select
            aria-label="Group allocation"
            value={group}
            onChange={(e) => setGroup(e.target.value)}
          >
            <option>Holdings</option>
            <option>Asset class</option>
          </select>
          <ChevronDown />
        </label>
      </div>
      {!total ? (
        <p className="empty">Add priced holdings to see allocation.</p>
      ) : (
        <>
          <div className="donut">
            <div>
              <strong>{p.holdings.length}</strong>Holdings
            </div>
            <PieChart width={180} height={180}>
              <Pie
                data={data}
                dataKey="value"
                startAngle={90}
                endAngle={-270}
                innerRadius={62}
                outerRadius={85}
                cornerRadius={3}
                paddingAngle={1.5}
                stroke="none"
                isAnimationActive={false}
              />
              <Tooltip
                formatter={inr}
                contentStyle={{
                  background: "var(--surface)",
                  border: "1px solid var(--line)",
                  borderRadius: 8,
                }}
                itemStyle={{ color: "var(--text)" }}
              />
            </PieChart>
          </div>
          <div className="allocationList">
            {data.map((d) => (
              <div key={d.name} title={inr(d.value)}>
                <i style={{ background: d.fill }} />
                <span className="truncate">{d.name}</span>
                <b>{((d.value / total) * 100).toFixed(1)}%</b>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
export function ViewAll({ to }) {
  return (
    <Link className="link" to={to}>
      View all <ArrowRight />
    </Link>
  );
}
export default function Dashboard() {
  const { summary: p, series } = useBook();
  const sorted = p.holdings
    .filter((h) => h.returnPct != null)
    .sort((a, b) => b.returnPct - a.returnPct);
  return (
    <>
      {(p.markedHoldings == null || !p.complete || !p.holdings.length) && (
        <CostSummary />
      )}
      {p.markedHoldings != null && p.holdings.length > 0 && <Cards />}
      {series.length > 1 && (
        <div className="charts">
          <Performance />
          <Allocation />
        </div>
      )}
      <Holdings preview />
      <Completed />
      <Metrics
        rows={[
          ["Ledger cash", inr(p.cash)],
          ["Recorded net deposits", inr(p.capital)],
          ["Realized after known fees", signed(p.realized)],
          ["Unrealized", signed(p.unrealized)],
          ["XIRR", pct(p.xirr), "Annualized money-weighted return"],
        ]}
      />
      {sorted.length > 0 && (
        <Metrics
          rows={[
            ["Best return", sorted[0].symbol + " " + pct(sorted[0].returnPct)],
            [
              "Lowest return",
              sorted.at(-1).symbol + " " + pct(sorted.at(-1).returnPct),
            ],
            [
              "Largest position",
              p.holdings.every((h) => h.weight != null)
                ? pct(Math.max(...p.holdings.map((h) => h.weight))).replace(
                    "+",
                    "",
                  )
                : "—",
            ],
          ]}
        />
      )}
      <Transactions preview />
    </>
  );
}
