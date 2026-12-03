CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`platform_id` text NOT NULL,
	`name` text NOT NULL,
	`state` text NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`current_room` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `accounts_platform_id_unique` ON `accounts` (`platform_id`);--> statement-breakpoint
CREATE TABLE `chain_outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`item_id` text NOT NULL,
	`kind` text NOT NULL,
	`payload` text NOT NULL,
	`status` text NOT NULL,
	`tx_id` text,
	`signed_request` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`last_error` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `chain_outbox_unique_item` ON `chain_outbox` (`account_id`,`item_id`,`kind`);--> statement-breakpoint
CREATE INDEX `chain_outbox_pending` ON `chain_outbox` (`status`,`updated_at`);--> statement-breakpoint
CREATE TABLE `commands` (
	`account_id` text NOT NULL,
	`request_id` text NOT NULL,
	`fingerprint` text NOT NULL,
	`response` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`account_id`, `request_id`),
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `mutation_guards` (
	`id` text PRIMARY KEY NOT NULL,
	`ok` integer NOT NULL,
	CONSTRAINT "mutation_guard_matches" CHECK("mutation_guards"."ok" = 1)
);
--> statement-breakpoint
CREATE TABLE `rate_limits` (
	`id` text PRIMARY KEY NOT NULL,
	`window_start` integer NOT NULL,
	`count` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `reward_receipts` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`room_code` text NOT NULL,
	`kind` text NOT NULL,
	`payload` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `reward_receipts_account` ON `reward_receipts` (`account_id`);--> statement-breakpoint
CREATE TABLE `room_members` (
	`code` text NOT NULL,
	`account_id` text NOT NULL,
	`joined_at` integer NOT NULL,
	`left_at` integer,
	PRIMARY KEY(`code`, `account_id`),
	FOREIGN KEY (`code`) REFERENCES `rooms`(`code`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `room_members_account` ON `room_members` (`account_id`);--> statement-breakpoint
CREATE TABLE `rooms` (
	`code` text PRIMARY KEY NOT NULL,
	`state` text NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `wallet_challenges` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`address` text NOT NULL,
	`message` text NOT NULL,
	`nonce` text NOT NULL,
	`expires_at` integer NOT NULL,
	`consumed_at` integer,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `wallet_challenges_nonce_unique` ON `wallet_challenges` (`nonce`);--> statement-breakpoint
CREATE INDEX `wallet_challenges_account` ON `wallet_challenges` (`account_id`);--> statement-breakpoint
CREATE TABLE `wallet_links` (
	`account_id` text PRIMARY KEY NOT NULL,
	`address` text NOT NULL,
	`public_key` text NOT NULL,
	`chain_id` text NOT NULL,
	`linked_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `wallet_links_address_unique` ON `wallet_links` (`address`);
--> statement-breakpoint
-- Append this invariant to the initial generated migration before its first application.
-- A chain job is a permanent encumbrance in this release, including uncertain/failed jobs.
CREATE TRIGGER account_chain_item_guard
BEFORE UPDATE OF state ON accounts
WHEN EXISTS (
  SELECT 1 FROM chain_outbox AS job
  WHERE job.account_id = OLD.id
    AND job.kind = 'item'
    AND NOT EXISTS (
      SELECT 1 FROM json_each(NEW.state, '$.inventory') AS item
      WHERE json_extract(item.value, '$.id') = job.item_id
    )
)
BEGIN
  SELECT RAISE(ABORT, 'item encumbered by chain settlement');
END;
