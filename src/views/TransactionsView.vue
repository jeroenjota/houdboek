<script setup>
import { computed, inject, ref } from "vue";
import DataTable from "../components/DataTable.vue";
import FooterInfo from "../components/FooterInfo.vue";
import { Pencil, Plus, Search, Trash2 } from "@lucide/vue";

const {
  showJournalModal,
  journalQuery,
  ledgerAccounts,
  money,
  shortDate,
  journalTotals,
  accountTotals,
  externalBalances,
  debtorOpenTotal,
  creditorOpenTotal,
  filteredLedgerRows,
  editInvoice,
  editJournalEntry,
  removeJournalEntry,
  resetJournalForm,
} = inject("bookkeeping");

const sortColumn = ref("date");
const sortDirection = ref("asc");

function sortBy(column) {
  if (sortColumn.value === column) {
    sortDirection.value = sortDirection.value === "asc" ? "desc" : "asc";
    return;
  }
  sortColumn.value = column;
  sortDirection.value = "asc";
}

function sortIndicator(column) {
  if (sortColumn.value !== column) return "↕";
  return sortDirection.value === "asc" ? "↑" : "↓";
}

function ariaSort(column) {
  if (sortColumn.value !== column) return "none";
  return sortDirection.value === "asc" ? "ascending" : "descending";
}

const sortedLedgerRows = computed(() => {
  const groups = [];
  for (const line of filteredLedgerRows.value) {
    if (line.lineIndex === 0 || groups.length === 0) groups.push({ rows: [] });
    groups[groups.length - 1].rows.push(line);
  }

  const groupValue = (group) => {
    const rows = group.rows;
    switch (sortColumn.value) {
      case "number":
        return rows[0].number;
      case "code":
        return rows[0].code;
      case "sequence":
        return Number(rows[0].sequence ?? 0);
      case "description":
        return rows.map((row) => row.description).join(" ");
      case "account":
        return rows.map((row) => `${row.rekNr} ${row.account}`).join(" ");
      case "external":
        return rows
          .map((row) => row.externalName)
          .filter(Boolean)
          .join(" ");
      case "debit":
      case "credit":
        return rows.reduce(
          (sum, row) => sum + (Number(row[sortColumn.value]) || 0),
          0,
        );
      case "vatRate":
        return rows[0].vatRate;
      case "vatAmount":
        return rows.reduce(
          (sum, row) => sum + (Number(row.vatAmount) || 0),
          0,
        );
      default:
        return rows[0].date;
    }
  };

  return groups
    .slice()
    .sort((left, right) => {
      const leftValue = groupValue(left);
      const rightValue = groupValue(right);
      const result =
        typeof leftValue === "number" && typeof rightValue === "number"
          ? leftValue - rightValue
          : String(leftValue ?? "").localeCompare(
              String(rightValue ?? ""),
              "nl-NL",
              { numeric: true, sensitivity: "base" },
            );
      return sortDirection.value === "asc" ? result : -result;
    })
    .flatMap((group) =>
      group.rows.map((row, lineIndex) => ({
        ...row,
        lineIndex,
        showGroupBorder: lineIndex === group.rows.length - 1,
      })),
    );
});
</script>

<template>
  <div class="flex h-[calc(100dvh-5.25rem)] min-h-0 flex-col">
    <header
      class="mb-2 flex shrink-0 flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="text-2xl font-semibold tracking-[-1.1px]">Transacties</h1>
      </div>
      <div class="flex flex-row items-center gap-2">
        <label
          class="border-(--color-border) bg-(--color-input-bg) flex h-9 items-center gap-2 rounded-lg border px-2.5">
          <Search :size="14" class="text-(--color-primary)" />
          <input
            v-model="journalQuery"
            class="placeholder:text-(--color-placeholder) text-(--color-primary) w-40 border-0 bg-transparent text-lg outline-none"
            placeholder="Zoek transacties"
            aria-label="Zoek transacties" />
        </label>
        <button
          class="primary-button text-(--color-surface) border-(--color-border) flex h-10 items-center gap-2 rounded-lg border px-4 text-xs font-semibold"
          @click="
            resetJournalForm();
            showJournalModal = true;
          ">
          <Plus :size="16" /> Nieuwe boeking
        </button>
      </div>
    </header>
    <section
      class="text-(--color-primary) bg-(--color-table-background) border-(--color-border) flex-2 flex min-h-0 flex-col overflow-hidden rounded-lg border">
      <DataTable
        class="min-h-0 flex-1 px-0"
        table-class="transaction-table min-w-[1280px] bg-(--color-table-background)">
        <colgroup>
          <col class="w-[8%]" />
          <col class="w-[9%]" />
          <col class="w-[5%]" />
          <col class="w-[5%]" />
          <col class="w-[20%]" />
          <col class="w-[10%]" />
          <col class="w-[15%]" />
          <col class="w-[7%]" />
          <col class="w-[7%]" />
          <col class="w-[3%]" />
          <col class="w-[6%]" />
        </colgroup>

        <thead class="sticky top-0 z-10 px-2">
          <tr class="bg-(--color-table-header) px-2">
            <th :aria-sort="ariaSort('date')">
              <button type="button" class="font-semibold" @click="sortBy('date')">
                DATUM
                <span aria-hidden="true">{{ sortIndicator("date") }}</span>
              </button>
            </th>
            <th :aria-sort="ariaSort('number')">
              <button type="button" class="font-semibold" @click="sortBy('number')">
                BOEKNR.
                <span aria-hidden="true">{{ sortIndicator("number") }}</span>
              </button>
            </th>
            <th :aria-sort="ariaSort('code')">
              <button type="button" class="font-semibold" @click="sortBy('code')">
                CODE
                <span aria-hidden="true">{{ sortIndicator("code") }}</span>
              </button>
            </th>
            <th :aria-sort="ariaSort('sequence')">
              <button type="button" class="font-semibold" @click="sortBy('sequence')">
                VOLGNR.
                <span aria-hidden="true">{{ sortIndicator("sequence") }}</span>
              </button>
            </th>
            <th :aria-sort="ariaSort('description')">
              <button
                type="button"
                class="font-semibold"
                @click="sortBy('description')">
                OMSCHRIJVING
                <span aria-hidden="true">{{ sortIndicator("description") }}</span>
              </button>
            </th>
            <th :aria-sort="ariaSort('account')">
              <button
                type="button"
                class="font-semibold"
                @click="sortBy('account')">
                REKENING
                <span aria-hidden="true">{{ sortIndicator("account") }}</span>
              </button>
            </th>
            <th :aria-sort="ariaSort('external')">
              <button
                type="button"
                class="font-semibold"
                @click="sortBy('external')">
                EXTERNE
                <span aria-hidden="true">{{ sortIndicator("external") }}</span>
              </button>
            </th>
            <th :aria-sort="ariaSort('debit')">
              <button
                type="button"
                class="ml-auto flex items-center justify-end gap-1 font-semibold"
                @click="sortBy('debit')">
                DEBET
                <span aria-hidden="true">{{ sortIndicator("debit") }}</span>
              </button>
            </th>
            <th :aria-sort="ariaSort('credit')">
              <button
                type="button"
                class="ml-auto flex items-center justify-end gap-1 pr-5 font-semibold"
                @click="sortBy('credit')">
                CREDIT
                <span aria-hidden="true">{{ sortIndicator("credit") }}</span>
              </button>
            </th>
            <th :aria-sort="ariaSort('vatRate')">
              <button
                type="button"
                class="ml-auto flex items-center justify-end gap-1 pr-5 font-semibold"
                @click="sortBy('vatRate')">
                %
                <span aria-hidden="true">{{ sortIndicator("vatRate") }}</span>
              </button>
            </th>
            <th :aria-sort="ariaSort('vatAmount')">
              <button
                type="button"
                class="ml-auto flex items-center justify-end gap-1 font-semibold"
                @click="sortBy('vatAmount')">
                BTW
                <span aria-hidden="true">{{ sortIndicator("vatAmount") }}</span>
              </button>
            </th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="line in sortedLedgerRows"
            :key="line.key"
            class="table-row"
            :class="{ 'transaction-group-end': line.showGroupBorder }">
            <td>{{ line.lineIndex === 0 ? shortDate(line.date) : "" }}</td>
            <td class="text-(--color-primary) font-medium">
              {{ line.lineIndex === 0 ? line.number : "" }}
            </td>
            <td class="text-(--color-primary) font-medium">
              {{ line.lineIndex === 0 ? line.code || "—" : "" }}
            </td>
            <td class="text-(--color-primary) font-medium">
              {{ line.lineIndex === 0 ? line.sequence ?? "—" : "" }}
            </td>
            <td class="max-w-57.5 truncate">
              {{ line.description }}
            </td>
            <td>
              <span class="text-(--color-primary) font-medium">{{line.rekNr}} - {{
                line.account
              }}</span
              >
              <!-- <span class="ml-1.5">{{ line.accountName }}</span> -->
            </td>
            <td>{{ line.externalName || "" }}</td>
            <td class="text-(--color-primary) text-right font-medium">
              {{ line.debit ? money(line.debit) : "—" }}
            </td>
            <td class="text-(--color-primary) pr-5 text-right font-medium">
              {{ line.credit ? money(line.credit) : "—" }}
            </td>
            <td class="text-(--color-primary) pr-5 text-right font-medium">
              {{ line.vatRate === "Gemengd" ? "Gemengd" : `${line.vatRate}%` }}
            </td>
            <td class="text-right">
              {{
                line.vatAmount !== null && line.vatAmount !== 0
                  ? money(line.vatAmount)
                  : "—"
              }}
            </td>
            <td class="pr-3 text-right">
              <span class="flex items-center justify-end gap-1">
                <button
                  v-if="line.lineIndex === 0 && line.entryMode !== 'purchaseInvoice'"
                  class="table-action"
                  :aria-label="`Boeking ${line.number} aanpassen`"
                  title="Boeking aanpassen"
                  @click="
                    line.entryMode === 'invoice'
                      ? editInvoice(line.invoiceNumber)
                      : editJournalEntry(line.number)
                  ">
                  <Pencil :size="13" />
                </button>
                <button
                  v-if="line.lineIndex === 0 && line.entryMode !== 'invoice' && line.entryMode !== 'purchaseInvoice'"
                  class="table-action text-[#a46e48]"
                  :aria-label="`Transactie ${line.number} verwijderen`"
                  title="Transactie verwijderen"
                  @click="removeJournalEntry(line.number)">
                  <Trash2 :size="14" />
                </button>
              </span>
            </td>
          </tr>
          <tr v-if="!sortedLedgerRows.length">
            <td
              colspan="10"
              class="text-(--color-surface) py-12 text-center text-xs">
              Geen grootboekregels gevonden.
            </td>
          </tr>
        </tbody>
        <!-- <tfoot
          v-if="!journalQuery"
          class="border-(--color-border) bg-(--color-secondary) border-t">
          <tr class="text-(--color-surface) text-xs font-semibold">
            <td colspan="6" class="px-5 py-3">
              Totaal — debet en credit zijn in balans
            </td>
            <td class="px-3 py-3 text-right">
              {{ money(journalTotals.debit) }}
            </td>
            <td class="px-5 py-3 text-right">
              {{ money(journalTotals.credit) }}
            </td>
            <td></td>
          </tr>
        </tfoot> -->
      </DataTable>
    </section>
    <!-- <section
      class="text-(--color-primary) bg-(--color-table-background) border-(--color-border) flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
      <div class="border-(--color-border) shrink-0 border-b px-5 py-3">
        <h2 class="panel-title text-base font-semibold">
          Rekeningsaldi
        </h2>
        <p class="mt-1 text-xs text-slate-500">
          Beginstanden en boekingsmutaties per grootboekrekening
        </p>
      </div>
      <DataTable
        class="min-h-0 flex-1 px-2"
        table-class="min-w-[900px]">
        <thead>
          <tr class="table-head border-(--color-border)">
            <th>REKENING</th>
            <th>GROEP</th>
            <th class="text-right">BEGINSTAND</th>
            <th class="text-right">MUTATIES DEBET</th>
            <th class="text-right">MUTATIES CREDIT</th>
            <th class="text-right">SALDO</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="account in accountTotals"
            :key="account.code"
            class="table-row">
            <td>
              <span class="text-(--color-primary) font-medium">{{
                account.code
              }}</span
              ><span class="ml-2">{{ account.name }}</span>
            </td>
            <td>{{ account.group }}</td>
            <td class="text-right">
              {{ money(account.beginningBalance) }}
            </td>
            <td class="text-right">
              {{ account.debit ? money(account.debit) : "—" }}
            </td>
            <td class="text-right">
              {{ account.credit ? money(account.credit) : "—" }}
            </td>
            <td class="text-(--color-primary) pr-5 text-right font-medium">
              {{
                account.balance
                  ? `${money(Math.abs(account.balance))} ${account.balance > 0 ? "D" : "C"}`
                  : "—"
              }}
            </td>
          </tr>
        </tbody>
      </DataTable>
    </section>
    <section
      class="text-(--color-primary) bg-(--color-table-background) border-(--color-border) flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
      <div
        class="border-(--color-border) flex shrink-0 flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
        <div>
          <h2 class="panel-title text-base font-semibold">
            Debiteuren- en crediteurenboek
          </h2>
          <p class="mt-1 text-xs text-slate-500">
            Open saldo per klant of leverancier, gekoppeld aan de bijbehorende
            grootboekrekening
          </p>
        </div>
        <div class="flex flex-wrap gap-x-5 gap-y-1 text-xs">
          <span class="text-slate-500"
            >Te ontvangen
            <strong class="text-(--color-primary) ml-1">{{
              money(debtorOpenTotal)
            }}</strong></span
          >
          <span class="text-slate-500"
            >Te betalen
            <strong class="text-(--color-primary) ml-1">{{
              money(creditorOpenTotal)
            }}</strong></span
          >
        </div>
      </div>
      <DataTable
        class="min-h-0 flex-1 px-2"
        table-class="min-w-[850px]">
        <thead>
          <tr class="table-head border-(--color-border)">
            <th>EXTERNE</th>
            <th>TYPE</th>
            <th>GROOTBOEKREKENING</th>
            <th class="text-right">SALDO</th>
            <th>STATUS</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="party in externalBalances"
            :key="party.key"
            class="table-row">
            <td>
              <span class="text-(--color-primary) font-medium">{{
                party.naam
              }}</span
              ><span class="mt-0.5 block text-[9px] text-slate-400">{{
                party.emailadres || "Geen e-mailadres"
              }}</span>
            </td>
            <td>
              {{
                party.relatietype === "klant"
                  ? "Klant / debiteur"
                  : party.relatietype === "leverancier"
                    ? "Leverancier / crediteur"
                    : "Beide"
              }}
            </td>
            <td>
              <span class="text-(--color-primary) font-medium">{{
                party.accountCode
              }}</span
              ><span class="ml-1.5">{{ party.accountName }}</span>
            </td>
            <td class="text-(--color-primary) text-right font-medium">
              {{ party.balance ? money(Math.abs(party.balance)) : "—" }}
            </td>
            <td class="pr-5">
              {{
                party.hasEntries
                  ? party.balance
                    ? party.externalType === "klant"
                      ? "Te ontvangen"
                      : "Te betalen"
                    : "Vereffend"
                  : "Geen boekingen"
              }}
            </td>
          </tr>
        </tbody>
      </DataTable>
    </section> -->
    <FooterInfo
      footer-title="Boekingstotalen"
      :footer-text-items="[
        `Debet ${money(journalTotals.debit)}`,
        `Credit ${money(journalTotals.credit)}`,
      ]"
      :footer-right-text="`${ledgerAccounts.length} grootboekrekeningen`" />
  </div>
</template>

<style scoped>
.panel-title {
  color: var(--color-primary);
}

:deep(.transaction-table thead th),
:deep(.transaction-table tbody .transaction-group-end td) {
  border-bottom: 2px solid var(--color-table-border);
}
</style>
