# Veilfall — The Shattered Age

An original fantasy action-RPG alpha with persistent accounts, a server-authoritative four-player cooperative backend, and a RougeChain testnet integration. We operate RougeChain and control its nodes. This is a working foundation for that game, not a shipped AAA MMO.

**Current testnet blocker:** native NFT transfer rejects the canonical owner address for contract-minted relics. Player-exchange trading is therefore disabled by default; browsing, ownership import, cancellation and recovery remain available. The escrow contract and application flow are implemented, but a complete live purchase has not passed. See [the node fix and reproduction](docs/ROUGECHAIN-NFT-BLOCKER.md).

## Run

Use Node 22+; the database test harness uses `node:sqlite` and was developed on Node 26.

```sh
npm install
npm run build
```

Apply the local D1 migrations once, in order, using the commands in [BACKEND.md](docs/BACKEND.md#local-startup-and-migrations), then run:

```sh
npm run dev
```

`npm run dev` starts the development server. `npm run build` produces the Cloudflare Worker and static assets; this is no longer a static-only application. Hosted and local D1 databases are separate. The hosted application uses the existing Sites sign-in. Local browser preview uses the supplied Sites mock sign-in. Automated multiplayer tests inject distinct identities into an in-process API harness; that is not a standalone public authentication system.

`npm test` runs progression, economic, database, cooperative simulation, wallet verification, contract, settlement, and client-state regression tests. Tests exercise real SQLite transactions and a compiled WASM contract harness; passing them does not establish MMO capacity or an independent blockchain security audit.

## Play together

Sign in to the Site, then create an expedition or join one with its six-character room code. Up to four characters in the same chapter share enemies, crystals, and a rift. The existing Site remains owner-private: other players need an explicit Site invitation and their own signed-in account. Multiplayer support does not change access permissions.

Move with WASD or click the ground. Space/1 attacks, 2 dashes, 3 heals, and E gathers crystals or seals the rift. The party must defeat three Hollow and gather two crystals before sealing. Nearby living players receive combat and gathering credit; rift rewards also require actual contribution and proximity. Movement, damage, cooldowns, pickups, and rewards are validated on the server. Pausing only pauses your controls in a live room.

Return to the sanctuary to claim completed quests, forge equipment, train skills, and trade with the finite-stock realm merchant. Three sealed rifts advance the chapter after available rewards are claimed. Level, inventory, equipment, skills, quest history, and game gold persist in D1 under your Sites account and are available across devices. The earlier browser-only practice save is never uploaded or imported into the server economy.

## RougeChain integration

- Wallet linking uses a one-time, expiring, domain-bound message signed with the player's RougeChain wallet. The server verifies ML-DSA-65 signatures and consumes the challenge atomically. Player private keys remain in their wallet.
- An issuer-authorized WASM contract supports idempotent native NFT issuance for server-crafted relics and hashed character checkpoints. It is compiled for a specific testnet issuer, network, and deployment.
- A durable outbox retains signed requests, submission state, and reconciliation results. Its confirmation path checks network identity, deployment code hash, successful execution, the contract's reward record, and current NFT ownership. A submitted transaction is not displayed as confirmed merely because it has a transaction ID.
- A real testnet contract has been deployed and its synthetic mint confirmed. An isolated API smoke test also verified a real ML-DSA wallet link, server crafting, native NFT mint and replay protection, equipment use, and a character checkpoint against the live testnet. See [deployment.json](contracts/veilfall/deployment.json) and [CHAIN-SMOKE.json](docs/CHAIN-SMOKE.json). These tests used synthetic resources with no monetary value; confirmation relies on operator-node receipts and state.

This integration is restricted to RougeChain testnet. Issuer fees use no-value testnet tokens. Game gold is not XRGE, cannot be redeemed, and does not become money when an item is recorded on testnet. Linked equipment is checked against current on-chain ownership when equipping, joining an expedition, and submitting attacks or interactions. Recipients can now import verified transferred relics into their character. The player exchange provides wallet-authorized reservation, NFT deposit, activation, purchase and cancellation through a dedicated testnet escrow contract. Each action is separately reviewed and signed; listing takes three transactions because RougeChain contracts cannot pull wallet-owned NFTs. Browser wallet signing still needs validation with a compatible installed extension; the unavailable-provider error and real cryptographic API path have been tested separately.

## Player exchange

Open Marketplace → Player exchange, link your wallet, and import an approved Veilfall relic. Trading remains paused until the node repair and complete live acceptance test pass. The implemented sale flow reserves a fixed price, deposits that exact NFT, then activates the listing. The replacement contract source sends the full sale price to the seller. It has not been deployed or live-verified; the existing immutable deployment still has its historical fee policy. Importing atomically revokes the previous local entitlement and removes its equipment rights. Cancellation and lost-response recovery are available in Activity & recovery. Never send unsolicited NFTs or funds to the escrow address.

The price range is 0.000001–1,000 test XRGE. Network fees are additional, and three-step listing costs can exceed a low asking price. Game gold stays in its separate finite NPC economy. There are no trading-volume rewards or automatic emissions. Sponsored mint/checkpoint creation is capped at 10 of each kind per account per UTC day and 200 total jobs per UTC day; existing jobs can still be reconciled.

See [economy rules](docs/ECONOMY.md), [escrow evidence and limitations](docs/MARKET-CHAIN.md), and [market backend guide](docs/MARKET-BACKEND.md).

## What remains

Large persistent zones, raids, matchmaking, guild systems, account support/recovery, sustained load and latency testing, operational recovery drills, comprehensive anti-bot controls, an audited value-bearing economy, mainnet settlement, production-grade escrow/ownership recovery, and hundreds of hours of authored content remain production work. There are no cash deposits, cash withdrawals, cash rewards, or promised player earnings.

The current economy uses per-character finite merchant and quest budgets, integer accounting, crafting/training sinks, and no seller fees. That demonstrates constrained accounting, not a validated sustainable business. Real player income must ultimately come from actual demand and funded rewards after operating costs.

## Engineering guides

- [Backend, account boundary, API, migrations, and operations](docs/BACKEND.md)
- [Production architecture and demand-funded economy](docs/PRODUCTION.md)
- [Player economy accounting and reserve model](docs/ECONOMY.md)
- [Escrow contract and live testnet checks](docs/MARKET-CHAIN.md)
- [Marketplace and imported ownership API](docs/MARKET-BACKEND.md)
- [RougeChain node-team changes and verified limitations](docs/ROUGECHAIN-ISSUES.md)

## Source

- `src/main.js`, `src/style.css`: sanctuary, account, party, and wallet interfaces.
- `src/online-store.js`: authenticated server state, version ordering, and room transport.
- `src/world.js`, `src/world.css`: Three.js scene, controls, and multiplayer snapshot rendering.
- `server/api.js`, `server/simulation.js`: account authorization, atomic actions, room membership, and authoritative combat.
- `src/game-state.js`: deterministic progression, inventory, and game-gold rules used by the server.
- `server/chain-auth.js`, `server/chain-client.js`, `server/chain-routes.js`: wallet proofs, signed testnet calls, outbox, and reconciliation.
- `db/`, `drizzle/`: persistent schema, invariants, and versioned migrations.
- `contracts/veilfall/`, `scripts/chain-*.mjs`: WASM contract, build, deployment, and testnet evidence.
- `tests/`: integration and invariant tests.
- `public/assets/`: original AI-generated environment and character artwork.

The world and characters are original. No Warcraft art, characters, quests, music, or branding are included.


## License

Veilfall source code and original project assets are released under the [MIT License](LICENSE). Third-party dependencies remain under their own licenses.
