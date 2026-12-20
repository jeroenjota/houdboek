<script setup>
import { computed, inject, ref, watch } from "vue";
import { Plus, Trash2, X } from "@lucide/vue";
import { invoiceDueDate } from "../invoiceDueDate.mjs";

const props = defineProps({ open: Boolean });
const emit = defineEmits(["close"]);
const {
  customers,
  externen,
  ledgerAccounts,
  salesAccounts,
  accountRoleSettings,
  accountRoleSettingsLoading,
  accountRoleSettingsLoadError,
  bankImportEntries,
  bankImportLoading,
  bankImportLoadError,
  platformCommissionRates,
  platformTourBookingLoadError,
  loadPlatformTourData,
  nextInvoiceNumber,
  createPlatformTourBooking,
  money,
} = inject("bookkeeping");

const localDate = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const newCostLine = () => ({
  description: "",
  amount: "",
  paymentType: "kas",
  counterAccountId: cashAccounts.value.find((account) => account.code === "KAS")?.id ?? "",
  supplierId: "",
  bankTransactionId: "",
});
const form = ref({
  platformId: "",
  date: localDate(),
  description: "",
  tourPrice: "",
  commissionRate: "",
  saveCommissionDefault: false,
  revenueAccountId: "",
  costs: [],
});
const error = ref("");
const saving = ref(false);
const loading = ref(false);

const suppliers = computed(() => externen.value.filter((external) =>
  ["leverancier", "beide"].includes(external.relatietype),
));
const cashAccounts = computed(() => ledgerAccounts.filter((account) =>
  account.category === "BALANS" &&
  account.normalSide === "debit" &&
  !account.externalRequired &&
  /(KAS|KASSA|CASH|CONTANT)/i.test(`${account.code} ${account.name}`),
));
const revenueAccounts = computed(() => salesAccounts.value.filter((account) =>
  account.category === "W&V" &&
  account.normalSide === "credit" &&
  !account.externalRequired,
));
const bankTransactions = computed(() => bankImportEntries.value.filter((transaction) =>
  transaction.status === "nieuw" && Number(transaction.bedrag) < 0,
));
const selectedPlatform = computed(() =>
  customers.value.find((customer) => String(customer.id) === String(form.value.platformId)),
);
const dueDate = computed(() => {
  if (accountRoleSettingsLoading.value || accountRoleSettingsLoadError.value) return "";
  try {
    return invoiceDueDate(form.value.date, accountRoleSettings.value.paymentTermDays);
  } catch {
    return "";
  }
});
const invoiceNumber = computed(() => nextInvoiceNumber(form.value.date));
const totals = computed(() => {
  const cents = (value) => {
    const number = Number(value);
    return Number.isFinite(number) ? Math.round(number * 100) : 0;
  };
  const tourPrice = cents(form.value.tourPrice);
  const rate = Number(form.value.commissionRate);
  const commission = Number.isFinite(rate) ? Math.round(tourPrice * rate / 100) : 0;
  const invoiceTotal = tourPrice - commission;
  const costs = form.value.costs.reduce((sum, line) => sum + cents(line.amount), 0);
  const marginGross = invoiceTotal - costs;
  const vat = Math.round(marginGross * 21 / 121);
  return {
    tourPrice: tourPrice / 100,
    commission: commission / 100,
    invoiceTotal: invoiceTotal / 100,
    costs: costs / 100,
    marginGross: marginGross / 100,
    revenue: (marginGross - vat) / 100,
    vat: vat / 100,
  };
});

function resetForm() {
  const preferredPlatform = customers.value.find((customer) =>
    /tours\s*by\s*locals/i.test(customer.naam),
  );
  const firstRevenue = revenueAccounts.value.find((account) => account.code === "OPBG") ??
    revenueAccounts.value[0];
  form.value = {
    platformId: preferredPlatform ? String(preferredPlatform.id) : "",
    date: localDate(),
    description: "",
    tourPrice: "",
    commissionRate: "",
    saveCommissionDefault: false,
    revenueAccountId: firstRevenue ? String(firstRevenue.id) : "",
    costs: [],
  };
  error.value = "";
  if (preferredPlatform) setPlatformDefault(String(preferredPlatform.id));
}

function setPlatformDefault(id) {
  const rate = platformCommissionRates.value[String(id)];
  form.value.commissionRate = rate == null ? "" : String(rate);
  form.value.saveCommissionDefault = rate == null;
}

function updatePlatform() {
  setPlatformDefault(String(form.value.platformId));
}

function addCostLine() {
  form.value.costs.push(newCostLine());
}

function selectBankTransaction(line) {
  const transaction = bankImportEntries.value.find(
    (item) => String(item.id) === String(line.bankTransactionId),
  );
  if (!transaction) return;
  line.amount = Math.abs(Number(transaction.bedrag)).toFixed(2);
  line.description ||= transaction.omschrijving || transaction.tegenpartij || "";
}

function removeCostLine(index) {
  form.value.costs.splice(index, 1);
}

async function save() {
  if (saving.value) return;
  saving.value = true;
  error.value = "";
  try {
    if (platformTourBookingLoadError.value) {
      throw new Error(platformTourBookingLoadError.value);
    }
    if (!selectedPlatform.value) throw new Error("Selecteer een platform/debiteur.");
    if (!invoiceNumber.value) throw new Error("Het volgende factuurnummer kon niet worden bepaald.");
    if (accountRoleSettingsLoading.value || accountRoleSettingsLoadError.value) {
      throw new Error("De boekhoudinstellingen zijn niet beschikbaar.");
    }
    if (!dueDate.value) throw new Error("De vervaldatum kon niet worden bepaald.");
    if (!revenueAccounts.value.some((account) => String(account.id) === String(form.value.revenueAccountId))) {
      throw new Error("Selecteer een geldige omzetrekening.");
    }
    if (!Number(form.value.tourPrice) || Number(form.value.tourPrice) <= 0 ||
        form.value.commissionRate === "" ||
        !Number.isFinite(Number(form.value.commissionRate)) ||
        Number(form.value.commissionRate) < 0 || Number(form.value.commissionRate) >= 100) {
      throw new Error("Vul een positieve tourprijs en een commissiepercentage van 0% tot 100% in.");
    }
    if (form.value.costs.some((line) => {
      if (!line.description.trim() || !Number(line.amount) || Number(line.amount) <= 0) return true;
      if (line.paymentType === "crediteur") return !line.supplierId;
      if (line.paymentType === "kas") return !line.counterAccountId;
      return !line.bankTransactionId;
    })) {
      throw new Error("Vul bij elke tourkost een omschrijving, bedrag en geldige betaalwijze in.");
    }
    if (totals.value.marginGross <= 0) {
      throw new Error("Na commissie en tourkosten moet een positief bedrag overblijven.");
    }

    await createPlatformTourBooking({
      factuurnummer: invoiceNumber.value,
      klant_id: Number(form.value.platformId),
      factuurdatum: form.value.date,
      vervaldatum: dueDate.value,
      omschrijving: form.value.description.trim(),
      tourprijs: Number(form.value.tourPrice),
      commissie_percentage: Number(form.value.commissionRate),
      bewaar_commissie_standaard: form.value.saveCommissionDefault,
      omzet_rekening_id: Number(form.value.revenueAccountId),
      kosten: form.value.costs.map((line) => ({
        omschrijving: line.description.trim(),
        bedrag_inclusief_btw: Number(line.amount),
        betaalwijze: line.paymentType,
        externe_id: line.paymentType === "crediteur" ? Number(line.supplierId) : null,
        tegenrekening_id: line.paymentType === "kas" ? Number(line.counterAccountId) : null,
        banktransactie_id: line.paymentType === "bank" ? Number(line.bankTransactionId) : null,
      })),
    });
    emit("close");
  } catch (reason) {
    error.value = reason.message;
  } finally {
    saving.value = false;
  }
}

watch(() => props.open, async (open) => {
  if (!open) return;
  loading.value = true;
  error.value = "";
  try {
    await loadPlatformTourData();
    resetForm();
  } catch (reason) {
    error.value = reason.message;
  } finally {
    loading.value = false;
  }
});
</script>

<template>
  <div
    v-if="open"
    class="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
    @click.self="!saving && emit('close')">
    <section
      class="modal-card bg-(--color-backdrop) max-h-[calc(100dvh-2rem)] w-full max-w-5xl overflow-y-auto rounded-2xl p-6 shadow-2xl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="platform-tour-title">
      <div class="mb-5 flex items-center justify-between">
        <div>
          <h2 id="platform-tour-title" class="text-lg font-semibold">Interne platformtourboeking</h2>
          <p class="mt-1 text-xs text-slate-500">Reisbureauregeling · intern document, niet mailen</p>
        </div>
        <button type="button" aria-label="Sluiten" :disabled="saving" @click="emit('close')">
          <X :size="17" />
        </button>
      </div>

      <p v-if="loading" class="py-8 text-center text-sm">Platforminstellingen laden...</p>
      <form v-else class="space-y-5" @submit.prevent="save">
        <p class="rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs text-[#8f5738]">
          Het restant na commissie en tourkosten wordt als omzet inclusief 21% btw geboekt. Tourkosten worden inclusief btw tegen TOUR geboekt; er wordt geen voorbelastingregel aangemaakt.
        </p>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label class="form-label lg:col-span-2">Platform / debiteur
            <select v-model="form.platformId" class="form-input" required @change="updatePlatform">
              <option value="">Selecteer platform</option>
              <option v-for="customer in customers" :key="customer.id" :value="customer.id">{{ customer.naam }}</option>
            </select>
          </label>
          <label class="form-label">Datum
            <input v-model="form.date" class="form-input" type="date" required />
          </label>
          <label class="form-label">Intern factuurnummer
            <input :value="invoiceNumber || 'Niet beschikbaar'" class="form-input" readonly />
          </label>
          <label class="form-label lg:col-span-2">Tour / omschrijving
            <input v-model.trim="form.description" class="form-input" maxlength="255" required />
          </label>
          <label class="form-label">Tourprijs
            <input v-model="form.tourPrice" class="form-input" type="number" min="0.01" step="0.01" required />
          </label>
          <label class="form-label">Commissie %
            <input v-model="form.commissionRate" class="form-input" type="number" min="0" max="99.99" step="0.01" required />
          </label>
          <label class="flex items-center gap-2 text-xs sm:col-span-2 lg:col-span-4">
            <input v-model="form.saveCommissionDefault" type="checkbox" />
            Dit percentage als standaard voor dit platform bewaren
          </label>
          <label class="form-label lg:col-span-2">Omzetrekening
            <select v-model="form.revenueAccountId" class="form-input" required>
              <option value="">Selecteer omzetrekening</option>
              <option v-for="account in revenueAccounts" :key="account.id" :value="account.id">
                {{ account.code }} — {{ account.name }}
              </option>
            </select>
          </label>
        </div>

        <section class="space-y-3">
          <div class="flex items-center justify-between">
            <div>
              <h3 class="text-sm font-semibold">Tourkosten (bedragen inclusief btw)</h3>
              <p class="text-xs text-slate-500">Kies crediteur, kas of een ongeboekte pin-/bankregel.</p>
            </div>
            <button type="button" class="flex items-center gap-1 rounded-lg border px-3 py-2 text-xs" @click="addCostLine">
              <Plus :size="14" /> Kostenregel
            </button>
          </div>
          <div v-for="(line, index) in form.costs" :key="index" class="grid grid-cols-1 gap-2 rounded-lg border p-3 md:grid-cols-12">
            <label class="form-label md:col-span-4">Omschrijving
              <input v-model.trim="line.description" class="form-input" maxlength="255" required />
            </label>
            <label class="form-label md:col-span-2">Betaalwijze
              <select v-model="line.paymentType" class="form-input">
                <option value="crediteur">Crediteur</option>
                <option value="bank">Pin / bankregel</option>
                <option value="kas">Kas</option>
              </select>
            </label>
            <label v-if="line.paymentType === 'crediteur'" class="form-label md:col-span-3">Crediteur
              <select v-model="line.supplierId" class="form-input" required>
                <option value="">Selecteer crediteur</option>
                <option v-for="supplier in suppliers" :key="supplier.id" :value="supplier.id">{{ supplier.naam }}</option>
              </select>
            </label>
            <label v-else-if="line.paymentType === 'bank'" class="form-label md:col-span-3">Ongeboekte pinbetaling
              <select v-model="line.bankTransactionId" class="form-input" required :disabled="bankImportLoading || !!bankImportLoadError" @change="selectBankTransaction(line)">
                <option value="">Selecteer bankregel</option>
                <option v-for="transaction in bankTransactions" :key="transaction.id" :value="transaction.id">
                  {{ transaction.boekdatum.slice(0, 10) }} · {{ transaction.tegenpartij }} · {{ money(Math.abs(Number(transaction.bedrag))) }}
                </option>
              </select>
              <span v-if="bankImportLoadError" class="text-xs text-[#a46e48]">Bankregels laden mislukt: {{ bankImportLoadError }}</span>
            </label>
            <label v-else class="form-label md:col-span-3">Kasrekening
              <select v-model="line.counterAccountId" class="form-input" required>
                <option value="">Selecteer kas</option>
                <option v-for="account in cashAccounts" :key="account.id" :value="account.id">{{ account.code }} — {{ account.name }}</option>
              </select>
            </label>
            <label class="form-label md:col-span-2">Bedrag incl. btw
              <input v-model="line.amount" class="form-input" type="number" min="0.01" step="0.01" required :readonly="line.paymentType === 'bank'" />
            </label>
            <button type="button" class="self-end justify-self-end p-2" :aria-label="`Tourkost ${index + 1} verwijderen`" @click="removeCostLine(index)">
              <Trash2 :size="15" />
            </button>
          </div>
          <p v-if="!form.costs.length" class="rounded-lg border border-dashed p-3 text-xs text-slate-500">
            Nog geen tourkosten toegevoegd.
          </p>
        </section>

        <section class="grid grid-cols-2 gap-2 rounded-lg bg-(--color-table-background) p-4 text-sm sm:grid-cols-3">
          <div>Tourprijs <strong class="block">{{ money(totals.tourPrice) }}</strong></div>
          <div>Commissie <strong class="block">− {{ money(totals.commission) }}</strong></div>
          <div>Interne afrekening / DEBI <strong class="block">{{ money(totals.invoiceTotal) }}</strong></div>
          <div>Tourkosten incl. btw <strong class="block">− {{ money(totals.costs) }}</strong></div>
          <div>Restant incl. 21% btw <strong class="block">{{ money(totals.marginGross) }}</strong></div>
          <div>Omzet {{ money(totals.revenue) }} + btw {{ money(totals.vat) }}</div>
        </section>

        <p v-if="platformTourBookingLoadError || accountRoleSettingsLoadError" class="rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs text-[#a46e48]">
          {{ platformTourBookingLoadError || accountRoleSettingsLoadError }}
        </p>
        <p v-if="error" role="alert" class="rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs text-[#a46e48]">{{ error }}</p>
        <div class="flex justify-end gap-2 border-t pt-4">
          <button type="button" class="h-9 rounded-lg border px-3 text-xs" :disabled="saving" @click="emit('close')">Annuleren</button>
          <button type="submit" class="primary-button h-9 rounded-lg px-4 text-xs" :disabled="saving || loading">
            {{ saving ? "Boeking opslaan..." : "Opslaan en boeken" }}
          </button>
        </div>
      </form>
    </section>
  </div>
</template>
