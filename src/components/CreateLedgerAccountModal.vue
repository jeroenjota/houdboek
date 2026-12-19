<script setup>
import { computed, inject, ref, watch } from "vue";
import { BookOpen, X } from "@lucide/vue";

const props = defineProps({
  open: Boolean,
  initialValues: {
    type: Object,
    default: () => ({}),
  },
  editing: {
    type: Object,
    default: null,
  },
});
const emit = defineEmits(["close", "created", "saved"]);
const { rubrieken, createLedgerAccount, updateLedgerAccount } = inject("bookkeeping");
const createFormError = ref("");
const creating = ref(false);
const createForm = ref({});
const rubriekLabel = computed(() => {
  const firstDigit = createForm.value.reknr?.trim().charAt(0);
  if (!firstDigit) return "-";
  const rubriek = rubrieken.value.find(
    (item) => Number(item.nummer) === Number(firstDigit),
  );
  return rubriek
    ? `${rubriek.nummer} - ${rubriek.omschrijving}`
    : `Geen rubriek gevonden voor RekNr dat begint met ${firstDigit}`;
});

function resetCreateForm() {
  createForm.value = {
    reknr: "",
    code: "",
    name: "",
    category: "W&V",
    normalSide: "debit",
    externalRequired: false,
    beginningBalance: 0,
    ...props.initialValues,
    ...(props.editing ?? {}),
  };
  createFormError.value = "";
}

function close() {
  if (!creating.value) emit("close");
}

async function create() {
  if (creating.value) return;
  creating.value = true;
  createFormError.value = "";
  try {
    if (props.editing) {
      const account = {
        ...createForm.value,
        code: createForm.value.code.trim().toUpperCase(),
        name: createForm.value.name.trim(),
        reknr: createForm.value.reknr.trim(),
        beginningBalance: Number(createForm.value.beginningBalance),
      };
      if (!account.code || account.code.length > 32) {
        throw new Error("De rekeningcode is verplicht en mag maximaal 32 tekens bevatten.");
      }
      if (!account.name) throw new Error("De rekeningnaam is verplicht.");
      if (!/^\d{1,8}$/.test(account.reknr)) {
        throw new Error("RekNr moet uit 1 tot 8 cijfers bestaan.");
      }
      if (!Number.isFinite(account.beginningBalance)) {
        throw new Error("Vul een geldige beginstand in.");
      }
      account.beginningBalance = Math.round(account.beginningBalance * 100) / 100;
      await updateLedgerAccount(account);
      emit("saved");
    } else {
      const account = await createLedgerAccount(createForm.value);
      emit("created", account);
    }
    resetCreateForm();
  } catch (error) {
    createFormError.value = error.message;
  } finally {
    creating.value = false;
  }
}

watch(
  () => props.open,
  (open) => {
    if (open) resetCreateForm();
  },
);
</script>

<template>
  <div
    v-if="open"
    class="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
    @click.self="close">
    <section
      class="modal-card max-w-200 bg-(--color-backdrop) max-h-[calc(100dvh-2rem)] w-full overflow-y-auto rounded-2xl p-6 shadow-2xl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-ledger-account-title">
      <div class="mb-5 flex items-center justify-between">
        <div class="flex items-center gap-3">
          <span
            class="bg-(--color-icon-bg) text-(--color-icon) flex h-9 w-9 items-center justify-center rounded-xl">
            <BookOpen :size="17" />
          </span>

          <h2 id="new-ledger-account-title" class="text-lg font-semibold">
            {{ editing ? "Grootboekrekening aanpassen" : "Nieuwe grootboekrekening" }}
          </h2>
        </div>
        <button
          type="button"
          class="text-slate-100"
          aria-label="Sluiten"
          :disabled="creating"
          @click="close">
          <X :size="17" />
        </button>
      </div>
      <form class="grid grid-cols-8 gap-2" @submit.prevent="create">
        <label class="col-span-4 grid gap-1 text-sm font-medium">
          Naam
          <input
            v-model="createForm.name"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
            maxlength="100"
            required />
        </label>
        <label class="grid gap-1 text-sm font-medium">
          RekNr
          <input
            v-model="createForm.reknr"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) w-auto text-base"
            type="text"
            inputmode="numeric"
            maxlength="8"
            required />
        </label>
        <label class="grid gap-1 text-sm font-medium">
          Code
          <input
            v-model="createForm.code"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) text-base uppercase"
            maxlength="32"
            required />
        </label>
        <label
          class="col-span-2 flex flex-row gap-1 text-sm font-medium">
          Externe verplicht
          <input
            v-model="createForm.externalRequired"
            type="checkbox"
            class="h-6 w-6 rounded text-center" />
        </label>
        <div class="col-span-4 grid gap-1 text-sm font-medium">
          Rubriek
          <p
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) text-base">
            {{ rubriekLabel }}
          </p>
        </div>
        <label class="col-span-2 grid gap-1 text-sm font-medium">
          Categorie
          <select
            v-model="createForm.category"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) text-base">
            <option value="BALANS">Balans</option>
            <option value="W&V">Winst & verlies</option>
          </select>
        </label>
        <label class="grid gap-1 text-sm font-medium">
          Deb/Cred
          <select
            v-model="createForm.normalSide"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) text-base">
            <option value="debit">Debet</option>
            <option value="credit">Credit</option>
          </select>
        </label>
        <label class="grid gap-1 text-sm font-medium">
          Beginstand
          <input
            v-model.number="createForm.beginningBalance"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) text-base"
            type="number"
            step="0.01" />
        </label>
        <p v-if="createFormError" class="text-xs text-[#a46e48] sm:col-span-2">
          {{ createFormError }}
        </p>
        <div class="col-span-8 flex justify-end gap-2 border-t pt-4">
          <button
            type="button"
            class="h-9 rounded-lg border px-3.5 text-xs"
            :disabled="creating"
            @click="close">
            Annuleren
          </button>
          <button
            type="submit"
            class="primary-button h-9 rounded-lg px-4 text-xs"
            :disabled="creating">
            {{ creating ? "Opslaan..." : editing ? "Wijzigingen opslaan" : "Rekening toevoegen" }}
          </button>
        </div>
      </form>
    </section>
  </div>
</template>
