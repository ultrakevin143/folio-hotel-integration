ALTER TABLE `Charge` ADD CONSTRAINT `charge_amount_nonnegative` CHECK (`amountCentavos` >= 0);
ALTER TABLE `Reservation` ADD CONSTRAINT `reservation_status_allowed` CHECK (`status` IN ('confirmed', 'checked_in', 'checked_out', 'cancelled'));
ALTER TABLE `Housekeeping` ADD CONSTRAINT `housekeeping_status_allowed` CHECK (`status` IN ('clean', 'dirty', 'out_of_service'));
