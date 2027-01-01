<script setup>
import { computed, inject } from "vue";
import { BookOpen, Check, Plus, X } from "@lucide/vue";

const {
  showJournalModal,
  editingBookNumber,
  activeBankImportId,
  editingBankImportId,
  addJournalEntry,
  openCreateExternalModal,
  openCreateLedgerAccountModal,
  journalForm,
  splitJournalDraft,
  journalMode,
  journalFormError,
  ledgerEntries,
  onQuickAccountChange,
  ledgerAccounts,
  accountTotals,
  externalsForAccount,
  money,
  draftDebits,
  draftCredits,
  draftVatAmount,
  onJournalAccountChange,
  accountForCode,
  removeJournalLine,
  addJournalLine,
  journalSaving,
} = inject("bookkeeping");

const accountBalances = computed(
  () =>
    new Map(
      accountTotals.value.map((account) => [
        String(account.id),
        account.balance,
      ]),
    ),
);
const accountBalance = (account) =>
  money(accountBalances.value.get(String(account.id)));

function runningBalance(accountCode, lineIndex) {
  const account = accountTotals.value.find(
    (candidate) => candidate.code === accountCode,
  );
  if (!account || account.balance == null) return "—";

  let balanceCents = Math.round(Number(account.balance) * 100);
  if (!Number.isSafeInteger(balanceCents)) return "—";

  if (editingBookNumber.value) {
    const original = ledgerEntries.value.find(
      (entry) => entry.number === editingBookNumber.value,
    );
    const originalNetCents = (original?.lines ?? []).reduce(
      (sum, line) =>
        line.account === accountCode
          ? sum +
            Math.round(Number(line.debit || 0) * 100) -
            Math.round(Number(line.credit || 0) * 100)
          : sum,
      0,
    );
    balanceCents -= originalNetCents;
  }

  const effectiveLines = editingBookNumber.value
    ? journalForm.value.lines
    : splitJournalDraft.value.lines;
  for (const line of effectiveLines.slice(0, lineIndex + 1)) {
    if (line.account !== accountCode) continue;
    balanceCents +=
      Math.round(Number(line.debit || 0) * 100) -
      Math.round(Number(line.credit || 0) * 100);
  }

  return money(balanceCents / 100);
}
</script>

<template>
  <Transition name="modal">
    <div
      v-if="showJournalModal"
      class="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
      @click.self="showJournalModal = false">
      <section
        class="modal-card max-w-300 bg-(--color-backdrop) max-h-[calc(100dvh-2rem)] w-full overflow-y-auto rounded-2xl p-2 shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="journal-modal-title">
        <div class="mb-2 flex items-center justify-between">
          <div class="flex items-center gap-3">
            <span
              class="bg-(--color-icon-bg) text-(--color-icon) flex h-9 w-9 items-center justify-center rounded-xl">
              <BookOpen :size="17" />
            </span>
            <h2 id="journal-modal-title" class="text-lg font-semibold">
              {{
                editingBookNumber
                  ? "Transactie aanpassen"
                  : activeBankImportId !== null
                    ? "Banktransactie boeken"
                    : "Nieuwe transactie"
              }}
            </h2>
          </div>
          <button
            type="button"
            class="text-slate-100"
            aria-label="Sluiten"
            @click="showJournalModal = false">
            <X :size="17" />
          </button>
        </div>
        <form class="space-y-5" @submit.prevent="addJournalEntry">
          <div
            class="grid grid-cols-1 gap-4"
            :class="activeBankImportId === null && !editingBookNumber ? 'sm:grid-cols-6' : editingBookNumber && activeBankImportId === null ? 'sm:grid-cols-7' : 'sm:grid-cols-5'">
            <label class="form-label"
              >Datum<input
                v-model="journalForm.date"
                required
                type="date"
                :readonly="editingBankImportId !== null"
                class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
            /></label>
            <label class="form-label"
              >Boeknummer<input
                v-model="journalForm.bookNumber"
                required
                class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
                placeholder="Bijv. BK-2026-006"
            /></label>
            <label v-if="activeBankImportId === null" class="form-label"
              >Boekcode<input
                v-model="journalForm.bookCode"
                maxlength="20"
                :readonly="editingBankImportId !== null"
                class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
                placeholder="Bijv. D17"
            /></label>
            <label v-if="editingBookNumber" class="form-label"
              >Volgnr.<input
                v-model="journalForm.sequence"
                type="number"
                min="1"
                step="1"
                :required="editingBankImportId !== null"
                class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
            /></label>
            <label class="form-label"
              >Referentie<input
                v-model="journalForm.reference"
                maxlength="255"
                class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
                placeholder="Factuurnummer"
            /></label>
            <label class="form-label sm:col-span-2"
              >Omschrijving<input
                v-model="journalForm.description"
                required
                class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
                placeholder="Bijv. betaling van klant"
            /></label>
          </div>
          <div class="flex flex-wrap justify-end gap-2">
            <div class="bg-(--color-input-bg) inline-flex rounded-lg p-1">
              <button
                v-if="!editingBookNumber || journalMode === 'single'"
                type="button"
                class="rounded-md px-3 py-1.5 text-xs font-medium"
                :class="
                  journalMode === 'single'
                    ? 'bg-(--color-secondary) text-(--color-surface) shadow-xs'
                    : 'text-(--color-primary)'
                "
                @click="
                  journalMode = 'single';
                  journalFormError = '';
                ">
                Eén regel
              </button>
              <button
                type="button"
                class="rounded-md px-3 py-1.5 text-xs font-medium"
                :class="
                  journalMode === 'split'
                    ? 'bg-(--color-secondary) text-(--color-surface) shadow-xs'
                    : 'text-(--color-primary)'
                "
                @click="
                  journalMode = 'split';
                  journalFormError = '';
                ">
                Meerdere regels
              </button>
            </div>
            <button
              type="button"
              class="text-(--color-primary) bg-(--color-input-bg) border-(--color-border) hover:bg-(--color-hover) flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium"
              @click="openCreateExternalModal()">
              <Plus :size="14" /> Nieuwe externe
            </button>
            <button
              type="button"
              class="text-(--color-primary) bg-(--color-input-bg) border-(--color-border) hover:bg-(--color-hover) flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium"
              @click="openCreateLedgerAccountModal()">
              <Plus :size="14" /> Nieuwe grootboekrekening
            </button>
          </div>
          <p v-if="journalMode === 'single'" class="text-xs text-slate-100"></p>
          <p v-else-if="editingBookNumber" class="text-xs text-slate-100">
            In deze stand voer je btw- en andere splitsingen zelf als
            grootboekregels in; het btw-percentage wordt bij de boeking bewaard.
          </p>
          <p v-else class="text-xs text-slate-100">
            Kies per kosten- of omzetregel inclusief of exclusief btw en het
            btw-percentage. Btw-regels worden automatisch toegevoegd; vul de
            tegenrekening in voor het brutobedrag.
          </p>
          <template v-if="journalMode === 'single'">
            <div
              class="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1.15fr)_minmax(0,0.5fr)_minmax(0,0.5fr)_minmax(0,0.5fr)] gap-2">
              <label class="form-label min-w-0"
                >Debet
                <select
                  v-model="journalForm.debitAccount"
                  class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
                  @change="onQuickAccountChange('debit')">
                  <option value="">Selecteer rekening</option>
                  <option
                    v-for="account in ledgerAccounts"
                    :key="account.code"
                    :value="account.code">
                      {{ account.code }} — {{ account.name }} ({{ accountBalance(account) }})
                  </option>
                </select>
              </label>
              <label class="form-label min-w-0"
                >Credit
                <select
                  v-model="journalForm.creditAccount"
                  class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
                  @change="onQuickAccountChange('credit')">
                  <option value="">Selecteer rekening</option>
                  <option
                    v-for="account in ledgerAccounts"
                    :key="account.code"
                    :value="account.code">
                      {{ account.code }} — {{ account.name }} ({{ accountBalance(account) }})
                  </option>
                </select>
              </label>
              <label class="form-label min-w-20"
                >Bedrag<input
                  v-model="journalForm.amount"
                  required
                  type="number"
                  min="0.01"
                  step="0.01"
                  class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
                  placeholder="0,00"
              /></label>
              <label class="form-label min-w-0"
                >Bedrag is
                <select
                  v-model="journalForm.amountIncludesVat"
                  class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)">
                  <option :value="true">Inclusief</option>
                  <option :value="false">Exclusief</option>
                </select>
              </label>
              <label class="form-label min-w-0"
                >BTW %
                <select
                  v-model="journalForm.vatRate"
                  class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)">
                  <option value="0">0%</option>
                  <option value="9">9%</option>
                  <option value="21">21%</option>
                </select>
              </label>
            </div>
            <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label
                v-if="externalsForAccount(journalForm.debitAccount).length"
                class="form-label"
                >Klant / leverancier bij debet
                <select
                  v-model="journalForm.debitExternalId"
                  class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)">
                  <option value="">Selecteer externe</option>
                  <option
                    v-for="party in externalsForAccount(
                      journalForm.debitAccount,
                    )"
                    :key="party.id"
                    :value="party.id">
                    {{ party.naam }}
                  </option>
                </select>
              </label>
              <label
                v-if="externalsForAccount(journalForm.creditAccount).length"
                class="form-label"
                >Klant / leverancier bij credit
                <select
                  v-model="journalForm.creditExternalId"
                  class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)">
                  <option value="">Selecteer externe</option>
                  <option
                    v-for="party in externalsForAccount(
                      journalForm.creditAccount,
                    )"
                    :key="party.id"
                    :value="party.id">
                    {{ party.naam }}
                  </option>
                </select>
              </label>
              <div
                class="bg-(--color-input-bg) text-(--color-primary) flex items-center justify-between rounded-lg px-3.5 py-3 text-xs sm:col-span-2">
                <span>
                  Debet
                  <strong class="ml-1">{{ money(draftDebits) }}</strong></span
                >
                <span>
                  Credit
                  <strong class="ml-1">{{ money(draftCredits) }}</strong></span
                >
                <span>
                  BTW
                  <strong class="ml-1">{{
                    money(draftVatAmount)
                  }}</strong></span
                >
                <span class="flex items-center gap-1 text-[#54735c]"
                  ><Check :size="13" /> In balans</span
                >
              </div>
            </div>
          </template>
          <template v-else>
            <div
              class="bg-(--color-table-background) text-(--color-primary) border-(--color-border) overflow-x-auto rounded-lg border">
              <table class="min-w-215 w-full text-left">
                <colgroup>
                  <col class="w-[35%]" />
                  <col class="w-[15%]" />
                  <col class="w-[9%]" />
                  <col class="w-[9%]" />
                  <col class="w-[12%]" />
                  <col class="w-[10%]" />
                  <col class="w-[5%]" />
                  <col class="w-[5%]" />
                </colgroup>

                <thead>
                  <tr class="table-head border-(--color-border)">
                    <th>REKENING</th>
                    <th>EXTERNE</th>
                    <th>DEBET (€)</th>
                    <th>CREDIT (€)</th>
                    <th>LOPEND SALDO</th>
                    <th v-if="!editingBookNumber">BEDRAG IS</th>
                    <th v-if="!editingBookNumber">BTW %</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="(line, index) in journalForm.lines"
                    :key="index"
                    class="border-(--color-border) border-t">
                    <td class="p-1.5">
                      <select
                        v-model="line.account"
                        class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) w-full"
                        @change="onJournalAccountChange(line)">
                        <option value="">Selecteer rekening</option>
                        <option
                          v-for="account in ledgerAccounts"
                          :key="account.code"
                          :value="account.code">
                          {{ account.code }} — {{ account.name }} ({{ accountBalance(account) }})
                        </option>
                      </select>
                    </td>
                    <td class="p-2.5">
                      <select
                        v-if="externalsForAccount(line.account).length"
                        v-model="line.externalId"
                        class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) w-full"
                        :aria-required="
                          accountForCode(line.account)?.externalRequired ??
                          false
                        "
                        aria-label="Klant of leverancier">
                        <option value="">
                          {{
                            accountForCode(line.account)?.externalRequired
                              ? "Selecteer verplicht"
                              : "Geen externe"
                          }}
                        </option>
                        <option
                          v-for="party in externalsForAccount(line.account)"
                          :key="party.id"
                          :value="party.id">
                          {{ party.naam }}
                        </option>
                      </select>
                      <span v-else class="px-2 text-xs text-slate-500">—</span>
                    </td>
                    <td class="p-2.5">
                      <input
                        v-model="line.debit"
                        type="number"
                        min="0"
                        step="0.01"
                        class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) w-full text-right"
                        placeholder="0,00"
                        aria-label="Debetbedrag" />
                    </td>
                    <td class="p-2.5">
                      <input
                        v-model="line.credit"
                        type="number"
                        min="0"
                        step="0.01"
                        class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) w-full text-right"
                        placeholder="0,00"
                        aria-label="Creditbedrag" />
                    </td>
                    <td class="p-2.5 text-right font-medium">
                      {{ runningBalance(line.account, index) }}
                    </td>
                    <td v-if="!editingBookNumber" class="p-2.5">
                      <select
                        v-model="line.amountIncludesVat"
                        class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
                        aria-label="Bedrag inclusief of exclusief btw">
                        <option :value="true">Inclusief</option>
                        <option :value="false">Exclusief</option>
                      </select>
                    </td>
                    <td v-if="!editingBookNumber" class="p-2.5">
                      <select
                        v-model="line.vatRate"
                        class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
                        aria-label="Btw-percentage">
                        <option value="0">0%</option>
                        <option value="9">9%</option>
                        <option value="21">21%</option>
                      </select>
                    </td>
                    <td class="w-10 p-2">
                      <button
                        type="button"
                        class="table-action"
                        :disabled="journalForm.lines.length <= 2"
                        aria-label="Regel verwijderen"
                        @click="removeJournalLine(index)">
                        <X :size="14" />
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div
              v-if="
                !editingBookNumber &&
                splitJournalDraft.lines.length > journalForm.lines.length
              "
              class="bg-(--color-input-bg) text-(--color-primary) rounded-lg px-3 py-2 text-xs">
              <p class="font-medium">Automatische btw-regels</p>
              <p
                v-for="line in splitJournalDraft.lines.slice(
                  journalForm.lines.length,
                )"
                :key="`${line.account}-${line.debit ? 'debet' : 'credit'}`">
                {{ line.account }} — debet {{ money(line.debit) }}, credit
                {{ money(line.credit) }}
              </p>
            </div>
            <p
              v-if="!editingBookNumber && splitJournalDraft.error"
              class="text-xs text-[#a46e48]">
              {{ splitJournalDraft.error }}
            </p>
            <div class="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                class="text-(--color-primary) bg-(--color-input-bg) border-(--color-border) hover:bg-(--color-hover) flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium"
                @click="addJournalLine">
                <Plus :size="13" /> Regel toevoegen
              </button>
              <div class="flex gap-5 text-xs">
                <span class="text-slate-100"
                  >Debet
                  <strong class="ml-1">{{ money(draftDebits) }}</strong></span
                ><span class="text-slate-100"
                  >Credit
                  <strong class="ml-1">{{ money(draftCredits) }}</strong></span
                >
              </div>
            </div>
          </template>
          <p
            v-if="journalFormError"
            class="rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs font-medium text-[#a46e48]">
            {{ journalFormError }}
          </p>
          <div
            class="border-(--color-border) flex justify-end gap-2 border-t pt-4">
            <button
              type="button"
              class="text-(--color-surface) border-(--color-border) hover:bg-(--color-hover) h-9 rounded-lg border px-3.5 text-xs font-medium"
              @click="showJournalModal = false">
              Annuleren
            </button>
            <button
              type="submit"
              :disabled="journalSaving"
              class="primary-button text-(--color-surface) flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs font-semibold">
              <Check :size="14" />
              {{
                journalSaving
                  ? "Opslaan..."
                  : editingBookNumber
                    ? "Wijzigingen opslaan"
                    : "Boeking opslaan"
              }}
            </button>
          </div>
        </form>
      </section>
    </div>
  </Transition>
</template>
