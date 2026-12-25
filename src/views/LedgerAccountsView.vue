<script setup>
import { computed, inject, nextTick, ref } from "vue";
import { Plus, Pencil, Search, Trash2 } from "@lucide/vue";
import JournalEntriesModal from "../components/JournalEntriesModal.vue";
import CreateLedgerAccountModal from "../components/CreateLedgerAccountModal.vue";
import FooterInfo from "../components/FooterInfo.vue";
import DataTable from "../components/DataTable.vue";

const {
  rubrieken,
  ledgerAccounts,
  openCreateLedgerAccountModal,
  removeLedgerAccount,
  accountTotals,
  openingBalancesAvailable,
  accountRoleSettings,
  activateOpeningBalances,
  money,
  navigateToJournalRow,
} = inject("bookkeeping");
const search = ref("");
const categoryFilter = ref("");
const rubriekFilter = ref("");
const sortColumn = ref("reknr");
const sortDirection = ref("asc");
const editingAccount = ref(null);
const selectedAccount = ref(null);
const formError = ref("");
const saving = ref(false);
let accountDialogOpener = null;

const filteredAccounts = computed(() => {
  const query = search.value.trim().toLocaleLowerCase("nl-NL");
  return ledgerAccounts
    .filter((account) => {
      const matchesQuery = [account.reknr, account.code, account.name]
        .join(" ")
        .toLocaleLowerCase("nl-NL")
        .includes(query);
      return (
        matchesQuery &&
        (!categoryFilter.value || account.category === categoryFilter.value) &&
        (rubriekFilter.value === "" ||
          account.rubriek === Number(rubriekFilter.value))
      );
    })
    .slice()
    .sort((left, right) => {
      if (sortColumn.value === "category") {
        const groupOrder = (account) => {
          if (account.category === "BALANS") {
            return account.normalSide === "debit" ? 0 : 1;
          }
          return account.normalSide === "debit" ? 2 : 3;
        };
        const groupDifference = groupOrder(left) - groupOrder(right);
        if (groupDifference !== 0) {
          return sortDirection.value === "asc"
            ? groupDifference
            : -groupDifference;
        }
        return left.code.localeCompare(right.code, "nl-NL", {
          numeric: true,
          sensitivity: "base",
        });
      }

      const values = {
        reknr: [Number(left.reknr), Number(right.reknr)],
        code: [left.code, right.code],
        name: [left.name, right.name],
        group: [left.group, right.group],
        group: [left.group, right.group],
        normalSide: [
          left.normalSide === "debit" ? "Debet" : "Credit",
          right.normalSide === "debit" ? "Debet" : "Credit",
        ],
        beginningBalance: [left.beginningBalance, right.beginningBalance],
        balance: [balanceForAccount(left.id), balanceForAccount(right.id)],
        externalRequired: [
          Number(left.externalRequired),
          Number(right.externalRequired),
        ],
      };
      const [leftValue, rightValue] = values[sortColumn.value];
      const enumGroupOrder = ["Activa", "Passiva", "Kosten", "Opbrengsten"];
      const result =
        sortColumn.value === "group"
          ? enumGroupOrder.indexOf(leftValue) -
            enumGroupOrder.indexOf(rightValue)
          : [
              "reknr",
              "beginningBalance",
              "balance",
              "externalRequired",
            ].includes(sortColumn.value)
            ? leftValue - rightValue
            : String(leftValue).localeCompare(String(rightValue), "nl-NL", {
                numeric: true,
                sensitivity: "base",
              });
      return sortDirection.value === "asc" ? result : -result;
    });
});

const openingBalanceTotals = computed(() => {
  const totals = ledgerAccounts.reduce(
    (sum, account) => {
      const amount = Number(account.beginningBalance) || 0;
      const signedAmount = account.normalSide === "debit" ? amount : -amount;
      if (signedAmount >= 0) sum.debit += signedAmount;
      else sum.credit -= signedAmount;
      return sum;
    },
    { debit: 0, credit: 0 },
  );
  totals.debit = Math.round(totals.debit * 100) / 100;
  totals.credit = Math.round(totals.credit * 100) / 100;
  totals.difference = Math.round((totals.debit - totals.credit) * 100) / 100;
  return totals;
});
const openingBalanceBalanced = computed(
  () => Math.abs(openingBalanceTotals.value.difference) < 0.005,
);
const balancesByAccountId = computed(
  () =>
    new Map(
      accountTotals.value.map((account) => [account.id, account.balance]),
    ),
);

function balanceForAccount(id) {
  return balancesByAccountId.value.get(id);
}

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

function openEditor(account) {
  editingAccount.value = account;
}

function cancelEdit() {
  editingAccount.value = null;
}

function openAccountEntries(account, event) {
  accountDialogOpener = event.currentTarget;
  selectedAccount.value = account;
}

async function closeAccountEntries() {
  selectedAccount.value = null;
  await nextTick();
  if (accountDialogOpener?.isConnected) accountDialogOpener.focus();
}

function showTransaction(key) {
  selectedAccount.value = null;
  navigateToJournalRow(key);
}

async function deleteAccount(account) {
  if (
    !window.confirm(
      `Weet je zeker dat je grootboekrekening: \n${account.code} - ${account.name} wilt verwijderen?`,
    )
  ) {
    return;
  }
  saving.value = true;
  formError.value = "";
  try {
    await removeLedgerAccount(account.id);
  } catch (error) {
    formError.value = error.message;
  } finally {
    saving.value = false;
  }
}

async function validateOpeningBalances() {
  if (
    !window.confirm(
      `Beginstanden van ${accountRoleSettings.value.fiscalYear} controleren en beschikbaar maken? De debet- en creditsaldi moeten in evenwicht zijn.`,
    )
  ) {
    return;
  }
  saving.value = true;
  formError.value = "";
  try {
    await activateOpeningBalances();
  } catch (error) {
    formError.value = error.message;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="flex h-[calc(100dvh-5.25rem)] min-h-0 flex-col">
    <header
      class="mb-2 flex shrink-0 flex-wrap items-end justify-between gap-4">
      <h1 class="text-2xl font-semibold tracking-[-1.1px]">
        Grootboekrekeningen
      </h1>
      <div class="flex flex-wrap items-center gap-2">
        <button
          v-if="!openingBalancesAvailable"
          class="button h-10 rounded-lg border px-4 text-xs font-semibold disabled:opacity-60"
          :disabled="saving"
          @click="validateOpeningBalances">
          Beginstanden controleren en activeren
        </button>
        <button
          class="primary-button text-(--color-surface) border-(--color-border) flex h-10 items-center gap-2 rounded-lg border px-4 text-xs font-semibold"
          @click="openCreateLedgerAccountModal()">
          <Plus :size="16" /> Nieuwe rekening
        </button>
      </div>
      <div class="flex flex-row items-center gap-2">
        <label
          class="border-(--color-border) bg-(--color-input-bg) flex h-9 items-center gap-2 rounded-lg border px-2.5">
          <Search :size="14" class="text-(--color-primary)" />
          <input
            v-model="search"
            class="placeholder:text-(--color-placeholder) text-(--color-primary) w-40 border-0 text-lg outline-none"
            placeholder="Zoek rekening"
            aria-label="Zoek grootboekrekening" />
        </label>
        <select
          v-model="rubriekFilter"
          class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) w-50 h-9 rounded-lg p-1 py-1 text-lg outline-none"
          aria-label="Filter op rubriek">
          <option value="">Alle rubrieken</option>
          <option
            v-for="rubriek in rubrieken"
            :key="rubriek.nummer"
            :value="rubriek.nummer">
            {{ rubriek.nummer }} - {{ rubriek.omschrijving }}
          </option>
        </select>
        <select
          v-model="categoryFilter"
          class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) w-50 h-9 rounded-lg p-1 py-1 text-lg outline-none"
          aria-label="Filter op categorie">
          <option value="">Alle categorieën</option>
          <option value="BALANS">Balans</option>
          <option value="W&V">Winst & verlies</option>
        </select>
      </div>
    </header>
    <p
      v-if="formError"
      role="alert"
      class="mb-2 rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs text-[#a46e48]">
      {{ formError }}
    </p>

    <section
      class="text-(--color-primary) bg-(--color-table-background) border-(--color-border) flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
      <DataTable class="min-h-0 flex-1 px-2" table-class="min-w-300">
          <thead class="bg-(--color-table-background) sticky top-0 z-10">
            <tr class="table-head border-(--color-border)">
              <th :aria-sort="ariaSort('reknr')">
                <button
                  type="button"
                  class="font-semibold"
                  @click="sortBy('reknr')">
                  REKNR
                  <span aria-hidden="true">{{ sortIndicator("reknr") }}</span>
                </button>
              </th>
              <th :aria-sort="ariaSort('code')">
                <button
                  type="button"
                  class="font-semibold"
                  @click="sortBy('code')">
                  CODE
                  <span aria-hidden="true">{{ sortIndicator("code") }}</span>
                </button>
              </th>
              <th :aria-sort="ariaSort('name')">
                <button
                  type="button"
                  class="font-semibold"
                  @click="sortBy('name')">
                  NAAM
                  <span aria-hidden="true">{{ sortIndicator("name") }}</span>
                </button>
              </th>
              <th :aria-sort="ariaSort('category')">
                <button
                  type="button"
                  class="font-semibold"
                  @click="sortBy('category')">
                  CATEGORIE
                  <span aria-hidden="true">{{
                    sortIndicator("category")
                  }}</span>
                </button>
              </th>
              <th :aria-sort="ariaSort('group')">
                <button
                  type="button"
                  class="font-semibold"
                  @click="sortBy('group')">
                  GROEP
                  <span aria-hidden="true">{{ sortIndicator("group") }}</span>
                </button>
              </th>
              <th :aria-sort="ariaSort('normalSide')">
                <button
                  type="button"
                  class="font-semibold"
                  @click="sortBy('normalSide')">
                  D/C
                  <span aria-hidden="true">{{
                    sortIndicator("normalSide")
                  }}</span>
                </button>
              </th>
              <th :aria-sort="ariaSort('externalRequired')">
                <button
                  type="button"
                  class="font-semibold"
                  @click="sortBy('externalRequired')">
                  EXTERNE
                  <span aria-hidden="true">{{
                    sortIndicator("externalRequired")
                  }}</span>
                </button>
              </th>
              <th :aria-sort="ariaSort('beginningBalance')">
                <button
                  type="button"
                  class="font-semibold"
                  @click="sortBy('beginningBalance')">
                  BEGINSTAND
                  <span aria-hidden="true">{{
                    sortIndicator("beginningBalance")
                  }}</span>
                </button>
              </th>
              <th :aria-sort="ariaSort('balance')">
                <button
                  type="button"
                  class="font-semibold"
                  @click="sortBy('balance')">
                  SALDO
                  <span aria-hidden="true">{{
                    sortIndicator("balance")
                  }}</span>
                </button>
              </th>
              <th>Acties</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="account in filteredAccounts"
              :key="account.id"
              tabindex="-1"
              class="table-row cursor-pointer"
              @click="openAccountEntries(account, $event)">
              <td class="border-t-(--color-border) font-medium text-slate-500">{{ account.reknr }}</td>
              <td class="border-t-(--color-border) font-medium text-slate-500">
                <button
                  type="button"
                  class="underline"
                  :aria-label="`Boekingen voor grootboekrekening ${account.code} bekijken`"
                  @click.stop="openAccountEntries(account, $event)">
                  {{ account.code }}
                </button>
              </td>
              <td>{{ account.name }}</td>
              <td>{{ account.categoryLabel }}</td>
              <td>{{ account.group }}</td>
              <td>{{ account.normalSide === "debit" ? "Debet" : "Credit" }}</td>
              <td><span class="flex justify-center">{{ account.externalRequired ? "X" : "" }}</span></td>
              <td>{{ openingBalancesAvailable ? money(account.beginningBalance) : "—" }}</td>
              <td class="text-right">
                {{ money(balanceForAccount(account.id)) }}
              </td>
              <td class="pr-3 text-right">
                <button
                  class="table-action"
                  :aria-label="`Grootboekrekening ${account.code} aanpassen`"
                  title="Aanpassen"
                  @click.stop="openEditor(account)">
                  <Pencil :size="16" />
                </button>
                <button
                  class="table-action text-[#a46e48] disabled:opacity-50"
                  :aria-label="`Grootboekrekening ${account.code} verwijderen`"
                  title="Verwijderen"
                  :disabled="saving"
                  @click.stop="deleteAccount(account)">
                  <Trash2 :size="18" />
                </button>
              </td>
            </tr>
            <tr v-if="formError">
              <td colspan="10" class="px-5 py-2 text-[#a46e48]">
                {{ formError }}
              </td>
            </tr>
            <tr v-if="!filteredAccounts.length">
              <td colspan="10" class="py-12 text-center text-xs text-slate-400">
                Geen grootboekrekeningen gevonden.
              </td>
            </tr>
          </tbody>
      </DataTable>
    </section>
    <FooterInfo
      footer-title="Openingsbalans"
      :footer-text-items="openingBalancesAvailable ? [
        `Debet ${money(openingBalanceTotals.debit)}`,
        `Credit ${money(openingBalanceTotals.credit)}`,
        `Verschil ${money(Math.abs(openingBalanceTotals.difference))}`,
        openingBalanceTotals.difference > 0
          ? 'debet'
          : openingBalanceTotals.difference < 0
            ? 'credit'
            : '',
      ] : ['Beginstanden zijn nog niet geïnitialiseerd']"
      :footer-right-text="
        (!openingBalancesAvailable
          ? 'Saldo niet beschikbaar'
          : openingBalanceBalanced
          ? 'Beginbalans is in evenwicht'
          : 'Beginbalans is niet in evenwicht')
        + ' · ' + ledgerAccounts.length + ' grootboekrekeningen'
      "
      :footer-right-class="
        openingBalancesAvailable && openingBalanceBalanced
          ? 'bg-(--color-secondary) text-(--color-surface)'
          : 'bg-[#fbf1e9] text-red-400'
      " />
    <CreateLedgerAccountModal
      :open="!!editingAccount"
      :editing="editingAccount"
      @close="cancelEdit"
      @saved="cancelEdit" />
    <JournalEntriesModal
      :account="selectedAccount"
      @close="closeAccountEntries"
      @select="showTransaction" />
  </div>
</template>
