export function nextPurchaseBookCode(entries) {
  const highest = entries.reduce((max, entry) => {
    const match = /^C(\d{1,2})$/i.exec(String(entry.code ?? "").trim());
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return highest < 99 ? `C${String(highest + 1).padStart(2, "0")}` : null;
}
