-- Voer deze migratie eenmalig uit na het maken van een back-up.
ALTER TABLE boekhoudinstellingen
  ADD COLUMN bankrekening_id BIGINT UNSIGNED NULL;

ALTER TABLE externen
  ADD COLUMN rekeningnummer VARCHAR(34) NULL AFTER relatietype;

ALTER TABLE banktransacties
  ADD COLUMN tegenpartij_rekeningnummer VARCHAR(34) NULL,
  ADD COLUMN tegenpartij_externe_id BIGINT UNSIGNED NULL,
  ADD KEY idx_banktransacties_tegenpartij_externe (tegenpartij_externe_id);
