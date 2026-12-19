export const accountNames = [
  "Aanloopkosten",
  "A-Bike Rental & Tours",
  "Abonnementen",
  "Administratiekosten",
  "Afschrijvingen computers",
  "Afschrijvingen diversen",
  "Afschrijvingen inventaris",
  "Afschrijving Volvo 72-RP-FS (12/60 * 3500) BTW prive: 623",
  "Algemene kosten",
  "Amsterdam Experiences",
  "A'dam Old Course",
  "Benzine",
  "Auto Tolwegen/Overig",
  "Auto onderhoud",
  "Parkeerkosten",
  "Autokosten totaal",
  "Auto verzekering",
  "Auto wassen",
  "Wegenbelasting",
  "Bank NL86 SNSB 0946 2286 63",
  "Bijtelling V70 35% * 3500",
  "Waarborgsom (Ziggo 2017)",
  "BTW forfait 72-RP-FS cat wrd €47.141,1,5%",
  "BTW aftrek kleine ondernemers",
  "BTW te verrekenen",
  "BTW verzamelrekening",
  "Family Burns",
  "Kosten geannuleerde tours",
  "Crediteuren",
  "Cursussen en seminars",
  "Algemene debiteur",
  "Depser Reisen",
  "Diverse vorderingen",
  "Documentatie",
  "Drukwerk en verzendkosten",
  "eHome Travel Group",
  "European Vision Travels",
  "Fooi en Commissie",
  "Oudedags reserve",
  "GetYourGuide",
  "Holland2Go",
  "Het Eerste Bedrijf",
  "Holland Private Tours",
  "HTG Services",
  "Intercruises/TUI",
  "Internet kosten",
  "Bureau K2",
  "Kantoorkosten",
  "Kas",
  "Kosten giro cr/db",
  "Kortingen leveranciers",
  "Kosten tours",
  "Leningen",
  "Lidmaatschappen/contribut",
  "Computers",
  "Divers materiële vaste activa",
  "Inventaris",
  "Kosten museumbezoek",
  "Onderhoudskosten",
  "Opbrengsten advisering",
  "Opbrengsten reis&tourbegeleiding",
  "Opbrengsten cursussen",
  "Opbrengsten diversen",
  "Opdrachten / Te boeken omzet (incl BTW)",
  "Opbrengsten Horeca Services",
  "Opbrengsten installatie hardware",
  "Opbrengsten programmatuur",
  "Overlopende passiva",
  "Kruispost pinpas",
  "Prive opnames/stortingen",
  "Publiciteit en reclame",
  "Reis en verblijfskosten",
  "Rente in/uit",
  "Restaurant e.a.",
  "Reiskosten vergoedingen",
  "Simone Hoeve",
  "Software",
  "Spaarrekening NL24 SNSB 0946 2288 09",
  "Sposoring",
  "Subsidies",
  "SumUp Rekening",
  "Nog te boeken kosten tours",
  "ToursByLocals",
  "Telefoonkosten Zakelijk",
  "Test bedrijf",
  "Kruispost toursbylocals opdrachten",
  "Auto 72-RP-FS (27-8-2020, € 3500) Prive BTW €623",
  "Vergunningen",
  "Verkoopkosten",
  "Vermogen",
  "Verzekeringen",
  "Vraagposten/te boeken",
  "Betalings en afrondingsverschillen",
  "Who Is Amsterdam",
  "Kruispost algemeen",
  "Kruispost voorschieten kosten derden",
];

export const accountCodes = [
  "AANL", "ABIKE", "ABON", "ADMI", "AFAP", "AFDI", "AFIN", "AFV70",
  "ALGE", "AMEX", "AOC", "AUBE", "AUDI", "AUON", "AUPA", "AUTO",
  "AUVZ", "AUWA", "AUWB", "BANK", "BIJTV70", "BORG", "BTWAUTO", "BTWK",
  "BTWV", "BTWX", "BURNS", "CANC", "CRED", "CURS", "DEBI", "DEPS",
  "DIVV", "DOCU", "DRUK", "EHOME", "EVT", "FOOI", "FOR", "GYG",
  "H2G", "HEB", "HPT", "HTG", "IC/TUI", "INTE", "K2", "KANT",
  "KAS", "KOBA", "KORT", "KOTO", "LENI", "LIDM", "MACO", "MADI",
  "MAIN", "MUSE", "ONDE", "OPAD", "OPBG", "OPCU", "OPDI", "OPDR",
  "OPHS", "OPIN", "OPPR", "OVLP", "PINP", "PRIV", "PUBL", "REIS",
  "RENT", "REST", "RKVG", "SIMO", "SOFT", "SPAR", "SPON", "SUBS",
  "SUMUP", "TBKT", "TBL", "TELE", "TEST", "TOUR", "V70", "VERG",
  "VERK", "VERM", "VERZ", "VRPO", "VSCH", "WHOIS", "X", "XVS",
];

const normalize = (value) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z]+/g, " ")
    .trim();

export function createAccountCode(name) {
  const words = normalize(name).split(" ").filter(Boolean);
  if (!words.length) return "ACCOUNT";
  let code;
  if (words.length === 1) {
    code = words[0].slice(0, 12);
  } else {
    code = words.map((word) => word[0]).join("");
    if (code.length < 4) code += words.join("").slice(code.length).slice(0, 12 - code.length);
  }
  return code.slice(0, 16);
}

export function classifyAccount(name) {
  const text = normalize(name);
  const revenueWords = ["OPBRENGST", "OMZET", "OPDRACHTEN", "SUBSIDIES", "SPONSORING"];
  const liabilityWords = ["CREDITEUR", "LENING", "OVERLOPENDE PASSIVA", "TE BOEKEN", "VRAAGPOST"];
  const assetWords = ["BANK", "SPaarrekening".toUpperCase(), "KAS", "SUMUP", "VORDERING", "COMPUTERS", "INVENTARIS", "MATERIELE", "VOORRAT", "WAARBORG"];
  const equityWords = ["VERMOGEN", "OUDEDAGS RESERVE", "PRIVE OPNA", "BIJTELLING"];

  if (revenueWords.some((word) => text.includes(word))) {
    return ["W&V", "credit", 0];
  }
  if (equityWords.some((word) => text.includes(word))) {
    return ["BALANS", "credit", 0];
  }
  if (liabilityWords.some((word) => text.includes(word))) {
    return ["BALANS", "credit", text.includes("CREDITEUR") ? 1 : 0];
  }
  if (assetWords.some((word) => text.includes(word)) || text.includes("DEBITEUR")) {
    return ["BALANS", "debit", text.includes("DEBITEUR") ? 1 : 0];
  }
  return ["W&V", "debit", 0];
}

export const dutchLedgerAccounts = (() => {
  if (accountNames.length !== accountCodes.length) {
    throw new Error(`Ledger account/codes mismatch: ${accountNames.length} names, ${accountCodes.length} codes.`);
  }
  const accountNumberStarts = {
    fixedAssets: 100,
    Activa: 1000,
    Passiva: 2000,
    Kosten: 4000,
    Opbrengsten: 8000,
  };
  const accountNumberOffsets = Object.fromEntries(
    Object.keys(accountNumberStarts).map((group) => [group, 0]),
  );
  const fixedAssetCodes = new Set(["MACO", "MADI", "MAIN", "V70"]);

  return accountNames.map((name, index) => {
    const code = accountCodes[index];
    const [category, normalSide, externalRequired] =
      code === "BTWX" || code === "BTWV"
        ? ["BALANS", "credit", 0]
        : classifyAccount(name);
    const group =
      category === "BALANS"
        ? normalSide === "debit"
          ? "Activa"
          : "Passiva"
        : normalSide === "debit"
          ? "Kosten"
          : "Opbrengsten";
    const accountNumberGroup = fixedAssetCodes.has(code) ? "fixedAssets" : group;
    const accountNumber =
      accountNumberStarts[accountNumberGroup] +
      accountNumberOffsets[accountNumberGroup]++;
    return [
      code,
      name,
      category,
      normalSide,
      group,
      externalRequired,
      String(accountNumber).padStart(4, "0"),
    ];
  });
})();
