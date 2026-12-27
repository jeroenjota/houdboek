import test from "node:test";
import assert from "node:assert/strict";
import { invoiceEmailMessage, invoiceReminderMessage, updateInvoiceAttachmentMessage } from "./invoiceEmail.mjs";

test("ondertekent factuurmails met de gekozen naam, ook bij reconstructies", () => {
  for (const isReconstructed of [false, true]) {
    const message = invoiceEmailMessage({ number: "26-123", isReconstructed }, "Contactpersoon");
    assert.match(message, /Met vriendelijke groet,\nContactpersoon\s*$/);
  }
});

test("maakt een herinnering met het openstaande bedrag en de factuurgegevens", () => {
  const invoice = { number: "26-123", isReconstructed: false };
  const message = invoiceReminderMessage(invoice, {
    date: "1 jan 2026", amount: "€ 75,00", signature: "Contactpersoon",
  });
  assert.match(message, /factuur nummer 26-123 dd 1 jan 2026/);
  assert.match(message, /openstaande bedrag van € 75,00/);
  assert.match(message, /NL86 SNSB 0946 2286 63 tnv Jota Services/);
  assert.match(message, /in de bijlage nogmaals de betreffende factuur/);
  assert.match(message, /06 4711 6541/);
  assert.match(message, /jeroen@jota\.nl/);
  assert.match(message, /Met vriendelijke groet,\nContactpersoon$/);
  const added = updateInvoiceAttachmentMessage(message, invoice, true, null);
  assert.match(added.message, /in de bijlagen nogmaals de betreffende factuur en een kopie van de gemaakte kosten/);
  assert.equal(updateInvoiceAttachmentMessage(added.message, invoice, false, added.changes).message, message);
});

test("beschrijft een gereconstrueerde factuur niet als origineel in een herinnering", () => {
  const invoice = { number: "oud", isReconstructed: true };
  const message = invoiceReminderMessage(invoice, { date: "1 jan 2026", amount: "€ 10,00", signature: "Contactpersoon" });
  assert.match(message, /gereconstrueerde overzicht\. Dit is niet de originele factuur/);
  const added = updateInvoiceAttachmentMessage(message, invoice, true, null);
  assert.match(added.message, /in de bijlagen nogmaals het gereconstrueerde overzicht en een kopie/);
  assert.equal(updateInvoiceAttachmentMessage(added.message, invoice, false, added.changes).message, message);
});

test("vermeldt een extra bijlage zonder aangepaste e-mailtekst te verliezen", () => {
  const invoice = { number: "26-123", isReconstructed: false };
  const message = "Beste klant,\n\nIn de bijlage vindt u factuur 26-123.\n\nMijn eigen aanvulling.\n\nMet vriendelijke groet";
  const added = updateInvoiceAttachmentMessage(message, invoice, true, null);
  assert.equal(added.message, message.replace(
    "In de bijlage vindt u factuur 26-123.",
    "In de bijlagen vindt u factuur 26-123 en een kopie van de gemaakte kosten.",
  ));
  const edited = added.message.replace("Mijn eigen aanvulling.", "Mijn gewijzigde aanvulling.");
  assert.equal(
    updateInvoiceAttachmentMessage(edited, invoice, false, added.changes).message,
    message.replace("Mijn eigen aanvulling.", "Mijn gewijzigde aanvulling."),
  );
});

test("voegt de vermelding toe aan een zelfgeschreven of gereconstrueerde tekst", () => {
  const invoice = { number: "26-123", isReconstructed: false };
  const custom = "Mijn eigen tekst.\n\nMet vriendelijke groet";
  const added = updateInvoiceAttachmentMessage(custom, invoice, true, null);
  assert.equal(added.message, "Mijn eigen tekst.\n\nDaarnaast vindt u in de bijlagen een kopie van de gemaakte kosten.\n\nMet vriendelijke groet");
  assert.equal(updateInvoiceAttachmentMessage(added.message, invoice, false, added.changes).message, custom);

  const reconstructed = "In de bijlage vindt u een gereconstrueerd overzicht.";
  assert.equal(
    updateInvoiceAttachmentMessage(reconstructed, { ...invoice, isReconstructed: true }, true, null).message,
    "In de bijlagen vindt u een gereconstrueerd overzicht en een kopie van de gemaakte kosten.",
  );
});

test("laat een zelfgeschreven of gewijzigde bijlagevermelding intact", () => {
  const invoice = { number: "26-123", isReconstructed: false };
  const custom = "Zie ook het overzicht van de gemaakte kosten.";
  const unchanged = updateInvoiceAttachmentMessage(custom, invoice, true, null);
  assert.equal(updateInvoiceAttachmentMessage(unchanged.message, invoice, false, unchanged.changes).message, custom);

  const added = updateInvoiceAttachmentMessage("In de bijlage vindt u factuur 26-123.", invoice, true, null);
  const edited = added.message.replace("gemaakte kosten", "reiskosten");
  assert.equal(
    updateInvoiceAttachmentMessage(edited, invoice, false, added.changes).message,
    edited.replace("In de bijlagen", "In de bijlage"),
  );
});

test("wijzigt alleen een zelfgeschreven enkelvoud en bewaart bestaand meervoud", () => {
  const invoice = { number: "26-123", isReconstructed: false };
  const custom = "Bekijk in de bijlage de factuur en de kopie van de gemaakte kosten.";
  const added = updateInvoiceAttachmentMessage(custom, invoice, true, null);
  assert.equal(added.message, custom.replace("in de bijlage", "in de bijlagen"));
  assert.equal(updateInvoiceAttachmentMessage(added.message, invoice, false, added.changes).message, custom);

  const plural = "In de bijlagen staat de kopie van de gemaakte kosten.";
  const alreadyPlural = updateInvoiceAttachmentMessage(plural, invoice, true, null);
  assert.equal(alreadyPlural.message, plural);
  assert.equal(updateInvoiceAttachmentMessage(alreadyPlural.message, invoice, false, alreadyPlural.changes).message, plural);
});
