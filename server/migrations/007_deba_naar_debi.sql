-- Voer deze migratie eenmalig uit op de bestaande MariaDB-database.
-- Maak vooraf een back-up. Boekingsregels blijven via het rekening-ID gekoppeld.

UPDATE grootboekrekeningen
SET rekeningcode = 'DEBI'
WHERE rekeningcode = 'DEBA';
