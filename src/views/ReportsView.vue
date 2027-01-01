<script setup>
import { computed, inject, ref, watch } from "vue";
import { calculateOverviewData } from "../overviewData.mjs";

const {
  ledgerEntries,
  ledgerAccounts,
  startDataLoading,
  startDataLoadError,
  accountRoleSettingsLoading,
  accountRoleSettingsLoadError,
  money,
  shortDate,
  closeVatQuarter,
  filedVatReturns,
  filedVatReturnsError,
  loadFiledVatReturns,
  markVatReturnFiled,
  reopenVatQuarter,
  vatCloseSaving,
  accountRoleSettings,
  companyDetails,
  openingBalancesAvailable,
  externalBalances,
  debtorOpenTotal,
  creditorOpenTotal,
  notify,
} = inject("bookkeeping");

const ledgerPdfLoading = ref(false);
async function downloadLedgerPdf() {
  ledgerPdfLoading.value = true;
  try {
    const year = accountRoleSettings.value.fiscalYear;
    const response = await fetch(`/api/rapportages/grootboek.pdf?boekjaar=${encodeURIComponent(year)}`);
    if (!response.ok) {
      const body = await response.json();
      throw new Error(body.fout || "De PDF kon niet worden gemaakt.");
    }
    const blob = await response.blob();
    if (!blob.type.startsWith("application/pdf")) throw new Error("De server gaf geen PDF terug.");
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `grootboek-${year}.pdf`;
    link.click();
    URL.revokeObjectURL(url);
  } catch (error) {
    notify(`Grootboek-PDF downloaden mislukt: ${error.message}`);
  } finally {
    ledgerPdfLoading.value = false;
  }
}

const dateKey = (value) => String(value ?? "").slice(0, 10);
const euWhole = new Intl.NumberFormat("nl-NL", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 0,
});
const reportMoney = (value) => euWhole.format(Math.round(Number(value || 0)));
const openDebtors = computed(() =>
  externalBalances.value
    .filter((party) => party.externalType === "klant" && party.balance > 0)
    .sort((left, right) => left.naam.localeCompare(right.naam, "nl-NL")),
);
const openCreditors = computed(() =>
  externalBalances.value
    .filter(
      (party) => party.externalType === "leverancier" && party.balance > 0,
    )
    .sort((left, right) => left.naam.localeCompare(right.naam, "nl-NL")),
);

const annualReport = computed(() => {
  const year = accountRoleSettings.value.fiscalYear;
  const balances = [];
  const revenues = [];
  const costs = [];

  for (const account of ledgerAccounts) {
    if (account.category !== "BALANS" && account.category !== "W&V") continue;

    let debitCents = 0;
    let creditCents = 0;
    for (const entry of ledgerEntries.value) {
      if (!dateKey(entry.date).startsWith(`${year}-`)) continue;
      // De winst- en verliesrekening toont de bedragen van vóór de jaarafsluiting.
      if (account.category === "W&V" && entry.number === `JAAR-${year}`) continue;
      for (const line of entry.lines ?? []) {
        if (line.account !== account.code) continue;
        debitCents += Math.round(Number(line.debit || 0) * 100);
        creditCents += Math.round(Number(line.credit || 0) * 100);
      }
    }

    if (account.category === "BALANS") {
      const openingCents =
        Math.round(Number(account.beginningBalance || 0) * 100) *
        (account.normalSide === "debit" ? 1 : -1);
      const signedOpeningCents =
        account.normalSide === "debit"
          ? Math.max(openingCents, 0)
          : Math.max(-openingCents, 0);
      const movementCents = debitCents - creditCents;
      const currentSignedCents =
        account.normalSide === "debit"
          ? signedOpeningCents + movementCents
          : signedOpeningCents - movementCents;
      if (
        Math.abs(openingCents) >= 1 ||
        Math.abs(debitCents - creditCents) >= 1
      ) {
        balances.push({
          code: account.code,
          reknr: account.reknr,
          name: account.name,
          normalSide: account.normalSide,
          opening: signedOpeningCents / 100,
          current: currentSignedCents / 100,
        });
      }
    } else if (account.normalSide === "credit") {
      const amountCents = creditCents - debitCents;
      if (amountCents)
        revenues.push({
          code: account.code,
          reknr: account.reknr,
          name: account.name,
          amount: amountCents / 100,
        });
    } else {
      const amountCents = debitCents - creditCents;
      if (amountCents)
        costs.push({
          code: account.code,
          reknr: account.reknr,
          name: account.name,
          amount: amountCents / 100,
        });
    }
  }

  balances.sort((left, right) => Number(left.reknr) - Number(right.reknr));
  revenues.sort((left, right) => Number(left.reknr) - Number(right.reknr));
  costs.sort((left, right) => Number(left.reknr) - Number(right.reknr));

  const assets = balances.filter((item) => item.normalSide === "debit");
  const liabilities = balances.filter((item) => item.normalSide === "credit");
  const totalAssetsOpening = assets.reduce(
    (sum, item) => sum + item.opening,
    0,
  );
  const totalAssetsCurrent = assets.reduce(
    (sum, item) => sum + item.current,
    0,
  );
  const totalLiabilitiesOpening = liabilities.reduce(
    (sum, item) => sum + item.opening,
    0,
  );
  const totalLiabilitiesCurrent = liabilities.reduce(
    (sum, item) => sum + item.current,
    0,
  );
  const totalRevenue = revenues.reduce((sum, item) => sum + item.amount, 0);
  const totalCosts = costs.reduce((sum, item) => sum + item.amount, 0);

  return {
    year,
    assets,
    liabilities,
    revenues,
    costs,
    totalAssetsOpening,
    totalAssetsCurrent,
    totalLiabilitiesOpening,
    totalLiabilitiesCurrent,
    totalRevenue,
    totalCosts,
    result: totalRevenue - totalCosts,
  };
});

function printAnnualReport() {
  window.print();
}

function latestClosedVatPeriod(year) {
  const now = new Date();
  if (year < now.getFullYear()) return `${year}-Q4`;
  if (year > now.getFullYear()) return `${year}-Q1`;
  let quarter = Math.floor(now.getMonth() / 3) + 1;
  const quarterEnd = new Date(year, quarter * 3, 0);
  const todayKey = `${year}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const quarterEndKey = `${quarterEnd.getFullYear()}-${String(quarterEnd.getMonth() + 1).padStart(2, "0")}-${String(quarterEnd.getDate()).padStart(2, "0")}`;
  if (todayKey <= quarterEndKey) {
    quarter -= 1;
    if (quarter === 0) quarter = 1;
  }
  return `${year}-Q${quarter}`;
}

const vatPeriodKey = ref("");
watch(
  () => accountRoleSettings.value.fiscalYear,
  (year) => {
    vatPeriodKey.value = latestClosedVatPeriod(year);
  },
  { immediate: true },
);
const vatPeriodOptions = computed(() => {
  const year = accountRoleSettings.value.fiscalYear;
  return Array.from({ length: 4 }, (_, offset) => {
    const quarter = 4 - offset;
    return {
      key: `${year}-Q${quarter}`,
      label: `Q${quarter} ${year}`,
    };
  });
});
const vatPeriod = computed(() => {
  const [year, quarter] = vatPeriodKey.value.split("-Q").map(Number);
  return { year, quarter };
});
const overview = computed(() =>
  calculateOverviewData({
    ledgerEntries: ledgerEntries.value,
    ledgerAccounts,
    vatPeriod: vatPeriod.value,
    fiscalYear: accountRoleSettings.value.fiscalYear,
  }),
);
const displayAmount = (value) =>
  startDataLoading.value
    ? "Laden…"
    : startDataLoadError.value
      ? "—"
      : money(value);
const wholeEuro = new Intl.NumberFormat("nl-NL", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 0,
});
const displayRoundedAmount = (value) =>
  startDataLoading.value
    ? "Laden…"
    : startDataLoadError.value
      ? "—"
      : wholeEuro.format(value);
const vatClosingError = computed(() => {
  const report = overview.value.vatReport;
  if (startDataLoading.value) return "De administratie wordt nog geladen.";
  if (startDataLoadError.value) return "De administratie is niet beschikbaar.";
  if (report.closed) {
    return `Deze kwartaalstaat is al afgesloten met boeking ${report.closingBookNumber}.`;
  }
  if (!report.periodEnded) {
    return `${report.quarterLabel} loopt nog tot en met ${shortDate(report.quarterEnd)}; afsluiten kan daarna.`;
  }
  if (report.missingAccounts.length) {
    return `Ontbrekende grootboekrekeningen: ${report.missingAccounts.join(", ")}.`;
  }
  if (Math.abs(report.reconciliationDifferenceCents) > 10) {
    return `Het niet-afgeronde verschil met BTWX is ${money(Math.abs(report.reconciliationDifference))}. Controleer de btw-boeking; dit verschil moet maximaal € 0,10 zijn.`;
  }
  if (
    ![
      report.salesHighVatRounded,
      report.salesLowVatRounded,
      report.recoverableVatRounded,
      report.vatSettlementDifference,
    ].some((amount) => Math.round(Number(amount) * 100) !== 0)
  ) {
    return "Er zijn geen btw-bedragen om af te sluiten.";
  }
  return "";
});
const canCloseVatQuarter = computed(
  () => !vatClosingError.value && !vatCloseSaving.value,
);
const vatClosingStatus = computed(() => {
  if (vatClosingError.value) return vatClosingError.value;
  if (overview.value.vatReport.vatSettlementDifferenceCents) {
    return `Afrondingsverschil ${money(Math.abs(overview.value.vatReport.vatSettlementDifference))} wordt naar VSCH geboekt.`;
  }
  return "BTWX sluit aan op de berekende kwartaalstaat.";
});
async function requestVatQuarterClose() {
  if (!canCloseVatQuarter.value) return;
  const report = overview.value.vatReport;
  const differenceNotice = report.vatSettlementDifferenceCents
    ? ` Het verschil van ${money(Math.abs(report.vatSettlementDifference))} wordt op VSCH geboekt.`
    : "";
  if (
    !window.confirm(
      `De btw-staat ${report.quarterLabel} afsluiten? Het netto bedrag ${wholeEuro.format(report.netVatRounded)} wordt op BTWV geboekt.${differenceNotice}`,
    )
  )
    return;
  await closeVatQuarter(report);
}

loadFiledVatReturns();
const vatReturnFiled = computed(() =>
  Boolean(filedVatReturns.value?.includes(overview.value.vatReport.closingBookNumber)),
);
const isLatestClosedVatQuarter = computed(() => {
  const index = (number) => {
    const match = /^BTW-Q([1-4])-(\d{4})$/.exec(number);
    return match ? Number(match[2]) * 4 + Number(match[1]) : 0;
  };
  const current = index(overview.value.vatReport.closingBookNumber);
  return !ledgerEntries.value.some((entry) => index(entry.number) > current);
});

async function requestVatReturnFiled() {
  const report = overview.value.vatReport;
  if (
    !window.confirm(
      `Is de aangifte ${report.quarterLabel} ingediend? Daarna kan de afsluiting niet meer ongedaan worden gemaakt.`,
    )
  )
    return;
  await markVatReturnFiled(report);
}

async function requestVatQuarterReopen() {
  const report = overview.value.vatReport;
  if (
    !window.confirm(
      `De afsluiting van ${report.quarterLabel} ongedaan maken? De afsluitboeking wordt verwijderd. Doe dit alleen als de aangifte nog niet is ingediend.`,
    )
  )
    return;
  await reopenVatQuarter(report);
}
</script>

<template>
  <div class="no-print mb-4">
    <h1 class="text-center text-3xl font-semibold tracking-[-1.1px]">
      Rapportages
    </h1>
  </div>
  <section class="no-print panel text-(--color-primary) m-auto mb-5 flex max-w-6xl flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-5">
    <div>
      <p class="text-primary text-xl font-semibold">Grootboek {{ accountRoleSettings.fiscalYear }}</p>
      <p class="text-sm">Alle geboekte grootboekrekeningen, elk op een nieuwe pagina.</p>
    </div>
    <button
      type="button"
      class="button rounded-lg border px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
      :disabled="Boolean(ledgerPdfLoading || startDataLoading || startDataLoadError || accountRoleSettingsLoading || accountRoleSettingsLoadError)"
      @click="downloadLedgerPdf">
      {{ ledgerPdfLoading ? "PDF maken…" : "Grootboek downloaden / PDF" }}
    </button>
  </section>
  <section
    class="vat-panel text-(--color-primary) panel m-auto mb-5 max-w-6xl rounded-xl border border-slate-200/80 bg-white p-5">
    <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div>
        <p class="text-(--color-primary) text-2xl font-semibold">
          BTW-kwartaalstaat {{ overview.vatReport.quarterLabel }}
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <label class="flex items-center gap-2 text-base">
          Periode
          <select
            v-model="vatPeriodKey"
            class="rounded-md border border-slate-300 bg-white px-2 py-2">
            <option
              v-for="period in vatPeriodOptions"
              :key="period.key"
              :value="period.key">
              {{ period.label }}
            </option>
          </select>
        </label>
        <button
          class="primary-button rounded-lg border px-4 py-2 text-base font-semibold transition disabled:cursor-not-allowed disabled:opacity-50"
          :disabled="!canCloseVatQuarter"
          @click="requestVatQuarterClose">
          {{
            vatCloseSaving
              ? "Bezig met afsluiten…"
              : overview.vatReport.closed
                ? "Kwartaal afgesloten"
                : "Sluit kwartaal af"
          }}
        </button>
      </div>
    </div>

    <div
      v-if="overview.vatReport.closed"
      class="mb-4 flex flex-wrap items-center justify-end gap-2 text-sm">
      <p v-if="filedVatReturnsError" role="alert" class="text-red-700">
        {{ filedVatReturnsError }}
      </p>
      <p v-else-if="vatReturnFiled">Aangifte ingediend; de afsluiting is definitief.</p>
      <template v-else-if="filedVatReturns">
        <button
          type="button"
          class="button rounded-lg border px-3 py-2 font-semibold disabled:cursor-not-allowed disabled:opacity-50"
          :disabled="vatCloseSaving || !isLatestClosedVatQuarter"
          :title="isLatestClosedVatQuarter ? '' : 'Alleen het laatst afgesloten kwartaal kan ongedaan worden gemaakt.'"
          @click="requestVatQuarterReopen">
          Afsluiting ongedaan maken
        </button>
        <button
          type="button"
          class="primary-button rounded-lg border px-3 py-2 font-semibold disabled:cursor-not-allowed disabled:opacity-50"
          :disabled="vatCloseSaving"
          @click="requestVatReturnFiled">
          Aangifte ingediend
        </button>
      </template>
    </div>

    <div class="overflow-x-auto">
      <table class="min-w-232 w-full text-base">
        <thead>
          <tr class="border-b border-slate-200 text-left text-base">
            <th class="py-2 pr-4 font-bold">Omschrijving</th>
            <th class="px-4 py-2 text-right font-bold">Omzet</th>
            <th class="px-4 py-2 text-right font-bold">BTW</th>
          </tr>
        </thead>
        <tbody>
          <tr class="border-b border-slate-100">
            <td class="py-2 pr-4">Omzet hoog (21%)</td>
            <td class="px-4 py-2 text-right">
              {{
                displayRoundedAmount(overview.vatReport.salesHighBaseRounded)
              }}
            </td>
            <td class="px-4 py-2 text-right">
              {{ displayRoundedAmount(overview.vatReport.salesHighVatRounded) }}
            </td>
          </tr>
          <tr class="border-b border-slate-100">
            <td class="py-2 pr-4">Omzet laag (9%)</td>
            <td class="px-4 py-2 text-right">
              {{ displayRoundedAmount(overview.vatReport.salesLowBaseRounded) }}
            </td>
            <td class="px-4 py-2 text-right">
              {{ displayRoundedAmount(overview.vatReport.salesLowVatRounded) }}
            </td>
          </tr>
          <tr class="border-b border-slate-900">
            <td class="py-2 pr-4">BTW te vorderen</td>
            <td class="px-4 py-2 text-right"></td>
            <td class="px-4 py-2 text-right"></td>
            <td class="px-4 py-2 text-right">
              {{
                displayRoundedAmount(overview.vatReport.recoverableVatRounded)
              }}
            </td>
          </tr>
          <tr class="border-b border-t border-slate-900 font-semibold">
            <td class="py-3 pr-4">
              {{
                overview.vatReport.netVatRounded < 0
                  ? "Eindbedrag te ontvangen"
                  : "Eindbedrag af te dragen"
              }}
            </td>
            <td class="px-4 py-3 text-right">
              {{
                displayRoundedAmount(overview.vatReport.salesBaseTotalRounded)
              }}
            </td>
            <td class="px-4 py-3 text-right">—</td>
            <td class="px-4 py-3 text-right">
              {{ displayRoundedAmount(overview.vatReport.netVatRounded) }}
            </td>
            <td class="py-3 pl-4 text-right">—</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-if="overview.vatReport.carryOverCents" class="mt-3 text-base">
      Inclusief correctie eerdere kwartalen:
      {{ money(Math.abs(overview.vatReport.carryOver)) }}
      {{ overview.vatReport.carryOverCents < 0 ? "extra te vorderen" : "extra af te dragen" }}.
    </p>
    <div class="mt-3 flex justify-between text-base">
      <p
        class="" :class="
          Math.abs(overview.vatReport.reconciliationDifferenceCents) > 10
            ? 'text-red-700'
            : 'text-(--color-primary)'
        ">
        {{ vatClosingStatus }}
      </p>
      <p class="">
        De bedragen overnemen in het formulier op de
        <a
          href="https://mijnzakelijk.belastingdienst.nl/tmx-aik-web/inloggen?flowId=uskvbxNknt"
          target="_blank"
          class="text-(--color-primary) underline"
          >website van de belastingdienst</a
        >
      </p>
    </div>
  </section>

  <section
    class="annual-report text-(--color-primary) panel m-auto mb-5 max-w-6xl rounded-xl border border-slate-200/80 bg-white">
    <div
      class="no-print flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 px-6 py-5">
      <div>
        <p
          class="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
          Jaarverslag
        </p>
        <h2 class="mt-1 text-2xl font-semibold">{{ annualReport.year }}</h2>
      </div>
      <button
        type="button"
        class="primary-button inline-flex h-10 items-center rounded-lg border px-4 text-sm font-semibold"
        @click="printAnnualReport">
        Jaarverslag afdrukken / PDF
      </button>
    </div>

    <div class="annual-cover page-break py-2">
      <div class="flex items-center justify-between gap-2">
        <div>
          <img
            v-if="companyDetails.bedrijfslogo"
            :src="companyDetails.bedrijfslogo"
            :alt="`Logo ${companyDetails.bedrijfsnaam || 'bedrijf'}`"
            class="annual-company-logo mb-6 h-52 w-52 object-contain object-left" />
          <p
            v-else
            class="text-sm font-semibold uppercase tracking-[0.22em] text-slate-500">
            {{ companyDetails.bedrijfsnaam || "Houdboek" }}
          </p>
        </div>
        <div class="text-right text-sm leading-6">
          <p v-if="companyDetails.btw_nummer">
            BTWnr {{ companyDetails.btw_nummer }}
          </p>
          <p v-if="companyDetails.kvk_nummer">
            KvK nr: {{ companyDetails.kvk_nummer }}
          </p>
          <p>{{ companyDetails.straat + " " + companyDetails.huisnummer }}</p>

          <p>{{ companyDetails.postcode + " " + companyDetails.plaats }}</p>
        </div>
      </div>
      <div class="annual-cover-footer mt-24 text-center text-sm text-slate-500">
        <p class="mt-20 text-center text-4xl font-semibold">Jaarverslag</p>
        <p class="mt-1 text-center text-2xl font-medium">
          {{ annualReport.year }}
        </p>
      </div>
    </div>

    <div class="annual-page px-8 py-8">
      <header class="annual-page-header">
        <img
          v-if="companyDetails.bedrijfslogo"
          :src="companyDetails.bedrijfslogo"
          :alt="`Logo ${companyDetails.bedrijfsnaam || 'bedrijf'}`"
          class="annual-page-logo" />
        <span v-else class="annual-page-company">
          {{ companyDetails.bedrijfsnaam || "Houdboek" }}
        </span>
        <span class="annual-page-title">JAARVERSLAG</span>
        <span class="annual-page-year">{{ annualReport.year }}</span>
      </header>
      <h3 class="mb-5 border-b border-slate-900 pb-2 text-3xl font-semibold">
        Balans
      </h3>
      <div class="grid gap-8 md:grid-cols-2">
        <div>
          <h4 class="mb-1 text-lg font-semibold">ACTIVA</h4>
          <table class="w-full text-sm">
            <thead>
              <tr class="border-b border-slate-300">
                <th class="py-1 text-left font-semibold"></th>
                <th class="py-1 text-right font-semibold">
                  01-01-{{ annualReport.year }}
                </th>
                <th class="py-1 text-right font-semibold">
                  31-12-{{ annualReport.year }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="item in annualReport.assets"
                :key="item.code"
                class="border-b border-slate-100">
                <td class="py-1 pr-3">{{ item.name }}</td>
                <td class="py-1 text-right">{{ reportMoney(item.opening) }}</td>
                <td class="py-1 text-right">{{ reportMoney(item.current) }}</td>
              </tr>
              <tr v-if="!annualReport.assets.length">
                <td colspan="3" class="py-3 text-slate-500">
                  Geen balansrekeningen gevonden
                </td>
              </tr>
              <tr class="border-t border-slate-900 font-semibold">
                <td class="py-3">Totale activa</td>
                <td class="py-3 text-right">
                  {{ reportMoney(annualReport.totalAssetsOpening) }}
                </td>
                <td class="py-3 text-right">
                  {{ reportMoney(annualReport.totalAssetsCurrent) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <div class="mt-5">
        <h4 class="mb-2 text-lg font-semibold">Openstaande debiteuren</h4>
        <table class="w-full text-sm">
          <tbody>
            <tr
              v-for="party in openDebtors"
              :key="party.key"
              class="border-b border-slate-100">
              <td class="py-1 pr-3">{{ party.naam }}</td>
              <td class="py-1 text-right">{{ reportMoney(party.balance) }}</td>
            </tr>
            <tr v-if="!openingBalancesAvailable">
              <td colspan="2" class="py-2 text-slate-500">
                Openingsbalansen niet beschikbaar
              </td>
            </tr>
            <tr v-else-if="!openDebtors.length">
              <td colspan="2" class="py-2 text-slate-500">
                Geen openstaande debiteuren
              </td>
            </tr>
            <tr v-else class="border-t border-slate-900 font-semibold">
              <td class="py-2">Totaal openstaand</td>
              <td class="py-2 text-right">
                {{
                  debtorOpenTotal == null
                    ? "—"
                    : reportMoney(debtorOpenTotal)
                }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <footer class="annual-page-footer"></footer>
    </div>
    <div class="annual-page px-8 py-8">
      <header class="annual-page-header">
        <img
          v-if="companyDetails.bedrijfslogo"
          :src="companyDetails.bedrijfslogo"
          :alt="`Logo ${companyDetails.bedrijfsnaam || 'bedrijf'}`"
          class="annual-page-logo" />
        <span v-else class="annual-page-company">
          {{ companyDetails.bedrijfsnaam || "Houdboek" }}
        </span>
        <span class="annual-page-title">JAARVERSLAG</span>
        <span class="annual-page-year">{{ annualReport.year }}</span>
      </header>
      <h4 class="mb-3 text-lg font-semibold">PASSIVA</h4>
      <table class="w-full text-sm">
        <thead>
          <tr class="border-b border-slate-300">
            <th class="py-1 text-left font-semibold"></th>
            <th class="py-1 text-right font-semibold">
              01-01-{{ annualReport.year }}
            </th>
            <th class="py-1 text-right font-semibold">
              31-12-{{ annualReport.year }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="item in annualReport.liabilities"
            :key="item.code"
            class="border-b border-slate-100">
            <td class="py-1 pr-3">{{ item.name }}</td>
            <td class="py-1 text-right">{{ reportMoney(item.opening) }}</td>
            <td class="py-1 text-right">{{ reportMoney(item.current) }}</td>
          </tr>
          <tr v-if="!annualReport.liabilities.length">
            <td colspan="3" class="py-1 text-slate-500">
              Geen passiva gevonden
            </td>
          </tr>
          <tr class="border-t border-slate-900 font-semibold">
            <td class="py-3">Totaal passiva</td>
            <td class="py-3 text-right">
              {{ reportMoney(annualReport.totalLiabilitiesOpening) }}
            </td>
            <td class="py-3 text-right">
              {{ reportMoney(annualReport.totalLiabilitiesCurrent) }}
            </td>
          </tr>
        </tbody>
      </table>
      <div class="mt-5">
        <h4 class="mb-2 text-lg font-semibold">Openstaande crediteuren</h4>
        <table class="w-full text-sm">
          <tbody>
            <tr
              v-for="party in openCreditors"
              :key="party.key"
              class="border-b border-slate-100">
              <td class="py-1 pr-3">{{ party.naam }}</td>
              <td class="py-1 text-right">{{ reportMoney(party.balance) }}</td>
            </tr>
            <tr v-if="!openingBalancesAvailable">
              <td colspan="2" class="py-2 text-slate-500">
                Openingsbalansen niet beschikbaar
              </td>
            </tr>
            <tr v-else-if="!openCreditors.length">
              <td colspan="2" class="py-2 text-slate-500">
                Geen openstaande crediteuren
              </td>
            </tr>
            <tr v-else class="border-t border-slate-900 font-semibold">
              <td class="py-2">Totaal openstaand</td>
              <td class="py-2 text-right">
                {{
                  creditorOpenTotal == null
                    ? "—"
                    : reportMoney(creditorOpenTotal)
                }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <footer class="annual-page-footer"></footer>
    </div>

    <div class="annual-page px-8 py-8">
      <header class="annual-page-header">
        <img
          v-if="companyDetails.bedrijfslogo"
          :src="companyDetails.bedrijfslogo"
          :alt="`Logo ${companyDetails.bedrijfsnaam || 'bedrijf'}`"
          class="annual-page-logo" />
        <span v-else class="annual-page-company">
          {{ companyDetails.bedrijfsnaam || "Houdboek" }}
        </span>
        <span class="annual-page-title">JAARVERSLAG</span>
        <span class="annual-page-year">{{ annualReport.year }}</span>
      </header>
      <h3 class="mb-5 border-b border-slate-900 pb-2 text-3xl font-semibold">
        Winst en verlies
      </h3>
      <div class="grid grid-cols-1 gap-8">
        <div>
          <h4 class="mb-3 text-xl font-semibold">KOSTEN</h4>
          <table class="w-full text-sm">
            <tbody>
              <tr
                v-for="item in annualReport.costs"
                :key="item.code"
                class="border-b border-slate-100">
                <td class="py-1 pr-3">{{ item.name }}</td>
                <td class="py-1 text-right">{{ reportMoney(item.amount) }}</td>
              </tr>
              <tr v-if="!annualReport.costs.length">
                <td class="py-1 text-slate-500">Geen kosten gevonden</td>
              </tr>
              <tr class="border-t border-slate-900 font-semibold">
                <td class="py-1">Totale kosten</td>
                <td class="py-1 text-right">
                  {{ reportMoney(annualReport.totalCosts) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <footer class="annual-page-footer"></footer>
    </div>
    <div class="annual-page px-8 py-8">
      <header class="annual-page-header">
        <img
          v-if="companyDetails.bedrijfslogo"
          :src="companyDetails.bedrijfslogo"
          :alt="`Logo ${companyDetails.bedrijfsnaam || 'bedrijf'}`"
          class="annual-page-logo" />
        <span v-else class="annual-page-company">
          {{ companyDetails.bedrijfsnaam || "Houdboek" }}
        </span>
        <span class="annual-page-title">JAARVERSLAG</span>
        <span class="annual-page-year">{{ annualReport.year }}</span>
      </header>
      <h4 class="mb-3 text-xl font-semibold">INKOMSTEN</h4>
      <table class="w-full text-sm">
        <tbody>
          <tr
            v-for="item in annualReport.revenues"
            :key="item.code"
            class="border-b border-slate-100">
            <td class="py-1 pr-3">{{ item.name }}</td>
            <td class="py-1 text-right">{{ reportMoney(item.amount) }}</td>
          </tr>
          <tr v-if="!annualReport.revenues.length">
            <td class="py-1 text-slate-500">Geen inkomsten gevonden</td>
          </tr>
          <tr class="border-t border-slate-900 font-semibold">
            <td class="py-1">Totale inkomsten</td>
            <td class="py-1 text-right">
              {{ reportMoney(annualReport.totalRevenue) }}
            </td>
          </tr>
          <tr class="border-t-2 border-slate-900 text-lg font-semibold">
            <td class="py-1">Winst</td>
            <td class="py-1 text-right">
              {{ reportMoney(annualReport.result) }}
            </td>
          </tr>
        </tbody>
      </table>
      <footer class="annual-page-footer"></footer>
    </div>
  </section>

</template>
