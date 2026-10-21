-- Custom SQL migration file, put your code below! --
CREATE UNIQUE INDEX one_active_booking_per_slot ON bookings(slot_id)
WHERE status IN ('confirmed','en_route','in_progress');
--> statement-breakpoint
CREATE TRIGGER slot_insert_guard BEFORE INSERT ON slots WHEN NEW.active=1 BEGIN
 SELECT CASE WHEN NEW.start<0 OR NEW.end>1440 OR NEW.end<=NEW.start OR NOT EXISTS(SELECT 1 FROM team WHERE id=NEW.team_id AND company_id=NEW.company_id AND active=1) THEN RAISE(ABORT,'invalid_slot') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM slots WHERE team_id=NEW.team_id AND date=NEW.date AND active=1 AND start<NEW.end AND end>NEW.start) THEN RAISE(ABORT,'slot_overlap') END;
END;
--> statement-breakpoint
CREATE TRIGGER slot_update_guard BEFORE UPDATE ON slots BEGIN
 SELECT CASE WHEN NEW.active=0 AND EXISTS(SELECT 1 FROM bookings WHERE slot_id=OLD.id AND status IN ('confirmed','en_route','in_progress')) THEN RAISE(ABORT,'slot_unavailable') END;
 SELECT CASE WHEN NEW.active=1 AND EXISTS(SELECT 1 FROM slots WHERE id!=NEW.id AND team_id=NEW.team_id AND date=NEW.date AND active=1 AND start<NEW.end AND end>NEW.start) THEN RAISE(ABORT,'slot_overlap') END;
END;
--> statement-breakpoint
CREATE TRIGGER booking_insert_guard BEFORE INSERT ON bookings BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM slots s JOIN team t ON t.id=s.team_id AND t.company_id=s.company_id WHERE s.id=NEW.slot_id AND s.company_id=NEW.company_id AND s.active=1 AND t.active=1 AND s.end-s.start>=NEW.minutes) THEN RAISE(ABORT,'slot_unavailable') END;
END;
--> statement-breakpoint
CREATE TRIGGER booking_update_guard BEFORE UPDATE ON bookings WHEN NEW.status IN ('confirmed','en_route','in_progress') BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM slots s JOIN team t ON t.id=s.team_id AND t.company_id=s.company_id WHERE s.id=NEW.slot_id AND s.company_id=NEW.company_id AND s.active=1 AND t.active=1 AND s.end-s.start>=NEW.minutes) THEN RAISE(ABORT,'slot_unavailable') END;
END;
--> statement-breakpoint
CREATE TRIGGER team_deactivate_guard BEFORE UPDATE ON team WHEN NEW.active=0 BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM bookings b JOIN slots s ON s.id=b.slot_id WHERE s.team_id=NEW.id AND b.status IN ('confirmed','en_route','in_progress')) THEN RAISE(ABORT,'slot_unavailable') END;
END;
