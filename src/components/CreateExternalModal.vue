<script setup>
import { inject, ref, watch } from "vue";
import { Plus, UsersRound, X } from "@lucide/vue";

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
const { externen, addExternal, updateExternal } = inject("bookkeeping");
const createFormError = ref("");
const creating = ref(false);
const createForm = ref({});

function resetCreateForm() {
  createForm.value = {
    code: "",
    naam: "",
    relatietype: "klant",
    contactpersoon: "",
    emailadres: "",
    telefoon: "",
    rekeningnummer: "",
    adres1: "",
    adres2: "",
    postcode: "",
    plaats: "",
    land_code: "NL",
    ...props.initialValues,
    ...(props.editing ?? {}),
  };
  for (const field of ["contactpersoon", "emailadres", "telefoon", "rekeningnummer", "adres1", "adres2", "postcode", "plaats"]) {
    createForm.value[field] ??= "";
  }
  createForm.value.land_code ||= "NL";
  createFormError.value = "";
}

function close() {
  if (!creating.value) emit("close");
}

async function create() {
  if (creating.value) return;
  const naam = createForm.value.naam.trim();
  if (!naam) {
    createFormError.value = "De naam is verplicht.";
    return;
  }
  const alreadyExists = !props.editing && externen.value.some(
    (party) =>
      party.relatietype === createForm.value.relatietype &&
      party.naam.toLowerCase() === naam.toLowerCase(),
  );
  if (alreadyExists) {
    createFormError.value = "Deze klant of leverancier staat al in de lijst.";
    return;
  }

  creating.value = true;
  createFormError.value = "";
  try {
    if (props.editing) {
      await updateExternal({ ...createForm.value, naam });
      emit("saved");
    } else {
      const external = await addExternal({ ...createForm.value, naam });
      emit("created", external);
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
      class="modal-card max-w-150 bg-(--color-backdrop) max-h-[calc(100dvh-2rem)] w-full overflow-y-auto rounded-2xl p-6 shadow-2xl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-external-title">
      <div class="mb-5 flex items-center justify-between">
        <div class="flex items-center gap-3">
          <span
            class="bg-(--color-icon-bg) text-(--color-icon) flex h-9 w-9 items-center justify-center rounded-xl">
            <UsersRound :size="17" />
          </span>
          <h2 id="new-external-title" class="text-lg font-semibold">
            {{ editing ? "Externe aanpassen" : "Nieuwe externe" }}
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
      <form class="grid grid-cols-5 gap-3" @submit.prevent="create">

        <label class="col-span-1 grid gap-1 text-sm font-medium">
          Code
          <input
            v-model="createForm.code"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
            maxlength="10"
            :readonly="!!editing"
            :title="editing ? 'De code kan hier niet worden gewijzigd' : undefined"
            required />
        </label>
        <label class="col-span-3 grid gap-1 text-sm font-medium">
          Naam
          <input
            v-model="createForm.naam"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
            maxlength="150"
            autocomplete="organization"
            required />
        </label>
        <label class="grid gap-1 text-sm font-medium">
          Type
          <select
            v-model="createForm.relatietype"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)">
            <option value="klant">Debiteur</option>
            <option value="leverancier">Crediteur</option>
            <option value="beide">Beide</option>
          </select>
        </label>
        <label class="col-span-2 grid gap-1 text-sm font-medium" >
          Contactpersoon
          <input
            v-model="createForm.contactpersoon"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
            maxlength="150"
            autocomplete="name" />
        </label>
        <label class="col-span-3 grid gap-1 text-sm font-medium">
          E-mailadres
          <input
            v-model="createForm.emailadres"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
            type="email"
            maxlength="254"
            autocomplete="email" />
        </label>
        <label class="col-span-2 grid gap-1 text-sm font-medium">
          IBAN / rekeningnummer
          <input
            v-model.trim="createForm.rekeningnummer"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) uppercase"
            maxlength="34"
            autocomplete="off"
            placeholder="NL00BANK0000000000" />
        </label>
        <label class="col-span-3 grid gap-1 text-sm font-medium">
          Adres
          <input
            v-model="createForm.adres1"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
            maxlength="160"
            autocomplete="address-line1" />
        </label>
        <label class="col-span-2 grid gap-1 text-sm font-medium">
          Adresregel 2
          <input
            v-model="createForm.adres2"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
            maxlength="160"
            autocomplete="address-line2" />
        </label>
        <label class="grid gap-1 text-sm font-medium">
          Postcode
          <input
            v-model="createForm.postcode"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
            maxlength="20"
            autocomplete="postal-code" />
        </label>
        <label class="col-span-2 grid gap-1 text-sm font-medium">
          Plaats
          <input
            v-model="createForm.plaats"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
            maxlength="100"
            autocomplete="address-level2" />
        </label>
        <label class="grid gap-1 text-sm font-medium">
          Landcode
          <input
            v-model="createForm.land_code"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) uppercase"
            maxlength="2"
            autocomplete="country" />
        </label>
        <label class="grid gap-1 text-sm font-medium">
          Telefoon
          <input
            v-model="createForm.telefoon"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
            type="tel"
            maxlength="32"
            autocomplete="tel" />
        </label>
        <p
          v-if="createFormError"
          class="col-span-2 text-xs text-[#a46e48]">
          {{ createFormError }}
        </p>
        <div class="col-span-5 flex justify-end gap-2 border-t pt-4">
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
            {{ creating ? "Opslaan..." : editing ? "Wijzigingen opslaan" : "Externe toevoegen" }}
          </button>
        </div>
      </form>
    </section>
  </div>
</template>
