-- Voer deze migratie eenmalig uit op de bestaande MariaDB-database.
-- Maak vooraf een back-up.

CREATE TABLE IF NOT EXISTS bedrijfsgegevens (
  id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  bedrijfsnaam VARCHAR(150) NOT NULL DEFAULT '',
  contactpersoon VARCHAR(150) NULL,
  iban VARCHAR(34) NULL,
  kvk_nummer VARCHAR(20) NULL,
  btw_nummer VARCHAR(30) NULL,
  telefoon VARCHAR(30) NULL,
  emailadres VARCHAR(254) NULL,
  website VARCHAR(255) NULL,
  straat VARCHAR(150) NULL,
  huisnummer VARCHAR(20) NULL,
  postcode VARCHAR(16) NULL,
  plaats VARCHAR(100) NULL,
  land VARCHAR(100) NOT NULL DEFAULT 'Nederland',
  bedrijfslogo MEDIUMTEXT NULL,
  aangepast TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP
);

INSERT INTO bedrijfsgegevens (id, land)
VALUES (1, 'Nederland')
ON DUPLICATE KEY UPDATE id = VALUES(id);
