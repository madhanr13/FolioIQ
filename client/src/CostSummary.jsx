import { Link } from "react-router-dom";
import { ArrowUpRight, ArrowRight, Layers3, History } from "lucide-react";
import { useBook } from "./state";
import { inr, signed, colors, tone } from "./utils";
export function CostSummary() {
  const { summary: p, book, feed } = useBook();
  const marked = p.markedHoldings > 0;
  const amount = (h) => (marked ? h.value : h.grossCost);
  const total = marked ? p.markedHoldings : p.grossInvested;
  const list = [...p.holdings].sort((a, b) => amount(b) - amount(a));
  const index = feed.quotes["NSE:NIFTY50"];
  const unverified = list.some((h) => h.unverifiedPrice);
  return (
    <section className="panel basis">
      <div className="balance">
        <div className="eyebrow">
          <Layers3 /> Gross acquisition cost
        </div>
        <strong>{inr(p.grossInvested)}</strong>
        <p>
          {list.length} active positions · Before charges
          {unverified ? " · Includes unverified prices" : ""}
        </p>
        <div className="balanceStats">
          <div>
            Gross realized P&L<b className={tone(p.gross)}>{signed(p.gross)}</b>
          </div>
          <div>
            Reported cash<b>{inr(book.reported)}</b>
          </div>
        </div>
      </div>
      <div className="basisDetail">
        <div className="between">
          <h2>{marked ? "Market allocation" : "Cost allocation"}</h2>
          <Link to="/risk" className="link">
            Risk analyser <ArrowUpRight />
          </Link>
        </div>
        {total > 0 ? (
          <>
            <div className="costBar">
              {list.map((h, i) => (
                <i
                  key={h.key}
                  style={{
                    width: `${(100 * amount(h)) / total}%`,
                    background: colors[i % colors.length],
                  }}
                />
              ))}
            </div>
            {list.slice(0, 4).map((h, i) => (
              <div className="costRow" key={h.key}>
                <i style={{ background: colors[i % colors.length] }} />
                <b>{h.symbol}</b>
                <span>{inr(amount(h))}</span>
                <strong>{((100 * amount(h)) / total).toFixed(1)}%</strong>
              </div>
            ))}
          </>
        ) : (
          <p>Record an investment to see its share of acquisition cost.</p>
        )}
        <Link className="setupLink" to="/settings">
          {index
            ? `NIFTY 50 · ${index.price.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`
            : feed.configured
              ? "Review Upstox connection"
              : "Configure Upstox for market valuations"}{" "}
          <ArrowRight />
        </Link>
      </div>
    </section>
  );
}
export function Completed() {
  const { summary: p, feed } = useBook();
  return (
    <section className="panel tablePanel">
      <div className="between sectionHead">
        <h2 className="flex items-center gap-2">
          <History />
          Completed positions{" "}
          <span className="count">{p.completed.length}</span>
        </h2>
        <span>
          Gross realized{" "}
          <strong className={tone(p.gross)}>{signed(p.gross)}</strong>
        </span>
      </div>
      {!p.completed.length ? (
        <p className="empty">
          Positions appear here after their last unit is sold.
        </p>
      ) : (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Instrument",
                  "Qty sold",
                  "Gross cost",
                  "Proceeds",
                  "Gross P&L",
                  "Latest price",
                  "Review",
                ].map((s) => (
                  <th key={s}>{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {p.completed.map((t) => (
                <tr key={t.id}>
                  <td>{t.symbol}</td>
                  <td>{t.qty}</td>
                  <td>{inr(t.cost)}</td>
                  <td>{inr(t.proceeds)}</td>
                  <td className={tone(t.gross)}>{signed(t.gross)}</td>
                  <td>{inr(feed.quotes[t.key]?.price)}</td>
                  <td>{t.review ? "Pending" : "Complete"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
