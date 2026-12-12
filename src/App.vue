<script setup>
import { computed, ref } from "vue";
import {
  ArrowDownLeft,
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bell,
  BookOpen,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clock3,
  Download,
  FileCheck2,
  FilePlus2,
  FileText,
  Filter,
  Landmark,
  LayoutDashboard,
  Mail,
  Menu,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Settings,
  Sparkles,
  UsersRound,
  Wallet,
  X,
} from "@lucide/vue";

const activePage = ref("Overzicht");
const mobileMenuOpen = ref(false);
const query = ref("");
const showInvoiceModal = ref(false);
const editingInvoiceNumber = ref("");
const showJournalModal = ref(false);
const showExternalModal = ref(false);
const journalQuery = ref("");
const journalFormError = ref("");
const journalMode = ref("single");
const editingBookNumber = ref("");
const externalForm = ref({ name: "", type: "customer", email: "" });
const externalFormError = ref("");
const journalForm = ref({
  date: new Date().toISOString().slice(0, 10),
  bookNumber: "",
  description: "",
  reference: "",
  debitAccount: "4500",
  creditAccount: "1000",
  amount: "",
  vatRate: "21",
  amountIncludesVat: true,
  debitExternalId: "",
  creditExternalId: "",
  lines: [
    { account: "4000", debit: "", credit: "" },
    { account: "1000", debit: "", credit: "" },
  ],
});
const emailInvoice = ref(null);
const emailRecipient = ref("");
const connected = ref(false);
const syncing = ref(false);
const toast = ref("");
const toastTimer = ref();
const invoiceFormError = ref("");
const invoiceForm = ref({
  number: "",
  customerId: "",
  email: "",
  date: new Date().toISOString().slice(0, 10),
  lines: [{ description: "", account: "4000", amount: "", vatRate: "21" }],
});
const customers = computed(() =>
  thirdParties.value.filter((party) => party.type === "customer"),
);
const invoiceLinesWithTax = computed(() =>
  invoiceForm.value.lines.map((line) => {
    const net = Math.round(Number(line.amount || 0) * 100) / 100;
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

const invoices = ref([
  {
    number: "2026-024",
    customer: "Studio Noord",
    customerId: "ext-studio-noord",
    email: "finance@studionoord.nl",
    initials: "SN",
    color: "violet",
    description: "Branding & strategie",
    dateIso: "2026-12-12",
    date: "12 dec 2026",
    due: "26 dec 2026",
    lines: [
      {
        description: "Branding & strategie",
        account: "4000",
        netAmount: 2000,
        vatRate: 21,
        vatAmount: 420,
        total: 2420,
      },
    ],
    amount: 2420,
    status: "Openstaand",
  },
  {
    number: "2026-023",
    customer: "Makers Collective",
    customerId: "ext-makers-collective",
    email: "boekhouding@makers.nl",
    initials: "MC",
    color: "amber",
    description: "Webdesign — fase 2",
    dateIso: "2026-12-10",
    date: "10 dec 2026",
    due: "24 dec 2026",
    lines: [
      {
        description: "Webdesign — fase 2",
        account: "4000",
        netAmount: 1500,
        vatRate: 21,
        vatAmount: 315,
        total: 1815,
      },
    ],
    amount: 1815,
    status: "Verzonden",
  },
  {
    number: "2026-022",
    customer: "Haven & Co.",
    customerId: "ext-haven",
    email: "info@havenenco.nl",
    initials: "HC",
    color: "blue",
    description: "Consultancy november",
    dateIso: "2026-12-08",
    date: "8 dec 2026",
    due: "22 dec 2026",
    lines: [
      {
        description: "Consultancy november",
        account: "4200",
        netAmount: 800,
        vatRate: 21,
        vatAmount: 168,
        total: 968,
      },
    ],
    amount: 968,
    status: "Betaald",
  },
  {
    number: "2026-021",
    customer: "De Groene Kamer",
    customerId: "ext-groene-kamer",
    email: "hallo@degroenekamer.nl",
    initials: "GK",
    color: "green",
    description: "Content en fotografie",
    dateIso: "2026-12-05",
    date: "5 dec 2026",
    due: "19 dec 2026",
    lines: [
      {
        description: "Content en fotografie",
        account: "4000",
        netAmount: 1200,
        vatRate: 21,
        vatAmount: 252,
        total: 1452,
      },
    ],
    amount: 1452,
    status: "Betaald",
  },
  {
    number: "2026-020",
    customer: "Studio Noord",
    customerId: "ext-studio-noord",
    email: "finance@studionoord.nl",
    initials: "SN",
    color: "violet",
    description: "Branding — aanbetaling",
    dateIso: "2026-12-01",
    date: "1 dec 2026",
    due: "15 dec 2026",
    lines: [
      {
        description: "Branding — aanbetaling",
        account: "4000",
        netAmount: 1000,
        vatRate: 21,
        vatAmount: 210,
        total: 1210,
      },
    ],
    amount: 1210,
    status: "Te laat",
  },
]);

const transactions = ref([
  {
    title: "Adobe Creative Cloud",
    detail: "Software · 11 dec",
    amount: -59.99,
    icon: "A",
    color: "rose",
  },
  {
    title: "Betaling Studio Noord",
    detail: "Factuur 2026-019 · 10 dec",
    amount: 1815,
    icon: "SN",
    color: "violet",
  },
  {
    title: "NS Zakelijk",
    detail: "Reiskosten · 9 dec",
    amount: -42.8,
    icon: "N",
    color: "blue",
  },
]);

const ledgerAccounts = [
  { code: "1000", name: "Bank", group: "Balans" },
  {
    code: "1300",
    name: "Debiteuren",
    group: "Balans",
    externalType: "customer",
    externalRequired: true,
  },
  {
    code: "1400",
    name: "Crediteuren",
    group: "Balans",
    externalType: "supplier",
    externalRequired: true,
  },
  { code: "1600", name: "Btw te vorderen", group: "Balans" },
  { code: "1700", name: "Btw af te dragen", group: "Balans" },
  { code: "2000", name: "Eigen vermogen", group: "Balans" },
  {
    code: "4000",
    name: "Omzet diensten",
    group: "Winst & verlies",
    vatDirection: "output",
  },
  {
    code: "4100",
    name: "Omzet producten",
    group: "Winst & verlies",
    vatDirection: "output",
  },
  {
    code: "4200",
    name: "Omzet advies",
    group: "Winst & verlies",
    vatDirection: "output",
  },
  {
    code: "4300",
    name: "Reiskosten vergoeding",
    group: "Winst & verlies",
    vatDirection: "output",
  },

  {
    code: "4500",
    name: "Kantoorkosten",
    group: "Winst & verlies",
    vatDirection: "input",
  },
  {
    code: "4600",
    name: "Autokosten",
    group: "Winst & verlies",
    vatDirection: "input",
  },
  {
    code: "4700",
    name: "Diverse kosten",
    group: "Winst & verlies",
    vatDirection: "input",
  },
];
const salesAccounts = ledgerAccounts.filter(
  (account) => account.vatDirection === "output",
);
const thirdParties = ref([
  {
    id: "ext-studio-noord",
    name: "Studio Noord",
    type: "customer",
    email: "finance@studionoord.nl",
  },
  {
    id: "ext-makers-collective",
    name: "Makers Collective",
    type: "customer",
    email: "boekhouding@makers.nl",
  },
  {
    id: "ext-haven",
    name: "Haven & Co.",
    type: "customer",
    email: "info@havenenco.nl",
  },
  {
    id: "ext-groene-kamer",
    name: "De Groene Kamer",
    type: "customer",
    email: "hallo@degroenekamer.nl",
  },
  {
    id: "ext-adobe",
    name: "Adobe",
    type: "supplier",
    email: "facturen@adobe.com",
  },
  {
    id: "ext-ns",
    name: "NS Zakelijk",
    type: "supplier",
    email: "facturen@ns.nl",
  },
]);
const ledgerEntries = ref([
  {
    number: "VF-2026-024",
    date: "2026-12-12",
    description: "Verkoopfactuur 2026-024 — Studio Noord",
    reference: "2026-024",
    vatRate: 21,
    amountIncludesVat: false,
    entryMode: "invoice",
    invoiceNumber: "2026-024",
    lines: [
      {
        account: "1300",
        debit: 2420,
        credit: 0,
        externalId: "ext-studio-noord",
        description: "Verkoopfactuur 2026-024",
      },
      {
        account: "4000",
        debit: 0,
        credit: 2000,
        description: "Branding & strategie",
      },
      {
        account: "1700",
        debit: 0,
        credit: 420,
        description: "Btw verkoopfactuur 2026-024",
      },
    ],
  },
  {
    number: "BK-2026-009",
    date: "2026-12-09",
    description: "Betaling factuur 2026-021 — De Groene Kamer",
    reference: "2026-021",
    vatRate: 0,
    amountIncludesVat: true,
    lines: [
      { account: "1000", debit: 1452, credit: 0 },
      {
        account: "1300",
        debit: 0,
        credit: 1452,
        externalId: "ext-groene-kamer",
      },
    ],
  },
  {
    number: "BK-2026-008",
    date: "2026-12-10",
    description: "Betaling factuur 2026-022 — Haven & Co.",
    reference: "2026-022",
    vatRate: 0,
    amountIncludesVat: true,
    lines: [
      { account: "1000", debit: 968, credit: 0 },
      { account: "1300", debit: 0, credit: 968, externalId: "ext-haven" },
    ],
  },
  {
    number: "VF-2026-022",
    date: "2026-12-08",
    description: "Verkoopfactuur 2026-022 — Haven & Co.",
    reference: "2026-022",
    vatRate: 21,
    amountIncludesVat: false,
    entryMode: "invoice",
    invoiceNumber: "2026-022",
    lines: [
      {
        account: "1300",
        debit: 968,
        credit: 0,
        externalId: "ext-haven",
        description: "Verkoopfactuur 2026-022",
      },
      {
        account: "4200",
        debit: 0,
        credit: 800,
        description: "Consultancy november",
      },
      {
        account: "1700",
        debit: 0,
        credit: 168,
        description: "Btw verkoopfactuur 2026-022",
      },
    ],
  },
  {
    number: "VF-2026-021",
    date: "2026-12-05",
    description: "Verkoopfactuur 2026-021 — De Groene Kamer",
    reference: "2026-021",
    vatRate: 21,
    amountIncludesVat: false,
    entryMode: "invoice",
    invoiceNumber: "2026-021",
    lines: [
      {
        account: "1300",
        debit: 1452,
        credit: 0,
        externalId: "ext-groene-kamer",
        description: "Verkoopfactuur 2026-021",
      },
      {
        account: "4000",
        debit: 0,
        credit: 1200,
        description: "Content en fotografie",
      },
      {
        account: "1700",
        debit: 0,
        credit: 252,
        description: "Btw verkoopfactuur 2026-021",
      },
    ],
  },
  {
    number: "VF-2026-020",
    date: "2026-12-01",
    description: "Verkoopfactuur 2026-020 — Studio Noord",
    reference: "2026-020",
    vatRate: 21,
    amountIncludesVat: false,
    entryMode: "invoice",
    invoiceNumber: "2026-020",
    lines: [
      {
        account: "1300",
        debit: 1210,
        credit: 0,
        externalId: "ext-studio-noord",
        description: "Verkoopfactuur 2026-020",
      },
      {
        account: "4000",
        debit: 0,
        credit: 1000,
        description: "Branding — aanbetaling",
      },
      {
        account: "1700",
        debit: 0,
        credit: 210,
        description: "Btw verkoopfactuur 2026-020",
      },
    ],
  },
  {
    number: "BK-2026-005",
    date: "2026-12-10",
    description: "Betaling factuur 2026-019 — Studio Noord",
    reference: "2026-019",
    vatRate: 0,
    amountIncludesVat: true,
    lines: [
      { account: "1000", debit: 1815, credit: 0 },
      {
        account: "1300",
        debit: 0,
        credit: 1815,
        externalId: "ext-studio-noord",
      },
    ],
  },
  {
    number: "BK-2026-004",
    date: "2026-12-11",
    description: "Adobe Creative Cloud",
    reference: "CC-1126",
    vatRate: 21,
    amountIncludesVat: true,
    lines: [
      { account: "4500", debit: 49.58, credit: 0 },
      { account: "1600", debit: 10.41, credit: 0 },
      { account: "1400", debit: 0, credit: 59.99, externalId: "ext-adobe" },
    ],
  },
  {
    number: "VF-2026-023",
    date: "2026-12-10",
    description: "Factuur 2026-023 — Makers Collective",
    reference: "2026-023",
    vatRate: 21,
    amountIncludesVat: true,
    entryMode: "invoice",
    invoiceNumber: "2026-023",
    lines: [
      {
        account: "1300",
        debit: 1815,
        credit: 0,
        externalId: "ext-makers-collective",
      },
      { account: "4000", debit: 0, credit: 1500 },
      { account: "1700", debit: 0, credit: 315 },
    ],
  },
  {
    number: "BK-2026-002",
    date: "2026-12-08",
    description: "Factuur 2026-019 — Studio Noord",
    reference: "2026-019",
    vatRate: 21,
    amountIncludesVat: true,
    lines: [
      {
        account: "1300",
        debit: 1815,
        credit: 0,
        externalId: "ext-studio-noord",
      },
      { account: "4000", debit: 0, credit: 1500 },
      { account: "1700", debit: 0, credit: 315 },
    ],
  },
  {
    number: "BK-2026-001",
    date: "2026-01-01",
    description: "Beginbalans",
    reference: "Opening",
    vatRate: 0,
    amountIncludesVat: true,
    lines: [
      { account: "1000", debit: 5000, credit: 0 },
      { account: "2000", debit: 0, credit: 5000 },
    ],
  },
]);

const navItems = [
  { label: "Overzicht", icon: LayoutDashboard },
  { label: "Facturen", icon: FileText, count: "3" },
  { label: "Bank", icon: Landmark },
  { label: "Transacties", icon: BookOpen },
  { label: "Klanten", icon: UsersRound },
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
const externalsForAccount = (code) => {
  const type = accountForCode(code)?.externalType;
  return type ? thirdParties.value.filter((party) => party.type === type) : [];
};
const partyName = (id) =>
  thirdParties.value.find((party) => party.id === id)?.name ?? "";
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
const draftDebits = computed(() =>
  journalMode.value === "single"
    ? draftGrossAmount.value
    : journalForm.value.lines.reduce(
        (sum, line) => sum + Number(line.debit || 0),
        0,
      ),
);
const draftCredits = computed(() =>
  journalMode.value === "single"
    ? draftGrossAmount.value
    : journalForm.value.lines.reduce(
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
            sum.debit += line.debit;
            sum.credit += line.credit;
          }
        }
        return sum;
      },
      { debit: 0, credit: 0 },
    );
    return { ...account, ...totals, balance: totals.debit - totals.credit };
  }),
);
const customerCount = computed(
  () => thirdParties.value.filter((party) => party.type === "customer").length,
);
const supplierCount = computed(
  () => thirdParties.value.filter((party) => party.type === "supplier").length,
);
const externalBalances = computed(() =>
  thirdParties.value.map((party) => {
    const accountCode = party.type === "customer" ? "1300" : "1400";
    const totals = ledgerEntries.value.reduce(
      (sum, entry) => {
        for (const line of entry.lines) {
          if (line.account === accountCode && line.externalId === party.id) {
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
      accountCode,
      balance:
        party.type === "customer"
          ? totals.debit - totals.credit
          : totals.credit - totals.debit,
      hasEntries: totals.entries > 0,
    };
  }),
);
const debtorOpenTotal = computed(() =>
  externalBalances.value
    .filter((party) => party.type === "customer")
    .reduce((sum, party) => sum + Math.max(party.balance, 0), 0),
);
const creditorOpenTotal = computed(() =>
  externalBalances.value
    .filter((party) => party.type === "supplier")
    .reduce((sum, party) => sum + Math.max(party.balance, 0), 0),
);
const filteredLedgerRows = computed(() => {
  const search = journalQuery.value.trim().toLowerCase();
  return ledgerEntries.value
    .filter((entry) => {
      const searchText = [
        entry.number,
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
    .flatMap((entry) =>
      entry.lines.map((line, index) => ({
        ...line,
        key: `${entry.number}-${index}`,
        lineIndex: index,
        number: entry.number,
        date: entry.date,
        description: line.description || entry.description,
        reference: entry.reference,
        vatRate: entry.vatRate ?? 0,
        entryMode: entry.entryMode ?? "",
        invoiceNumber: entry.invoiceNumber ?? "",
        accountName:
          ledgerAccounts.find((account) => account.code === line.account)
            ?.name ?? "Onbekende rekening",
        externalName: partyName(line.externalId),
      })),
    );
});

function notify(message) {
  toast.value = message;
  window.clearTimeout(toastTimer.value);
  toastTimer.value = window.setTimeout(() => (toast.value = ""), 3200);
}

function openEmail(invoice) {
  emailInvoice.value = invoice;
  emailRecipient.value = invoice.email ?? "";
}

function updateInvoiceEmail() {
  const customer = customers.value.find(
    (party) => party.id === invoiceForm.value.customerId,
  );
  invoiceForm.value.email = customer?.email ?? "";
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
    account: salesAccounts[0]?.code ?? "",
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
      amount: String(line.netAmount),
      vatRate: String(line.vatRate),
    })),
  };
  showInvoiceModal.value = true;
}

function resetInvoiceForm() {
  editingInvoiceNumber.value = "";
  invoiceFormError.value = "";
  invoiceForm.value = {
    number: nextInvoiceNumber(),
    customerId: "",
    email: "",
    date: new Date().toISOString().slice(0, 10),
    lines: [
      {
        description: "",
        account: salesAccounts[0]?.code ?? "",
        amount: "",
        vatRate: "21",
      },
    ],
  };
}

function nextInvoiceNumber() {
  const year = String(new Date().getFullYear());
  const latest = Math.max(
    0,
    ...invoices.value
      .filter((invoice) => invoice.number.startsWith(`${year}-`))
      .map((invoice) => Number(invoice.number.split("-")[1])),
  );
  return `${year}-${String(latest + 1).padStart(3, "0")}`;
}

function addInvoice() {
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
      (line) => !line.description.trim() || !line.account || line.net <= 0,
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
            account: "1700",
            debit: 0,
            credit: invoiceVatTotal.value,
            externalId: "",
            description: `Btw verkoopfactuur ${number}`,
          },
        ]
      : [];
  const postingLines = [
    {
      account: "1300",
      debit: invoiceGrossTotal.value,
      credit: 0,
      externalId: customer.id,
      description: `Verkoopfactuur ${number}`,
    },
    ...items.map((line) => ({
      account: line.account,
      debit: 0,
      credit: line.netAmount,
      externalId: "",
      description: line.description,
    })),
    ...vatLines,
  ];
  const dueDate = new Date(`${invoiceForm.value.date}T00:00:00`);
  dueDate.setDate(dueDate.getDate() + 14);
  const dueDateIso = `${dueDate.getFullYear()}-${String(dueDate.getMonth() + 1).padStart(2, "0")}-${String(dueDate.getDate()).padStart(2, "0")}`;

  const invoiceRecord = {
    number,
    customer: customer.name,
    customerId: customer.id,
    email: invoiceForm.value.email.trim(),
    initials: customer.name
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
  };
  const postingRecord = {
    number: postingNumber,
    date: invoiceForm.value.date,
    description: `Verkoopfactuur ${number} — ${customer.name}`,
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
    invoices.value.splice(invoiceIndex, 1, invoiceRecord);
    ledgerEntries.value.splice(postingIndex, 1, postingRecord);
  } else {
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

function addExternal() {
  const name = externalForm.value.name.trim();
  if (!name) return;
  const alreadyExists = thirdParties.value.some(
    (party) =>
      party.type === externalForm.value.type &&
      party.name.toLowerCase() === name.toLowerCase(),
  );
  if (alreadyExists) {
    externalFormError.value = "Deze klant of leverancier staat al in de lijst.";
    return;
  }
  thirdParties.value.push({
    id: `ext-${Date.now()}-${thirdParties.value.length + 1}`,
    name,
    type: externalForm.value.type,
    email: externalForm.value.email.trim(),
  });
  showExternalModal.value = false;
  externalForm.value = { name: "", type: "customer", email: "" };
  externalFormError.value = "";
  notify(
    "Externe toegevoegd. Je kunt deze nu koppelen aan grootboekboekingen.",
  );
}

function addJournalLine() {
  journalForm.value.lines.push({ account: "1000", debit: "", credit: "" });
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
    debitAccount: entry.debitAccount ?? "4500",
    creditAccount: entry.creditAccount ?? "1000",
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
    })),
  };
  journalFormError.value = "";
  showJournalModal.value = true;
}

function resetJournalForm() {
  journalMode.value = "single";
  editingBookNumber.value = "";
  journalForm.value = {
    date: new Date().toISOString().slice(0, 10),
    bookNumber: "",
    description: "",
    reference: "",
    debitAccount: "4500",
    creditAccount: "1000",
    amount: "",
    vatRate: "21",
    amountIncludesVat: true,
    debitExternalId: "",
    creditExternalId: "",
    lines: [
      { account: "4000", debit: "", credit: "" },
      { account: "1000", debit: "", credit: "" },
    ],
  };
  journalFormError.value = "";
}

function addJournalEntry() {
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
              externalId: journalForm.value.debitExternalId,
            },
            { account: "1600", debit: vatAmount, credit: 0, externalId: "" },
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
              externalId: journalForm.value.creditExternalId,
            },
            { account: "1700", debit: 0, credit: vatAmount, externalId: "" },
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
  } else {
    lines = journalForm.value.lines.map((line) => ({
      account: line.account,
      debit: Math.round(Number(line.debit || 0) * 100) / 100,
      credit: Math.round(Number(line.credit || 0) * 100) / 100,
      externalId: line.externalId || "",
    }));
  }
  const hasInvalidLine = lines.some(
    (line) =>
      line.debit > 0 === line.credit > 0 || line.debit < 0 || line.credit < 0,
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
      "Vul per regel precies één positief bedrag in: debet óf credit.";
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
    number: bookNumber,
    date: journalForm.value.date,
    description: journalForm.value.description.trim(),
    reference: journalForm.value.reference.trim() || "—",
    vatRate: Number(journalForm.value.vatRate),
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
  if (wasEditing) {
    ledgerEntries.value.splice(editingIndex, 1, updatedEntry);
  } else {
    ledgerEntries.value.unshift(updatedEntry);
  }
  showJournalModal.value = false;
  resetJournalForm();
  notify(
    wasEditing
      ? "De grootboekboeking is bijgewerkt."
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
</script>

<template>
  <div class="app-shell min-h-screen bg-[#f7f8f6] text-slate-900">
    <aside
      class="sidebar fixed inset-y-0 left-0 z-30 flex w-[248px] flex-col border-r border-slate-200/80 bg-white"
      :class="{ 'mobile-open': mobileMenuOpen }">
      <a
        class="brand flex items-center gap-3 px-6 pt-7"
        href="#"
        @click.prevent="activePage = 'Overzicht'">
        <span
          class="brand-mark flex h-9 w-9 items-center justify-center rounded-xl bg-[#1f4539] text-white">
          <Wallet :size="19" :stroke-width="1.8" />
        </span>
        <span class="text-[19px] font-semibold tracking-[-0.7px]"
          >houdboek<span class="text-[#82a18e]">.</span></span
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
        class="company-switch mx-4 mt-8 flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-3 text-left hover:bg-slate-50">
        <span
          class="flex h-9 w-9 items-center justify-center rounded-lg bg-[#edf4ee] text-xs font-semibold text-[#456752]"
          >JD</span
        >
        <span class="min-w-0 flex-1">
          <span class="block truncate text-[12px] font-semibold"
            >Jeroen de Vries</span
          >
          <span class="mt-0.5 block text-[11px] text-slate-500"
            >Eenmanszaak</span
          >
        </span>
        <ChevronDown :size="15" class="text-slate-400" />
      </button>

      <div
        class="px-6 pb-2 pt-8 text-[10px] font-semibold uppercase tracking-[1.4px] text-slate-400">
        Werkruimte
      </div>
      <nav class="space-y-1 px-3">
        <button
          v-for="item in navItems"
          :key="item.label"
          class="nav-item flex w-full items-center gap-3 rounded-lg px-3 py-[10px] text-left text-[13px] transition"
          :class="
            activePage === item.label
              ? 'nav-active font-semibold'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          "
          @click="
            activePage = item.label;
            mobileMenuOpen = false;
          ">
          <component :is="item.icon" :size="17" :stroke-width="1.8" />
          <span class="flex-1">{{ item.label }}</span>
          <span
            v-if="item.count"
            class="rounded-md bg-[#f1f3f1] px-1.5 py-0.5 text-[10px] text-slate-500"
            >{{ item.count }}</span
          >
        </button>
      </nav>

      <div
        class="px-6 pb-2 pt-8 text-[10px] font-semibold uppercase tracking-[1.4px] text-slate-400">
        Beheer
      </div>
      <nav class="space-y-1 px-3">
        <button
          v-for="item in [
            { label: 'Instellingen', icon: Settings },
            { label: 'Hulp & support', icon: CircleHelp },
          ]"
          :key="item.label"
          class="nav-item flex w-full items-center gap-3 rounded-lg px-3 py-[10px] text-left text-[13px] text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
          @click="
            activePage = item.label;
            mobileMenuOpen = false;
          ">
          <component :is="item.icon" :size="17" :stroke-width="1.8" />
          <span>{{ item.label }}</span>
        </button>
      </nav>

      <div class="mt-auto p-4">
        <div class="rounded-xl bg-[#f2f5f0] p-4">
          <div
            class="mb-2 flex h-8 w-8 items-center justify-center rounded-lg bg-white text-[#53765b]">
            <Sparkles :size="16" />
          </div>
          <p class="text-[12px] font-semibold">Boekhouden, maar dan rustig.</p>
          <p class="mt-1 text-[11px] leading-[1.55] text-slate-500">
            Alles op één plek. Zonder gedoe.
          </p>
          <button
            class="mt-3 text-[11px] font-semibold text-[#456752]"
            @click="notify('Je gebruikt de Houdboek demo.')">
            Ontdek Houdboek <ArrowRight :size="12" class="ml-1 inline" />
          </button>
        </div>
        <div class="mt-4 flex items-center gap-3 px-2">
          <span
            class="flex h-8 w-8 items-center justify-center rounded-full bg-[#ece7df] text-[10px] font-semibold text-[#665d52]"
            >JD</span
          >
          <span class="min-w-0 flex-1">
            <span class="block text-[11px] font-semibold">Jeroen de Vries</span>
            <span class="block text-[10px] text-slate-500"
              >j***@voorbeeld.nl</span
            >
          </span>
          <MoreHorizontal :size="17" class="text-slate-400" />
        </div>
      </div>
    </aside>

    <main class="main-content min-h-screen pl-[248px]">
      <header
        class="topbar sticky top-0 z-20 flex h-[68px] items-center justify-between border-b border-slate-200/80 bg-[#f7f8f6]/95 px-9 backdrop-blur">
        <div class="flex items-center gap-2 text-[12px] text-slate-400">
          <span>Jeroen de Vries</span><ChevronRight :size="13" /><span
            class="font-medium text-slate-700"
            >{{ activePage }}</span
          >
        </div>
        <div class="flex items-center gap-2">
          <button
            class="hidden h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-[11px] font-medium text-slate-600 sm:flex"
            @click="downloadReport">
            <Download :size="14" /> Exporteren
          </button>
          <button
            class="relative flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
            aria-label="Meldingen"
            @click="notify('Je bent helemaal bij.')">
            <Bell :size="16" />
            <span
              class="absolute right-[8px] top-[7px] h-1.5 w-1.5 rounded-full bg-[#d58861] ring-2 ring-white"></span>
          </button>
          <span
            class="ml-2 flex h-8 w-8 items-center justify-center rounded-full bg-[#ece7df] text-[10px] font-semibold text-[#665d52] sm:hidden"
            >JD</span
          >
        </div>
      </header>

      <div class="mx-auto max-w-[1330px] px-9 pb-12 pt-9">
        <template v-if="activePage === 'Overzicht'">
          <div class="mb-7 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p class="mb-1.5 text-[11px] font-medium text-slate-400">
                {{ todayLabel }}
              </p>
              <h1 class="text-[27px] font-semibold tracking-[-1.1px]">
                Goedemorgen, Jeroen <span class="wave">✳</span>
              </h1>
              <p class="mt-1 text-[13px] text-slate-500">
                Hier is je financiële overzicht.
              </p>
            </div>
            <button
              class="primary-button flex h-10 items-center gap-2 rounded-lg px-4 text-[12px] font-semibold text-white transition hover:bg-[#18392f]"
              @click="
                resetInvoiceForm();
                showInvoiceModal = true;
              ">
              <Plus :size="16" /> Nieuwe factuur
            </button>
          </div>

          <div
            class="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <article
              class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
              <div class="mb-5 flex items-center justify-between">
                <span class="text-[11px] font-medium text-slate-500"
                  >Omzet dit jaar</span
                >
                <span class="stat-icon bg-[#edf4ee] text-[#52715a]"
                  ><ArrowUpRight :size="15"
                /></span>
              </div>
              <div class="flex items-end justify-between gap-2">
                <span class="text-[23px] font-semibold tracking-[-1px]"
                  >€ 42.680</span
                >
                <span
                  class="mb-1 rounded-full bg-[#edf5ee] px-2 py-1 text-[10px] font-medium text-[#477352]"
                  >+12,8%</span
                >
              </div>
              <p class="mt-1.5 text-[10px] text-slate-400">vs. vorig jaar</p>
            </article>
            <article
              class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
              <div class="mb-5 flex items-center justify-between">
                <span class="text-[11px] font-medium text-slate-500"
                  >Nog te ontvangen</span
                >
                <span class="stat-icon bg-[#f8f1e7] text-[#a47b3f]"
                  ><Clock3 :size="15"
                /></span>
              </div>
              <div class="flex items-end justify-between gap-2">
                <span class="text-[23px] font-semibold tracking-[-1px]">{{
                  money(openAmount)
                }}</span>
                <span class="mb-1 text-[10px] font-medium text-slate-400"
                  >3 facturen</span
                >
              </div>
              <p class="mt-1.5 text-[10px] text-slate-400">
                waarvan 1 over de datum
              </p>
            </article>
            <article
              class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
              <div class="mb-5 flex items-center justify-between">
                <span class="text-[11px] font-medium text-slate-500"
                  >Uitgaven deze maand</span
                >
                <span class="stat-icon bg-[#f4eeee] text-[#a46f6a]"
                  ><ArrowDownRight :size="15"
                /></span>
              </div>
              <div class="flex items-end justify-between gap-2">
                <span class="text-[23px] font-semibold tracking-[-1px]"
                  >€ 1.284</span
                >
                <span
                  class="mb-1 rounded-full bg-[#f6efed] px-2 py-1 text-[10px] font-medium text-[#9b6b61]"
                  >−4,2%</span
                >
              </div>
              <p class="mt-1.5 text-[10px] text-slate-400">vs. vorige maand</p>
            </article>
            <article
              class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
              <div class="mb-5 flex items-center justify-between">
                <span class="text-[11px] font-medium text-slate-500"
                  >Btw-reservering</span
                >
                <span class="stat-icon bg-[#eeeff7] text-[#6e709d]"
                  ><Landmark :size="15"
                /></span>
              </div>
              <div class="flex items-end justify-between gap-2">
                <span class="text-[23px] font-semibold tracking-[-1px]"
                  >€ 2.946</span
                >
                <span class="mb-1 text-[10px] font-medium text-slate-400"
                  >Q4 2026</span
                >
              </div>
              <p class="mt-1.5 text-[10px] text-slate-400">
                aangifte voor 31 jan 2027
              </p>
            </article>
          </div>

          <div class="mb-5 grid grid-cols-1 gap-5 xl:grid-cols-[1.55fr_1fr]">
            <section
              class="panel rounded-xl border border-slate-200/80 bg-white p-5 sm:p-6">
              <div class="mb-5 flex items-start justify-between">
                <div>
                  <h2 class="text-[13px] font-semibold">
                    Inkomsten & uitgaven
                  </h2>
                  <p class="mt-1 text-[10px] text-slate-400">
                    Je cashflow over de afgelopen 6 maanden
                  </p>
                </div>
                <button
                  class="flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-[10px] font-medium text-slate-600"
                  @click="notify('Overzicht van de laatste 6 maanden.')">
                  Dit halfjaar <ChevronDown :size="12" />
                </button>
              </div>
              <div
                class="mb-4 flex items-center gap-4 text-[10px] text-slate-500">
                <span class="flex items-center gap-1.5"
                  ><i class="legend-dot bg-[#486b54]"></i>Inkomsten</span
                >
                <span class="flex items-center gap-1.5"
                  ><i class="legend-dot bg-[#d9e2d9]"></i>Uitgaven</span
                >
                <span class="ml-auto text-[11px] font-semibold text-slate-800"
                  >€ 24.860
                  <span class="font-normal text-slate-400">netto</span></span
                >
              </div>
              <div class="chart-wrap relative h-[190px]">
                <div
                  class="chart-grid absolute inset-0 flex flex-col justify-between pb-6">
                  <span>€ 8k</span><span>€ 6k</span><span>€ 4k</span
                  ><span>€ 2k</span><span>€ 0</span>
                </div>
                <svg
                  class="chart-svg absolute inset-y-0 right-0 h-[164px] w-[calc(100%-42px)] overflow-visible"
                  viewBox="0 0 640 164"
                  preserveAspectRatio="none"
                  aria-label="Grafiek inkomsten en uitgaven">
                  <defs>
                    <linearGradient id="area" x1="0" x2="0" y1="0" y2="1">
                      <stop
                        offset="0"
                        stop-color="#597b62"
                        stop-opacity=".16" />
                      <stop offset="1" stop-color="#597b62" stop-opacity="0" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M0 125 C40 117 58 98 105 102 S160 119 210 83 S264 92 315 68 S370 89 420 55 S477 78 525 36 S580 55 640 18 L640 164 L0 164 Z"
                    fill="url(#area)" />
                  <path
                    d="M0 125 C40 117 58 98 105 102 S160 119 210 83 S264 92 315 68 S370 89 420 55 S477 78 525 36 S580 55 640 18"
                    fill="none"
                    stroke="#57785e"
                    stroke-width="2.5"
                    vector-effect="non-scaling-stroke" />
                  <path
                    d="M0 145 C45 138 60 128 105 130 S164 141 210 121 S263 132 315 112 S374 130 420 105 S472 122 525 91 S585 106 640 81 L640 164 L0 164 Z"
                    fill="#eaf0e9"
                    opacity=".8" />
                  <path
                    d="M0 145 C45 138 60 128 105 130 S164 141 210 121 S263 132 315 112 S374 130 420 105 S472 122 525 91 S585 106 640 81"
                    fill="none"
                    stroke="#bdcbbd"
                    stroke-width="2"
                    vector-effect="non-scaling-stroke" />
                </svg>
                <div
                  class="chart-months absolute bottom-0 right-0 flex w-[calc(100%-42px)] justify-between">
                  <span>jul</span><span>aug</span><span>sep</span
                  ><span>okt</span><span>nov</span><span>dec</span>
                </div>
              </div>
            </section>

            <section
              class="panel rounded-xl border border-slate-200/80 bg-white p-5 sm:p-6">
              <div class="mb-4 flex items-start justify-between">
                <div>
                  <h2 class="text-[13px] font-semibold">Facturen</h2>
                  <p class="mt-1 text-[10px] text-slate-400">
                    Je recente facturen
                  </p>
                </div>
                <button
                  class="text-[10px] font-semibold text-[#507258] hover:text-[#284936]"
                  @click="activePage = 'Facturen'">
                  Alles bekijken <ArrowRight :size="12" class="ml-0.5 inline" />
                </button>
              </div>
              <div class="divide-y divide-slate-100">
                <div
                  v-for="invoice in invoices.slice(0, 4)"
                  :key="invoice.number"
                  class="flex items-center gap-3 py-[11px] first:pt-1">
                  <span class="avatar" :class="`avatar-${invoice.color}`">{{
                    invoice.initials
                  }}</span>
                  <span class="min-w-0 flex-1">
                    <span class="block truncate text-[11px] font-semibold">{{
                      invoice.customer
                    }}</span>
                    <span class="mt-0.5 block text-[10px] text-slate-400"
                      >{{ invoice.number }} · {{ invoice.due }}</span
                    >
                  </span>
                  <span class="text-right">
                    <span class="block text-[11px] font-semibold">{{
                      money(invoice.amount)
                    }}</span>
                    <span
                      class="mt-1 inline-flex items-center gap-1 text-[9px]"
                      :class="
                        invoice.status === 'Betaald'
                          ? 'text-[#598064]'
                          : invoice.status === 'Te laat'
                            ? 'text-[#b87853]'
                            : 'text-slate-400'
                      ">
                      <i
                        class="status-dot"
                        :class="`status-${statusClass(invoice.status)}`"></i
                      >{{ invoice.status }}
                    </span>
                  </span>
                </div>
              </div>
              <button
                class="mt-3 flex w-full items-center justify-center gap-1.5 border-t border-slate-100 pt-3 text-[10px] font-medium text-slate-500 hover:text-slate-800"
                @click="activePage = 'Facturen'">
                Bekijk alle facturen <ArrowRight :size="12" />
              </button>
            </section>
          </div>

          <div class="grid grid-cols-1 gap-5 xl:grid-cols-[1.55fr_1fr]">
            <section
              class="panel rounded-xl border border-slate-200/80 bg-white p-5 sm:p-6">
              <div class="mb-4 flex items-start justify-between">
                <div>
                  <h2 class="text-[13px] font-semibold">Recente transacties</h2>
                  <p class="mt-1 text-[10px] text-slate-400">
                    Wat er binnenkomt en uitgaat
                  </p>
                </div>
                <button
                  class="text-[10px] font-semibold text-[#507258] hover:text-[#284936]"
                  @click="activePage = 'Bank'">
                  Naar bank <ArrowRight :size="12" class="ml-0.5 inline" />
                </button>
              </div>
              <div
                v-if="!connected"
                class="mb-4 flex items-center justify-between gap-3 rounded-lg border border-dashed border-slate-200 bg-[#fbfcfa] px-4 py-3">
                <span class="flex items-center gap-2 text-[11px] text-slate-500"
                  ><Landmark :size="15" class="text-[#6b876d]" />Koppel je bank
                  voor actueel inzicht</span
                >
                <button
                  class="shrink-0 text-[10px] font-semibold text-[#507258]"
                  @click="activePage = 'Bank'">
                  Bank koppelen <ArrowRight :size="11" class="ml-1 inline" />
                </button>
              </div>
              <div class="divide-y divide-slate-100">
                <div
                  v-for="transaction in transactions.slice(0, 3)"
                  :key="`${transaction.title}-${transaction.detail}`"
                  class="flex items-center gap-3 py-2.5">
                  <span
                    class="transaction-avatar"
                    :class="`avatar-${transaction.color}`"
                    >{{ transaction.icon }}</span
                  >
                  <span class="min-w-0 flex-1">
                    <span class="block truncate text-[11px] font-medium">{{
                      transaction.title
                    }}</span>
                    <span
                      class="mt-0.5 block truncate text-[10px] text-slate-400"
                      >{{ transaction.detail }}</span
                    >
                  </span>
                  <span
                    class="text-[11px] font-semibold"
                    :class="
                      transaction.amount > 0
                        ? 'text-[#4d7457]'
                        : 'text-slate-700'
                    "
                    >{{
                      transaction.amount
                        ? `${transaction.amount > 0 ? "+" : "−"}${money(Math.abs(transaction.amount))}`
                        : "—"
                    }}</span
                  >
                </div>
              </div>
            </section>
            <section
              class="attention-card rounded-xl border border-[#ebe4d7] bg-[#fbf8f2] p-5 sm:p-6">
              <div class="flex items-start gap-3">
                <span
                  class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-[#a07c4a]"
                  ><FileCheck2 :size="16"
                /></span>
                <div>
                  <h2 class="text-[12px] font-semibold">Even opletten</h2>
                  <p class="mt-1 text-[10px] leading-relaxed text-slate-500">
                    Je btw-aangifte voor Q4 komt eraan. Je hebt nog tot 31
                    januari 2027.
                  </p>
                </div>
              </div>
              <div
                class="mt-4 flex items-center justify-between border-t border-[#eae3d7] pt-3">
                <span class="text-[10px] text-slate-500"
                  >Geschatte btw-afdracht</span
                >
                <span class="text-[12px] font-semibold">€ 2.946</span>
              </div>
              <button
                class="mt-3 text-[10px] font-semibold text-[#8b7049]"
                @click="activePage = 'Rapportages'">
                Bekijk btw-overzicht
                <ArrowRight :size="12" class="ml-0.5 inline" />
              </button>
            </section>
          </div>
        </template>

        <template v-else-if="activePage === 'Facturen'">
          <div class="mb-7 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p class="mb-1.5 text-[11px] font-medium text-slate-400">
                VERKOOP
              </p>
              <h1 class="text-[27px] font-semibold tracking-[-1.1px]">
                Facturen
              </h1>
              <p class="mt-1 text-[13px] text-slate-500">
                Beheer en verstuur je facturen.
              </p>
            </div>
            <button
              class="primary-button flex h-10 items-center gap-2 rounded-lg px-4 text-[12px] font-semibold text-white"
              @click="
                resetInvoiceForm();
                showInvoiceModal = true;
              ">
              <Plus :size="16" /> Nieuwe factuur
            </button>
          </div>
          <div class="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div
              class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
              <p class="text-[11px] text-slate-500">Totaal openstaand</p>
              <p class="mt-3 text-[22px] font-semibold">
                {{ money(openAmount) }}
              </p>
            </div>
            <div
              class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
              <p class="text-[11px] text-slate-500">Betaald deze maand</p>
              <p class="mt-3 text-[22px] font-semibold">
                {{
                  money(
                    invoices
                      .filter((i) => i.status === "Betaald")
                      .reduce((sum, i) => sum + i.amount, 0),
                  )
                }}
              </p>
            </div>
            <div
              class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
              <p class="text-[11px] text-slate-500">Open facturen</p>
              <p class="mt-3 text-[22px] font-semibold">
                {{ invoices.filter((i) => i.status !== "Betaald").length }}
                <span class="text-[12px] font-normal text-slate-400"
                  >facturen</span
                >
              </p>
            </div>
          </div>
          <section
            class="overflow-hidden rounded-xl border border-slate-200/80 bg-white">
            <div
              class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div class="flex items-center gap-2">
                <h2 class="text-[13px] font-semibold">Alle facturen</h2>
                <span
                  class="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500"
                  >{{ filteredInvoices.length }}</span
                >
              </div>
              <div class="flex items-center gap-2">
                <label
                  class="flex h-8 items-center gap-2 rounded-lg border border-slate-200 px-2.5"
                  ><Search :size="14" class="text-slate-400" /><input
                    v-model="query"
                    class="w-36 border-0 bg-transparent text-[11px] outline-none placeholder:text-slate-400"
                    placeholder="Zoek facturen..."
                /></label>
                <button
                  class="flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-[10px] font-medium text-slate-600"
                  @click="notify('Alle statussen worden getoond.')">
                  <Filter :size="13" /> Filter
                </button>
              </div>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full min-w-[700px] text-left">
                <thead>
                  <tr class="table-head">
                    <th>FACTUUR</th>
                    <th>KLANT</th>
                    <th>DATUM</th>
                    <th>VERVALDATUM</th>
                    <th>BEDRAG</th>
                    <th>STATUS</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="invoice in filteredInvoices"
                    :key="invoice.number"
                    class="table-row">
                    <td class="font-medium text-slate-700">
                      {{ invoice.number
                      }}<span
                        class="mt-0.5 block text-[10px] font-normal text-slate-400"
                        >{{ invoice.description }}</span
                      >
                    </td>
                    <td>
                      <span class="flex items-center gap-2"
                        ><i
                          class="avatar avatar-sm"
                          :class="`avatar-${invoice.color}`"
                          >{{ invoice.initials }}</i
                        >{{ invoice.customer }}</span
                      >
                    </td>
                    <td>{{ invoice.date }}</td>
                    <td>{{ invoice.due }}</td>
                    <td class="font-semibold text-slate-800">
                      {{ money(invoice.amount) }}
                    </td>
                    <td>
                      <span
                        class="status-pill"
                        :class="`pill-${statusClass(invoice.status)}`"
                        ><i
                          class="status-dot"
                          :class="`status-${statusClass(invoice.status)}`"></i
                        >{{ invoice.status }}</span
                      >
                    </td>
                    <td>
                      <span class="flex items-center justify-end">
                        <button
                          v-if="invoice.lines?.length"
                          class="table-action"
                          :aria-label="`Factuur ${invoice.number} aanpassen`"
                          title="Factuur aanpassen"
                          @click="editInvoice(invoice.number)">
                          <Pencil :size="13" />
                        </button>
                        <button
                          v-if="invoice.status === 'Betaald'"
                          class="table-action"
                          @click="notify(`${invoice.number} is betaald.`)">
                          <Check :size="14" /></button
                        ><button
                          v-else
                          class="table-action"
                          title="Mail factuur (demo)"
                          @click="openEmail(invoice)">
                          <Mail :size="14" />
                        </button>
                      </span>
                    </td>
                  </tr>
                  <tr v-if="!filteredInvoices.length">
                    <td
                      colspan="7"
                      class="py-12 text-center text-[12px] text-slate-400">
                      Geen facturen gevonden.
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div
              class="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-[10px] text-slate-400">
              <span
                >{{ filteredInvoices.length }} van
                {{ invoices.length }} facturen</span
              >
              <div class="flex items-center gap-2">
                <button class="page-button" aria-label="Vorige pagina">
                  <ChevronLeft :size="14" /></button
                ><span>Pagina 1 van 1</span
                ><button class="page-button" aria-label="Volgende pagina">
                  <ChevronRight :size="14" />
                </button>
              </div>
            </div>
          </section>
          <p class="mt-4 flex items-center gap-1.5 text-[10px] text-slate-400">
            <CircleHelp :size="13" /> Mailen en downloaden zijn in deze MVP nog
            demo-acties.
          </p>
        </template>

        <template v-else-if="activePage === 'Transacties'">
          <div class="mb-7 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p class="mb-1.5 text-[11px] font-medium text-slate-400">
                BOEKHOUDING
              </p>
              <h1 class="text-[27px] font-semibold tracking-[-1.1px]">
                Transacties
              </h1>
              <p class="mt-1 text-[13px] text-slate-500">
                Elke boeking heeft een debet- en creditzijde.
              </p>
            </div>
            <button
              class="primary-button flex h-10 items-center gap-2 rounded-lg px-4 text-[12px] font-semibold text-white"
              @click="
                resetJournalForm();
                showJournalModal = true;
              ">
              <Plus :size="16" /> Nieuwe boeking
            </button>
          </div>
          <div class="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div
              class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
              <p class="text-[11px] text-slate-500">Totaal debet</p>
              <p class="mt-3 text-[22px] font-semibold">
                {{ money(journalTotals.debit) }}
              </p>
            </div>
            <div
              class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
              <p class="text-[11px] text-slate-500">Totaal credit</p>
              <p class="mt-3 text-[22px] font-semibold">
                {{ money(journalTotals.credit) }}
              </p>
            </div>
            <div
              class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
              <p class="text-[11px] text-slate-500">Grootboekrekeningen</p>
              <p class="mt-3 text-[22px] font-semibold">
                {{ ledgerAccounts.length }}
                <span class="text-[12px] font-normal text-slate-400"
                  >rekeningen</span
                >
              </p>
            </div>
          </div>
          <section
            class="mb-5 overflow-hidden rounded-xl border border-slate-200/80 bg-white">
            <div
              class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <h2 class="text-[13px] font-semibold">Boekingen</h2>
                <p class="mt-1 text-[10px] text-slate-400">
                  Transacties en bijbehorende grootboekregels
                </p>
              </div>
              <label
                class="flex h-8 items-center gap-2 rounded-lg border border-slate-200 px-2.5">
                <Search :size="14" class="text-slate-400" />
                <input
                  v-model="journalQuery"
                  class="w-40 border-0 bg-transparent text-[11px] outline-none placeholder:text-slate-400"
                  placeholder="Zoek boekingen..." />
              </label>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full min-w-[980px] text-left">
                <thead>
                  <tr class="table-head">
                    <th>DATUM</th>
                    <th>BOEKING</th>
                    <th>OMSCHRIJVING</th>
                    <th>REKENING</th>
                    <th>EXTERNE</th>
                    <th>BTW</th>
                    <th class="text-right">DEBET</th>
                    <th class="text-right">CREDIT</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="line in filteredLedgerRows"
                    :key="line.key"
                    class="table-row">
                    <td>{{ shortDate(line.date) }}</td>
                    <td class="font-medium text-slate-700">
                      {{ line.number }}
                    </td>
                    <td class="max-w-[230px] truncate">
                      {{ line.description
                      }}<span
                        v-if="line.reference !== '—'"
                        class="mt-0.5 block text-[9px] text-slate-400"
                        >Ref. {{ line.reference }}</span
                      >
                    </td>
                    <td>
                      <span class="font-medium text-slate-700">{{
                        line.account
                      }}</span
                      ><span class="ml-1.5">{{ line.accountName }}</span>
                    </td>
                    <td>{{ line.externalName || "—" }}</td>
                    <td>
                      {{
                        line.vatRate === "Gemengd"
                          ? "Gemengd"
                          : `${line.vatRate}%`
                      }}
                    </td>
                    <td class="text-right font-medium text-slate-700">
                      {{ line.debit ? money(line.debit) : "—" }}
                    </td>
                    <td class="pr-5 text-right font-medium text-slate-700">
                      {{ line.credit ? money(line.credit) : "—" }}
                    </td>
                    <td class="pr-3 text-right">
                      <button
                        v-if="line.lineIndex === 0"
                        class="table-action"
                        :aria-label="`Boeking ${line.number} aanpassen`"
                        title="Boeking aanpassen"
                        @click="
                          line.entryMode === 'invoice'
                            ? editInvoice(line.invoiceNumber)
                            : editJournalEntry(line.number)
                        ">
                        <Pencil :size="13" />
                      </button>
                    </td>
                  </tr>
                  <tr v-if="!filteredLedgerRows.length">
                    <td
                      colspan="9"
                      class="py-12 text-center text-[12px] text-slate-400">
                      Geen grootboekregels gevonden.
                    </td>
                  </tr>
                </tbody>
                <tfoot
                  v-if="!journalQuery"
                  class="border-t border-slate-200 bg-[#fafbf9]">
                  <tr class="text-[10px] font-semibold text-slate-700">
                    <td colspan="6" class="px-5 py-3">
                      Totaal — debet en credit zijn in balans
                    </td>
                    <td class="px-3 py-3 text-right">
                      {{ money(journalTotals.debit) }}
                    </td>
                    <td class="px-5 py-3 text-right">
                      {{ money(journalTotals.credit) }}
                    </td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
          <section
            class="overflow-hidden rounded-xl border border-slate-200/80 bg-white">
            <div class="border-b border-slate-100 px-5 py-4">
              <h2 class="text-[13px] font-semibold">Rekeningsaldi</h2>
              <p class="mt-1 text-[10px] text-slate-400">
                Debet en credit per grootboekrekening
              </p>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full min-w-[600px] text-left">
                <thead>
                  <tr class="table-head">
                    <th>REKENING</th>
                    <th>GROEP</th>
                    <th class="text-right">DEBET</th>
                    <th class="text-right">CREDIT</th>
                    <th class="text-right">SALDO</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="account in accountTotals"
                    :key="account.code"
                    class="table-row">
                    <td>
                      <span class="font-medium text-slate-700">{{
                        account.code
                      }}</span
                      ><span class="ml-2">{{ account.name }}</span>
                    </td>
                    <td>{{ account.group }}</td>
                    <td class="text-right">
                      {{ account.debit ? money(account.debit) : "—" }}
                    </td>
                    <td class="text-right">
                      {{ account.credit ? money(account.credit) : "—" }}
                    </td>
                    <td class="pr-5 text-right font-medium text-slate-700">
                      {{
                        account.balance
                          ? `${money(Math.abs(account.balance))} ${account.balance > 0 ? "D" : "C"}`
                          : "—"
                      }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
          <section
            class="mt-5 overflow-hidden rounded-xl border border-slate-200/80 bg-white">
            <div class="border-b border-slate-100 px-5 py-4">
              <h2 class="text-[13px] font-semibold">
                Debiteuren- en crediteurenboek
              </h2>
              <p class="mt-1 text-[10px] text-slate-400">
                Open saldo per klant of leverancier, gekoppeld aan rekening 1300
                of 1400
              </p>
              <div class="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[10px]">
                <span class="text-slate-500"
                  >Te ontvangen
                  <strong class="ml-1 text-slate-800">{{
                    money(debtorOpenTotal)
                  }}</strong></span
                >
                <span class="text-slate-500"
                  >Te betalen
                  <strong class="ml-1 text-slate-800">{{
                    money(creditorOpenTotal)
                  }}</strong></span
                >
              </div>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full min-w-[650px] text-left">
                <thead>
                  <tr class="table-head">
                    <th>EXTERNE</th>
                    <th>TYPE</th>
                    <th>GROOTBOEKREKENING</th>
                    <th class="text-right">SALDO</th>
                    <th>STATUS</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="party in externalBalances"
                    :key="party.id"
                    class="table-row">
                    <td>
                      <span class="font-medium text-slate-700">{{
                        party.name
                      }}</span
                      ><span class="mt-0.5 block text-[9px] text-slate-400">{{
                        party.email || "Geen e-mailadres"
                      }}</span>
                    </td>
                    <td>
                      {{
                        party.type === "customer"
                          ? "Klant / debiteur"
                          : "Leverancier / crediteur"
                      }}
                    </td>
                    <td>
                      <span class="font-medium text-slate-700">{{
                        party.accountCode
                      }}</span
                      ><span class="ml-1.5">{{
                        party.type === "customer" ? "Debiteuren" : "Crediteuren"
                      }}</span>
                    </td>
                    <td class="text-right font-medium text-slate-700">
                      {{ party.balance ? money(Math.abs(party.balance)) : "—" }}
                    </td>
                    <td class="pr-5">
                      {{
                        party.hasEntries
                          ? party.balance
                            ? party.type === "customer"
                              ? "Te ontvangen"
                              : "Te betalen"
                            : "Vereffend"
                          : "Geen boekingen"
                      }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
          <p class="mt-4 flex items-center gap-1.5 text-[10px] text-slate-400">
            <CircleHelp :size="13" /> Dit transactiescherm gebruikt
            voorbeeldboekingen en een beperkt voorbeeldrekeningschema.
          </p>
        </template>

        <template v-else-if="activePage === 'Bank'">
          <div class="mb-7 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p class="mb-1.5 text-[11px] font-medium text-slate-400">
                FINANCIËN
              </p>
              <h1 class="text-[27px] font-semibold tracking-[-1.1px]">Bank</h1>
              <p class="mt-1 text-[13px] text-slate-500">
                Je zakelijke rekening en transacties.
              </p>
            </div>
            <button
              v-if="connected"
              class="flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-[12px] font-semibold text-slate-600"
              :disabled="syncing"
              @click="syncBank">
              <ArrowDownLeft :size="15" />
              {{ syncing ? "Bijwerken…" : "Synchroniseren" }}
            </button>
          </div>
          <section
            v-if="!connected"
            class="mb-5 rounded-xl border border-slate-200/80 bg-white p-7 sm:p-10">
            <div class="mx-auto max-w-[470px] text-center">
              <span
                class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#edf4ee] text-[#54735c]"
                ><Landmark :size="22"
              /></span>
              <h2 class="mt-5 text-[18px] font-semibold tracking-[-.4px]">
                Koppel je zakelijke rekening
              </h2>
              <p
                class="mx-auto mt-2 max-w-[390px] text-[12px] leading-relaxed text-slate-500">
                Zie je transacties op één plek en houd grip op je cashflow. In
                deze preview is de koppeling een demo.
              </p>
              <button
                class="primary-button mt-5 inline-flex h-10 items-center gap-2 rounded-lg px-4 text-[12px] font-semibold text-white"
                @click="connectBank">
                <Landmark :size="15" /> Probeer demo-koppeling
              </button>
              <p class="mt-4 text-[10px] text-slate-400">
                Geen echte bankgegevens worden opgehaald of opgeslagen.
              </p>
            </div>
          </section>
          <section
            v-else
            class="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#dfe8df] bg-[#f1f6f1] px-5 py-4">
            <div class="flex items-center gap-3">
              <span
                class="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#4c7656]"
                ><CheckCheck :size="17"
              /></span>
              <div>
                <h2 class="text-[12px] font-semibold">
                  Zakelijke rekening gekoppeld
                  <span
                    class="ml-1.5 inline-flex h-1.5 w-1.5 rounded-full bg-[#5b9466]"></span>
                </h2>
                <p class="mt-1 text-[10px] text-slate-500">
                  Demo rekening •••• 4821 · laatst bijgewerkt zojuist
                </p>
              </div>
            </div>
            <button
              class="text-[10px] font-semibold text-slate-500"
              @click="
                connected = false;
                notify('Demo-bankrekening ontkoppeld.');
              ">
              Ontkoppelen
            </button>
          </section>
          <div class="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div
              class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
              <p class="text-[11px] text-slate-500">Banksaldo</p>
              <p class="mt-3 text-[22px] font-semibold">
                {{ connected ? "€ 8.420,60" : "—" }}
              </p>
            </div>
            <div
              class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
              <p class="text-[11px] text-slate-500">Inkomsten deze maand</p>
              <p class="mt-3 text-[22px] font-semibold">
                {{ connected ? "€ 6.240,00" : "—" }}
              </p>
            </div>
            <div
              class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
              <p class="text-[11px] text-slate-500">Uitgaven deze maand</p>
              <p class="mt-3 text-[22px] font-semibold">
                {{ connected ? "€ 1.284,30" : "—" }}
              </p>
            </div>
          </div>
          <section
            class="overflow-hidden rounded-xl border border-slate-200/80 bg-white">
            <div
              class="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 class="text-[13px] font-semibold">Transacties</h2>
                <p class="mt-1 text-[10px] text-slate-400">
                  {{
                    connected
                      ? "Voorbeeldtransacties"
                      : "Koppel je rekening om transacties te bekijken"
                  }}
                </p>
              </div>
              <button
                class="text-[10px] font-semibold text-[#507258]"
                @click="
                  notify(
                    'Transacties koppelen automatisch aan je administratie in een volgende versie.',
                  )
                ">
                Regels beheren
              </button>
            </div>
            <div v-if="connected" class="divide-y divide-slate-100 px-5">
              <div
                v-for="transaction in transactions"
                :key="`${transaction.title}-${transaction.detail}`"
                class="flex items-center gap-3 py-3">
                <span
                  class="transaction-avatar"
                  :class="`avatar-${transaction.color}`"
                  >{{ transaction.icon }}</span
                >
                <span class="min-w-0 flex-1"
                  ><span class="block text-[11px] font-medium">{{
                    transaction.title
                  }}</span
                  ><span class="mt-0.5 block text-[10px] text-slate-400">{{
                    transaction.detail
                  }}</span></span
                >
                <span
                  class="text-[11px] font-semibold"
                  :class="
                    transaction.amount > 0 ? 'text-[#4d7457]' : 'text-slate-700'
                  "
                  >{{
                    transaction.amount
                      ? `${transaction.amount > 0 ? "+" : "−"}${money(Math.abs(transaction.amount))}`
                      : "—"
                  }}</span
                >
              </div>
            </div>
            <div
              v-else
              class="px-5 py-12 text-center text-[11px] text-slate-400">
              Nog geen bankrekening gekoppeld.
            </div>
          </section>
          <p class="mt-4 flex items-center gap-1.5 text-[10px] text-slate-400">
            <CircleHelp :size="13" /> Een echte bankkoppeling vereist een
            PSD2-provider en aanvullende configuratie.
          </p>
        </template>

        <template v-else-if="activePage === 'Klanten'">
          <div class="mb-7 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p class="mb-1.5 text-[11px] font-medium text-slate-400">
                RELATIES
              </p>
              <h1 class="text-[27px] font-semibold tracking-[-1.1px]">
                Klanten & leveranciers
              </h1>
              <p class="mt-1 text-[13px] text-slate-500">
                Beheer de externen die je aan debiteuren- en
                crediteurenboekingen koppelt.
              </p>
            </div>
            <button
              class="primary-button flex h-10 items-center gap-2 rounded-lg px-4 text-[12px] font-semibold text-white"
              @click="
                externalFormError = '';
                showExternalModal = true;
              ">
              <Plus :size="16" /> Nieuwe externe
            </button>
          </div>
          <div class="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div
              class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
              <p class="text-[11px] text-slate-500">Klanten / debiteuren</p>
              <p class="mt-3 text-[22px] font-semibold">
                {{ customerCount }}
                <span class="text-[12px] font-normal text-slate-400"
                  >relaties</span
                >
              </p>
            </div>
            <div
              class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
              <p class="text-[11px] text-slate-500">
                Leveranciers / crediteuren
              </p>
              <p class="mt-3 text-[22px] font-semibold">
                {{ supplierCount }}
                <span class="text-[12px] font-normal text-slate-400"
                  >relaties</span
                >
              </p>
            </div>
          </div>
          <section
            class="overflow-hidden rounded-xl border border-slate-200/80 bg-white">
            <div class="border-b border-slate-100 px-5 py-4">
              <h2 class="text-[13px] font-semibold">Relatiebeheer</h2>
              <p class="mt-1 text-[10px] text-slate-400">
                Deze lijst wordt gebruikt bij boekingen op Debiteuren en
                Crediteuren.
              </p>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full min-w-[560px] text-left">
                <thead>
                  <tr class="table-head">
                    <th>NAAM</th>
                    <th>TYPE</th>
                    <th>E-MAIL</th>
                    <th>GROOTBOEKREKENING</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="party in thirdParties"
                    :key="party.id"
                    class="table-row">
                    <td class="font-medium text-slate-700">{{ party.name }}</td>
                    <td>
                      <span
                        class="status-pill"
                        :class="
                          party.type === 'customer'
                            ? 'pill-openstaand'
                            : 'pill-betaald'
                        "
                        >{{
                          party.type === "customer"
                            ? "Klant / debiteur"
                            : "Leverancier / crediteur"
                        }}</span
                      >
                    </td>
                    <td>{{ party.email || "—" }}</td>
                    <td>
                      {{
                        party.type === "customer"
                          ? "1300 · Debiteuren"
                          : "1400 · Crediteuren"
                      }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </template>

        <template v-else>
          <div class="mb-7">
            <p class="mb-1.5 text-[11px] font-medium text-slate-400">
              HOUDBOEK
            </p>
            <h1 class="text-[27px] font-semibold tracking-[-1.1px]">
              {{ activePage }}
            </h1>
          </div>
          <section
            class="rounded-xl border border-slate-200/80 bg-white px-6 py-14 text-center">
            <span
              class="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[#edf4ee] text-[#54735c]"
              ><component
                :is="
                  activePage === 'Rapportages'
                    ? ArrowUpRight
                    : activePage === 'Instellingen'
                      ? Settings
                      : CircleHelp
                "
                :size="20"
            /></span>
            <h2 class="mt-4 text-[15px] font-semibold">
              {{ activePage }} komt eraan
            </h2>
            <p
              class="mx-auto mt-2 max-w-[370px] text-[12px] leading-relaxed text-slate-500">
              Dit onderdeel is nog niet ingericht in de eerste MVP. Je kunt wel
              alvast facturen maken en de demo-bankkoppeling bekijken.
            </p>
            <button
              class="primary-button mt-5 inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-[11px] font-semibold text-white"
              @click="activePage = 'Overzicht'">
              <ArrowLeft :size="14" /> Terug naar overzicht
            </button>
          </section>
        </template>
      </div>
    </main>

    <Transition name="toast">
      <div
        v-if="toast"
        class="toast-message fixed bottom-5 right-5 z-50 flex max-w-[calc(100vw-40px)] items-center gap-2 rounded-xl bg-[#243d31] px-4 py-3 text-[12px] font-medium text-white shadow-xl">
        <Check :size="15" class="shrink-0 text-[#b8d0b9]" />{{ toast
        }}<button
          class="ml-2 text-white/60 hover:text-white"
          aria-label="Sluiten"
          @click="toast = ''">
          <X :size="14" />
        </button>
      </div>
    </Transition>

    <Transition name="modal">
      <div
        v-if="showJournalModal"
        class="modal-backdrop fixed inset-0 z-40 flex items-center justify-center overflow-y-auto p-4"
        @click.self="showJournalModal = false">
        <section
          class="modal-card my-auto w-full max-w-[760px] rounded-2xl bg-white p-6 shadow-2xl sm:p-7"
          role="dialog"
          aria-modal="true"
          aria-labelledby="journal-modal-title">
          <div class="mb-6 flex items-start justify-between">
            <div>
              <span
                class="flex h-9 w-9 items-center justify-center rounded-xl bg-[#edf4ee] text-[#54735c]"
                ><BookOpen :size="17"
              /></span>
              <h2
                id="journal-modal-title"
                class="mt-4 text-[17px] font-semibold">
                {{
                  editingBookNumber
                    ? "Boeking aanpassen"
                    : "Nieuwe grootboekboeking"
                }}
              </h2>
              <p class="mt-1 text-[11px] text-slate-500">
                Boek debet en credit in balans.
              </p>
            </div>
            <button
              class="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              aria-label="Sluiten"
              @click="showJournalModal = false">
              <X :size="17" />
            </button>
          </div>
          <form class="space-y-5" @submit.prevent="addJournalEntry">
            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label class="form-label"
                >Datum<input
                  v-model="journalForm.date"
                  required
                  type="date"
                  class="form-input"
              /></label>
              <label class="form-label"
                >Boeknummer<input
                  v-model="journalForm.bookNumber"
                  required
                  class="form-input"
                  placeholder="Bijv. BK-2026-006"
              /></label>
              <label class="form-label sm:col-span-2"
                >Omschrijving<input
                  v-model="journalForm.description"
                  required
                  class="form-input"
                  placeholder="Bijv. betaling van klant"
              /></label>
              <label class="form-label sm:col-span-2"
                >Referentie
                <span class="font-normal text-slate-400">(optioneel)</span
                ><input
                  v-model="journalForm.reference"
                  class="form-input"
                  placeholder="Factuurnummer of bankreferentie"
              /></label>
            </div>
            <div class="inline-flex rounded-lg bg-slate-100 p-1">
              <button
                v-if="!editingBookNumber || journalMode === 'single'"
                type="button"
                class="rounded-md px-3 py-1.5 text-[10px] font-medium"
                :class="
                  journalMode === 'single'
                    ? 'bg-white text-slate-800 shadow-sm'
                    : 'text-slate-500'
                "
                @click="
                  journalMode = 'single';
                  journalFormError = '';
                ">
                Eén regel
              </button>
              <button
                type="button"
                class="rounded-md px-3 py-1.5 text-[10px] font-medium"
                :class="
                  journalMode === 'split'
                    ? 'bg-white text-slate-800 shadow-sm'
                    : 'text-slate-500'
                "
                @click="
                  journalMode = 'split';
                  journalFormError = '';
                ">
                Meerdere regels
              </button>
            </div>
            <p
              v-if="journalMode === 'single'"
              class="text-[10px] text-slate-500">
              De btw wordt automatisch uitgesplitst naar Btw te vorderen of Btw
              af te dragen.
            </p>
            <p v-else class="text-[10px] text-slate-500">
              In deze stand voer je btw- en andere splitsingen zelf als
              grootboekregels in; het btw-percentage wordt bij de boeking
              bewaard.
            </p>
            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label class="form-label"
                >BTW %
                <select v-model="journalForm.vatRate" class="form-input">
                  <option value="0">0%</option>
                  <option value="9">9%</option>
                  <option value="21">21%</option>
                </select>
              </label>
              <label class="form-label"
                >Bedrag ingevoerd als
                <select
                  v-model="journalForm.amountIncludesVat"
                  class="form-input">
                  <option :value="true">Inclusief btw</option>
                  <option :value="false">Exclusief btw</option>
                </select>
              </label>
            </div>
            <div
              v-if="journalMode === 'single'"
              class="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label class="form-label"
                >Debetrekening
                <select
                  v-model="journalForm.debitAccount"
                  class="form-input"
                  @change="onQuickAccountChange('debit')">
                  <option
                    v-for="account in ledgerAccounts"
                    :key="account.code"
                    :value="account.code">
                    {{ account.code }} — {{ account.name }}
                  </option>
                </select>
              </label>
              <label class="form-label"
                >Creditrekening
                <select
                  v-model="journalForm.creditAccount"
                  class="form-input"
                  @change="onQuickAccountChange('credit')">
                  <option
                    v-for="account in ledgerAccounts"
                    :key="account.code"
                    :value="account.code">
                    {{ account.code }} — {{ account.name }}
                  </option>
                </select>
              </label>
              <label class="form-label sm:col-span-2"
                >Bedrag<input
                  v-model="journalForm.amount"
                  required
                  type="number"
                  min="0.01"
                  step="0.01"
                  class="form-input"
                  placeholder="0,00"
              /></label>
              <label
                v-if="externalsForAccount(journalForm.debitAccount).length"
                class="form-label"
                >Klant / leverancier bij debet
                <select
                  v-model="journalForm.debitExternalId"
                  class="form-input">
                  <option value="">Selecteer externe</option>
                  <option
                    v-for="party in externalsForAccount(
                      journalForm.debitAccount,
                    )"
                    :key="party.id"
                    :value="party.id">
                    {{ party.name }}
                  </option>
                </select>
              </label>
              <label
                v-if="externalsForAccount(journalForm.creditAccount).length"
                class="form-label"
                >Klant / leverancier bij credit
                <select
                  v-model="journalForm.creditExternalId"
                  class="form-input">
                  <option value="">Selecteer externe</option>
                  <option
                    v-for="party in externalsForAccount(
                      journalForm.creditAccount,
                    )"
                    :key="party.id"
                    :value="party.id">
                    {{ party.name }}
                  </option>
                </select>
              </label>
              <div
                class="flex items-center justify-between rounded-lg bg-[#f7f8f6] px-3.5 py-3 text-[10px] sm:col-span-2">
                <span class="text-slate-500"
                  >Debet
                  <strong class="ml-1 text-slate-800">{{
                    money(draftDebits)
                  }}</strong></span
                >
                <span class="text-slate-500"
                  >Credit
                  <strong class="ml-1 text-slate-800">{{
                    money(draftCredits)
                  }}</strong></span
                >
                <span class="text-slate-500"
                  >BTW
                  <strong class="ml-1 text-slate-800">{{
                    money(draftVatAmount)
                  }}</strong></span
                >
                <span class="flex items-center gap-1 text-[#54735c]"
                  ><Check :size="13" /> In balans</span
                >
              </div>
            </div>
            <template v-else>
              <div class="overflow-x-auto rounded-lg border border-slate-200">
                <table class="w-full min-w-[780px] text-left">
                  <thead>
                    <tr class="table-head">
                      <th>GROOTBOEKREKENING</th>
                      <th>KLANT / LEVERANCIER</th>
                      <th>DEBET (€)</th>
                      <th>CREDIT (€)</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="(line, index) in journalForm.lines"
                      :key="index"
                      class="border-t border-slate-100">
                      <td class="p-2.5">
                        <select
                          v-model="line.account"
                          class="journal-input w-full"
                          @change="onJournalAccountChange(line)">
                          <option
                            v-for="account in ledgerAccounts"
                            :key="account.code"
                            :value="account.code">
                            {{ account.code }} — {{ account.name }}
                          </option>
                        </select>
                      </td>
                      <td class="p-2.5">
                        <select
                          v-if="externalsForAccount(line.account).length"
                          v-model="line.externalId"
                          class="journal-input w-full"
                          :aria-required="
                            accountForCode(line.account)?.externalRequired ??
                            false
                          "
                          aria-label="Klant of leverancier">
                          <option value="">
                            {{
                              accountForCode(line.account)?.externalRequired
                                ? "Selecteer verplicht"
                                : "Geen externe"
                            }}
                          </option>
                          <option
                            v-for="party in externalsForAccount(line.account)"
                            :key="party.id"
                            :value="party.id">
                            {{ party.name }}
                          </option>
                        </select>
                        <span v-else class="px-2 text-[10px] text-slate-300"
                          >—</span
                        >
                      </td>
                      <td class="p-2.5">
                        <input
                          v-model="line.debit"
                          type="number"
                          min="0"
                          step="0.01"
                          class="journal-input w-full text-right"
                          placeholder="0,00"
                          aria-label="Debetbedrag" />
                      </td>
                      <td class="p-2.5">
                        <input
                          v-model="line.credit"
                          type="number"
                          min="0"
                          step="0.01"
                          class="journal-input w-full text-right"
                          placeholder="0,00"
                          aria-label="Creditbedrag" />
                      </td>
                      <td class="w-10 p-2">
                        <button
                          type="button"
                          class="table-action"
                          :disabled="journalForm.lines.length <= 2"
                          aria-label="Regel verwijderen"
                          @click="removeJournalLine(index)">
                          <X :size="14" />
                        </button>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div class="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  class="flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-[10px] font-medium text-slate-600 hover:bg-slate-50"
                  @click="addJournalLine">
                  <Plus :size="13" /> Regel toevoegen
                </button>
                <div class="flex gap-5 text-[10px]">
                  <span class="text-slate-500"
                    >Debet
                    <strong class="ml-1 text-slate-800">{{
                      money(draftDebits)
                    }}</strong></span
                  ><span class="text-slate-500"
                    >Credit
                    <strong class="ml-1 text-slate-800">{{
                      money(draftCredits)
                    }}</strong></span
                  >
                </div>
              </div>
            </template>
            <p
              v-if="journalFormError"
              class="rounded-lg bg-[#fbf1e9] px-3 py-2 text-[10px] font-medium text-[#a46e48]">
              {{ journalFormError }}
            </p>
            <div class="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                class="h-9 rounded-lg border border-slate-200 px-3.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                @click="showJournalModal = false">
                Annuleren
              </button>
              <button
                type="submit"
                class="primary-button flex h-9 items-center gap-2 rounded-lg px-3.5 text-[11px] font-semibold text-white">
                <Check :size="14" />
                {{
                  editingBookNumber ? "Wijzigingen opslaan" : "Boeking opslaan"
                }}
              </button>
            </div>
          </form>
        </section>
      </div>
    </Transition>

    <Transition name="modal">
      <div
        v-if="showExternalModal"
        class="modal-backdrop fixed inset-0 z-40 flex items-center justify-center p-4"
        @click.self="showExternalModal = false">
        <section
          class="modal-card w-full max-w-[460px] rounded-2xl bg-white p-6 shadow-2xl sm:p-7"
          role="dialog"
          aria-modal="true"
          aria-labelledby="external-modal-title">
          <div class="mb-6 flex items-start justify-between">
            <div>
              <span
                class="flex h-9 w-9 items-center justify-center rounded-xl bg-[#edf4ee] text-[#54735c]"
                ><UsersRound :size="17"
              /></span>
              <h2
                id="external-modal-title"
                class="mt-4 text-[17px] font-semibold">
                Nieuwe klant of leverancier
              </h2>
              <p class="mt-1 text-[11px] text-slate-500">
                Daarna selecteer je deze bij Debiteuren- of
                Crediteurenboekingen.
              </p>
            </div>
            <button
              class="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              aria-label="Sluiten"
              @click="showExternalModal = false">
              <X :size="17" />
            </button>
          </div>
          <form class="space-y-4" @submit.prevent="addExternal">
            <label class="form-label"
              >Naam<input
                v-model="externalForm.name"
                required
                class="form-input"
                placeholder="Bedrijfsnaam"
            /></label>
            <label class="form-label"
              >Type
              <select v-model="externalForm.type" class="form-input">
                <option value="customer">Klant / debiteur</option>
                <option value="supplier">Leverancier / crediteur</option>
              </select>
            </label>
            <label class="form-label"
              >E-mailadres
              <span class="font-normal text-slate-400">(optioneel)</span
              ><input
                v-model="externalForm.email"
                type="email"
                class="form-input"
                placeholder="boekhouding@bedrijf.nl"
            /></label>
            <p
              v-if="externalFormError"
              class="rounded-lg bg-[#fbf1e9] px-3 py-2 text-[10px] font-medium text-[#a46e48]">
              {{ externalFormError }}
            </p>
            <div class="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                class="h-9 rounded-lg border border-slate-200 px-3.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                @click="showExternalModal = false">
                Annuleren
              </button>
              <button
                type="submit"
                class="primary-button flex h-9 items-center gap-2 rounded-lg px-3.5 text-[11px] font-semibold text-white">
                <Plus :size="14" /> Relatie toevoegen
              </button>
            </div>
          </form>
        </section>
      </div>
    </Transition>

    <Transition name="modal">
      <div
        v-if="emailInvoice"
        class="modal-backdrop fixed inset-0 z-40 flex items-center justify-center p-4"
        @click.self="emailInvoice = null">
        <section
          class="modal-card w-full max-w-[460px] rounded-2xl bg-white p-6 shadow-2xl sm:p-7"
          role="dialog"
          aria-modal="true"
          aria-labelledby="email-modal-title">
          <div class="mb-6 flex items-start justify-between">
            <div>
              <span
                class="flex h-9 w-9 items-center justify-center rounded-xl bg-[#edf4ee] text-[#54735c]"
                ><Mail :size="17"
              /></span>
              <h2 id="email-modal-title" class="mt-4 text-[17px] font-semibold">
                Factuur mailen
              </h2>
              <p class="mt-1 text-[11px] text-slate-500">
                {{ emailInvoice.number }} · {{ money(emailInvoice.amount) }}
              </p>
            </div>
            <button
              class="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              aria-label="Sluiten"
              @click="emailInvoice = null">
              <X :size="17" />
            </button>
          </div>
          <form class="space-y-4" @submit.prevent="sendInvoice">
            <label class="form-label"
              >E-mailadres ontvanger<input
                v-model="emailRecipient"
                required
                type="email"
                class="form-input"
                placeholder="klant@bedrijf.nl"
            /></label>
            <div class="rounded-lg border border-slate-100 bg-slate-50 p-3.5">
              <p class="text-[10px] font-semibold text-slate-700">
                Voorbeeld e-mail
              </p>
              <p class="mt-2 text-[10px] text-slate-500">
                Onderwerp: Factuur {{ emailInvoice.number }} van Jeroen de Vries
              </p>
              <p class="mt-1 text-[10px] leading-relaxed text-slate-500">
                In deze demo wordt geen e-mail verstuurd. De factuur krijgt na
                bevestigen de status ‘Verzonden’.
              </p>
            </div>
            <div class="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                class="h-9 rounded-lg border border-slate-200 px-3.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                @click="emailInvoice = null">
                Annuleren
              </button>
              <button
                type="submit"
                class="primary-button flex h-9 items-center gap-2 rounded-lg px-3.5 text-[11px] font-semibold text-white">
                <Mail :size="14" /> Bevestig demo
              </button>
            </div>
          </form>
        </section>
      </div>
    </Transition>

    <Transition name="modal">
      <div
        v-if="showInvoiceModal"
        class="modal-backdrop fixed inset-0 z-40 flex items-center justify-center p-4"
        @click.self="showInvoiceModal = false">
        <section
          class="modal-card my-auto max-h-[calc(100vh-32px)] w-full max-w-[850px] overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl sm:p-7"
          role="dialog"
          aria-modal="true"
          aria-labelledby="invoice-modal-title">
          <div class="mb-6 flex items-start justify-between">
            <div>
              <span
                class="flex h-9 w-9 items-center justify-center rounded-xl bg-[#edf4ee] text-[#54735c]"
                ><FilePlus2 :size="17"
              /></span>
              <h2
                id="invoice-modal-title"
                class="mt-4 text-[17px] font-semibold">
                {{
                  editingInvoiceNumber ? "Factuur aanpassen" : "Nieuwe factuur"
                }}
              </h2>
              <p class="mt-1 text-[11px] text-slate-500">
                Factuurregels worden direct op Debiteuren en de gekozen
                tegenrekeningen geboekt.
              </p>
            </div>
            <button
              class="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              aria-label="Sluiten"
              @click="showInvoiceModal = false">
              <X :size="17" />
            </button>
          </div>
          <form class="space-y-4" @submit.prevent="addInvoice">
            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <label class="form-label"
                >Klant / debiteur
                <select
                  v-model="invoiceForm.customerId"
                  required
                  class="form-input"
                  @change="updateInvoiceEmail">
                  <option value="" disabled>Selecteer een klant</option>
                  <option
                    v-for="customer in customers"
                    :key="customer.id"
                    :value="customer.id">
                    {{ customer.name }}
                  </option>
                </select>
              </label>
              <label class="form-label"
                >Factuurdatum<input
                  v-model="invoiceForm.date"
                  required
                  type="date"
                  class="form-input"
              /></label>
              <label class="form-label"
                >Factuurnummer<input
                  v-model="invoiceForm.number"
                  required
                  readonly
                  class="form-input bg-slate-50"
              /></label>
              <label class="form-label"
                >E-mailadres<input
                  v-model="invoiceForm.email"
                  type="email"
                  class="form-input"
                  placeholder="Automatisch uit klantkaart"
              /></label>
            </div>
            <section class="overflow-x-auto rounded-lg border border-slate-200">
              <table class="w-full min-w-[700px] text-left">
                <thead>
                  <tr class="table-head">
                    <th>OMSCHRIJVING</th>
                    <th>TEGENREKENING</th>
                    <th>BEDRAG EXCL. BTW</th>
                    <th>BTW %</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="(line, index) in invoiceForm.lines"
                    :key="index"
                    class="border-t border-slate-100">
                    <td class="p-2.5">
                      <input
                        v-model="line.description"
                        required
                        class="journal-input w-full"
                        placeholder="Omschrijving"
                        aria-label="Factuurregel omschrijving" />
                    </td>
                    <td class="p-2.5">
                      <select
                        v-model="line.account"
                        required
                        class="journal-input w-full"
                        aria-label="Tegenrekening">
                        <option
                          v-for="account in salesAccounts"
                          :key="account.code"
                          :value="account.code">
                          {{ account.code }} — {{ account.name }}
                        </option>
                      </select>
                    </td>
                    <td class="p-2.5">
                      <input
                        v-model="line.amount"
                        required
                        type="number"
                        min="0.01"
                        step="0.01"
                        class="journal-input w-full text-right"
                        placeholder="0,00"
                        aria-label="Bedrag exclusief btw" />
                    </td>
                    <td class="p-2.5">
                      <select
                        v-model="line.vatRate"
                        class="journal-input w-full"
                        aria-label="Btw percentage">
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
            <div class="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                class="flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-[10px] font-medium text-slate-600 hover:bg-slate-50"
                @click="addInvoiceLine">
                <Plus :size="13" /> Factuurregel toevoegen
              </button>
              <div
                class="flex flex-wrap justify-end gap-x-5 gap-y-1 text-[10px]">
                <span class="text-slate-500"
                  >Excl. btw
                  <strong class="ml-1 text-slate-800">{{
                    money(invoiceNetTotal)
                  }}</strong></span
                >
                <span class="text-slate-500"
                  >Btw
                  <strong class="ml-1 text-slate-800">{{
                    money(invoiceVatTotal)
                  }}</strong></span
                >
                <span class="text-slate-700"
                  >Totaal
                  <strong class="ml-1">{{
                    money(invoiceGrossTotal)
                  }}</strong></span
                >
              </div>
            </div>
            <p
              v-if="invoiceFormError"
              class="rounded-lg bg-[#fbf1e9] px-3 py-2 text-[10px] font-medium text-[#a46e48]">
              {{ invoiceFormError }}
            </p>
            <div class="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                class="h-9 rounded-lg border border-slate-200 px-3.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                @click="showInvoiceModal = false">
                Annuleren
              </button>
              <button
                type="submit"
                class="primary-button flex h-9 items-center gap-2 rounded-lg px-3.5 text-[11px] font-semibold text-white">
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
  </div>
</template>
