import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Db, Document } from 'mongodb';

const LEGACY_TABLE_KEYS: Record<string, string> = {
  users: 'id',
  partners: 'id',
  stations: 'id',
  bikes: 'id',
  pricing_config: 'id',
  promos: 'code',
  bookings: 'id',
  reviews: 'id',
  maintenance_logs: 'id',
  issues: 'id',
  issue_messages: 'id',
  support_config: 'id',
  auth_tokens: 'tokenHash',
  vehicle_images: 'modelKey',
  error_events: 'id',
  notifications: 'id',
  audit_logs: 'id',
  app_migrations: 'name',
};
const APPLICATION_COLLECTIONS = Object.keys(LEGACY_TABLE_KEYS);
type FastgoDocument = Document & { _id: string };

export async function migrateLegacySqliteToMongo(
  db: Db,
  sqlitePath: string,
): Promise<{ migrated: boolean; rows: number }> {
  const sourcePath = path.resolve(sqlitePath);
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Legacy SQLite database was not found: ${sourcePath}`);
  }

  const state = db.collection<FastgoDocument>('_migration_state');
  const migrationId = 'sqlite-to-mongodb-v1';
  const existingMigration = await state.findOne({ _id: migrationId });
  if (existingMigration?.status === 'complete') return { migrated: false, rows: 0 };
  if (
    existingMigration?.sourcePath &&
    path.resolve(String(existingMigration.sourcePath)) !== sourcePath
  ) {
    throw new Error('A previous SQLite import was started from a different source database.');
  }

  const occupied = await Promise.all(
    APPLICATION_COLLECTIONS.map((name) => db.collection(name).estimatedDocumentCount()),
  );
  const canResume = existingMigration?.status === 'in_progress';
  if (!canResume && occupied.some((count) => count > 0)) {
    throw new Error(
      'MongoDB already contains FASTGO application data; refusing to import SQLite over it.',
    );
  }

  await state.updateOne(
    { _id: migrationId },
    {
      $setOnInsert: { sourcePath, startedAt: new Date().toISOString() },
      $set: { status: 'in_progress' },
    },
    { upsert: true },
  );

  const sqlite = new DatabaseSync(sourcePath, { readOnly: true });
  let totalRows = 0;
  try {
    const sourceTables = new Set(
      (sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>)
        .map((table) => table.name),
    );
    for (const [tableName, keyField] of Object.entries(LEGACY_TABLE_KEYS)) {
      if (!sourceTables.has(tableName)) continue;
      const rows = sqlite.prepare(`SELECT * FROM "${tableName}"`).all() as Array<
        Record<string, unknown>
      >;
      if (rows.length === 0) continue;

      const operations = rows.map((row) => {
        const key = row[keyField];
        if (typeof key !== 'string' || key.length === 0) {
          throw new Error(`SQLite table "${tableName}" contains a row without ${keyField}`);
        }
        return {
          replaceOne: {
            filter: { _id: key },
            replacement: { ...row, _id: key },
            upsert: true,
          },
        };
      });
      await db.collection<FastgoDocument>(tableName).bulkWrite(operations, { ordered: true });
      await state.updateOne(
        { _id: migrationId },
        { $set: { [`tables.${tableName}`]: { rowCount: rows.length, completedAt: new Date().toISOString() } } },
      );
      totalRows += rows.length;
    }

    await state.updateOne(
      { _id: migrationId },
      { $set: { status: 'complete', completedAt: new Date().toISOString(), totalRows } },
    );
    return { migrated: true, rows: totalRows };
  } catch (error) {
    await state.updateOne(
      { _id: migrationId },
      { $set: { status: 'in_progress', lastErrorAt: new Date().toISOString() } },
    );
    throw error;
  } finally {
    sqlite.close();
  }
}
