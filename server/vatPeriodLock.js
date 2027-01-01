const CLOSING_NUMBER = "^BTW-Q[1-4]-[0-9]{4}$";

export class VatPeriodLockedError extends Error {}

async function closedVatQuarters(connection) {
  const [rows] = await connection.query(
    "SELECT boeknummer FROM journaalposten WHERE boeknummer REGEXP ?",
    [CLOSING_NUMBER],
  );
  return rows.map((row) => row.boeknummer.toUpperCase());
}

// Alle btw-regels (en de volledige afsluitboeking) van de afgesloten kwartalen.
async function vatSnapshot(connection, closed) {
  const snapshot = new Map(closed.map((number) => [number, []]));
  if (!closed.length) return snapshot;
  const [rows] = await connection.query(
    `SELECT CONCAT('BTW-Q', QUARTER(p.boekdatum), '-', YEAR(p.boekdatum)) AS periode,
            p.id, p.boekdatum, p.boeknummer, r.grootboekrekening_id,
            r.debet_bedrag, r.credit_bedrag, r.btw_percentage, r.btw_bedrag
     FROM journaalposten p
     JOIN journaalregels r ON r.journaalpost_id = p.id
     JOIN grootboekrekeningen g ON g.id = r.grootboekrekening_id
     WHERE CONCAT('BTW-Q', QUARTER(p.boekdatum), '-', YEAR(p.boekdatum)) IN (?)
       AND (g.rekeningcode = 'BTWX' OR r.btw_percentage > 0 OR r.btw_bedrag <> 0)
     UNION ALL
     SELECT p.boeknummer, p.id, p.boekdatum, p.boeknummer, r.grootboekrekening_id,
            r.debet_bedrag, r.credit_bedrag, r.btw_percentage, r.btw_bedrag
     FROM journaalposten p
     JOIN journaalregels r ON r.journaalpost_id = p.id
     WHERE p.boeknummer IN (?)`,
    [closed, closed],
  );
  for (const row of rows) {
    snapshot.get(row.periode.toUpperCase())?.push(JSON.stringify([
      row.id,
      row.boekdatum,
      row.boeknummer,
      row.grootboekrekening_id,
      Number(row.debet_bedrag),
      Number(row.credit_bedrag),
      Number(row.btw_percentage ?? 0),
      Number(row.btw_bedrag ?? 0),
    ]));
  }
  for (const lines of snapshot.values()) lines.sort();
  return snapshot;
}

// Controleert bij elke commit dat de transactie geen afgesloten btw-periode heeft geraakt.
export function guardVatPeriods(connection) {
  const beginTransaction = connection.beginTransaction.bind(connection);
  const commit = connection.commit.bind(connection);
  let before = new Map();

  connection.beginTransaction = async () => {
    // Vóór de transactie lezen, zodat haar leesmoment en vergrendelingen ongewijzigd blijven.
    before = await vatSnapshot(connection, await closedVatQuarters(connection));
    await beginTransaction();
  };
  connection.commit = async () => {
    const after = await vatSnapshot(connection, [...before.keys()]);
    for (const [number, lines] of before) {
      // Alleen gezet door de actie die een niet-ingediende afsluiting ongedaan maakt.
      if (number === connection.reopenedVatQuarter) continue;
      if (JSON.stringify(lines) === JSON.stringify(after.get(number))) continue;
      await connection.rollback();
      const [, quarter, year] = number.split("-");
      throw new VatPeriodLockedError(
        `Btw-periode ${quarter} ${year} is afgesloten: btw-boekingen in dit kwartaal kunnen niet meer worden toegevoegd, gewijzigd of verwijderd. Boek een correctie in een open kwartaal.`,
      );
    }
    await commit();
  };
  return connection;
}
