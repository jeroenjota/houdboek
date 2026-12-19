-- Voer deze migratie eenmalig uit na het maken van een back-up.
CREATE TABLE banktransacties (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  rekening_iban VARCHAR(34) NOT NULL,
  bank_referentie VARCHAR(255) NOT NULL,
  boekdatum DATE NOT NULL,
  bedrag DECIMAL(15, 2) NOT NULL,
  valuta CHAR(3) NOT NULL,
  tegenpartij VARCHAR(255) NOT NULL,
  omschrijving TEXT NOT NULL,
  status ENUM('nieuw', 'geboekt') NOT NULL DEFAULT 'nieuw',
  journaalpost_id BIGINT UNSIGNED NULL,
  grootboekrekening_code VARCHAR(32) NULL,
  aangemaakt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  aangepast DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_banktransacties_referentie (rekening_iban, bank_referentie),
  UNIQUE KEY uq_banktransacties_journaalpost (journaalpost_id),
  KEY idx_banktransacties_status_datum (status, boekdatum)
);
