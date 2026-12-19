// First-party Vercel gateway. Forward only the app cookie and fixed API paths.
export default async function gateway(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  try {
    const target = process.env.API_ORIGIN;
    if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(target)) throw Error();
    const url = new URL(req.url, "https://gateway.invalid");
    if (
      !/^\/api\/(access|book|login|logout|socket-ticket|instruments|candles)$/.test(
        url.pathname,
      )
    )
      return res.status(404).end();
    const post = req.method === "POST";
    if (!post && req.method !== "GET") return res.status(405).end();
    if (
      post &&
      (!req.headers.origin ||
        !req.headers["content-type"]?.startsWith("application/json"))
    )
      return res.status(403).end();
    const headers = { "Content-Type": "application/json" };
    if (req.headers.origin) headers.Origin = req.headers.origin;
    const cookie = req.headers.cookie
      ?.split(/;\s*/)
      .find((v) => v.startsWith("folio="));
    if (cookie) headers.Cookie = cookie;
    const response = await fetch(target + url.pathname + url.search, {
      method: req.method,
      headers,
      body: post ? JSON.stringify(req.body) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(85000),
    });
    if (!response.headers.get("content-type")?.includes("application/json"))
      throw Error();
    const data = await response.json();
    const set = response.headers.get("set-cookie");
    if (set?.startsWith("folio=")) res.setHeader("Set-Cookie", set);
    res.status(response.status).json(data);
  } catch {
    res.status(503).json({ error: "Service unavailable. Retry shortly." });
  }
}
