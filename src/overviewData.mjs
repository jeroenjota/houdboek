import { isInFiscalYear } from "./fiscalYear.mjs";

const toCents = (value) => {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0;
};
const roundCentsToWholeEuros = (cents) =>
  Math.sign(cents) * Math.round(Math.abs(cents) / 100) * 100;

const dateKey = (value) => String(value ?? "").slice(0, 10);
const toIsoDate = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

function yearMonths(year) {
  if (!Number.isInteger(year) || year < 1000 || year > 9999) {
    throw new Error("Ongeldig boekjaar voor het financieel overzicht.");
  }
  return Array.from({ length: 12 }, (_, index) => {
    const date = new Date(year, index, 1);
    return {
      key: `${year}-${String(index + 1).padStart(2, "0")}`,
      label: new Intl.DateTimeFormat("nl-NL", { month: "short" }).format(date),
    };
  });
}

export function calculateAccountMonthlyTotals(ledgerEntries, accountCode, fiscalYear) {
  const months = yearMonths(fiscalYear).map((month) => ({
    ...month,
    debitCents: 0,
    creditCents: 0,
  }));
  const byMonth = new Map(months.map((month) => [month.key, month]));
  for (const entry of ledgerEntries) {
    if (!isInFiscalYear(entry.date, fiscalYear)) continue;
    const month = byMonth.get(dateKey(entry.date).slice(0, 7));
    if (!month) continue;
    for (const line of entry.lines ?? []) {
      if (line.account !== accountCode) continue;
      month.debitCents += toCents(line.debit);
      month.creditCents += toCents(line.credit);
    }
  }
  return months.map((month) => ({
    ...month,
    debit: month.debitCents / 100,
    credit: month.creditCents / 100,
    balance: (month.debitCents - month.creditCents) / 100,
  }));
}

export function calculateAccountYearComparison(ledgerEntries, accountCode, fiscalYear) {
  const current = calculateAccountMonthlyTotals(ledgerEntries, accountCode, fiscalYear);
  const previous = fiscalYear > 1000
    ? calculateAccountMonthlyTotals(ledgerEntries, accountCode, fiscalYear - 1)
    : null;
  return current.map((month, index) => ({
    key: month.key,
    label: month.label,
    current: month,
    previous: previous?.[index] ?? null,
  }));
}

export function calculateAccountChartScale(months) {
  const amounts = months.flatMap((month) =>
    month.previous
      ? [Math.abs(month.previous.balance), Math.abs(month.current.balance)]
      : [Math.abs(month.current.balance)],
  );
  const max = Math.max(0, ...amounts) || 1;
  return { min: 0, max, range: max, zeroPercent: 100 };
}

export function calculateOverviewData({
  invoices = [],
  ledgerEntries = [],
  ledgerAccounts = [],
  bankTransactions = [],
  now = new Date(),
  vatPeriod = null,
  fiscalYear = now.getFullYear(),
  openingBalancesAvailable = true,
}) {
  if (!Number.isInteger(fiscalYear) || fiscalYear < 1000 || fiscalYear > 9999) {
    throw new Error("Ongeldig boekjaar voor het financieel overzicht.");
  }
  const year = fiscalYear;
  const month = year < now.getFullYear() ? 11
    : year > now.getFullYear() ? 0 : now.getMonth();
  const currentQuarter = Math.floor(month / 3) + 1;
  const requestedYear = Number(vatPeriod?.year);
  const requestedQuarter = Number(vatPeriod?.quarter);
  const reportYear = Number.isInteger(requestedYear) ? requestedYear : year;
  const quarterNumber =
    Number.isInteger(requestedQuarter) && requestedQuarter >= 1 && requestedQuarter <= 4
      ? requestedQuarter
      : currentQuarter;
  const quarter = quarterNumber - 1;
  const quarterStart = new Date(reportYear, quarter * 3, 1);
  const quarterEnd = new Date(reportYear, quarter * 3 + 3, 0);
  const quarterEndIso = toIsoDate(quarterEnd);
  const reportQuarterLabel = `Q${quarterNumber} ${reportYear}`;
  const vatClosingBookNumber = `BTW-${reportQuarterLabel.replace(" ", "-")}`;
  const accountsByCode = new Map(
    ledgerAccounts.map((account) => [account.code, account]),
  );
  const vatAccount = ledgerAccounts.find((account) => account.code === "BTWX");
  const vatCodes = new Set(vatAccount ? [vatAccount.code] : []);
  const balanceAccounts = ledgerAccounts.filter(
    (account) => account.category === "BALANS",
  );
  const balanceAccountCodes = new Set(
    balanceAccounts.map((account) => account.code),
  );
  const balanceMovements = new Map();
  for (const entry of ledgerEntries) {
    if (!isInFiscalYear(entry.date, year)) continue;
    for (const line of entry.lines ?? []) {
      if (!balanceAccountCodes.has(line.account)) continue;
      balanceMovements.set(
        line.account,
        (balanceMovements.get(line.account) ?? 0) +
          toCents(line.debit) -
          toCents(line.credit),
      );
    }
  }
  const balanceTotalsCents = {
    beginningDebit: 0,
    beginningCredit: 0,
    currentDebit: 0,
    currentCredit: 0,
  };
  for (const account of balanceAccounts) {
    const openingBalanceCents =
      toCents(account.beginningBalance) *
      (account.normalSide === "debit" ? 1 : -1);
    const currentBalanceCents =
      openingBalanceCents + (balanceMovements.get(account.code) ?? 0);
    balanceTotalsCents.beginningDebit += Math.max(openingBalanceCents, 0);
    balanceTotalsCents.beginningCredit += Math.max(-openingBalanceCents, 0);
    balanceTotalsCents.currentDebit += Math.max(currentBalanceCents, 0);
    balanceTotalsCents.currentCredit += Math.max(-currentBalanceCents, 0);
  }
  const balanceTotals = openingBalancesAvailable ? {
    beginningDebit: balanceTotalsCents.beginningDebit / 100,
    beginningCredit: balanceTotalsCents.beginningCredit / 100,
    beginningBalance:
      (balanceTotalsCents.beginningDebit -
        balanceTotalsCents.beginningCredit) /
      100,
    currentDebit: balanceTotalsCents.currentDebit / 100,
    currentCredit: balanceTotalsCents.currentCredit / 100,
    currentBalance:
      (balanceTotalsCents.currentDebit - balanceTotalsCents.currentCredit) /
      100,
  } : {
    beginningDebit: undefined,
    beginningCredit: undefined,
    beginningBalance: undefined,
    currentDebit: undefined,
    currentCredit: undefined,
    currentBalance: undefined,
  };
  let yearRevenueCents = 0;
  let yearExpenseCents = 0;
  let monthRevenueCents = 0;
  let monthExpenseCents = 0;
  let quarterVatCents = 0;
  let closingVatMovementCents = 0;
  let salesHighBaseCents = 0;
  let salesHighVatCents = 0;
  let salesLowBaseCents = 0;
  let salesLowVatCents = 0;
  let recoverableVatCents = 0;

  for (const entry of ledgerEntries) {
    const date = dateKey(entry.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const isSalesInvoice = entry.entryMode === "invoice" || entry.salesInvoiceForVat === true;
    const entryYear = Number(date.slice(0, 4));
    const entryMonth = Number(date.slice(5, 7)) - 1;
    const isYearClosing = /^JAAR-\d{4}$/.test(entry.number ?? "");
    const inQuarter =
      entryYear === quarterStart.getFullYear() &&
      entryMonth >= quarterStart.getMonth() &&
      entryMonth < quarterStart.getMonth() + 3;

    for (const line of entry.lines ?? []) {
      const debitCents = toCents(line.debit);
      const creditCents = toCents(line.credit);
      const account = accountsByCode.get(line.account);
      if (account?.category === "W&V" && entryYear === year && !isYearClosing) {
        const balanceCents =
          account.normalSide === "credit"
            ? creditCents - debitCents
            : debitCents - creditCents;
        if (account.normalSide === "credit") {
          yearRevenueCents += balanceCents;
          if (entryMonth === month) monthRevenueCents += balanceCents;
        }
        if (account.normalSide === "debit") {
          yearExpenseCents += balanceCents;
          if (entryMonth === month) monthExpenseCents += balanceCents;
        }
      }
      if (inQuarter && vatCodes.has(line.account)) {
        const movementCents = creditCents - debitCents;
        quarterVatCents += movementCents;
        if (entry.number === vatClosingBookNumber) {
          closingVatMovementCents += movementCents;
        }
      }
      const rate = Number(line.vatRate);
      if (
        inQuarter &&
        (isSalesInvoice || account?.category === "W&V") &&
        (rate === 9 || rate === 21)
      ) {
        const isRevenue = isSalesInvoice || account.normalSide === "credit";
        const baseCents = isRevenue
          ? creditCents - debitCents
          : debitCents - creditCents;
        const vatCents = line.vatAmount == null
          ? Math.round((baseCents * rate) / 100)
          : toCents(line.vatAmount) * (isRevenue ? 1 : -1);
        if (isRevenue && rate === 21) {
          salesHighBaseCents += baseCents;
          salesHighVatCents += vatCents;
        } else if (isRevenue && rate === 9) {
          salesLowBaseCents += baseCents;
          salesLowVatCents += vatCents;
        } else if (!isRevenue) {
          recoverableVatCents += vatCents;
        }
      }
    }
  }

  // Restant op BTWX uit afgesloten (al aangegeven) kwartalen wordt in een later kwartaal verrekend.
  const carryOverCents = vatCarryOverCents({
    ledgerEntries,
    vatCodes,
    closingBookNumber: vatClosingBookNumber,
    reportIndex: reportYear * 4 + quarter,
    quarterMovementCents: quarterVatCents,
  });
  if (carryOverCents < 0) recoverableVatCents -= carryOverCents;
  else salesHighVatCents += carryOverCents;

  const netVatCents =
    salesHighVatCents + salesLowVatCents - recoverableVatCents;
  const salesHighBaseRoundedCents =
    roundCentsToWholeEuros(salesHighBaseCents);
  const salesLowBaseRoundedCents =
    roundCentsToWholeEuros(salesLowBaseCents);
  const salesHighVatRoundedCents =
    roundCentsToWholeEuros(salesHighVatCents);
  const salesLowVatRoundedCents =
    roundCentsToWholeEuros(salesLowVatCents);
  const recoverableVatRoundedCents =
    roundCentsToWholeEuros(recoverableVatCents);
  const netVatRoundedCents =
    salesHighVatRoundedCents +
    salesLowVatRoundedCents -
    recoverableVatRoundedCents;
  const totalSalesRoundingCents =
    salesHighBaseRoundedCents - salesHighBaseCents +
    salesLowBaseRoundedCents - salesLowBaseCents;
  const totalVatRoundingCents = netVatRoundedCents - netVatCents;
  const reconciliationDifferenceCents =
    quarterVatCents - closingVatMovementCents + carryOverCents - netVatCents;
  const vatSettlementDifferenceCents =
    quarterVatCents - closingVatMovementCents + carryOverCents - netVatRoundedCents;
  const missingVatClosingAccounts = ["BTWX", "BTWV", "X", "VSCH"].filter(
    (code) => !accountsByCode.has(code),
  );
  const vatReport = {
    quarterNumber,
    quarterLabel: reportQuarterLabel,
    quarterEnd: quarterEndIso,
    periodEnded: toIsoDate(now) > quarterEndIso,
    closingBookNumber: vatClosingBookNumber,
    closed: ledgerEntries.some(
      (entry) => entry.number === vatClosingBookNumber,
    ),
    salesHighBase: salesHighBaseCents / 100,
    salesHighBaseRounded: salesHighBaseRoundedCents / 100,
    salesHighBaseRounding: (salesHighBaseRoundedCents - salesHighBaseCents) / 100,
    salesHighVat: salesHighVatCents / 100,
    salesHighVatRounded: salesHighVatRoundedCents / 100,
    salesHighVatRounding: (salesHighVatRoundedCents - salesHighVatCents) / 100,
    salesLowBase: salesLowBaseCents / 100,
    salesLowBaseRounded: salesLowBaseRoundedCents / 100,
    salesLowBaseRounding: (salesLowBaseRoundedCents - salesLowBaseCents) / 100,
    salesLowVat: salesLowVatCents / 100,
    salesLowVatRounded: salesLowVatRoundedCents / 100,
    salesLowVatRounding: (salesLowVatRoundedCents - salesLowVatCents) / 100,
    recoverableVat: recoverableVatCents / 100,
    recoverableVatRounded: recoverableVatRoundedCents / 100,
    recoverableVatRounding:
      (recoverableVatRoundedCents - recoverableVatCents) / 100,
    salesBaseTotalRounded:
      (salesHighBaseRoundedCents + salesLowBaseRoundedCents) / 100,
    totalSalesRounding: totalSalesRoundingCents / 100,
    totalVatRounding: totalVatRoundingCents / 100,
    netVat: netVatCents / 100,
    netVatRounded: netVatRoundedCents / 100,
    netVatRoundedCents,
    ledgerVat: (quarterVatCents - closingVatMovementCents + carryOverCents) / 100,
    carryOverCents,
    carryOver: carryOverCents / 100,
    reconciliationDifference:
      reconciliationDifferenceCents / 100,
    reconciliationDifferenceCents,
    vatSettlementDifference:
      vatSettlementDifferenceCents / 100,
    vatSettlementDifferenceCents,
    missingAccounts: missingVatClosingAccounts,
  };

  const openInvoices = invoices.filter((invoice) =>
    ["Openstaand", "Verzonden", "Te laat"].includes(invoice.status),
  );
  const overdueInvoiceCount = openInvoices.filter(
    (invoice) => invoice.status === "Te laat",
  ).length;
  

  const months = yearMonths(year).map((month) => ({
    ...month,
    incomeCents: 0,
    expenseCents: 0,
  }));
  const monthIndex = new Map(months.map((item, index) => [item.key, index]));
  for (const transaction of bankTransactions) {
    const date = dateKey(transaction.boekdatum);
    const index = monthIndex.get(date.slice(0, 7));
    if (index === undefined) continue;
    const amountCents = toCents(transaction.bedrag);
    if (amountCents >= 0) months[index].incomeCents += amountCents;
    else months[index].expenseCents -= amountCents;
  }
  const recentTransactions = bankTransactions
    .filter((transaction) => isInFiscalYear(transaction.boekdatum, year))
    .slice()
    .sort(
      (left, right) =>
        dateKey(right.boekdatum).localeCompare(dateKey(left.boekdatum)) ||
        Number(right.id) - Number(left.id),
    )
    .slice(0, 4);

  return {
    yearRevenue: yearRevenueCents / 100,
    yearExpenses: yearExpenseCents / 100,
    provisionalResult: (yearRevenueCents - yearExpenseCents) / 100,
    balanceTotals,
    monthRevenue: monthRevenueCents / 100,
    monthExpenses: monthExpenseCents / 100,
    openAmount:
      openInvoices.reduce((sum, invoice) => sum + toCents(invoice.amount), 0) / 100,
    openInvoiceCount: openInvoices.length,
    overdueInvoiceCount,
    vatReserve: vatAccount ? quarterVatCents / 100 : null,
    quarterLabel: reportQuarterLabel,
    vatReport,
    months: months.map((item) => ({
      ...item,
      income: item.incomeCents / 100,
      expenses: item.expenseCents / 100,
    })),
    recentTransactions,
    recentInvoices: invoices
      .filter((invoice) => isInFiscalYear(invoice.dateIso, year))
      .slice()
      .sort((left, right) => dateKey(right.dateIso).localeCompare(dateKey(left.dateIso)))
      .slice(0, 4),
  };
}

const CARRY_OVER_MARKER = " (incl. correctie eerdere kwartalen)";

function vatCarryOverCents({
  ledgerEntries,
  vatCodes,
  closingBookNumber,
  reportIndex,
  quarterMovementCents,
}) {
  const closedQuarters = new Map();
  for (const entry of ledgerEntries) {
    const match = /^BTW-Q([1-4])-(\d{4})$/.exec(entry.number ?? "");
    if (match) closedQuarters.set(Number(match[2]) * 4 + Number(match[1]) - 1, entry);
  }
  const closing = closedQuarters.get(reportIndex);
  if (closing?.number === closingBookNumber) {
    const included = closing.lines?.some((line) =>
      line.description?.endsWith(CARRY_OVER_MARKER));
    return included ? -quarterMovementCents : 0;
  }
  if (![...closedQuarters.keys()].some((index) => index < reportIndex)) return 0;

  let carryOver = 0;
  for (const entry of ledgerEntries) {
    const date = dateKey(entry.date);
    const index = Number(date.slice(0, 4)) * 4 + Math.floor((Number(date.slice(5, 7)) - 1) / 3);
    if (!closedQuarters.has(index)) continue;
    for (const line of entry.lines ?? []) {
      if (vatCodes.has(line.account)) carryOver += toCents(line.credit) - toCents(line.debit);
    }
  }
  return carryOver;
}

function addSignedTransfer(lines, debitAccount, creditAccount, amountCents, description) {
  if (!amountCents) return;
  const positive = amountCents > 0;
  lines.push({
    account: debitAccount,
    debit: positive ? Math.abs(amountCents) / 100 : 0,
    credit: positive ? 0 : Math.abs(amountCents) / 100,
    description,
    vatRate: 0,
  });
  lines.push({
    account: creditAccount,
    debit: positive ? 0 : Math.abs(amountCents) / 100,
    credit: positive ? Math.abs(amountCents) / 100 : 0,
    description,
    vatRate: 0,
  });
}

export function createVatQuarterClosingJournal(report) {
  if (!report.periodEnded) {
    throw new Error(
      `${report.quarterLabel} loopt nog tot en met ${report.quarterEnd} en kan nog niet worden afgesloten.`,
    );
  }
  if (report.closed) {
    throw new Error(`${report.quarterLabel} is al afgesloten.`);
  }
  if (report.missingAccounts.length) {
    throw new Error(
      `Ontbrekende grootboekrekeningen: ${report.missingAccounts.join(", ")}.`,
    );
  }
  if (Math.abs(report.reconciliationDifferenceCents) > 10) {
    throw new Error(
      "Het niet-afgeronde verschil met BTWX is groter dan € 0,10. Controleer de btw-boeking voordat je afsluit.",
    );
  }

  const lines = [];
  addSignedTransfer(lines, "BTWX", "X", Math.round(report.salesHighVatRounded * 100), "Af te dragen btw hoog");
  addSignedTransfer(lines, "BTWX", "X", Math.round(report.salesLowVatRounded * 100), "Af te dragen btw laag");
  addSignedTransfer(lines, "X", "BTWX", Math.round(report.recoverableVatRounded * 100), "Te vorderen btw");
  addSignedTransfer(lines, "X", "BTWV", report.netVatRoundedCents, "Netto btw kwartaal");
  addSignedTransfer(
    lines,
    "BTWX",
    "VSCH",
    report.vatSettlementDifferenceCents,
    "Afronding btw kwartaal",
  );
  if (lines.length < 2) {
    throw new Error("Er zijn geen btw-bedragen om af te sluiten.");
  }

  if (report.carryOverCents) {
    for (const line of lines) line.description += CARRY_OVER_MARKER;
  }

  return {
    date: report.quarterEnd,
    number: report.closingBookNumber,
    description: `Btw-afsluiting ${report.quarterLabel}`,
    reference: report.quarterLabel,
    lines,
  };
}
