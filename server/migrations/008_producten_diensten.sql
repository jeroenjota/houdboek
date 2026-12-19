-- Maak vooraf een back-up en voer deze migratie eenmalig uit.
CREATE TABLE producten_diensten (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(32) NOT NULL UNIQUE,
  omschrijving VARCHAR(255) NOT NULL,
  eenheid VARCHAR(50) NOT NULL,
  prijs DECIMAL(15,2) NOT NULL,
  btw_percentage DECIMAL(5,2) NOT NULL,
  actief TINYINT(1) NOT NULL DEFAULT 1
);

ALTER TABLE factuurregels
  ADD COLUMN product_dienst_id BIGINT UNSIGNED NULL,
  ADD COLUMN aantal DECIMAL(15,3) NOT NULL DEFAULT 1,
  ADD COLUMN eenheid VARCHAR(50) NOT NULL DEFAULT '',
  ADD COLUMN stukprijs DECIMAL(15,2) NOT NULL DEFAULT 0,
  ADD CONSTRAINT fk_factuurregel_product_dienst
    FOREIGN KEY (product_dienst_id) REFERENCES producten_diensten(id);

UPDATE factuurregels SET stukprijs = netto_bedrag;
