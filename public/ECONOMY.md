# Veilfall player economy foundations

This release trades testnet assets only. Test XRGE and game gold have no redeemable value. Prices, volume and fees are not evidence of sustainable demand or future player income.

**Trading is currently disabled:** RougeChain’s native NFT transfer API rejects canonical-address ownership for contract-minted relics. The original deployed contract has a 5% fee; the replacement source and WASM harness use a zero-fee policy. No live sale or revenue is claimed. See ROUGECHAIN-NFT-BLOCKER.md.

## Implemented economic rules

The player exchange uses seller-set fixed prices and buyer-funded purchases. Each successful escrow purchase sends 100% of its price to the seller. The marketplace takes no fee. One XRGE is one billion quanta. Signers also pay their own node transaction fees, which are the only transaction fees in this marketplace. The contract has no automatic buyback, token emission or promised return. No reward is paid for trading volume; self-purchases are rejected. Different wallets controlled by the same person remain an abuse risk, so volume must never be treated as verified organic demand.

Only the approved Veilfall relic collection can enter this exchange. Game statistics come from the server's versioned template catalog, not arbitrary NFT descriptions. Imported or minted blockchain equipment cannot be sold to the NPC merchant for game gold or minted again. Crafting consumes resources and gold; NFT trading changes ownership and does not manufacture crafting resources. Off-chain merchant and quest budgets remain finite and separate from test XRGE.

Mint sponsorship has account and global daily issuance limits. They bound this alpha's sponsored transactions, not Sybil identity or all future operational costs. The issuer remains privileged and the current immutable relic contract has no on-chain supply cap; independently review issuance policy before any value-bearing release.

## Funding future rewards

`src/economy-model.js` provides an integer accounting model. Start with a reconciled opening treasury. The marketplace collects no fees. Subtract operating costs, refund/fraud reserves, already committed rewards, and the minimum liquidity reserve. Only a positive remainder can be considered for additional rewards. Do not add trade volume, unrealized token appreciation, unfilled orders or new players' deposits to reward capacity. The model deliberately leaves rewards disabled and does not create a payout route.

Before funding a bounty, lock its entire reward budget in a reviewed contract and define eligibility, finality, disputes and recovery. The marketplace does not collect fees. A real-money release needs governed custody and reconciliation before promises can be made against that balance.

## Demand and measurement

Durable demand must come from players valuing the game: useful crafted consumables, cosmetic personalization, housing and creator commissions. Those additional content systems remain product work. Existing equipment survives repeated resale, so finite crafting inputs alone do not prove long-term supply balance. Add desirable optional sinks through gameplay testing, not forced price appreciation or punitive loss.

Measure completed sales separately from listings: unique buyers/sellers, median time to sale, unsold inventory, repeat buyers, concentration, resources generated per active hour, bot-adjusted production, realized fees, node costs, and support/fraud costs. Report the unit and observation period. Chain totals can include trades outside this Site and synthetic smoke transactions; disclose that provenance.

Stress-test 80% lower organic demand, doubled item production, transaction failures, a halted chain, and correlated withdrawals. Lower demand must lower proposed reward budgets immediately; it must not create obligations to recruit new buyers. The accounting tests demonstrate conservation and reserve protection, not a profitable business.
