CREATE TABLE `galleries` (
	`id` text PRIMARY KEY NOT NULL,
	`booking_id` text NOT NULL,
	`pin_enc` text NOT NULL,
	`pin_version` integer DEFAULT 1 NOT NULL,
	`selection_limit` integer,
	`extra_price` integer DEFAULT 0 NOT NULL,
	`downloads` integer DEFAULT 1 NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`submitted_at` text,
	`extra_charged` integer DEFAULT 0 NOT NULL,
	`delivery_url` text DEFAULT '' NOT NULL,
	`delivered_at` text,
	`reminded_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "galleries_numbers" CHECK((selection_limit IS NULL OR selection_limit > 0) AND extra_price >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `galleries_live_booking_idx` ON `galleries` (`booking_id`) WHERE status != 'deleted';--> statement-breakpoint
CREATE TABLE `gallery_photos` (
	`id` text PRIMARY KEY NOT NULL,
	`gallery_id` text NOT NULL,
	`path` text NOT NULL,
	`path_key` text NOT NULL,
	`object_key` text NOT NULL,
	`width` integer DEFAULT 0 NOT NULL,
	`height` integer DEFAULT 0 NOT NULL,
	`bytes` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`gallery_id`) REFERENCES `galleries`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `gallery_photos_path_idx` ON `gallery_photos` (`gallery_id`,`path_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `gallery_photos_object_idx` ON `gallery_photos` (`object_key`);--> statement-breakpoint
CREATE TABLE `selections` (
	`photo_id` text PRIMARY KEY NOT NULL,
	`gallery_id` text NOT NULL,
	`print_size` text DEFAULT '' NOT NULL,
	`quantity` integer DEFAULT 1 NOT NULL,
	`selected_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`photo_id`) REFERENCES `gallery_photos`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`gallery_id`) REFERENCES `galleries`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `selections_gallery_idx` ON `selections` (`gallery_id`);