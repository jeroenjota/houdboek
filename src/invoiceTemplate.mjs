function amountInCents(value) {
  if (value === null || value === undefined || value === "") return null;
  const amount = Number(value);
  if (!Number.isFinite(amount)) return null;
  const cents = Math.round(amount * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

export function invoiceTaxSummary(invoice) {
  if (!invoice.lines?.length) return null;
  const groups = new Map();
  let net = 0;
  let vat = 0;
  for (const line of invoice.lines) {
    const netCents = amountInCents(line.netAmount);
    const vatCents = amountInCents(line.vatAmount);
    const rate = line.vatRate === null || line.vatRate === undefined || line.vatRate === ""
      ? NaN
      : Number(line.vatRate);
    if (netCents === null || vatCents === null || !Number.isFinite(rate) || rate < 0) return null;
    const previous = groups.get(rate) ?? { rate, netCents: 0, vatCents: 0 };
    previous.netCents += netCents;
    previous.vatCents += vatCents;
    groups.set(rate, previous);
    net += netCents;
    vat += vatCents;
  }
  if (!Number.isSafeInteger(net) || !Number.isSafeInteger(vat) || net + vat !== amountInCents(invoice.amount)) return null;
  return {
    net: net / 100,
    groups: [...groups.values()]
      .sort((a, b) => a.rate - b.rate)
      .map((group) => ({ rate: group.rate, net: group.netCents / 100, vat: group.vatCents / 100 })),
  };
}

function utcDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}

export function invoicePaymentDays(date, dueDate) {
  const start = utcDate(date);
  const end = utcDate(dueDate);
  if (!start || !end || end < start) return null;
  return (end.getTime() - start.getTime()) / 86400000;
}
