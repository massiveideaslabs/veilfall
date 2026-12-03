import { sqliteTable, text, integer, primaryKey, uniqueIndex, index, check } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const accounts = sqliteTable('accounts', {
  id: text('id').primaryKey(), platformId: text('platform_id').notNull().unique(), name: text('name').notNull(),
  state: text('state').notNull(), version: integer('version').notNull().default(0),
  currentRoom: text('current_room'), createdAt: integer('created_at').notNull(), updatedAt: integer('updated_at').notNull(),
});
export const commands = sqliteTable('commands', {
  accountId: text('account_id').notNull().references(() => accounts.id), requestId: text('request_id').notNull(),
  fingerprint: text('fingerprint').notNull(), response: text('response').notNull(), createdAt: integer('created_at').notNull(),
}, table => [primaryKey({ columns: [table.accountId, table.requestId] })]);
export const rooms = sqliteTable('rooms', {
  code: text('code').primaryKey(), state: text('state').notNull(), revision: integer('revision').notNull().default(0),
  createdAt: integer('created_at').notNull(), expiresAt: integer('expires_at').notNull(),
});
export const roomMembers = sqliteTable('room_members', {
  code: text('code').notNull().references(() => rooms.code), accountId: text('account_id').notNull().references(() => accounts.id),
  joinedAt: integer('joined_at').notNull(), leftAt: integer('left_at'),
}, table => [primaryKey({ columns: [table.code, table.accountId] }), index('room_members_account').on(table.accountId)]);
export const rewardReceipts = sqliteTable('reward_receipts', {
  id: text('id').primaryKey(), accountId: text('account_id').notNull().references(() => accounts.id),
  roomCode: text('room_code').notNull(), kind: text('kind').notNull(), payload: text('payload').notNull(), createdAt: integer('created_at').notNull(),
}, table => [index('reward_receipts_account').on(table.accountId)]);
export const mutationGuards = sqliteTable('mutation_guards', {
  id: text('id').primaryKey(), ok: integer('ok').notNull(),
}, table => [check('mutation_guard_matches', sql`${table.ok} = 1`)]);
export const rateLimits = sqliteTable('rate_limits', {
  id: text('id').primaryKey(), windowStart: integer('window_start').notNull(), count: integer('count').notNull(),
});
export const walletChallenges = sqliteTable('wallet_challenges', {
  id: text('id').primaryKey(), accountId: text('account_id').notNull().references(() => accounts.id), address: text('address').notNull(),
  message: text('message').notNull(), nonce: text('nonce').notNull().unique(), expiresAt: integer('expires_at').notNull(), consumedAt: integer('consumed_at'),
}, table => [index('wallet_challenges_account').on(table.accountId)]);
export const walletLinks = sqliteTable('wallet_links', {
  accountId: text('account_id').primaryKey().references(() => accounts.id), address: text('address').notNull().unique(),
  publicKey: text('public_key').notNull(), chainId: text('chain_id').notNull(), linkedAt: integer('linked_at').notNull(),
});
export const chainOutbox = sqliteTable('chain_outbox', {
  id: text('id').primaryKey(), accountId: text('account_id').notNull().references(() => accounts.id), itemId: text('item_id').notNull(),
  kind: text('kind').notNull(), payload: text('payload').notNull(), status: text('status').notNull(), txId: text('tx_id'),
  signedRequest: text('signed_request'), attempts: integer('attempts').notNull().default(0), lastError: text('last_error'),
  createdAt: integer('created_at').notNull(), updatedAt: integer('updated_at').notNull(),
}, table => [uniqueIndex('chain_outbox_unique_item').on(table.accountId, table.itemId, table.kind), index('chain_outbox_pending').on(table.status, table.updatedAt)]);

export const nftEntitlements = sqliteTable('nft_entitlements', {
  assetKey: text('asset_key').primaryKey(), collection: text('collection').notNull(), tokenId: integer('token_id').notNull(),
  accountId: text('account_id').references(() => accounts.id), itemId: text('item_id'), owner: text('owner').notNull(),
  templateId: text('template_id').notNull(), rewardId: text('reward_id').notNull(), version: integer('version').notNull().default(0),
  verifiedHeight: integer('verified_height').notNull(), createdAt: integer('created_at').notNull(), updatedAt: integer('updated_at').notNull(),
}, table => [uniqueIndex('nft_entitlements_token').on(table.collection, table.tokenId), index('nft_entitlements_account').on(table.accountId)]);

export const marketIntents = sqliteTable('market_intents', {
  id: text('id').primaryKey(), accountId: text('account_id').notNull().references(() => accounts.id),
  listingId: text('listing_id').notNull(), operation: text('operation').notNull(), request: text('request').notNull(), review: text('review').notNull(),
  status: text('status').notNull(), signedRequest: text('signed_request'), txId: text('tx_id'),
  lastError: text('last_error'), attempts: integer('attempts').notNull().default(0), lease: text('lease'), leaseUntil: integer('lease_until'),
  expiresAt: integer('expires_at').notNull(), createdAt: integer('created_at').notNull(), updatedAt: integer('updated_at').notNull(),
}, table => [index('market_intents_account').on(table.accountId, table.createdAt), index('market_intents_listing').on(table.listingId), uniqueIndex('market_intents_tx').on(table.txId)]);
