export function nextInvoiceNumber(date, startNumber, existingNumbers) {
  const match = typeof date === "string" && /^(\d{4})-\d{2}-\d{2}$/.exec(date);
  if (!match || Number(match[1]) < 2000 || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) ||
      new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) {
    throw new Error("Vul een geldige factuurdatum in vanaf het jaar 2000.");
  }
  const start = Number(startNumber);
  if (!Number.isSafeInteger(start) || start < 1 || start > 999999999) {
    throw new Error("Het ingestelde startfactuurnummer is ongeldig.");
  }

  const year = match[1];
  const prefix = year.slice(-2);
  const pattern = new RegExp(`^(?:${prefix}|${year})-(\\d+)$`);
  let highest = 0n;
  for (const number of existingNumbers) {
    const found = typeof number === "string" && pattern.exec(number);
    if (found) {
      const suffix = BigInt(found[1]);
      if (suffix > highest) highest = suffix;
    }
  }
  const suffix = String(highest >= BigInt(start) ? highest + 1n : BigInt(start)).padStart(3, "0");
  if (suffix.length > 24) throw new Error("Er zijn geen factuurnummers meer beschikbaar.");
  return `${prefix}-${suffix}`;
}
