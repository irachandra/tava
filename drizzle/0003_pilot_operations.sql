CREATE TABLE `incident_updates` (
	`id` text PRIMARY KEY NOT NULL,
	`incident_id` text NOT NULL,
	`booking_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`actor_name` text NOT NULL,
	`kind` text NOT NULL,
	`message` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`incident_id`) REFERENCES `incidents`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `incident_updates_incident` ON `incident_updates` (`incident_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `notification_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`notification_id` text NOT NULL,
	`channel` text DEFAULT 'email' NOT NULL,
	`status` text DEFAULT 'disabled' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` text NOT NULL,
	`lease_token` text,
	`lease_until` text,
	`last_error` text,
	`provider_id` text,
	`sent_at` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`notification_id`) REFERENCES `notifications`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_deliveries_channel` ON `notification_deliveries` (`notification_id`,`channel`);--> statement-breakpoint
CREATE INDEX `notification_deliveries_due` ON `notification_deliveries` (`status`,`next_attempt_at`);--> statement-breakpoint
CREATE TABLE `notification_preferences` (
	`user_id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`email_enabled` integer DEFAULT 0 NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`booking_id` text NOT NULL,
	`event_id` text,
	`slot_id` text,
	`source_key` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`created_at` text NOT NULL,
	`read_at` text,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`slot_id`) REFERENCES `slots`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_user_source` ON `notifications` (`user_id`,`source_key`);--> statement-breakpoint
CREATE INDEX `notifications_user_created` ON `notifications` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `request_failures` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`route` text NOT NULL,
	`method` text NOT NULL,
	`status` integer NOT NULL,
	`category` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `request_failures_user_date` ON `request_failures` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `request_limits` (
	`key` text PRIMARY KEY NOT NULL,
	`count` integer NOT NULL,
	`expires_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `request_limits_expiry` ON `request_limits` (`expires_at`);--> statement-breakpoint
ALTER TABLE `incidents` ADD `support_state` text DEFAULT 'open' NOT NULL;--> statement-breakpoint
ALTER TABLE `incidents` ADD `priority` text DEFAULT 'normal' NOT NULL;--> statement-breakpoint
ALTER TABLE `incidents` ADD `owner_id` text;--> statement-breakpoint
ALTER TABLE `incidents` ADD `owner_name` text;--> statement-breakpoint
ALTER TABLE `incidents` ADD `resolution_note` text;--> statement-breakpoint
ALTER TABLE `incidents` ADD `updated_at` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `incidents` ADD `version` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE incidents SET support_state=CASE WHEN status='open' THEN 'open' ELSE 'resolved' END,updated_at=COALESCE(resolved_at,created_at);
--> statement-breakpoint
CREATE TRIGGER notification_delivery_insert AFTER INSERT ON notifications BEGIN
 INSERT OR IGNORE INTO notification_deliveries(id,notification_id,channel,status,next_attempt_at,updated_at)
 SELECT lower(hex(randomblob(16))),NEW.id,'email',CASE WHEN p.email_enabled=1 THEN 'pending' ELSE 'disabled' END,NEW.created_at,NEW.created_at
 FROM (SELECT 1) LEFT JOIN notification_preferences p ON p.user_id=NEW.user_id;
END;
--> statement-breakpoint
CREATE TRIGGER event_notification_insert AFTER INSERT ON events
WHEN NEW.kind IN ('booked','cancelled','rescheduled','assigned','callout','en_route','in_progress','completed','issue_opened','issue_resolved','issue_reopened','support_claimed','support_review','support_priority','support_note') BEGIN
 INSERT OR IGNORE INTO notifications(id,user_id,booking_id,event_id,slot_id,source_key,kind,title,body,created_at)
 SELECT lower(hex(randomblob(16))),recipient,NEW.booking_id,NEW.id,NULL,'event:'||NEW.id,NEW.kind,
 CASE NEW.kind WHEN 'booked' THEN 'Booking confirmed' WHEN 'cancelled' THEN 'Visit cancelled' WHEN 'rescheduled' THEN 'Visit rescheduled' WHEN 'assigned' THEN 'Cleaner assignment updated' WHEN 'callout' THEN 'Replacement needed' WHEN 'en_route' THEN 'Cleaner on the way' WHEN 'in_progress' THEN 'Cleaning started' WHEN 'completed' THEN 'Cleaning completed' WHEN 'issue_opened' THEN 'Service review requested' WHEN 'issue_resolved' THEN 'Service issue resolved' WHEN 'issue_reopened' THEN 'Service issue reopened' ELSE 'Service issue updated' END,
 'Open the visit in Tidy for the latest details.',NEW.created_at
 FROM (SELECT b.customer_id AS recipient FROM bookings b WHERE b.id=NEW.booking_id UNION SELECT c.owner_id AS recipient FROM companies c JOIN bookings b ON b.company_id=c.id WHERE b.id=NEW.booking_id);
END;
