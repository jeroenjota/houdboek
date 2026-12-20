-- Maak vooraf een back-up en voer deze migratie eenmalig uit.
ALTER TABLE banktransacties
  ADD COLUMN verkoopfactuur_id BIGINT UNSIGNED NULL,
  ADD COLUMN inkoopfactuur_id BIGINT UNSIGNED NULL,
  ADD COLUMN verkoopfactuur_status_vooraf VARCHAR(20) NULL,
  ADD UNIQUE KEY uq_banktransacties_verkoopfactuur (verkoopfactuur_id),
  ADD UNIQUE KEY uq_banktransacties_inkoopfactuur (inkoopfactuur_id),
  ADD CONSTRAINT chk_banktransacties_een_factuur
    CHECK (verkoopfactuur_id IS NULL OR inkoopfactuur_id IS NULL),
  ADD CONSTRAINT fk_banktransacties_verkoopfactuur
    FOREIGN KEY (verkoopfactuur_id) REFERENCES facturen(id),
  ADD CONSTRAINT fk_banktransacties_inkoopfactuur
    FOREIGN KEY (inkoopfactuur_id) REFERENCES inkoopfacturen(id);

ALTER TABLE inkoopfacturen
  ADD COLUMN betaaldatum DATE NULL;
