export function invoiceDueDate(invoiceDate, paymentTermDays) {
  if (!Number.isInteger(paymentTermDays) || paymentTermDays < 0 || paymentTermDays > 65535) {
    throw new Error("Stel een geldige betaaltermijn in bij de boekhoudinstellingen.");
  }
  if (typeof invoiceDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(invoiceDate)) {
    throw new Error("Vul een geldige factuurdatum in.");
  }
  const date = new Date(`${invoiceDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== invoiceDate || date.getUTCFullYear() < 1000) {
    throw new Error("Vul een geldige factuurdatum in.");
  }
  date.setUTCDate(date.getUTCDate() + paymentTermDays);
  if (date.getUTCFullYear() > 9999) {
    throw new Error("De berekende vervaldatum valt buiten het toegestane bereik.");
  }
  return date.toISOString().slice(0, 10);
}
