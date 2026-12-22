-- Verplaats bestaande verkoopboekingen en bekende correctieboekingen naar BTWX.
-- Kwartaalafsluitingen en uitgaande bankbetalingen blijven op BTWV.
UPDATE journaalregels AS regel
JOIN journaalposten AS post
  ON post.id = regel.journaalpost_id
JOIN grootboekrekeningen AS oude_btw
  ON oude_btw.id = regel.grootboekrekening_id
  AND oude_btw.rekeningcode = 'BTWV'
JOIN grootboekrekeningen AS nieuwe_btw
  ON nieuwe_btw.rekeningcode = 'BTWX'
SET regel.grootboekrekening_id = nieuwe_btw.id
WHERE (
    (
      TRIM(COALESCE(post.boekcode, '')) NOT IN ('X01', 'X2', 'X3')
      AND NOT EXISTS (
        SELECT 1
        FROM banktransacties AS bank
        WHERE bank.journaalpost_id = regel.journaalpost_id
          AND bank.bedrag < 0
      )
      AND EXISTS (
        SELECT 1
        FROM journaalregels AS omzetregel
        JOIN grootboekrekeningen AS omzetrekening
          ON omzetrekening.id = omzetregel.grootboekrekening_id
        WHERE omzetregel.journaalpost_id = regel.journaalpost_id
          AND omzetrekening.categorie = 'W&V'
          AND omzetrekening.normale_zijde = 'credit'
          AND (omzetregel.debet_bedrag > 0 OR omzetregel.credit_bedrag > 0)
      )
    )
    OR EXISTS (
      SELECT 1
      FROM banktransacties AS refund
      WHERE refund.journaalpost_id = regel.journaalpost_id
        AND refund.boekdatum = '2026-07-29'
        AND refund.bedrag = 25.46
    )
    OR (
      post.boekdatum = '2026-08-21'
      AND TRIM(COALESCE(post.boekcode, '')) = 'C37'
      AND regel.omschrijving LIKE '%Ziggo Zakelijk%'
      AND (regel.debet_bedrag = 1.62 OR regel.credit_bedrag = 1.62)
    )
  );
