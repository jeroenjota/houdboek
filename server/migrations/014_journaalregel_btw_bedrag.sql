-- Maak vooraf een back-up en voer deze migratie eenmalig uit.
ALTER TABLE journaalregels
  ADD COLUMN btw_bedrag DECIMAL(15,2) NULL;
