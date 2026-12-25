<script setup>
import { computed, inject, ref, watch } from "vue";
import { BookOpen, Plus, Trash2, X } from "@lucide/vue";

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
const {
  rubrieken,
  externen,
  externeBeginstanden,
  createLedgerAccount,
  updateLedgerAccount,
  openingBalancesAvailable,
  accountRoleSettings,
  money,
} = inject("bookkeeping");
const createFormError = ref("");
const creating = ref(false);
const createForm = ref({});
const eligibleExternals = computed(() => {
  const name = (createForm.value.name || "").toUpperCase();
  const type = name.includes("DEBITEUR")
    ? "klant"
    : name.includes("CREDITEUR")
      ? "leverancier"
      : createForm.value.normalSide === "debit"
        ? "klant"
        : "leverancier";
  return externen.value.filter(
    (party) => party.relatietype === type || party.relatietype === "beide",
  );
});
const externalBalanceTotal = computed(
  () =>
    (createForm.value.externalBalances || []).reduce(
      (sum, item) => sum + Math.round(Number(item.bedrag || 0) * 100),
      0,
    ) / 100,
);
const rubriekLabel = computed(() => {
  const firstDigit = createForm.value.reknr?.trim().charAt(0);
  if (!firstDigit) return "-";
  const rubriek = rubrieken.value.find(
    (item) => Number(item.nummer) === Number(firstDigit),
  );
  return rubriek
    ? `${rubriek.nummer} - ${rubriek.omschrijving}`
    : `Geen rubriek gevonden voor code ${firstDigit}`;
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
    defaultVatRate: null,
    ...props.initialValues,
    ...(props.editing ?? {}),
    externalBalances: props.editing
      ? externeBeginstanden.value
          .filter(
            (item) =>
              String(item.grootboekrekening_id) === String(props.editing.id),
          )
          .map((item) => ({
            externe_id: String(item.externe_id),
            bedrag: Number(item.bedrag),
          }))
      : [],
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
        throw new Error(
          "De rekeningcode is verplicht en mag maximaal 32 tekens bevatten.",
        );
      }
      if (!account.name) throw new Error("De rekeningnaam is verplicht.");
      if (!/^\d{1,8}$/.test(account.reknr)) {
        throw new Error("RekNr moet uit 1 tot 8 cijfers bestaan.");
      }
      if (!Number.isFinite(account.beginningBalance)) {
        throw new Error("Vul een geldige beginstand in.");
      }
      account.beginningBalance =
        Math.round(account.beginningBalance * 100) / 100;
      if (account.category === "W&V" && account.beginningBalance !== 0) {
        throw new Error("Winst-en-verliesrekeningen mogen geen beginstand hebben.");
      }
      if (!account.externalRequired && account.externalBalances.length) {
        throw new Error(
          "Verwijder eerst de externe beginstanden voordat je externe verplicht uitschakelt.",
        );
      }
      if (account.externalRequired) {
        if (
          account.externalBalances.some(
            (item) =>
              !item.externe_id ||
              item.bedrag === "" ||
              !Number.isFinite(Number(item.bedrag)),
          )
        ) {
          throw new Error(
            "Kies voor iedere beginstand een externe en een geldig bedrag.",
          );
        }
        account.externalBalances = account.externalBalances.map((item) => ({
          externe_id: Number(item.externe_id),
          bedrag: Math.round(Number(item.bedrag) * 100) / 100,
        }));
        if (
          !externeBeginstanden.value.some(
            (item) => String(item.grootboekrekening_id) === String(account.id),
          ) &&
          account.beginningBalance !== 0 &&
          Math.round(account.beginningBalance * 100) !==
            Math.round(externalBalanceTotal.value * 100) &&
          openingBalancesAvailable.value &&
          !window.confirm(
            "De bestaande beginstand is nog niet verdeeld. Opslaan vervangt deze door de som van de ingevoerde externe beginstanden. Doorgaan?",
          )
        ) {
          return;
        }
        if (
          account.beginningBalance !== externalBalanceTotal.value &&
          !openingBalancesAvailable.value
        ) {
          throw new Error("Verdeel de beginstand eerst over de juiste externen.");
        }
        account.beginningBalance = externalBalanceTotal.value;
      }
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
            {{
              editing
                ? "Grootboekrekening aanpassen"
                : "Nieuwe grootboekrekening"
            }}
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
        <label class="col-span-1 flex flex-col items-center gap-1 text-sm font-medium">
          Externe
          <input
            v-model="createForm.externalRequired"
            type="checkbox"
            class="h-6 w-6 rounded" />
        </label>
        <label class="col-span-1 grid gap-1 text-sm font-medium">
          BTW 
          <select
            v-model="createForm.defaultVatRate"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)">
            <option :value="null">Geen</option>
            <option :value="0">0%</option>
            <option :value="9">9%</option>
            <option :value="21">21%</option>
          </select>
        </label>
        <div class="col-span-4 grid gap-1 text-sm font-medium">
          Rubriek
          <p
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) text-base">
            {{ rubriekLabel }}
          </p>
        </div>
        <label class="col-span-1 grid gap-1 text-sm font-medium">
          Categorie
          <select
            v-model="createForm.category"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) text-base">
            <option value="BALANS">Balans</option>
            <option value="W&V">W&V</option>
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
        <label v-if="createForm.category === 'BALANS'" class="col-span-2 grid gap-1 text-sm font-medium">
          Beginstand {{ accountRoleSettings.fiscalYear }}
          <input
            :value="
              editing && createForm.externalRequired
                ? externalBalanceTotal
                : createForm.beginningBalance
            "
            @input="createForm.beginningBalance = Number($event.target.value)"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) text-base"
            type="number"
            step="0.01"
            :disabled="editing && createForm.externalRequired" />
        </label>
        <div
          v-if="editing && createForm.externalRequired"
          class="col-span-8 grid gap-2">
          <div class="flex items-center justify-between">
            <p class="text-sm font-medium">Beginstand per externe</p>
            <button
              type="button"
              class="flex items-center gap-1 text-xs"
              @click="
                createForm.externalBalances.push({ externe_id: '', bedrag: '' })
              ">
              <Plus :size="14" /> Externe toevoegen
            </button>
          </div>
          <div
            v-for="(balance, index) in createForm.externalBalances"
            :key="index"
            class="grid grid-cols-8 gap-2">
              <select
                v-model="balance.externe_id"
                class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) col-span-5"
                required>
                <option value="">Selecteer externe</option>
                <option
                  v-for="party in eligibleExternals"
                  :key="party.id"
                  :value="String(party.id)">
                  {{ party.code }} — {{ party.naam }}
                </option>
              </select>
              <input
                v-model="balance.bedrag"
                type="number"
                step="0.01"
                required
                aria-label="Beginstand externe"
                class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) w-16" />
            <button
              class="col-span-1"
              type="button"
              aria-label="Externe beginstand verwijderen"
              @click="createForm.externalBalances.splice(index, 1)">
              <Trash2 :size="16" />
            </button>
          </div>
          <p class="text-xs">Totaal: {{ money(externalBalanceTotal) }}</p>
        </div>
        <p
          v-else-if="!editing && createForm.externalRequired"
          class="col-span-8 text-xs">
          Maak de rekening aan met beginstand 0. Daarna kun je de beginstand per
          externe invoeren.
        </p>
        <p v-if="!openingBalancesAvailable" class="col-span-8 text-xs">
          Beginstanden {{ accountRoleSettings.fiscalYear }} zijn nog niet beschikbaar; je kunt ze per rekening invoeren en daarna controleren.
        </p>
        <p v-if="createFormError" class="text-xs text-[#a46e48] sm:col-span-2">
          {{ createFormError }}
        </p>
        <div class="col-span-8 flex justify-end gap-2 border-t pt-4">
          <button
            type="button"
            class="button h-9 rounded-lg border px-3.5 text-xs"
            :disabled="creating"
            @click="close">
            Annuleren
          </button>
          <button
            type="submit"
            class="button"
            :disabled="creating">
            {{
              creating
                ? "Opslaan..."
                : editing
                  ? "Wijzigingen opslaan"
                  : "Rekening toevoegen"
            }}
          </button>
        </div>
      </form>
    </section>
  </div>
</template>
