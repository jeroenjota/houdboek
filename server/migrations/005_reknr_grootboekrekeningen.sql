-- Voeg een apart, bewerkbaar rekeningnummer toe voor de volgorde in overzichten.

ALTER TABLE grootboekrekeningen
  ADD COLUMN reknr VARCHAR(8) NULL;

UPDATE grootboekrekeningen gr
JOIN (
  SELECT
    id,
    LPAD(
      CASE rekeninggroep
        WHEN 'Vaste activa' THEN 100
        WHEN 'Activa' THEN 1000
        WHEN 'Passiva' THEN 2000
        WHEN 'Kosten' THEN 4000
        ELSE 8000
      END + ROW_NUMBER() OVER (
        PARTITION BY rekeninggroep
        ORDER BY rekeningcode
      ) - 1,
      4,
      '0'
    ) AS reknr
  FROM (
    SELECT
      id,
      rekeningcode,
      CASE
        WHEN rekeningcode IN ('MACO', 'MADI', 'MAIN', 'V70') THEN 'Vaste activa'
        ELSE groep
      END AS rekeninggroep
    FROM grootboekrekeningen
  ) rekeningen
) nummers ON nummers.id = gr.id
SET gr.reknr = nummers.reknr;

ALTER TABLE grootboekrekeningen
  MODIFY reknr VARCHAR(8) NOT NULL;
