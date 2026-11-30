import type { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema.js';

export const DATABASE = Symbol('DATABASE');

export type MyDatabase = ReturnType<typeof drizzle<typeof schema>>;

/**
 * The object that `MyDatabase.transaction()` passes to its callback,
 * derived from Drizzle's types so that it stays in sync.
 */
export type MyTransaction = Parameters<
  Parameters<MyDatabase['transaction']>[0]
>[0];
