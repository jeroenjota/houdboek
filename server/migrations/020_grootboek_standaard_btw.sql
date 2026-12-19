-- Maak vooraf een back-up. Bestaande rekeningen krijgen geen standaardtarief.
ALTER TABLE grootboekrekeningen
  ADD COLUMN IF NOT EXISTS standaard_btw_percentage DECIMAL(5,2) NULL DEFAULT NULL;
