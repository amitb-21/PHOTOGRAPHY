ALTER TABLE `photos` ADD `status` text DEFAULT 'ready' NOT NULL;--> statement-breakpoint
CREATE INDEX `photos_status_idx` ON `photos` (`status`,`created_at`);