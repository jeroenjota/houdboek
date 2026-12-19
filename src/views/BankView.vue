<script setup>
import { computed, inject, nextTick, onMounted, watch } from "vue";
import {
  ArrowDownLeft,
  CircleHelp,
  Landmark,
} from "@lucide/vue";
import FooterInfo from "../components/FooterInfo.vue";
import DataTable from "../components/DataTable.vue";
import { calculateBankTotals } from "../bankTotals.mjs";

const {
  bankImportEntries,
  bankImportLoadError,
  bankImportLoading,
  ledgerAccounts,
  accountRoleSettings,
  accountRoleSettingsLoading,
  accountRoleSettingsLoadError,
  money,
  shortDate,
  notify,
  importBankXml,
  bookBankTransaction,
  editBankTransaction,
  removeBankPosting,
  bankNavigationTarget,
} = inject("bookkeeping");

async function showTargetBankTransaction() {
  if (bankImportLoading.value || bankNavigationTarget.value === null) return;
  const id = bankNavigationTarget.value;
  bankNavigationTarget.value = null;
  await nextTick();
  const row = document.getElementById(`bankregel-${id}`);
  if (!row) {
    notify("De gekoppelde bankregel is niet meer beschikbaar.");
    return;
  }
  row.scrollIntoView({ block: "center" });
  row.focus({ preventScroll: true });
}
onMounted(showTargetBankTransaction);
watch(bankImportLoading, showTargetBankTransaction);

const bankTotals = computed(() => {
  if (bankImportLoading.value || bankImportLoadError.value || accountRoleSettingsLoading.value) {
    return null;
  }
  if (accountRoleSettingsLoadError.value) {
    return { error: "Het openingsaldo is niet beschikbaar: de boekhoudinstellingen konden niet worden geladen." };
  }
  return calculateBankTotals(
    bankImportEntries.value,
    ledgerAccounts,
    accountRoleSettings.value.bankAccountId,
  );
});
const displayTotal = (value) => typeof value === "number" ? money(value) : "—";

async function handleBankXmlFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  try {
    const result = await importBankXml(await file.text());
    const messages = [
      result.added
        ? `${result.added} transactie(s) ingelezen`
        : "Geen nieuwe transacties",
    ];
    if (result.skipped) messages.push(`${result.skipped} overgeslagen als dubbel`);
    if (result.supplemented) {
      messages.push(`bij ${result.supplemented} bestaande regel(s) het tegenpartij-IBAN aangevuld`);
    }
    notify(`${messages.join("; ")}.`);
  } catch (error) {
    notify(`XML import mislukt: ${error.message}`);
  } finally {
    event.target.value = "";
  }
}
</script>

<template>
  <div class="flex h-[calc(100dvh-5.25rem)] min-h-0 flex-col">
    <header
      class="mb-2 flex shrink-0 flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="text-2xl font-semibold tracking-[-1.1px]">Bank</h1>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <label
          class="primary-button text-(--color-surface) border-(--color-border) flex h-10 cursor-pointer items-center gap-2 rounded-lg border px-4 text-xs font-semibold">
          <input
            class="sr-only"
            type="file"
            accept=".xml,application/xml,text/xml"
            @change="handleBankXmlFile" />
          <ArrowDownLeft :size="15" />
          Importeer XML
        </label>
      </div>
    </header>

    <section
      class="text-(--color-primary) bg-(--color-table-background) border-(--color-border) flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
      <div
        class="border-(--color-border) flex shrink-0 flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
        <div class="flex items-center gap-2">
          <h2 class="text-(--color-primary) text-base font-semibold">Geïmporteerde bankregels</h2>
          <span class="bg-(--color-input-bg) rounded-full px-2 py-0.5 text-xs text-slate-600">
            {{ bankImportEntries.length }}
          </span>
        </div>
        <p class="text-xs text-slate-600">
          De grootboekrekening voor de bank wordt automatisch gekozen; kies per regel de tegenrekening.
        </p>
      </div>
      <div
        v-if="bankImportLoadError"
        class="m-4 rounded-lg border border-[#e9c9b8] bg-[#fbf1e9] px-4 py-3 text-xs text-[#8f5738]">
        Bankregels konden niet worden geladen: {{ bankImportLoadError }}
        Controleer of migraties 009, 010 en 011 zijn uitgevoerd.
      </div>
      <div
        v-else-if="bankImportLoading"
        class="flex min-h-0 flex-1 items-center justify-center px-5 py-12 text-sm text-slate-600">
        Bankregels laden…
      </div>
      <DataTable
        v-else-if="bankImportEntries.length"
        class="min-h-0 flex-1 px-2"
        table-class="bank-table min-w-[995px] table-fixed">
        <colgroup>
          <col class="w-[85px]" />
          <col class="w-[45px]" />
          <col class="w-[35px]" />
          <col class="w-[215px]" />
          <col class="w-[140px]" />
          <col class="w-[100px]" />
          <col class="w-[100px]" />
          <col class="w-[115px]" />
          <col class="w-[160px]" />
        </colgroup>
        <thead>
          <tr class="table-head border-(--color-border)">
            <th>DATUM</th>
            <th>CD</th>
            <th>#</th>
            <th>OMSCHRIJVING</th>
            <th>TEGENPARTIJ</th>
            <th class="text-right">DEBET</th>
            <th class="text-right">CREDIT</th>
            <th>STATUS</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="transaction in bankImportEntries" :id="`bankregel-${transaction.id}`" :key="transaction.id" tabindex="-1" class="table-row">
            <td class="whitespace-nowrap">{{ shortDate(transaction.boekdatum.slice(0, 10)) }}</td>
            <td>{{ transaction.boekcode || "—" }}</td>
            <td>{{ transaction.regelnummer ?? "—" }}</td>
            <td>
              <span class="block truncate" :title="transaction.omschrijving">{{ transaction.omschrijving }}</span>
              <span class="mt-0.5 block truncate text-xs text-slate-500" :title="`${transaction.rekening_iban} · ${transaction.bank_referentie}`">
                {{ transaction.rekening_iban }} · {{ transaction.bank_referentie }}
              </span>
            </td>
            <td>
              <span class="block truncate font-medium" :title="transaction.tegenpartij">{{ transaction.tegenpartij }}</span>
              <span v-if="transaction.tegenpartij_externe_naam" class="mt-0.5 block truncate text-xs text-[#54735c]" :title="transaction.tegenpartij_externe_naam">
                Gekoppeld aan {{ transaction.tegenpartij_externe_naam }}
              </span>
              <span v-if="transaction.tegenpartij_rekeningnummer" class="mt-0.5 block truncate text-xs text-slate-500" :title="transaction.tegenpartij_rekeningnummer">
                {{ transaction.tegenpartij_rekeningnummer }}
              </span>
            </td>
            <td class="whitespace-nowrap text-right font-semibold">
              {{ Number(transaction.bedrag) > 0 ? money(Number(transaction.bedrag)) : "—" }}
            </td>
            <td class="whitespace-nowrap text-right font-semibold">
              {{ Number(transaction.bedrag) < 0 ? money(-Number(transaction.bedrag)) : "—" }}
            </td>
            <td>
              <span
                class="whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium"
                :class="transaction.status === 'geboekt' ? 'bg-[#edf5ee] text-[#477352]' : 'bg-[#f8f1e7] text-[#927141]'">
                {{ transaction.status === "geboekt" ? "Geboekt" : "Nog te boeken" }}
              </span>
            </td>
            <td class="text-right">
              <button
                v-if="transaction.status === 'nieuw'"
                type="button"
                class="primary-button text-(--color-surface) inline-flex h-9 items-center whitespace-nowrap rounded-lg px-3 text-xs font-semibold"
                :aria-label="`Journaalpost maken voor bankregel ${transaction.bank_referentie}`"
                @click="bookBankTransaction(transaction)">
                Journaalpost maken
              </button>
              <span v-else class="inline-flex gap-2 whitespace-nowrap">
                <button type="button" class="table-action" :aria-label="`Bankboeking ${transaction.journaalpost_id} aanpassen`" @click="editBankTransaction(transaction)">Aanpassen</button>
                <button type="button" class="table-action text-[#a46e48]" :aria-label="`Bankboeking ${transaction.journaalpost_id} verwijderen`" @click="removeBankPosting(transaction)">Verwijderen</button>
              </span>
            </td>
          </tr>
        </tbody>
      </DataTable>
      <div
        v-else
        class="flex min-h-0 flex-1 flex-col items-center justify-center px-5 py-12 text-center">
        <span
          class="bg-(--color-input-bg) text-(--color-primary) flex h-11 w-11 items-center justify-center rounded-full">
          <Landmark :size="19" />
        </span>
        <p class="mt-3 text-sm font-medium">Nog geen bankregels geïmporteerd</p>
        <p class="mt-1 text-xs text-slate-600">
          Importeer een CAMT.053-bankafschrift om transacties te bekijken.
        </p>
      </div>
    </section>

    <p class="mt-2 flex shrink-0 items-center gap-1.5 text-xs text-slate-100">
      <CircleHelp :size="13" />
      Pak ZIP-bestanden eerst uit en importeer het CAMT.053 XML-bestand. De totalen zijn gebaseerd op alle geïmporteerde bankregels.
    </p>
    <p v-if="bankTotals?.error" class="mt-1 shrink-0 text-xs text-[#8f5738]" role="alert">
      {{ bankTotals.error }}
    </p>
    <FooterInfo
      footer-title="Bank"
      :footer-text-items="[
        `Openingsaldo ${displayTotal(bankTotals?.opening)}`,
        `Debet ${displayTotal(bankTotals?.debit)}`,
        `Credit ${displayTotal(bankTotals?.credit)}`,
        `Huidig saldo ${displayTotal(bankTotals?.balance)}`,
      ]"
      :footer-right-text="`${bankImportEntries.length} bankregels`" />
  </div>
</template>

<style scoped>
:deep(.bank-table th),
:deep(.bank-table td) {
  padding: 0.5rem;
}
</style>
