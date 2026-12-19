<script setup>
import { inject, ref, watch } from "vue";
import { Package, X } from "@lucide/vue";

const props = defineProps({ open: Boolean, product: { type: Object, default: null } });
const emit = defineEmits(["close", "saved"]);
const { saveProduct } = inject("bookkeeping");
const form = ref({});
const error = ref("");
const saving = ref(false);

watch(() => props.open, (open) => {
  if (open) {
    form.value = props.product
      ? { ...props.product, btw_percentage: String(props.product.btw_percentage) }
      : { code: "", omschrijving: "", eenheid: "", prijs: "", btw_percentage: "21" };
    error.value = "";
  }
});

async function submit() {
  if (saving.value) return;
  saving.value = true;
  error.value = "";
  try {
    emit("saved", await saveProduct(form.value));
  } catch (err) {
    error.value = err.message;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div v-if="open" class="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4" @click.self="!saving && emit('close')">
    <section class="modal-card max-w-150 bg-(--color-backdrop) max-h-[calc(100dvh-2rem)] w-full overflow-y-auto rounded-2xl p-6 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="product-modal-title">
      <div class="mb-5 flex items-center justify-between">
        <div class="flex items-center gap-3">
          <span class="bg-(--color-icon-bg) text-(--color-icon) flex h-9 w-9 items-center justify-center rounded-xl"><Package :size="17" /></span>
          <h2 id="product-modal-title" class="text-lg font-semibold">{{ product ? "Product/dienst aanpassen" : "Nieuw product/dienst" }}</h2>
        </div>
        <button type="button" class="text-slate-100" aria-label="Sluiten" :disabled="saving" @click="emit('close')"><X :size="17" /></button>
      </div>
      <form class="grid grid-cols-1 gap-4 sm:grid-cols-2" @submit.prevent="submit">
        <label class="form-label">Code<input v-model.trim="form.code" class="form-input" maxlength="32" required /></label>
        <label class="form-label">Eenheid<input v-model.trim="form.eenheid" class="form-input" maxlength="50" placeholder="Bijv. stuk of uur" required /></label>
        <label class="form-label sm:col-span-2">Omschrijving<input v-model.trim="form.omschrijving" class="form-input" maxlength="255" required /></label>
        <label class="form-label">Prijs exclusief btw<input v-model="form.prijs" class="form-input" type="number" min="0" max="9999999999999.99" step="0.01" required /></label>
        <label class="form-label">Btw %<select v-model="form.btw_percentage" class="form-input"><option value="0">0%</option><option value="9">9%</option><option value="21">21%</option></select></label>
        <p v-if="error" class="sm:col-span-2 rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs font-medium text-[#a46e48]">{{ error }}</p>
        <div class="sm:col-span-2 flex justify-end gap-2 border-t border-(--color-border) pt-4">
          <button type="button" class="text-(--color-surface) h-9 rounded-lg px-3 text-xs" :disabled="saving" @click="emit('close')">Annuleren</button>
          <button type="submit" class="primary-button text-(--color-surface) h-9 rounded-lg px-4 text-xs font-semibold disabled:opacity-60" :disabled="saving">{{ saving ? "Opslaan..." : "Opslaan" }}</button>
        </div>
      </form>
    </section>
  </div>
</template>
