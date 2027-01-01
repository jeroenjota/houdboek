<script setup>
import { computed, inject, nextTick, ref, watch } from "vue";
import { X } from "@lucide/vue";
import DataTable from "./DataTable.vue";
import FooterInfo from "./FooterInfo.vue";
import { compareJournalPositions } from "../journalSorting.mjs";
import { filterJournalEntriesByPeriod, totalJournalEntries } from "../journalOverview.js";

const props = defineProps({
  account: { type: Object, default: null },
  external: { type: Object, default: null },
});
const emit = defineEmits(["close", "select"]);
const {
  accountTotals,
  externeBeginstanden,
  ledgerAccounts,
  yearLedgerEntries,
  openingBalancesAvailable,
  money,
  shortDate,
  partyName,
} = inject("bookkeeping");
const closeButton = ref(null);
const fromDate = ref("");
const toDate = ref("");
const invalidPeriod = computed(() =>
  Boolean(fromDate.value && toDate.value && fromDate.value > toDate.value),
);

const openingBalanceCents = computed(() => {
  if (!openingBalancesAvailable.value) return undefined;
  if (props.account) {
    const cents = Math.round(Number(props.account.beginningBalance ?? 0) * 100);
    if (!Number.isSafeInteger(cents)) return undefined;
    return cents * (props.account.normalSide === "debit" ? 1 : -1);
  }
  if (!props.external) return 0;

  let cents = 0;
  for (const item of externeBeginstanden.value) {
    if (String(item.externe_id) !== String(props.external.id)) continue;
    const account = ledgerAccounts.find(
      (candidate) => String(candidate.id) === String(item.grootboekrekening_id),
    );
    if (!account) return undefined;
    const openingCents = Math.round(Number(item.bedrag) * 100);
    if (!Number.isSafeInteger(openingCents)) return undefined;
    cents += openingCents * (account.normalSide === "debit" ? 1 : -1);
    if (!Number.isSafeInteger(cents)) return undefined;
  }
  return cents;
});

const entries = computed(() => {
  if (!props.account && !props.external) return [];
  const matchedEntries = yearLedgerEntries.value.flatMap((entry) =>
    entry.lines.flatMap((line, index) => {
      const matches = props.account
        ? line.account === props.account.code
        : line.externalId != null && line.externalId !== "" &&
          String(line.externalId) === String(props.external.id);
      if (!matches) return [];
      const account = ledgerAccounts.find((item) => item.code === line.account);
      return [{
        ...line,
        key: `${entry.number}-${index}`,
        date: entry.date,
        code: entry.code ?? "",
        sequence: entry.sequence ?? null,
        reference: entry.reference,
        description: line.description || entry.description,
        externalName: partyName(line.externalId),
        accountLabel: account ? `${account.reknr} - ${account.code}` : line.account,
      }];
    }),
  ).sort(compareJournalPositions);
  let runningCents = openingBalanceCents.value;
  return matchedEntries.map((entry) => {
    if (runningCents !== undefined) {
      const debitCents = Math.round(Number(entry.debit || 0) * 100);
      const creditCents = Math.round(Number(entry.credit || 0) * 100);
      const nextBalance = runningCents + debitCents - creditCents;
      runningCents = Number.isSafeInteger(debitCents) &&
        Number.isSafeInteger(creditCents) &&
        Number.isSafeInteger(nextBalance)
        ? nextBalance
        : undefined;
    }
    return {
      ...entry,
      runningBalance: runningCents === undefined ? undefined : runningCents / 100,
    };
  });
});
const filteredEntries = computed(() =>
  filterJournalEntriesByPeriod(entries.value, fromDate.value, toDate.value),
);
const entryTotals = computed(() => totalJournalEntries(entries.value));
const filteredTotals = computed(() => totalJournalEntries(filteredEntries.value));
const balance = computed(() => {
  if (!openingBalancesAvailable.value) return undefined;
  if (props.account) {
    return accountTotals.value.find((account) => account.code === props.account.code)?.balance;
  }
  if (!props.external) return undefined;
  let openingCents = 0;
  for (const item of externeBeginstanden.value) {
    if (String(item.externe_id) !== String(props.external.id)) continue;
    const account = ledgerAccounts.find(
      (candidate) => String(candidate.id) === String(item.grootboekrekening_id),
    );
    if (!account) return undefined;
    openingCents += Math.round(Number(item.bedrag) * 100) *
      (account.normalSide === "debit" ? 1 : -1);
  }
  return (
    openingCents + Math.round(entryTotals.value.debit * 100) -
    Math.round(entryTotals.value.credit * 100)
  ) / 100;
});

watch(() => props.account || props.external, async (selection) => {
  fromDate.value = "";
  toDate.value = "";
  if (selection) {
    await nextTick();
    closeButton.value?.focus();
  }
});
</script>

<template>
  <div
    v-if="account || external"
    class="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
    @click.self="emit('close')"
    @keydown.esc.stop="emit('close')">
    <section
      class="modal-card bg-(--color-backdrop) flex max-h-[calc(100dvh-2rem)] w-full max-w-300 flex-col rounded-2xl p-6 shadow-2xl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="journal-entries-title">
      <div class="mb-4 flex items-center justify-between gap-4">
        <div>
          <h2 id="journal-entries-title" class="text-lg font-semibold">
            {{ account ? `Boekingen ${account.reknr} - ${account.code}` : `Boekingen ${external.naam}` }}
          </h2>
          <p class="text-sm">{{ account ? account.name : external.code }}</p>
        </div>
        <button ref="closeButton" type="button" aria-label="Sluiten" @click="emit('close')">
          <X :size="18" />
        </button>
      </div>
      <div class="mb-3 flex flex-wrap items-end gap-3">
        <label class="form-label">
          Van
          <input v-model="fromDate" type="date" class="form-input" />
        </label>
        <label class="form-label">
          Tot en met
          <input v-model="toDate" type="date" class="form-input" />
        </label>
        <p v-if="invalidPeriod" role="alert" class="text-sm text-[#a46e48]">
          De begindatum moet op of vóór de einddatum liggen.
        </p>
      </div>
      <DataTable class="min-h-0 flex-1" table-class="min-w-[900px] bg-(--color-table-background) text-(--color-primary)">
        <thead>
          <tr>
            <th>Datum</th>
            <th>Code</th>
            <th>Volgnr.</th>
            <th>Factuur</th>
            <th>Omschrijving</th>
            <th>{{ account ? "Externe" : "Rekening" }}</th>
            <th class="text-right">Debet</th>
            <th class="text-right">Credit</th>
            <th class="text-right">Lopend</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="entry in filteredEntries"
            :key="entry.key"
            class="table-row cursor-pointer"
            @click="emit('select', entry.key)">
            <td>
              <button
                type="button"
                class="font-medium underline"
                :aria-label="`Ga naar transactie ${shortDate(entry.date)} ${entry.description}`"
                @click.stop="emit('select', entry.key)">
                {{ shortDate(entry.date) }}
              </button>
            </td>
            <td>{{ entry.code || "—" }}</td>
            <td>{{ entry.sequence ?? "—" }}</td>
            <td>{{ entry.reference || "—" }}</td>
            <td class="max-w-57.5 truncate">{{ entry.description }}</td>
            <td>{{ account ? entry.externalName || "—" : entry.accountLabel }}</td>
            <td class="text-right">{{ entry.debit ? money(entry.debit) : "—" }}</td>
            <td class="text-right">{{ entry.credit ? money(entry.credit) : "—" }}</td>
            <td class="text-right">{{ entry.runningBalance === undefined ? "—" : money(entry.runningBalance) }}</td>
          </tr>
          <tr v-if="!filteredEntries.length">
            <td colspan="9" class="py-6 text-center">Geen boekingen gevonden.</td>
          </tr>
        </tbody>
        <tfoot class="bg-(--color-table-background) sticky bottom-0 font-semibold">
          <tr class="border-(--color-border) border-t">
            <th colspan="6">Totaal geselecteerde periode</th>
            <td class="text-right">{{ money(filteredTotals.debit) }}</td>
            <td class="text-right">{{ money(filteredTotals.credit) }}</td>
            <td class="text-right" :aria-label="`Saldo geselecteerde periode: ${money(filteredTotals.balance)}`">
              {{ money(filteredTotals.balance) }}
            </td>
          </tr>
        </tfoot>
      </DataTable>
      <FooterInfo
        footer-title="Boekjaartotalen"
        :footer-text-items="[
          `Debet: ${money(entryTotals.debit)}`,
          `Credit: ${money(entryTotals.credit)}`,
        ]"
        :footer-right-text="`Saldo (incl. beginstand): ${balance === undefined ? 'niet beschikbaar' : money(balance)}`" />
    </section>
  </div>
</template>
