-- Voer deze migratie eenmalig uit na migratie 024.
CREATE TABLE factuurjournaalafboekingen (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  factuur_id BIGINT UNSIGNED NULL,
  inkoopfactuur_id BIGINT UNSIGNED NULL,
  journaalpost_id BIGINT UNSIGNED NOT NULL,
  journaalregel_nummer SMALLINT UNSIGNED NOT NULL,
  bedrag DECIMAL(15,2) NOT NULL,
  status_vooraf VARCHAR(20) NULL,
  aangemaakt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_factuurjournaalafboeking_factuur
    CHECK (
      (factuur_id IS NOT NULL AND inkoopfactuur_id IS NULL) OR
      (factuur_id IS NULL AND inkoopfactuur_id IS NOT NULL)
    ),
  CONSTRAINT chk_factuurjournaalafboeking_bedrag CHECK (bedrag > 0),
  KEY ix_factuurjournaalafboeking_verkoop (factuur_id),
  KEY ix_factuurjournaalafboeking_inkoop (inkoopfactuur_id),
  KEY ix_factuurjournaalafboeking_regel (journaalpost_id, journaalregel_nummer),
  CONSTRAINT fk_factuurjournaalafboeking_verkoop
    FOREIGN KEY (factuur_id) REFERENCES facturen(id),
  CONSTRAINT fk_factuurjournaalafboeking_inkoop
    FOREIGN KEY (inkoopfactuur_id) REFERENCES inkoopfacturen(id),
  CONSTRAINT fk_factuurjournaalafboeking_journaalpost
    FOREIGN KEY (journaalpost_id) REFERENCES journaalposten(id)
);
