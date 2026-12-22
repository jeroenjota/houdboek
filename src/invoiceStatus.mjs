export const invoiceStatusLabels = {
  draft: "Concept",
  sent: "Verzonden",
  paid: "Betaald",
  overdue: "Te laat",
  cancelled: "Concept",
  open: "Openstaand",
  unknown: "Onbekend",
};

function localDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function invoiceDisplayStatus(statusCode, dueDate, today = localDateKey(new Date())) {
  const validDueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(dueDate ?? ""));
  if (
    ["open", "sent", "overdue"].includes(statusCode) &&
    validDueDate &&
    dueDate < today
  ) {
    return "Te laat";
  }
  return invoiceStatusLabels[statusCode] ?? "Concept";
}
