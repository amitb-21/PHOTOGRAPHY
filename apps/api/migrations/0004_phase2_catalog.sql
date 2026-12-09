CREATE TABLE `addons` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`pricing_type` text NOT NULL,
	`unit_price` integer NOT NULL,
	`visible` integer DEFAULT 1 NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `booking_days` (
	`id` text PRIMARY KEY NOT NULL,
	`booking_id` text NOT NULL,
	`date` text NOT NULL,
	`event_labels` text DEFAULT '[]' NOT NULL,
	`hours` integer NOT NULL,
	`tier_id` text NOT NULL,
	`team_id` text,
	`state` text DEFAULT 'held' NOT NULL,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tier_id`) REFERENCES `tiers`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `booking_days_booking_date` ON `booking_days` (`booking_id`,`date`);--> statement-breakpoint
CREATE INDEX `booking_days_slot_idx` ON `booking_days` (`date`,`tier_id`,`state`);--> statement-breakpoint
CREATE TABLE `bookings` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`customer_id` text NOT NULL,
	`package_id` text NOT NULL,
	`package_price` integer NOT NULL,
	`price_version` integer NOT NULL,
	`status` text DEFAULT 'pending_payment' NOT NULL,
	`estimate_total` integer NOT NULL,
	`final_total` integer,
	`advance_due` integer NOT NULL,
	`payment_method` text,
	`hold_expires_at` text,
	`refund_policy_snapshot` text,
	`status_before_cancel_request` text,
	`cancel_reason` text,
	`cancel_requested_at` text,
	`cancelled_at` text,
	`notes` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`package_id`) REFERENCES `packages`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bookings_code_unique` ON `bookings` (`code`);--> statement-breakpoint
CREATE INDEX `bookings_status_hold_idx` ON `bookings` (`status`,`hold_expires_at`);--> statement-breakpoint
CREATE TABLE `capacity_guard` (
	`ok` integer NOT NULL,
	CONSTRAINT "capacity_guard_ok" CHECK(ok = 1)
);
--> statement-breakpoint
CREATE TABLE `customers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`phone` text NOT NULL,
	`email` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `date_blocks` (
	`id` text PRIMARY KEY NOT NULL,
	`tier_id` text NOT NULL,
	`date` text NOT NULL,
	`reason` text DEFAULT '' NOT NULL,
	FOREIGN KEY (`tier_id`) REFERENCES `tiers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `date_blocks_unique` ON `date_blocks` (`tier_id`,`date`);--> statement-breakpoint
CREATE TABLE `package_addons` (
	`package_id` text NOT NULL,
	`addon_id` text NOT NULL,
	PRIMARY KEY(`package_id`, `addon_id`),
	FOREIGN KEY (`package_id`) REFERENCES `packages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`addon_id`) REFERENCES `addons`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `packages` (
	`id` text PRIMARY KEY NOT NULL,
	`category_id` text NOT NULL,
	`tier_id` text NOT NULL,
	`name` text NOT NULL,
	`base_price` integer NOT NULL,
	`extra_day_price` integer DEFAULT 0 NOT NULL,
	`extra_hour_price` integer DEFAULT 0 NOT NULL,
	`included_hours` integer NOT NULL,
	`inclusions` text DEFAULT '[]' NOT NULL,
	`advance_mode_override` text,
	`advance_value_override` integer,
	`visible` integer DEFAULT 1 NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`tier_id`) REFERENCES `tiers`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `packages_category_idx` ON `packages` (`category_id`,`visible`,`sort_order`);--> statement-breakpoint
CREATE TABLE `teams` (
	`id` text PRIMARY KEY NOT NULL,
	`tier_id` text NOT NULL,
	`name` text NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`tier_id`) REFERENCES `tiers`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `teams_tier_idx` ON `teams` (`tier_id`,`active`);--> statement-breakpoint
CREATE TABLE `tiers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE `settings` ADD `min_lead_days` integer DEFAULT 7 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `max_horizon_months` integer DEFAULT 18 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `travel_zones` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `price_version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `advance_mode` text DEFAULT 'percent' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `advance_value` integer DEFAULT 25 NOT NULL;