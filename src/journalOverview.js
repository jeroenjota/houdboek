export function groupJournalRows(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.number)) groups.set(row.number, []);
    groups.get(row.number).push(row);
  }

  return [...groups.values()].map((lines) => {
    const visible = lines.filter((line) => !line.isAutomaticVatLine);
    const debitLines = visible.filter((line) => Number(line.debit) > 0);
    const creditLines = visible.filter((line) => Number(line.credit) > 0);
    const externalLines = [...new Map(
      visible.filter((line) => line.externalName)
        .map((line) => [String(line.externalId), line]),
    ).values()];
    const total = (items, field) =>
      items.reduce((sum, item) => sum + Math.round(Number(item[field] || 0) * 100), 0) / 100;
    const relevant = visible.filter((line) => line.vatRateRelevant);
    const rates = new Set((relevant.length ? relevant : visible).map((line) => line.vatRate)
      .filter((rate) => rate === "Gemengd" || (rate != null && (relevant.length || Number(rate) > 0)))
      .map((rate) => rate === "Gemengd" ? rate : Number(rate)));
    const first = lines[0];
    const hasInvoiceSummaryAmount = first.invoiceSummaryAmount !== null &&
      first.invoiceSummaryAmount !== undefined &&
      Number.isFinite(Number(first.invoiceSummaryAmount));
    const invoiceSummaryAmount = hasInvoiceSummaryAmount
      ? Math.abs(Number(first.invoiceSummaryAmount))
      : null;
    return {
      ...first,
      description: first.entryDescription || first.description,
      lines,
      debitLines,
      creditLines,
      externalLines,
      debit: invoiceSummaryAmount ?? total(debitLines, "debit"),
      credit: invoiceSummaryAmount ?? total(creditLines, "credit"),
      vatRate: rates.has("Gemengd") || rates.size > 1 ? "Gemengd" : [...rates][0] ?? 0,
      vatAmount: total(visible, "vatAmount"),
      hasDetails: debitLines.length > 1 || creditLines.length > 1 ||
        visible.some((line) => !Number(line.debit) && !Number(line.credit)) ||
        lines.some((line) => line.isAutomaticVatLine),
    };
  });
}
