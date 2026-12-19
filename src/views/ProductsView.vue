<script setup>
import { computed, inject, ref } from "vue";
import { Pencil, Plus, Search, Trash2 } from "@lucide/vue";
import DataTable from "../components/DataTable.vue";
import FooterInfo from "../components/FooterInfo.vue";

const { products, productsLoadError, openProductModal, removeProduct, money } = inject("bookkeeping");
const search = ref("");
const error = ref("");
const removingId = ref(null);
const filteredProducts = computed(() => {
  const query = search.value.trim().toLocaleLowerCase("nl-NL");
  return products.value.filter((product) =>
    [product.code, product.omschrijving, product.eenheid].join(" ").toLocaleLowerCase("nl-NL").includes(query),
  );
});
async function remove(product) {
  if (removingId.value !== null || !window.confirm(`Product/dienst ${product.code} verwijderen? Bestaande facturen blijven behouden.`)) return;
  removingId.value = product.id;
  error.value = "";
  try {
    await removeProduct(product);
  } catch (err) {
    error.value = err.message;
  } finally {
    removingId.value = null;
  }
}
</script>

<template>
  <div class="flex h-[calc(100dvh-5.25rem)] min-h-0 flex-col">
    <header class="mb-2 flex shrink-0 flex-wrap items-end justify-between gap-4">
      <h1 class="text-2xl font-semibold tracking-[-1.1px]">Producten & diensten</h1>
      <div class="flex items-center gap-2">
        <label class="border-(--color-border) bg-(--color-input-bg) flex h-9 items-center gap-2 rounded-lg border px-2.5">
          <Search :size="14" class="text-(--color-primary)" />
          <input v-model="search" class="text-(--color-primary) w-40 border-0 bg-transparent text-lg outline-none" placeholder="Zoek producten" aria-label="Zoek producten" />
        </label>
        <button type="button" class="primary-button text-(--color-surface) flex h-10 items-center gap-2 rounded-lg px-4 text-xs font-semibold" @click="openProductModal()"><Plus :size="16" /> Nieuw product/dienst</button>
      </div>
    </header>
    <p v-if="productsLoadError || error" class="mb-2 rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs font-medium text-[#a46e48]">
      {{ error || `Producten en diensten konden niet worden geladen: ${productsLoadError}. Voer zo nodig migratie 008 uit.` }}
    </p>
    <section class="text-(--color-primary) bg-(--color-table-background) border-(--color-border) flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
      <DataTable class="min-h-0 flex-1 px-2" table-class="min-w-[700px]">
        <thead><tr class="border-b-2 border-(--color-table-border)"><th>CODE</th><th>OMSCHRIJVING</th><th>EENHEID</th><th class="text-right">PRIJS EXCL. BTW</th><th class="text-right">BTW %</th><th></th></tr></thead>
        <tbody>
          <tr v-for="product in filteredProducts" :key="product.id" class="border-b border-(--color-border)">
            <td>{{ product.code }}</td><td>{{ product.omschrijving }}</td><td>{{ product.eenheid }}</td>
            <td class="text-right">{{ money(product.prijs) }}</td><td class="text-right">{{ product.btw_percentage }}%</td>
            <td><span class="flex justify-end gap-1">
              <button type="button" class="table-action" :aria-label="`${product.code} aanpassen`" @click="openProductModal(product)"><Pencil :size="14" /></button>
              <button type="button" class="table-action" :aria-label="`${product.code} verwijderen`" :disabled="removingId !== null" @click="remove(product)"><Trash2 :size="14" /></button>
            </span></td>
          </tr>
          <tr v-if="!filteredProducts.length"><td colspan="6" class="py-12 text-center text-xs">Geen producten of diensten gevonden.</td></tr>
        </tbody>
      </DataTable>
    </section>
    <FooterInfo footer-title="Producten & diensten" :footer-text-items="[]" :footer-right-text="`${filteredProducts.length} producten en diensten`" />
  </div>
</template>
