export function compareJournalPositions(left, right) {
  const compareText = (a, b) => String(a ?? "").localeCompare(
    String(b ?? ""),
    "nl-NL",
    { numeric: true, sensitivity: "base" },
  );
  return compareText(left.date, right.date) ||
    compareText(left.code, right.code) ||
    Number(left.sequence ?? 0) - Number(right.sequence ?? 0);
}
