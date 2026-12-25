-- Maak vooraf een back-up. Voer deze migratie eenmalig uit na migratie 028.
CREATE TABLE IF NOT EXISTS grootboekrekening_beginstanden (
  boekjaar SMALLINT UNSIGNED NOT NULL,
  grootboekrekening_id BIGINT UNSIGNED NOT NULL,
  bedrag DECIMAL(15,2) NOT NULL DEFAULT 0,
  PRIMARY KEY (boekjaar, grootboekrekening_id),
  CONSTRAINT fk_grootboekrekening_beginstanden_boekjaar
    FOREIGN KEY (boekjaar) REFERENCES boekjaren(jaar),
  CONSTRAINT fk_grootboekrekening_beginstanden_rekening
    FOREIGN KEY (grootboekrekening_id) REFERENCES grootboekrekeningen(id)
);

INSERT INTO grootboekrekening_beginstanden (boekjaar, grootboekrekening_id, bedrag)
SELECT instellingen.boekjaar, rekening.id, rekening.beginstand
FROM boekhoudinstellingen instellingen
CROSS JOIN grootboekrekeningen rekening
WHERE instellingen.id = 1
  AND NOT EXISTS (
    SELECT 1
    FROM grootboekrekening_beginstanden bestaande
    WHERE bestaande.boekjaar = instellingen.boekjaar
      AND bestaande.grootboekrekening_id = rekening.id
  );

ALTER TABLE externe_beginstanden
  ADD COLUMN IF NOT EXISTS boekjaar SMALLINT UNSIGNED NULL FIRST;

UPDATE externe_beginstanden
JOIN boekhoudinstellingen ON boekhoudinstellingen.id = 1
SET externe_beginstanden.boekjaar = boekhoudinstellingen.boekjaar
WHERE externe_beginstanden.boekjaar IS NULL;

ALTER TABLE externe_beginstanden
  MODIFY COLUMN boekjaar SMALLINT UNSIGNED NOT NULL,
  DROP PRIMARY KEY,
  ADD PRIMARY KEY (boekjaar, grootboekrekening_id, externe_id),
  ADD KEY idx_externe_beginstanden_rekening (grootboekrekening_id);

ALTER TABLE externe_beginstanden
  ADD CONSTRAINT fk_externe_beginstanden_boekjaar
    FOREIGN KEY (boekjaar) REFERENCES boekjaren(jaar);
