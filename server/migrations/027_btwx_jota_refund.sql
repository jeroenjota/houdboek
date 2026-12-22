-- Verplaats de BTW-regel van journaalpost B07, volgnummer 48, naar BTWX.
UPDATE journaalregels AS regel
JOIN journaalposten AS post
  ON post.id = regel.journaalpost_id
JOIN grootboekrekeningen AS oude_btw
  ON oude_btw.id = regel.grootboekrekening_id
  AND oude_btw.rekeningcode = 'BTWV'
JOIN grootboekrekeningen AS nieuwe_btw
  ON nieuwe_btw.rekeningcode = 'BTWX'
SET regel.grootboekrekening_id = nieuwe_btw.id
WHERE post.boekdatum = '2026-07-29'
  AND post.boekcode = 'B07'
  AND post.regelnummer = 48
  AND (regel.debet_bedrag = 25.46 OR regel.credit_bedrag = 25.46);
