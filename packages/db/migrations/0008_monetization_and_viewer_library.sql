-- Paid video monetization columns, real DB ratings (video_votes),
-- account-synced viewer library (viewer_library_items), and purchase entitlements (video_purchases).

ALTER TABLE `assets` ADD COLUMN `price_cents` INT NOT NULL DEFAULT 0 AFTER `category`;
-- >statement-breakpoint
ALTER TABLE `assets` ADD COLUMN `currency` VARCHAR(8) NOT NULL DEFAULT 'usd' AFTER `price_cents`;
-- >statement-breakpoint
ALTER TABLE `assets` ADD COLUMN `tags` JSON NULL AFTER `currency`;
-- >statement-breakpoint

CREATE TABLE IF NOT EXISTS `video_votes` (
  `id` VARCHAR(36) NOT NULL,
  `asset_id` VARCHAR(36) NOT NULL,
  `playback_id` VARCHAR(64) NOT NULL,
  `voter_key` VARCHAR(80) NOT NULL,
  `vote` VARCHAR(16) NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_video_votes_asset_voter` (`asset_id`, `voter_key`),
  KEY `idx_video_votes_playback` (`playback_id`),
  CONSTRAINT `fk_video_votes_asset` FOREIGN KEY (`asset_id`) REFERENCES `assets` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
-- >statement-breakpoint

CREATE TABLE IF NOT EXISTS `viewer_library_items` (
  `id` VARCHAR(36) NOT NULL,
  `user_id` VARCHAR(36) NOT NULL,
  `asset_id` VARCHAR(36) NOT NULL,
  `playback_id` VARCHAR(64) NOT NULL,
  `list_type` VARCHAR(24) NOT NULL,
  `position_sec` INT NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_viewer_library_user_asset_list` (`user_id`, `asset_id`, `list_type`),
  KEY `idx_viewer_library_user_list` (`user_id`, `list_type`, `updated_at`),
  CONSTRAINT `fk_viewer_library_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_viewer_library_asset` FOREIGN KEY (`asset_id`) REFERENCES `assets` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
-- >statement-breakpoint

CREATE TABLE IF NOT EXISTS `video_purchases` (
  `id` VARCHAR(36) NOT NULL,
  `user_id` VARCHAR(36) NOT NULL,
  `asset_id` VARCHAR(36) NOT NULL,
  `playback_id` VARCHAR(64) NOT NULL,
  `stripe_checkout_session_id` VARCHAR(255) NULL,
  `amount_cents` INT NOT NULL,
  `currency` VARCHAR(8) NOT NULL DEFAULT 'usd',
  `status` VARCHAR(24) NOT NULL DEFAULT 'paid',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_video_purchases_user_asset` (`user_id`, `asset_id`),
  KEY `idx_video_purchases_checkout` (`stripe_checkout_session_id`),
  CONSTRAINT `fk_video_purchases_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_video_purchases_asset` FOREIGN KEY (`asset_id`) REFERENCES `assets` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
