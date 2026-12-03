CREATE TABLE `service_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`payload` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`booking_id` text,
	`version` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `service_requests_company_status` ON `service_requests` (`company_id`,`status`,`created_at`);--> statement-breakpoint
ALTER TABLE `team` ADD `services` text DEFAULT '["standard","deep","turnover"]' NOT NULL;
--> statement-breakpoint
CREATE TRIGGER booking_skill_insert_guard BEFORE INSERT ON bookings BEGIN
 SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM slots s JOIN team t ON t.id=s.team_id AND t.company_id=s.company_id,
  json_each(t.services) capability
  WHERE s.id=NEW.slot_id AND capability.value=json_extract(NEW.snapshot,'$.service')
 ) THEN RAISE(ABORT,'skill_unavailable') END;
END;
--> statement-breakpoint
CREATE TRIGGER booking_skill_update_guard BEFORE UPDATE ON bookings WHEN NEW.status IN ('confirmed','en_route','in_progress') BEGIN
 SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM slots s JOIN team t ON t.id=s.team_id AND t.company_id=s.company_id,
  json_each(t.services) capability
  WHERE s.id=NEW.slot_id AND capability.value=json_extract(NEW.snapshot,'$.service')
 ) THEN RAISE(ABORT,'skill_unavailable') END;
END;
--> statement-breakpoint
CREATE TRIGGER team_skill_update_guard BEFORE UPDATE OF services ON team BEGIN
 SELECT CASE WHEN EXISTS (
  SELECT 1 FROM bookings b JOIN slots s ON s.id=b.slot_id
  WHERE s.team_id=NEW.id AND b.status IN ('confirmed','en_route','in_progress')
  AND NOT EXISTS(SELECT 1 FROM json_each(NEW.services) WHERE value=json_extract(b.snapshot,'$.service'))
 ) THEN RAISE(ABORT,'skill_unavailable') END;
END;
--> statement-breakpoint
-- Managed contacts are not accounts and must not accumulate phantom inbox/mail.
CREATE TRIGGER managed_notification_guard BEFORE INSERT ON notifications
WHEN NEW.user_id LIKE 'managed:%' BEGIN
 SELECT RAISE(IGNORE);
END;
