# FolioIQ personal deployment

This is a runbook, not a record of a hosted deployment. No custom domain is required. Keep one Render process and one owner. Use the free tiers for personal use only.

## 1. Prepare GitHub

Use a private personal repository. Review `git status --short`, `git diff --cached --stat` and `git ls-files .env private`. The last command should print nothing. Include `api/[route].js`, both environment examples, the lockfile, static icons, worker, configuration and sanitized docs. Never add real exports, screenshots, dumps, `.env` files or CI secrets. Use Node 24, local MongoDB and OpenSSL. Run `npm ci`, `npm run lint`, `npm test`, `npm run build`, `npx playwright install chromium`, `npm run e2e`, `npm run test:production`. Production tests use loopback ports 4198, 4199 and 5199 and a random disposable database. Review and push yourself. Protect the default branch with the quality workflow. Do not grant production secrets to preview branches.

## 2. Reserve the origins

Import the root (`.`) on Vercel Hobby, framework Other, Node 24, install `npm ci`, build `npm run build`, output `client/dist`. Keep the root `api/` directory available for the Node function. Reserve a stable production `https://…vercel.app` origin; an initial unconfigured deployment cannot serve private API data. Set the final Render origin after provisioning. Do not use a deployment-specific preview URL as the allowed origin.

| Variable | Where | Requirement and example | Secret |
|---|---|---|---|
| `API_ORIGIN` | Vercel production function | Required, `https://your-service.onrender.com` | No |
| `VITE_API_URL` | Vercel production build | Required, same Render HTTPS origin for Socket.IO | No |
| `APP_ORIGIN` | Render | Required, `https://your-app.vercel.app` | No |
| `MONGODB_URI` | Render | Required, `mongodb+srv://USER:PASSWORD@HOST/folioiq?retryWrites=true&w=majority` | Yes |
| `JWT_SECRET` | Render | Required, generate a fresh random 32+ byte signing secret, stable across restarts | Yes |
| `NODE_ENV`, `NODE_VERSION` | Render | Required `production`, `24` | No |
| `PORT` | Render | Platform supplied; local fallback `4000` | No |
| `REGISTRATION` | Render | `false`, forced off in production | No |
| `MARKET_DATA_PROVIDER` | Render | `upstox` only, default | No |
| `UPSTOX_ANALYTICS_TOKEN` | Render only | Required for quotes, leave blank for ledger-only testing | Yes |
| `UPSTOX_TOKEN_EXPIRES_AT` | Render | Optional confirmed ISO timestamp with timezone; otherwise accepted JWT expiry | Private metadata |
| `VERIFY_URI` | Local migration check only | Optional temporary Atlas URI for `--compare` | Yes |

Origins have no path, slash or query. Never prefix a secret with `VITE_`. No separate application encryption key is used. Protect Atlas and backup storage with their own encryption and access controls. Local development uses the root `.env` and Vite proxy; leave client overrides unset. Don't replace the existing local file.

## 3. Create Atlas M0 and restrict access

Create a MongoDB Atlas account with MFA, a new project and a **Free M0** cluster near the chosen Render region. Check storage, connection and transfer limits before restoring. Enable no paid features. Create a unique database user scoped to `readWrite` on `folioiq` only. Use a separate temporary migration user with necessary restore privileges scoped to that database. Add only your current public IP temporarily and the Render service's documented outbound IP ranges (Dashboard → service → Connect/Networking). Avoid `0.0.0.0/0`. Obtain the driver SRV URI; URL-encode username/password and include `/folioiq`. Keep TLS verification enabled.

## 4. Freeze, back up and verify locally

Do not begin a production transfer until the owner supplies the destination URI and explicitly approves it. Stop writers, including the local API, before the final backup. Leave MongoDB running. Do not run the private CSV importer. The existing Mongo user document contains the password hash, `marketOwner`, version, import marker and full embedded book (ordered transactions, audit, review flags, statement checkpoints, reported cash, journal, goals, watchlist, alerts and notifications). Holdings, realized gains and balances are derived. Separate collections hold snapshots, instrument mappings and TTL quotes. Theme is device-local; select it again on the phone. Session hints are not transferable credentials.

Install [MongoDB Database Tools](https://www.mongodb.com/docs/database-tools/) compatible with both servers. From PowerShell, verify the local database name first. Example for the default local database without authentication:

```powershell
node --env-file=.env server/verify-migration.js
New-Item -ItemType Directory -Force private/backups
$file = "private/backups/folioiq-$(Get-Date -Format yyyyMMdd-HHmmss).archive.gz"
mongodump --host 127.0.0.1 --port 27017 --db folioiq --gzip --archive="$file"
Get-FileHash $file -Algorithm SHA256
```

Check exit status after every step. Keep an encrypted offline copy and checksum; gzip is not encryption. For authenticated sources use a restricted `--config` file in `private/`, not a URI in command history. Rehearse in a new empty local database with `mongorestore --archive="$file" --gzip --nsInclude="folioiq.*" --nsFrom="folioiq.*" --nsTo="rehearsal_YYYYMMDD.*" --stopOnError`. Use a unique name. Never restore over the source.

## 5. Approved transfer only

Keep the target API stopped. Confirm using Atlas Data Explorer that the destination database is empty. Save a private Database Tools YAML config `private/atlas.yml` containing `uri: "mongodb+srv://USER:PASSWORD@HOST/folioiq"` and an ignored `private/verify.env` containing `VERIFY_URI=` with the actual same destination URI. Restrict file permissions to the operator. Use neither file in Git or deployment artifacts.

```powershell
mongorestore --config=private/atlas.yml --archive="$file" --gzip --nsInclude="folioiq.*" --stopOnError
node --env-file=.env --env-file=private/verify.env server/verify-migration.js --compare
```

No `--drop`, no oplog replay and no repeat restore into a partially populated database. On failure use a fresh empty target after investigation. The verifier reads the local database and checks a single designated owner, counts and ordered document equality for users, snapshots and instruments, and recomputes the unpriced ledger at the same instant. Quote counts can differ due to TTL; refresh them from Upstox. Compare resulting holdings, FIFO costs, realized gains, checkpoints, flags and snapshots with the source before enabling writes. Verify unique and TTL indexes in Atlas. Never clear discrepancies to make totals match. Remove temporary credentials, local IP access and temporary URI files after verification.

## 6. Render and Vercel

Use the root `render.yaml` Blueprint or create a **Free Web Service**, root `.`, Node 24, build `npm ci --omit=dev`, start `npm start`, health check `/ready`. Supply Render variables above. Use a new signing key to invalidate copied JWTs. `/health` checks process liveness, `/ready` requires MongoDB connectivity and a designated production owner. A missing owner requires migration review, not registration. No persistent disk is required. Record the actual Render HTTPS origin and enter both Vercel production variables. Redeploy Vercel after build-variable changes.

The browser sends JSON to first-party `/api/*`. The Vercel function forwards only allowlisted operations, the original Origin and the host-only app cookie to Render over HTTPS. Render requires the exact origin and JSON on writes, validates the session against MongoDB and rejects nonowners. Cookies are HttpOnly, Secure in production, SameSite=Lax. One trusted proxy hop assumes Render's ingress; reassess if another proxy is inserted. HTTP limits may be shared by Vercel egress. No third-party cookie or cross-site localStorage workaround is needed.

Socket.IO connects directly via WSS to Render. A same-origin POST obtains a single-use 30-second in-memory ticket. The handshake redeems it and revalidates the session. Tickets do not survive a restart; reconnect obtains another. Use a single instance. Signing in on another device rotates the active session. Sign out online before leaving a shared device.

## 7. Hosted acceptance and mobile installation

1. Verify TLS, both health paths, unauthenticated `/api/book` rejection, denied registration, wrong-Origin rejection and unauthorized socket rejection. Inspect cookie flags without recording values. Test the canonical hostname in Safari and Chrome with third-party cookies blocked.
2. Sign in, reload `/holdings` and `/settings`, check browser socket and market connection independently. Compare migrated totals, traded timestamps, volume, previous closes, candles and review flags. Test logout, Back and offline navigation. Verify only `/offline.html` in Cache Storage. Do not use personal data for screenshots.
3. Test sleep/wake, a Render restart and database reconnect. Confirm changing exchange timestamps, browser repricing and a real threshold crossing during normal trading. The README acceptance CLI targets **local** services, not hosted endpoints. Closed snapshots do not prove continuous delivery.
4. Android Chrome: menu → Install app or Add to Home screen. iOS Safari: Share → Add to Home Screen → Open as Web App. Launch standalone and sign in again if necessary. Offline mode has no portfolio access or background push.

## 8. Operations, troubleshooting and rollback

GitHub Actions runs checks, not database migrations. Connect Vercel and Render to the reviewed production branch; Render uses `checksPass`. Configure branch protection before automatic deploys. Keep secrets in platform dashboards only. Treat Vercel preview access separately; do not allow wildcard origins. Never log login bodies, cookies, Atlas URIs, tickets or broker headers.

- 401/403: verify the exact canonical origin, production owner, cookie host, login rotation and HTTPS. 503: check the function target, Render cold start, Atlas access list, URI and readiness. A stale build or WSS failure usually indicates a wrong `VITE_API_URL`, blocked upgrade or expired ticket. Redeploy after changing build settings. Do not blindly replay timed-out mutations; refresh the ledger first.
- Render Free may sleep after 15 idle minutes; startup can take a minute or longer. No external pings are configured. While asleep or disconnected the service can miss alerts and scheduled snapshots. Free quota exhaustion, M0 storage limits or paused clusters can interrupt access. Consider paid always-on hosting or backup tiers only with separate approval.
- Stop the local feed before enabling cloud quotes. Local, cloud and recovery probes consume separate Upstox connections; avoid simultaneous probes. Replace the Analytics Token only in Render, clear outdated expiry overrides and restart. Check Settings after renewal. Never expose the feed to other users.
- Roll back a bad release using the prior Vercel and Render deployments. Before any cloud edits, stop Render and resume the frozen local source if needed. After cloud edits, freeze writes, back up Atlas and reconcile changes into a separate verified database before switching. Never overwrite the original or allow two divergent writers.

References: [Render Free](https://render.com/docs/free), [Render networking](https://render.com/docs/outbound-ip-addresses), [Vercel functions](https://vercel.com/docs/functions/limitations), [Atlas backups](https://www.mongodb.com/docs/atlas/backup-restore-cluster/), [Upstox V3](https://upstox.com/developer/api-documentation/v3/get-market-data-feed/).
