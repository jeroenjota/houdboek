<script setup>
import { computed, onMounted, onUnmounted, provide, reactive, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  ArrowLeft,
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
  X,
} from "@lucide/vue";
import CreateExternalModal from "./components/CreateExternalModal.vue";
import CreateInvoiceModal from "./components/CreateInvoiceModal.vue";
import CreateJournalModal from "./components/CreateJournalModal.vue";
import CreateLedgerAccountModal from "./components/CreateLedgerAccountModal.vue";
import InvoiceEmailModal from "./components/InvoiceEmailModal.vue";
import ProductDienstModal from "./components/ProductDienstModal.vue";
import {
  calculateBankJournalVat,
  calculateSplitJournalVat,
} from "./journalVat.js";
import {
  calculateInvoiceLineAmounts,
  matchesInvoicePosting,
} from "./invoiceAmounts.mjs";
import { nextInvoiceNumber as calculateNextInvoiceNumber } from "./invoiceNumber.mjs";
import { invoiceDueDate } from "./invoiceDueDate.mjs";
import { invoiceDisplayStatus } from "./invoiceStatus.mjs";
import { bankAccountForIban, normalizeIban } from "./bankTotals.mjs";
import { findBankCounterparty } from "./bankProcessing.mjs";
import { applyLedgerVatDefault } from "./ledgerVatDefault.mjs";
import { createVatQuarterClosingJournal } from "./overviewData.mjs";
import { isInFiscalYear, isListedInFiscalYear } from "./fiscalYear.mjs";
import {
  eligibleInvoiceAccounts,
  eligibleSalesAccounts,
} from "./salesAccounts.mjs";
import {
  maxEmailAttachmentBytes,
  maxEmailAttachments,
} from "./invoiceAttachments.mjs";
import {
  invoiceEmailMessage,
  invoiceReminderMessage,
  updateInvoiceAttachmentMessage,
} from "./invoiceEmail.mjs";
import { readBankXmlArchive } from "./bankArchive.mjs";

const route = useRoute();
const router = useRouter();
const transactionsReturnTarget = ref(null);
const activePage = computed(() => route.meta.label ?? "Overzicht");
const navigate = (label, preserveTransactionsReturn = false) => {
  if (!preserveTransactionsReturn) transactionsReturnTarget.value = null;
  const paths = {
    Overzicht: "/overzicht",
    Facturen: "/facturen",
    Items: "/producten-diensten",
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
const journalNavigationTarget = ref("");
const bankNavigationTarget = ref(null);
const invoiceNavigationTarget = ref(null);
const forcedJournalRowKey = ref("");
function navigateToJournalRow(key) {
  journalNavigationTarget.value = key;
  navigate("Transacties");
}
const journalFormError = ref("");
const journalSaving = ref(false);
const journalMode = ref("single");
const editingBookNumber = ref("");
const journalForm = ref({
  date: new Date().toISOString().slice(0, 10),
  bookNumber: "",
  bookCode: "",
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
    {
      account: "",
      debit: "",
      credit: "",
      vatRate: "0",
      amountIncludesVat: true,
    },
    {
      account: "",
      debit: "",
      credit: "",
      vatRate: "0",
      amountIncludesVat: true,
    },
  ],
});
const emailInvoice = ref(null);
const emailRecipient = ref("");
const emailSubject = ref("");
const emailMessage = ref("");
const emailAttachments = ref([]);
let emailAttachmentChanges = null;
const emailReminderAmount = ref(null);
const emailReminderLoading = ref(false);
let emailOpenVersion = 0;
const emailReconstructionConfirmed = ref(false);
const emailError = ref("");
const emailOutcomeUnknown = ref(false);
const emailSending = ref(false);
const bankImportEntries = ref([]);
const bankImportLoadError = ref("");
const bankImportLoading = ref(true);
const activeBankImportId = ref(null);
const editingBankImportId = ref(null);
const activeBankLedgerAccountCode = ref("");
const vatCloseSaving = ref(false);
const toast = ref("");
const toastTimer = ref();
const invoiceFormError = ref("");
const invoiceForm = ref({
  number: "",
  bookCode: "",
  customerId: "",
  email: "",
  date: new Date().toISOString().slice(0, 10),
  lines: [
    {
      description: "",
      account: "",
      quantity: "1",
      unit: "",
      amount: "",
      vatRate: "21",
      productId: "",
    },
  ],
});
const customers = computed(() =>
  externen.value.filter(
    (party) => party.relatietype === "klant" || party.relatietype === "beide",
  ),
);
const invoiceLinesWithTax = computed(() =>
  invoiceForm.value.lines.map(calculateInvoiceLineAmounts),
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
const startDataLoading = ref(true);
const startDataLoadError = ref("");
const platformCommissionRates = ref({});
const platformTourBookings = ref([]);
const platformTourBookingLoadError = ref("");
const purchaseInvoices = ref([]);
const purchaseInvoicesLoadError = ref("");
const purchaseInvoicesLoading = ref(true);
const transactions = ref([]);

const ledgerAccounts = reactive([]);
const rubrieken = ref([]);
const accountRoleSettings = ref({
  inputVatAccountId: "",
  outputVatAccountId: "",
  bankAccountId: "",
  fiscalYear: new Date().getFullYear(),
  fiscalYears: [],
  openingBalancesAvailable: false,
  invoiceStartNumber: 1,
  paymentTermDays: null,
  configured: false,
});
const accountRoleSettingsLoading = ref(true);
const accountRoleSettingsLoadError = ref("");
const fiscalYearSyncError = ref("");
let fiscalYearChangedElsewhere = false;
let checkingFiscalYear = false;
let updatingFiscalYearSettings = false;
let fiscalYearTimer;
const salesAccounts = computed(() => eligibleSalesAccounts(ledgerAccounts));
const customerLedgerAccount = computed(() =>
  ledgerAccounts.find((account) => account.externalType === "klant"),
);
const supplierLedgerAccount = computed(() =>
  ledgerAccounts.find((account) => account.externalType === "leverancier"),
);
const vatAccount = computed(() =>
  ledgerAccounts.find(
    (account) =>
      account.code === "BTWX" &&
      account.category === "BALANS" &&
      !account.externalRequired,
  ),
);
const invoiceAccounts = computed(() =>
  eligibleInvoiceAccounts(
    ledgerAccounts,
    customerLedgerAccount.value?.id,
    vatAccount.value?.id,
  ),
);
const externen = ref([]);
const externeBeginstanden = ref([]);
const ledgerEntries = ref([]);
const yearLedgerEntries = computed(() =>
  ledgerEntries.value.filter((entry) =>
    isInFiscalYear(entry.date, accountRoleSettings.value.fiscalYear),
  ),
);
const yearBankEntries = computed(() =>
  bankImportEntries.value.filter((entry) =>
    isInFiscalYear(entry.boekdatum, accountRoleSettings.value.fiscalYear),
  ),
);
const yearInvoices = computed(() =>
  invoices.value.filter((invoice) =>
    isListedInFiscalYear(invoice.dateIso, accountRoleSettings.value.fiscalYear, {
      open: !["Betaald", "Onbekend"].includes(invoice.status) && invoice.statusCode !== "cancelled",
      paymentDate: invoice.paymentDate,
    }),
  ),
);
const yearPurchaseInvoices = computed(() =>
  purchaseInvoices.value.filter((invoice) =>
    isListedInFiscalYear(invoice.factuurdatum, accountRoleSettings.value.fiscalYear, {
      open: !invoice.betaaldatum,
      paymentDate: invoice.betaaldatum,
    }),
  ),
);
const openingBalancesAvailable = computed(
  () =>
    !accountRoleSettingsLoading.value &&
    !accountRoleSettingsLoadError.value &&
    accountRoleSettings.value.openingBalancesAvailable === true,
);
let externalCreatedCallback = null;
let ledgerAccountCreatedCallback = null;

const navItems = [
  { label: "Overzicht", icon: LayoutDashboard },
  { label: "Facturen", icon: FileText },
  { label: "Bank", icon: Landmark },
  { label: "Transacties", icon: FilePlus2 },
  { label: "Grootboek", icon: BookOpen },
  { label: "Externen", icon: UsersRound },
  { label: "Items", icon: Package },
  { label: "Rapportages", icon: ArrowUpRight },
];
const money = (value) =>
  value == null || !Number.isFinite(Number(value))
    ? "—"
    : new Intl.NumberFormat("nl-NL", {
        style: "currency",
        currency: "EUR",
      }).format(value);
const roundMoney = (value) =>
  (Math.sign(value) * Math.round(Math.abs(value) * 100)) / 100;
const shortDate = (value) =>
  new Intl.DateTimeFormat("nl-NL", {
    day: "2-digit",
    month: "2-digit",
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
    (vatAmount !== 0 && !vatAccount.value)
  ) {
    return null;
  }

  const vatRates = [...new Set(lines.map((line) => Number(line.vatRate || 0)))];
  const postingLines = [
    {
      account: customerLedgerAccount.value.code,
      debit: Math.max(Number(invoice.amount || 0), 0),
      credit: Math.max(-Number(invoice.amount || 0), 0),
      externalId: invoice.customerId,
      description: `Verkoopfactuur ${invoice.number}`,
    },
    ...lines.map((line) => ({
      account: line.account,
      debit: Math.max(-Number(line.netAmount || 0), 0),
      credit: Math.max(Number(line.netAmount || 0), 0),
      vatRate: Number(line.vatRate || 0),
      vatAmount: Number(line.vatAmount || 0),
      externalId: accountForCode(line.account)?.externalRequired
        ? invoice.customerId
        : "",
      description: line.description,
    })),
  ];

  if (vatAmount !== 0) {
    postingLines.push({
      account: vatAccount.value.code,
      debit: Math.max(-vatAmount, 0),
      credit: Math.max(vatAmount, 0),
      externalId: "",
      description: `Btw verkoopfactuur ${invoice.number}`,
    });
  }

  return {
    number: `VF-${invoice.number}`,
    code: invoice.bookCode ?? null,
    date: invoice.dateIso,
    description: lines[0]?.description || `Verkoopfactuur ${invoice.number}`,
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
        (party) => party.relatietype === type || party.relatietype === "beide",
      )
    : [];
};
const partyName = (id) =>
  externen.value.find((party) => party.id === id)?.naam ?? "";
const partyCode = (id) =>
  externen.value.find((party) => party.id === id)?.code ?? "";
const filteredInvoices = computed(() => {
  const search = query.value.trim().toLowerCase();
  return yearInvoices.value.filter((invoice) =>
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
  yearLedgerEntries.value.reduce(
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
    vatAccount: vatAccount.value,
  }),
);
const draftDebits = computed(() =>
  journalMode.value === "single"
    ? draftGrossAmount.value
    : (editingBookNumber.value
        ? journalForm.value.lines
        : splitJournalDraft.value.lines
      ).reduce((sum, line) => sum + Number(line.debit || 0), 0),
);
const draftCredits = computed(() =>
  journalMode.value === "single"
    ? draftGrossAmount.value
    : (editingBookNumber.value
        ? journalForm.value.lines
        : splitJournalDraft.value.lines
      ).reduce((sum, line) => sum + Number(line.credit || 0), 0),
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
    const totals = yearLedgerEntries.value.reduce(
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
      balance: openingBalancesAvailable.value
        ? totals.debit - totals.credit + openingBalance
        : undefined,
    };
  }),
);
const customerCount = computed(
  () =>
    externen.value.filter(
      (party) => party.relatietype === "klant" || party.relatietype === "beide",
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
      const totals = yearLedgerEntries.value.reduce(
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
      const opening = Number(
        externeBeginstanden.value.find(
          (item) =>
            String(item.grootboekrekening_id) === String(account.id) &&
            String(item.externe_id) === String(party.id),
        )?.bedrag ?? 0,
      );
      const openingBalance =
        opening *
        (account.normalSide === (externalType === "klant" ? "debit" : "credit")
          ? 1
          : -1);
      return {
        ...party,
        key: `${party.id}-${account.code}`,
        accountCode: account.code,
        accountName: account.name,
        externalType,
        balance: openingBalancesAvailable.value
          ? openingBalance +
            (externalType === "klant"
              ? totals.debit - totals.credit
              : totals.credit - totals.debit)
          : undefined,
        hasEntries: totals.entries > 0 || opening !== 0,
      };
    });
  }),
);
const debtorOpenTotal = computed(() =>
  !openingBalancesAvailable.value
    ? undefined
    : externalBalances.value
        .filter((party) => party.externalType === "klant")
        .reduce((sum, party) => sum + Math.max(party.balance, 0), 0),
);
const creditorOpenTotal = computed(() =>
  !openingBalancesAvailable.value
    ? undefined
    : externalBalances.value
        .filter((party) => party.externalType === "leverancier")
        .reduce((sum, party) => sum + Math.max(party.balance, 0), 0),
);
function vatAmountsByLine(entry) {
  const amounts = new Map();
  if (
    purchaseInvoices.value.some(
      (invoice) => Number(invoice.journaalpost_id) === Number(entry.id),
    )
  ) {
    for (const [index, line] of entry.lines.entries()) {
      // Een creditnota staat credit en verlaagt de te vorderen btw.
      const amount = Number(line.debit) || -Number(line.credit);
      if (amount && Number(line.vatRate) > 0) {
        amounts.set(
          index,
          -Math.sign(amount) * Math.round(Math.abs(amount) * Number(line.vatRate)) / 100,
        );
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
      line.account === vatAccount.value?.code ||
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
  return yearLedgerEntries.value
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
          partyCode(line.externalId),
          line.description ?? "",
        ]),
      ]
        .join(" ")
        .toLowerCase();
      return searchText.includes(search);
    })
    .flatMap((entry) => {
      const vatAmounts = vatAmountsByLine(entry);
      const hasAutomaticVat = entry.lines.some(
        (line) =>
          line.account !== vatAccount.value?.code &&
          (Number(line.vatRate) > 0 || Number(line.vatAmount)),
      );
      const salesInvoice =
        entry.entryMode === "invoice"
          ? invoices.value.find(
              (invoice) =>
                !invoice.isReconstructed &&
                (invoice.number === entry.invoiceNumber ||
                  Number(invoice.journalEntryId) === Number(entry.id)),
            )
          : null;
      const purchaseInvoice = purchaseInvoices.value.find(
        (invoice) => Number(invoice.journaalpost_id) === Number(entry.id),
      );
      const invoiceSummaryAmount = salesInvoice
        ? Number(salesInvoice.amount)
        : purchaseInvoice
          ? Number(purchaseInvoice.totaal)
          : null;
      return entry.lines
        .map((line, index) => ({ line, index }))
        .filter(
          ({ line, index }) =>
            !hasAutomaticVat ||
            line.account !== vatAccount.value?.code ||
            `${entry.number}-${index}` === forcedJournalRowKey.value,
        )
        .map(({ line, index }, visibleIndex) => ({
          ...line,
          key: `${entry.number}-${index}`,
          isAutomaticVatLine:
            hasAutomaticVat && line.account === vatAccount.value?.code,
          lineIndex: visibleIndex,
          number: entry.number,
          code: entry.code ?? "",
          sequence: entry.sequence ?? null,
          date: entry.date,
          entryDescription: entry.description,
          description: line.description || entry.description,
          reference: entry.reference,
          invoiceSummaryAmount,
          vatRate: line.vatRate ?? entry.vatRate ?? 0,
          vatRateRelevant:
            line.vatAmount != null ||
            ((line.vatRate != null || entry.vatRate != null) &&
              accountForCode(line.account)?.category === "W&V"),
          vatAmount: vatAmounts.get(index) ?? null,
          bankTransactionId:
            bankImportEntries.value.find(
              (transaction) =>
                Number(transaction.journaalpost_id) === Number(entry.id),
            )?.id ?? null,
          reconstructedInvoiceNumber:
            invoices.value.find(
              (invoice) =>
                invoice.isReconstructed &&
                (Number(invoice.journalEntryId) === Number(entry.id) ||
                  (/^D\d+$/.test(entry.code ?? "") &&
                    invoice.number === entry.reference)),
            )?.number ?? "",
          purchaseInvoiceNumber:
            purchaseInvoices.value.find(
              (invoice) => Number(invoice.journaalpost_id) === Number(entry.id),
            )?.factuurnummer ?? "",
          purchaseInvoiceId:
            purchaseInvoices.value.find(
              (invoice) => Number(invoice.journaalpost_id) === Number(entry.id),
            )?.id ?? null,
          entryMode: purchaseInvoices.value.some(
            (invoice) => Number(invoice.journaalpost_id) === Number(entry.id),
          )
            ? "purchaseInvoice"
            : (entry.entryMode ?? ""),
          invoiceNumber: entry.invoiceNumber ?? "",
          accountName:
            ledgerAccounts.find((account) => account.code === line.account)
              ?.name ?? "Onbekende rekening",
          rekNr:
            ledgerAccounts.find((account) => account.code === line.account)
              ?.reknr ?? "Onbekend reknr",
          externalName: partyName(line.externalId),
          externalCode: partyCode(line.externalId),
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
      applyLedgerVatDefault(line, account);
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
  const product = products.value.find(
    (item) => String(item.id) === String(line.productId),
  );
  if (product) applyProduct(line, product);
  else selectInvoiceAccount(line);
}

function selectInvoiceAccount(line) {
  applyLedgerVatDefault(
    line,
    invoiceAccounts.value.find((account) => account.code === line.account),
  );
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
  products.value.sort((a, b) =>
    a.code.localeCompare(b.code, "nl-NL", { numeric: true }),
  );
  notify("Product of dienst opgeslagen.");
  return saved;
}

async function removeProduct(product) {
  await apiRequest(`/producten-diensten/${product.id}`, { method: "DELETE" });
  products.value = products.value.filter((item) => item.id !== product.id);
  notify("Product of dienst verwijderd.");
}

async function openEmail(invoice) {
  if (invoice.isPlatformBooking) {
    notify("Een interne platformboeking kan niet per e-mail worden verzonden.");
    return;
  }
  if (companyDetailsLoading.value) {
    notify("De bedrijfsgegevens worden nog geladen. Probeer het zo opnieuw.");
    return;
  }
  if (companyDetailsLoadError.value) {
    notify(
      `De bedrijfsgegevens konden niet worden geladen: ${companyDetailsLoadError.value}`,
    );
    return;
  }
  emailInvoice.value = invoice;
  emailRecipient.value = invoice.email ?? "";
  emailAttachments.value = [];
  emailAttachmentChanges = null;
  emailReminderAmount.value = null;
  emailReminderLoading.value = invoice.status === "Te laat";
  const version = ++emailOpenVersion;
  const company = companyDetails.value.bedrijfsnaam || "Bedrijfsnaam";
  const signature = companyDetails.value.contactpersoon?.trim() || company;
  emailSubject.value =
    `${invoice.status === "Te laat" ? "Herinnering factuur" : invoice.isReconstructed ? "Gereconstrueerde factuur" : "Factuur"} ${invoice.number} van ${company}`.replace(
      /[\r\n]/g,
      " ",
    );
  emailMessage.value = invoiceEmailMessage(invoice, signature);
  if (emailReminderLoading.value) emailMessage.value = "";

  emailReconstructionConfirmed.value = false;
  emailError.value = "";
  emailOutcomeUnknown.value = false;
  if (emailReminderLoading.value) {
    try {
      if (!Number.isSafeInteger(Number(invoice.id)) || Number(invoice.id) < 1) {
        throw new Error("Deze factuur is niet in de database opgeslagen.");
      }
      const settlement = await getInvoiceSettlements("verkoop", invoice.id);
      if (version !== emailOpenVersion || emailInvoice.value !== invoice)
        return;
      const amount = Number(settlement.openstaand);
      if (
        settlement.openstaand == null ||
        !Number.isSafeInteger(Math.round(amount * 100)) ||
        amount <= 0
      ) {
        throw new Error(
          "Er staat geen positief bedrag meer open voor deze factuur.",
        );
      }
      emailMessage.value = invoiceReminderMessage(invoice, {
        date: shortDate(invoice.dateIso),
        amount: money(amount),
        signature,
      });
      emailReminderAmount.value = amount;
    } catch (error) {
      if (version === emailOpenVersion && emailInvoice.value === invoice) {
        emailError.value = `Herinnering kon niet worden gemaakt: ${error.message}`;
      }
    } finally {
      if (version === emailOpenVersion && emailInvoice.value === invoice)
        emailReminderLoading.value = false;
    }
  }
}

function updateInvoiceEmail() {
  const customer = customers.value.find(
    (party) => party.id === invoiceForm.value.customerId,
  );
  invoiceForm.value.email = customer?.emailadres ?? "";
}

function addEmailAttachments(event) {
  const files = [...event.target.files];
  event.target.value = "";
  if (!files.length) return;
  const hadAttachments = emailAttachments.value.length > 0;
  const combined = [...emailAttachments.value, ...files];
  if (combined.length > maxEmailAttachments) {
    emailError.value = `Selecteer maximaal ${maxEmailAttachments} extra bijlagen.`;
  } else if (
    combined.reduce((sum, file) => sum + file.size, 0) > maxEmailAttachmentBytes
  ) {
    emailError.value = "De extra bijlagen mogen samen maximaal 25 MB zijn.";
  } else {
    emailAttachments.value = combined;
    updateEmailAttachmentText(hadAttachments);
    emailError.value = "";
  }
}

function removeEmailAttachment(index) {
  const hadAttachments = emailAttachments.value.length > 0;
  emailAttachments.value.splice(index, 1);
  updateEmailAttachmentText(hadAttachments);
}

function updateEmailAttachmentText(hadAttachments) {
  const hasAttachments = emailAttachments.value.length > 0;
  if (hadAttachments === hasAttachments || !emailInvoice.value) return;
  const result = updateInvoiceAttachmentMessage(
    emailMessage.value,
    emailInvoice.value,
    hasAttachments,
    emailAttachmentChanges,
  );
  emailMessage.value = result.message;
  emailAttachmentChanges = result.changes;
}

function attachmentData(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string" || !reader.result.includes(",")) {
        reject(new Error(`Bijlage ${file.name} kon niet worden gelezen.`));
        return;
      }
      resolve({
        naam: file.name,
        inhoud: reader.result.slice(reader.result.indexOf(",") + 1),
      });
    };
    reader.onerror = () =>
      reject(new Error(`Bijlage ${file.name} kon niet worden gelezen.`));
    reader.onabort = () =>
      reject(new Error(`Lezen van bijlage ${file.name} is afgebroken.`));
    reader.readAsDataURL(file);
  });
}

async function sendInvoice() {
  const invoice = emailInvoice.value;
  if (!invoice || emailSending.value || emailOutcomeUnknown.value) return;
  if (
    invoice.status === "Te laat" &&
    (emailReminderLoading.value || emailReminderAmount.value === null)
  )
    return;
  emailError.value = "";
  if (
    !emailRecipient.value.trim() ||
    !emailSubject.value.trim() ||
    !emailMessage.value.trim()
  ) {
    emailError.value = "Vul de ontvanger, het onderwerp en het bericht in.";
    return;
  }
  if (invoice.isReconstructed && !emailReconstructionConfirmed.value) {
    emailError.value =
      "Bevestig dat je een gereconstrueerd overzicht wilt verzenden.";
    return;
  }
  if (!Number.isSafeInteger(Number(invoice.id)) || Number(invoice.id) < 1) {
    emailError.value =
      "Deze factuur is niet in de database opgeslagen en kan niet worden verzonden.";
    return;
  }

  emailSending.value = true;
  const isReminder = invoice.status === "Te laat";
  let verzendingGestart = false;
  try {
    if (fiscalYearSyncError.value) throw new Error(fiscalYearSyncError.value);
    const bijlagen = [];
    for (const file of emailAttachments.value)
      bijlagen.push(await attachmentData(file));
    const pdfResponse = await fetch(`/api/facturen/${invoice.id}/mail-pdf`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bevestig_reconstructie: emailReconstructionConfirmed.value,
        herinnering: isReminder,
      }),
    });
    if (!pdfResponse.ok) {
      const body = await pdfResponse.json().catch(() => ({}));
      throw new Error(
        body.fout || "De factuur-PDF kon niet worden gedownload.",
      );
    }
    const pdfHash = pdfResponse.headers.get("X-Factuur-Pdf-Hash");
    const pdfDatum = pdfResponse.headers.get("X-Factuur-Pdf-Datum");
    const pdfNaam = pdfResponse.headers.get("X-Factuur-Pdf-Naam");
    const pdf = await pdfResponse.blob();
    if (
      !pdfHash ||
      !pdfDatum ||
      !pdfNaam ||
      !pdf.size ||
      pdf.type !== "application/pdf"
    ) {
      throw new Error(
        "De ontvangen factuur-PDF is ongeldig. De e-mail is niet verzonden.",
      );
    }
    const url = URL.createObjectURL(pdf);
    const link = document.createElement("a");
    link.href = url;
    link.download = pdfNaam;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    verzendingGestart = true;
    const result = await apiRequest(`/facturen/${invoice.id}/verzenden`, {
      method: "POST",
      body: JSON.stringify({
        ontvanger: emailRecipient.value.trim(),
        onderwerp: emailSubject.value.trim(),
        bericht: emailMessage.value,
        bevestig_reconstructie: emailReconstructionConfirmed.value,
        pdf_hash: pdfHash,
        pdf_datum: pdfDatum,
        bijlagen,
        ...(isReminder
          ? {
              herinnering: true,
              herinnering_openstaand_cent: Math.round(
                emailReminderAmount.value * 100,
              ),
            }
          : {}),
      }),
    });
    if (
      Number(result.id) !== Number(invoice.id) ||
      typeof result.status !== "string" ||
      result.ontvanger !== emailRecipient.value.trim()
    ) {
      const error = new Error(
        "De verzenduitkomst is onbekend. Controleer eerst of de e-mail is aangekomen voordat je opnieuw verzendt.",
      );
      error.verzenduitkomstOnzeker = true;
      throw error;
    }
    invoice.email = result.ontvanger;
    invoice.statusCode = result.status;
    invoice.status = invoiceDisplayStatus(invoice.statusCode, invoice.dueIso);
    notify(`De SMTP-server heeft factuur ${invoice.number} geaccepteerd.`);
    emailInvoice.value = null;
  } catch (error) {
    emailOutcomeUnknown.value =
      verzendingGestart &&
      (error.verzenduitkomstOnzeker === true || error instanceof TypeError);
    emailError.value =
      emailOutcomeUnknown.value && !error.verzenduitkomstOnzeker
        ? "De verbinding is verbroken. Controleer eerst of de e-mail is aangekomen voordat je opnieuw verzendt."
        : !verzendingGestart && error instanceof TypeError
          ? "De factuur-PDF kon niet worden gedownload. De e-mail is niet verzonden."
          : error.message;
  } finally {
    emailSending.value = false;
  }
}

function markPaid(invoice) {
  invoice.status = "Betaald";
  notify(`Factuur ${invoice.number} gemarkeerd als betaald.`);
}

function addInvoiceLine() {
  const account = salesAccounts.value[0] ?? invoiceAccounts.value[0];
  invoiceForm.value.lines.push({
    description: "",
    account: account?.code ?? "",
    productId: "",
    quantity: "1",
    unit: "",
    amount: "",
    vatRate: String(account?.defaultVatRate ?? 21),
  });
}

function removeInvoiceLine(index) {
  if (invoiceForm.value.lines.length > 1)
    invoiceForm.value.lines.splice(index, 1);
}

async function updateReconstructedInvoiceDetails(invoice, details) {
  await apiRequest(`/facturen/${invoice.id}/reconstructiegegevens`, {
    method: "PATCH",
    body: JSON.stringify(details),
  });
  invoice.email = details.ontvanger_email.trim();
  invoice.dueIso = details.vervaldatum;
  invoice.due = details.vervaldatum ? shortDate(details.vervaldatum) : "";
  invoice.status = invoiceDisplayStatus(invoice.statusCode, invoice.dueIso);
  for (const line of invoice.lines) {
    line.description = details.regels
      .find((item) => item.id === line.id)
      .omschrijving.trim();
  }
  invoice.description = invoice.lines[0]?.description ?? "";
  notify("Factuurgegevens opgeslagen.");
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
    bookCode: invoice.bookCode ?? "",
    customerId: invoice.customerId,
    email: invoice.email ?? "",
    date: invoice.dateIso,
    lines: invoice.lines.map((line) => ({
      description: line.description,
      account: line.account,
      productId: line.productId ?? "",
      quantity:
        invoice.isReconstructed && line.unitPrice == null
          ? ""
          : String(line.quantity ?? 1),
      unit: line.unit ?? "",
      amount: line.unitPrice == null ? "" : String(line.unitPrice),
      vatRate: line.vatRate == null ? "" : String(line.vatRate),
    })),
  };
  showInvoiceModal.value = true;
}

async function removeInvoice(invoiceNumber) {
  const invoice = invoices.value.find((item) => item.number === invoiceNumber);
  if (
    !invoice ||
    invoice.isReconstructed ||
    !Number.isSafeInteger(Number(invoice.id)) ||
    Number(invoice.id) < 1
  ) {
    notify("Deze factuur kan niet worden verwijderd.");
    return;
  }
  const confirmation = invoice.isPlatformBooking
    ? `Platformboeking ${invoice.number} en alle bijbehorende journaalposten verwijderen? Een gekoppelde geïmporteerde bankregel blijft bewaard en wordt opnieuw boekbaar.`
    : `Factuur ${invoice.number} en de bijbehorende journaalpost verwijderen?`;
  if (!window.confirm(confirmation)) return;
  try {
    await apiRequest(`/facturen/${invoice.id}`, { method: "DELETE" });
    invoices.value = invoices.value.filter((item) => item.id !== invoice.id);
    if (invoice.isPlatformBooking) {
      ledgerEntries.value = ledgerEntries.value.filter(
        (entry) => entry.reference !== invoice.number,
      );
      await loadBankImportEntries();
    } else {
      ledgerEntries.value = ledgerEntries.value.filter((entry) =>
        invoice.journalEntryId
          ? Number(entry.id) !== Number(invoice.journalEntryId)
          : entry.invoiceNumber !== invoice.number,
      );
    }
    notify(`Factuur ${invoice.number} verwijderd.`);
  } catch (error) {
    notify(`Factuur verwijderen mislukt: ${error.message}`);
  }
}

function resetInvoiceForm() {
  editingInvoiceNumber.value = "";
  const today = new Date().toISOString().slice(0, 10);
  const date = isInFiscalYear(today, accountRoleSettings.value.fiscalYear)
    ? today
    : "";
  invoiceFormError.value = "";
  const account = salesAccounts.value[0] ?? invoiceAccounts.value[0];
  invoiceForm.value = {
    number: "",
    bookCode: "",
    customerId: "",
    email: "",
    date,
    lines: [
      {
        description: "",
        account: account?.code ?? "",
        productId: "",
        quantity: "1",
        unit: "",
        amount: "",
        vatRate: String(account?.defaultVatRate ?? 21),
      },
    ],
  };
}

function nextInvoiceNumber(date = invoiceForm.value.date) {
  if (
    accountRoleSettingsLoading.value ||
    accountRoleSettingsLoadError.value ||
    purchaseInvoicesLoading.value ||
    purchaseInvoicesLoadError.value
  ) {
    return "";
  }
  try {
    return calculateNextInvoiceNumber(
      date,
      accountRoleSettings.value.invoiceStartNumber,
      [
        ...invoices.value.map((invoice) => invoice.number),
        ...ledgerEntries.value
          .filter(
            (entry) =>
              !purchaseInvoices.value.some(
                (invoice) =>
                  Number(invoice.journaalpost_id) === Number(entry.id),
              ),
          )
          .map((entry) => entry.reference),
      ],
    );
  } catch (error) {
    invoiceFormError.value = error.message;
    return "";
  }
}

async function addInvoice() {
  invoiceFormError.value = "";
  if (
    !editingInvoiceNumber.value &&
    (accountRoleSettingsLoading.value ||
      accountRoleSettingsLoadError.value ||
      purchaseInvoicesLoading.value ||
      purchaseInvoicesLoadError.value)
  ) {
    invoiceFormError.value =
      "De instellingen of inkoopfacturen zijn niet geladen. Controleer de gegevens en probeer opnieuw.";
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
      (line) =>
        !line.description.trim() ||
        !invoiceAccounts.value.some(
          (account) => account.code === line.account,
        ) ||
        !["0", "9", "21"].includes(String(line.vatRate)) ||
        !Number.isFinite(Number(line.quantity)) ||
        Number(line.quantity) <= 0 ||
        !Number.isFinite(Number(line.amount)) ||
        Number(line.amount) === 0 ||
        line.net === 0,
    )
  ) {
    invoiceFormError.value =
      "Vul voor elke factuurregel een omschrijving, tegenrekening en bedrag in.";
    return;
  }
  if (invoiceGrossTotal.value === 0) {
    invoiceFormError.value = "Het factuurtotaal mag niet nul zijn.";
    return;
  }
  if (invoiceForm.value.bookCode.trim().length > 3) {
    invoiceFormError.value = "De boekcode mag maximaal 3 tekens bevatten.";
    return;
  }
  const number = editingInvoice
    ? invoiceForm.value.number.trim()
    : nextInvoiceNumber();
  if (!number) {
    if (!invoiceFormError.value) {
      invoiceFormError.value = editingInvoice
        ? "Vul een factuurnummer in."
        : "Het volgende factuurnummer kon niet worden bepaald. Controleer de factuurdatum en boekingsinstellingen.";
    }
    return;
  }
  if (
    editingInvoice &&
    number !== editingInvoice.number &&
    (number.length > 27 || /[\s,;/|]/.test(number))
  ) {
    invoiceFormError.value =
      "Het factuurnummer mag maximaal 27 tekens bevatten, zonder spaties, komma's, puntkomma's, schuine strepen of verticale strepen.";
    return;
  }
  if (
    invoices.value.some(
      (invoice) =>
        invoice.number.toLocaleLowerCase("nl-NL") ===
          number.toLocaleLowerCase("nl-NL") && invoice !== editingInvoice,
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
  if (invoiceVatTotal.value !== 0 && !vatAccount.value) {
    invoiceFormError.value = "De actieve grootboekrekening BTWX ontbreekt.";
    return;
  }
  const postingNumber = `VF-${number}`;
  const postingIndex = ledgerEntries.value.findIndex((entry) =>
    editingInvoice?.journalEntryId
      ? Number(entry.id) === Number(editingInvoice.journalEntryId)
      : entry.number.toLowerCase() === postingNumber.toLowerCase(),
  );
  if (
    editingInvoice &&
    ((postingIndex < 0 && editingInvoice.isReconstructed) ||
      (postingIndex >= 0 &&
        !editingInvoice.isReconstructed &&
        ledgerEntries.value[postingIndex].invoiceNumber !==
          editingInvoice.number))
  ) {
    invoiceFormError.value =
      "De bijbehorende grootboekboeking ontbreekt of hoort bij een andere factuur.";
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
    invoiceVatTotal.value !== 0
      ? [
          {
            account: vatAccount.value.code,
            debit: Math.max(-invoiceVatTotal.value, 0),
            credit: Math.max(invoiceVatTotal.value, 0),
            externalId: "",
            description: `Btw verkoopfactuur ${number}`,
          },
        ]
      : [];
  const postingLines = [
    {
      account: customerLedgerAccount.value.code,
      debit: Math.max(invoiceGrossTotal.value, 0),
      credit: Math.max(-invoiceGrossTotal.value, 0),
      externalId: customer.id,
      description: `Verkoopfactuur ${number}`,
    },
    ...items.map((line) => ({
      account: line.account,
      debit: Math.max(-line.netAmount, 0),
      credit: Math.max(line.netAmount, 0),
      vatRate: line.vatRate,
      vatAmount: line.vatAmount,
      externalId: invoiceAccounts.value.find(
        (account) => account.code === line.account,
      )?.externalRequired
        ? customer.id
        : "",
      description: line.description,
    })),
    ...vatLines,
  ];
  let dueDateIso;
  if (
    editingInvoice &&
    editingInvoice.dateIso === invoiceForm.value.date &&
    editingInvoice.dueIso
  ) {
    dueDateIso = editingInvoice.dueIso;
  } else {
    if (
      accountRoleSettingsLoading.value ||
      accountRoleSettingsLoadError.value
    ) {
      invoiceFormError.value =
        "De boekingsinstellingen zijn niet geladen. Controleer de instellingen en probeer opnieuw.";
      return;
    }
    try {
      dueDateIso = invoiceDueDate(
        invoiceForm.value.date,
        accountRoleSettings.value.paymentTermDays,
      );
    } catch (error) {
      invoiceFormError.value = error.message;
      return;
    }
  }
  const invoicePayload = {
    factuurnummer: number,
    boekcode: invoiceForm.value.bookCode.trim() || null,
    klant_id: Number(customer.id),
    ontvanger_email: invoiceForm.value.email.trim(),
    factuurdatum: invoiceForm.value.date,
    vervaldatum: dueDateIso,
    status: editingInvoice?.statusCode ?? "draft",
    subtotaal: invoiceNetTotal.value,
    btw_totaal: invoiceVatTotal.value,
    totaal: invoiceGrossTotal.value,
    debiteurenrekening_id: Number(customerLedgerAccount.value.id),
    btw_rekening_id: vatAccount.value?.id ?? null,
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
    dueIso: dueDateIso,
    due: dueDateIso ? shortDate(dueDateIso) : "",
    amount: invoiceGrossTotal.value,
    bookCode: invoiceForm.value.bookCode.trim(),
    status: invoiceDisplayStatus(
      editingInvoice?.statusCode ?? "draft",
      dueDateIso,
    ),
    statusCode: editingInvoice?.statusCode ?? "draft",
    isReconstructed: editingInvoice?.isReconstructed ?? false,
    paymentDate: editingInvoice?.paymentDate ?? "",
  };
  const postingRecord = {
    number: editingInvoice?.isReconstructed
      ? ledgerEntries.value[postingIndex].number
      : postingNumber,
    code: invoiceForm.value.bookCode.trim() || null,
    sequence: editingInvoice?.isReconstructed
      ? ledgerEntries.value[postingIndex].sequence
      : undefined,
    date: invoiceForm.value.date,
    description: editingInvoice?.isReconstructed
      ? ledgerEntries.value[postingIndex].description
      : items[0]?.description || `Verkoopfactuur ${number}`,
    reference: number,
    vatRate: vatRates.length === 1 ? vatRates[0] : "Gemengd",
    amountIncludesVat: false,
    entryMode: "invoice",
    invoiceNumber: number,
    lines: postingLines,
  };
  if (editingInvoice) {
    const invoiceIndex = invoices.value.findIndex(
      (invoice) => invoice.number === editingInvoice.number,
    );
    if (invoiceIndex < 0) {
      invoiceFormError.value =
        "Deze factuur is niet meer beschikbaar. Sluit het venster en probeer opnieuw.";
      return;
    }
    if (
      !Number.isSafeInteger(Number(editingInvoice.id)) ||
      Number(editingInvoice.id) < 1
    ) {
      invoiceFormError.value =
        "Deze factuur heeft geen database-ID en kan niet worden bijgewerkt.";
      return;
    }
    try {
      const savedInvoice = await apiRequest(`/facturen/${editingInvoice.id}`, {
        method: "PATCH",
        body: JSON.stringify(invoicePayload),
      });
      invoiceRecord.journalEntryId = savedInvoice.journaalpost_id;
      postingRecord.id = savedInvoice.journaalpost_id;
      for (const [index, line] of items.entries())
        line.id = savedInvoice.regel_ids[index];
    } catch (error) {
      invoiceFormError.value = `Factuur kon niet worden opgeslagen: ${error.message}`;
      return;
    }
    invoices.value.splice(invoiceIndex, 1, invoiceRecord);
    if (postingIndex >= 0) {
      ledgerEntries.value.splice(postingIndex, 1, postingRecord);
    } else {
      ledgerEntries.value.push(postingRecord);
    }
  } else {
    if (Number.isInteger(Number(customer.id))) {
      try {
        const savedInvoice = await apiRequest("/facturen", {
          method: "POST",
          body: JSON.stringify(invoicePayload),
        });
        invoiceRecord.id = savedInvoice.id;
        invoiceRecord.journalEntryId = savedInvoice.journaalpost_id;
        postingRecord.id = savedInvoice.journaalpost_id;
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
  journalForm.value.lines.push({
    account: "",
    debit: "",
    credit: "",
    vatRate: "0",
    amountIncludesVat: true,
  });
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
  editingBankImportId.value = null;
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
    bookCode: entry.code ?? "",
    sequence: entry.sequence ?? "",
    description: entry.description,
    reference: entry.reference ?? "",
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
  editingBankImportId.value = null;
  activeBankLedgerAccountCode.value = "";
  journalMode.value = "single";
  editingBookNumber.value = "";
  const today = new Date().toISOString().slice(0, 10);
  journalForm.value = {
    date: isInFiscalYear(today, accountRoleSettings.value.fiscalYear)
      ? today
      : "",
    bookNumber: "",
    bookCode: "",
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
      {
        account: "",
        debit: "",
        credit: "",
        vatRate: "0",
        amountIncludesVat: true,
      },
      {
        account: "",
        debit: "",
        credit: "",
        vatRate: "0",
        amountIncludesVat: true,
      },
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
    if (rate > 0 && !vatAccount.value) {
      journalFormError.value = "De actieve grootboekrekening BTWX ontbreekt.";
      return;
    }
    if (
      rate > 0 &&
      [
        journalForm.value.debitAccount,
        journalForm.value.creditAccount,
      ].includes(vatAccount.value.code)
    ) {
      journalFormError.value =
        "Voer geen btw-rekening handmatig in als btw automatisch wordt berekend.";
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
              account: vatAccount.value.code,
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
              account: vatAccount.value.code,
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
      lines.every(
        (line, index) =>
          line.account === originalLines[index].account &&
          line.debit === Number(originalLines[index].debit) &&
          line.credit === Number(originalLines[index].credit) &&
          Number(line.vatRate ?? 0) ===
            Number(originalLines[index].vatRate ?? 0),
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
    code: journalForm.value.bookCode.trim() || null,
    date: journalForm.value.date,
    description: journalForm.value.description.trim(),
    reference: journalForm.value.reference.trim(),
    vatRate:
      journalMode.value === "split" && !editingBookNumber.value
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
  if (
    wasEditing &&
    (!Number.isSafeInteger(Number(updatedEntry.id)) ||
      Number(updatedEntry.id) < 1)
  ) {
    journalFormError.value =
      "Deze boeking heeft geen database-ID en kan niet worden bijgewerkt.";
    return;
  }
  journalSaving.value = true;
  try {
    const savedEntry = await apiRequest(
      wasEditing
        ? editingBankImportId.value === null
          ? `/journaalposten/${updatedEntry.id}`
          : `/banktransacties/${editingBankImportId.value}/journaalpost/${updatedEntry.id}`
        : "/journaalposten",
      {
        method: wasEditing ? "PATCH" : "POST",
        body: JSON.stringify({
          boekdatum: updatedEntry.date,
          boeknummer: updatedEntry.number,
          boekcode: updatedEntry.code,
          ...(wasEditing
            ? {
                regelnummer:
                  journalForm.value.sequence === ""
                    ? null
                    : Number(journalForm.value.sequence),
              }
            : {}),
          omschrijving: updatedEntry.description,
          referentie: updatedEntry.reference || null,
          regels: updatedEntry.lines.map((line) => ({
            rekeningcode: line.account,
            externe_id: line.externalId ? Number(line.externalId) : null,
            omschrijving: line.description || "",
            debet_bedrag: line.debit,
            credit_bedrag: line.credit,
            btw_percentage:
              journalMode.value === "single"
                ? updatedEntry.vatRate
                : (line.vatRate ?? (wasEditing ? null : updatedEntry.vatRate)),
            btw_bedrag:
              journalMode.value === "split" ? (line.vatAmount ?? null) : null,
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
    if (editingBankImportId.value !== null) {
      const linked = bankImportEntries.value.find(
        (entry) => Number(entry.id) === Number(editingBankImportId.value),
      );
      if (linked) linked.regelnummer = savedEntry.regelnummer;
    }
    if (wasEditing) {
      const currentIndex = ledgerEntries.value.findIndex(
        (entry) => entry.id === updatedEntry.id,
      );
      if (currentIndex >= 0)
        ledgerEntries.value.splice(currentIndex, 1, updatedEntry);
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
          savedEntry.tegenpartij_externe_id ??
          bankTransaction.tegenpartij_externe_id;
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

async function closeVatQuarter(report) {
  if (vatCloseSaving.value) return;
  vatCloseSaving.value = true;
  try {
    const closing = createVatQuarterClosingJournal(report);
    if (
      ledgerEntries.value.some(
        (entry) => entry.number.toLowerCase() === closing.number.toLowerCase(),
      )
    ) {
      throw new Error(`${report.quarterLabel} is al afgesloten.`);
    }
    const saved = await apiRequest("/journaalposten", {
      method: "POST",
      body: JSON.stringify({
        boekdatum: closing.date,
        boeknummer: closing.number,
        boekcode: null,
        omschrijving: closing.description,
        referentie: closing.reference,
        regels: closing.lines.map((line) => ({
          rekeningcode: line.account,
          externe_id: null,
          omschrijving: line.description,
          debet_bedrag: line.debit,
          credit_bedrag: line.credit,
          btw_percentage: line.vatRate,
          btw_bedrag: null,
        })),
      }),
    });
    ledgerEntries.value.unshift({
      id: saved.id,
      number: saved.boeknummer ?? closing.number,
      code: saved.boekcode ?? null,
      sequence: saved.regelnummer ?? null,
      date: closing.date,
      description: closing.description,
      reference: closing.reference,
      vatRate: 0,
      amountIncludesVat: false,
      entryMode: "journal",
      lines: closing.lines.map((line) => ({
        ...line,
        externalId: "",
        vatAmount: null,
      })),
    });
    const rounding = Math.abs(report.vatSettlementDifferenceCents);
    notify(
      rounding
        ? `Btw-afsluiting ${report.quarterLabel} geboekt; ${money(rounding / 100)} afrondingsverschil op VSCH.`
        : `Btw-afsluiting ${report.quarterLabel} geboekt.`,
    );
  } catch (error) {
    notify(`Btw-afsluiting mislukt: ${error.message}`);
  } finally {
    vatCloseSaving.value = false;
  }
}

const filedVatReturns = ref(null);
const filedVatReturnsError = ref("");

async function loadFiledVatReturns() {
  try {
    filedVatReturns.value = (await apiRequest("/btw-aangiften")).ingediend;
    filedVatReturnsError.value = "";
  } catch (error) {
    filedVatReturns.value = null;
    filedVatReturnsError.value = error.message;
  }
}

async function markVatReturnFiled(report) {
  if (vatCloseSaving.value) return;
  vatCloseSaving.value = true;
  try {
    await apiRequest("/btw-aangiften", {
      method: "POST",
      body: JSON.stringify({ boeknummer: report.closingBookNumber }),
    });
    await loadFiledVatReturns();
    notify(`Aangifte ${report.quarterLabel} als ingediend gemarkeerd.`);
  } catch (error) {
    notify(`Markeren mislukt: ${error.message}`);
  } finally {
    vatCloseSaving.value = false;
  }
}

async function reopenVatQuarter(report) {
  if (vatCloseSaving.value) return;
  vatCloseSaving.value = true;
  try {
    await apiRequest(`/btw-afsluitingen/${report.closingBookNumber}`, { method: "DELETE" });
    ledgerEntries.value = ledgerEntries.value.filter(
      (entry) => entry.number !== report.closingBookNumber,
    );
    notify(`Btw-afsluiting ${report.quarterLabel} is ongedaan gemaakt.`);
  } catch (error) {
    notify(`Ongedaan maken mislukt: ${error.message}`);
  } finally {
    vatCloseSaving.value = false;
  }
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

async function linkBankCounterparty(transaction, external) {
  try {
    await apiRequest(`/banktransacties/${transaction.id}/tegenrekening`, {
      method: "PATCH",
      body: JSON.stringify({ externe_id: external.id }),
    });
    transaction.tegenpartij_externe_id = external.id;
    transaction.tegenpartij_externe_naam = external.naam;
    external.rekeningnummer ||= transaction.tegenpartij_rekeningnummer;
    notify(`Tegenpartij ${external.naam} is aan de bankregel gekoppeld.`);
  } catch (error) {
    notify(
      `Externe aangemaakt, maar koppelen aan de bankregel mislukt: ${error.message}`,
    );
  }
}

function syncBankPaymentJournalLines(transaction, saved) {
  if (!Array.isArray(saved.journaalpost_regels)) return;
  const entry = ledgerEntries.value.find(
    (item) => Number(item.id) === Number(transaction.journaalpost_id),
  );
  if (!entry) {
    notify(
      "De betaling is verwerkt, maar de bankjournaalpost ontbreekt in het scherm. Vernieuw de pagina om de boeking bij te werken.",
    );
    return;
  }
  entry.lines = saved.journaalpost_regels.map((line) => ({
    account: line.rekeningcode,
    debit: Number(line.debet_bedrag),
    credit: Number(line.credit_bedrag),
    externalId: line.externe_id || "",
    description: line.omschrijving || "",
    vatRate: line.btw_percentage == null ? null : Number(line.btw_percentage),
    vatAmount: line.btw_bedrag == null ? null : Number(line.btw_bedrag),
  }));
}

async function confirmBankInvoicePayment(
  transaction,
  suggestion,
  throwOnError = false,
) {
  try {
    const saved = await apiRequest(
      `/banktransacties/${transaction.id}/factuurbetaling`,
      {
        method: "POST",
        body: JSON.stringify({
          type: suggestion.type,
          invoice_id: suggestion.invoiceId,
          manual: suggestion.manual === true,
        }),
      },
    );
    syncBankPaymentJournalLines(transaction, saved);
    transaction.verkoopfactuur_id = saved.factuur_id;
    transaction.inkoopfactuur_id = saved.inkoopfactuur_id;
    if (suggestion.type === "verkoop") {
      const invoice = invoices.value.find(
        (item) => String(item.id) === String(saved.factuur_id),
      );
      if (invoice) {
        invoice.statusCode = "paid";
        invoice.status = "Betaald";
        invoice.paymentDate = saved.betaaldatum;
      }
    } else {
      const invoice = purchaseInvoices.value.find(
        (item) => String(item.id) === String(saved.inkoopfactuur_id),
      );
      if (invoice) invoice.betaaldatum = saved.betaaldatum;
    }
    const differenceNotice = saved.payment_difference
      ? ` Verschil ${money(saved.payment_difference.amount)} geboekt op ${saved.payment_difference.account_code}.`
      : "";
    notify(
      `${suggestion.type === "verkoop" ? "Verkoop" : "Inkoop"}factuur ${saved.factuurnummer} als betaald gekoppeld.${differenceNotice}`,
    );
    return true;
  } catch (error) {
    if (throwOnError) throw error;
    notify(`Betaling bevestigen mislukt: ${error.message}`);
    return false;
  }
}

async function unlinkBankInvoicePayment(transaction) {
  try {
    const saved = await apiRequest(
      `/banktransacties/${transaction.id}/factuurbetaling`,
      { method: "DELETE" },
    );
    syncBankPaymentJournalLines(transaction, saved);
    if (saved.type === "verkoop") {
      const invoice = invoices.value.find(
        (item) => String(item.id) === String(saved.factuur_id),
      );
      if (invoice) {
        invoice.statusCode = saved.status;
        invoice.status = invoiceDisplayStatus(saved.status, invoice.dueIso);
        invoice.paymentDate = "";
      }
    } else {
      const invoice = purchaseInvoices.value.find(
        (item) => String(item.id) === String(saved.inkoopfactuur_id),
      );
      if (invoice) invoice.betaaldatum = null;
    }
    transaction.verkoopfactuur_id = null;
    transaction.inkoopfactuur_id = null;
    const differenceNotice = saved.payment_difference
      ? ` Het verschil van ${money(saved.payment_difference.amount)} is teruggedraaid.`
      : "";
    notify(
      `De betaling van factuur ${saved.factuurnummer} is ontkoppeld.${differenceNotice}`,
    );
  } catch (error) {
    notify(`Betaling ontkoppelen mislukt: ${error.message}`);
  }
}

async function confirmBankInvoiceAllocation(
  transaction,
  invoiceIds,
  writeOffDifference,
) {
  try {
    const saved = await apiRequest(
      `/banktransacties/${transaction.id}/factuurverdeling`,
      {
        method: "POST",
        body: JSON.stringify({
          factuur_ids: invoiceIds,
          verschil_afboeken: writeOffDifference,
        }),
      },
    );
    syncBankPaymentJournalLines(transaction, saved);
    for (const item of saved.facturen) {
      const invoice = invoices.value.find(
        (entry) => String(entry.id) === String(item.id),
      );
      if (invoice) {
        invoice.statusCode = "paid";
        invoice.status = "Betaald";
        invoice.paymentDate = String(saved.betaaldatum).slice(0, 10);
      }
    }
    await loadBankImportEntries();
    notify(
      bankImportLoadError.value
        ? "Betalingen gekoppeld, maar de bankregels konden niet worden vernieuwd."
        : `${saved.facturen.length} factuur(en) als betaald gekoppeld.`,
    );
    return true;
  } catch (error) {
    notify(`Betaling verdelen mislukt: ${error.message}`);
    return false;
  }
}

async function unlinkBankInvoiceAllocation(transaction) {
  try {
    const saved = await apiRequest(
      `/banktransacties/${transaction.id}/factuurverdeling`,
      {
        method: "DELETE",
      },
    );
    syncBankPaymentJournalLines(transaction, saved);
    for (const item of saved.facturen) {
      const invoice = invoices.value.find(
        (entry) => String(entry.id) === String(item.id),
      );
      if (invoice) {
        invoice.statusCode = item.status;
        invoice.status = invoiceDisplayStatus(item.status, invoice.dueIso);
        invoice.paymentDate = "";
      }
    }
    await loadBankImportEntries();
    notify(
      bankImportLoadError.value
        ? "Betalingen ontkoppeld, maar de bankregels konden niet worden vernieuwd."
        : "De factuurbetalingen zijn ontkoppeld.",
    );
  } catch (error) {
    notify(`Betalingen ontkoppelen mislukt: ${error.message}`);
  }
}

function parseBankXml(xml) {
  const document = new DOMParser().parseFromString(xml, "application/xml");
  if (document.querySelector("parsererror")) {
    throw new Error("Het bestand bevat geen geldige XML.");
  }

  const root = document.documentElement;
  if (
    root.localName !== "Document" ||
    !root.namespaceURI?.match(/^urn:iso:std:iso:20022:tech:xsd:camt\.053\./)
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
        textAt(transactionDetails, "RltdPties", partyType, "Nm") || "";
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
        throw new Error(
          "Een transactie mist een geldig bedrag, datum of richting.",
        );
      }
      if (amountElement.getAttribute("Ccy") !== "EUR") {
        throw new Error(
          "Alleen transacties in euro (EUR) kunnen worden ingelezen.",
        );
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

  return importedTransactions;
}

async function saveBankTransactions(importedTransactions) {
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

async function importBankXml(xml) {
  return saveBankTransactions(parseBankXml(xml));
}

async function importBankZip(file) {
  const xmlFiles = readBankXmlArchive(new Uint8Array(await file.arrayBuffer()));
  return saveBankTransactions(xmlFiles.flatMap(parseBankXml));
}

function buildBankProcessingLines(transaction, draft, bankAccountCode) {
  return calculateBankJournalVat({
    transaction,
    lines: draft.lines,
    bankAccountCode,
    accountForCode,
    vatAccount: vatAccount.value,
    invoice: draft.invoice,
  });
}

async function saveBankProcessingRow(transaction, draft, bankAccountCode) {
  const { lines, error } = buildBankProcessingLines(
    transaction,
    draft,
    bankAccountCode,
  );
  if (error) throw new Error(error);
  let number = `BNK-${transaction.id}`;
  let suffix = 1;
  while (
    ledgerEntries.value.some(
      (entry) => entry.number.toLowerCase() === number.toLowerCase(),
    )
  ) {
    number = `BNK-${transaction.id}-${suffix++}`;
  }
  const saved = await apiRequest("/journaalposten", {
    method: "POST",
    body: JSON.stringify({
      boekdatum: transaction.boekdatum.slice(0, 10),
      boeknummer: number,
      omschrijving: draft.description.trim(),
      referentie: draft.reference.trim() || null,
      banktransactie_id: transaction.id,
      bank_rekeningcode: bankAccountCode,
      regels: lines.map((line) => ({
        rekeningcode: line.account,
        externe_id: line.externalId ? Number(line.externalId) : null,
        omschrijving: line.description,
        debet_bedrag: line.debit,
        credit_bedrag: line.credit,
        btw_percentage: line.vatRate,
        btw_bedrag: line.vatAmount ?? null,
      })),
    }),
  });
  ledgerEntries.value.unshift({
    id: saved.id,
    number,
    code: saved.boekcode,
    sequence: saved.regelnummer,
    date: transaction.boekdatum.slice(0, 10),
    description: draft.description.trim(),
    reference: draft.reference.trim(),
    vatRate: 0,
    amountIncludesVat: true,
    entryMode: "journal",
    lines,
  });
  const postingExternalIds = [
    ...new Set(lines.map((line) => String(line.externalId)).filter(Boolean)),
  ];
  const externalId =
    saved.tegenpartij_externe_id ??
    transaction.tegenpartij_externe_id ??
    (postingExternalIds.length === 1 ? postingExternalIds[0] : null);
  Object.assign(transaction, {
    status: "geboekt",
    journaalpost_id: saved.id,
    grootboekrekening_code: bankAccountCode,
    boekcode: saved.boekcode,
    regelnummer: saved.regelnummer,
    tegenpartij_externe_id: externalId,
    tegenpartij_externe_naam:
      externen.value.find((party) => String(party.id) === String(externalId))
        ?.naam ?? null,
  });
  if (draft.invoice) {
    try {
      await confirmBankInvoicePayment(transaction, draft.invoice, true);
    } catch (error) {
      throw new Error(
        `De bankregel is geboekt, maar het koppelen van de factuur kon niet worden bevestigd: ${error.message} Controleer de bankregel voordat je opnieuw koppelt.`,
      );
    }
  }
}

function bookBankTransaction(transaction) {
  const bankAccount = bankAccountForIban(
    transaction.rekening_iban,
    ledgerAccounts,
    accountRoleSettings.value.bankAccountId,
  );
  if (!bankAccount) {
    notify("Stel eerst de standaard bankrekening in bij Instellingen.");
    return;
  }
  const bankAccountCode = bankAccount.code;
  const matchedExternal = findBankCounterparty(transaction, externen.value);

  resetJournalForm();
  const baseBookNumber = `BNK-${transaction.id}`;
  let bookNumber = baseBookNumber;
  let suffix = 1;
  while (
    ledgerEntries.value.some(
      (entry) => entry.number.toLowerCase() === bookNumber.toLowerCase(),
    )
  ) {
    bookNumber = `${baseBookNumber}-${suffix}`;
    suffix += 1;
  }

  activeBankImportId.value = Number(transaction.id);
  activeBankLedgerAccountCode.value = bankAccountCode;
  journalForm.value.date = transaction.boekdatum.slice(0, 10);
  journalForm.value.bookNumber = bookNumber;
  journalForm.value.description = [
    transaction.tegenpartij,
    transaction.omschrijving,
  ]
    .filter(Boolean)
    .join(" — ");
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

function navigateToBankTransaction(id, rowKey = "") {
  transactionsReturnTarget.value = { destination: "Bank", rowKey };
  bankNavigationTarget.value = id;
  navigate("Bank", true);
}

function navigateToInvoice(number, type = "verkoop", id = null, rowKey = "") {
  transactionsReturnTarget.value = { destination: "Facturen", rowKey };
  invoiceNavigationTarget.value = { number, type, id };
  navigate("Facturen", true);
}

function returnToTransactions(destination) {
  const target = transactionsReturnTarget.value;
  if (target?.destination !== destination) return;
  if (destination === "Facturen" && showInvoiceModal.value) {
    showInvoiceModal.value = false;
    resetInvoiceForm();
  }
  if (destination === "Bank" && showJournalModal.value) {
    showJournalModal.value = false;
    resetJournalForm();
  }
  transactionsReturnTarget.value = null;
  journalNavigationTarget.value = target.rowKey ?? "";
  navigate("Transacties");
}

function editBankTransaction(transaction) {
  const entry = ledgerEntries.value.find(
    (item) => Number(item.id) === Number(transaction.journaalpost_id),
  );
  if (!entry) {
    notify("De gekoppelde journaalpost is niet beschikbaar.");
    return;
  }
  editJournalEntry(entry.number);
  editingBankImportId.value = transaction.id;
}

async function removeBankPosting(transaction) {
  if (
    !window.confirm(
      "De boeking verwijderen? De geïmporteerde bankregel blijft bewaard en kan opnieuw worden geboekt.",
    )
  )
    return;
  try {
    await apiRequest(
      `/banktransacties/${transaction.id}/journaalpost/${transaction.journaalpost_id}`,
      { method: "DELETE" },
    );
    const index = ledgerEntries.value.findIndex(
      (entry) => Number(entry.id) === Number(transaction.journaalpost_id),
    );
    if (index >= 0) ledgerEntries.value.splice(index, 1);
    await loadBankImportEntries();
    notify("De bankboeking is verwijderd; de bankregel is behouden.");
  } catch (error) {
    notify(`Bankboeking verwijderen mislukt: ${error.message}`);
  }
}

async function removeBankTransaction(transaction) {
  await apiRequest(`/banktransacties/${transaction.id}`, { method: "DELETE" });
  bankImportEntries.value = bankImportEntries.value.filter(
    (entry) => Number(entry.id) !== Number(transaction.id),
  );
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
  const isMutation = options.method && options.method !== "GET";
  if (isMutation && fiscalYearSyncError.value) {
    throw new Error(fiscalYearSyncError.value);
  }
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(isMutation &&
      !accountRoleSettingsLoading.value &&
      !accountRoleSettingsLoadError.value
        ? { "X-Actief-Boekjaar": String(accountRoleSettings.value.fiscalYear) }
        : {}),
      ...options.headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  if (
    body.fout ===
    "Het actieve boekjaar is op een ander apparaat gewijzigd. Vernieuw de pagina."
  ) {
    fiscalYearChangedElsewhere = true;
    fiscalYearSyncError.value = body.fout;
  }
  if (!response.ok) {
    const error = new Error(body.fout || "API-verzoek mislukt.");
    error.verzenduitkomstOnzeker =
      body.verzenduitkomst_onzeker === true ||
      (path.endsWith("/verzenden") &&
        response.status >= 500 &&
        body.verzenduitkomst_onzeker !== false);
    throw error;
  }
  return body;
}

async function checkFiscalYear() {
  if (
    checkingFiscalYear ||
    updatingFiscalYearSettings ||
    fiscalYearChangedElsewhere ||
    accountRoleSettingsLoading.value ||
    accountRoleSettingsLoadError.value
  )
    return;
  checkingFiscalYear = true;
  const expectedYear = accountRoleSettings.value.fiscalYear;
  try {
    const saved = await apiRequest("/boekhoudinstellingen");
    if (
      updatingFiscalYearSettings ||
      expectedYear !== accountRoleSettings.value.fiscalYear
    )
      return;
    if (saved.fiscalYear !== expectedYear) {
      fiscalYearChangedElsewhere = true;
      fiscalYearSyncError.value =
        "Het actieve boekjaar is op een ander apparaat gewijzigd. Vernieuw de pagina.";
    } else {
      fiscalYearSyncError.value = "";
    }
  } catch (error) {
    fiscalYearSyncError.value = `Het actieve boekjaar kan niet worden gecontroleerd: ${error.message}`;
  } finally {
    checkingFiscalYear = false;
  }
}

function checkVisibleFiscalYear() {
  if (document.visibilityState === "visible") void checkFiscalYear();
}

function reloadApp() {
  window.location.reload();
}

async function loadPlatformTourData() {
  try {
    const data = await apiRequest("/platformtourboekingen");
    platformCommissionRates.value = Object.fromEntries(
      data.commissies.map((rate) => [
        String(rate.externe_id),
        Number(rate.commissie_percentage),
      ]),
    );
    platformTourBookings.value = data.boekingen;
    for (const invoice of invoices.value) {
      const booking = data.boekingen.find(
        (item) => Number(item.factuur_id) === Number(invoice.id),
      );
      invoice.isPlatformBooking = Boolean(booking);
      invoice.platformBooking = booking ?? null;
    }
    platformTourBookingLoadError.value = "";
    return data;
  } catch (error) {
    platformTourBookingLoadError.value = error.message;
    throw error;
  }
}

function mapPlatformPosting(posting) {
  const lines = posting.lines.map((line) => ({
    account: line.accountCode,
    debit: Number(line.debit),
    credit: Number(line.credit),
    externalId: line.externalId ?? "",
    description: line.description ?? "",
    vatRate: line.vatRate ?? null,
    vatAmount: line.vatAmount ?? null,
  }));
  return {
    id: posting.id,
    number: posting.number,
    code: posting.code ?? null,
    sequence: posting.sequence ?? null,
    date: posting.date,
    description: posting.description,
    reference: posting.reference,
    vatRate: lines.find((line) => line.vatRate != null)?.vatRate ?? 0,
    amountIncludesVat: false,
    entryMode: posting.entryMode,
    invoiceNumber: posting.entryMode === "invoice" ? posting.reference : "",
    lines,
  };
}

async function createPlatformTourBooking(booking) {
  const saved = await apiRequest("/platformtourboekingen", {
    method: "POST",
    body: JSON.stringify(booking),
  });
  const savedInvoice = saved.invoice;
  const lines = savedInvoice.regels.map((line) => ({
    id: line.id,
    description: line.omschrijving,
    account: line.rekeningcode,
    netAmount: Number(line.netto_bedrag),
    productId: "",
    quantity: Number(line.aantal),
    unit: line.eenheid,
    unitPrice: Number(line.stukprijs),
    vatRate: Number(line.btw_percentage),
    vatAmount: Number(line.btw_bedrag),
    total: Number(line.vermeld_bedrag),
  }));
  const invoice = {
    id: savedInvoice.id,
    number: savedInvoice.factuurnummer,
    customer: savedInvoice.klant_naam,
    customerId: savedInvoice.klant_id,
    email: savedInvoice.ontvanger_email,
    initials: savedInvoice.klant_naam
      .split(/\s+/)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase(),
    color: "green",
    description: lines[0]?.description ?? "",
    lines,
    dateIso: savedInvoice.factuurdatum,
    date: shortDate(savedInvoice.factuurdatum),
    dueIso: savedInvoice.vervaldatum,
    due: savedInvoice.vervaldatum ? shortDate(savedInvoice.vervaldatum) : "",
    amount: Number(savedInvoice.totaal),
    status: "Openstaand",
    statusCode: "open",
    isReconstructed: false,
    isPlatformBooking: true,
    platformBooking: {
      commissie_percentage: savedInvoice.commissie_percentage,
      tourprijs: savedInvoice.tourprijs,
      marge_inclusief_btw: saved.marge.bruto_inclusief_btw,
      marge_journaalpost_id: saved.marge.journaalpost_id,
    },
    journalEntryId: savedInvoice.journaalpost_id,
    paymentDate: "",
  };
  invoices.value.unshift(invoice);
  ledgerEntries.value.unshift(...saved.postings.map(mapPlatformPosting));
  const createdBooking = {
    factuur_id: savedInvoice.id,
    factuurnummer: savedInvoice.factuurnummer,
    commissie_percentage: savedInvoice.commissie_percentage,
    tourprijs: savedInvoice.tourprijs,
    marge_inclusief_btw: saved.marge.bruto_inclusief_btw,
    omzet_rekening_id: booking.omzet_rekening_id,
    marge_journaalpost_id: saved.marge_journaalpost_id,
  };
  platformTourBookings.value.push(createdBooking);
  invoice.platformBooking = createdBooking;
  if (booking.bewaar_commissie_standaard) {
    platformCommissionRates.value[String(savedInvoice.klant_id)] = Number(
      savedInvoice.commissie_percentage,
    );
  }
  if (saved.banktransactie_ids.length) await loadBankImportEntries();
  notify(
    `Platformboeking ${invoice.number} opgeslagen. Omzet ${money(saved.marge.omzet_exclusief_btw)} en btw ${money(saved.marge.btw)} geboekt.`,
  );
  return invoice;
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
  const isOutputVatAccount = /AF TE DRAGEN|VERSCHULDIG|TE BETALEN/.test(name);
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
    defaultVatRate: account.standaard_btw_percentage ?? null,
    vatAccountType,
    vatDirection,
  };
  return mappedAccount;
}

function suggestedAccountRoleSettings() {
  const vatAccount = ledgerAccounts.find(
    (account) =>
      account.code === "BTWX" &&
      account.category === "BALANS" &&
      !account.externalRequired,
  );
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
      (account) => account.code === "BANK" && account.category === "BALANS",
    );
  return {
    inputVatAccountId: String(vatAccount?.id ?? ""),
    outputVatAccountId: String(vatAccount?.id ?? ""),
    bankAccountId: String(bankAccount?.id ?? ""),
    fiscalYear: new Date().getFullYear(),
    fiscalYears: [],
    openingBalancesAvailable: false,
    invoiceStartNumber: 1,
    paymentTermDays: null,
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
    throw new Error(
      `Er bestaat geen rubriek voor RekNr dat begint met ${reknr[0]}.`,
    );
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
      standaard_btw_percentage: account.defaultVatRate,
    }),
  });
  const createdAccount = mapLedgerAccount(saved);
  ledgerAccounts.push(createdAccount);
  notify("Grootboekrekening toegevoegd.");
  return createdAccount;
}

async function updateLedgerAccount(account) {
  const currentAccount = ledgerAccounts.find((item) => item.id === account.id);
  if (!currentAccount)
    throw new Error("Grootboekrekening niet meer beschikbaar.");
  const previousCode = currentAccount.code;
  const reknr = account.reknr.trim();
  if (!/^\d{1,8}$/.test(reknr)) {
    throw new Error("RekNr moet uit 1 tot 8 cijfers bestaan.");
  }
  const rubriek = Number(reknr[0]);
  if (!rubrieken.value.some((item) => Number(item.nummer) === rubriek)) {
    throw new Error(
      `Er bestaat geen rubriek voor RekNr dat begint met ${reknr[0]}.`,
    );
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
      standaard_btw_percentage: account.defaultVatRate,
      ...(account.externalRequired
        ? { externe_beginstanden: account.externalBalances }
        : {}),
    }),
  });
  const index = ledgerAccounts.findIndex((item) => item.id === saved.id);
  if (index < 0) throw new Error("Grootboekrekening niet meer beschikbaar.");
  const updatedAccount = mapLedgerAccount(saved);
  ledgerAccounts.splice(index, 1, updatedAccount);
  if (account.externalRequired) {
    externeBeginstanden.value = [
      ...externeBeginstanden.value.filter(
        (item) => String(item.grootboekrekening_id) !== String(account.id),
      ),
      ...saved.externe_beginstanden.map((item) => ({
        ...item,
        grootboekrekening_id: account.id,
      })),
    ];
  }

  if (previousCode !== updatedAccount.code) {
    const replaceAccountCode = (lines) => {
      for (const line of lines) {
        if (line.account === previousCode) line.account = updatedAccount.code;
      }
    };

    for (const entry of ledgerEntries.value) replaceAccountCode(entry.lines);
    for (const invoice of invoices.value)
      replaceAccountCode(invoice.lines ?? []);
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
  companyDetailsLoadError.value = "";
  notify("Bedrijfsgegevens opgeslagen.");
  return saved;
}

async function reloadYearBalances() {
  const data = await apiRequest("/startgegevens");
  ledgerAccounts.splice(
    0,
    ledgerAccounts.length,
    ...(data.grootboekrekeningen ?? []).map(mapLedgerAccount),
  );
  externeBeginstanden.value = data.externeBeginstanden ?? [];
}

async function updateAccountRoleSettings(settings) {
  updatingFiscalYearSettings = true;
  try {
    const saved = await apiRequest("/boekhoudinstellingen", {
      method: "PUT",
      body: JSON.stringify({
        inputVatAccountId: settings.inputVatAccountId || null,
        outputVatAccountId: settings.outputVatAccountId || null,
        bankAccountId: settings.bankAccountId || null,
        fiscalYear: settings.fiscalYear,
        invoiceStartNumber: settings.invoiceStartNumber,
        paymentTermDays: settings.paymentTermDays,
      }),
    });
    accountRoleSettings.value = saved;
    accountRoleSettingsLoadError.value = "";
    try {
      await reloadYearBalances();
    } catch (error) {
      notify(
        `Boekjaar opgeslagen, maar beginstanden vernieuwen mislukt: ${error.message}`,
      );
    }
    notify("Boekhoudinstellingen opgeslagen.");
    return saved;
  } finally {
    updatingFiscalYearSettings = false;
  }
}

async function activateOpeningBalances() {
  const year = Number(accountRoleSettings.value.fiscalYear);
  const saved = await apiRequest(`/boekjaren/${year}/beginstanden/activeren`, {
    method: "POST",
    body: "{}",
  });
  accountRoleSettings.value = {
    ...accountRoleSettings.value,
    openingBalancesAvailable: saved.openingBalancesAvailable,
  };
  notify(`Beginstanden ${year} gecontroleerd en beschikbaar gemaakt.`);
  return saved;
}

async function carryForwardOpeningBalances(nextYear, resultAccountId) {
  const sourceYear = Number(nextYear) - 1;
  if (
    !window.confirm(
      `Beginstanden voor ${nextYear} overnemen van de eindstand van ${sourceYear}? Bestaande beginstanden van ${nextYear} worden vervangen.`,
    )
  ) {
    return null;
  }
  const saved = await apiRequest(
    `/boekjaren/${nextYear}/beginstanden/overnemen`,
    {
      method: "POST",
      body: JSON.stringify({ resultAccountId, replace: true }),
    },
  );
  const settings = await apiRequest("/boekhoudinstellingen");
  accountRoleSettings.value = settings;
  notify(`Beginstanden ${nextYear} overgenomen uit boekjaar ${sourceYear}.`);
  return saved;
}

async function finalizeFiscalYear(year, resultAccountId, privateAccountId) {
  if (
    !window.confirm(
      `Jaarverslag ${year} definitief maken? Resultaat en privésaldo worden per 31-12-${year} naar het vermogen geboekt en de beginstanden van ${year + 1} worden vervangen. Sluit eerst het laatste btw-kwartaal af.`,
    )
  ) {
    return;
  }
  await apiRequest(`/boekjaren/${year}/definitief`, {
    method: "POST",
    body: JSON.stringify({ resultAccountId, privateAccountId }),
  });
  // Boekingen en beginstanden zijn gewijzigd; laad alles opnieuw.
  window.location.reload();
}

async function reopenFiscalYear(year) {
  if (
    !window.confirm(
      `Definitief maken van ${year} ongedaan maken? De afsluitboeking wordt verwijderd en de beginstanden van ${year + 1} worden opnieuw berekend.`,
    )
  ) {
    return;
  }
  await apiRequest(`/boekjaren/${year}/definitief`, { method: "DELETE" });
  window.location.reload();
}

async function previewFiscalYearClosing(year, resultAccountId) {
  const query = new URLSearchParams({
    resultaatrekening_id: String(resultAccountId),
  });
  return apiRequest(`/boekjaren/${year}/afsluitvoorbeeld?${query}`);
}

async function getPurchaseInvoice(id) {
  return apiRequest(`/inkoopfacturen/${id}`);
}

async function getInvoiceSettlements(type, id) {
  const path = type === "verkoop" ? "facturen" : "inkoopfacturen";
  return apiRequest(`/${path}/${id}/afboekingen`);
}

function updateInvoiceSettlementState(type, id, saved) {
  if (type === "verkoop") {
    const invoice = invoices.value.find(
      (item) => String(item.id) === String(id),
    );
    if (invoice && saved.status) {
      invoice.statusCode = saved.status;
      invoice.status = invoiceDisplayStatus(saved.status, invoice.dueIso);
      invoice.paymentDate = saved.betaaldatum ?? "";
      invoice.hasJournalSettlements = Boolean(saved.heeft_journaalafboekingen);
    }
  } else {
    const invoice = purchaseInvoices.value.find(
      (item) => String(item.id) === String(id),
    );
    if (invoice) {
      invoice.betaaldatum = saved.betaaldatum ?? null;
      invoice.hasJournalSettlements = Boolean(saved.heeft_journaalafboekingen);
    }
    for (const note of saved.creditnotas ?? []) {
      const creditNote = purchaseInvoices.value.find(
        (item) => String(item.id) === String(note.id),
      );
      if (creditNote) {
        creditNote.betaaldatum = note.betaaldatum;
        creditNote.hasJournalSettlements = note.heeft_journaalafboekingen;
      }
    }
  }
}

async function addInvoiceSettlement(type, id, settlement) {
  const path = type === "verkoop" ? "facturen" : "inkoopfacturen";
  const saved = await apiRequest(`/${path}/${id}/afboekingen`, {
    method: "POST",
    body: JSON.stringify(settlement),
  });
  updateInvoiceSettlementState(type, id, saved);
  notify("De journaalpost is aan de factuurafboeking gekoppeld.");
  return saved;
}

async function removeInvoiceSettlement(type, id, settlementId) {
  const path = type === "verkoop" ? "facturen" : "inkoopfacturen";
  const saved = await apiRequest(`/${path}/${id}/afboekingen/${settlementId}`, {
    method: "DELETE",
  });
  updateInvoiceSettlementState(type, id, saved);
  notify("De journaalpost is van de factuurafboeking ontkoppeld.");
  return saved;
}

async function addPurchaseInvoice(invoice, id = null) {
  if (!supplierLedgerAccount.value) {
    throw new Error(
      "Er is geen crediteurenrekening ingesteld in het grootboek.",
    );
  }
  const saved = await apiRequest(
    id === null ? "/inkoopfacturen" : `/inkoopfacturen/${id}`,
    {
      method: id === null ? "POST" : "PATCH",
      body: JSON.stringify({
        ...invoice,
        crediteurenrekening_id: supplierLedgerAccount.value.id,
        voorbelasting_rekening_id: vatAccount.value?.id ?? null,
      }),
    },
  );
  const invoiceIndex = purchaseInvoices.value.findIndex(
    (item) => Number(item.id) === Number(saved.id),
  );
  if (invoiceIndex >= 0) purchaseInvoices.value.splice(invoiceIndex, 1, saved);
  else purchaseInvoices.value.unshift(saved);
  purchaseInvoicesLoadError.value = "";
  const posting = {
    ...saved.journaalpost,
    code: saved.journaalpost.code ?? null,
    reference: saved.factuurnummer,
    vatRate: 0,
    amountIncludesVat: false,
    entryMode: "purchaseInvoice",
  };
  const postingIndex = ledgerEntries.value.findIndex(
    (entry) => Number(entry.id) === Number(posting.id),
  );
  if (postingIndex >= 0) ledgerEntries.value.splice(postingIndex, 1, posting);
  else ledgerEntries.value.unshift(posting);
  notify(
    id === null
      ? "Inkoopfactuur opgeslagen en geboekt."
      : "Inkoopfactuur en journaalpost bijgewerkt.",
  );
}

async function removePurchaseInvoice(invoice) {
  if (
    !window.confirm(
      `Inkoopfactuur ${invoice.factuurnummer} en de bijbehorende journaalpost verwijderen?`,
    )
  )
    return;
  try {
    await apiRequest(`/inkoopfacturen/${invoice.id}`, { method: "DELETE" });
    purchaseInvoices.value = purchaseInvoices.value.filter(
      (item) => Number(item.id) !== Number(invoice.id),
    );
    ledgerEntries.value = ledgerEntries.value.filter(
      (entry) => Number(entry.id) !== Number(invoice.journaalpost_id),
    );
    notify(`Inkoopfactuur ${invoice.factuurnummer} verwijderd.`);
  } catch (error) {
    notify(`Inkoopfactuur verwijderen mislukt: ${error.message}`);
  }
}

onMounted(async () => {
  fiscalYearTimer = window.setInterval(checkFiscalYear, 15000);
  document.addEventListener("visibilitychange", checkVisibleFiscalYear);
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
    externeBeginstanden.value = data.externeBeginstanden ?? [];

    accountRoleSettings.value = suggestedAccountRoleSettings();
    try {
      const savedSettings = await apiRequest("/boekhoudinstellingen");
      accountRoleSettings.value = savedSettings.configured
        ? savedSettings
        : {
            ...suggestedAccountRoleSettings(),
            fiscalYear: savedSettings.fiscalYear,
            fiscalYears: savedSettings.fiscalYears,
            openingBalancesAvailable: savedSettings.openingBalancesAvailable,
            invoiceStartNumber: savedSettings.invoiceStartNumber,
            paymentTermDays: savedSettings.paymentTermDays,
          };
    } catch (error) {
      accountRoleSettingsLoadError.value = error.message;
      console.warn(
        "Boekhoudinstellingen konden niet worden geladen:",
        error.message,
      );
    } finally {
      accountRoleSettingsLoading.value = false;
    }

    if (data.facturen?.length) {
      const linesByInvoice = new Map();
      for (const line of data.factuurregels || []) {
        const lines = linesByInvoice.get(line.factuur_id) || [];
        lines.push({
          id: line.id,
          description: line.omschrijving,
          account: line.rekeningcode,
          netAmount: line.netto_bedrag,
          productId: line.product_dienst_id ?? "",
          quantity: line.aantal,
          unit: line.eenheid ?? "",
          unitPrice: line.stukprijs,
          vatRate: line.btw_percentage,
          vatAmount: line.btw_bedrag,
          total:
            line.vermeld_bedrag ??
            (line.netto_bedrag != null && line.btw_bedrag != null
              ? Number(line.netto_bedrag) + Number(line.btw_bedrag)
              : null),
        });
        linesByInvoice.set(line.factuur_id, lines);
      }
      invoices.value = data.facturen.map((invoice) => ({
        id: invoice.id,
        number: invoice.factuurnummer,
        bookCode: invoice.boekcode ?? "",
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
        dueIso: invoice.vervaldatum?.slice(0, 10) ?? null,
        due: invoice.vervaldatum
          ? shortDate(invoice.vervaldatum.slice(0, 10))
          : "",
        amount: invoice.totaal,
        status: invoiceDisplayStatus(
          invoice.status,
          invoice.vervaldatum?.slice(0, 10),
        ),
        statusCode: invoice.status,
        isReconstructed: Boolean(invoice.gereconstrueerd),
        journalEntryId: invoice.journaalpost_id,
        paymentDate: invoice.betaaldatum?.slice(0, 10) ?? "",
        hasJournalSettlements: Boolean(invoice.heeft_journaalafboekingen),
      }));
    }

    try {
      await loadPlatformTourData();
    } catch (error) {
      console.warn(
        "Platformtourboekingen konden niet worden geladen:",
        error.message,
      );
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
        reference: entry.referentie ?? "",
        vatRate:
          (linesByEntry.get(entry.id) || []).find(
            (line) => line.vatRate !== null && line.vatRate !== undefined,
          )?.vatRate ?? 0,
        amountIncludesVat: false,
        entryMode: "journal",
        lines: linesByEntry.get(entry.id) || [],
      }));
    }

    for (const invoice of invoices.value) {
      if (invoice.isReconstructed) {
        const posting = ledgerEntries.value.find(
          (entry) => Number(entry.id) === Number(invoice.journalEntryId),
        );
        if (posting && matchesInvoicePosting(invoice, posting)) {
          posting.salesInvoiceForVat = true;
        }
        continue;
      }
      const postingNumber = `VF-${invoice.number}`;
      const existingPosting = ledgerEntries.value.find((entry) =>
        invoice.journalEntryId
          ? Number(entry.id) === Number(invoice.journalEntryId)
          : entry.number.toLowerCase() === postingNumber.toLowerCase(),
      );
      if (existingPosting) {
        existingPosting.entryMode = "invoice";
        existingPosting.invoiceNumber = invoice.number;
        existingPosting.description =
          invoice.lines[0]?.description || existingPosting.description;
        continue;
      }

      if (invoice.journalEntryId) {
        console.warn(
          `De journaalpost van factuur ${invoice.number} ontbreekt.`,
        );
        notify(`De journaalpost van factuur ${invoice.number} ontbreekt.`);
        continue;
      }
      const posting = createInvoicePosting(invoice);
      if (posting) ledgerEntries.value.push(posting);
    }
  } catch (error) {
    startDataLoadError.value = error.message;
    console.warn("Databasegegevens konden niet worden geladen:", error.message);
    if (accountRoleSettingsLoading.value) {
      accountRoleSettings.value = suggestedAccountRoleSettings();
      accountRoleSettingsLoadError.value = error.message;
      accountRoleSettingsLoading.value = false;
    }
  } finally {
    startDataLoading.value = false;
  }

  try {
    purchaseInvoices.value = (await apiRequest("/inkoopfacturen")).map(
      (invoice) => ({
        ...invoice,
        hasJournalSettlements: Boolean(invoice.heeft_journaalafboekingen),
      }),
    );
  } catch (error) {
    purchaseInvoicesLoadError.value = error.message;
    console.warn("Inkoopfacturen konden niet worden geladen:", error.message);
  } finally {
    purchaseInvoicesLoading.value = false;
  }
  for (const invoice of purchaseInvoices.value) {
    const posting = ledgerEntries.value.find(
      (entry) => Number(entry.id) === Number(invoice.journaalpost_id),
    );
    if (posting && invoice.eerste_regel_omschrijving) {
      posting.description = invoice.eerste_regel_omschrijving;
    }
  }

  try {
    products.value = await apiRequest("/producten-diensten");
  } catch (error) {
    productsLoadError.value = error.message;
    console.warn(
      "Producten en diensten konden niet worden geladen:",
      error.message,
    );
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

onUnmounted(() => {
  window.clearInterval(fiscalYearTimer);
  document.removeEventListener("visibilitychange", checkVisibleFiscalYear);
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
  editingBankImportId,
  splitJournalDraft,
  emailInvoice,
  emailRecipient,
  emailSubject,
  emailMessage,
  emailAttachments,
  emailReminderAmount,
  emailReminderLoading,
  addEmailAttachments,
  removeEmailAttachment,
  emailReconstructionConfirmed,
  emailError,
  emailOutcomeUnknown,
  emailSending,
  bankImportEntries,
  bankImportLoadError,
  bankImportLoading,
  vatCloseSaving,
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
  startDataLoading,
  startDataLoadError,
  platformCommissionRates,
  platformTourBookingLoadError,
  loadPlatformTourData,
  createPlatformTourBooking,
  purchaseInvoices,
  purchaseInvoicesLoading,
  purchaseInvoicesLoadError,
  getPurchaseInvoice,
  getInvoiceSettlements,
  addInvoiceSettlement,
  removeInvoiceSettlement,
  addPurchaseInvoice,
  removePurchaseInvoice,
  transactions,
  rubrieken,
  ledgerAccounts,
  createLedgerAccount,
  updateLedgerAccount,
  removeLedgerAccount,
  salesAccounts,
  invoiceAccounts,
  products,
  productsLoadError,
  openProductModal,
  openInvoiceExternalModal,
  openInvoiceAccountModal,
  openInvoiceProductModal,
  selectInvoiceProduct,
  selectInvoiceAccount,
  saveProduct,
  removeProduct,
  externen,
  externeBeginstanden,
  updateExternal,
  ledgerEntries,
  yearLedgerEntries,
  yearBankEntries,
  yearInvoices,
  yearPurchaseInvoices,
  openingBalancesAvailable,
  navItems,
  companyDetails,
  companyDetailsLoading,
  companyDetailsLoadError,
  updateCompanyDetails,
  accountRoleSettings,
  accountRoleSettingsLoading,
  accountRoleSettingsLoadError,
  updateAccountRoleSettings,
  activateOpeningBalances,
  carryForwardOpeningBalances,
  previewFiscalYearClosing,
  finalizeFiscalYear,
  reopenFiscalYear,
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
  journalNavigationTarget,
  bankNavigationTarget,
  invoiceNavigationTarget,
  transactionsReturnTarget,
  forcedJournalRowKey,
  navigateToJournalRow,
  notify,
  openEmail,
  updateInvoiceEmail,
  sendInvoice,
  markPaid,
  addInvoiceLine,
  removeInvoiceLine,
  editInvoice,
  updateReconstructedInvoiceDetails,
  removeInvoice,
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
  closeVatQuarter,
  filedVatReturns,
  filedVatReturnsError,
  loadFiledVatReturns,
  markVatReturnFiled,
  reopenVatQuarter,
  importBankXml,
  importBankZip,
  buildBankProcessingLines,
  saveBankProcessingRow,
  bookBankTransaction,
  confirmBankInvoicePayment,
  unlinkBankInvoicePayment,
  confirmBankInvoiceAllocation,
  unlinkBankInvoiceAllocation,
  navigateToBankTransaction,
  navigateToInvoice,
  returnToTransactions,
  editBankTransaction,
  removeBankPosting,
  removeBankTransaction,
  linkBankCounterparty,
  downloadReport,
});
</script>

<template>
  <div
    class="app-shell bg-(--color-background) text-(--color-surface) min-h-screen">
    <aside
      class="sidebar border-slate-200/80bg-[var(--color-background)] fixed inset-y-0 left-0 z-30 flex w-56 flex-col border-r"
      :class="{ 'mobile-open': mobileMenuOpen }">
      <a
        class="brand flex items-center gap-3 px-6 py-4"
        href="#"
        @click.prevent="navigate('Overzicht')">
        <span
          class="brand-mark text-(--color-surface) flex h-9 w-9 items-center justify-center rounded-xl">
          <img
            src="/houdboek-logo.svg"
            alt=""
            class="h-9 w-9 rounded-xl"
            aria-hidden="true" />
        </span>
        <span class="text-2xl font-semibold tracking-[-0.7px]"
          >HoudBoek<span class="text-(--color-surface)">!</span></span
        >
      </a>

      <nav class="space-y-1 px-3">
        <button
          v-for="item in navItems"
          :key="item.label"
          class="nav-item flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-lg transition"
          :class="
            activePage === item.label
              ? 'nav-active font-semibold text-xl'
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
        <span
          class="brand-mark text-(--color-surface) flex h-9 w-9 items-center justify-center rounded-xl">
          <img
            src="/houdboek-logo.svg"
            alt=""
            class="h-9 w-9 rounded-xl"
            aria-hidden="true" />
        </span>

        <div class="bg-(--color-background) rounded-xl p-2">
          <p class="text-xs font-semibold">Boekhouden, maar dan rustig.</p>
          <p class="text-(--color-surface) mt-1 text-xs leading-[1.55]">
            Alles op één plek. Zonder gedoe.
          </p>
        </div>
      </div>
    </aside>

    <main class="main-content min-h-screen pl-52">
      <header
        class="topbar bg-(--color-background) sticky top-0 z-20 flex h-12 items-center justify-between border-b border-slate-200/80 px-9 backdrop-blur">
        <span class="block truncate text-3xl font-semibold">
          {{ companyDetails.bedrijfsnaam || "Mijn boekhouding" }}
        </span>
        <span class="block truncate text-3xl font-semibold"
          >Boekjaar {{ accountRoleSettings.fiscalYear }}</span
        >
        <span class="text-3xl font-semibold">{{ activePage }}</span>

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
        <RouterView
          v-if="!accountRoleSettingsLoading && !accountRoleSettingsLoadError" />
      </div>
    </main>

    <button
      v-if="transactionsReturnTarget"
      type="button"
      class="text-(--color-primary) bg-(--color-input-bg) border-(--color-border) hover:bg-(--color-hover) z-60 fixed right-5 top-20 flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium shadow-md"
      @click="returnToTransactions(transactionsReturnTarget.destination)">
      <ArrowLeft :size="14" />
      Terug naar transacties
    </button>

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
    <div
      v-if="accountRoleSettingsLoadError || fiscalYearSyncError"
      class="z-100 fixed inset-0 flex items-center justify-center bg-black/60 p-4"
      role="alert">
      <div class="w-full max-w-lg rounded-xl bg-white p-6 text-slate-900">
        <h2 class="text-lg font-semibold">Boekjaar niet beschikbaar</h2>
        <p class="mt-3">
          {{ accountRoleSettingsLoadError || fiscalYearSyncError }}
        </p>
        <p class="mt-3 text-sm">
          Niet-opgeslagen wijzigingen gaan verloren bij vernieuwen.
        </p>
        <button
          class="mt-4 rounded bg-slate-800 px-4 py-2 text-white"
          @click="reloadApp">
          Pagina vernieuwen
        </button>
      </div>
    </div>
  </div>
</template>
