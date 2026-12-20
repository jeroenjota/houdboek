const roundMoney = (value) =>
  Math.sign(value) * Math.round(Math.abs(value) * 100) / 100;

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
