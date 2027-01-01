<script setup>
import { computed, inject, ref, watch } from "vue";
import { Plus, Trash2, X } from "@lucide/vue";
import { applyLedgerVatDefault } from "../ledgerVatDefault.mjs";
import { nextPurchaseBookCode } from "../purchaseBookCode.mjs";
import { isInFiscalYear } from "../fiscalYear.mjs";
import InvoiceSettlements from "./InvoiceSettlements.vue";

const props = defineProps({ open: Boolean, invoice: { type: Object, default: null } });
const emit = defineEmits(["close"]);
const {
  externen, ledgerAccounts, ledgerEntries, accountRoleSettings,
  startDataLoading, startDataLoadError, getPurchaseInvoice, addPurchaseInvoice, money,
} = inject("bookkeeping");
const suppliers = computed(() =>
  externen.value.filter((party) =>
    ["leverancier", "beide"].includes(party.relatietype),
  ),
);
const expenseAccounts = computed(() =>
  ledgerAccounts.filter((account) =>
    account.normalSide === "debit" &&
    !account.externalRequired &&
    account.code !== "BTWX" &&
    String(account.id) !== accountRoleSettings.value.bankAccountId,
  ),
);
const privateAccount = computed(() =>
  ledgerAccounts.find(
    (account) =>
      account.code === "PRIV" &&
      account.category === "BALANS" &&
      account.normalSide === "credit" &&
      !account.externalRequired,
  ),
);
const invoiceAccounts = computed(() =>
  privateAccount.value
    ? [...expenseAccounts.value, privateAccount.value]
    : expenseAccounts.value,
);
const hasPrivateLines = computed(() =>
  (form.value.lines ?? []).some((line) => isPrivateLine(line)),
);
const newLine = () => ({ description: "", accountId: "", amount: "", vatRate: "21" });
const isPrivateAccount = (account) =>
  account?.code === "PRIV" && account.id === privateAccount.value?.id;
const isPrivateLine = (line) =>
  String(line.accountId) === String(privateAccount.value?.id);
function selectAccount(line) {
  const account = invoiceAccounts.value.find(
    (item) => String(item.id) === String(line.accountId),
  );
  if (isPrivateAccount(account)) {
    line.vatRate = "0";
    return;
  }
  applyLedgerVatDefault(line, account);
}
const form = ref({});
const error = ref("");
const saving = ref(false);
const loading = ref(false);
const loadFailed = ref(false);
const bookCodeMessage = ref("");
let bookCodePending = false;
let loadVersion = 0;
const totals = computed(() => {
  const amounts = (form.value.lines ?? []).map((line) => {
    const net = Math.round(Number(line.amount || 0) * 100);
    return { net, vat: Math.round(net * Number(line.vatRate) / 100) };
  });
  const net = amounts.reduce((sum, line) => sum + line.net, 0);
  const vat = amounts.reduce((sum, line) => sum + line.vat, 0);
  const sign = form.value.creditNote ? -1 : 1;
  return {
    net: (sign * net) / 100,
    vat: (sign * vat) / 100,
    gross: (sign * (net + vat)) / 100,
  };
});

watch(() => props.open, async (open) => {
  const version = ++loadVersion;
  if (!open) {
    bookCodePending = false;
    return;
  }
  const today = new Date();
  const localDate = (date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const due = new Date(today);
  due.setDate(due.getDate() + 14);
  const dateInFiscalYear = isInFiscalYear(localDate(today), accountRoleSettings.value.fiscalYear);
  form.value = {
    creditNote: false,
    number: "",
    date: dateInFiscalYear ? localDate(today) : "",
    dueDate: dateInFiscalYear ? localDate(due) : "",
    lines: [newLine()],
  };
  error.value = "";
  loadFailed.value = false;
  bookCodeMessage.value = "";
  bookCodePending = !props.invoice;
  suggestBookCode();
  loading.value = Boolean(props.invoice);
  if (props.invoice) {
    try {
      const invoice = await getPurchaseInvoice(props.invoice.id);
      if (version !== loadVersion) return;
      const creditNote = Number(invoice.totaal) < 0;
      form.value = {
        creditNote,
        number: invoice.factuurnummer,
        bookCode: invoice.boekcode ?? "",
        supplierId: invoice.leverancier_id,
        date: invoice.factuurdatum.slice(0, 10),
        dueDate: invoice.vervaldatum.slice(0, 10),
        lines: invoice.regels.map((line) => ({
          description: line.omschrijving,
          accountId: String(line.grootboekrekening_id),
          amount: String(creditNote ? -Number(line.netto_bedrag) : line.netto_bedrag),
          vatRate: String(line.btw_percentage),
        })),
      };
    } catch (reason) {
      if (version !== loadVersion) return;
      error.value = `Inkoopfactuur kon niet worden geladen: ${reason.message}`;
      loadFailed.value = true;
    } finally {
      if (version === loadVersion) loading.value = false;
    }
  }
});

function suggestBookCode() {
  if (!bookCodePending || startDataLoading.value) return;
  bookCodePending = false;
  if (startDataLoadError.value) {
    bookCodeMessage.value = "De transacties konden niet worden geladen. Vul de boekcode zelf in.";
    return;
  }
  const code = nextPurchaseBookCode(ledgerEntries.value);
  if (code) form.value.bookCode = code;
  else bookCodeMessage.value = "Er is geen volgende C-boekcode beschikbaar. Vul de boekcode zelf in.";
}

watch(startDataLoading, suggestBookCode);

async function save() {
  if (saving.value) return;
  saving.value = true;
  error.value = "";
  try {
    await addPurchaseInvoice({
      factuurnummer: form.value.number.trim(),
      boekcode: form.value.bookCode.trim() || null,
      leverancier_id: Number(form.value.supplierId),
      factuurdatum: form.value.date,
      vervaldatum: form.value.dueDate,
      regels: form.value.lines.map((line) => ({
        omschrijving: line.description.trim(),
        grootboekrekening_id: Number(line.accountId),
        netto_bedrag: form.value.creditNote ? -Number(line.amount) : line.amount,
        btw_percentage: Number(line.vatRate),
      })),
    }, props.invoice?.id ?? null);
    emit("close");
  } catch (reason) {
    error.value = reason.message;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div v-if="open" class="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4" @click.self="!saving && emit('close')">
    <section class="modal-card bg-(--color-backdrop) max-h-[calc(100dvh-2rem)] w-full max-w-4xl overflow-y-auto rounded-2xl p-6 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="purchase-title">
      <div class="mb-5 flex items-center justify-between">
        <h2 id="purchase-title" class="text-lg font-semibold">{{ form.creditNote ? "Creditnota leverancier" : "Inkoopfactuur" }} {{ invoice ? "aanpassen" : "invoeren" }}</h2>
        <button type="button" aria-label="Sluiten" :disabled="saving" @click="emit('close')"><X :size="17" /></button>
      </div>
      <p v-if="loading" class="text-sm">Inkoopfactuur laden...</p>
      <p v-else-if="loadFailed" class="rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs text-[#a46e48]">{{ error }}</p>
      <form v-else class="space-y-4" @submit.prevent="save">
        <label class="flex items-center gap-2 text-sm">
          <input v-model="form.creditNote" type="checkbox" :disabled="!!invoice" />
          Dit is een creditnota (vul de bedragen positief in)
        </label>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label class="form-label">Leverancier
            <select v-model="form.supplierId" class="form-input" :disabled="!!invoice" required>
              <option value="">Selecteer leverancier</option>
              <option v-for="party in suppliers" :key="party.id" :value="party.id">{{ party.naam }}</option>
            </select>
          </label>
          <label class="form-label">{{ form.creditNote ? "Nummer creditnota" : "Factuurnummer leverancier" }}
            <input v-model.trim="form.number" class="form-input" maxlength="100" :readonly="!!invoice" required />
          </label>
          <label class="form-label">Boekcode
            <input v-model.trim="form.bookCode" class="form-input" maxlength="3" placeholder="Bijv. C01" @input="bookCodePending = false" />
            <span v-if="bookCodeMessage" class="text-xs">{{ bookCodeMessage }}</span>
          </label>
          <label class="form-label">Factuurdatum
            <input v-model="form.date" class="form-input" type="date" required />
          </label>
          <label class="form-label">Vervaldatum
            <input v-model="form.dueDate" class="form-input" type="date" required />
          </label>
        </div>
        <fieldset class="space-y-3">
          <legend class="mb-2 text-sm font-medium">Factuurregels</legend>
          <div v-for="(line, index) in form.lines" :key="index" class="grid grid-cols-1 gap-2 rounded-lg border p-3 sm:grid-cols-12">
            <label class="form-label sm:col-span-4">Omschrijving
              <input v-model.trim="line.description" class="form-input" maxlength="255" required />
            </label>
            <label class="form-label sm:col-span-4">Rekening
              <select v-model="line.accountId" class="form-input" required @change="selectAccount(line)">
                <option value="">Selecteer rekening</option>
                <option v-for="account in invoiceAccounts" :key="account.id" :value="account.id">{{ account.code }} — {{ account.name }}{{ isPrivateAccount(account) ? " (privé, btw niet aftrekbaar)" : "" }}</option>
              </select>
            </label>
            <label class="form-label sm:col-span-2">{{ isPrivateLine(line) ? "Privé incl. btw" : "Netto" }}
              <input v-model="line.amount" class="form-input" type="number" min="0.01" step="0.01" required />
            </label>
            <label class="form-label sm:col-span-1">Btw
              <select v-model="line.vatRate" class="form-input" :disabled="isPrivateLine(line)">
                <option value="0">0%</option><option value="9">9%</option><option value="21">21%</option>
              </select>
            </label>
            <button type="button" class="self-end p-2" :disabled="form.lines.length === 1" :aria-label="`Regel ${index + 1} verwijderen`" @click="form.lines.splice(index, 1)"><Trash2 :size="15" /></button>
          </div>
          <button type="button" class="flex items-center gap-1 text-xs font-semibold" @click="form.lines.push(newLine())"><Plus :size="14" /> Regel toevoegen</button>
          <p v-if="hasPrivateLines" class="text-xs text-slate-600">
            Het privébedrag wordt inclusief niet-aftrekbare btw op PRIV geboekt.
          </p>
        </fieldset>
        <p class="text-right text-sm">Boekingsbasis {{ money(totals.net) }} · Aftrekbare btw {{ money(totals.vat) }} · <strong>Totaal {{ money(totals.gross) }}</strong></p>
        <InvoiceSettlements
          v-if="invoice?.id"
          type="inkoop"
          :invoice-id="invoice.id" />
        <p v-if="invoice?.betaaldatum" class="text-xs text-slate-100">
          Deze factuur is betaald. Financiële factuurgegevens kunnen niet worden aangepast.
        </p>
        <p v-if="error" class="rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs text-[#a46e48]">{{ error }}</p>
        <div class="flex justify-end gap-2 border-t pt-4">
          <button type="button" class="h-9 rounded-lg border px-3 text-xs" :disabled="saving" @click="emit('close')">Annuleren</button>
          <button type="submit" class="primary-button h-9 rounded-lg px-4 text-xs" :disabled="saving || !!invoice?.betaaldatum">{{ saving ? "Opslaan..." : invoice ? "Bijwerken" : "Opslaan en boeken" }}</button>
        </div>
      </form>
    </section>
  </div>
</template>
