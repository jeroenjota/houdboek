import { pool } from "./db.js";
import { dutchLedgerAccounts } from "./accounts.js";

const connection = await pool.getConnection();
try {
  const [[{ aantal }]] = await connection.query(
    "SELECT COUNT(*) AS aantal FROM grootboekrekeningen",
  );
  if (Number(aantal) === 0) {
    await connection.execute("ALTER TABLE grootboekrekeningen DROP CONSTRAINT IF EXISTS chk_grootboekrekeningen_rekeningcode");
    await connection.execute("ALTER TABLE grootboekrekeningen MODIFY rekeningcode VARCHAR(32)");
    for (const account of dutchLedgerAccounts) {
      await connection.execute(
        `INSERT INTO grootboekrekeningen
         (rekeningcode, naam, categorie, normale_zijde, groep, externe_verplicht, reknr, actief)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
        account,
      );
    }
    console.log(`Seeded ${dutchLedgerAccounts.length} Dutch ledger accounts.`);
  } else {
    console.log("Existing ledger accounts preserved.");
  }
} finally {
  connection.release();
  await pool.end();
}
