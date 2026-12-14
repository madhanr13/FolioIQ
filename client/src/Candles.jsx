import { useRef, useEffect } from "react";
import { createChart, CandlestickSeries } from "lightweight-charts";
import { useQuery } from "@tanstack/react-query";
import { api } from "./utils";
export default function Candles({ holding }) {
  const ref = useRef();
  const { data, error } = useQuery({
    queryKey: [
      "history",
      holding.key,
      holding.sessionBar?.time,
      holding.sessionBar?.close,
    ],
    queryFn: () =>
      api(
        "candles?" +
          new URLSearchParams({
            symbol: holding.symbol,
            exchange: holding.exchange,
          }),
      ),
    retry: false,
  });
  useEffect(() => {
    if (!data?.length) return;
    const chart = createChart(ref.current, {
      height: 250,
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: "#8997aa" },
    });
    chart.addSeries(CandlestickSeries).setData(data);
    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [data]);
  return data?.length ? (
    <>
      <small>Daily candles through {data.at(-1).time}</small>
      <div ref={ref} style={{ height: 250 }} />
      <a href="https://www.tradingview.com/" className="link">
        Charts by TradingView
      </a>
    </>
  ) : (
    <p>
      {error?.message ||
        (data
          ? "No daily candles available for this instrument."
          : "Loading candles…")}
    </p>
  );
}
