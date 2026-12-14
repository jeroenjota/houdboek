-- Voer deze migratie eenmalig uit op de bestaande MariaDB-database.
-- Bestaande grootboekrekeningen krijgen standaard een beginstand van 0.

ALTER TABLE grootboekrekeningen
  ADD COLUMN beginstand DECIMAL(15, 2) NOT NULL DEFAULT 0;
