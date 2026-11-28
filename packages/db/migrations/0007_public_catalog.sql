-- Public catalog visibility & category columns for StreamDock.
ALTER TABLE `assets` ADD COLUMN `visibility` VARCHAR(16) NOT NULL DEFAULT 'public' AFTER `status`;
-- >statement-breakpoint
ALTER TABLE `assets` ADD COLUMN `category` VARCHAR(64) NULL AFTER `visibility`;
-- >statement-breakpoint
SET @exists := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'assets' AND INDEX_NAME = 'idx_assets_public_catalog'
);
-- >statement-breakpoint
SET @stmt := IF(@exists = 0,
  'ALTER TABLE `assets` ADD INDEX `idx_assets_public_catalog` (`status`, `visibility`, `created_at`)',
  'DO 0');
-- >statement-breakpoint
PREPARE add_index FROM @stmt;
-- >statement-breakpoint
EXECUTE add_index;
-- >statement-breakpoint
DEALLOCATE PREPARE add_index;
