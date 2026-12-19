<script setup>
import { inject } from "vue";
import { FilePlus2, Plus, X } from "@lucide/vue";

const {
  showInvoiceModal,
  editingInvoiceNumber,
  invoices,
  addInvoice,
  invoiceForm,
  updateInvoiceNumber,
  updateInvoiceEmail,
  customers,
  openInvoiceExternalModal,
  selectInvoiceProduct,
  selectInvoiceAccount,
  products,
  openInvoiceProductModal,
  salesAccounts,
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
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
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
              @change="updateInvoiceNumber"
              class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
          /></label>
          <label class="form-label"
            >Factuurnummer<input
              v-model="invoiceForm.number"
              required
              readonly
              class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
          /></label>
          <label class="form-label"
            >E-mailadres<input
              v-model="invoiceForm.email"
              type="email"
              class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
              placeholder="Automatisch uit klantkaart"
          /></label>
        </div>
        <section
          class="bg-(--color-table-background) text-(--color-primary) border-(--color-border) overflow-x-auto rounded-lg border">
          <table class="min-w-275 w-full text-left">
            <thead>
              <tr class="table-head border-(--color-border)">
                <th>PRODUCT / DIENST</th>
                <th>OMSCHRIJVING</th>
                <th>TEGENREKENING</th>
                <th>AANTAL</th>
                <th>EENHEID</th>
                <th>PRIJS EXCL. BTW</th>
                <th>BTW %</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(line, index) in invoiceForm.lines"
                :key="index"
                class="border-(--color-border) border-t">
                <td class="p-2.5">
                  <div class="flex gap-1">
                    <select v-model="line.productId" class="form-input min-w-32" aria-label="Product of dienst" @change="selectInvoiceProduct(line)">
                      <option value="">Vrije regel</option>
                      <option v-if="line.productId && !products.some((product) => String(product.id) === String(line.productId))" :value="line.productId">Niet meer beschikbaar</option>
                      <option v-for="product in products" :key="product.id" :value="product.id">{{ product.code }}</option>
                    </select>
                    <button type="button" class="table-action shrink-0" title="Nieuw product/dienst" aria-label="Nieuw product/dienst" @click="openInvoiceProductModal(line)"><Plus :size="14" /></button>
                  </div>
                </td>
                <td class="p-2.5">
                  <input
                    v-model="line.description"
                    required
                    class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) w-full"
                    placeholder="Omschrijving"
                    aria-label="Factuurregel omschrijving" />
                </td>
                <td class="p-2.5">
                  <div class="flex gap-1">
                    <select
                      v-model="line.account"
                      required
                      class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) min-w-0 flex-1"
                      @change="selectInvoiceAccount(line)"
                      aria-label="Tegenrekening">
                      <option
                        v-for="account in salesAccounts"
                        :key="account.code"
                        :value="account.code">
                        {{ account.code }} — {{ account.name }}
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
                <td class="p-2.5">
                  <input v-model="line.quantity" required type="number" min="0.001" max="999999999999.999" step="0.001" class="form-input w-24 text-right" aria-label="Aantal" />
                </td>
                <td class="p-2.5">
                  <input v-model.trim="line.unit" maxlength="50" class="form-input w-24" aria-label="Eenheid" />
                </td>
                <td class="p-2.5">
                  <input
                    v-model="line.amount"
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) w-full text-right"
                    placeholder="0,00"
                    aria-label="Prijs exclusief btw" />
                </td>
                <td class="p-2.5">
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
                <td class="w-10 p-2">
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
          <button
            type="button"
            class="text-(--color-primary) bg-(--color-input-bg) border-(--color-border) hover:bg-(--color-hover) flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium"
            @click="addInvoiceLine">
            <Plus :size="13" /> Factuurregel toevoegen
          </button>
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
            class="primary-button text-(--color-surface) flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs font-semibold">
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
