-- Eenmalig uitvoeren: alle bestaande btw-afsluitingen gelden als al ingediend.
CREATE TABLE btw_aangiften (
  boeknummer VARCHAR(20) NOT NULL PRIMARY KEY,
  ingediend_op TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO btw_aangiften (boeknummer)
SELECT boeknummer FROM journaalposten WHERE boeknummer REGEXP '^BTW-Q[1-4]-[0-9]{4}$';
