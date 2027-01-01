import { invoiceDisplayStatus } from "./invoiceStatus.mjs";

export const purchaseInvoiceStatus = (invoice) =>
  invoiceDisplayStatus(
    invoice.betaaldatum ? "paid" : "open",
    // Een creditnota heeft geen betaaltermijn en is dus nooit te laat.
    Number(invoice.totaal) < 0 ? undefined : invoice.vervaldatum?.slice(0, 10),
  );

const invoiceFields = {
  verkoop: {
    number: (invoice) => invoice.number,
    party: (invoice) => invoice.customer,
    date: (invoice) => invoice.dateIso?.slice(0, 10),
    due: (invoice) => invoice.dueIso?.slice(0, 10),
    amount: (invoice) => invoice.amount,
    status: (invoice) => invoice.status,
  },
  inkoop: {
    number: (invoice) => invoice.factuurnummer,
    party: (invoice) => invoice.leverancier_naam,
    date: (invoice) => invoice.factuurdatum?.slice(0, 10),
    due: (invoice) => invoice.vervaldatum?.slice(0, 10),
    amount: (invoice) => invoice.totaal,
    status: purchaseInvoiceStatus,
  },
};

const collator = new Intl.Collator("nl-NL", {
  numeric: true,
  sensitivity: "base",
});

export function sortInvoices(invoices, type, column, direction) {
  if (!column) return invoices;

  const field = invoiceFields[type][column];
  return invoices.slice().sort((left, right) => {
    const leftValue = field(left);
    const rightValue = field(right);
    const leftMissing = leftValue == null || leftValue === "";
    const rightMissing = rightValue == null || rightValue === "";
    if (leftMissing || rightMissing) {
      return Number(leftMissing) - Number(rightMissing);
    }

    const result = column === "amount"
      ? Number(leftValue) - Number(rightValue)
      : collator.compare(String(leftValue), String(rightValue));
    return direction === "asc" ? result : -result;
  });
}
