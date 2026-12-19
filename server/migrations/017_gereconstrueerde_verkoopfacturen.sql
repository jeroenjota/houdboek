-- Maak vooraf een back-up en voer deze migratie eenmalig uit.
-- Gereconstrueerde facturen bevatten vermelde bedragen zonder te veronderstellen
-- dat een btw-specificatie of een bedrag exclusief btw bekend is.
ALTER TABLE facturen
  ADD COLUMN gereconstrueerd TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN betaaldatum DATE NULL,
  MODIFY COLUMN subtotaal DECIMAL(15,2) NULL DEFAULT 0.00,
  MODIFY COLUMN btw_totaal DECIMAL(15,2) NULL DEFAULT 0.00;

ALTER TABLE factuurregels
  ADD COLUMN vermeld_bedrag DECIMAL(15,2) NULL,
  MODIFY COLUMN netto_bedrag DECIMAL(15,2) NULL,
  MODIFY COLUMN btw_percentage DECIMAL(5,2) NULL DEFAULT 0.00,
  MODIFY COLUMN btw_bedrag DECIMAL(15,2) NULL DEFAULT 0.00,
  MODIFY COLUMN stukprijs DECIMAL(15,2) NULL DEFAULT 0.00;
