<script setup>
import { computed, inject, ref } from "vue";
import { Check, Pencil, Search, X } from "@lucide/vue";

const { ledgerAccounts, updateLedgerAccount } = inject("bookkeeping");
const search = ref("");
const categoryFilter = ref("");
const editingAccountId = ref(null);
const editingAccount = ref(null);
const formError = ref("");
const saving = ref(false);

const filteredAccounts = computed(() => {
  const query = search.value.trim().toLocaleLowerCase("nl-NL");
  return ledgerAccounts
    .filter((account) => {
      const matchesQuery = [account.code, account.name]
        .join(" ")
        .toLocaleLowerCase("nl-NL")
        .includes(query);
      return matchesQuery &&
        (!categoryFilter.value || account.category === categoryFilter.value);
    })
    .slice()
    .sort((left, right) => left.code.localeCompare(right.code, "nl-NL"));
});

function openEditor(account) {
  editingAccountId.value = account.id;
  editingAccount.value = { ...account };
  formError.value = "";
}

function cancelEdit() {
  editingAccountId.value = null;
  editingAccount.value = null;
  formError.value = "";
}

async function saveAccount() {
  if (!editingAccount.value) return;
  editingAccount.value.name = editingAccount.value.name.trim();
  if (!editingAccount.value.name) {
    formError.value = "De rekeningnaam is verplicht.";
    return;
  }
  saving.value = true;
  formError.value = "";
  try {
    await updateLedgerAccount(editingAccount.value);
    cancelEdit();
  } catch (error) {
    formError.value = error.message;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="mb-7 flex flex-wrap items-end justify-between gap-4">
    <div>
      <p class="mb-1.5 text-[11px] font-medium text-slate-400">
        GROOTBOEK
      </p>
      <h1 class="text-[27px] font-semibold tracking-[-1.1px]">
        Grootboekrekeningen
      </h1>
      <p class="mt-1 text-[13px] text-slate-500">
        Pas rekeningnaam, categorie en boekingsinstellingen aan.
        Rekeningcodes blijven vast om bestaande boekingen te behouden.
      </p>
    </div>
    <span class="text-[12px] text-slate-500">
      {{ filteredAccounts.length }} van {{ ledgerAccounts.length }} rekeningen
    </span>
  </div>

  <section class="overflow-hidden rounded-xl border border-slate-200/80 bg-white">
    <div
      class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
      <h2 class="text-[13px] font-semibold">Rekeningen beheren</h2>
      <div class="flex flex-wrap items-center gap-2">
        <label
          class="flex h-9 items-center gap-2 rounded-lg border border-slate-200 px-2.5">
          <Search :size="14" class="text-slate-400" />
          <input
            v-model="search"
            class="w-40 border-0 bg-transparent text-[11px] outline-none placeholder:text-slate-400"
            placeholder="Zoek code of naam"
            aria-label="Zoek grootboekrekening" />
        </label>
        <select
          v-model="categoryFilter"
          class="form-input h-9 w-auto min-w-36.25 py-1 text-[11px]"
          aria-label="Filter op categorie">
          <option value="">Alle categorieën</option>
          <option value="BALANS">Balans</option>
          <option value="W&V">Winst & verlies</option>
        </select>
      </div>
    </div>

    <div class="overflow-x-auto">
      <table class="w-full min-w-230 text-left">
        <thead>
          <tr class="table-head">
            <th>CODE</th>
            <th>NAAM</th>
            <th>CATEGORIE</th>
            <th>NORMALE ZIJDE</th>
            <th>EXTERNE VERPLICHT</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="account in filteredAccounts"
            :key="account.id"
            class="table-row"
            :class="{ 'bg-[#f8faf8]': editingAccountId === account.id }">
            <td class="font-medium text-slate-700">{{ account.code }}</td>
            <td>
              <input
                v-if="editingAccountId === account.id"
                v-model="editingAccount.name"
                class="h-8 w-full min-w-37.5 rounded-md border border-slate-200 bg-white px-2 text-[11px] outline-none focus:border-[#839b86]"
                maxlength="100"
                aria-label="Rekeningnaam"
                @keydown.enter.prevent="saveAccount" />
              <span v-else>{{ account.name }}</span>
            </td>
            <td>
              <select
                v-if="editingAccountId === account.id"
                v-model="editingAccount.category"
                class="h-8 w-full min-w-30 rounded-md border border-slate-200 bg-white px-2 text-[11px] outline-none focus:border-[#839b86]"
                aria-label="Categorie">
                <option value="BALANS">Balans</option>
                <option value="W&V">Winst & verlies</option>
              </select>
              <span v-else>{{ account.group }}</span>
            </td>
            <td>
              <select
                v-if="editingAccountId === account.id"
                v-model="editingAccount.normalSide"
                class="h-8 w-full min-w-25 rounded-md border border-slate-200 bg-white px-2 text-[11px] outline-none focus:border-[#839b86]"
                aria-label="Normale zijde">
                <option value="debit">Debet</option>
                <option value="credit">Credit</option>
              </select>
              <span v-else>{{
                account.normalSide === "debit" ? "Debet" : "Credit"
              }}</span>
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
                <span class="text-[10px]">Verplicht</span>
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
                @click="saveAccount">
                <Check :size="15" />
              </button>
              <button
                v-if="editingAccountId === account.id"
                class="table-action"
                :aria-label="`Wijzigingen voor ${account.code} annuleren`"
                title="Annuleren"
                :disabled="saving"
                @click="cancelEdit">
                <X :size="14" />
              </button>
              <button
                v-else
                class="table-action"
                :aria-label="`Grootboekrekening ${account.code} aanpassen`"
                title="Aanpassen"
                @click="openEditor(account)">
                <Pencil :size="13" />
              </button>
            </td>
          </tr>
          <tr v-if="formError">
            <td colspan="6" class="px-5 py-2 text-[11px] text-[#a46e48]">
              {{ formError }}
            </td>
          </tr>
          <tr v-if="!filteredAccounts.length">
            <td colspan="6" class="py-12 text-center text-[12px] text-slate-400">
              Geen grootboekrekeningen gevonden.
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
