-- Maak vooraf een back-up en voer deze migratie eenmalig uit na migratie 011.
ALTER TABLE boekhoudinstellingen
  ADD COLUMN boekjaar SMALLINT UNSIGNED NULL,
  ADD COLUMN start_factuurnummer INT UNSIGNED NOT NULL DEFAULT 1;

UPDATE boekhoudinstellingen
SET boekjaar = YEAR(CURRENT_DATE)
WHERE boekjaar IS NULL;

ALTER TABLE boekhoudinstellingen
  MODIFY COLUMN boekjaar SMALLINT UNSIGNED NOT NULL;
