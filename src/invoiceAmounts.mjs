const roundMoney = (value) =>
  Math.sign(value) * Math.round(Math.abs(value) * 100) / 100;

export function matchesInvoicePosting(invoice, entry) {
  const cents = (value) =>
    value == null || value === "" || !Number.isFinite(Number(value))
      ? NaN
      : Math.round(Number(value) * 100);
  const matchesSide = (line, amount) =>
    cents(line.debit) === Math.max(-amount, 0) &&
    cents(line.credit) === Math.max(amount, 0);
  if (!invoice.lines?.length || invoice.customerId == null ||
      entry.reference !== invoice.number) return false;
  const netAmounts = invoice.lines.map((line) => cents(line.netAmount));
  const vatAmounts = invoice.lines.map((line) => cents(line.vatAmount));
  if (invoice.lines.some((line, index) => {
    const net = netAmounts[index];
    const rate = Number(line.vatRate);
    return !Number.isSafeInteger(net) || net === 0 ||
      line.vatRate == null || ![0, 9, 21].includes(rate) ||
      vatAmounts[index] !== Math.sign(net) * Math.round(Math.abs(net) * rate / 100);
  })) return false;
  const vat = vatAmounts.reduce((sum, amount) => sum + amount, 0);
  const gross = cents(invoice.amount);
  if (!Number.isSafeInteger(gross) || gross === 0 ||
      netAmounts.reduce((sum, amount) => sum + amount, 0) + vat !== gross) return false;
  const lines = entry.lines ?? [];
  if (lines.length !== invoice.lines.length + 1 + Number(vat !== 0)) return false;
  const debtor = lines[0];
  if (debtor.description !== `Verkoopfactuur ${invoice.number}` ||
      String(debtor.externalId) !== String(invoice.customerId) ||
      !matchesSide(debtor, -gross)) return false;
  if (!invoice.lines.every((invoiceLine, index) => {
    const line = lines[index + 1];
    return line.account === invoiceLine.account &&
      matchesSide(line, netAmounts[index]) &&
      Number(line.vatRate) === Number(invoiceLine.vatRate) &&
      cents(line.vatAmount) === vatAmounts[index] &&
      (!line.externalId || String(line.externalId) === String(invoice.customerId));
  })) return false;
  return vat === 0 || (lines.at(-1).account === "BTWX" && matchesSide(lines.at(-1), vat));
}

export function calculateInvoiceLineAmounts(line) {
  const net = roundMoney(Number(line.quantity || 0) * Number(line.amount || 0));
  const rate = Number(line.vatRate || 0);
  const netCents = Math.round(net * 100);
  const vatCents = !rate || !netCents
    ? 0
    : Math.sign(netCents) * Math.round((Math.abs(netCents) * rate) / 100);
  const vat = vatCents / 100;
  return { ...line, net, vat, gross: roundMoney(net + vat) };
}

export function calculateInvoiceDiscount(sourceNet, type, value) {
  const sourceCents = Math.round(Number(sourceNet) * 100);
  const amount = Number(value);
  if (!Number.isSafeInteger(sourceCents) || sourceCents <= 0 ||
      !Number.isFinite(amount) || amount <= 0) {
    throw new RangeError("De kortingsregel moet een positief bedrag en een geldige factuurregel gebruiken.");
  }

  if (type === "percentage") {
    if (amount > 100) {
      throw new RangeError("Een kortingspercentage mag niet hoger zijn dan 100%.");
    }
    return Math.round((sourceCents * amount) / 100) / 100;
  }
  if (type === "fixed") {
    return roundMoney(amount);
  }
  throw new RangeError("Kies een geldige kortingsvorm.");
}
