import "dotenv/config";
import mysql from "mysql2/promise";
import { guardVatPeriods } from "./vatPeriodLock.js";

export const pool = mysql.createPool({
  host: process.env.DB_HOST || "127.0.0.1",
  port: Number(process.env.DB_PORT || 3306),
  socketPath: process.env.DB_SOCKET || undefined,
  database: process.env.DB_NAME || "houdboek",
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  waitForConnections: true,
  connectionLimit: 10,
  decimalNumbers: true,
  dateStrings: ["DATE"],
});

const getConnection = pool.getConnection.bind(pool);
pool.getConnection = async () => guardVatPeriods(await getConnection());
