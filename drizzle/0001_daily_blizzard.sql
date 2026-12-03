CREATE TABLE `market_intents` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`listing_id` text NOT NULL,
	`operation` text NOT NULL,
	`request` text NOT NULL,
	`review` text NOT NULL,
	`status` text NOT NULL,
	`signed_request` text,
	`tx_id` text,
	`last_error` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`lease` text,
	`lease_until` integer,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `market_intents_account` ON `market_intents` (`account_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `market_intents_listing` ON `market_intents` (`listing_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `market_intents_tx` ON `market_intents` (`tx_id`);--> statement-breakpoint
CREATE TABLE `nft_entitlements` (
	`asset_key` text PRIMARY KEY NOT NULL,
	`collection` text NOT NULL,
	`token_id` integer NOT NULL,
	`account_id` text,
	`item_id` text,
	`owner` text NOT NULL,
	`template_id` text NOT NULL,
	`reward_id` text NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`verified_height` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `nft_entitlements_token` ON `nft_entitlements` (`collection`,`token_id`);--> statement-breakpoint
CREATE INDEX `nft_entitlements_account` ON `nft_entitlements` (`account_id`);