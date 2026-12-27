<script setup>
import { computed, inject, ref } from "vue";
import { FilePlus2, Plus, X } from "@lucide/vue";
import InvoiceSettlements from "./InvoiceSettlements.vue";
import {
  calculateInvoiceDiscount,
  calculateInvoiceLineAmounts,
} from "../invoiceAmounts.mjs";

const {
  showInvoiceModal,
  editingInvoiceNumber,
  invoices,
  addInvoice,
  invoiceForm,
  updateInvoiceEmail,
  customers,
  openInvoiceExternalModal,
  selectInvoiceProduct,
  selectInvoiceAccount,
  products,
  openInvoiceProductModal,
  invoiceAccounts,
  openInvoiceAccountModal,
  removeInvoiceLine,
  productsLoadError,
  addInvoiceLine,
  money,
  invoiceNetTotal,
  invoiceVatTotal,
  invoiceGrossTotal,
  invoiceFormError,
} = inject("bookkeeping");

const editingInvoice = computed(() =>
  invoices.value.find((invoice) => invoice.number === editingInvoiceNumber.value),
);
const showDiscountForm = ref(false);
const discountType = ref("percentage");
const discountSourceIndex = ref("");
const discountValue = ref("10");
const discountDescription = ref("");
const discountError = ref("");
const invoiceLineAmounts = computed(() =>
  invoiceForm.value.lines.map(calculateInvoiceLineAmounts),
);
const discountSourceLines = computed(() =>
  invoiceForm.value.lines
    .map((line, index) => ({ line, index, amount: invoiceLineAmounts.value[index] }))
    .filter(({ amount }) => amount.net > 0),
);

function openDiscountForm() {
  const lastSource = discountSourceLines.value.at(-1);
  if (!lastSource) {
    discountError.value = "Voeg eerst een factuurregel met een positief bedrag toe.";
    showDiscountForm.value = true;
    return;
  }
  discountError.value = "";
  discountType.value = "percentage";
  discountSourceIndex.value = String(lastSource.index);
  discountValue.value = "10";
  discountDescription.value = "";
  showDiscountForm.value = true;
}

function addDiscountLine() {
  const source = discountSourceLines.value.find(
    ({ index }) => String(index) === String(discountSourceIndex.value),
  );
  if (!source) {
    discountError.value = "Selecteer de factuurregel waarop de korting van toepassing is.";
    return;
  }

  try {
    const discount = calculateInvoiceDiscount(
      source.amount.net,
      discountType.value,
      discountValue.value,
    );
    if (discount > source.amount.net) {
      discountError.value = "De korting mag niet hoger zijn dan het bedrag van de factuurregel.";
      return;
    }
    const value = Number(discountValue.value);
    const description = discountDescription.value.trim() ||
      (discountType.value === "percentage"
        ? `Korting ${new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 2 }).format(value)}% op ${source.line.description}`
        : `Korting op ${source.line.description}`);
    invoiceForm.value.lines.splice(source.index + 1, 0, {
      description,
      account: source.line.account,
      productId: "",
      quantity: "1",
      unit: "korting",
      amount: String(-discount),
      vatRate: String(source.line.vatRate),
    });
    showDiscountForm.value = false;
    discountError.value = "";
  } catch (error) {
    discountError.value = error.message;
  }
}
</script>

<template>
<Transition name="modal">
  <div
    v-if="showInvoiceModal"
    class="modal-backdrop fixed inset-0 z-40 flex items-center justify-center p-4"
    @click.self="showInvoiceModal = false">
    <section
      class="modal-card max-w-300 bg-(--color-backdrop) my-auto max-h-[calc(100dvh-2rem)] w-full overflow-y-auto rounded-2xl p-6 shadow-2xl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="invoice-modal-title">
      <div class="mb-5 flex items-center justify-between">
        <div class="flex items-center gap-3">
          <span
            class="bg-(--color-icon-bg) text-(--color-icon) flex h-9 w-9 items-center justify-center rounded-xl">
            <FilePlus2 :size="17" />
          </span>
          <div>
            <h2 id="invoice-modal-title" class="text-lg font-semibold">
              {{
                editingInvoiceNumber
                  ? "Factuur aanpassen"
                  : "Nieuwe factuur"
              }}
            </h2>
          </div>
        </div>
        <button
          type="button"
          class="text-slate-100"
          aria-label="Sluiten"
          @click="showInvoiceModal = false">
          <X :size="17" />
        </button>
      </div>
      <form class="space-y-4" @submit.prevent="addInvoice">
        <p v-if="invoices.find((invoice) => invoice.number === editingInvoiceNumber)?.isReconstructed" class="rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs text-[#a46e48]">
          Gereconstrueerde factuur: controleer de boekdatum en vul ontbrekende aantallen, prijzen en btw in. Opslaan wijzigt ook de oorspronkelijke journaalpost.
        </p>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <div class="form-label">
            <span>Klant / debiteur</span>
            <div class="flex gap-2">
              <select
                v-model="invoiceForm.customerId"
                required
                class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) min-w-0 flex-1"
                @change="updateInvoiceEmail">
                <option value="" disabled>Selecteer een klant</option>
                <option
                  v-for="customer in customers"
                  :key="customer.id"
                  :value="customer.id">
                  {{ customer.naam }}
                </option>
              </select>
              <button
                type="button"
                class="text-(--color-primary) bg-(--color-input-bg) border-(--color-border) hover:bg-(--color-hover) flex h-9 shrink-0 items-center gap-1 rounded-lg border px-2 text-xs font-medium"
                @click="openInvoiceExternalModal">
                <Plus :size="14" /> Nieuw
              </button>
            </div>
          </div>
          <label class="form-label"
            >Factuurdatum<input
              v-model="invoiceForm.date"
              required
              type="date"
              class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
          /></label>
          <label class="form-label"
            >Factuurnummer<input
              v-model.trim="invoiceForm.number"
              :readonly="!editingInvoice || editingInvoice.statusCode !== 'draft'"
              :required="!!editingInvoice"
              maxlength="27"
              :placeholder="editingInvoiceNumber ? '' : 'Wordt toegekend bij boeken'"
              class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
          /><span v-if="editingInvoice?.statusCode === 'draft'" class="text-xs">Kies een uniek, opvolgend factuurnummer.</span></label>
          <label class="form-label"
            >E-mailadres<input
              v-model="invoiceForm.email"
              type="email"
              class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
              placeholder="Automatisch uit klantkaart"
          /></label>
          <label class="form-label"
            >Boekcode<input
              v-model.trim="invoiceForm.bookCode"
              maxlength="3"
              class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
              placeholder="Bijv. D01"
          /></label>
        </div>
        <section
          class="bg-(--color-table-background) text-(--color-primary) border-(--color-border) overflow-x-auto rounded-lg border">
          <table class="min-w-275 w-full text-left">
            <colgroup>
              <col class="w-[35%]"/>
              <col class="w-[15%]"/>
              <col class="w-[8%]"/>
              <col class="w-[12%]"/>
              <col class="w-[12%]"/>
              <col class="w-[12%]"/>
              <col class="w-[10%]"/>
            </colgroup>

            <thead>
              <tr class="table-head border-(--color-border)">
                <th class="p-1">OMSCHRIJVING</th>
                <th class="p-1">PRODUCT</th>
                <th class="p-1">AANTAL</th>
                <th class="p-1">EENHEID</th>
                <th class="p-1">REKENING</th>
                <th class="p-1">PRIJS EX BTW</th>
                <th class="p-1">BTW %</th>
                <th class="p-1"></th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(line, index) in invoiceForm.lines"
                :key="index"
                class="border-(--color-border) border-t">
                <td class="p-.5">
                  <input
                    v-model="line.description"
                    required
                    class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) w-full"
                    placeholder="Omschrijving"
                    aria-label="Factuurregel omschrijving" />
                </td>
                <td class="p-1">
                  <div class="flex gap-1">
                    <select v-model="line.productId" class="form-input min-w-32" aria-label="Product of dienst" @change="selectInvoiceProduct(line)">
                      <option value="">Geen</option>
                      <option v-if="line.productId && !products.some((product) => String(product.id) === String(line.productId))" :value="line.productId">Niet meer beschikbaar</option>
                      <option v-for="product in products" :key="product.id" :value="product.id">{{ product.code }}</option>
                    </select>
                    <button type="button" class="table-action shrink-0" title="Nieuw product/dienst" aria-label="Nieuw product/dienst" @click="openInvoiceProductModal(line)"><Plus :size="14" /></button>
                  </div>
                </td>
                <td class="p-1">
                  <input v-model="line.quantity" required type="number" min="0.001" max="999999999999.999" step="0.001" class="form-input w-24 text-right" aria-label="Aantal" />
                </td>
                <td class="p-1">
                  <input v-model.trim="line.unit" maxlength="50" class="form-input w-24" aria-label="Eenheid" />
                </td>
                <td class="p-1">
                  <div class="flex gap-1">
                    <select
                      v-model="line.account"
                      required
                      class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) min-w-0 flex-1"
                      @change="selectInvoiceAccount(line)"
                      aria-label="Tegenrekening">
                      <option v-if="line.account && !invoiceAccounts.some((account) => account.code === line.account)" :value="line.account" disabled>
                        {{ line.account }} (niet beschikbaar)
                      </option>
                      <option
                        v-for="account in invoiceAccounts"
                        :key="account.code"
                        :value="account.code">
                        {{ account.code }} - {{ account.name }}
                      </option>
                    </select>
                    <button
                      type="button"
                      class="table-action shrink-0"
                      title="Nieuwe grootboekrekening"
                      aria-label="Nieuwe grootboekrekening"
                      @click="openInvoiceAccountModal(line)">
                      <Plus :size="14" />
                    </button>
                  </div>
                </td>
                <td class="p-1">
                  <input
                    v-model="line.amount"
                    required
                    type="number"
                    step="0.01"
                    class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) w-full text-right"
                    placeholder="0,00"
                    aria-label="Prijs exclusief btw" />
                </td>
                <td class="p-1">
                  <select
                    v-model="line.vatRate"
                    required
                    class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) w-full"
                    aria-label="Btw percentage">
                    <option value="" disabled>Kies btw</option>
                    <option value="0">0%</option>
                    <option value="9">9%</option>
                    <option value="21">21%</option>
                  </select>
                </td>
                <td class="w-10 p-1">
                  <button
                    type="button"
                    class="table-action"
                    :disabled="invoiceForm.lines.length <= 1"
                    aria-label="Factuurregel verwijderen"
                    @click="removeInvoiceLine(index)">
                    <X :size="14" />
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </section>
        <p v-if="productsLoadError" class="rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs font-medium text-[#a46e48]">
          Producten en diensten konden niet worden geladen: {{ productsLoadError }}. Voer zo nodig migratie 008 uit.
        </p>
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              class="text-(--color-primary) bg-(--color-input-bg) border-(--color-border) hover:bg-(--color-hover) flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium"
              @click="addInvoiceLine">
              <Plus :size="13" /> Factuurregel toevoegen
            </button>
            <button
              type="button"
              class="text-(--color-primary) bg-(--color-input-bg) border-(--color-border) hover:bg-(--color-hover) flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium"
              @click="openDiscountForm">
              <Plus :size="13" /> Kortingsregel toevoegen
            </button>
          </div>
          <div
            class="flex flex-wrap justify-end gap-x-5 gap-y-1 text-xs">
            <span class="text-slate-100"
              >Excl. btw
              <strong class="ml-1">{{
                money(invoiceNetTotal)
              }}</strong></span
            >
            <span class="text-slate-100"
              >Btw
              <strong class="ml-1">{{
                money(invoiceVatTotal)
              }}</strong></span
            >
            <span class="text-slate-100"
              >Totaal
              <strong class="ml-1">{{
                money(invoiceGrossTotal)
              }}</strong></span
            >
          </div>
        </div>
        <InvoiceSettlements
          v-if="editingInvoice?.id"
          type="verkoop"
          :invoice-id="editingInvoice.id" />
        <p v-if="editingInvoice?.status === 'Betaald'" class="text-xs text-slate-100">
          Deze factuur is betaald. Financiële factuurgegevens kunnen niet worden aangepast.
        </p>
        <section
          v-if="showDiscountForm"
          class="bg-(--color-table-background) border-(--color-border) grid grid-cols-1 gap-3 rounded-lg border p-3 sm:grid-cols-2 xl:grid-cols-4">
          <label class="form-label">
            Soort korting
            <select v-model="discountType" class="form-input">
              <option value="percentage">Percentage</option>
              <option value="fixed">Vast bedrag</option>
            </select>
          </label>
          <label class="form-label">
            Korting op factuurregel
            <select v-model="discountSourceIndex" class="form-input">
              <option
                v-for="source in discountSourceLines"
                :key="source.index"
                :value="String(source.index)">
                {{ source.line.description || `Factuurregel ${source.index + 1}` }}
                ({{ money(source.amount.net) }}, {{ source.line.vatRate }}% btw)
              </option>
            </select>
          </label>
          <label class="form-label">
            {{ discountType === "percentage" ? "Kortingspercentage" : "Kortingsbedrag excl. btw" }}
            <div class="flex items-center gap-2">
              <input
                v-model="discountValue"
                required
                type="number"
                min="0.01"
                :max="discountType === 'percentage' ? 100 : undefined"
                step="0.01"
                class="form-input text-right"
                aria-label="Kortingswaarde" />
              <span v-if="discountType === 'percentage'">%</span>
            </div>
          </label>
          <label class="form-label">
            Omschrijving (optioneel)
            <input
              v-model.trim="discountDescription"
              class="form-input"
              placeholder="Wordt automatisch ingevuld" />
          </label>
          <p v-if="discountError" role="alert" class="rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs text-[#a46e48] sm:col-span-2 xl:col-span-4">
            {{ discountError }}
          </p>
          <div class="flex justify-end gap-2 sm:col-span-2 xl:col-span-4">
            <button
              type="button"
              class="text-(--color-primary) bg-(--color-input-bg) border-(--color-border) h-8 rounded-lg border px-2.5 text-xs font-medium"
              @click="showDiscountForm = false">
              Annuleren
            </button>
            <button
              type="button"
              class="primary-button text-(--color-surface) h-8 rounded-lg px-2.5 text-xs font-medium"
              @click="addDiscountLine">
              Kortingsregel toevoegen
            </button>
          </div>
        </section>
        <p
          v-if="invoiceFormError"
          class="rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs font-medium text-[#a46e48]">
          {{ invoiceFormError }}
        </p>
        <div class="border-(--color-border) flex justify-end gap-2 border-t pt-4">
          <button
            type="button"
            class="text-(--color-surface) border-(--color-border) hover:bg-(--color-hover) h-9 rounded-lg border px-3.5 text-xs font-medium"
            @click="showInvoiceModal = false">
            Annuleren
          </button>
          <button
            type="submit"
            class="primary-button text-(--color-surface) flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs font-semibold"
            :disabled="editingInvoice?.status === 'Betaald'"
            :title="editingInvoice?.status === 'Betaald' ? 'Financiële wijzigingen zijn geblokkeerd voor betaalde facturen' : ''">
            <Plus :size="14" />
            {{
              editingInvoiceNumber
                ? "Factuur bijwerken"
                : "Maak factuur & boek"
            }}
          </button>
        </div>
      </form>
    </section>
  </div>
</Transition>
</template>
