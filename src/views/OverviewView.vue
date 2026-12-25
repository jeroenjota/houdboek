<script setup>
import { computed, inject } from "vue";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Clock3,
  FileCheck2,
  Landmark,
  Plus,
} from "@lucide/vue";
import { calculateOverviewData } from "../overviewData.mjs";

const {
  showInvoiceModal,
  todayLabel,
  invoices,
  ledgerEntries,
  ledgerAccounts,
  bankImportEntries,
  yearBankEntries,
  accountRoleSettings,
  openingBalancesAvailable,
  bankImportLoadError,
  bankImportLoading,
  creditorOpenTotal,
  money,
  shortDate,
  statusClass,
  startDataLoading,
  startDataLoadError,
  resetInvoiceForm,
  navigate,
} = inject("bookkeeping");

const overview = computed(() =>
  calculateOverviewData({
    invoices: invoices.value,
    ledgerEntries: ledgerEntries.value,
    ledgerAccounts,
    bankTransactions: yearBankEntries.value,
    fiscalYear: accountRoleSettings.value.fiscalYear,
    openingBalancesAvailable: openingBalancesAvailable.value,
  }),
);
const dashboardUnavailable = computed(
  () => startDataLoading.value || Boolean(startDataLoadError.value),
);
const displayAmount = (value) =>
  startDataLoading.value
    ? "Laden…"
    : startDataLoadError.value
      ? "—"
      : money(value);
const overviewMonth = computed(() => {
  const now = new Date();
  const year = accountRoleSettings.value.fiscalYear;
  return new Date(year, year < now.getFullYear() ? 11 : year > now.getFullYear() ? 0 : now.getMonth(), 1);
});
const cashflowMax = computed(() => {
  const highest = Math.max(
    0,
    ...overview.value.months.flatMap((item) => [item.income, item.expenses]),
  );
  if (!highest) return 1000;
  const magnitude = 10 ** Math.floor(Math.log10(highest));
  const normalized = highest / magnitude;
  const rounded =
    normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return rounded * magnitude;
});
const chartPaths = computed(() => {
  const pointsFor = (key) =>
    overview.value.months.map((item, index) => {
      const x = (640 / (overview.value.months.length - 1)) * index;
      const y = 145 - (item[key] / cashflowMax.value) * 125;
      return [x.toFixed(1), y.toFixed(1)];
    });
  const line = (points) =>
    points.map(([x, y], index) => `${index ? "L" : "M"}${x} ${y}`).join(" ");
  const area = (points) => `${line(points)} L640 145 L0 145 Z`;
  const income = pointsFor("income");
  const expenses = pointsFor("expenses");
  return {
    incomeLine: line(income),
    incomeArea: area(income),
    expenseLine: line(expenses),
    expenseArea: area(expenses),
  };
});
const cashflowNet = computed(() =>
  overview.value.months.reduce(
    (sum, item) => sum + item.income - item.expenses,
    0,
  ),
);
const compactMoney = new Intl.NumberFormat("nl-NL", {
  style: "currency",
  currency: "EUR",
  notation: "compact",
  maximumFractionDigits: 0,
});
const quarterVatDescription = computed(() => {
  if (overview.value.vatReserve === null) return "BTWX ontbreekt in het grootboek";
  if (overview.value.vatReserve === 0) return "BTWX · geen saldo";
  return overview.value.vatReserve < 0
    ? "geschat te ontvangen"
    : "geschat af te dragen";
});
const displayVatAmount = computed(() => {
  if (startDataLoading.value) return "Laden…";
  if (startDataLoadError.value || overview.value.vatReserve === null)
    return "—";
  return money(Math.abs(overview.value.vatReserve));
});
</script>

<template>
  <div class="mb-4 flex flex-wrap items-end justify-between gap-4">
    <h1 class="text-[27px] font-semibold tracking-[-1.1px]">
      Financieel overzicht {{ accountRoleSettings.fiscalYear }}
    </h1>
    <p class="text-(--color-surface) mb-1.5 font-medium">
      {{ todayLabel }}
    </p>
    <button
      class="primary-button text-(--color-surface) hover:bg-(--color-hover) flex h-10 items-center gap-2 rounded-lg border px-4 text-xs font-semibold transition"
      @click="
        resetInvoiceForm();
        showInvoiceModal = true;
      ">
      <Plus :size="16" /> Nieuwe factuur
    </button>
  </div>

  <p
    v-if="startDataLoadError"
    class="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700"
    role="alert">
    De administratiegegevens konden niet worden geladen. Controleer de
    API-verbinding.
  </p>

  <p v-if="!startDataLoading && !startDataLoadError && !openingBalancesAvailable"
    class="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
    De beginstanden voor dit boekjaar zijn nog niet geïnitialiseerd. Saldi zijn niet beschikbaar.
  </p>

  <div class="mb-5 grid grid-cols-12 gap-4">
    <article
      class="stat-card rounded-xl border border-slate-200/80 bg-white p-3 sm:col-span-2 xl:col-span-2">
      <div class="mb-4 flex flex-wrap items-center justify-between">
        <span class="stat-icon text-(--color-primary) text-2xl">Omzet</span>
        <span class="text-xl font-semibold tracking-[-1px] text-green-800">
          {{ displayAmount(overview.yearRevenue) }}
        </span>
      </div>
      <div class="mb-4 flex flex-wrap items-center justify-between">
        <span class="stat-icon text-(--color-primary) text-xl">Kosten</span>
        <span class="text-xl font-semibold tracking-[-1px] text-red-800">
          {{ displayAmount(overview.yearExpenses) }}
        </span>
      </div>
      <div class="mb-4 flex flex-wrap items-center justify-between text-2xl">
        <span
          v-if="overview.provisionalResult >= null"
          class="stat-icon text-(--color-primary)"
          >Winst</span
        >
        <span v-else class="stat-icon text-(--color-primary) text-xl"
          >Verlies</span
        >
        <span
          class="text-xl font-semibold tracking-[-1px]"
          :class="
            overview.provisionalResult > 0 ? 'text-green-800' : 'text-red-800'
          ">
          {{ displayAmount(overview.provisionalResult) }}
        </span>
      </div>
    </article>

    <article
      class="text-(--color-primary) stat-card col-span-4 rounded-xl border border-slate-200/80 bg-white p-3">
      <div class="mb-4 grid grid-cols-4 items-center gap-x-3 gap-y-3">
        <span class="text-(--color-primary) text-2xl font-medium">Balans</span>
        <span class="text-(--color-primary) text-right">Debet</span>
        <span class="text-(--color-primary) text-right">Credit</span>
        <span class="text-(--color-primary) text-right">Saldo</span>

        <span class="text-(--color-primary) mb-3 text-xl">Opening</span>
        <span class="text-right text-base font-semibold">{{
          displayAmount(overview.balanceTotals.beginningDebit)
        }}</span>
        <span class="text-right text-base font-semibold">{{
          displayAmount(overview.balanceTotals.beginningCredit)
        }}</span>
        <span class="text-right text-sm font-semibold">{{
          displayAmount(overview.balanceTotals.beginningBalance)
        }}</span>

        <span class="text-(--color-primary) text-xl">Actueel</span>
        <span class="text-right text-base font-semibold">{{
          displayAmount(overview.balanceTotals.currentDebit)
        }}</span>
        <span class="text-right text-base font-semibold">{{
          displayAmount(overview.balanceTotals.currentCredit)
        }}</span>
        <span class="text-right text-base font-semibold">
          {{ displayAmount(overview.balanceTotals.currentBalance) }}
        </span>
      </div>
    </article>

    <article
      class="stat-card col-span-3 rounded-xl border border-slate-200/80 bg-white p-3">
      <div class="mb-5 flex items-center justify-between text-xl">
        <span class="text-(--color-primary) font-medium">Te ontvangen</span>
        <span class="text-(--color-primary) font-medium">Te betalen</span>

        <span class="stat-icon bg-[#f8f1e7] text-[#a47b3f]"
          ><Clock3 :size="15"
        /></span>
      </div>
      <div class="text-(--color-primary) grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <p class="mt-1 text-center text-base font-semibold tracking-[-1px]">
            {{ displayAmount(overview.openAmount) }}
          </p>
          <p class="text-(--color-primary) mt-1 text-center text-xs">
            {{
              dashboardUnavailable
                ? "—"
                : `${overview.openInvoiceCount} facturen`
            }}
            <br />
            {{
              dashboardUnavailable
                ? "Openstaande verkoopfacturen"
                : `${overview.overdueInvoiceCount} te laat`
            }}
            <br />Actuele status, alle boekjaren
          </p>
        </div>
        <div>
          <p class="mt-1 text-center text-base font-semibold tracking-[-1px]">
            {{ displayAmount(creditorOpenTotal) }}
          </p>
        </div>
      </div>
    </article>

    <article
      class="stat-card col-span-2 rounded-xl border border-slate-200/80 bg-white p-3">
      <div class="mb-5 flex items-center justify-between">
        <span class="text-(--color-primary) font-medium">
          {{
            new Intl.DateTimeFormat("nl-NL", { month: "long" })
              .format(overviewMonth)
              .toLocaleUpperCase()
          }}
        </span>
        <span class="stat-icon bg-[#f4eeee] text-[#a46f6a]"
          ><ArrowDownRight :size="15"
        /></span>
      </div>
      <div class="text-(--color-primary) flex items-end justify-between gap-2">
        <span class="text-base font-semibold">Ontvangsten: </span>
        <span class="font-semibold">{{ displayAmount(overview.monthRevenue) }}</span>
      </div>
      <div
        class="text-(--color-primary) mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
        <span class="text-base font-semibold tracking-[-1px]">Uitgaven: </span>
        <span>{{ displayAmount(overview.monthExpenses) }} </span>
      </div>
    </article>

    <article
      class="text-(--color-primary) stat-card rounded-xl border border-slate-200/80 bg-white p-3">
      <div class="mb-1 flex items-center justify-between">
        <span class="text-(--color-primary) text-2xl font-medium">Btw</span>
        <span class="stat-icon bg-[#eeeff7] text-[#6e709d]"
          ><Landmark :size="15"
        /></span>
      </div>
      <p class="mb-4 text-center font-medium">{{
        overview.quarterLabel
      }}</p>
      <div class="flex items-end justify-center gap-2">
        <span class="font-semiboldtracking-[-1px] text-center text-base">
          {{ displayVatAmount }}
        </span>
      </div>
      <p class="mt-1 text-center text-xs">
        {{ quarterVatDescription }}
      </p>
    </article>
  </div>

  <div class="mb-5 grid grid-cols-1 gap-5 xl:grid-cols-[1.55fr_1fr]">
    <section
      class="panel rounded-xl border border-slate-200/80 bg-white p-3 sm:p-6">
      <div class="text-(--color-primary) mb-5 flex items-start justify-between">
        <div>
          <p class="text-(--color-primary) text-base font-semibold">
            Inkomsten & uitgaven
          </p>
          <p class="mt-1 text-xs">Bankmutaties</p>
        </div>
        <span
          class="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium">
          Zes maanden in dit boekjaar
        </span>
      </div>
      <div class="text-(--color-primary) mb-4 flex items-center gap-4 text-xs">
        <span class="flex items-center gap-1.5"
          ><i class="legend-dot bg-[#486b54]"></i>Inkomsten</span
        >
        <span class="flex items-center gap-1.5"
          ><i class="legend-dot bg-[#d9e2d9]"></i>Uitgaven</span
        >
        <span class="ml-auto text-xs font-semibold">
          {{
            bankImportLoading || bankImportLoadError ? "—" : money(cashflowNet)
          }}
          <span class="font-normal">netto</span>
        </span>
      </div>
      <div class="text-(--color-primary) chart-wrap h-47.5 relative">
        <div
          class="chart-grid absolute inset-0 flex flex-col justify-between pb-6">
          <span v-for="tick in 5" :key="tick">
            {{ compactMoney.format((cashflowMax * (5 - tick)) / 4) }}
          </span>
        </div>
        <svg
          class="chart-svg h-41 absolute inset-y-0 right-0 w-[calc(100%-42px)] overflow-visible"
          viewBox="0 0 640 164"
          preserveAspectRatio="none"
          aria-label="Bankinkomsten en bankuitgaven van de afgelopen zes maanden">
          <defs>
            <linearGradient
              id="overview-income-area"
              x1="0"
              x2="0"
              y1="0"
              y2="1">
              <stop offset="0" stop-color="#597b62" stop-opacity=".16" />
              <stop offset="1" stop-color="#597b62" stop-opacity="0" />
            </linearGradient>
          </defs>
          <path :d="chartPaths.incomeArea" fill="url(#overview-income-area)" />
          <path :d="chartPaths.expenseArea" fill="#eaf0e9" opacity=".8" />
          <path
            :d="chartPaths.incomeLine"
            fill="none"
            stroke="#57785e"
            stroke-width="2.5"
            vector-effect="non-scaling-stroke" />
          <path
            :d="chartPaths.expenseLine"
            fill="none"
            stroke="#bdcbbd"
            stroke-width="2"
            vector-effect="non-scaling-stroke" />
        </svg>
        <div
          class="chart-months absolute bottom-0 right-0 flex w-[calc(100%-42px)] justify-between">
          <span v-for="item in overview.months" :key="item.key">{{
            item.label
          }}</span>
        </div>
      </div>
      <p v-if="bankImportLoading" class="text-(--color-primary) mt-2 text-xs">
        Bankmutaties laden…
      </p>
      <p
        v-else-if="bankImportLoadError"
        class="mt-2 text-xs text-red-600"
        role="alert">
        Bankmutaties konden niet worden geladen.
      </p>
      <p
        v-else-if="!yearBankEntries.length"
        class="text-(--color-primary) mt-2 text-xs">
        Nog geen bankmutaties beschikbaar.
      </p>
    </section>

    <section
      class="text-(--color-primary) panel rounded-xl border border-slate-200/80 bg-white p-3">
      <div class="mb-4 flex items-start justify-between">
        <div>
          <p class="text-2xl font-semibold">Laatste facturen</p>
          <p class="text-(--color-primary) mt-1 text-sm">
            Meest recente verkoopfacturen
          </p>
        </div>
      </div>
      <div
        v-if="overview.recentInvoices.length"
        class="divide-y divide-slate-100">
        <div
          v-for="invoice in overview.recentInvoices"
          :key="invoice.id ?? invoice.number"
          class="py-.5 grid grid-cols-8 items-center gap-3 first:pt-1">
          <span>{{ invoice.number }}</span>
          <span class="col-span-2">{{ invoice.customer }}</span>
          <span class="col-span-2">{{ invoice.due || invoice.date }}</span>
          <span class="text-right">{{
            money(Math.abs(Number(invoice.amount)))
          }}</span>
          <span class="col-span-2 text-center">{{ invoice.status }}</span>
        </div>
      </div>
      <p v-else class="text-(--color-primary) py-6 text-center text-xs">
        {{
          startDataLoading
            ? "Facturen laden…"
            : "Nog geen verkoopfacturen beschikbaar."
        }}
      </p>
      <button
        class="hover:text-(--color-secondary) text-(--color-primary) mt-0 flex w-full items-center justify-center gap-1.5 border-t border-slate-100 pt-3 text-lg font-medium"
        @click="navigate('Facturen')">
        Bekijk alle facturen <ArrowRight :size="12" />
      </button>
    </section>
  </div>

  <div
    class="text-(--color-primary) grid grid-cols-1 gap-5 xl:grid-cols-[1.55fr_1fr]">
    <section
      class="panel rounded-xl border border-slate-200/80 bg-white p-3 sm:p-6">
      <div class="mb-4 flex items-start justify-between">
        <div>
          <p class="text-2xl font-semibold">Laatste bankmutaties</p>
        </div>
        <button
          class="text-(--color-primary) hover:text-(--color-hover) text-xs font-semibold"
          @click="navigate('Bank')">
          Naar bank <ArrowRight :size="12" class="ml-0.5 inline" />
        </button>
      </div>
      <div
        v-if="overview.recentTransactions.length"
        class="divide-y divide-slate-100">
        <div
          v-for="transaction in overview.recentTransactions"
          :key="transaction.id"
          class="flex items-center gap-3 py-1">
          <span class="min-w-0 flex-1 text-lg">
            <span class="text-(--color-primary) mt-0.5 block truncate text-xs">
              {{ shortDate(String(transaction.boekdatum).slice(0, 10)) }}
              {{ transaction.tegenpartij }}
              <template v-if="transaction.omschrijving">
                · {{ transaction.omschrijving }}</template
              >
            </span>
          </span>
          <span
            class="text-xs font-semibold"
            :class="
              transaction.bedrag >= 0 ? 'text-[#4d7457]' : 'text-slate-700'
            ">
            {{
              Number(transaction.bedrag) > 0
                ? "+"
                : Number(transaction.bedrag) < 0
                  ? "−"
                  : ""
            }}
            {{ money(Math.abs(Number(transaction.bedrag))) }}
          </span>
        </div>
      </div>
      <p v-else class="text-(--color-primary) py-6 text-center text-xs">
        {{
          bankImportLoading
            ? "Bankmutaties laden…"
            : bankImportLoadError
              ? "Bankmutaties konden niet worden geladen."
              : "Nog geen bankmutaties beschikbaar."
        }}
      </p>
    </section>

    <section
      class="attention-card rounded-xl border border-[#ebe4d7] bg-[#fbf8f2] p-3 sm:p-6">
      <div class="flex items-start gap-3">
        <div>
          <p class="text-2xl font-semibold">Aandachtspunten</p>
          <p class="text-(--color-primary) mt-1 text-xs leading-relaxed">
            <template v-if="dashboardUnavailable"
              >Openstaande facturen worden geladen.</template
            >
            <template v-else-if="overview.overdueInvoiceCount">
              Er is {{ overview.overdueInvoiceCount }} verkoopfactuur{{
                overview.overdueInvoiceCount === 1 ? "" : "en"
              }}
              te laat.
            </template>
            <template v-else>Alle verkoopfacturen zijn betaald.</template>
          </p>
        </div>
      </div>
      <div
        class="mt-4 flex items-center justify-between border-t border-[#eae3d7] pt-3">
        <span class="text-(--color-primary) text-xs">Nog te ontvangen</span>
        <span class="text-xs font-semibold">{{
          displayAmount(overview.openAmount)
        }}</span>
      </div>
      <button
        class="mt-3 text-xs font-semibold text-[#8b7049]"
        @click="navigate('Facturen')">
        Bekijk openstaande facturen
        <ArrowRight :size="12" class="ml-0.5 inline" />
      </button>
    </section>
  </div>
</template>
