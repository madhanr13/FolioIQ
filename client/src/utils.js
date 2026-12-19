import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";
export const cn = (...args) => twMerge(clsx(args));
const currency = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});
export const inr = (n) =>
  n == null || !Number.isFinite(n) ? "—" : currency.format(n);
export const signed = (n) => (n > 0 ? "+" + inr(n) : inr(n));
export const pct = (n) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : `${n > 0 ? "+" : ""}${n.toFixed(2)}%`;
export const tone = (n) => (n > 0 ? "up" : n < 0 ? "down" : "");
export const date = (t) =>
  new Date(t).toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
export const colors = [
  "#3468f6",
  "#1bb6a0",
  "#ffb444",
  "#8a6cf0",
  "#f47666",
  "#54b4ed",
  "#98a7bf",
];
export const apiBase = import.meta.env.VITE_API_URL || "";
export async function api(path, body, method = body ? "POST" : "GET") {
  const response = await fetch(`/api/${path}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(95000),
    method,
    credentials: "include",
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data)
    throw Object.assign(
      new Error(data?.error || "Service unavailable. Try again later."),
      { status: response.status },
    );
  return data;
}
