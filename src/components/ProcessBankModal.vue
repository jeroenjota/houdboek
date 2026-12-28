<script setup>
import { computed, inject, ref } from "vue";
import { bankAccountForIban } from "../bankTotals.mjs";
import { bankCounterSuggestions, findBankCounterparty } from "../bankProcessing.mjs";

const emit = defineEmits(["close"]);
const {
  yearBankEntries,
  bankImportEntries,
  ledgerEntries,
  ledgerAccounts,
  invoices,
  purchaseInvoices,
  externen,
  accountRoleSettings,
  externalsForAccount,
  money,
  shortDate,
  buildBankProcessingLines,
  saveBankProcessingRow,
} = inject("bookkeeping");

const rows = ref(
  yearBankEntries.value
    .filter((transaction) => transaction.status === "nieuw")
    .map((transaction) => ({
      transaction,
      selected: false,
      reference: transaction.bank_referentie || "",
      description: transaction.omschrijving || "Banktransactie",
      lines: [
        {
          account: "",
          externalId: "",
          amount: Math.abs(Number(transaction.bedrag)).toFixed(2),
          description: "",
          vatRate: "0",
        },
      ],
      suggestion: "",
      invoice: null,
      error: "",
    })),
);
const saving = ref(false);
const splitRow = ref(null);
const splitLines = ref([]);
const splitError = ref("");
const accountFor = (transaction) =>
  bankAccountForIban(
    transaction.rekening_iban,
    ledgerAccounts,
    accountRoleSettings.value.bankAccountId,
  );
const cents = (value) => {
  const number = Number(value);
  const rounded = Math.round(number * 100);
  return value !== "" &&
    Number.isSafeInteger(rounded) &&
    Math.abs(number * 100 - rounded) < 0.0001
    ? rounded
    : null;
};
const matchingEntries = computed(() => {
  const bankPostingIds = new Set(
    bankImportEntries.value
      .map((entry) => String(entry.journaalpost_id))
      .filter((id) => id !== "null"),
  );
  return ledgerEntries.value.filter(
    (entry) => !bankPostingIds.has(String(entry.id)),
  );
});
const suggestions = (row) =>
  bankCounterSuggestions(
    row.transaction,
    matchingEntries.value,
    ledgerAccounts,
    invoices.value,
    purchaseInvoices.value,
  );
const account = (code) => ledgerAccounts.find((item) => item.code === code);
const availableAccounts = (row) =>
  ledgerAccounts
    .filter((item) => item.code !== accountFor(row.transaction)?.code)
    .sort((left, right) =>
      left.code.localeCompare(right.code, "nl-NL", { numeric: true }),
    );

function chooseSuggestion(row) {
  const chosen = suggestions(row).find((item) => item.key === row.suggestion);
  if (!chosen) {
    row.invoice = null;
    return;
  }
  row.lines = [
    {
      account: chosen.account,
      externalId: chosen.externalId,
      amount: Math.abs(Number(row.transaction.bedrag)).toFixed(2),
      description: "",
      vatRate: "0",
    },
  ];
  row.invoice = chosen.invoice;
  row.selected = true;
}

function changeAccount(row) {
  row.lines[0].vatRate = "0";
  setCounterparty(row.transaction, row.lines[0]);
  row.suggestion = "";
  row.invoice = null;
  row.selected = true;
}

function changeSplitAccount(line) {
  line.vatRate = "0";
  setCounterparty(splitRow.value.transaction, line);
}

function vatAmountFor(transaction, line) {
  if (!Number(line.vatRate) || !cents(line.amount)) return null;
  const result = buildBankProcessingLines(
    transaction,
    { lines: [line], invoice: null },
    accountFor(transaction)?.code || "",
  );
  return result.error ? null : Math.abs(result.lines[1].vatAmount ?? 0);
}

function setCounterparty(transaction, line) {
  const matched = findBankCounterparty(transaction, externen.value);
  line.externalId =
    account(line.account)?.externalRequired &&
    matched &&
    externalsForAccount(line.account).some((party) => String(party.id) === String(matched.id))
      ? String(matched.id)
      : "";
}

function validate(row, lines) {
  const bank = accountFor(row.transaction);
  if (!bank) return "De bankrekening is niet ingesteld.";
  if (!row.description.trim()) return "Vul een omschrijving in.";
  if (row.reference.trim().length > 255)
    return "De referentie mag maximaal 255 tekens bevatten.";
  let total = 0;
  for (const line of lines) {
    const selected = account(line.account);
    const amount = cents(line.amount);
    if (!selected || selected.code === bank.code)
      return "Kies per regel een geldige tegenrekening.";
    if (amount === null || amount <= 0)
      return "Vul per regel een positief bedrag in hele centen in.";
    if (selected.externalRequired && !line.externalId)
      return "Kies de bijbehorende klant of leverancier.";
    if (
      line.externalId &&
      !externalsForAccount(line.account).some(
        (party) => String(party.id) === String(line.externalId),
      )
    )
      return "De gekozen externe past niet bij de rekening.";
    total += amount;
  }
  if (total !== cents(Math.abs(Number(row.transaction.bedrag))))
    return "De bedragen moeten samen gelijk zijn aan het bankbedrag.";
  return buildBankProcessingLines(row.transaction, { ...row, lines }, bank.code).error;
}

function openSplit(row) {
  splitRow.value = row;
  splitLines.value = row.lines.map((line) => ({ ...line }));
  if (splitLines.value.length === 1)
    splitLines.value.push({
      account: "",
      externalId: "",
      amount: "",
      description: "",
      vatRate: "0",
    });
  splitError.value = "";
}

function acceptSplit() {
  const error = validate({ ...splitRow.value, invoice: null }, splitLines.value);
  if (error) {
    splitError.value = error;
    return;
  }
  splitRow.value.lines = splitLines.value.map((line) => ({ ...line }));
  splitRow.value.suggestion = "";
  splitRow.value.invoice = null;
  splitRow.value.selected = true;
  splitRow.value = null;
}

async function save() {
  if (saving.value) return;
  saving.value = true;
  try {
    for (const row of rows.value) {
      if (!row.selected || row.transaction.status !== "nieuw") continue;
      row.error = validate(row, row.lines);
      if (row.error) continue;
      try {
        await saveBankProcessingRow(
          row.transaction,
          row,
          accountFor(row.transaction).code,
        );
        row.selected = false;
      } catch (error) {
        row.error = error.message;
      }
    }
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div
    class="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4">
    <section
      class="modal-card bg-(--color-backdrop) max-w-284 flex max-h-[calc(100dvh-2rem)] w-full flex-col rounded-2xl p-4 shadow-2xl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="process-bank-title">
      <div class="flex items-center justify-between gap-3">
        <h2 id="process-bank-title" class="text-lg font-semibold">
          Banktransacties verwerken
        </h2>
        <button
          type="button"
          aria-label="Sluiten"
          :disabled="saving"
          @click="emit('close')">
          ×
        </button>
      </div>
      <p class="my-3 text-xs">
        Selecteer de te boeken regels. Bedragen zijn inclusief btw. Kies bij
        directe kosten of omzet een btw-percentage; bij een eerder geboekte
        factuur of bon boek je de btw niet opnieuw.
      </p>
      <div class="min-h-0 overflow-auto">
        <table class="min-w-[80%] border-collapse text-left text-xs">
          <colgroup>
            <col class="w-[2%]" />
            <col class="w-[5%]" />
            <col class="w-[15%]" />
            <col class="w-[10%]" />
            <col class="w-[30%]" />
            <col class="w-[10%]" />
            <col class="w-[8%]" />
            <col class="w-[5%]" />
            <col class="w-[10%]" />
            <col class="w-[5%]" />
            <col class="w-[2%]" />
          </colgroup>
          <thead>
            <tr class="table-head">
              <th>Boek</th>
              <th>Datum</th>
              <th>Tegenrekening (IBAN)</th>
              <th>Referentie</th>
              <th>Omschrijving</th>
              <th>Debet</th>
              <th>Credit</th>
              <th>Btw</th>
              <th>Bedrag</th>
              <th>Tegenboeking</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in rows"
              :key="row.transaction.id"
              class="border-(--color-border) border-b align-top">
              <td class="p-1">
                <input
                  v-model="row.selected"
                  type="checkbox"
                  :disabled="saving || row.transaction.status !== 'nieuw'"
                  :aria-label="`Bankregel ${row.transaction.bank_referentie} selecteren`" />
              </td>
              <td class="p-1">
                <span class="form-input bank-readonly">
                  {{ shortDate(row.transaction.boekdatum.slice(0, 10)) }}
                </span>
              </td>
              <td class="p-1">
                <span class="form-input bank-readonly min-w-48">
                  {{ row.transaction.tegenpartij_rekeningnummer || "—" }}
                </span>
              </td>
              <td class="p-1">
                <input
                  v-model="row.reference"
                  class="form-input min-w-32"
                  maxlength="255"
                  :disabled="saving || row.transaction.status !== 'nieuw'"
                  :aria-label="`Referentie ${row.transaction.id}`" />
              </td>
              <td class="p-1">
                <input
                  v-model="row.description"
                  class="form-input min-w-40"
                  :disabled="saving || row.transaction.status !== 'nieuw'"
                  :aria-label="`Omschrijving ${row.transaction.id}`" />
              </td>
              <td v-for="side in ['debit', 'credit']" :key="side" class="p-1">
                <span
                  v-if="
                    Number(row.transaction.bedrag) > 0 === (side === 'debit')
                  "
                  class="form-input bank-readonly"
                  >{{
                    accountFor(row.transaction)?.code ||
                    "Bankrekening ontbreekt"
                  }}</span
                >
                <template v-else-if="row.lines.length === 1">
                  <select
                    v-model="row.lines[0].account"
                    class="form-input min-w-36"
                    :disabled="saving || row.transaction.status !== 'nieuw'"
                    :aria-label="`${side === 'debit' ? 'Debet' : 'Credit'} ${row.transaction.id}`"
                    @change="changeAccount(row)">
                    <option value="">Rekening</option>
                    <option
                      v-for="item in availableAccounts(row)"
                      :key="item.code"
                      :value="item.code">
                      {{ item.code }} ({{ item.reknr }})
                    </option>
                  </select>
                  <select
                    v-if="account(row.lines[0].account)?.externalRequired"
                    v-model="row.lines[0].externalId"
                    class="form-input mt-1"
                    :disabled="saving || row.transaction.status !== 'nieuw'"
                    :aria-label="`Externe ${row.transaction.id}`"
                    @change="
                      row.suggestion = '';
                      row.invoice = null;
                    ">
                    <option value="">Kies externe</option>
                    <option
                      v-for="party in externalsForAccount(row.lines[0].account)"
                      :key="party.id"
                      :value="String(party.id)">
                      {{ party.naam }}
                    </option>
                  </select>
                </template>
                <span v-else class="form-input bank-readonly">{{ row.lines.length }} tegenregels</span>
              </td>
              <td class="p-1">
                <template v-if="row.lines.length === 1">
                  <select
                    v-model="row.lines[0].vatRate"
                    class="form-input min-w-20"
                    :disabled="saving || row.transaction.status !== 'nieuw' || !!row.invoice || !account(row.lines[0].account)?.vatDirection"
                    :aria-label="`Btw ${row.transaction.id}`">
                    <option value="0">0%</option>
                    <option value="9">9%</option>
                    <option value="21">21%</option>
                  </select>
                  <span v-if="vatAmountFor(row.transaction, row.lines[0]) !== null" class="block text-xs">
                    {{ money(vatAmountFor(row.transaction, row.lines[0])) }}
                  </span>
                </template>
                <span v-else class="form-input bank-readonly">Per regel</span>
              </td>
              <td class="p-1">
                <span class="form-input bank-readonly text-right">
                  {{ money(Math.abs(Number(row.transaction.bedrag))) }}
                </span>
              </td>
              <td class="p-1">
                <select
                  v-model="row.suggestion"
                  class="form-input max-w-60"
                  :disabled="saving || row.transaction.status !== 'nieuw'"
                  :aria-label="`Tegenboeking ${row.transaction.id}`"
                  @change="chooseSuggestion(row)">
                  <option value="">Kies</option>
                  <option
                    v-for="item in suggestions(row)"
                    :key="item.key"
                    :value="item.key">
                    {{ item.label }}
                  </option>
                </select>
                <span v-if="row.invoice" class="block"
                  >Factuur wordt gekoppeld</span
                >
                <span
                  v-if="row.error"
                  class="block text-[#a46e48]"
                  role="alert"
                  >{{ row.error }}</span
                >
                <span
                  v-else-if="row.transaction.status === 'geboekt'"
                  class="block"
                  >Geboekt</span
                >
              </td>
              <td class="p-1">
                <button
                  type="button"
                  class="table-action whitespace-nowrap"
                  :disabled="saving || row.transaction.status !== 'nieuw'"
                  @click="openSplit(row)">
                  Meerdere
                </button>
              </td>
            </tr>
          </tbody>
        </table>
        <p v-if="!rows.length" class="py-6 text-sm">
          Er zijn geen banktransacties meer te verwerken in dit boekjaar.
        </p>
      </div>
      <div class="mt-4 flex justify-end gap-2">
        <button
          type="button"
          class="rounded-lg border px-3 py-2 text-xs"
          :disabled="saving"
          @click="emit('close')">
          Sluiten
        </button>
        <button
          type="button"
          class="primary-button rounded-lg px-3 py-2 text-xs"
          :disabled="
            saving ||
            !rows.some(
              (row) => row.selected && row.transaction.status === 'nieuw',
            )
          "
          @click="save">
          {{ saving ? "Bezig met boeken…" : "Geselecteerde regels boeken" }}
        </button>
      </div>
    </section>
  </div>
  <div
    v-if="splitRow"
    class="modal-backdrop fixed inset-0 z-[60] flex items-center justify-center p-4">
    <section
      class="modal-card bg-(--color-backdrop) max-h-[calc(100dvh-2rem)] w-full max-w-4xl overflow-auto rounded-2xl p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="split-bank-title">
      <h2 id="split-bank-title" class="text-lg font-semibold">
        Tegenregels verdelen ·
        {{ money(Math.abs(Number(splitRow.transaction.bedrag))) }}
      </h2>
      <p class="my-2 text-xs">
        De tegenregels moeten samen gelijk zijn aan het bankbedrag. Alle
        bedragen zijn inclusief btw.
      </p>
      <p v-if="splitRow.invoice" class="my-2 text-xs">
        Bij het overnemen van de verdeling vervalt de gekozen factuurkoppeling.
      </p>
      <div
        v-for="(line, index) in splitLines"
        :key="index"
        class="my-2 grid grid-cols-1 gap-2 sm:grid-cols-[2fr_1fr_1fr_2fr_auto]">
        <div>
          <select
            v-model="line.account"
            class="form-input"
            :aria-label="`Rekening regel ${index + 1}`"
            @change="changeSplitAccount(line)">
            <option value="">Kies rekening</option>
            <option
              v-for="item in availableAccounts(splitRow)"
              :key="item.code"
              :value="item.code">
              {{ item.code }} — {{ item.name }}
            </option>
          </select>
          <select
            v-if="account(line.account)?.externalRequired"
            v-model="line.externalId"
            class="form-input mt-1"
            :aria-label="`Externe regel ${index + 1}`">
            <option value="">Kies externe</option>
            <option
              v-for="party in externalsForAccount(line.account)"
              :key="party.id"
              :value="String(party.id)">
              {{ party.naam }}
            </option>
          </select>
        </div>
        <input
          v-model="line.amount"
          type="number"
          min="0.01"
          step="0.01"
          class="form-input"
          :aria-label="`Bedrag regel ${index + 1}`"
          placeholder="Bedrag" />
        <div>
          <select
            v-model="line.vatRate"
            class="form-input"
            :disabled="!account(line.account)?.vatDirection"
            :aria-label="`Btw regel ${index + 1}`">
            <option value="0">0%</option>
            <option value="9">9%</option>
            <option value="21">21%</option>
          </select>
          <span v-if="vatAmountFor(splitRow.transaction, line) !== null" class="block text-xs">
            {{ money(vatAmountFor(splitRow.transaction, line)) }}
          </span>
        </div>
        <input
          v-model="line.description"
          class="form-input"
          :aria-label="`Omschrijving regel ${index + 1}`"
          placeholder="Omschrijving (optioneel)" />
        <button
          type="button"
          class="table-action"
          :disabled="splitLines.length <= 1"
          @click="splitLines.splice(index, 1)">
          Verwijder
        </button>
      </div>
      <p v-if="splitError" role="alert" class="text-xs text-[#a46e48]">
        {{ splitError }}
      </p>
      <div class="mt-4 flex flex-wrap justify-between gap-2">
        <button
          type="button"
          class="table-action"
          @click="
            splitLines.push({
              account: '',
              externalId: '',
              amount: '',
              description: '',
              vatRate: '0',
            })
          ">
          Regel toevoegen
        </button>
        <div class="flex gap-2">
          <button
            type="button"
            class="rounded-lg border px-3 py-2 text-xs"
            @click="splitRow = null">
            Annuleren</button
          ><button
            type="button"
            class="primary-button rounded-lg px-3 py-2 text-xs"
            @click="acceptSplit">
            Verdeling overnemen
          </button>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.bank-readonly {
  display: block;
  background-color: var(--color-slate-300);
  white-space: nowrap;
}

.bank-readonly,
.form-input:disabled {
  color: var(--color-slate-900);
  cursor: default;
}
</style>
