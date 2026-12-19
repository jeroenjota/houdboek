-- Maak vooraf een back-up en voer deze migratie eenmalig uit.
CREATE TABLE externe_beginstanden (
  grootboekrekening_id BIGINT UNSIGNED NOT NULL,
  externe_id BIGINT UNSIGNED NOT NULL,
  bedrag DECIMAL(15,2) NOT NULL,
  PRIMARY KEY (grootboekrekening_id, externe_id),
  FOREIGN KEY (grootboekrekening_id) REFERENCES grootboekrekeningen(id),
  FOREIGN KEY (externe_id) REFERENCES externen(id)
);
