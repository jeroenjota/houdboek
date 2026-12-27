export function invoiceEmailMessage(invoice, signature) {
  if (invoice.isReconstructed) {
    return `Beste mensen,\n\nIn de bijlage vindt u een gereconstrueerd overzicht. Dit is niet de  originele factuur.\n\nMet vriendelijke groet,\n${signature}`;
  }
  return `Beste mensen,\n\nIn de bijlage vindt u factuur ${invoice.number}.\n\nWij verzoeken u het bedrag binnen vier weken na factuurdatum over te maken op\nbankrekening NL86 SNSB 0946 2286 63 tnv Jota Services.\n\nWij danken u voor uw opdracht en we zien uw tijdige betaling met vertrouwen tegemoet.\n\nMet vriendelijke groet,
${signature}
`;
}

export function invoiceReminderMessage(invoice, { date, amount, signature }) {
  const attachment = invoice.isReconstructed
    ? "Wellicht ten overvloede vindt u in de bijlage nogmaals het gereconstrueerde overzicht. Dit is niet de originele factuur."
    : "Wellicht ten overvloede vindt u in de bijlage nogmaals de betreffende factuur.";
  return `Beste mensen,

Het is u wellicht ontgaan dat van factuur nummer ${invoice.number} dd ${date} de betalingstermijn inmiddels is verstreken.

Ik verzoek u het openstaande bedrag van ${amount} per omgaande over te maken op bankrekening NL86 SNSB 0946 2286 63 tnv Jota Services.

${attachment}

Alvast bedankt voor uw medewerking.

Mochten er vragen zijn over de factuur dan verzoek ik u contact met mij op te nemen:
telefoon: 06 4711 6541
email: jeroen@jota.nl

Indien uw betaling deze herinnering heeft gekruist, verzoek ik u deze mail als niet verzonden te beschouwen.

Met vriendelijke groet,
${signature}`;
}

export function updateInvoiceAttachmentMessage(message, invoice, hasAttachments, changes) {
  if (!hasAttachments) {
    if (changes?.insertedText) message = message.replace(changes.insertedText, "");
    if (changes?.plural) message = message.replace(changes.plural, changes.singular);
    return {
      message,
      changes: null,
    };
  }

  const singular = message.match(/\bin de bijlage\b/i)?.[0] ?? "";
  const plural = singular ? `${singular}n` : "";
  if (singular) message = message.replace(singular, plural);
  const result = { message, changes: { singular, plural, insertedText: "" } };
  if (/(?:overzicht|kopie) van de gemaakte kosten/i.test(message)) {
    return result;
  }

  const anchors = invoice.isReconstructed
    ? ["In de bijlagen vindt u een gereconstrueerd overzicht", "Wellicht ten overvloede vindt u in de bijlagen nogmaals het gereconstrueerde overzicht"]
    : [`In de bijlagen vindt u factuur ${invoice.number}`, "Wellicht ten overvloede vindt u in de bijlagen nogmaals de betreffende factuur"];
  for (const anchor of anchors) {
    if (message.includes(`${anchor}.`)) {
      const text = " en een kopie van de gemaakte kosten";
      result.message = message.replace(`${anchor}.`, `${anchor}${text}.`);
      result.changes.insertedText = text;
      return result;
    }
  }

  const text = "\n\nDaarnaast vindt u in de bijlagen een kopie van de gemaakte kosten.";
  const signOff = message.indexOf("\n\nMet vriendelijke groet");
  result.message = signOff < 0
    ? `${message}${text}`
    : `${message.slice(0, signOff)}${text}${message.slice(signOff)}`;
  result.changes.insertedText = text;
  return result;
}
