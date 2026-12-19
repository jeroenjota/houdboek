-- Voer deze migratie eenmalig uit op de bestaande MariaDB-database.
-- Een bestaande betaaltermijn blijft behouden.
ALTER TABLE boekhoudinstellingen
  ADD COLUMN IF NOT EXISTS betaaltermijn SMALLINT UNSIGNED NULL DEFAULT 30;
