ALTER TABLE `bookings` ADD `customer_name` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `bookings` ADD `customer_email` text DEFAULT '' NOT NULL;--> statement-breakpoint
-- bookings made before this: the best record of who booked is the customer row as it stands
UPDATE `bookings` SET
  `customer_name` = (SELECT `name` FROM `customers` WHERE `customers`.`id` = `bookings`.`customer_id`),
  `customer_email` = (SELECT `email` FROM `customers` WHERE `customers`.`id` = `bookings`.`customer_id`);
