<script setup>
import { computed, inject, onBeforeUnmount, onMounted, ref } from "vue";
import { Check, Pencil, Search, Trash2, X } from "@lucide/vue";

const { ledgerAccounts, updateLedgerAccount, removeLedgerAccount, money } =
  inject("bookkeeping");
const search = ref("");
const categoryFilter = ref("");
const sortColumn = ref("category");
const sortDirection = ref("asc");
const editingAccountId = ref(null);
const editingAccount = ref(null);
const formError = ref("");
const saving = ref(false);
let accountSavePromise = null;

const filteredAccounts = computed(() => {
  const query = search.value.trim().toLocaleLowerCase("nl-NL");
  return ledgerAccounts
    .filter((account) => {
      const matchesQuery = [account.code, account.name]
        .join(" ")
        .toLocaleLowerCase("nl-NL")
        .includes(query);
      return (
        matchesQuery &&
        (!categoryFilter.value || account.category === categoryFilter.value)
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
        code: [left.code, right.code],
        name: [left.name, right.name],
        group: [left.group, right.group],
        group: [left.group, right.group],
        normalSide: [
          left.normalSide === "debit" ? "Debet" : "Credit",
          right.normalSide === "debit" ? "Debet" : "Credit",
        ],
        beginningBalance: [left.beginningBalance, right.beginningBalance],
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
          : ["beginningBalance", "externalRequired"].includes(sortColumn.value)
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
  if (
    editingAccountId.value !== null &&
    editingAccountId.value !== account.id
  ) {
    return;
  }
  editingAccountId.value = account.id;
  editingAccount.value = { ...account };
  formError.value = "";
}

function groupForAccount(category, normalSide) {
  if (category === "BALANS") {
    return normalSide === "debit" ? "Activa" : "Passiva";
  }
  return normalSide === "debit" ? "Kosten" : "Opbrengsten";
}

async function startEditingRow(account) {
  if (editingAccountId.value === account.id) return;
  if (editingAccountId.value !== null && !(await saveAccount())) return;
  openEditor(account);
}

function cancelEdit() {
  editingAccountId.value = null;
  editingAccount.value = null;
  formError.value = "";
}

function saveAccount() {
  if (!editingAccount.value) return Promise.resolve(false);
  if (accountSavePromise) return accountSavePromise;
  editingAccount.value.name = editingAccount.value.name.trim();
  if (!editingAccount.value.name) {
    formError.value = "De rekeningnaam is verplicht.";
    return Promise.resolve(false);
  }
  const beginningBalance = Number(editingAccount.value.beginningBalance);
  if (!Number.isFinite(beginningBalance)) {
    formError.value = "Vul een geldige beginstand in.";
    return Promise.resolve(false);
  }
  editingAccount.value.beginningBalance =
    Math.round(beginningBalance * 100) / 100;
  saving.value = true;
  formError.value = "";
  accountSavePromise = (async () => {
    try {
      await updateLedgerAccount(editingAccount.value);
      cancelEdit();
      return true;
    } catch (error) {
      formError.value = error.message;
      return false;
    } finally {
      saving.value = false;
      accountSavePromise = null;
    }
  })();
  return accountSavePromise;
}

function handleOutsideClick(event) {
  if (editingAccountId.value === null || !(event.target instanceof Node)) {
    return;
  }
  const row = document.querySelector(
    `[data-account-row="${editingAccountId.value}"]`,
  );
  if (!row?.contains(event.target)) void saveAccount();
}

async function deleteAccount(account) {
  if (
    !window.confirm(
      `Weet je zeker dat je grootboekrekening ${account.code} wilt verwijderen?`,
    )
  ) {
    return;
  }
  if (
    editingAccountId.value !== null &&
    editingAccountId.value !== account.id &&
    !(await saveAccount())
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

onMounted(() => {
  document.addEventListener("click", handleOutsideClick, true);
});

onBeforeUnmount(() => {
  document.removeEventListener("click", handleOutsideClick, true);
});
</script>

<template>
  <div class="flex h-[calc(100dvh-5.25rem)] min-h-0 flex-col">
    <header
      class="mb-2 flex shrink-0 flex-wrap items-end justify-between gap-4">
      <div class="flex flex-col gap-1">
        <h1 class="text-2xl font-semibold tracking-[-1.1px]">
          Grootboekrekeningen
          <span class="ml-4 text-sm">
            Groep wordt automatisch bepaald door categorie en normale zijde.
          </span>
        </h1>
      </div>
      <div class="flex flex-row items-center gap-2">
        <label
          class="flex h-9 items-center gap-2 rounded-lg border border-slate-200 px-2.5">
          <Search :size="14" class="text-slate-100" />
          <input
            v-model="search"
            class="w-40 border-0 bg-transparent outline-none placeholder:text-slate-100"
            placeholder="Zoek code of naam"
            aria-label="Zoek grootboekrekening" />
        </label>
        <select
          v-model="categoryFilter"
          class="form-input min-w-50 h-9 w-auto py-1 text-lg"
          aria-label="Filter op categorie">
          <option value="">Alle categorieën</option>
          <option value="BALANS">Balans</option>
          <option value="W&V">Winst & verlies</option>
        </select>
      </div>
    </header>

    <section
      class="text-(--color-primary) bg-(--color-table-background) border-(--color-border) flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
      <div class="min-h-0 flex-1 overflow-auto px-2">
        <table class="min-w-275 w-full text-left">
          <thead
            class="bg-(--color-table-background) sticky top-0 z-10">
            <tr class="table-head border-(--color-border)">
            <th :aria-sort="ariaSort('code')">
              <button
                type="button"
                class="font-semibold"
                @click="sortBy('code')">
                CODE <span aria-hidden="true">{{ sortIndicator("code") }}</span>
              </button>
            </th>
            <th :aria-sort="ariaSort('name')">
              <button
                type="button"
                class="font-semibold"
                @click="sortBy('name')">
                NAAM <span aria-hidden="true">{{ sortIndicator("name") }}</span>
              </button>
            </th>
            <th :aria-sort="ariaSort('category')">
              <button
                type="button"
                class="font-semibold"
                @click="sortBy('category')">
                CATEGORIE
                <span aria-hidden="true">{{ sortIndicator("category") }}</span>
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
                NORMALE ZIJDE
                <span aria-hidden="true">{{
                  sortIndicator("normalSide")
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
            <th :aria-sort="ariaSort('externalRequired')">
              <button
                type="button"
                class="font-semibold"
                @click="sortBy('externalRequired')">
                EXTERNE VERPLICHT
                <span aria-hidden="true">{{
                  sortIndicator("externalRequired")
                }}</span>
              </button>
            </th>
            <th></th>
          </tr>
          </thead>
          <tbody>
            <tr
            v-for="account in filteredAccounts"
            :key="account.id"
            :data-account-row="account.id"
            class="table-row cursor-pointer"
            :class="{ 'bg-white': editingAccountId === account.id }"
            @click="startEditingRow(account)">
            <td class="border-t-(--color-border) font-medium text-slate-500">
              {{ account.code }}
            </td>
            <td>
              <input
                v-if="editingAccountId === account.id"
                v-model="editingAccount.name"
                class="min-w-37.5 h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-base text-slate-900 outline-none focus:border-[#839b86]"
                maxlength="100"
                aria-label="Rekeningnaam"
                @keydown.enter.prevent="saveAccount" />
              <span v-else>{{ account.name }}</span>
            </td>
            <td>
              <select
                v-if="editingAccountId === account.id"
                v-model="editingAccount.category"
                class="min-w-30 h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-slate-900 outline-none focus:border-[#839b86]"
                aria-label="Categorie">
                <option value="BALANS">Balans</option>
                <option value="W&V">Winst & verlies</option>
              </select>
              <span v-else>{{ account.categoryLabel }}</span>
            </td>
            <td>
              {{
                editingAccountId === account.id
                  ? groupForAccount(
                      editingAccount.category,
                      editingAccount.normalSide,
                    )
                  : account.group
              }}
            </td>
            <td>
              <select
                v-if="editingAccountId === account.id"
                v-model="editingAccount.normalSide"
                class="min-w-25 h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-slate-900 outline-none focus:border-[#839b86]"
                aria-label="Normale zijde">
                <option value="debit">Debet</option>
                <option value="credit">Credit</option>
              </select>
              <span v-else>{{
                account.normalSide === "debit" ? "Debet" : "Credit"
              }}</span>
            </td>
            <td>
              <input
                v-if="editingAccountId === account.id"
                v-model.number="editingAccount.beginningBalance"
                class="h-8 w-32 rounded-md border border-slate-200 bg-white px-2 text-right text-base text-slate-900 outline-none focus:border-[#839b86]"
                type="number"
                step="0.01"
                aria-label="Beginstand" />
              <span v-else>{{ money(account.beginningBalance) }}</span>
            </td>
            <td>
              <label
                v-if="editingAccountId === account.id"
                class="flex items-center gap-2">
                <input
                  v-model="editingAccount.externalRequired"
                  type="checkbox"
                  class="h-4 w-4 rounded border-slate-300 accent-[#54735c]"
                  aria-label="Externe verplicht bij boekingen" />
                <span class="text-slate-900">Verplicht</span>
              </label>
              <span v-else>{{ account.externalRequired ? "Ja" : "Nee" }}</span>
            </td>
            <td class="pr-3 text-right">
              <button
                v-if="editingAccountId === account.id"
                class="table-action text-[#456b50] disabled:opacity-50"
                :aria-label="`Wijzigingen voor ${account.code} opslaan`"
                title="Opslaan"
                :disabled="saving"
                @click.stop="saveAccount">
                <Check :size="15" />
              </button>
              <button
                v-if="editingAccountId === account.id"
                class="table-action"
                :aria-label="`Wijzigingen voor ${account.code} annuleren`"
                title="Annuleren"
                :disabled="saving"
                @click.stop="cancelEdit">
                <X :size="14" />
              </button>
              <button
                v-else
                class="table-action"
                :aria-label="`Grootboekrekening ${account.code} aanpassen`"
                title="Aanpassen"
                @click.stop="openEditor(account)">
                <Pencil :size="13" />
              </button>
              <button
                v-if="editingAccountId !== account.id"
                class="table-action text-[#a46e48] disabled:opacity-50"
                :aria-label="`Grootboekrekening ${account.code} verwijderen`"
                title="Verwijderen"
                :disabled="saving"
                @click.stop="deleteAccount(account)">
                <Trash2 :size="13" />
              </button>
            </td>
          </tr>
            <tr v-if="formError">
            <td colspan="8" class="px-5 py-2 text-[#a46e48]">
              {{ formError }}
            </td>
          </tr>
            <tr v-if="!filteredAccounts.length">
            <td colspan="8" class="py-12 text-center text-xs text-slate-400">
              Geen grootboekrekeningen gevonden.
            </td>
          </tr>
          </tbody>
        </table>
      </div>
    </section>
    <footer
      class="bg-(--color-secondary) border-(--color-border) mt-2 flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-xl border px-5 py-4">
      <div>
        <h2 class="text-(--color-surface) text-lg font-semibold">
          Openingsbalans
        </h2>
        <span class="text-(--color-surface) mt-1 text-lg">
          Debet {{ money(openingBalanceTotals.debit) }} · Credit
          {{ money(openingBalanceTotals.credit) }} · Verschil
          {{ money(Math.abs(openingBalanceTotals.difference)) }}
          {{
            openingBalanceTotals.difference > 0
              ? "debet"
              : openingBalanceTotals.difference < 0
                ? "credit"
                : ""
          }}
        </span>
      </div>
      <span
        class="rounded-full px-3 py-1 text-base font-medium"
        :class="
          openingBalanceBalanced
            ? 'bg-(--color-secondary) text-(--color-surface)'
            : 'bg-[#fbf1e9] text-red-400'
        ">
        {{
          openingBalanceBalanced
            ? "Beginbalans is in evenwicht"
            : "Beginbalans is niet in evenwicht"
        }}
      </span>
    </footer>
  </div>
</template>
