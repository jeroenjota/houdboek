<script setup>
import { computed, onMounted, provide, reactive, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Download,
  FilePlus2,
  FileText,
  Landmark,
  LayoutDashboard,
  Mail,
  Menu,
  MoreHorizontal,
  Plus,
  Settings,
  Sparkles,
  UsersRound,
  Wallet,
  X,
} from "@lucide/vue";

const route = useRoute();
const router = useRouter();
const activePage = computed(() => route.meta.label ?? "Overzicht");
const navigate = (label) => {
  const paths = {
    Overzicht: "/overzicht",
    Facturen: "/facturen",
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
const editingInvoiceNumber = ref("");
const showJournalModal = ref(false);
const showExternalModal = ref(false);
const journalQuery = ref("");
const journalFormError = ref("");
const journalMode = ref("single");
const editingBookNumber = ref("");
const externalForm = ref({ name: "", type: "customer", contact: "", email: "" });
const externalFormError = ref("");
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
    { account: "", debit: "", credit: "" },
    { account: "", debit: "", credit: "" },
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
  lines: [{ description: "", account: "", amount: "", vatRate: "21" }],
});
const customers = computed(() =>
  externen.value.filter(
    (party) => party.type === "customer" || party.type === "both",
  ),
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
const transactions = ref([]);

const ledgerAccounts = reactive([]);
const salesAccounts = computed(() =>
  ledgerAccounts.filter((account) => account.vatDirection === "output"),
);
const externen = ref([]);
const ledgerEntries = ref([]);

const navItems = [
  { label: "Overzicht", icon: LayoutDashboard },
  { label: "Facturen", icon: FileText },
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
const externalsForAccount = (code) => {
  const type = accountForCode(code)?.externalType;
  return type
    ? externen.value.filter(
        (party) => party.type === type || party.type === "both",
      )
    : [];
};
const partyName = (id) =>
  externen.value.find((party) => party.id === id)?.name ?? "";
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
      (party) => party.type === "customer" || party.type === "both",
    ).length,
);
const supplierCount = computed(
  () =>
    externen.value.filter(
      (party) => party.type === "supplier" || party.type === "both",
    ).length,
);
const externalBalances = computed(() =>
  externen.value.flatMap((party) => {
    const accountCodes =
      party.type === "both"
        ? ["1300", "1400"]
        : [party.type === "customer" ? "1300" : "1400"];
    return accountCodes.map((accountCode) => {
      const isCustomerAccount = accountCode === "1300";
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
        key: `${party.id}-${accountCode}`,
        accountCode,
        balance: isCustomerAccount
          ? totals.debit - totals.credit
          : totals.credit - totals.debit,
        hasEntries: totals.entries > 0,
      };
    });
  }),
);
const debtorOpenTotal = computed(() =>
  externalBalances.value
    .filter((party) => party.accountCode === "1300")
    .reduce((sum, party) => sum + Math.max(party.balance, 0), 0),
);
const creditorOpenTotal = computed(() =>
  externalBalances.value
    .filter((party) => party.accountCode === "1400")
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
    account: salesAccounts.value[0]?.code ?? "",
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
        account: salesAccounts.value[0]?.code ?? "",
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

async function addInvoice() {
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
    if (Number.isInteger(Number(customer.id))) {
      try {
        await apiRequest("/facturen", {
          method: "POST",
          body: JSON.stringify({
            factuurnummer: number,
            klant_id: Number(customer.id),
            ontvanger_email: invoiceForm.value.email.trim(),
            factuurdatum: invoiceForm.value.date,
            vervaldatum: dueDateIso,
            status: "draft",
            subtotaal: invoiceNetTotal.value,
            btw_totaal: invoiceVatTotal.value,
            totaal: invoiceGrossTotal.value,
            regels: items.map((line) => ({
              omschrijving: line.description,
              rekeningcode: line.account,
              netto_bedrag: line.netAmount,
              btw_percentage: line.vatRate,
              btw_bedrag: line.vatAmount,
            })),
          }),
        });
      } catch (error) {
        console.warn("Factuur kon niet in de database worden opgeslagen:", error.message);
      }
    }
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

async function addExternal() {
  const name = externalForm.value.name.trim();
  if (!name) return;
  const alreadyExists = externen.value.some(
    (party) =>
      party.type === externalForm.value.type &&
      party.name.toLowerCase() === name.toLowerCase(),
  );
  if (alreadyExists) {
    externalFormError.value = "Deze klant of leverancier staat al in de lijst.";
    return;
  }
  const localParty = {
    id: `ext-${Date.now()}-${externen.value.length + 1}`,
    name,
    type: externalForm.value.type,
    contact: externalForm.value.contact.trim(),
    email: externalForm.value.email.trim(),
  };
  try {
    const saved = await apiRequest("/externen", {
      method: "POST",
      body: JSON.stringify({
        naam: name,
        relatietype: {
          customer: "klant",
          supplier: "leverancier",
          both: "beide",
        }[externalForm.value.type],
        contactpersoon: externalForm.value.contact.trim(),
        emailadres: externalForm.value.email.trim(),
      }),
    });
    localParty.id = saved.id;
  } catch (error) {
    console.warn("Externe kon niet worden opgeslagen:", error.message);
  }
  externen.value.push(localParty);
  showExternalModal.value = false;
  externalForm.value = { name: "", type: "customer", contact: "", email: "" };
  externalFormError.value = "";
  notify(
    "Externe toegevoegd. Je kunt deze nu koppelen aan grootboekboekingen.",
  );
}

function addJournalLine() {
  journalForm.value.lines.push({ account: "", debit: "", credit: "" });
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
    debitAccount: "",
    creditAccount: "",
    amount: "",
    vatRate: "21",
    amountIncludesVat: true,
    debitExternalId: "",
    creditExternalId: "",
    lines: [
      { account: "", debit: "", credit: "" },
      { account: "", debit: "", credit: "" },
    ],
  };
  journalFormError.value = "";
}

async function addJournalEntry() {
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
    try {
      await apiRequest("/journaalposten", {
        method: "POST",
        body: JSON.stringify({
          boekdatum: updatedEntry.date,
          boeknummer: updatedEntry.number,
          omschrijving: updatedEntry.description,
          regels: updatedEntry.lines.map((line) => ({
            rekeningcode: line.account,
            externe_id: Number.isInteger(Number(line.externalId))
              ? Number(line.externalId)
              : null,
            omschrijving: line.description || "",
            debet_bedrag: line.debit,
            credit_bedrag: line.credit,
            btw_percentage: line.vatRate ?? null,
          })),
        }),
      });
    } catch (error) {
      console.warn("Boeking kon niet in de database worden opgeslagen:", error.message);
      journalFormError.value = error.message;
    }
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
  const externalType =
    account.rekeningcode === "DEBA"
      ? "customer"
      : account.rekeningcode === "CRED"
        ? "supplier"
        : undefined;
  return {
    id: account.id,
    code: account.rekeningcode,
    name: account.naam,
    category: account.categorie,
    categoryLabel: account.categorie === "BALANS" ? "Balans" : "Winst & verlies",
    normalSide: account.normale_zijde,
    beginningBalance: Number(account.beginstand ?? 0),
    group: account.groep,
    externalType,
    externalRequired: Boolean(account.externe_verplicht),
    vatDirection: name.includes("OPBRENGST") || name.includes("OMZET")
      ? "output"
      : account.categorie === "W&V"
        ? "input"
        : undefined,
  };
}

async function updateLedgerAccount(account) {
  const saved = await apiRequest(`/grootboekrekeningen/${account.id}`, {
    method: "PATCH",
    body: JSON.stringify({
      rekeningcode: account.code,
      naam: account.name,
      categorie: account.category,
      normale_zijde: account.normalSide,
      externe_verplicht: account.externalRequired,
      beginstand: account.beginningBalance,
    }),
  });
  const index = ledgerAccounts.findIndex((item) => item.id === saved.id);
  if (index < 0) throw new Error("Grootboekrekening niet meer beschikbaar.");
  ledgerAccounts.splice(index, 1, mapLedgerAccount(saved));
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

onMounted(async () => {
  try {
    const data = await apiRequest("/startgegevens");

    if (data.grootboekrekeningen?.length) {
      ledgerAccounts.splice(
        0,
        ledgerAccounts.length,
        ...data.grootboekrekeningen.map(mapLedgerAccount),
      );
    }

    if (data.externen?.length) {
      externen.value = data.externen.map((party) => ({
        id: party.id,
        name: party.naam,
        type: {
          klant: "customer",
          leverancier: "supplier",
          beide: "both",
        }[party.relatietype] || "customer",
        contact: party.contactpersoon || "",
        email: party.emailadres || "",
      }));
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
          vatRate: line.btw_percentage,
          vatAmount: line.btw_bedrag,
          total: Number(line.netto_bedrag) + Number(line.btw_bedrag),
        });
        linesByInvoice.set(line.factuur_id, lines);
      }
      invoices.value = data.facturen.map((invoice) => ({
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
        });
        linesByEntry.set(line.journaalpost_id, lines);
      }
      ledgerEntries.value = data.journaalposten.map((entry) => ({
        number: entry.boeknummer,
        date: entry.boekdatum.slice(0, 10),
        description: entry.omschrijving,
        reference: "—",
        vatRate: 0,
        amountIncludesVat: false,
        entryMode: "journal",
        lines: linesByEntry.get(entry.id) || [],
      }));
    }
  } catch (error) {
    console.warn("Databasegegevens konden niet worden geladen:", error.message);
  }

  try {
    companyDetails.value = await apiRequest("/bedrijfsgegevens");
  } catch (error) {
    companyDetailsLoadError.value = error.message;
    console.warn("Bedrijfsgegevens konden niet worden geladen:", error.message);
  } finally {
    companyDetailsLoading.value = false;
  }
});

provide("bookkeeping", {
  activePage,
  navigate,
  mobileMenuOpen,
  query,
  showInvoiceModal,
  editingInvoiceNumber,
  showJournalModal,
  showExternalModal,
  journalQuery,
  journalFormError,
  journalMode,
  editingBookNumber,
  externalForm,
  externalFormError,
  journalForm,
  emailInvoice,
  emailRecipient,
  connected,
  syncing,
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
  transactions,
  ledgerAccounts,
  updateLedgerAccount,
  removeLedgerAccount,
  salesAccounts,
  externen,
  ledgerEntries,
  navItems,
  companyDetails,
  companyDetailsLoading,
  companyDetailsLoadError,
  updateCompanyDetails,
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
  resetJournalForm,
  addJournalEntry,
  connectBank,
  syncBank,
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

    <Transition name="modal">
      <div
        v-if="showJournalModal"
        class="modal-backdrop fixed inset-0 z-40 flex items-center justify-center overflow-y-auto p-4"
        @click.self="showJournalModal = false">
        <section
          class="modal-card max-w-190 my-auto w-full rounded-2xl bg-white p-6 shadow-2xl sm:p-7"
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
              <p class="text-(--color-surface) mt-1 text-xs">
                Boek debet en credit in balans.
              </p>
            </div>
            <button
              class="text-(--color-surface) hover:bg-(--color-hover) rounded-lg p-1.5"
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
                <span class="text-(--color-surface) font-normal">(optioneel)</span
                ><input
                  v-model="journalForm.reference"
                  class="form-input"
                  placeholder="Factuurnummer of bankreferentie"
              /></label>
            </div>
            <div class="bg-(--color-hover) inline-flex rounded-lg p-1">
              <button
                v-if="!editingBookNumber || journalMode === 'single'"
                type="button"
                class="rounded-md px-3 py-1.5 text-xs font-medium"
                :class="
                  journalMode === 'single'
                    ? 'bg-white text-(--color-surface) shadow-xs'
                    : 'text-(--color-surface)'
                "
                @click="
                  journalMode = 'single';
                  journalFormError = '';
                ">
                Eén regel
              </button>
              <button
                type="button"
                class="rounded-md px-3 py-1.5 text-xs font-medium"
                :class="
                  journalMode === 'split'
                    ? 'bg-white text-(--color-surface) shadow-xs'
                    : 'text-(--color-surface)'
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
              class="text-(--color-surface) text-xs">
              De btw wordt automatisch uitgesplitst naar Btw te vorderen of Btw
              af te dragen.
            </p>
            <p v-else class="text-(--color-surface) text-xs">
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
                class="flex items-center justify-between rounded-lg bg-[#f7f8f6] px-3.5 py-3 text-xs sm:col-span-2">
                <span class="text-(--color-surface)"
                  >Debet
                  <strong class="text-(--color-surface) ml-1">{{
                    money(draftDebits)
                  }}</strong></span
                >
                <span class="text-(--color-surface)"
                  >Credit
                  <strong class="text-(--color-surface) ml-1">{{
                    money(draftCredits)
                  }}</strong></span
                >
                <span class="text-(--color-surface)"
                  >BTW
                  <strong class="text-(--color-surface) ml-1">{{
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
                <table class="min-w-195 w-full text-left">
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
                        <span v-else class="text-(--color-surface) px-2 text-xs"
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
                  class="text-(--color-surface) hover:bg-(--color-hover) flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium"
                  @click="addJournalLine">
                  <Plus :size="13" /> Regel toevoegen
                </button>
                <div class="flex gap-5 text-xs">
                  <span class="text-(--color-surface)"
                    >Debet
                    <strong class="text-(--color-surface) ml-1">{{
                      money(draftDebits)
                    }}</strong></span
                  ><span class="text-(--color-surface)"
                    >Credit
                    <strong class="text-(--color-surface) ml-1">{{
                      money(draftCredits)
                    }}</strong></span
                  >
                </div>
              </div>
            </template>
            <p
              v-if="journalFormError"
              class="rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs font-medium text-[#a46e48]">
              {{ journalFormError }}
            </p>
            <div class="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                class="text-(--color-surface) hover:bg-(--color-hover) h-9 rounded-lg border border-slate-200 px-3.5 text-xs font-medium"
                @click="showJournalModal = false">
                Annuleren
              </button>
              <button
                type="submit"
                class="primary-button text-(--color-surface) flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs font-semibold">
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
          class="modal-card max-w-115 w-full rounded-2xl bg-white p-6 shadow-2xl sm:p-7"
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
              <p class="text-(--color-surface) mt-1 text-xs">
                Daarna selecteer je deze bij Debiteuren- of
                Crediteurenboekingen.
              </p>
            </div>
            <button
              class="text-(--color-surface) hover:bg-(--color-hover) rounded-lg p-1.5"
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
                <option value="both">Beide</option>
              </select>
            </label>
            <label class="form-label"
              >E-mailadres
              <span class="text-(--color-surface) font-normal">(optioneel)</span
              ><input
                v-model="externalForm.email"
                type="email"
                class="form-input"
                placeholder="boekhouding@bedrijf.nl"
            /></label>
            <label class="form-label"
              >Contactpersoon
              <span class="text-(--color-surface) font-normal">(optioneel)</span
              ><input
                v-model="externalForm.contact"
                class="form-input"
                placeholder="Naam contactpersoon"
            /></label>
            <p
              v-if="externalFormError"
              class="rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs font-medium text-[#a46e48]">
              {{ externalFormError }}
            </p>
            <div class="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                class="text-(--color-surface) hover:bg-(--color-hover) h-9 rounded-lg border border-slate-200 px-3.5 text-xs font-medium"
                @click="showExternalModal = false">
                Annuleren
              </button>
              <button
                type="submit"
                class="primary-button text-(--color-surface) flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs font-semibold">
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
          class="modal-card max-w-115 w-full rounded-2xl bg-white p-6 shadow-2xl sm:p-7"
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
              <p class="text-(--color-surface) mt-1 text-xs">
                {{ emailInvoice.number }} · {{ money(emailInvoice.amount) }}
              </p>
            </div>
            <button
              class="text-(--color-surface) hover:bg-(--color-hover) rounded-lg p-1.5"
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
            <div class="bg-(--color-hover) rounded-lg border border-slate-100 p-3.5">
              <p class="text-(--color-surface) text-xs font-semibold">
                Voorbeeld e-mail
              </p>
              <p class="text-(--color-surface) mt-2 text-xs">
                Onderwerp: Factuur {{ emailInvoice.number }} van
                {{ companyDetails.bedrijfsnaam || "Bedrijfsnaam" }}
              </p>
              <p class="text-(--color-surface) mt-1 text-xs leading-relaxed">
                In deze demo wordt geen e-mail verstuurd. De factuur krijgt na
                bevestigen de status ‘Verzonden’.
              </p>
            </div>
            <div class="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                class="text-(--color-surface) hover:bg-(--color-hover) h-9 rounded-lg border border-slate-200 px-3.5 text-xs font-medium"
                @click="emailInvoice = null">
                Annuleren
              </button>
              <button
                type="submit"
                class="primary-button text-(--color-surface) flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs font-semibold">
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
          class="modal-card max-w-212.5 my-auto max-h-[calc(100vh-32px)] w-full overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl sm:p-7"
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
              <p class="text-(--color-surface) mt-1 text-xs">
                Factuurregels worden direct op Debiteuren en de gekozen
                tegenrekeningen geboekt.
              </p>
            </div>
            <button
              class="text-(--color-surface) hover:bg-(--color-hover) rounded-lg p-1.5"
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
                  class="form-input bg-(--color-hover)"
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
              <table class="min-w-175 w-full text-left">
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
                class="text-(--color-surface) hover:bg-(--color-hover) flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium"
                @click="addInvoiceLine">
                <Plus :size="13" /> Factuurregel toevoegen
              </button>
              <div
                class="flex flex-wrap justify-end gap-x-5 gap-y-1 text-xs">
                <span class="text-(--color-surface)"
                  >Excl. btw
                  <strong class="text-(--color-surface) ml-1">{{
                    money(invoiceNetTotal)
                  }}</strong></span
                >
                <span class="text-(--color-surface)"
                  >Btw
                  <strong class="text-(--color-surface) ml-1">{{
                    money(invoiceVatTotal)
                  }}</strong></span
                >
                <span class="text-(--color-surface)"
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
            <div class="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                class="text-(--color-surface) hover:bg-(--color-hover) h-9 rounded-lg border border-slate-200 px-3.5 text-xs font-medium"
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
  </div>
</template>
