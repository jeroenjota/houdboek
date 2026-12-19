-- Maak vooraf een back-up en voer deze migratie eenmalig uit.
ALTER TABLE journaalposten
  ADD COLUMN referentie VARCHAR(255) NULL;
