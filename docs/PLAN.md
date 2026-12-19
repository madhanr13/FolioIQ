# Delivery sequence
1. Establish ESM project, environment, isolated MongoDB accounts, session and design tokens.
2. Specify ledger invariants in Vitest; implement decimal replay, audit, private CSV workflow, portfolio and trade screens.
3. Integrate the Upstox Analytics Token, instruments, REST and V3 streaming behind an adapter. Exercise offline and mocked paths separately from live acceptance.
4. Build observed-history analytics, alerts, journal, stress tools and goals around one valuation contract.
5. Exercise local Mongo persistence and browser workflows, capture synthetic screenshots, check dependencies, package deployments and document operational limits.
6. Defer Gemini until stable; future context must use authorized computed results and sourced, dated research.

## Personal deployment milestones

- Implemented: authenticated-only workspace, isolated private provisioning and idempotent import, persistent sequence, unverified-price flag, gross position cycles and cash checkpoints.
- Implemented: cost-first dashboard without quotes, revised sign-in and settings, server-only Analytics Token, subscription ownership and expiry notices.
- Verified locally: replay, local MongoDB, public Upstox symbol mapping and browser flows. See [implementation status](IMPLEMENTATION_STATUS.md) for boundaries.
- Verified after close, 14 December 2026: real Analytics Token authentication, official masters, full quotes and V3 prior closes, daily candles, LTPC snapshots, forced reconnect and browser valuation delivery.
- Verified the closing bar against five instruments and the authenticated dashboard with HTTP marks withheld. Added stale-day, resubscription, exact percent threshold and valuation regression checks.
- Next open session: observe consecutive price changes, session transition and an authorized threshold crossing. Reconcile incomplete statement inputs separately before relying on cash-based returns.
