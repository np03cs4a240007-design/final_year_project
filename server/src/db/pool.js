// Shared MySQL connection pool. Every query in the app goes through this pool
// using parameterised placeholders (?), never string concatenation.
import mysql from 'mysql2/promise';
import { env } from '../config/env.js';

// Connection options shared by the pool and the migration runner.
export const connectionOptions = {
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  // All DATETIME values are stored and read as UTC; the frontend converts to Nepal time.
  timezone: 'Z',
  // DATE columns (booking start/end, blocked dates) are calendar dates, not instants.
  // Returning them as 'YYYY-MM-DD' strings avoids accidental timezone shifts.
  dateStrings: ['DATE'],
  // DECIMAL money columns are returned as strings to avoid floating-point rounding.
  decimalNumbers: false,
};

export const pool = mysql.createPool({
  ...connectionOptions,
  database: env.db.name,
  connectionLimit: env.db.connectionLimit,
  waitForConnections: true,
});

// Make CURRENT_TIMESTAMP defaults use UTC on every pooled connection.
pool.on('connection', (connection) => {
  connection.query("SET time_zone = '+00:00'");
});
