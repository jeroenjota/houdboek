export function isInFiscalYear(date, year) {
  const value = String(date ?? "").slice(0, 10);
  return Number.isInteger(year) &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number(value.slice(0, 4)) === year;
}
