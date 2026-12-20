-- Maak vooraf een back-up en voer deze migratie eenmalig uit.
-- Negatieve factuurregels zijn nodig voor de commissie op de interne afrekening.
ALTER TABLE factuurregels
  DROP CONSTRAINT IF EXISTS chk_invoice_lines_amounts;

CREATE TABLE IF NOT EXISTS platform_commissies (
  externe_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  commissie_percentage DECIMAL(5,2) NOT NULL,
  CONSTRAINT fk_platform_commissies_externe
    FOREIGN KEY (externe_id) REFERENCES externen(id)
);

INSERT IGNORE INTO platform_commissies (externe_id, commissie_percentage)
SELECT id, 25.00
FROM externen
WHERE LOWER(naam) LIKE '%toursbylocals%'
  AND relatietype IN ('klant', 'beide');

CREATE TABLE IF NOT EXISTS platformtourboekingen (
  factuur_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  commissie_percentage DECIMAL(5,2) NOT NULL,
  tourprijs DECIMAL(15,2) NOT NULL,
  marge_inclusief_btw DECIMAL(15,2) NOT NULL,
  omzet_rekening_id BIGINT UNSIGNED NOT NULL,
  marge_journaalpost_id BIGINT UNSIGNED NOT NULL,
  aangemaakt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_platformtour_margepost (marge_journaalpost_id),
  CONSTRAINT fk_platformtour_factuur
    FOREIGN KEY (factuur_id) REFERENCES facturen(id),
  CONSTRAINT fk_platformtour_omzetrekening
    FOREIGN KEY (omzet_rekening_id) REFERENCES grootboekrekeningen(id),
  CONSTRAINT fk_platformtour_margepost
    FOREIGN KEY (marge_journaalpost_id) REFERENCES journaalposten(id)
);

CREATE TABLE IF NOT EXISTS platformtourkosten (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  factuur_id BIGINT UNSIGNED NOT NULL,
  regelnummer INT UNSIGNED NOT NULL,
  omschrijving VARCHAR(255) NOT NULL,
  bedrag_inclusief_btw DECIMAL(15,2) NOT NULL,
  tegenrekening_soort ENUM('crediteur', 'kas', 'bank') NOT NULL,
  tegenrekening_id BIGINT UNSIGNED NOT NULL,
  externe_id BIGINT UNSIGNED NULL,
  banktransactie_id BIGINT UNSIGNED NULL,
  journaalpost_id BIGINT UNSIGNED NOT NULL,
  UNIQUE KEY uq_platformtour_kostenregel (factuur_id, regelnummer),
  UNIQUE KEY uq_platformtour_bankregel (banktransactie_id),
  UNIQUE KEY uq_platformtour_kostenpost (journaalpost_id),
  CONSTRAINT fk_platformtourkosten_factuur
    FOREIGN KEY (factuur_id) REFERENCES platformtourboekingen(factuur_id),
  CONSTRAINT fk_platformtourkosten_rekening
    FOREIGN KEY (tegenrekening_id) REFERENCES grootboekrekeningen(id),
  CONSTRAINT fk_platformtourkosten_externe
    FOREIGN KEY (externe_id) REFERENCES externen(id),
  CONSTRAINT fk_platformtourkosten_bank
    FOREIGN KEY (banktransactie_id) REFERENCES banktransacties(id),
  CONSTRAINT fk_platformtourkosten_post
    FOREIGN KEY (journaalpost_id) REFERENCES journaalposten(id)
);
