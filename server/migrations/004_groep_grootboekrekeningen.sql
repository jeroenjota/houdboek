-- Voer deze migratie eenmalig uit op de bestaande MariaDB-database.
-- De groep wordt afgeleid van categorie en normale zijde.

ALTER TABLE grootboekrekeningen
  ADD COLUMN groep ENUM('Activa', 'Passiva', 'Kosten', 'Opbrengsten')
    NOT NULL DEFAULT 'Kosten';

UPDATE grootboekrekeningen
SET groep = CASE
  WHEN categorie = 'BALANS' AND normale_zijde = 'debit' THEN 'Activa'
  WHEN categorie = 'BALANS' AND normale_zijde = 'credit' THEN 'Passiva'
  WHEN categorie = 'W&V' AND normale_zijde = 'debit' THEN 'Kosten'
  ELSE 'Opbrengsten'
END;
