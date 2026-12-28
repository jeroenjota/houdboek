import { normalizeIban } from "./bankTotals.mjs";

export function findBankCounterparty(transaction, externals) {
  const linked = transaction.tegenpartij_externe_id
    ? externals.find((party) =>
        String(party.id) === String(transaction.tegenpartij_externe_id))
    : null;
  if (linked) return linked;

  const iban = normalizeIban(transaction.tegenpartij_rekeningnummer);
  if (!iban) return null;
  const matches = externals.filter((party) => normalizeIban(party.rekeningnummer) === iban);
  return matches.length === 1 ? matches[0] : null;
}

export function bankCounterSuggestions(transaction, entries, accounts, invoices, purchases) {
  const amount = Math.round(Math.abs(Number(transaction.bedrag)) * 100);
  if (!Number.isSafeInteger(amount) || amount <= 0) return [];
  const incoming = Number(transaction.bedrag) > 0;
  const sourceSide = incoming ? "debit" : "credit";
  const otherSide = incoming ? "credit" : "debit";
  const results = [];
  for (const entry of entries) {
    const sales = invoices.find((invoice) => String(invoice.journalEntryId) === String(entry.id));
    const purchase = purchases.find((invoice) => String(invoice.journaalpost_id) === String(entry.id));
    for (const [index, line] of (entry.lines ?? []).entries()) {
      if (Math.round(Number(line[sourceSide]) * 100) !== amount || Number(line[otherSide] || 0) !== 0) continue;
      const account = accounts.find((item) => item.code === line.account);
      if (!account || account.category !== "BALANS") continue;
      const invoice = incoming ? sales : purchase;
      if (sales || purchase) {
        if (!invoice || invoice.hasJournalSettlements ||
            (incoming ? ["paid", "cancelled", "unknown"].includes(invoice.statusCode) : invoice.betaaldatum) ||
            !account.externalRequired ||
            account.normalSide !== sourceSide ||
            !line.externalId ||
            String(line.externalId) !== String(incoming ? invoice.customerId : invoice.leverancier_id) ||
            (transaction.tegenpartij_externe_id && String(transaction.tegenpartij_externe_id) !== String(line.externalId)) ||
            Math.round(Number(incoming ? invoice.amount : invoice.totaal) * 100) !== amount) continue;
        results.push({
          key: `invoice:${incoming ? "verkoop" : "inkoop"}:${invoice.id}:${index}`,
          label: `${incoming ? "Verkoop" : "Inkoop"}factuur ${incoming ? invoice.number : invoice.factuurnummer} · ${entry.number} · ${account.code}`,
          account: account.code,
          externalId: String(line.externalId),
          invoice: { type: incoming ? "verkoop" : "inkoop", invoiceId: invoice.id, manual: true },
        });
      } else if (!account.externalRequired) {
        results.push({
          key: `journal:${entry.id}:${index}`,
          label: `${entry.date} · ${entry.number} · ${entry.description} · ${account.code}`,
          account: account.code,
          externalId: "",
          invoice: null,
        });
      }
    }
  }
  return results;
}
