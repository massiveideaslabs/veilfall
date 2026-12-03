# Veilfall persistent cooperative backend

This release adds a deployed-capable Cloudflare Worker and D1 data model to the existing game. Accounts are tied to the existing Sites sign-in identity; local browser saves are never imported. It is a four-player cooperative backend with server-authoritative simulation, not a production-scale MMO zone service.

## Identity and deployment boundary

Sites dispatch supplies `oai-authenticated-user-id` after sign-in. The Worker trusts that header **only because it is deployed behind the Sites authenticated gateway**. It stores the platform identity privately and returns a separate random character UUID. `/api/me` provisions an initial character once with `INSERT OR IGNORE`; later devices using the same Sites identity load the same account. No password, session token, account ID, wallet, or character state submitted in an API body can select another account.

Do not expose this Worker behind an arbitrary proxy that forwards user-controlled identity headers. A standalone hosting deployment must add verified authentication before forwarding those headers. The raw local development server is bound to loopback and is not a public authentication service. The Vite preview uses the supplied local mock sign-in and strips inbound identity headers. Automated tests inject distinct identities directly into the in-process API harness; those tests validate account isolation and game behavior, not the Sites sign-in implementation.

The private Site's existing audience still limits who may reach the application. Supporting multiple players in the code does not automatically invite anyone or make the Site public.

## Storage and integrity

- `accounts` stores the durable character JSON, name, active room, and monotonic state version.
- `commands` stores account-scoped idempotency keys, canonical request fingerprints, and the exact response. Repeating the same command cannot buy, sell, craft, or claim twice. Reusing a key for different input is rejected.
- `rooms` stores one shared authoritative world per invitation code. `room_members` records who joined and who left.
- `reward_receipts` records unique earned combat, gathering, rift, and crafting results. A room transition and all affected character rewards commit in one D1 transaction.
- `mutation_guards` supplies transaction-local compare-and-swap assertions. A stale account or room revision aborts the entire batch; the request retries from current state.
- `wallet_challenges`, `wallet_links`, and `chain_outbox` support the chain modules. A database trigger prevents deleting a locally held item once an item settlement job exists, regardless of pending/failed/confirmed status. Progression checkpoint jobs do not encumber inventory. Equipping a chain-linked item, joining a room with linked gear, and reward-producing attack/interact inputs verify the successful on-chain receipt and current NFT owner. Pending, transferred, or unverifiable gear is rejected; switching to unlinked gear and leaving a room remain available during a chain outage. These operator-RPC checks are point-in-time checks, not atomic cross-chain escrow.
- `rate_limits` uses one rolling record per account and endpoint category; it does not create a new row on every time window.

The internal economy model still uses its original nonredeemable game-gold accounting. Public state is labeled `server-development`, with `authority: "server"`. This is distinct from XRGE. Corrupt database character state fails closed; it is not silently replaced with a fresh account.

Clients must apply character state only when its `version` is at least their latest version. Retried command responses can legitimately contain the old, originally committed snapshot. The multiplayer room has its own `revision` and `serverTime` for ordering and animation.

## API

All state-changing requests require `Content-Type: application/json`, a matching `Origin`, and a maximum 32 KiB JSON body. The API does not enable cross-origin CORS. All routes except `/api/health` require native Sites identity. Errors use `{ "ok": false, "message": "..." }` with an appropriate HTTP status.

| Method and path | Request / response |
| --- | --- |
| `GET /api/health` | Service and database-binding availability; no account data |
| `GET /api/me` | `{ authenticated, account, state, version, currentRoom, chainItems }` |
| `POST /api/account` | `{ name }`; 2–24 character display name; blocked during an expedition |
| `POST /api/action` | `{ type, payload, requestId }`; only `craft`, `equip`, `unequip`, `upgradeSkill`, `claimQuest`, `buy`, `sell`, `advanceChapter` |
| `POST /api/rooms/join` | `{ roomCode? }`; omitted code creates a room; returns `{ snapshot, playerId, account, state, version, currentRoom }` |
| `GET /api/rooms/:code` | Advances and returns the authoritative snapshot to an active member |
| `POST /api/rooms/:code/input` | `{ seq, move: { x, z }, action }`; `action` is `attack`, `dash`, `heal`, `interact`, or null |
| `POST /api/rooms/:code/leave` | `{}`; persists departure and returns the durable character |
| `/api/market/*` | Wallet intents, escrow execution/recovery and recipient importing; see MARKET-BACKEND.md |
| `/api/chain/*` | Routed to the chain module after identity, origin, body-size, and rate checks |

`requestId` must contain 8–80 letters, numbers, `_`, or `-`; a UUID is suitable. Input sequences are strictly increasing, not necessarily contiguous, so a timeout can be retried without repeating an attack. Movement components must be finite and between -1 and 1; diagonal direction is normalized. Client positions, damage, elapsed time, kills, gathered materials, or rewards are never accepted.

## Cooperative simulation

A room holds up to four players in the same world chapter and expires after 90 minutes. Invite codes are six characters. Only members can read a room; participants see character UUIDs and display names, never platform identities or wallets.

The browser sends intent about every 250 ms and interpolates snapshots. The server advances time in 50 ms steps, with a 500 ms catch-up bound. Input expires after 600 ms. This deliberately favors correctness and predictable workload over high-frequency competitive combat.

The server owns movement, map bounds, fixed ruin-column collisions, enemy pursuit and attacks, HP, skill cooldowns, gathering range, finite crystal nodes, enemy death, and rift completion. Generated decorative rocks and trees do not collide in online mode; the server's simplified collider set is intentional. Armor upgrades reduce damage beyond the starting armor value.

Nearby living party members receive kill and gathering credit once per entity. Sealing requires the team to defeat three Hollow and gather two crystals. Rift rewards require actual combat/gathering contribution, being alive, and proximity to the rift. Spectators receive no rift reward. Leaving and rejoining preserves the same player record, spent enemies/crystals, contribution counters, cooldowns and death state. Rejoining starts at the sanctuary without restoring HP, and cannot reclaim prior rewards. Four slots count current members, with a bounded historical roster of 64 unique accounts. A new expedition is a new run.

An inactive player is removed from combat after 15 seconds. A returning living player is moved to the sanctuary spawn, and their first reconnect packet cannot attack from their old position. Already earned progress is preserved. Death requires returning to the sanctuary and starting a new expedition; the server does not trust a browser request to resurrect.

## Local startup and migrations

Use Node 22+ (the test harness uses `node:sqlite`; this work was tested with Node 26).

```sh
npm install
npm run build
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_mean_master_mold.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0001_daily_blizzard.sql
npm run dev
```

Apply each migration once, in order, to the local database. The generated initial migration already includes `db/invariants.sql`; do not append or apply the trigger again. Hosted migrations are applied by the Sites publishing workflow. Never rewrite an applied migration; generate and append a new one for future schema changes.

`npm run dev` provides the browser preview with local mock sign-in. `npm start` serves the built Worker on loopback for integration checks, without the Vite mock sign-in; it requires the trusted identity gateway for browser account access. `npm run build` produces the Worker and static assets. Hosted D1 and local `.wrangler/state` are separate databases. Keep local runtime data and `.dev.vars` out of source control.

## Validation

`npm test` includes a real SQLite adapter for the D1 calls, rather than mocking database success. Backend tests cover native account isolation, cross-origin rejection, body limits, duplicate commands, concurrent account writes, transaction rollback on stale revisions, two-account shared rooms, atomic cooperative rewards, rift spectator exclusion, chain item encumbrance, craft provenance, and persistence across database close/reopen. Simulation tests cover movement/time limits, cooldowns, shared-node depletion, death, membership, armor upgrades, and safe reconnect behavior.

These tests do not establish production latency, hosted D1 behavior under sustained load, independent identity-provider security, or chain consensus correctness.

## Operational work before a larger launch

- Measure concurrent rooms, D1 reads/writes, p95/p99 request latency, contention retries, snapshot size, and operating cost with representative players. Four-player request-driven rooms are not evidence of MMO capacity.
- Add database export/restore drills, incident alerts, stale-room retention, command/reward audit retention, support tooling, moderation, and account recovery procedures.
- Maintain the authenticated gateway boundary and a strict origin policy when adding custom domains.
- Introduce a dedicated authoritative zone process or carefully designed durable-room runtime before high-frequency raids, large zones, or competitive combat. Keep the same immutable reward IDs and transactional settlement semantics.
- Independently review value-bearing contracts, signer custody, chain receipts, and reconciliation before enabling real player funds. Current game gold remains nonredeemable.

## Marketplace ownership

`nft_entitlements` maps an approved collection/token pair to one canonical local entitlement. `market_intents` stores exact reviewed wallet payloads, signed bytes, transaction identity and fenced processing leases. Recipient imports atomically revoke prior local ownership, unequip the item and evict a former active player. Empty equipment slots persist with reduced stats. Native imported IDs cannot be NPC-sold or re-minted. Off-market transfers remain subject to point-in-time node reads; this is not an atomic gameplay lock. See MARKET-BACKEND.md for payload and recovery guarantees.
