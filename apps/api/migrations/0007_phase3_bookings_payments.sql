CREATE TABLE `booking_addons` (
	`id` text PRIMARY KEY NOT NULL,
	`booking_id` text NOT NULL,
	`addon_id` text,
	`name` text NOT NULL,
	`qty` integer NOT NULL,
	`unit_price` integer NOT NULL,
	`line_total` integer NOT NULL,
	`travel_zone` text,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`addon_id`) REFERENCES `addons`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `booking_addons_booking_idx` ON `booking_addons` (`booking_id`);--> statement-breakpoint
CREATE TABLE `booking_changes` (
	`id` text PRIMARY KEY NOT NULL,
	`booking_id` text NOT NULL,
	`kind` text NOT NULL,
	`admin_id` text,
	`before` text NOT NULL,
	`after` text NOT NULL,
	`reason` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`admin_id`) REFERENCES `admin_users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `booking_changes_booking_idx` ON `booking_changes` (`booking_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `payments` (
	`id` text PRIMARY KEY NOT NULL,
	`booking_id` text NOT NULL,
	`method` text NOT NULL,
	`kind` text NOT NULL,
	`amount` integer NOT NULL,
	`utr` text,
	`screenshot_r2_key` text,
	`status` text DEFAULT 'submitted' NOT NULL,
	`paid_on` text,
	`note` text,
	`verified_at` text,
	`verified_by` text,
	`rejected_reason` text,
	`external_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`verified_by`) REFERENCES `admin_users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `payments_status_idx` ON `payments` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `payments_booking_idx` ON `payments` (`booking_id`);--> statement-breakpoint
CREATE INDEX `payments_utr_idx` ON `payments` (`utr`);--> statement-breakpoint
CREATE TABLE `quote_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`phone` text NOT NULL,
	`email` text NOT NULL,
	`event_type` text NOT NULL,
	`dates` text DEFAULT '[]' NOT NULL,
	`location` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`booking_id` text,
	`ip_hash` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`handled_at` text
);
--> statement-breakpoint
CREATE INDEX `quote_requests_status_idx` ON `quote_requests` (`status`,`created_at`);--> statement-breakpoint
CREATE TABLE `receipts` (
	`id` text PRIMARY KEY NOT NULL,
	`payment_id` text NOT NULL,
	`number` text NOT NULL,
	`type` text NOT NULL,
	`taxable_amount` integer NOT NULL,
	`tax_amount` integer NOT NULL,
	`snapshot` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `receipts_payment_id_unique` ON `receipts` (`payment_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `receipts_number_unique` ON `receipts` (`number`);--> statement-breakpoint
CREATE TABLE `refunds` (
	`id` text PRIMARY KEY NOT NULL,
	`booking_id` text NOT NULL,
	`number` text,
	`suggested_amount` integer NOT NULL,
	`amount` integer NOT NULL,
	`method` text,
	`utr` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`refunded_at` text,
	`note` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `refunds_number_unique` ON `refunds` (`number`);--> statement-breakpoint
CREATE INDEX `refunds_booking_idx` ON `refunds` (`booking_id`);--> statement-breakpoint
CREATE TABLE `reschedule_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`booking_id` text NOT NULL,
	`proposed_days` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`decided_at` text,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `reschedule_requests_status_idx` ON `reschedule_requests` (`status`,`created_at`);--> statement-breakpoint
ALTER TABLE `bookings` ADD `source` text DEFAULT 'public' NOT NULL;--> statement-breakpoint
ALTER TABLE `bookings` ADD `quote_request_id` text REFERENCES quote_requests(id);--> statement-breakpoint
ALTER TABLE `bookings` ADD `advance_mode` text DEFAULT 'percent' NOT NULL;--> statement-breakpoint
ALTER TABLE `bookings` ADD `advance_value` integer DEFAULT 25 NOT NULL;--> statement-breakpoint
ALTER TABLE `bookings` ADD `lines_snapshot` text;--> statement-breakpoint
ALTER TABLE `bookings` ADD `ip_hash` text;--> statement-breakpoint
CREATE INDEX `bookings_ip_status_idx` ON `bookings` (`ip_hash`,`status`);--> statement-breakpoint
ALTER TABLE `settings` ADD `upi_id` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `upi_name` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `bank_account_name` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `bank_account_no` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `ifsc` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `bank_name` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `enabled_methods` text DEFAULT '["upi","bank","cash"]' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `hold_hours` text DEFAULT '{"upi":24,"bank":48,"cash":48,"admin":48}' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `refund_policy` text DEFAULT '[{"minDays":60,"pct":100},{"minDays":30,"pct":50},{"minDays":0,"pct":0}]' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `booking_prefix` text DEFAULT 'AS' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `receipt_prefix` text DEFAULT 'AS' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `refund_prefix` text DEFAULT 'RN' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `receipt_fy` text;--> statement-breakpoint
ALTER TABLE `settings` ADD `next_receipt_no` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `refund_fy` text;--> statement-breakpoint
ALTER TABLE `settings` ADD `next_refund_no` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `gstin` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `gst_rate_bp` integer DEFAULT 1800 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `gst_inclusive` integer DEFAULT 1 NOT NULL;