import { strict as assert } from "node:assert";
import { test } from "node:test";
import { zipSync } from "fflate";
import { readBankXmlArchive } from "./bankArchive.mjs";

const bytes = (value) => new TextEncoder().encode(value);

test("leest XML-bestanden uit een ZIP en negeert overige bestanden", () => {
  const archive = zipSync({
    "afschrift.xml": bytes("<Document />"),
    "readme.txt": bytes("geen CAMT-bestand"),
    "map/volgend.XML": bytes("<Document />"),
  });

  assert.deepEqual(readBankXmlArchive(archive), ["<Document />", "<Document />"]);
});

test("meldt ZIP-archieven zonder XML-bestanden", () => {
  const archive = zipSync({ "readme.txt": bytes("geen CAMT-bestand") });

  assert.throws(() => readBankXmlArchive(archive), /bevat geen XML-bestand/);
});

test("meldt ongeldige ZIP-gegevens expliciet", () => {
  assert.throws(() => readBankXmlArchive(bytes("geen ZIP")), /Invalid|invalid|ZIP/i);
});
