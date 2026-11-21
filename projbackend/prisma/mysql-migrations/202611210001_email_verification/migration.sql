ALTER TABLE `User` ADD COLUMN `emailVerified` BOOLEAN NOT NULL DEFAULT false, ADD COLUMN `verificationTokenHash` VARCHAR(64) NULL, ADD COLUMN `verificationExpiresAt` DATETIME(3) NULL;
CREATE UNIQUE INDEX `User_verificationTokenHash_key` ON `User`(`verificationTokenHash`);
-- Preserve local demo account access only; these addresses cannot receive email.
UPDATE `User` SET `emailVerified` = true WHERE `email` IN ('admin@folio.local', 'steward@folio.local', 'reception@folio.local', 'housekeeping@folio.local', 'finance@folio.local');
