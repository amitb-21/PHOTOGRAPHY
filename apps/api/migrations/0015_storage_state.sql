CREATE TABLE `storage_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`gallery_bytes` integer DEFAULT 0 NOT NULL,
	`other_bytes` integer DEFAULT 0 NOT NULL,
	`warned_at` text
);
--> statement-breakpoint
INSERT INTO `storage_state` (`id`) VALUES (1);
