import { unzipSync } from "fflate";

const maxArchiveBytes = 25 * 1024 * 1024;
const maxXmlBytes = 25 * 1024 * 1024;

export function readBankXmlArchive(data) {
  if (data.byteLength > maxArchiveBytes) {
    throw new Error("Het ZIP-bestand is groter dan 25 MB.");
  }

  let totalXmlBytes = 0;
  const files = unzipSync(data, {
    filter(file) {
      if (!file.name.toLowerCase().endsWith(".xml")) return false;
      if (!Number.isSafeInteger(file.originalSize)) {
        throw new Error("De grootte van een XML-bestand in de ZIP kon niet worden bepaald.");
      }
      totalXmlBytes += file.originalSize;
      if (totalXmlBytes > maxXmlBytes) {
        throw new Error("De XML-bestanden in de ZIP zijn samen groter dan 25 MB.");
      }
      return true;
    },
  });
  const xmlFiles = Object.entries(files).filter(([name]) =>
    name.toLowerCase().endsWith(".xml"),
  );
  if (!xmlFiles.length) {
    throw new Error("De ZIP bevat geen XML-bestand.");
  }

  const decoder = new TextDecoder("utf-8", { fatal: true });
  return xmlFiles.map(([, contents]) => decoder.decode(contents));
}
