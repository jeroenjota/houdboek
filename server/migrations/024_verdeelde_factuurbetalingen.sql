-- Maak vooraf een back-up en voer deze migratie eenmalig uit na migratie 023.
CREATE TABLE bank_factuurverdelingen (
  banktransactie_id BIGINT UNSIGNED NOT NULL,
  journaalpost_id BIGINT UNSIGNED NOT NULL,
  tegenregel_nummer SMALLINT UNSIGNED NOT NULL,
  oorspronkelijke_rekening_id BIGINT UNSIGNED NOT NULL,
  oorspronkelijke_externe_id BIGINT UNSIGNED NULL,
  oorspronkelijk_credit DECIMAL(15,2) NOT NULL,
  debiteurenrekening_id BIGINT UNSIGNED NOT NULL,
  externe_id BIGINT UNSIGNED NOT NULL,
  factuurtotaal DECIMAL(15,2) NOT NULL,
  verschil DECIMAL(15,2) NOT NULL DEFAULT 0,
  verschil_regelnummer SMALLINT UNSIGNED NULL,
  PRIMARY KEY (banktransactie_id),
  CONSTRAINT fk_verdeling_bank FOREIGN KEY (banktransactie_id) REFERENCES banktransacties(id),
  CONSTRAINT fk_verdeling_journaalpost FOREIGN KEY (journaalpost_id) REFERENCES journaalposten(id),
  CONSTRAINT fk_verdeling_oorspronkelijke_rekening FOREIGN KEY (oorspronkelijke_rekening_id) REFERENCES grootboekrekeningen(id),
  CONSTRAINT fk_verdeling_oorspronkelijke_externe FOREIGN KEY (oorspronkelijke_externe_id) REFERENCES externen(id),
  CONSTRAINT fk_verdeling_debiteurenrekening FOREIGN KEY (debiteurenrekening_id) REFERENCES grootboekrekeningen(id),
  CONSTRAINT fk_verdeling_externe FOREIGN KEY (externe_id) REFERENCES externen(id)
);

CREATE TABLE bank_factuurverdeling_facturen (
  banktransactie_id BIGINT UNSIGNED NOT NULL,
  factuur_id BIGINT UNSIGNED NOT NULL,
  status_vooraf VARCHAR(20) NOT NULL,
  bedrag DECIMAL(15,2) NOT NULL,
  PRIMARY KEY (banktransactie_id, factuur_id),
  UNIQUE KEY uq_verdeelde_factuur (factuur_id),
  CONSTRAINT fk_verdelingsregel_bank FOREIGN KEY (banktransactie_id)
    REFERENCES bank_factuurverdelingen(banktransactie_id),
  CONSTRAINT fk_verdelingsregel_factuur FOREIGN KEY (factuur_id) REFERENCES facturen(id)
);
