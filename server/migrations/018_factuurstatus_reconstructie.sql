-- Maak vooraf een back-up en voer deze migratie eenmalig uit.
ALTER TABLE facturen
  MODIFY COLUMN status ENUM('draft', 'sent', 'paid', 'overdue', 'cancelled', 'open', 'unknown')
    NOT NULL DEFAULT 'draft';
