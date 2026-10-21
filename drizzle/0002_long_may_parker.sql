CREATE TABLE `properties` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`market` text NOT NULL,
	`address` text NOT NULL,
	`beds` integer NOT NULL,
	`baths` integer NOT NULL,
	`kind` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`checkout` text DEFAULT '11:00' NOT NULL,
	`checkin` text DEFAULT '18:00' NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `properties_user` ON `properties` (`user_id`);--> statement-breakpoint
ALTER TABLE `incidents` ADD `kind` text DEFAULT 'coverage' NOT NULL;