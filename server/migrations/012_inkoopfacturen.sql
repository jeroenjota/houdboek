-- Maak vooraf een back-up en voer deze migratie eenmalig uit.
CREATE TABLE inkoopfacturen (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  factuurnummer VARCHAR(100) NOT NULL,
  leverancier_id BIGINT UNSIGNED NOT NULL,
  factuurdatum DATE NOT NULL,
  vervaldatum DATE NOT NULL,
  subtotaal DECIMAL(15,2) NOT NULL,
  btw_totaal DECIMAL(15,2) NOT NULL,
  totaal DECIMAL(15,2) NOT NULL,
  journaalpost_id BIGINT UNSIGNED NULL,
  aangemaakt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_inkoopfactuur_leverancier_nummer (leverancier_id, factuurnummer),
  UNIQUE KEY uq_inkoopfactuur_journaalpost (journaalpost_id),
  FOREIGN KEY (leverancier_id) REFERENCES externen(id),
  FOREIGN KEY (journaalpost_id) REFERENCES journaalposten(id)
);

CREATE TABLE inkoopfactuurregels (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  factuur_id BIGINT UNSIGNED NOT NULL,
  regelnummer SMALLINT UNSIGNED NOT NULL,
  omschrijving VARCHAR(255) NOT NULL,
  grootboekrekening_id BIGINT UNSIGNED NOT NULL,
  netto_bedrag DECIMAL(15,2) NOT NULL,
  btw_percentage DECIMAL(5,2) NOT NULL,
  btw_bedrag DECIMAL(15,2) NOT NULL,
  UNIQUE KEY uq_inkoopfactuurregel (factuur_id, regelnummer),
  FOREIGN KEY (factuur_id) REFERENCES inkoopfacturen(id),
  FOREIGN KEY (grootboekrekening_id) REFERENCES grootboekrekeningen(id)
);
