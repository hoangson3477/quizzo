CREATE TABLE `rooms` (
  `pin` text PRIMARY KEY NOT NULL,
  `version` integer DEFAULT 0 NOT NULL,
  `expires_at` integer NOT NULL,
  `payload` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `rooms_expiry_idx` ON `rooms` (`expires_at`);
