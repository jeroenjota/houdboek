<script setup>
import { computed, onMounted, provide, reactive, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  BookOpen,
  Check,
  ChevronRight,
  CircleHelp,
  Download,
  FilePlus2,
  FileText,
  Landmark,
  LayoutDashboard,
  Menu,
  MoreHorizontal,
  Package,
  Settings,
  Sparkles,
  UsersRound,
  Wallet,
  X,
} from "@lucide/vue";
import CreateExternalModal from "./components/CreateExternalModal.vue";
import CreateInvoiceModal from "./components/CreateInvoiceModal.vue";
import CreateJournalModal from "./components/CreateJournalModal.vue";
import CreateLedgerAccountModal from "./components/CreateLedgerAccountModal.vue";
import InvoiceEmailModal from "./components/InvoiceEmailModal.vue";
import ProductDienstModal from "./components/ProductDienstModal.vue";
import { calculateSplitJournalVat } from "./journalVat.js";

const route = useRoute();
const router = useRouter();
const activePage = computed(() => route.meta.label ?? "Overzicht");
const navigate = (label) => {
  const paths = {
    Overzicht: "/overzicht",
    Facturen: "/facturen",
    "Producten & diensten": "/producten-diensten",
    Bank: "/bank",
    Transacties: "/transacties",
    Grootboek: "/grootboekrekeningen",
    Externen: "/klanten",
    Rapportages: "/rapportages",
    Instellingen: "/instellingen",
    "Hulp & support": "/hulp-support",
  };
  if (paths[label]) router.push(paths[label]);
};
const mobileMenuOpen = ref(false);
const companyDetails = ref({
  bedrijfsnaam: "",
  contactpersoon: "",
  iban: "",
  kvk_nummer: "",
  btw_nummer: "",
  telefoon: "",
  emailadres: "",
  website: "",
  straat: "",
  huisnummer: "",
  postcode: "",
  plaats: "",
  land: "Nederland",
  bedrijfslogo: null,
});
const companyDetailsLoading = ref(true);
const companyDetailsLoadError = ref("");
const query = ref("");
const showInvoiceModal = ref(false);
const showProductModal = ref(false);
const productModalItem = ref(null);
const products = ref([]);
const productsLoadError = ref("");
let productSavedCallback = null;
const editingInvoiceNumber = ref("");
const showJournalModal = ref(false);
const showCreateExternalModal = ref(false);
const externalCreateInitialValues = ref({});
const showCreateLedgerAccountModal = ref(false);
const ledgerAccountCreateInitialValues = ref({});
const journalQuery = ref("");
const journalFormError = ref("");
const journalSaving = ref(false);
const journalMode = ref("single");
const editingBookNumber = ref("");
const journalForm = ref({
  date: new Date().toISOString().slice(0, 10),
  bookNumber: "",
  description: "",
  reference: "",
  debitAccount: "",
  creditAccount: "",
  amount: "",
  vatRate: "21",
  amountIncludesVat: true,
  debitExternalId: "",
  creditExternalId: "",
  lines: [
    { account: "", debit: "", credit: "", vatRate: "0", amountIncludesVat: true },
    { account: "", debit: "", credit: "", vatRate: "0", amountIncludesVat: true },
  ],
});
const emailInvoice = ref(null);
const emailRecipient = ref("");
const connected = ref(false);
const syncing = ref(false);
const bankImportEntries = ref([]);
const bankImportLoadError = ref("");
const bankImportLoading = ref(false);
const activeBankImportId = ref(null);
const activeBankLedgerAccountCode = ref("");
const toast = ref("");
const toastTimer = ref();
const invoiceFormError = ref("");
const invoiceForm = ref({
  number: "",
  customerId: "",
  email: "",
  date: new Date().toISOString().slice(0, 10),
  lines: [{ description: "", account: "", quantity: "1", unit: "", amount: "", vatRate: "21", productId: "" }],
});
const customers = computed(() =>
  externen.value.filter(
    (party) =>
      party.relatietype === "klant" || party.relatietype === "beide",
  ),
);
const invoiceLinesWithTax = computed(() =>
  invoiceForm.value.lines.map((line) => {
    const net = Math.round(Number(line.quantity || 0) * Number(line.amount || 0) * 100) / 100;
    const vat =
      Math.round(((net * Number(line.vatRate || 0)) / 100) * 100) / 100;
    return { ...line, net, vat, gross: Math.round((net + vat) * 100) / 100 };
  }),
);
const invoiceNetTotal = computed(() =>
  invoiceLinesWithTax.value.reduce((sum, line) => sum + line.net, 0),
);
const invoiceVatTotal = computed(() =>
  invoiceLinesWithTax.value.reduce((sum, line) => sum + line.vat, 0),
);
const invoiceGrossTotal = computed(() =>
  invoiceLinesWithTax.value.reduce((sum, line) => sum + line.gross, 0),
);
const todayLabel = new Intl.DateTimeFormat("nl-NL", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
})
  .format(new Date())
  .toLocaleUpperCase("nl-NL");
const companyInitials = computed(() => {
  const initials = companyDetails.value.bedrijfsnaam
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
  return initials || "HB";
});

const invoices = ref([]);
const purchaseInvoices = ref([]);
const purchaseInvoicesLoadError = ref("");
const transactions = ref([]);

const ledgerAccounts = reactive([]);
const rubrieken = ref([]);
const accountRoleSettings = ref({
  inputVatAccountId: "",
  outputVatAccountId: "",
  bankAccountId: "",
  fiscalYear: new Date().getFullYear(),
  invoiceStartNumber: 1,
  salesAccountIds: [],
  configured: false,
});
const accountRoleSettingsLoading = ref(true);
const accountRoleSettingsLoadError = ref("");
const salesAccounts = computed(() => {
  const selectedIds = new Set(accountRoleSettings.value.salesAccountIds);
  return ledgerAccounts.filter((account) => selectedIds.has(String(account.id)));
});
const customerLedgerAccount = computed(() =>
  ledgerAccounts.find((account) => account.externalType === "klant"),
);
const supplierLedgerAccount = computed(() =>
  ledgerAccounts.find((account) => account.externalType === "leverancier"),
);
const inputVatAccount = computed(() =>
  ledgerAccounts.find(
    (account) => String(account.id) === accountRoleSettings.value.inputVatAccountId,
  ),
);
const outputVatAccount = computed(() =>
  ledgerAccounts.find(
    (account) => String(account.id) === accountRoleSettings.value.outputVatAccountId,
  ),
);
const externen = ref([]);
const ledgerEntries = ref([]);
let externalCreatedCallback = null;
let ledgerAccountCreatedCallback = null;

const navItems = [
  { label: "Overzicht", icon: LayoutDashboard },
  { label: "Facturen", icon: FileText },
  { label: "Producten & diensten", icon: Package },
  { label: "Bank", icon: Landmark },
  { label: "Transacties", icon: FilePlus2 },
  { label: "Grootboek", icon: BookOpen },
  { label: "Externen", icon: UsersRound },
  { label: "Rapportages", icon: ArrowUpRight },
];
const money = (value) =>
  new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(
    value,
  );
const shortDate = (value) =>
  new Intl.DateTimeFormat("nl-NL", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(`${value}T00:00:00`));
const statusClass = (status) => status.toLowerCase().replaceAll(" ", "-");
const accountForCode = (code) =>
  ledgerAccounts.find((account) => account.code === code);
function createInvoicePosting(invoice) {
  const lines = invoice.lines ?? [];
  const vatAmount = lines.reduce(
    (sum, line) => sum + Number(line.vatAmount || 0),
    0,
  );
  if (
    !lines.length ||
    !invoice.customerId ||
    !customerLedgerAccount.value ||
    (vatAmount > 0 && !outputVatAccount.value)
  ) {
    return null;
  }

  const vatRates = [...new Set(lines.map((line) => Number(line.vatRate || 0)))];
  const postingLines = [
    {
      account: customerLedgerAccount.value.code,
      debit: Number(invoice.amount || 0),
      credit: 0,
      externalId: invoice.customerId,
      description: `Verkoopfactuur ${invoice.number}`,
    },
    ...lines.map((line) => ({
      account: line.account,
      debit: 0,
      credit: Number(line.netAmount || 0),
      vatAmount: Number(line.vatAmount || 0),
      externalId: "",
      description: line.description,
    })),
  ];

  if (vatAmount > 0) {
    postingLines.push({
      account: outputVatAccount.value.code,
      debit: 0,
      credit: vatAmount,
      externalId: "",
      description: `Btw verkoopfactuur ${invoice.number}`,
    });
  }

  return {
    number: `VF-${invoice.number}`,
    date: invoice.dateIso,
    description: `Verkoopfactuur ${invoice.number} — ${invoice.customer}`,
    reference: invoice.number,
    vatRate: vatRates.length === 1 ? vatRates[0] : "Gemengd",
    amountIncludesVat: false,
    entryMode: "invoice",
    invoiceNumber: invoice.number,
    lines: postingLines,
  };
}
const externalsForAccount = (code) => {
  const type = accountForCode(code)?.externalType;
  return type
    ? externen.value.filter(
        (party) =>
          party.relatietype === type || party.relatietype === "beide",
      )
    : [];
};
const partyName = (id) =>
  externen.value.find((party) => party.id === id)?.naam ?? "";
const filteredInvoices = computed(() => {
  const search = query.value.trim().toLowerCase();
  return invoices.value.filter((invoice) =>
    [invoice.number, invoice.customer, invoice.description, invoice.status]
      .join(" ")
      .toLowerCase()
      .includes(search),
  );
});
const openAmount = computed(() =>
  invoices.value
    .filter(
      (invoice) =>
        invoice.status === "Openstaand" ||
        invoice.status === "Verzonden" ||
        invoice.status === "Te laat",
    )
    .reduce((sum, invoice) => sum + invoice.amount, 0),
);
const journalTotals = computed(() =>
  ledgerEntries.value.reduce(
    (totals, entry) => {
      for (const line of entry.lines) {
        totals.debit += line.debit;
        totals.credit += line.credit;
      }
      return totals;
    },
    { debit: 0, credit: 0 },
  ),
);
const splitJournalDraft = computed(() =>
  calculateSplitJournalVat({
    lines: journalForm.value.lines,
    accountForCode,
    inputVatAccount: inputVatAccount.value,
    outputVatAccount: outputVatAccount.value,
  }),
);
const draftDebits = computed(() =>
  journalMode.value === "single"
    ? draftGrossAmount.value
    : (editingBookNumber.value ? journalForm.value.lines : splitJournalDraft.value.lines).reduce(
        (sum, line) => sum + Number(line.debit || 0),
        0,
      ),
);
const draftCredits = computed(() =>
  journalMode.value === "single"
    ? draftGrossAmount.value
    : (editingBookNumber.value ? journalForm.value.lines : splitJournalDraft.value.lines).reduce(
        (sum, line) => sum + Number(line.credit || 0),
        0,
      ),
);
const draftVatAmount = computed(() => {
  const amount = Math.round(Number(journalForm.value.amount || 0) * 100) / 100;
  const rate = Number(journalForm.value.vatRate || 0) / 100;
  if (rate === 0) return 0;
  if (journalForm.value.amountIncludesVat) {
    const net = Math.round((amount / (1 + rate)) * 100) / 100;
    return Math.round((amount - net) * 100) / 100;
  }
  return Math.round(amount * rate * 100) / 100;
});
const draftGrossAmount = computed(() => {
  const amount = Math.round(Number(journalForm.value.amount || 0) * 100) / 100;
  const rate = Number(journalForm.value.vatRate || 0) / 100;
  if (journalForm.value.amountIncludesVat || rate === 0) return amount;
  return amount + Math.round(amount * rate * 100) / 100;
});
const accountTotals = computed(() =>
  ledgerAccounts.map((account) => {
    const totals = ledgerEntries.value.reduce(
      (sum, entry) => {
        for (const line of entry.lines) {
          if (line.account === account.code) {
            sum.debit += Number(line.debit) || 0;
            sum.credit += Number(line.credit) || 0;
          }
        }
        return sum;
      },
      { debit: 0, credit: 0 },
    );
    const openingBalance =
      account.normalSide === "debit"
        ? account.beginningBalance
        : -account.beginningBalance;
    return {
      ...account,
      ...totals,
      balance: totals.debit - totals.credit + openingBalance,
    };
  }),
);
const customerCount = computed(
  () =>
    externen.value.filter(
      (party) =>
        party.relatietype === "klant" || party.relatietype === "beide",
    ).length,
);
const supplierCount = computed(
  () =>
    externen.value.filter(
      (party) =>
        party.relatietype === "leverancier" || party.relatietype === "beide",
    ).length,
);
const externalBalances = computed(() =>
  externen.value.flatMap((party) => {
    const accountTypes =
      party.relatietype === "beide"
        ? ["klant", "leverancier"]
        : [party.relatietype === "klant" ? "klant" : "leverancier"];
    return accountTypes.flatMap((externalType) => {
      const account =
        externalType === "klant"
          ? customerLedgerAccount.value
          : supplierLedgerAccount.value;
      if (!account) return [];
      const totals = ledgerEntries.value.reduce(
        (sum, entry) => {
          for (const line of entry.lines) {
            if (line.account === account.code && line.externalId === party.id) {
              sum.debit += line.debit;
              sum.credit += line.credit;
              sum.entries += 1;
            }
          }
          return sum;
        },
        { debit: 0, credit: 0, entries: 0 },
      );
      return {
        ...party,
        key: `${party.id}-${account.code}`,
        accountCode: account.code,
        accountName: account.name,
        externalType,
        balance: externalType === "klant"
          ? totals.debit - totals.credit
          : totals.credit - totals.debit,
        hasEntries: totals.entries > 0,
      };
    });
  }),
);
const debtorOpenTotal = computed(() =>
  externalBalances.value
    .filter((party) => party.externalType === "klant")
    .reduce((sum, party) => sum + Math.max(party.balance, 0), 0),
);
const creditorOpenTotal = computed(() =>
  externalBalances.value
    .filter((party) => party.externalType === "leverancier")
    .reduce((sum, party) => sum + Math.max(party.balance, 0), 0),
);
function vatAmountsByLine(entry) {
  const amounts = new Map();
  if (purchaseInvoices.value.some(
    (invoice) => Number(invoice.journaalpost_id) === Number(entry.id),
  )) {
    for (const [index, line] of entry.lines.entries()) {
      if (Number(line.debit) > 0 && Number(line.vatRate) > 0) {
        amounts.set(index, -Math.round(Number(line.debit) * Number(line.vatRate)) / 100);
      }
    }
    return amounts;
  }
  for (const [index, line] of entry.lines.entries()) {
    if (line.vatAmount !== undefined && line.vatAmount !== null) {
      amounts.set(index, Number(line.vatAmount));
    }
  }
  if (amounts.size) return amounts;

  const isVatAccountLine = (line) => {
    const account = accountForCode(line.account);
    const name = account?.name.toUpperCase() ?? "";
    return (
      line.account === inputVatAccount.value?.code ||
      line.account === outputVatAccount.value?.code ||
      account?.vatAccountType !== undefined ||
      (account?.category === "BALANS" &&
        /BTW|OMZETBELASTING|VOORBELASTING/.test(name))
    );
  };
  const vatLines = entry.lines.filter(isVatAccountLine);
  const inputVatAmount = vatLines.reduce(
    (sum, line) => sum + Number(line.debit || 0) - Number(line.credit || 0),
    0,
  );
  const outputVatAmount = vatLines.reduce(
    (sum, line) => sum + Number(line.credit || 0) - Number(line.debit || 0),
    0,
  );

  if (inputVatAmount > 0) {
    const index = entry.lines.findIndex((line) => {
      const account = accountForCode(line.account);
      return (
        !isVatAccountLine(line) &&
        Number(line.debit) > 0 &&
        account?.category === "W&V" &&
        account.normalSide === "debit"
      );
    });
    if (index >= 0) amounts.set(index, -inputVatAmount);
  }
  if (outputVatAmount > 0) {
    const index = entry.lines.findIndex((line) => {
      const account = accountForCode(line.account);
      return (
        !isVatAccountLine(line) &&
        Number(line.credit) > 0 &&
        account?.category === "W&V" &&
        account.normalSide === "credit"
      );
    });
    if (index >= 0) amounts.set(index, outputVatAmount);
  }
  return amounts;
}

const filteredLedgerRows = computed(() => {
  const search = journalQuery.value.trim().toLowerCase();
  const vatAccountCodes = new Set(
    [inputVatAccount.value?.code, outputVatAccount.value?.code].filter(Boolean),
  );
  return ledgerEntries.value
    .filter((entry) => {
      const searchText = [
        entry.number,
        entry.code,
        entry.sequence,
        entry.date,
        entry.description,
        entry.reference,
        ...entry.lines.flatMap((line) => [
          line.account,
          accountForCode(line.account)?.name ?? "",
          partyName(line.externalId),
          line.description ?? "",
        ]),
      ]
        .join(" ")
        .toLowerCase();
      return searchText.includes(search);
    })
    .flatMap((entry) => {
      const vatAmounts = vatAmountsByLine(entry);
      return entry.lines
        .map((line, index) => ({ line, index }))
        .filter(({ line }) => !vatAccountCodes.has(line.account))
        .map(({ line, index }, visibleIndex) => ({
          ...line,
          key: `${entry.number}-${index}`,
          lineIndex: visibleIndex,
          number: entry.number,
          code: entry.code ?? "",
          sequence: entry.sequence ?? null,
          date: entry.date,
          description: line.description || entry.description,
          reference: entry.reference,
          vatRate: purchaseInvoices.value.some(
            (invoice) => Number(invoice.journaalpost_id) === Number(entry.id),
          ) || entry.lines.some((item) => item.vatAmount != null)
            ? line.vatRate ?? 0
            : entry.vatRate ?? 0,
          vatAmount: vatAmounts.get(index) ?? null,
          entryMode: purchaseInvoices.value.some(
            (invoice) => Number(invoice.journaalpost_id) === Number(entry.id),
          ) ? "purchaseInvoice" : entry.entryMode ?? "",
          invoiceNumber: entry.invoiceNumber ?? "",
          accountName:
            ledgerAccounts.find((account) => account.code === line.account)
              ?.name ?? "Onbekende rekening",
          rekNr:
            ledgerAccounts.find((account) => account.code === line.account)
              ?.reknr ?? "Onbekend reknr",
          externalName: partyName(line.externalId),
        }));
    });
});

function notify(message) {
  toast.value = message;
  window.clearTimeout(toastTimer.value);
  toastTimer.value = window.setTimeout(() => (toast.value = ""), 3200);
}

function openCreateExternalModal(onCreated, initialValues = {}) {
  externalCreatedCallback = onCreated ?? null;
  externalCreateInitialValues.value = { ...initialValues };
  showCreateExternalModal.value = true;
}

function closeCreateExternalModal() {
  showCreateExternalModal.value = false;
  externalCreatedCallback = null;
}

function handleExternalCreated(external) {
  const callback = externalCreatedCallback;
  closeCreateExternalModal();
  callback?.(external);
}

function openCreateLedgerAccountModal(onCreated, initialValues = {}) {
  ledgerAccountCreatedCallback = onCreated ?? null;
  ledgerAccountCreateInitialValues.value = { ...initialValues };
  showCreateLedgerAccountModal.value = true;
}

function closeCreateLedgerAccountModal() {
  showCreateLedgerAccountModal.value = false;
  ledgerAccountCreatedCallback = null;
}

function handleLedgerAccountCreated(account) {
  const callback = ledgerAccountCreatedCallback;
  closeCreateLedgerAccountModal();
  callback?.(account);
}

function selectCreatedInvoiceCustomer(external) {
  invoiceForm.value.customerId = external.id;
  updateInvoiceEmail();
}

function openInvoiceExternalModal() {
  openCreateExternalModal(selectCreatedInvoiceCustomer, {
    relatietype: "klant",
  });
}

function openInvoiceAccountModal(line) {
  openCreateLedgerAccountModal(
    (account) => {
      line.account = account.code;
    },
    { category: "W&V", normalSide: "credit", name: "Omzet" },
  );
}

function openProductModal(item = null, onSaved = null) {
  productModalItem.value = item;
  productSavedCallback = onSaved;
  showProductModal.value = true;
}

function closeProductModal() {
  showProductModal.value = false;
  productSavedCallback = null;
}

function handleProductSaved(product) {
  const callback = productSavedCallback;
  closeProductModal();
  callback?.(product);
}

function applyProduct(line, product) {
  line.productId = product.id;
  line.description = product.omschrijving;
  line.unit = product.eenheid;
  line.amount = String(product.prijs);
  line.vatRate = String(product.btw_percentage);
}

function selectInvoiceProduct(line) {
  const product = products.value.find((item) => String(item.id) === String(line.productId));
  if (product) applyProduct(line, product);
}

function openInvoiceProductModal(line) {
  openProductModal(null, (product) => applyProduct(line, product));
}

async function saveProduct(product) {
  const saved = await apiRequest(
    product.id ? `/producten-diensten/${product.id}` : "/producten-diensten",
    { method: product.id ? "PUT" : "POST", body: JSON.stringify(product) },
  );
  const index = products.value.findIndex((item) => item.id === saved.id);
  if (index >= 0) products.value.splice(index, 1, saved);
  else products.value.push(saved);
  productsLoadError.value = "";
  products.value.sort((a, b) => a.code.localeCompare(b.code, "nl-NL", { numeric: true }));
  notify("Product of dienst opgeslagen.");
  return saved;
}

async function removeProduct(product) {
  await apiRequest(`/producten-diensten/${product.id}`, { method: "DELETE" });
  products.value = products.value.filter((item) => item.id !== product.id);
  notify("Product of dienst verwijderd.");
}

function openEmail(invoice) {
  emailInvoice.value = invoice;
  emailRecipient.value = invoice.email ?? "";
}

function updateInvoiceEmail() {
  const customer = customers.value.find(
    (party) => party.id === invoiceForm.value.customerId,
  );
  invoiceForm.value.email = customer?.emailadres ?? "";
}

function sendInvoice() {
  if (!emailInvoice.value || !emailRecipient.value.trim()) return;
  emailInvoice.value.email = emailRecipient.value.trim();
  emailInvoice.value.status = "Verzonden";
  notify(`Factuur ${emailInvoice.value.number} is klaar om te mailen (demo).`);
  emailInvoice.value = null;
}

function markPaid(invoice) {
  invoice.status = "Betaald";
  notify(`Factuur ${invoice.number} gemarkeerd als betaald.`);
}

function addInvoiceLine() {
  invoiceForm.value.lines.push({
    description: "",
    account: salesAccounts.value[0]?.code ?? "",
    productId: "",
    quantity: "1",
    unit: "",
    amount: "",
    vatRate: "21",
  });
}

function removeInvoiceLine(index) {
  if (invoiceForm.value.lines.length > 1)
    invoiceForm.value.lines.splice(index, 1);
}

function editInvoice(invoiceNumber) {
  const invoice = invoices.value.find(
    (candidate) => candidate.number === invoiceNumber,
  );
  if (!invoice?.lines?.length || !invoice.customerId || !invoice.dateIso) {
    notify("Deze voorbeeldfactuur heeft nog geen bewerkbare factuurregels.");
    return;
  }
  editingInvoiceNumber.value = invoice.number;
  invoiceFormError.value = "";
  invoiceForm.value = {
    number: invoice.number,
    customerId: invoice.customerId,
    email: invoice.email ?? "",
    date: invoice.dateIso,
    lines: invoice.lines.map((line) => ({
      description: line.description,
      account: line.account,
      productId: line.productId ?? "",
      quantity: String(line.quantity ?? 1),
      unit: line.unit ?? "",
      amount: String(line.unitPrice ?? line.netAmount),
      vatRate: String(line.vatRate),
    })),
  };
  showInvoiceModal.value = true;
}

function resetInvoiceForm() {
  editingInvoiceNumber.value = "";
  const nextNumber = nextInvoiceNumber();
  invoiceFormError.value = nextNumber
    ? ""
    : "Het volgende factuurnummer kon niet worden bepaald. Controleer de boekingsinstellingen.";
  invoiceForm.value = {
    number: nextNumber,
    customerId: "",
    email: "",
    date: new Date().toISOString().slice(0, 10),
    lines: [
      {
        description: "",
        account: salesAccounts.value[0]?.code ?? "",
        productId: "",
        quantity: "1",
        unit: "",
        amount: "",
        vatRate: "21",
      },
    ],
  };
}

function nextInvoiceNumber() {
  if (accountRoleSettingsLoading.value || accountRoleSettingsLoadError.value) {
    return "";
  }
  const year = String(accountRoleSettings.value.fiscalYear);
  const start = BigInt(accountRoleSettings.value.invoiceStartNumber);
  const pattern = new RegExp(`^${year}-(\\d+)$`);
  const latest = invoices.value.reduce((highest, invoice) => {
    const match = invoice.number.match(pattern);
    if (!match) return highest;
    const number = BigInt(match[1]);
    return number > highest ? number : highest;
  }, 0n);
  const next = latest >= start ? latest + 1n : start;
  const suffix = String(next).padStart(3, "0");
  return suffix.length <= 25 ? `${year}-${suffix}` : "";
}

async function addInvoice() {
  if (!editingInvoiceNumber.value && (accountRoleSettingsLoading.value || accountRoleSettingsLoadError.value)) {
    invoiceFormError.value = "De boekingsinstellingen zijn niet geladen. Controleer de instellingen en probeer opnieuw.";
    return;
  }
  const customer = customers.value.find(
    (party) => party.id === invoiceForm.value.customerId,
  );
  const editingInvoice = editingInvoiceNumber.value
    ? invoices.value.find(
        (invoice) => invoice.number === editingInvoiceNumber.value,
      )
    : null;
  if (!customer) {
    invoiceFormError.value = "Selecteer een klant.";
    return;
  }
  if (editingInvoiceNumber.value && !editingInvoice) {
    invoiceFormError.value =
      "Deze factuur is niet meer beschikbaar. Sluit het venster en probeer opnieuw.";
    return;
  }
  if (
    !invoiceForm.value.lines.length ||
    invoiceLinesWithTax.value.some(
      (line) => !line.description.trim() || !line.account ||
        !Number.isFinite(Number(line.quantity)) || Number(line.quantity) <= 0 ||
        !Number.isFinite(Number(line.amount)) || Number(line.amount) < 0 || line.net <= 0,
    )
  ) {
    invoiceFormError.value =
      "Vul voor elke factuurregel een omschrijving, tegenrekening en bedrag in.";
    return;
  }
  const number = editingInvoice?.number ?? invoiceForm.value.number.trim();
  if (
    !number ||
    invoices.value.some(
      (invoice) =>
        invoice.number === number && invoice.number !== editingInvoice?.number,
    )
  ) {
    invoiceFormError.value = "Vul een uniek factuurnummer in.";
    return;
  }
  if (!customerLedgerAccount.value) {
    invoiceFormError.value =
      "Er is geen debiteurenrekening ingesteld in het grootboek.";
    return;
  }
  if (invoiceVatTotal.value > 0 && !outputVatAccount.value) {
    invoiceFormError.value =
      "Er is geen rekening voor af te dragen btw ingesteld in het grootboek.";
    return;
  }
  const postingNumber = `VF-${number}`;
  const postingIndex = ledgerEntries.value.findIndex(
    (entry) => entry.number.toLowerCase() === postingNumber.toLowerCase(),
  );
  if (
    editingInvoice &&
    (postingIndex < 0 ||
      ledgerEntries.value[postingIndex].invoiceNumber !== number)
  ) {
    invoiceFormError.value =
      "De bijbehorende grootboekboeking ontbreekt; deze factuur kan niet veilig worden bijgewerkt.";
    return;
  }
  if (!editingInvoice && postingIndex >= 0) {
    invoiceFormError.value = `Boeking ${postingNumber} bestaat al. Controleer het factuurnummer.`;
    return;
  }
  const items = invoiceLinesWithTax.value.map((line) => ({
    description: line.description.trim(),
    account: line.account,
    productId: line.productId || null,
    quantity: Number(line.quantity),
    unit: line.unit.trim(),
    unitPrice: Number(line.amount),
    netAmount: line.net,
    vatRate: Number(line.vatRate),
    vatAmount: line.vat,
    total: line.gross,
  }));
  const vatRates = [...new Set(items.map((line) => line.vatRate))];
  const invoiceDescription =
    items.length === 1
      ? items[0].description
      : `${items[0].description} + ${items.length - 1} regels`;
  const vatLines =
    invoiceVatTotal.value > 0
      ? [
          {
            account: outputVatAccount.value.code,
            debit: 0,
            credit: invoiceVatTotal.value,
            externalId: "",
            description: `Btw verkoopfactuur ${number}`,
          },
        ]
      : [];
  const postingLines = [
    {
      account: customerLedgerAccount.value.code,
      debit: invoiceGrossTotal.value,
      credit: 0,
      externalId: customer.id,
      description: `Verkoopfactuur ${number}`,
    },
    ...items.map((line) => ({
      account: line.account,
      debit: 0,
      credit: line.netAmount,
      vatAmount: line.vatAmount,
      externalId: "",
      description: line.description,
    })),
    ...vatLines,
  ];
  const dueDate = new Date(`${invoiceForm.value.date}T00:00:00`);
  dueDate.setDate(dueDate.getDate() + 14);
  const dueDateIso = `${dueDate.getFullYear()}-${String(dueDate.getMonth() + 1).padStart(2, "0")}-${String(dueDate.getDate()).padStart(2, "0")}`;
  const invoicePayload = {
    factuurnummer: number,
    klant_id: Number(customer.id),
    ontvanger_email: invoiceForm.value.email.trim(),
    factuurdatum: invoiceForm.value.date,
    vervaldatum: dueDateIso,
    status: editingInvoice?.statusCode ?? "draft",
    subtotaal: invoiceNetTotal.value,
    btw_totaal: invoiceVatTotal.value,
    totaal: invoiceGrossTotal.value,
    regels: items.map((line) => ({
      omschrijving: line.description,
      rekeningcode: line.account,
      netto_bedrag: line.netAmount,
      btw_percentage: line.vatRate,
      btw_bedrag: line.vatAmount,
      product_dienst_id: line.productId,
      aantal: line.quantity,
      eenheid: line.unit,
      stukprijs: line.unitPrice,
    })),
  };

  const invoiceRecord = {
    id: editingInvoice?.id,
    number,
    customer: customer.naam,
    customerId: customer.id,
    email: invoiceForm.value.email.trim(),
    initials: customer.naam
      .split(/\s+/)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase(),
    color: "green",
    description: invoiceDescription,
    lines: items,
    dateIso: invoiceForm.value.date,
    date: shortDate(invoiceForm.value.date),
    due: shortDate(dueDateIso),
    amount: invoiceGrossTotal.value,
    status: editingInvoice?.status ?? "Openstaand",
    statusCode: editingInvoice?.statusCode ?? "draft",
  };
  const postingRecord = {
    number: postingNumber,
    date: invoiceForm.value.date,
    description: `Verkoopfactuur ${number} — ${customer.naam}`,
    reference: number,
    vatRate: vatRates.length === 1 ? vatRates[0] : "Gemengd",
    amountIncludesVat: false,
    entryMode: "invoice",
    invoiceNumber: number,
    lines: postingLines,
  };
  if (editingInvoice) {
    const invoiceIndex = invoices.value.findIndex(
      (invoice) => invoice.number === number,
    );
    if (invoiceIndex < 0) {
      invoiceFormError.value =
        "Deze factuur is niet meer beschikbaar. Sluit het venster en probeer opnieuw.";
      return;
    }
    if (Number.isInteger(Number(editingInvoice.id))) {
      try {
        await apiRequest(`/facturen/${editingInvoice.id}`, {
          method: "PATCH",
          body: JSON.stringify(invoicePayload),
        });
      } catch (error) {
        invoiceFormError.value = `Factuur kon niet worden opgeslagen: ${error.message}`;
        return;
      }
    }
    invoices.value.splice(invoiceIndex, 1, invoiceRecord);
    ledgerEntries.value.splice(postingIndex, 1, postingRecord);
  } else {
    if (Number.isInteger(Number(customer.id))) {
      try {
        const savedInvoice = await apiRequest("/facturen", {
          method: "POST",
          body: JSON.stringify(invoicePayload),
        });
        invoiceRecord.id = savedInvoice.id;
        invoiceRecord.statusCode = invoicePayload.status;
      } catch (error) {
        invoiceFormError.value = `Factuur kon niet worden opgeslagen: ${error.message}`;
        return;
      }
    } else {
      invoiceFormError.value = "De klant is niet in de database opgeslagen.";
      return;
    }
    invoices.value.unshift(invoiceRecord);
    ledgerEntries.value.unshift(postingRecord);
  }
  showInvoiceModal.value = false;
  const wasEditing = Boolean(editingInvoice);
  resetInvoiceForm();
  notify(
    wasEditing
      ? `Factuur ${number} en de grootboekboeking zijn bijgewerkt.`
      : `Factuur ${number} is aangemaakt en automatisch in het grootboek geboekt.`,
  );
}

async function addExternal(external) {
  const naam = external.naam.trim();
  const localParty = {
    id: `ext-${Date.now()}-${externen.value.length + 1}`,
    code: external.code.trim(),
    naam,
    relatietype: external.relatietype,
    contactpersoon: external.contactpersoon.trim(),
    emailadres: external.emailadres.trim(),
    telefoon: external.telefoon.trim(),
    rekeningnummer: String(external.rekeningnummer ?? "").trim(),
    adres1: external.adres1.trim(),
    adres2: external.adres2.trim(),
    postcode: external.postcode.trim(),
    plaats: external.plaats.trim(),
    land_code: external.land_code.trim().toUpperCase() || "NL",
  };
  let persistenceError = "";
  try {
    const saved = await apiRequest("/externen", {
      method: "POST",
      body: JSON.stringify({
        code: localParty.code,
        naam: localParty.naam,
        relatietype: localParty.relatietype,
        contactpersoon: localParty.contactpersoon,
        emailadres: localParty.emailadres,
        telefoon: localParty.telefoon,
        rekeningnummer: localParty.rekeningnummer,
        adres1: localParty.adres1,
        adres2: localParty.adres2,
        postcode: localParty.postcode,
        plaats: localParty.plaats,
        land_code: localParty.land_code,
      }),
    });
    Object.assign(localParty, saved);
  } catch (error) {
    console.warn("Externe kon niet worden opgeslagen:", error.message);
    persistenceError = error.message;
  }
  externen.value.push(localParty);
  notify(
    persistenceError
      ? `Externe lokaal toegevoegd, maar opslaan in de database is mislukt: ${persistenceError}`
      : "Externe toegevoegd. Je kunt deze nu koppelen aan grootboekboekingen.",
  );
  return localParty;
}

async function updateExternal(party) {
  const index = externen.value.findIndex((item) => item.id === party.id);
  if (index < 0) throw new Error("Externe niet meer beschikbaar.");

  const updatedParty = {
    ...party,
    naam: party.naam.trim(),
    contactpersoon: party.contactpersoon.trim(),
    emailadres: party.emailadres.trim(),
    telefoon: party.telefoon.trim(),
    rekeningnummer: String(party.rekeningnummer ?? "").trim(),
    adres1: party.adres1.trim(),
    adres2: party.adres2.trim(),
    postcode: party.postcode.trim(),
    plaats: party.plaats.trim(),
    land_code: party.land_code.trim().toUpperCase() || "NL",
  };

  if (typeof party.id === "number") {
    const saved = await apiRequest(`/externen/${party.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        naam: updatedParty.naam,
        relatietype: updatedParty.relatietype,
        contactpersoon: updatedParty.contactpersoon,
        emailadres: updatedParty.emailadres,
        telefoon: updatedParty.telefoon,
        rekeningnummer: updatedParty.rekeningnummer,
        adres1: updatedParty.adres1,
        adres2: updatedParty.adres2,
        postcode: updatedParty.postcode,
        plaats: updatedParty.plaats,
        land_code: updatedParty.land_code,
      }),
    });
    externen.value.splice(index, 1, saved);
  } else {
    externen.value.splice(index, 1, updatedParty);
  }

  notify("Externe bijgewerkt.");
}

function addJournalLine() {
  journalForm.value.lines.push({ account: "", debit: "", credit: "", vatRate: "0", amountIncludesVat: true });
}

function removeJournalLine(index) {
  if (journalForm.value.lines.length > 2)
    journalForm.value.lines.splice(index, 1);
}

function onJournalAccountChange(line) {
  if (
    !externalsForAccount(line.account).some(
      (party) => party.id === line.externalId,
    )
  ) {
    line.externalId = "";
  }
}

function onQuickAccountChange(side) {
  const accountCode = journalForm.value[`${side}Account`];
  const externalKey = `${side}ExternalId`;
  if (
    !externalsForAccount(accountCode).some(
      (party) => party.id === journalForm.value[externalKey],
    )
  ) {
    journalForm.value[externalKey] = "";
  }
}

function editJournalEntry(bookNumber) {
  activeBankImportId.value = null;
  activeBankLedgerAccountCode.value = "";
  const entry = ledgerEntries.value.find(
    (candidate) => candidate.number === bookNumber,
  );
  if (!entry) {
    notify(`Boeking ${bookNumber} is niet meer beschikbaar.`);
    return;
  }
  editingBookNumber.value = entry.number;
  journalMode.value = entry.entryMode === "single" ? "single" : "split";
  journalForm.value = {
    date: entry.date,
    bookNumber: entry.number,
    description: entry.description,
    reference: entry.reference === "—" ? "" : entry.reference,
    debitAccount: entry.debitAccount ?? "",
    creditAccount: entry.creditAccount ?? "",
    amount:
      entry.enteredAmount === undefined ? "" : String(entry.enteredAmount),
    vatRate: String(entry.vatRate ?? 0),
    amountIncludesVat: entry.amountIncludesVat ?? true,
    debitExternalId: entry.debitExternalId ?? "",
    creditExternalId: entry.creditExternalId ?? "",
    lines: entry.lines.map((line) => ({
      account: line.account,
      debit: line.debit || "",
      credit: line.credit || "",
      externalId: line.externalId || "",
      vatRate: line.vatRate ?? null,
      description: line.description || "",
    })),
  };
  journalFormError.value = "";
  showJournalModal.value = true;
}

async function removeJournalEntry(bookNumber) {
  const entry = ledgerEntries.value.find(
    (candidate) => candidate.number === bookNumber,
  );
  if (!entry || entry.entryMode === "invoice") {
    notify(`Handmatige boeking ${bookNumber} is niet meer beschikbaar.`);
    return;
  }
  if (
    !window.confirm(
      `Weet je zeker dat je transactie ${entry.number} wilt verwijderen?`,
    )
  ) {
    return;
  }

  if (Number.isInteger(Number(entry.id)) && Number(entry.id) > 0) {
    try {
      await apiRequest(`/journaalposten/${entry.id}`, { method: "DELETE" });
    } catch (error) {
      notify(`Transactie verwijderen mislukt: ${error.message}`);
      return;
    }
  }

  const index = ledgerEntries.value.findIndex(
    (candidate) => candidate.number === bookNumber,
  );
  if (index < 0) {
    notify(`Transactie ${bookNumber} is niet meer beschikbaar.`);
    return;
  }
  ledgerEntries.value.splice(index, 1);
  await loadBankImportEntries();
  notify(`Transactie ${bookNumber} verwijderd.`);
}

function resetJournalForm() {
  activeBankImportId.value = null;
  activeBankLedgerAccountCode.value = "";
  journalMode.value = "single";
  editingBookNumber.value = "";
  journalForm.value = {
    date: new Date().toISOString().slice(0, 10),
    bookNumber: "",
    description: "",
    reference: "",
    debitAccount: "",
    creditAccount: "",
    amount: "",
    vatRate: "21",
    amountIncludesVat: true,
    debitExternalId: "",
    creditExternalId: "",
    lines: [
      { account: "", debit: "", credit: "", vatRate: "0", amountIncludesVat: true },
      { account: "", debit: "", credit: "", vatRate: "0", amountIncludesVat: true },
    ],
  };
  journalFormError.value = "";
}

async function addJournalEntry() {
  if (journalSaving.value) return;
  journalFormError.value = "";
  const bankImportId = activeBankImportId.value;
  const bankAccountCode = activeBankLedgerAccountCode.value;
  const bookNumber = journalForm.value.bookNumber.trim();
  const editingIndex = editingBookNumber.value
    ? ledgerEntries.value.findIndex(
        (entry) => entry.number === editingBookNumber.value,
      )
    : -1;
  if (!journalForm.value.description.trim()) {
    journalFormError.value = "Vul een omschrijving in.";
    return;
  }
  if (editingBookNumber.value && editingIndex < 0) {
    journalFormError.value =
      "Deze boeking is niet meer beschikbaar. Sluit het venster en probeer opnieuw.";
    return;
  }
  if (!bookNumber) {
    journalFormError.value = "Vul een boeknummer in.";
    return;
  }
  if (
    ledgerEntries.value.some(
      (entry, index) =>
        index !== editingIndex &&
        entry.number.toLowerCase() === bookNumber.toLowerCase(),
    )
  ) {
    journalFormError.value =
      "Dit boeknummer bestaat al. Kies een uniek nummer.";
    return;
  }
  if (
    journalMode.value === "single" &&
    journalForm.value.debitAccount === journalForm.value.creditAccount
  ) {
    journalFormError.value = "Kies twee verschillende grootboekrekeningen.";
    return;
  }

  const amount = Math.round(Number(journalForm.value.amount || 0) * 100) / 100;
  let lines;
  if (journalMode.value === "single") {
    const rate = Number(journalForm.value.vatRate) / 100;
    const debitAccount = accountForCode(journalForm.value.debitAccount);
    const creditAccount = accountForCode(journalForm.value.creditAccount);
    const hasInputVat = debitAccount?.vatDirection === "input";
    const hasOutputVat = creditAccount?.vatDirection === "output";

    if (rate > 0 && hasInputVat === hasOutputVat) {
      journalFormError.value =
        "Kies voor btw een kostenrekening aan debet- of omzetrekening aan creditzijde. Gebruik 0% voor een betaling.";
      return;
    }
    if (rate > 0 && hasInputVat && !inputVatAccount.value) {
      journalFormError.value =
        "Er is geen rekening voor te vorderen btw ingesteld in het grootboek.";
      return;
    }
    if (rate > 0 && hasOutputVat && !outputVatAccount.value) {
      journalFormError.value =
        "Er is geen rekening voor af te dragen btw ingesteld in het grootboek.";
      return;
    }

    if (rate > 0) {
      let netAmount;
      let vatAmount;
      let grossAmount;
      if (journalForm.value.amountIncludesVat) {
        grossAmount = amount;
        netAmount = Math.round((amount / (1 + rate)) * 100) / 100;
        vatAmount = Math.round((grossAmount - netAmount) * 100) / 100;
      } else {
        netAmount = amount;
        vatAmount = Math.round(netAmount * rate * 100) / 100;
        grossAmount = Math.round((netAmount + vatAmount) * 100) / 100;
      }

      lines = hasInputVat
        ? [
            {
              account: journalForm.value.debitAccount,
              debit: netAmount,
              credit: 0,
              vatAmount: -vatAmount,
              externalId: journalForm.value.debitExternalId,
            },
            {
              account: inputVatAccount.value.code,
              debit: vatAmount,
              credit: 0,
              externalId: "",
            },
            {
              account: journalForm.value.creditAccount,
              debit: 0,
              credit: grossAmount,
              externalId: journalForm.value.creditExternalId,
            },
          ]
        : [
            {
              account: journalForm.value.debitAccount,
              debit: grossAmount,
              credit: 0,
              externalId: journalForm.value.debitExternalId,
            },
            {
              account: journalForm.value.creditAccount,
              debit: 0,
              credit: netAmount,
              vatAmount,
              externalId: journalForm.value.creditExternalId,
            },
            {
              account: outputVatAccount.value.code,
              debit: 0,
              credit: vatAmount,
              externalId: "",
            },
          ];
    } else {
      lines = [
        {
          account: journalForm.value.debitAccount,
          debit: amount,
          credit: 0,
          externalId: journalForm.value.debitExternalId,
        },
        {
          account: journalForm.value.creditAccount,
          debit: 0,
          credit: amount,
          externalId: journalForm.value.creditExternalId,
        },
      ];
    }
  } else if (!editingBookNumber.value) {
    if (splitJournalDraft.value.error) {
      journalFormError.value = splitJournalDraft.value.error;
      return;
    }
    lines = splitJournalDraft.value.lines;
  } else {
    lines = journalForm.value.lines.map((line) => ({
      account: line.account,
      debit: Math.round(Number(line.debit || 0) * 100) / 100,
      credit: Math.round(Number(line.credit || 0) * 100) / 100,
      externalId: line.externalId || "",
      vatRate: line.vatRate ?? null,
      description: line.description || "",
    }));
    const originalLines = ledgerEntries.value[editingIndex]?.lines;
    if (
      originalLines?.length === lines.length &&
      lines.every((line, index) =>
        line.account === originalLines[index].account &&
        line.debit === Number(originalLines[index].debit) &&
        line.credit === Number(originalLines[index].credit) &&
        Number(line.vatRate ?? 0) === Number(originalLines[index].vatRate ?? 0)
      )
    ) {
      lines.forEach((line, index) => {
        line.vatAmount = originalLines[index].vatAmount;
      });
    }
  }
  const hasInvalidLine = lines.some(
    (line) =>
      !line.account ||
      !Number.isFinite(line.debit) ||
      !Number.isFinite(line.credit) ||
      line.debit > 0 === line.credit > 0 ||
      line.debit < 0 ||
      line.credit < 0,
  );
  const debit = lines.reduce((sum, line) => sum + line.debit, 0);
  const credit = lines.reduce((sum, line) => sum + line.credit, 0);
  const hasInvalidExternal = lines.some((line) => {
    const account = accountForCode(line.account);
    if (account?.externalRequired && !line.externalId) return true;
    return (
      line.externalId &&
      !externalsForAccount(line.account).some(
        (party) => party.id === line.externalId,
      )
    );
  });

  if (hasInvalidLine) {
    journalFormError.value =
      "Selecteer per regel een rekening en vul precies één positief bedrag in: debet óf credit.";
    return;
  }
  if (hasInvalidExternal) {
    journalFormError.value =
      "Kies voor Debiteuren of Crediteuren de bijbehorende klant of leverancier.";
    return;
  }
  if (debit <= 0 || Math.round(debit * 100) !== Math.round(credit * 100)) {
    journalFormError.value =
      "De boeking is niet in balans. Debet en credit moeten gelijk zijn.";
    return;
  }

  const updatedEntry = {
    id: editingIndex >= 0 ? ledgerEntries.value[editingIndex].id : undefined,
    number: bookNumber,
    date: journalForm.value.date,
    description: journalForm.value.description.trim(),
    reference: journalForm.value.reference.trim() || "—",
    vatRate: journalMode.value === "split" && !editingBookNumber.value
      ? 0
      : Number(journalForm.value.vatRate),
    amountIncludesVat: journalForm.value.amountIncludesVat,
    entryMode: journalMode.value,
    lines,
    ...(journalMode.value === "single"
      ? {
          enteredAmount: amount,
          debitAccount: journalForm.value.debitAccount,
          creditAccount: journalForm.value.creditAccount,
          debitExternalId: journalForm.value.debitExternalId,
          creditExternalId: journalForm.value.creditExternalId,
        }
      : {}),
  };
  const wasEditing = editingIndex >= 0;
  if (wasEditing && (!Number.isSafeInteger(Number(updatedEntry.id)) || Number(updatedEntry.id) < 1)) {
    journalFormError.value = "Deze boeking heeft geen database-ID en kan niet worden bijgewerkt.";
    return;
  }
  journalSaving.value = true;
  try {
    const savedEntry = await apiRequest(
      wasEditing ? `/journaalposten/${updatedEntry.id}` : "/journaalposten",
      {
        method: wasEditing ? "PATCH" : "POST",
        body: JSON.stringify({
          boekdatum: updatedEntry.date,
          boeknummer: updatedEntry.number,
          omschrijving: updatedEntry.description,
          regels: updatedEntry.lines.map((line) => ({
            rekeningcode: line.account,
            externe_id: line.externalId ? Number(line.externalId) : null,
            omschrijving: line.description || "",
            debet_bedrag: line.debit,
            credit_bedrag: line.credit,
            btw_percentage: journalMode.value === "single"
              ? updatedEntry.vatRate
              : line.vatRate ?? updatedEntry.vatRate,
            btw_bedrag: journalMode.value === "split"
              ? line.vatAmount ?? null
              : null,
          })),
          ...(bankImportId === null
            ? {}
            : {
                banktransactie_id: bankImportId,
                bank_rekeningcode: bankAccountCode,
              }),
        }),
      },
    );
    updatedEntry.id = savedEntry.id;
    updatedEntry.code = savedEntry.boekcode ?? null;
    updatedEntry.sequence = savedEntry.regelnummer ?? null;
    if (wasEditing) {
      const currentIndex = ledgerEntries.value.findIndex(
        (entry) => entry.id === updatedEntry.id,
      );
      if (currentIndex >= 0) ledgerEntries.value.splice(currentIndex, 1, updatedEntry);
      else ledgerEntries.value.unshift(updatedEntry);
    } else {
      ledgerEntries.value.unshift(updatedEntry);
    }
    if (bankImportId !== null) {
      const bankTransaction = bankImportEntries.value.find(
        (entry) => Number(entry.id) === bankImportId,
      );
      if (bankTransaction) {
        bankTransaction.status = "geboekt";
        bankTransaction.journaalpost_id = savedEntry.id;
        bankTransaction.grootboekrekening_code = bankAccountCode;
        bankTransaction.boekcode = savedEntry.boekcode;
        bankTransaction.regelnummer = savedEntry.regelnummer;
        bankTransaction.tegenpartij_externe_id =
          savedEntry.tegenpartij_externe_id ?? bankTransaction.tegenpartij_externe_id;
        bankTransaction.tegenpartij_externe_naam =
          externen.value.find(
            (party) =>
              String(party.id) ===
              String(bankTransaction.tegenpartij_externe_id),
          )?.naam ?? bankTransaction.tegenpartij_externe_naam;
      }
    }
  } catch (error) {
    journalFormError.value = `Boeking opslaan mislukt: ${error.message}`;
    return;
  } finally {
    journalSaving.value = false;
  }
  showJournalModal.value = false;
  resetJournalForm();
  notify(
    wasEditing
      ? "De grootboekboeking is bijgewerkt."
      : bankImportId !== null
        ? "De bankregel is als journaalpost geboekt."
        : "De grootboektransactie is geboekt.",
  );
}

function connectBank() {
  connected.value = true;
  transactions.value.unshift({
    title: "Koppeling succesvol",
    detail: "Je zakelijke rekening is verbonden · zojuist",
    amount: 0,
    icon: "✓",
    color: "green",
  });
  notify(
    "Demo-bankrekening gekoppeld. Er zijn geen echte bankgegevens opgehaald.",
  );
}

function syncBank() {
  syncing.value = true;
  window.setTimeout(() => {
    syncing.value = false;
    notify(
      "Bijgewerkt. Dit is een demo; er zijn geen echte transacties opgehaald.",
    );
  }, 900);
}

async function loadBankImportEntries() {
  bankImportLoading.value = true;
  try {
    bankImportEntries.value = await apiRequest("/banktransacties");
    bankImportLoadError.value = "";
  } catch (error) {
    bankImportLoadError.value = error.message;
    console.warn("Banktransacties konden niet worden geladen:", error.message);
  } finally {
    bankImportLoading.value = false;
  }
}

async function importBankXml(xml) {
  const document = new DOMParser().parseFromString(xml, "application/xml");
  if (document.querySelector("parsererror")) {
    throw new Error("Het bestand bevat geen geldige XML.");
  }

  const root = document.documentElement;
  if (
    root.localName !== "Document" ||
    !root.namespaceURI?.match(
      /^urn:iso:std:iso:20022:tech:xsd:camt\.053\./,
    )
  ) {
    throw new Error("Dit is geen ondersteund CAMT.053-bankafschrift.");
  }

  const child = (element, name) =>
    Array.from(element?.children ?? []).find(
      (candidate) => candidate.localName === name,
    );
  const textAt = (element, ...path) => {
    const target = path.reduce(child, element);
    return target?.textContent?.trim() ?? "";
  };
  const statements = Array.from(document.getElementsByTagNameNS("*", "Stmt"));
  if (!statements.length) {
    throw new Error("Er zijn geen transacties gevonden in dit bestand.");
  }

  const importedTransactions = [];
  for (const statement of statements) {
    const iban = textAt(statement, "Acct", "Id", "IBAN")
      .replaceAll(/\s/g, "")
      .toUpperCase();
    if (!iban) {
      throw new Error("Het bankafschrift bevat geen IBAN van de rekening.");
    }

    const entries = Array.from(statement.getElementsByTagNameNS("*", "Ntry"));
    for (const entry of entries) {
      const amountElement = child(entry, "Amt");
      const amount = Number(amountElement?.textContent?.trim());
      const direction = textAt(entry, "CdtDbtInd");
      const date =
        textAt(entry, "BookgDt", "Dt") ||
        textAt(entry, "ValDt", "Dt") ||
        textAt(entry, "BookgDt", "DtTm").slice(0, 10);
      const details = child(entry, "NtryDtls");
      const transactionDetails = child(details, "TxDtls");
      const partyType = direction === "CRDT" ? "Dbtr" : "Cdtr";
      const counterparty =
        textAt(transactionDetails, "RltdPties", partyType, "Nm") ||
        "";
      const counterpartyIban = normalizeIban(
        textAt(
          transactionDetails,
          "RltdPties",
          `${partyType}Acct`,
          "Id",
          "IBAN",
        ),
      );
      const description =
        textAt(transactionDetails, "RmtInf", "Ustrd") ||
        textAt(entry, "AddtlNtryInf") ||
        "Banktransactie";
      const reference =
        textAt(entry, "NtryRef") ||
        textAt(transactionDetails, "Refs", "TxId") ||
        textAt(transactionDetails, "Refs", "EndToEndId");

      if (
        !Number.isFinite(amount) ||
        amount <= 0 ||
        !["CRDT", "DBIT"].includes(direction) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date)
      ) {
        throw new Error("Een transactie mist een geldig bedrag, datum of richting.");
      }
      if (amountElement.getAttribute("Ccy") !== "EUR") {
        throw new Error("Alleen transacties in euro (EUR) kunnen worden ingelezen.");
      }

      importedTransactions.push({
        rekening_iban: iban,
        bank_referentie: reference,
        boekdatum: date,
        bedrag: direction === "CRDT" ? amount : -amount,
        valuta: "EUR",
        tegenpartij: counterparty,
        tegenpartij_rekeningnummer: counterpartyIban,
        omschrijving: description,
      });
    }
  }

  if (!importedTransactions.length) {
    throw new Error("Er zijn geen transacties gevonden in dit bestand.");
  }

  const result = await apiRequest("/banktransacties/import", {
    method: "POST",
    body: JSON.stringify({ transacties: importedTransactions }),
  });
  await loadBankImportEntries();
  return {
    added: result.toegevoegd,
    skipped: result.overgeslagen,
    supplemented: result.aangevuld,
  };
}

const normalizeIban = (value) =>
  String(value ?? "").replaceAll(/\s/g, "").toUpperCase();

function bookBankTransaction(transaction) {
  const transactionIban = normalizeIban(transaction.rekening_iban);
  const matchingBankAccount = ledgerAccounts.find(
    (account) =>
      account.category === "BALANS" &&
      account.name.toUpperCase().includes("BANK") &&
      transactionIban &&
      normalizeIban(account.name).includes(transactionIban),
  );
  const bankAccount =
    matchingBankAccount ??
    ledgerAccounts.find(
      (account) =>
        account.category === "BALANS" &&
        String(account.id) === accountRoleSettings.value.bankAccountId,
    ) ??
    ledgerAccounts.find((account) => account.code === "BANK");
  if (!bankAccount) {
    notify("Stel eerst de standaard bankrekening in bij Instellingen.");
    return;
  }
  const bankAccountCode = bankAccount.code;
  const matchedById = transaction.tegenpartij_externe_id
    ? externen.value.find(
        (party) =>
          String(party.id) === String(transaction.tegenpartij_externe_id),
      )
    : null;
  const matchingExternals = externen.value.filter(
    (party) =>
      transaction.tegenpartij_rekeningnummer &&
      normalizeIban(party.rekeningnummer) ===
        normalizeIban(transaction.tegenpartij_rekeningnummer),
  );
  const matchedExternal =
    matchedById ??
    (matchingExternals.length === 1 ? matchingExternals[0] : null);

  resetJournalForm();
  const baseBookNumber = `BNK-${transaction.id}`;
  let bookNumber = baseBookNumber;
  let suffix = 1;
  while (ledgerEntries.value.some(
    (entry) => entry.number.toLowerCase() === bookNumber.toLowerCase(),
  )) {
    bookNumber = `${baseBookNumber}-${suffix}`;
    suffix += 1;
  }

  activeBankImportId.value = Number(transaction.id);
  activeBankLedgerAccountCode.value = bankAccountCode;
  journalForm.value.date = transaction.boekdatum.slice(0, 10);
  journalForm.value.bookNumber = bookNumber;
  journalForm.value.description = [transaction.tegenpartij, transaction.omschrijving]
    .filter(Boolean)
    .join(" — ");
  journalForm.value.reference = transaction.bank_referentie;
  journalForm.value.amount = Math.abs(Number(transaction.bedrag)).toFixed(2);
  journalForm.value.vatRate = "0";
  if (Number(transaction.bedrag) > 0) {
    journalForm.value.debitAccount = bankAccountCode;
    journalForm.value.creditExternalId = matchedExternal
      ? String(matchedExternal.id)
      : "";
  } else {
    journalForm.value.creditAccount = bankAccountCode;
    journalForm.value.debitExternalId = matchedExternal
      ? String(matchedExternal.id)
      : "";
  }
  showJournalModal.value = true;
}

function downloadReport() {
  const rows = [
    ["Factuurnummer", "Klant", "Omschrijving", "Bedrag", "Status"],
    ...invoices.value.map((invoice) => [
      invoice.number,
      invoice.customer,
      invoice.description,
      invoice.amount.toFixed(2),
      invoice.status,
    ]),
  ];
  const csv = rows
    .map((row) =>
      row.map((field) => `"${String(field).replaceAll('"', '""')}"`).join(";"),
    )
    .join("\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }),
  );
  link.download = "houdboek-facturen.csv";
  link.click();
  URL.revokeObjectURL(link.href);
  notify("Je factuuroverzicht is gedownload.");
}

async function apiRequest(path, options = {}) {
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.fout || "API-verzoek mislukt.");
  return body;
}

function mapLedgerAccount(account) {
  const name = account.naam.toUpperCase();
  const isExternalRequired = Boolean(account.externe_verplicht);
  const externalType = name.includes("DEBITEUR")
    ? "klant"
    : name.includes("CREDITEUR")
      ? "leverancier"
      : isExternalRequired
        ? account.normale_zijde === "debit"
          ? "klant"
          : account.normale_zijde === "credit"
            ? "leverancier"
            : undefined
        : undefined;
  const isVatAccount =
    name.includes("BTW") ||
    name.includes("OMZETBELASTING") ||
    name.includes("VOORBELASTING");
  const isOutputVatAccount =
    /AF TE DRAGEN|VERSCHULDIG|TE BETALEN/.test(name);
  const isInputVatAccount =
    /TE VERREKENEN|TE VORDEREN|VOORBELASTING|INKOOP.*BTW|BTW.*INKOOP|BTW OP AANKOOP|BTW OP INKOPEN/.test(
      name,
    );
  const vatAccountType = isVatAccount
    ? isOutputVatAccount
      ? "output"
      : isInputVatAccount
        ? "input"
        : undefined
    : undefined;
  const isRevenueAccount = [
    "OPBRENGST",
    "OMZET",
    "VERKOOP",
    "VERGOEDING",
    "FOOI",
    "SUBSIDIE",
  ].some((term) => name.includes(term));
  const vatDirection =
    account.categorie === "W&V"
      ? account.normale_zijde === "credit"
        ? "output"
        : "input"
      : isRevenueAccount
        ? "output"
        : undefined;
  const mappedAccount = {
    id: account.id,
    code: account.rekeningcode,
    reknr: String(account.reknr ?? ""),
    name: account.naam,
    category: account.categorie,
    categoryLabel: account.categorie === "BALANS" ? "Balans" : "W & V",
    normalSide: account.normale_zijde,
    beginningBalance: Number(account.beginstand ?? 0),
    group: account.groep,
    rubriek: Number(account.rubriek ?? 0),
    externalType,
    externalRequired: isExternalRequired,
    vatAccountType,
    vatDirection,
  };
  return mappedAccount;
}

function suggestedAccountRoleSettings() {
  const bankAccount =
    ledgerAccounts.find(
      (account) =>
        account.category === "BALANS" &&
        account.code === "BANK" &&
        /[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}/.test(normalizeIban(account.name)),
    ) ??
    ledgerAccounts.find(
      (account) =>
        account.category === "BALANS" &&
        account.name.toUpperCase().includes("BANK") &&
        /[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}/.test(normalizeIban(account.name)),
    ) ??
    ledgerAccounts.find(
      (account) =>
        account.code === "BANK" && account.category === "BALANS",
    );
  return {
    inputVatAccountId:
      String(
        ledgerAccounts.find((account) => account.vatAccountType === "input")?.id ??
          "",
      ),
    outputVatAccountId:
      String(
        ledgerAccounts.find((account) => account.vatAccountType === "output")?.id ??
          "",
      ),
    bankAccountId: String(bankAccount?.id ?? ""),
    fiscalYear: new Date().getFullYear(),
    invoiceStartNumber: 1,
    salesAccountIds: ledgerAccounts
      .filter((account) => account.vatDirection === "output")
      .map((account) => String(account.id)),
    configured: false,
  };
}

async function createLedgerAccount(account) {
  const code = account.code.trim();
  const name = account.name.trim();
  const reknr = account.reknr.trim();
  const rubriek = Number(reknr[0]);
  const beginningBalance = Number(account.beginningBalance);

  if (!/^[A-Za-z0-9/_.-]{1,32}$/.test(code)) {
    throw new Error("Vul een geldige rekeningcode in.");
  }
  if (!name) throw new Error("De rekeningnaam is verplicht.");
  if (!/^\d{1,8}$/.test(reknr)) {
    throw new Error("RekNr moet uit 1 tot 8 cijfers bestaan.");
  }
  if (!rubrieken.value.some((item) => Number(item.nummer) === rubriek)) {
    throw new Error(`Er bestaat geen rubriek voor RekNr dat begint met ${reknr[0]}.`);
  }
  if (!Number.isFinite(beginningBalance)) {
    throw new Error("Vul een geldige beginstand in.");
  }

  const saved = await apiRequest("/grootboekrekeningen", {
    method: "POST",
    body: JSON.stringify({
      rekeningcode: code.toUpperCase(),
      naam: name,
      categorie: account.category,
      normale_zijde: account.normalSide,
      rubriek,
      externe_verplicht: account.externalRequired,
      beginstand: Math.round(beginningBalance * 100) / 100,
      reknr,
    }),
  });
  const createdAccount = mapLedgerAccount(saved);
  ledgerAccounts.push(createdAccount);
  notify("Grootboekrekening toegevoegd.");
  return createdAccount;
}

async function updateLedgerAccount(account) {
  const currentAccount = ledgerAccounts.find((item) => item.id === account.id);
  if (!currentAccount) throw new Error("Grootboekrekening niet meer beschikbaar.");
  const previousCode = currentAccount.code;
  const reknr = account.reknr.trim();
  if (!/^\d{1,8}$/.test(reknr)) {
    throw new Error("RekNr moet uit 1 tot 8 cijfers bestaan.");
  }
  const rubriek = Number(reknr[0]);
  if (!rubrieken.value.some((item) => Number(item.nummer) === rubriek)) {
    throw new Error(`Er bestaat geen rubriek voor RekNr dat begint met ${reknr[0]}.`);
  }
  const saved = await apiRequest(`/grootboekrekeningen/${account.id}`, {
    method: "PATCH",
    body: JSON.stringify({
      rekeningcode: account.code.trim().toUpperCase(),
      reknr,
      rubriek,
      naam: account.name,
      categorie: account.category,
      normale_zijde: account.normalSide,
      externe_verplicht: account.externalRequired,
      beginstand: account.beginningBalance,
    }),
  });
  const index = ledgerAccounts.findIndex((item) => item.id === saved.id);
  if (index < 0) throw new Error("Grootboekrekening niet meer beschikbaar.");
  const updatedAccount = mapLedgerAccount(saved);
  ledgerAccounts.splice(index, 1, updatedAccount);

  if (previousCode !== updatedAccount.code) {
    const replaceAccountCode = (lines) => {
      for (const line of lines) {
        if (line.account === previousCode) line.account = updatedAccount.code;
      }
    };

    for (const entry of ledgerEntries.value) replaceAccountCode(entry.lines);
    for (const invoice of invoices.value) replaceAccountCode(invoice.lines ?? []);
    replaceAccountCode(invoiceForm.value.lines);
    replaceAccountCode(journalForm.value.lines);
    if (journalForm.value.debitAccount === previousCode) {
      journalForm.value.debitAccount = updatedAccount.code;
    }
    if (journalForm.value.creditAccount === previousCode) {
      journalForm.value.creditAccount = updatedAccount.code;
    }
  }

  notify("Grootboekrekening bijgewerkt.");
}

async function removeLedgerAccount(id) {
  await apiRequest(`/grootboekrekeningen/${id}`, { method: "DELETE" });
  const index = ledgerAccounts.findIndex((account) => account.id === id);
  if (index < 0) throw new Error("Grootboekrekening niet meer beschikbaar.");
  ledgerAccounts.splice(index, 1);
  notify("Grootboekrekening verwijderd.");
}

async function updateCompanyDetails(details) {
  const saved = await apiRequest("/bedrijfsgegevens", {
    method: "PUT",
    body: JSON.stringify(details),
  });
  companyDetails.value = saved;
  notify("Bedrijfsgegevens opgeslagen.");
  return saved;
}

async function updateAccountRoleSettings(settings) {
  const saved = await apiRequest("/boekhoudinstellingen", {
    method: "PUT",
    body: JSON.stringify({
      inputVatAccountId: settings.inputVatAccountId || null,
      outputVatAccountId: settings.outputVatAccountId || null,
      bankAccountId: settings.bankAccountId || null,
      fiscalYear: settings.fiscalYear,
      invoiceStartNumber: settings.invoiceStartNumber,
      salesAccountIds: settings.salesAccountIds,
    }),
  });
  accountRoleSettings.value = saved;
  accountRoleSettingsLoadError.value = "";
  notify("Boekhoudinstellingen opgeslagen.");
  return saved;
}

async function addPurchaseInvoice(invoice) {
  if (!supplierLedgerAccount.value) {
    throw new Error("Er is geen crediteurenrekening ingesteld in het grootboek.");
  }
  const saved = await apiRequest("/inkoopfacturen", {
    method: "POST",
    body: JSON.stringify({
      ...invoice,
      crediteurenrekening_id: supplierLedgerAccount.value.id,
      voorbelasting_rekening_id: inputVatAccount.value?.id ?? null,
    }),
  });
  purchaseInvoices.value.unshift(saved);
  purchaseInvoicesLoadError.value = "";
  ledgerEntries.value.unshift({
    ...saved.journaalpost,
    reference: saved.factuurnummer,
    vatRate: 0,
    amountIncludesVat: false,
    entryMode: "purchaseInvoice",
  });
  notify("Inkoopfactuur opgeslagen en geboekt.");
}

onMounted(async () => {
  try {
    const data = await apiRequest("/startgegevens");

    if (data.rubrieken?.length) {
      rubrieken.value = data.rubrieken.map((rubriek) => ({
        nummer: Number(rubriek.nummer),
        omschrijving: rubriek.Omschrijving,
      }));
    }

    if (data.grootboekrekeningen?.length) {
      ledgerAccounts.splice(
        0,
        ledgerAccounts.length,
        ...data.grootboekrekeningen.map(mapLedgerAccount),
      );
    }

    externen.value = data.externen ?? [];

    accountRoleSettings.value = suggestedAccountRoleSettings();
    try {
      const savedSettings = await apiRequest("/boekhoudinstellingen");
      accountRoleSettings.value = savedSettings.configured
        ? savedSettings
        : {
            ...suggestedAccountRoleSettings(),
            fiscalYear: savedSettings.fiscalYear,
            invoiceStartNumber: savedSettings.invoiceStartNumber,
          };
    } catch (error) {
      accountRoleSettingsLoadError.value = error.message;
      console.warn("Boekhoudinstellingen konden niet worden geladen:", error.message);
    } finally {
      accountRoleSettingsLoading.value = false;
    }

    if (data.facturen?.length) {
      const statusMap = {
        draft: "Concept",
        sent: "Verzonden",
        paid: "Betaald",
        overdue: "Te laat",
        cancelled: "Concept",
      };
      const linesByInvoice = new Map();
      for (const line of data.factuurregels || []) {
        const lines = linesByInvoice.get(line.factuur_id) || [];
        lines.push({
          description: line.omschrijving,
          account: line.rekeningcode,
          netAmount: line.netto_bedrag,
          productId: line.product_dienst_id ?? "",
          quantity: line.aantal ?? 1,
          unit: line.eenheid ?? "",
          unitPrice: line.stukprijs ?? line.netto_bedrag,
          vatRate: line.btw_percentage,
          vatAmount: line.btw_bedrag,
          total: Number(line.netto_bedrag) + Number(line.btw_bedrag),
        });
        linesByInvoice.set(line.factuur_id, lines);
      }
      invoices.value = data.facturen.map((invoice) => ({
        id: invoice.id,
        number: invoice.factuurnummer,
        customer: invoice.klant_naam,
        customerId: invoice.klant_id,
        email: invoice.ontvanger_email || "",
        initials: invoice.klant_naam
          .split(/\s+/)
          .map((part) => part[0])
          .join("")
          .slice(0, 2)
          .toUpperCase(),
        color: "green",
        description: linesByInvoice.get(invoice.id)?.[0]?.description || "",
        lines: linesByInvoice.get(invoice.id) || [],
        dateIso: invoice.factuurdatum.slice(0, 10),
        date: shortDate(invoice.factuurdatum.slice(0, 10)),
        due: invoice.vervaldatum ? shortDate(invoice.vervaldatum.slice(0, 10)) : "",
        amount: invoice.totaal,
        status: statusMap[invoice.status] || "Concept",
        statusCode: invoice.status,
      }));
    }

    if (data.journaalposten?.length) {
      const linesByEntry = new Map();
      for (const line of data.journaalregels || []) {
        const lines = linesByEntry.get(line.journaalpost_id) || [];
        lines.push({
          account: line.rekeningcode,
          debit: line.debet_bedrag,
          credit: line.credit_bedrag,
          externalId: line.externe_id || "",
          description: line.omschrijving || "",
          vatRate: line.btw_percentage,
          vatAmount: line.btw_bedrag,
        });
        linesByEntry.set(line.journaalpost_id, lines);
      }
      ledgerEntries.value = data.journaalposten.map((entry) => ({
        id: entry.id,
        number: entry.boeknummer,
        code: entry.boekcode ?? null,
        sequence: entry.regelnummer ?? null,
        date: entry.boekdatum.slice(0, 10),
        description: entry.omschrijving,
        reference: "—",
        vatRate: (linesByEntry.get(entry.id) || [])
          .find((line) => line.vatRate !== null && line.vatRate !== undefined)
          ?.vatRate ?? 0,
        amountIncludesVat: false,
        entryMode: "journal",
        lines: linesByEntry.get(entry.id) || [],
      }));
    }

    for (const invoice of invoices.value) {
      const postingNumber = `VF-${invoice.number}`;
      const existingPosting = ledgerEntries.value.find(
        (entry) => entry.number.toLowerCase() === postingNumber.toLowerCase(),
      );
      if (existingPosting) {
        existingPosting.entryMode = "invoice";
        existingPosting.invoiceNumber = invoice.number;
        continue;
      }

      const posting = createInvoicePosting(invoice);
      if (posting) ledgerEntries.value.push(posting);
    }
  } catch (error) {
    console.warn("Databasegegevens konden niet worden geladen:", error.message);
    if (accountRoleSettingsLoading.value) {
      accountRoleSettings.value = suggestedAccountRoleSettings();
      accountRoleSettingsLoadError.value = error.message;
      accountRoleSettingsLoading.value = false;
    }
  }

  try {
    purchaseInvoices.value = await apiRequest("/inkoopfacturen");
  } catch (error) {
    purchaseInvoicesLoadError.value = error.message;
    console.warn("Inkoopfacturen konden niet worden geladen:", error.message);
  }

  try {
    products.value = await apiRequest("/producten-diensten");
  } catch (error) {
    productsLoadError.value = error.message;
    console.warn("Producten en diensten konden niet worden geladen:", error.message);
  }

  try {
    companyDetails.value = await apiRequest("/bedrijfsgegevens");
  } catch (error) {
    companyDetailsLoadError.value = error.message;
    console.warn("Bedrijfsgegevens konden niet worden geladen:", error.message);
  } finally {
    companyDetailsLoading.value = false;
  }

  await loadBankImportEntries();
});

provide("bookkeeping", {
  activePage,
  navigate,
  mobileMenuOpen,
  query,
  showInvoiceModal,
  editingInvoiceNumber,
  showJournalModal,
  openCreateExternalModal,
  openCreateLedgerAccountModal,
  journalQuery,
  journalFormError,
  journalSaving,
  journalMode,
  editingBookNumber,
  journalForm,
  activeBankImportId,
  splitJournalDraft,
  emailInvoice,
  emailRecipient,
  connected,
  syncing,
  bankImportEntries,
  bankImportLoadError,
  bankImportLoading,
  toast,
  toastTimer,
  invoiceFormError,
  invoiceForm,
  customers,
  invoiceLinesWithTax,
  invoiceNetTotal,
  invoiceVatTotal,
  invoiceGrossTotal,
  todayLabel,
  invoices,
  purchaseInvoices,
  purchaseInvoicesLoadError,
  addPurchaseInvoice,
  transactions,
  rubrieken,
  ledgerAccounts,
  createLedgerAccount,
  updateLedgerAccount,
  removeLedgerAccount,
  salesAccounts,
  products,
  productsLoadError,
  openProductModal,
  openInvoiceExternalModal,
  openInvoiceAccountModal,
  openInvoiceProductModal,
  selectInvoiceProduct,
  saveProduct,
  removeProduct,
  externen,
  updateExternal,
  ledgerEntries,
  navItems,
  companyDetails,
  companyDetailsLoading,
  companyDetailsLoadError,
  updateCompanyDetails,
  accountRoleSettings,
  accountRoleSettingsLoading,
  accountRoleSettingsLoadError,
  updateAccountRoleSettings,
  money,
  shortDate,
  statusClass,
  accountForCode,
  externalsForAccount,
  partyName,
  filteredInvoices,
  openAmount,
  journalTotals,
  draftDebits,
  draftCredits,
  draftVatAmount,
  draftGrossAmount,
  accountTotals,
  customerCount,
  supplierCount,
  externalBalances,
  debtorOpenTotal,
  creditorOpenTotal,
  filteredLedgerRows,
  notify,
  openEmail,
  updateInvoiceEmail,
  sendInvoice,
  markPaid,
  addInvoiceLine,
  removeInvoiceLine,
  editInvoice,
  resetInvoiceForm,
  nextInvoiceNumber,
  addInvoice,
  addExternal,
  addJournalLine,
  removeJournalLine,
  onJournalAccountChange,
  onQuickAccountChange,
  editJournalEntry,
  removeJournalEntry,
  resetJournalForm,
  addJournalEntry,
  connectBank,
  syncBank,
  importBankXml,
  bookBankTransaction,
  downloadReport,
});
</script>

<template>
  <div class="app-shell bg-(--color-background) text-(--color-surface) min-h-screen">
    <aside
      class="sidebar w-62 border-slate-200/80bg-[var(--color-background)] fixed inset-y-0 left-0 z-30 flex flex-col border-r"
      :class="{ 'mobile-open': mobileMenuOpen }">
      <a
        class="brand flex items-center gap-3 px-6 pt-7"
        href="#"
        @click.prevent="navigate('Overzicht')">
        <span
          class="brand-mark text-(--color-surface) flex h-9 w-9 items-center justify-center rounded-xl bg-[#1f4539]">
          <Wallet :size="19" :stroke-width="1.8" />
        </span>
        <span class="text-[19px] font-semibold tracking-[-0.7px]"
          >HoudBoek<span class="text-(--color-surface)">.</span></span
        >
      </a>
      <button
        class="mobile-nav-toggle"
        :aria-expanded="mobileMenuOpen"
        aria-label="Navigatie openen"
        @click="mobileMenuOpen = !mobileMenuOpen">
        <X v-if="mobileMenuOpen" :size="18" /><Menu v-else :size="18" />
      </button>

      <button
        class="company-switch hover:bg-(--color-hover) mx-4 mt-8 flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-3 text-left">
        <span
          class="flex h-9 w-9 items-center justify-center rounded-lg bg-[#edf4ee] text-xs font-semibold text-[#456752]"
          >{{ companyInitials }}</span
        >
        <span class="min-w-0 flex-1">
          <span class="block truncate text-xl font-semibold"
            >{{ companyDetails.bedrijfsnaam || "Mijn boekhouding" }}</span
          >

        </span>
      </button>

      <div
        class="text-(--color-surface) px-6 pb-2 pt-8 text-xl font-semibold uppercase tracking-[1.4px]">
        Werkruimte
      </div>
      <nav class="space-y-1 px-3">
        <button
          v-for="item in navItems"
          :key="item.label"
          class="nav-item flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-lg transition"
          :class="
            activePage === item.label
              ? 'nav-active font-semibold'
              : 'text-(--color-surface) hover:bg-(--color-hover) hover:text-(--color-surface)'
          "
          @click="
            navigate(item.label);
            mobileMenuOpen = false;
          ">
          <component :is="item.icon" :size="24" :stroke-width="1.8" />
          <span class="flex-1">{{ item.label }}</span>
          <span
            v-if="item.count"
            class="text-(--color-surface) rounded-md bg-[#f1f3f1] px-1.5 py-0.5 text-xs"
            >{{ item.count }}</span
          >
        </button>
      </nav>

      <div
        class="text-(--color-surface) px-6 pb-2 pt-8 text-xl font-semibold uppercase tracking-[1.4px]">
        Beheer
      </div>
      <nav class="space-y-1 px-3">
        <button
          v-for="item in [
            { label: 'Instellingen', icon: Settings },
            { label: 'Hulp & support', icon: CircleHelp },
          ]"
          :key="item.label"
          class="nav-item text-(--color-surface) hover:text-(--color-surface) hover:bg-(--color-hover) flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-lg transition"
          @click="
            navigate(item.label);
            mobileMenuOpen = false;
          ">
          <component :is="item.icon" :size="17" :stroke-width="1.8" />
          <span>{{ item.label }}</span>
        </button>
      </nav>

      <div class="border-(--color-border) m-auto rounded-2xl border p-2">
        <div class="bg-(--color-background) rounded-xl p-4">
          <div
            class="mb-2 flex h-8 w-8 items-center justify-center rounded-lg bg-white text-[#53765b]">
            <Sparkles :size="16" />
          </div>
          <p class="text-xs font-semibold">Boekhouden, maar dan rustig.</p>
          <p class="text-(--color-surface) mt-1 text-xs leading-[1.55]">
            Alles op één plek. Zonder gedoe.
          </p>
          <button
            class="mt-3 text-xs font-semibold text-[#456752]"
            @click="notify('Je gebruikt de Houdboek demo.')">
            Ontdek Houdboek <ArrowRight :size="12" class="ml-1 inline" />
          </button>
        </div>
        <div class="mt-4 flex items-center gap-3 px-2">
          <span
            class="flex h-8 w-8 items-center justify-center rounded-full bg-[#ece7df] text-xs font-semibold text-[#665d52]"
            >JD</span
          >
          <span class="min-w-0 flex-1">
            <span class="block text-xs font-semibold">{{
              companyDetails.bedrijfsnaam || "Bedrijfsnaam"
            }}</span>
            <span class="text-(--color-surface) block text-xs"
              >j***@voorbeeld.nl</span
            >
          </span>
          <MoreHorizontal :size="17" class="text-(--color-surface)" />
        </div>
      </div>
    </aside>

    <main class="main-content pl-62 min-h-screen">
      <header
        class="topbar h-17 bg-(--color-background) sticky top-0 z-20 flex items-center justify-between border-b border-slate-200/80 px-9 backdrop-blur">
        <div class="text-(--color-surface) flex items-center gap-2 text-lg">
          <span>{{ companyDetails.bedrijfsnaam || "Bedrijfsnaam" }}</span
          ><ChevronRight :size="13" /><span
            class="text-(--color-surface) font-medium"
            >{{ activePage }}</span
          >
        </div>
        <div class="flex items-center gap-2">
          <button
            class="text-(--color-surface) bg-(--color-background) border-(--color-border) hover:bg-(--color-hover) hidden h-9 items-center gap-2 rounded-lg border px-3 text-xs font-medium sm:flex"
            @click="downloadReport">
            <Download :size="14" /> Exporteren
          </button>
          <button
            class="text-(--color-surface) border-(--color-border) bg-(--color-background) hover:bg-(--color-hover) relative flex h-9 w-9 items-center justify-center rounded-lg border"
            aria-label="Meldingen"
            @click="notify('Je bent helemaal bij.')">
            <Bell :size="16" />
            <span
              class="top-1.75 absolute right-2 h-1.5 w-1.5 rounded-full bg-[#d58861] ring-2 ring-white"></span>
          </button>
          <span
            class="ml-2 flex h-8 w-8 items-center justify-center rounded-full bg-[#ece7df] text-xs font-semibold text-[#665d52] sm:hidden"
            >JD</span
          >
        </div>
      </header>

      <div class="mx-auto px-9 pb-2 pt-2">
        <RouterView />
      </div>
    </main>

    <Transition name="toast">
      <div
        v-if="toast"
        class="toast-message text-(--color-surface) fixed bottom-5 right-5 z-50 flex max-w-[calc(100vw-40px)] items-center gap-2 rounded-xl bg-[#243d31] px-4 py-3 text-xs font-medium shadow-xl">
        <Check :size="15" class="shrink-0 text-[#b8d0b9]" />{{ toast
        }}<button
          class="text-(--color-surface)/60 hover:text-(--color-primary) hover:bg-(--color-hover) ml-2"
          aria-label="Sluiten"
          @click="toast = ''">
          <X :size="14" />
        </button>
      </div>
    </Transition>

    <CreateJournalModal />

    <InvoiceEmailModal />

    <CreateInvoiceModal />

    <CreateExternalModal
      :open="showCreateExternalModal"
      :initial-values="externalCreateInitialValues"
      @close="closeCreateExternalModal"
      @created="handleExternalCreated" />
    <CreateLedgerAccountModal
      :open="showCreateLedgerAccountModal"
      :initial-values="ledgerAccountCreateInitialValues"
      @close="closeCreateLedgerAccountModal"
      @created="handleLedgerAccountCreated" />
    <ProductDienstModal
      :open="showProductModal"
      :product="productModalItem"
      @close="closeProductModal"
      @saved="handleProductSaved" />
  </div>
</template>
