import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Document } from 'mongodb';
import { createApp } from './app.ts';
import { connectMongo, ensureMongoAdmin, initializeMongoData } from './mongo.ts';

const PORT = Number(process.env.PORT ?? 4000);
const defaultLegacyPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'data',
  'fastgo-v1.sqlite',
);
if (process.env.NODE_ENV === 'production' && (process.env.FASTGO_JWT_SECRET?.trim().length ?? 0) < 32) {
  throw new Error('FASTGO_JWT_SECRET must contain at least 32 characters in production');
}
if (process.env.NODE_ENV === 'production' && (!process.env.FASTGO_SMTP_HOST?.trim() || !process.env.FASTGO_SMTP_FROM?.trim())) {
  throw new Error('FASTGO_SMTP_HOST and FASTGO_SMTP_FROM must be configured in production');
}

async function start(): Promise<void> {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) throw new Error('MONGODB_URI must be configured');
  const { client, db } = await connectMongo(uri);

  try {
    const legacyPath = path.resolve(
      process.env.FASTGO_LEGACY_SQLITE_PATH ??
        defaultLegacyPath,
    );
    const migrationState = await db
      .collection<Document & { _id: string; status?: string }>('_migration_state')
      .findOne({ _id: 'sqlite-to-mongodb-v1' });
    if (migrationState?.status === 'in_progress' && !fs.existsSync(legacyPath)) {
      throw new Error('A SQLite import is incomplete and its source file is unavailable.');
    }
    if (migrationState?.status === 'complete') {
      console.log('Legacy import is already complete; using MongoDB.');
    } else if (fs.existsSync(legacyPath)) {
      const { migrateLegacySqliteToMongo } = await import('./sqlite-migration.ts');
      const migration = await migrateLegacySqliteToMongo(db, legacyPath);
      if (migration.migrated) {
        console.log(`Imported ${migration.rows} legacy SQLite records into MongoDB.`);
      }
    } else {
      console.log('No legacy SQLite database found; starting with MongoDB seed configuration.');
    }

    await initializeMongoData(db);
    await ensureMongoAdmin(db);

    const app = createApp(db);
    const server = app.listen(PORT, () => {
      console.log(`FastGo API listening on http://localhost:${PORT} (MongoDB: ${db.databaseName})`);
    });
    let shuttingDown = false;
    const shutdown = () => {
      if (shuttingDown) return;
      shuttingDown = true;
      server.close((error) => {
        if (error) console.error('HTTP server shutdown failed:', error);
        void client.close().catch((closeError: unknown) => {
          console.error('MongoDB shutdown failed:', closeError);
          process.exitCode = 1;
        });
      });
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  } catch (error) {
    await client.close();
    throw error;
  }
}

void start().catch((error: unknown) => {
  console.error('FastGo API startup failed:', error);
  process.exitCode = 1;
});
