-- Voer deze migratie eenmalig uit na het maken van een back-up.
ALTER TABLE journaalposten
  ADD COLUMN boekcode CHAR(3) NULL,
  ADD COLUMN regelnummer INT UNSIGNED NULL;

ALTER TABLE banktransacties
  ADD COLUMN boekcode CHAR(3) NULL,
  ADD COLUMN regelnummer INT UNSIGNED NULL;

CREATE TABLE bank_boeknummer_reeksen (
  boekjaar SMALLINT UNSIGNED NOT NULL,
  boekmaand TINYINT UNSIGNED NOT NULL,
  laatste_regelnummer INT UNSIGNED NOT NULL,
  PRIMARY KEY (boekjaar, boekmaand)
);

UPDATE banktransacties AS bank
JOIN (
  SELECT
    id,
    CONCAT('B', LPAD(MONTH(boekdatum), 2, '0')) AS boekcode,
    ROW_NUMBER() OVER (
      PARTITION BY YEAR(boekdatum), MONTH(boekdatum)
      ORDER BY boekdatum, id
    ) AS regelnummer
  FROM banktransacties
  WHERE status = 'geboekt'
) AS genummerd ON genummerd.id = bank.id
SET bank.boekcode = genummerd.boekcode,
    bank.regelnummer = genummerd.regelnummer
WHERE bank.boekcode IS NULL OR bank.regelnummer IS NULL;

UPDATE journaalposten AS journaal
JOIN banktransacties AS bank ON bank.journaalpost_id = journaal.id
SET journaal.boekcode = bank.boekcode,
    journaal.regelnummer = bank.regelnummer
WHERE bank.status = 'geboekt';

INSERT INTO bank_boeknummer_reeksen
  (boekjaar, boekmaand, laatste_regelnummer)
SELECT YEAR(boekdatum), MONTH(boekdatum), MAX(regelnummer)
FROM banktransacties
WHERE status = 'geboekt'
GROUP BY YEAR(boekdatum), MONTH(boekdatum)
ON DUPLICATE KEY UPDATE
  laatste_regelnummer = GREATEST(
    laatste_regelnummer,
    VALUES(laatste_regelnummer)
  );
