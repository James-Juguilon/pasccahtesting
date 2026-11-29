import mysql from 'mysql2/promise';

let pool;

function flag(name) {
  return ['1', 'true', 'yes', 'on'].includes(String(process.env[name] || '').trim().toLowerCase());
}

/**
 * One small pool per warm function instance. Keep it small: every concurrent
 * serverless instance opens its own connections to the managed database.
 */
export function getPool() {
  if (pool) return pool;

  const ssl = flag('DB_SSL')
    ? {
        minVersion: 'TLSv1.2',
        rejectUnauthorized: String(process.env.DB_SSL_REJECT_UNAUTHORIZED || '').toLowerCase() !== 'false',
      }
    : undefined;

  pool = mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    database: process.env.DB_NAME || 'pasccah',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    charset: 'utf8mb4',
    ssl,
    waitForConnections: true,
    connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 3),
    maxIdle: 1,
    idleTimeout: 30000,
    enableKeepAlive: true,
    connectTimeout: 10000,
  });
  return pool;
}

export async function closePool() {
  if (pool) {
    await pool.end();
    pool = undefined;
  }
}

/** Runs fn(connection) inside a transaction; rolls back on any error. */
export async function withTransaction(activePool, fn) {
  const connection = await activePool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await fn(connection);
    await connection.commit();
    return result;
  } catch (error) {
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error('PASCCAH rollback failed:', rollbackError);
    }
    throw error;
  } finally {
    connection.release();
  }
}
