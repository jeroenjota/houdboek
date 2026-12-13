<script setup>
import { inject } from "vue";
import {
  CircleHelp,
  Pencil,
  Plus,
  Search,
} from "@lucide/vue";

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
  resetJournalForm,
} = inject("bookkeeping");
</script>

<template>
  <div class="mb-7 flex flex-wrap items-end justify-between gap-4">
    <div>
      <p class="mb-1.5 text-[11px] font-medium text-slate-400">
        BOEKHOUDING
      </p>
      <h1 class="text-[27px] font-semibold tracking-[-1.1px]">
        Transacties
      </h1>
      <p class="mt-1 text-[13px] text-slate-500">
        Elke boeking heeft een debet- en creditzijde.
      </p>
    </div>
    <button
      class="primary-button flex h-10 items-center gap-2 rounded-lg px-4 text-[12px] font-semibold text-white"
      @click="
        resetJournalForm();
        showJournalModal = true;
      ">
      <Plus :size="16" /> Nieuwe boeking
    </button>
  </div>
  <div class="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
    <div
      class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
      <p class="text-[11px] text-slate-500">Totaal debet</p>
      <p class="mt-3 text-[22px] font-semibold">
        {{ money(journalTotals.debit) }}
      </p>
    </div>
    <div
      class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
      <p class="text-[11px] text-slate-500">Totaal credit</p>
      <p class="mt-3 text-[22px] font-semibold">
        {{ money(journalTotals.credit) }}
      </p>
    </div>
    <div
      class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
      <p class="text-[11px] text-slate-500">Grootboekrekeningen</p>
      <p class="mt-3 text-[22px] font-semibold">
        {{ ledgerAccounts.length }}
        <span class="text-[12px] font-normal text-slate-400"
          >rekeningen</span
        >
      </p>
    </div>
  </div>
  <section
    class="mb-5 overflow-hidden rounded-xl border border-slate-200/80 bg-white">
    <div
      class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
      <div>
        <h2 class="text-[13px] font-semibold">Boekingen</h2>
        <p class="mt-1 text-[10px] text-slate-400">
          Transacties en bijbehorende grootboekregels
        </p>
      </div>
      <label
        class="flex h-8 items-center gap-2 rounded-lg border border-slate-200 px-2.5">
        <Search :size="14" class="text-slate-400" />
        <input
          v-model="journalQuery"
          class="w-40 border-0 bg-transparent text-[11px] outline-none placeholder:text-slate-400"
          placeholder="Zoek boekingen..." />
      </label>
    </div>
    <div class="overflow-x-auto">
      <table class="w-full min-w-[980px] text-left">
        <thead>
          <tr class="table-head">
            <th>DATUM</th>
            <th>BOEKING</th>
            <th>OMSCHRIJVING</th>
            <th>REKENING</th>
            <th>EXTERNE</th>
            <th>BTW</th>
            <th class="text-right">DEBET</th>
            <th class="text-right">CREDIT</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="line in filteredLedgerRows"
            :key="line.key"
            class="table-row">
            <td>{{ shortDate(line.date) }}</td>
            <td class="font-medium text-slate-700">
              {{ line.number }}
            </td>
            <td class="max-w-[230px] truncate">
              {{ line.description
              }}<span
                v-if="line.reference !== '—'"
                class="mt-0.5 block text-[9px] text-slate-400"
                >Ref. {{ line.reference }}</span
              >
            </td>
            <td>
              <span class="font-medium text-slate-700">{{
                line.account
              }}</span
              ><span class="ml-1.5">{{ line.accountName }}</span>
            </td>
            <td>{{ line.externalName || "—" }}</td>
            <td>
              {{
                line.vatRate === "Gemengd"
                  ? "Gemengd"
                  : `${line.vatRate}%`
              }}
            </td>
            <td class="text-right font-medium text-slate-700">
              {{ line.debit ? money(line.debit) : "—" }}
            </td>
            <td class="pr-5 text-right font-medium text-slate-700">
              {{ line.credit ? money(line.credit) : "—" }}
            </td>
            <td class="pr-3 text-right">
              <button
                v-if="line.lineIndex === 0"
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
            </td>
          </tr>
          <tr v-if="!filteredLedgerRows.length">
            <td
              colspan="9"
              class="py-12 text-center text-[12px] text-slate-400">
              Geen grootboekregels gevonden.
            </td>
          </tr>
        </tbody>
        <tfoot
          v-if="!journalQuery"
          class="border-t border-slate-200 bg-[#fafbf9]">
          <tr class="text-[10px] font-semibold text-slate-700">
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
        </tfoot>
      </table>
    </div>
  </section>
  <section
    class="overflow-hidden rounded-xl border border-slate-200/80 bg-white">
    <div class="border-b border-slate-100 px-5 py-4">
      <h2 class="text-[13px] font-semibold">Rekeningsaldi</h2>
      <p class="mt-1 text-[10px] text-slate-400">
        Debet en credit per grootboekrekening
      </p>
    </div>
    <div class="overflow-x-auto">
      <table class="w-full min-w-[600px] text-left">
        <thead>
          <tr class="table-head">
            <th>REKENING</th>
            <th>GROEP</th>
            <th class="text-right">DEBET</th>
            <th class="text-right">CREDIT</th>
            <th class="text-right">SALDO</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="account in accountTotals"
            :key="account.code"
            class="table-row">
            <td>
              <span class="font-medium text-slate-700">{{
                account.code
              }}</span
              ><span class="ml-2">{{ account.name }}</span>
            </td>
            <td>{{ account.group }}</td>
            <td class="text-right">
              {{ account.debit ? money(account.debit) : "—" }}
            </td>
            <td class="text-right">
              {{ account.credit ? money(account.credit) : "—" }}
            </td>
            <td class="pr-5 text-right font-medium text-slate-700">
              {{
                account.balance
                  ? `${money(Math.abs(account.balance))} ${account.balance > 0 ? "D" : "C"}`
                  : "—"
              }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
  <section
    class="mt-5 overflow-hidden rounded-xl border border-slate-200/80 bg-white">
    <div class="border-b border-slate-100 px-5 py-4">
      <h2 class="text-[13px] font-semibold">
        Debiteuren- en crediteurenboek
      </h2>
      <p class="mt-1 text-[10px] text-slate-400">
        Open saldo per klant of leverancier, gekoppeld aan rekening 1300
        of 1400
      </p>
      <div class="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[10px]">
        <span class="text-slate-500"
          >Te ontvangen
          <strong class="ml-1 text-slate-800">{{
            money(debtorOpenTotal)
          }}</strong></span
        >
        <span class="text-slate-500"
          >Te betalen
          <strong class="ml-1 text-slate-800">{{
            money(creditorOpenTotal)
          }}</strong></span
        >
      </div>
    </div>
    <div class="overflow-x-auto">
      <table class="w-full min-w-[650px] text-left">
        <thead>
          <tr class="table-head">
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
              <span class="font-medium text-slate-700">{{
                party.name
              }}</span
              ><span class="mt-0.5 block text-[9px] text-slate-400">{{
                party.email || "Geen e-mailadres"
              }}</span>
            </td>
            <td>
              {{
                party.type === "customer"
                  ? "Klant / debiteur"
                  : party.type === "supplier"
                    ? "Leverancier / crediteur"
                    : "Beide"
              }}
            </td>
            <td>
              <span class="font-medium text-slate-700">{{
                party.accountCode
              }}</span
              ><span class="ml-1.5">{{
                party.accountCode === "1300" ? "Debiteuren" : "Crediteuren"
              }}</span>
            </td>
            <td class="text-right font-medium text-slate-700">
              {{ party.balance ? money(Math.abs(party.balance)) : "—" }}
            </td>
            <td class="pr-5">
              {{
                party.hasEntries
                  ? party.balance
                    ? party.accountCode === "1300"
                      ? "Te ontvangen"
                      : "Te betalen"
                    : "Vereffend"
                  : "Geen boekingen"
              }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
  <p class="mt-4 flex items-center gap-1.5 text-[10px] text-slate-400">
    <CircleHelp :size="13" /> Dit transactiescherm gebruikt
    voorbeeldboekingen en een beperkt voorbeeldrekeningschema.
  </p>
</template>
