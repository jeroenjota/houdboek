export function referenceCandidates(reference) {
  return [...new Set([reference, ...reference.split(/[,;/|\s]+/)].filter(Boolean))];
}

export function sameFinancialJournalLines(existing, updated) {
  const sameNumber = (a, b) =>
    a == null || b == null ? a == null && b == null : Number(a) === Number(b);
  return existing.length === updated.length && existing.every((line, index) => {
    const next = updated[index];
    return line.rekeningcode === next.rekeningcode &&
      String(line.externe_id ?? "") === String(next.externe_id ?? "") &&
      sameNumber(line.debet_bedrag, next.debet_bedrag) &&
      sameNumber(line.credit_bedrag, next.credit_bedrag) &&
      sameNumber(line.btw_percentage, next.btw_percentage) &&
      sameNumber(line.btw_bedrag, next.btw_bedrag);
  });
}
