-- Voer deze migratie eenmalig uit op de bestaande MariaDB-database.
-- Maak vooraf een back-up.

CREATE TABLE IF NOT EXISTS boekhoudinstellingen (
  id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  voorbelasting_rekening_id BIGINT UNSIGNED NULL,
  af_te_dragen_rekening_id BIGINT UNSIGNED NULL,
  verkooprekening_ids LONGTEXT NOT NULL,
  geconfigureerd TINYINT(1) NOT NULL DEFAULT 0,
  aangepast TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP
);

INSERT INTO boekhoudinstellingen (id, verkooprekening_ids)
VALUES (1, '[]')
ON DUPLICATE KEY UPDATE id = VALUES(id);
