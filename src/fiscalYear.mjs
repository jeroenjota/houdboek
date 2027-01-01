export function isInFiscalYear(date, year) {
  const value = String(date ?? "").slice(0, 10);
  return Number.isInteger(year) &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number(value.slice(0, 4)) === year;
}

// Facturen van het boekjaar, plus eerdere die nog openstaan of dit boekjaar zijn betaald.
export function isListedInFiscalYear(date, year, { open, paymentDate }) {
  if (isInFiscalYear(date, year)) return true;
  const earlier = Number(String(date ?? "").slice(0, 4)) < year;
  return earlier && (open || isInFiscalYear(paymentDate, year));
}
