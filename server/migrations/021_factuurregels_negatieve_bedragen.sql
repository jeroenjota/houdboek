-- Maak vooraf een back-up. Factuurregels mogen negatieve bedragen bevatten
-- voor creditnota's en correcties.
ALTER TABLE factuurregels
  DROP CONSTRAINT IF EXISTS chk_invoice_lines_amounts;
