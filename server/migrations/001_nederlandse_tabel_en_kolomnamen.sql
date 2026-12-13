-- Voer deze migratie eenmalig uit op de bestaande MariaDB-database.
-- Maak vooraf een back-up. De tabelnamen en de meeste kolommen zijn al vertaald.

ALTER TABLE externen
  RENAME COLUMN contact TO contactpersoon,
  RENAME COLUMN ext_type TO relatietype,
  RENAME COLUMN email TO emailadres;

ALTER TABLE grootboekrekeningen
  DROP CONSTRAINT IF EXISTS chk_ledger_accounts_code,
  RENAME COLUMN created_at TO aangemaakt,
  RENAME COLUMN updated_at TO aangepast,
  MODIFY categorie VARCHAR(32) NOT NULL;

UPDATE grootboekrekeningen
SET categorie = CASE
  WHEN categorie IN ('asset', 'liability', 'equity', 'BALANS') THEN 'BALANS'
  ELSE 'W&V'
END;

ALTER TABLE grootboekrekeningen
  MODIFY categorie ENUM('BALANS', 'W&V') NOT NULL;

ALTER TABLE facturen
  RENAME COLUMN journal_entry_id TO journaalpost_id,
  RENAME COLUMN created_at TO aangemaakt,
  RENAME COLUMN updated_at TO aangepast;

ALTER TABLE journaalposten
  RENAME COLUMN created_at TO aangemaakt,
  RENAME COLUMN updated_at TO aangepast;
