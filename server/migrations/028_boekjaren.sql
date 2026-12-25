-- Maak vooraf een back-up. Voer deze migratie eenmalig uit na migratie 027.
-- Regels erven het boekjaar van hun bron. Een afboeking hoort bij de datum
-- van de afboekingspost, die in een ander jaar dan de factuur kan liggen.
CREATE TABLE boekjaren (
  jaar SMALLINT UNSIGNED NOT NULL PRIMARY KEY,
  beginstanden_beschikbaar BOOLEAN NOT NULL DEFAULT FALSE,
  CONSTRAINT chk_boekjaren_jaar CHECK (jaar BETWEEN 1000 AND 9999)
);

INSERT INTO boekjaren (jaar)
SELECT boekjaar FROM boekhoudinstellingen
UNION
SELECT YEAR(boekdatum) FROM journaalposten
UNION
SELECT YEAR(boekdatum) FROM banktransacties
UNION
SELECT YEAR(factuurdatum) FROM facturen
UNION
SELECT YEAR(factuurdatum) FROM inkoopfacturen
UNION
SELECT boekjaar FROM bank_boeknummer_reeksen;

-- De bestaande beginstanden zijn alleen zonder aannames toe te wijzen als
-- alle aanwezige gegevens en de instelling tot hetzelfde boekjaar behoren.
UPDATE boekjaren
SET beginstanden_beschikbaar = TRUE
WHERE jaar = (SELECT boekjaar FROM boekhoudinstellingen WHERE id = 1)
  AND (SELECT aantal FROM (SELECT COUNT(*) AS aantal FROM boekjaren) AS telling) = 1;

ALTER TABLE boekhoudinstellingen
  ADD CONSTRAINT fk_boekhoudinstellingen_boekjaar
    FOREIGN KEY (boekjaar) REFERENCES boekjaren(jaar);

ALTER TABLE journaalposten
  ADD COLUMN boekjaar SMALLINT UNSIGNED AS (YEAR(boekdatum)) STORED,
  ADD CONSTRAINT fk_journaalposten_boekjaar
    FOREIGN KEY (boekjaar) REFERENCES boekjaren(jaar);

ALTER TABLE banktransacties
  ADD COLUMN boekjaar SMALLINT UNSIGNED AS (YEAR(boekdatum)) STORED,
  ADD CONSTRAINT fk_banktransacties_boekjaar
    FOREIGN KEY (boekjaar) REFERENCES boekjaren(jaar);

ALTER TABLE facturen
  ADD COLUMN boekjaar SMALLINT UNSIGNED AS (YEAR(factuurdatum)) STORED,
  ADD CONSTRAINT fk_facturen_boekjaar
    FOREIGN KEY (boekjaar) REFERENCES boekjaren(jaar);

ALTER TABLE inkoopfacturen
  ADD COLUMN boekjaar SMALLINT UNSIGNED AS (YEAR(factuurdatum)) STORED,
  ADD CONSTRAINT fk_inkoopfacturen_boekjaar
    FOREIGN KEY (boekjaar) REFERENCES boekjaren(jaar);

ALTER TABLE bank_boeknummer_reeksen
  ADD CONSTRAINT fk_bank_boeknummer_reeksen_boekjaar
    FOREIGN KEY (boekjaar) REFERENCES boekjaren(jaar);
