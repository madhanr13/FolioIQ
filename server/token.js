import { day } from "../shared/analytics.js";

// Use a portal-confirmed date or the exp of the bearer accepted by the API.
// Never estimate an issue date from process startup or a cached quote.
export function expiryTime(token, accepted, confirmed) {
  if (confirmed && /^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(confirmed)) {
    const value = Date.parse(confirmed);
    if (Number.isFinite(value)) return value;
  }
  if (!accepted) return null;
  try {
    const { exp } = JSON.parse(
      Buffer.from(token.split(".")[1], "base64url").toString(),
    );
    return Number.isSafeInteger(exp) && exp > 0 && exp < 8640000000000
      ? exp * 1000
      : null;
  } catch {
    return null;
  }
}
export function expiryNotice(expiry, now = Date.now()) {
  if (!expiry) return null;
  const remaining = (expiry - now) / day;
  const threshold = [0, 1, 7, 30].find((n) => remaining <= n);
  if (threshold == null) return null;
  return {
    at: expiry - threshold * day,
    message:
      threshold === 0
        ? "Upstox Analytics Token has expired. Replace it and restart the backend."
        : `Upstox Analytics Token expires within ${threshold} day${threshold === 1 ? "" : "s"}. Replace it in .env and restart the backend.`,
  };
}
