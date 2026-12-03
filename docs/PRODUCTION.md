# Veilfall: from cooperative alpha to production MMO

We operate RougeChain and control its nodes. An operator-controlled chain is the intentional launch architecture; the production work is ours to implement. This version implements a persistent, four-player cooperative browser alpha with a real RougeChain testnet integration. It is not a shipped AAA MMO. Its original world, fiction, and assets are independent of Warcraft.

The adventure → resources → crafting → equipment → harder objectives loop now runs against authoritative server state. A three-rift chapter goal cycles through three visual themes while character levels, gear, skills, and journal history endure. That demonstrates the moving-endgame structure; it is not yet hundreds of hours of varied authored content.

## What is implemented

### Persistent accounts and cooperative play

The application uses the existing Sites authenticated gateway. Each verified platform identity maps to a private database identity and a separate public character UUID. Characters, names, inventory, equipment, skills, quests, balances, and active-room membership are stored in Cloudflare D1. The same signed-in account can load its character across devices. No browser-local save is imported.

A shared room holds up to four players in the same chapter. Clients submit movement intent and action names, never position, damage, kills, currency, or loot claims. The server validates movement bounds, simplified fixed collisions, combat range, cooldowns, HP, finite resource nodes, participation, and rift completion. Nearby party members receive eligible cooperative credit. Spectators cannot claim a rift reward merely by joining.

The browser sends input approximately four times per second and interpolates snapshots. Room revisions order world updates; account versions order character updates. Unique command IDs prevent double purchases, sales, crafts, and quest claims. Compare-and-swap guards and transactional D1 batches commit room transitions and all affected rewards together. Reconnect rules preserve earned progress while preventing an inactive player from instantly attacking from an old hostile position.

This is a request-driven room service with a bounded catch-up interval, not an always-running high-tick regional MMO simulation. It deliberately targets small cooperative encounters. Capacity, contention, sustained latency, and operating cost remain to be measured. See [BACKEND.md](BACKEND.md) for the authentication boundary, exact API, local migrations, collision model, reconnect behavior, and operational requirements.

The Site's existing owner-private audience remains unchanged. Other players need explicit access and their own Sites sign-in; a room code grants in-game membership only after that access check.

### Testnet wallet proofs and on-chain records

Wallet linking issues a one-time nonce and an expiring message bound to the account, origin, and testnet. The server verifies the wallet's ML-DSA-65 message signature and atomically consumes the challenge. Player private keys remain in the wallet. Account sign-in and wallet ownership are separate checks; proving a wallet does not authorize a transfer of its funds.

The compiled WASM game contract accepts the configured issuer, validates its intended deployment/network, and records idempotent reward IDs. It supports native NFT minting for server-crafted relics and hashed character checkpoints. Starter gear and merchant purchases do not qualify as crafted relics. Progress checkpoints attest to the server's recorded state; they are not cryptographic proof that a player performed combat honestly.

A durable settlement outbox persists the intended reward and signed request before submission. Calls use the official RougeChain SDK and testnet API, with a hard gas cap and no attached player payment. The reconciliation path checks the network, expected contract and code hash, matching reward data, a successful execution receipt, reported finality, and the resulting NFT owner. Uncertain submissions stay uncertain; retries do not assume success or blindly issue another reward. Item settlement jobs also prevent the same local item from being sold while it is reserved for chain recording.

A real testnet contract has been deployed, and its synthetic deployment mint was confirmed. An isolated API smoke test then verified a real ML-DSA wallet link and single-use challenge, server crafting, native NFT minting, replay protection, inventory encumbrance, equipment use, and a character checkpoint against the live testnet. [The deployment record](../contracts/veilfall/deployment.json) and [API smoke evidence](CHAIN-SMOKE.json) record the transactions. This was a synthetic, no-value harness rather than a production player's reward. All receipt/state verification is currently under our operator-node trust model, not an independent consensus state proof.

Linked equipment requires verified current on-chain ownership when equipping, joining an expedition, and submitting attacks or interactions. Tests cover transferred and unverifiable ownership, including the ability to leave and replace the item with ordinary gear. Recipients can import approved relics into a canonical inventory identity. Importing revokes the former local entitlement, clears its equipped slot, and evicts the previous owner from an active room transactionally. A testnet escrow marketplace provides reviewed reservation, deposit, activation, purchase and cancellation. It is still subject to the native NFT deposit and operator-RPC boundaries documented in MARKET-CHAIN.md. A compatible installed browser-wallet extension still needs end-to-end validation; the missing-provider UI and real cryptographic API path have been checked separately. Mainnet, cash deposits/withdrawals and cash rewards are not enabled. Testnet NFT escrow deposits and buyer-funded settlement are implemented.

### Player marketplace and economy controls

**Trading is paused pending the NFT owner-normalization fix in RougeChain’s REST API.** The contract and application paths exist, but the live deposit/purchase lifecycle is not verified. Browsing, importing owned relics, and recovery remain available. See ROUGECHAIN-NFT-BLOCKER.md.


The fee-free testnet escrow sends the full sale price directly to the seller. Failed atomic purchases must not release payment or an NFT. Players separately pay node transaction fees. On-chain accounting exposes completed sales and volume; totals include synthetic test activity. There are no automatic emissions, buybacks, volume rewards or guaranteed buyers. Daily sponsored issuance limits and a reserve accounting model are implemented; rewards remain disabled. See [ECONOMY.md](ECONOMY.md).

### A constrained game-gold ledger

Each character starts with a demonstration allocation: 1,240 player gold + 4,000 merchant gold + 20,000 quest reserve = 25,240 total. These are per-character game budgets, not a global cash reserve. The server conserves that total across holdings and recorded sinks. Crafting and training consume gold; merchant resales pay the full listed value without a seller fee. Merchant stock is finite, and a shop purchase followed by a sale loses gold.

This gold is nonredeemable and distinct from XRGE. Testnet NFTs and testnet tokens also have no promised cash value. Neither the earlier local practice state nor this alpha's trial balances should be imported into a valuable production economy.

## Product pillars

The enduring character is the player's creative work: combat mastery, professions, build choices, collections, a home, and appearance. Raids provide chapter endings, with a new threat and different routes afterward. Preserve achievements and cosmetics across eras; advance challenge through new mechanics and horizontal choices instead of deleting progress or endlessly multiplying gear statistics.

Target hundreds of worthwhile hours through authored regions, cooperative dungeons, guild projects, profession specializations, housing, and player-created appearance commissions. Provide natural stopping points, rested progression, catch-up paths, and predictable seasonal schedules. Do not depend on paid random rewards, punitive absence, artificial countdowns, or financial pressure to keep players returning.

## Architecture beyond this alpha

1. **Regional world services.** Move larger encounters to dedicated authoritative zone processes or an appropriate durable-room runtime. Preserve server-validated input and immutable reward IDs. Add matchmaking, reconnect, interest management, versioned content, and measured tick/interaction latency. Current four-player HTTP rooms are not evidence of raid or MMO capacity.
2. **Account and economic records.** Retain transactional inventory versions and idempotent commands. Add support/recovery workflows, migrations and backfills, export/restore drills, audit retention, and a double-entry financial ledger before holding player value. Distinguish game balances from contractual payment liabilities.
3. **Settlement and ownership.** Continue separating queued, processing, submitted, uncertain, blocked, and confirmed outcomes. Validate executed state against our own nodes and stop on mismatches. Strengthen durable historical reconciliation, transferred-item lifecycle tests, gameplay ownership leases, and escrow recovery before enabling withdrawals or valuable assets. Authenticate execution receipts; commit outcomes in consensus when independent proofs are required.
4. **Game contracts.** Complete live acceptance and independent review of the implemented escrow, then extend the issuer ledger to recipe burns and mints, quest/skill receipts, funded bounty claims, and season checkpoints. Bound loops, supplies, and gas. Test adversarial ordering, replay, concurrency, expiry, and failure recovery. RougeChain is a WASM integration, not an EVM adapter. [Official contract documentation](https://docs.rougechain.io/advanced/smart-contracts)
5. **Wallet and signing operations.** Finish the desktop/mobile provider support matrix and player recovery model. Keep issuer and settlement signing authority separate from public gameplay infrastructure. Establish key rotation, revocation, environment separation, and transaction-purpose review. A login signature must never become spending consent.
6. **Reliable operations.** Add representative load/soak tests, observability, incident response, moderation, abuse controls, and staged rollout. Implement fenced proposer failover or a tested operator recovery procedure. Freeze settlement independently of ordinary gameplay during an incident. Multiple nodes under our control only improve resilience when failure modes and signing authority are designed accordingly.

## What “everything on the blockchain” means here

The implemented testnet path records selected earned relics and character-state commitments. It does not yet place every item, quest, skill, or rule on-chain.

The intended durable ledger includes character identity, progression changes, quest completion receipts, earned skills, item provenance, ownership, crafted upgrades, marketplace settlement, and epoch results. Keep graphics, audio, movement prediction, chat, and high-frequency combat on game infrastructure, with versioned content hashes and server attestations. This preserves an auditable history without requiring a wallet prompt and consensus round for every footstep.

The system still trusts our authoritative game servers to report gameplay honestly; blockchain ownership alone does not prove a kill occurred. Stronger guarantees would need separately validated encounter replay, independent attestors, or verifiable execution. Do not claim those guarantees before that verification exists. Personal data should stay out of immutable records.

## An economy supported by demand

Real player income must be paid by someone who values an experience or item. Sources can include cosmetic commissions, crafted consumables used in play, housing designs, optional appearance collections, and funded competitive events. Keep combat access and skill competitive without requiring speculative purchases. Price in a clearly identified settlement asset; do not imply a stable currency unless its backing and redemption are proven.

Every trade transfers the full agreed price from buyer to seller. There is no automatic purchase guarantee or unlimited NPC cash-out. A bounty must lock its full budget before accepting participants. Fund rewards from allocated revenue after operating costs, creator compensation, refunds, fraud losses, and reserves. Do not use new entrants' deposits or token inflation to promise earlier players a return.

The alpha's fixed shop and reward budgets demonstrate constrained accounting, not proof of business sustainability. A production balance sheet needs observed willingness to pay, player retention, marketplace fill rates, hours per crafted unit, operating costs, fraud loss, wealth concentration, supply destruction, and cash-flow coverage. Stress-test 50–80% lower demand, doubled bot output, rapid withdrawals, and a halted chain. Stop expanding cash rewards if coverage fails. Player profits remain uncertain and will differ; the game cannot promise wages or investment returns.

## Delivery gates

| Gate | Current foundation | Evidence still needed |
| --- | --- | --- |
| Fun and visual quality | Original art, playable combat, progression, crafting, three visual eras | Authored regions, polished animation/audio, diverse builds, accessibility, sustained playtests |
| Persistent cooperative play | Native Sites identity, D1 accounts, four-player shared rooms, authoritative rewards | Hosted concurrency/load/soak tests, latency and cost targets, recovery and moderation |
| Economic alpha | Finite game budgets, conservation rules, duplicate/replay tests, server-earned item provenance | Bot/adversarial simulations, measured demand, market behavior, global liability accounting |
| Chain testnet | Deployed WASM contract, confirmed synthetic mint and checkpoint through the API, wallet proofs, durable signed-call outbox, ownership checks | Installed browser-wallet/device validation, atomic conditional NFT deposit support, adversarial load and recovery drills |
| Limited valuable pilot | Operator-controlled testnet integration boundary | Reviewed contracts and node value paths, secure custody, tested failover, funded reserves, abuse controls, demand evidence |
| AAA live operation | A technical and visual vertical slice | Experienced production team, content pipeline, regional operations, long-term financing, extensive quality assurance |

See [ROUGECHAIN-ISSUES.md](ROUGECHAIN-ISSUES.md) for concrete work for our node team, reproduced observations, and acceptance criteria. Independent-validator decentralization remains a separate future trust-model choice. The operator-controlled model still requires transparent trust assumptions, reliable recovery, and secure key custody. A functioning backend and a deployed testnet contract are important foundations; they do not substitute for AAA content production or a proven real-money economy.
