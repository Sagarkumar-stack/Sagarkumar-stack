import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { hashPassword } from '../src/auth.ts';
import {
  FASTGO_BOOKING_PHONE,
  FASTGO_WHATSAPP_URL,
  FASTGO_PICKUP_LOCATION,
} from '@fastgo/shared';

export function createLegacySqliteFixture(dbPath?: string): DatabaseSync {
  const resolved =
    dbPath ?? path.resolve(process.cwd(), 'data', 'fastgo-v1.sqlite');

  if (resolved !== ':memory:') {
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
  }

  const db = new DatabaseSync(resolved);
  db.exec('PRAGMA foreign_keys = ON;');


  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL,
      passwordHash TEXT NOT NULL,
      emailVerified INTEGER NOT NULL DEFAULT 1,
      authVersion INTEGER NOT NULL DEFAULT 0,
      deletedAt TEXT,
      role TEXT NOT NULL DEFAULT 'user',
      kycStatus TEXT NOT NULL DEFAULT 'unverified',
      licenseNumber TEXT,
      licenseExpiry TEXT,
      idDocumentType TEXT,
      totalBookings INTEGER NOT NULL DEFAULT 0,
      completedBookings INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS partners (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      ownerUserId TEXT NOT NULL UNIQUE REFERENCES users(id),
      verificationStatus TEXT NOT NULL DEFAULT 'pending'
    );

    CREATE TABLE IF NOT EXISTS stations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      address TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      radiusMeters INTEGER NOT NULL DEFAULT 150,
      capacity INTEGER NOT NULL DEFAULT 25,
      type TEXT NOT NULL DEFAULT 'both',
      openHours TEXT NOT NULL DEFAULT '07:00 - 22:00'
    );

    CREATE TABLE IF NOT EXISTS bikes (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      brand TEXT NOT NULL,
      model TEXT NOT NULL,
      category TEXT NOT NULL,
      ownershipType TEXT NOT NULL DEFAULT 'fastgo_company',
      partnerId TEXT REFERENCES partners(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'available',
      batteryPct INTEGER,
      rangeKm INTEGER,
      plateNumber TEXT,
      helmetIncluded INTEGER NOT NULL DEFAULT 1,
      depositRequired REAL NOT NULL DEFAULT 25,
      pricePerHour REAL NOT NULL,
      pricePerTwoHours REAL NOT NULL DEFAULT 0,
      pricePerThreeHours REAL NOT NULL DEFAULT 0,
      pricePerDay REAL NOT NULL,
      pricePerWeek REAL NOT NULL,
      pricePerMonth REAL NOT NULL,
      odometerKm REAL NOT NULL DEFAULT 0,
      nextMaintenanceDate TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      stationId TEXT REFERENCES stations(id) ON DELETE SET NULL,
      rating REAL NOT NULL DEFAULT 4.8,
      totalBookings INTEGER NOT NULL DEFAULT 0,
      imageUrl TEXT
    );

    CREATE TABLE IF NOT EXISTS pricing_config (
      id TEXT PRIMARY KEY,
      baseDailyRate REAL NOT NULL DEFAULT 1000,
      firstBookingDiscountPct REAL NOT NULL DEFAULT 20,
      regularBookingDiscountPct REAL NOT NULL DEFAULT 10,
      firstBookingOfferActive INTEGER NOT NULL DEFAULT 1,
      regularBookingOfferActive INTEGER NOT NULL DEFAULT 1,
      availableHourlyDurations TEXT NOT NULL DEFAULT '[1,2,3]',
      doorstepDeliveryFee REAL NOT NULL DEFAULT 8,
      lateReturnFeePerHour REAL NOT NULL DEFAULT 0,
      taxPct REAL NOT NULL DEFAULT 5,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS promos (
      code TEXT PRIMARY KEY,
      discountType TEXT NOT NULL,
      discountValue REAL NOT NULL,
      maxDiscount REAL,
      minSpend REAL NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      expiresAt TEXT
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL REFERENCES users(id),
      bikeId TEXT NOT NULL REFERENCES bikes(id),
      bikeName TEXT NOT NULL,
      bikeCode TEXT NOT NULL,
      category TEXT NOT NULL,
      rentalPlan TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      status TEXT NOT NULL,
      approvalAuthority TEXT NOT NULL DEFAULT 'fastgo_admin',
      paymentStatus TEXT NOT NULL,
      paymentMethod TEXT NOT NULL,
      fulfillmentType TEXT NOT NULL,
      deliveryAddress TEXT,
      deliveryLat REAL,
      deliveryLng REAL,
      deliveryStatus TEXT NOT NULL DEFAULT 'not_applicable',
      deliveryAgent TEXT,
      startStationId TEXT,
      endStationId TEXT,
      pickupTime TEXT NOT NULL,
      returnTime TEXT NOT NULL,
      baseFare REAL NOT NULL,
      offerType TEXT NOT NULL,
      discountAmount REAL NOT NULL DEFAULT 0,
      deliveryFee REAL NOT NULL DEFAULT 0,
      taxAmount REAL NOT NULL DEFAULT 0,
      depositAmount REAL NOT NULL DEFAULT 0,
      totalPayable REAL NOT NULL,
      depositStatus TEXT NOT NULL DEFAULT 'none',
      depositRefundedAmount REAL NOT NULL DEFAULT 0,
      damageNotes TEXT,
      promoCode TEXT,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id TEXT PRIMARY KEY,
      bookingId TEXT NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
      userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      comment TEXT NOT NULL,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS maintenance_logs (
      id TEXT PRIMARY KEY,
      bikeId TEXT NOT NULL REFERENCES bikes(id) ON DELETE CASCADE,
      serviceType TEXT NOT NULL,
      notes TEXT NOT NULL,
      cost REAL NOT NULL DEFAULT 0,
      technician TEXT NOT NULL,
      performedAt TEXT NOT NULL,
      nextDueDate TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'scheduled'
    );

    CREATE TABLE IF NOT EXISTS issues (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL REFERENCES users(id),
      bikeId TEXT REFERENCES bikes(id) ON DELETE SET NULL,
      bookingId TEXT REFERENCES bookings(id) ON DELETE SET NULL,
      category TEXT NOT NULL,
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS issue_messages (
      id TEXT PRIMARY KEY,
      issueId TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
      authorId TEXT NOT NULL,
      authorName TEXT NOT NULL,
      authorRole TEXT NOT NULL CHECK (authorRole IN ('customer', 'admin')),
      message TEXT NOT NULL,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_config (
      id TEXT PRIMARY KEY,
      phone TEXT NOT NULL,
      whatsappUrl TEXT NOT NULL,
      supportHours TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS auth_tokens (
      tokenHash TEXT PRIMARY KEY,
      userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK (type IN ('verify_email', 'reset_password')),
      expiresAt TEXT NOT NULL,
      consumedAt TEXT,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vehicle_images (
      modelKey TEXT PRIMARY KEY,
      fileName TEXT NOT NULL,
      imageUrl TEXT NOT NULL,
      attribution TEXT NOT NULL,
      sourceUrl TEXT NOT NULL,
      license TEXT NOT NULL,
      licenseUrl TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS error_events (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      message TEXT NOT NULL,
      stack TEXT,
      route TEXT,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT NOT NULL,
      isRead INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL,
      scheduledAt TEXT,
      relatedBookingId TEXT
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actorId TEXT NOT NULL,
      actorName TEXT NOT NULL,
      action TEXT NOT NULL,
      targetType TEXT NOT NULL,
      targetId TEXT NOT NULL,
      details TEXT NOT NULL,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_migrations (
      name TEXT PRIMARY KEY,
      appliedAt TEXT NOT NULL
    );
  `);

  const ensureColumn = (table: string, column: string, definition: string) => {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!columns.some((entry) => entry.name === column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  };
  ensureColumn('bikes', 'partnerId', 'TEXT REFERENCES partners(id) ON DELETE SET NULL');
  ensureColumn('bikes', 'imageUrl', 'TEXT');
  ensureColumn('bikes', 'pricePerTwoHours', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('bikes', 'pricePerThreeHours', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('bookings', 'approvalAuthority', "TEXT NOT NULL DEFAULT 'fastgo_admin'");
  ensureColumn('pricing_config', 'availableHourlyDurations', "TEXT NOT NULL DEFAULT '[1,2,3]'");
  ensureColumn('pricing_config', 'lateReturnFeePerHour', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('pricing_config', 'baseDailyRate', 'REAL NOT NULL DEFAULT 1000');
  ensureColumn('notifications', 'scheduledAt', 'TEXT');
  ensureColumn('notifications', 'relatedBookingId', 'TEXT');
  ensureColumn('issues', 'attachmentData', 'TEXT');
  ensureColumn('users', 'emailVerified', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('users', 'authVersion', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('users', 'deletedAt', 'TEXT');
  ensureColumn('vehicle_images', 'modelKey', 'TEXT');
  db.exec(`
    DROP INDEX IF EXISTS idx_bookings_razorpay_order;
    DROP INDEX IF EXISTS idx_bookings_razorpay_payment;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_vehicle_images_model_key
    ON vehicle_images (modelKey);
  `);
  const dropLegacyColumn = (table: string, column: string) => {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (columns.some((entry) => entry.name === column)) {
      db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
    }
  };
  dropLegacyColumn('users', 'documentPreviewUrl');
  dropLegacyColumn('users', 'walletBalance');
  dropLegacyColumn('bookings', 'razorpayOrderId');
  dropLegacyColumn('bookings', 'razorpayPaymentId');
  db.prepare("UPDATE bookings SET paymentMethod = 'legacy' WHERE paymentMethod != 'whatsapp'").run();
  db.prepare("UPDATE bikes SET ownershipType = 'fastgo_company' WHERE ownershipType = 'fastgo_owned'").run();

  seedIfEmpty(db);
  db.prepare(`
    INSERT OR IGNORE INTO support_config (id, phone, whatsappUrl, supportHours, updatedAt)
    VALUES ('main', ?, ?, 'Daily, 7:00 AM – 10:00 PM IST', ?)
  `).run(FASTGO_BOOKING_PHONE, FASTGO_WHATSAPP_URL, new Date().toISOString());
  migrateIndianDemoFleet(db);
  migrateAdditionalIndianFleet(db);
  initializeHourlyPrices(db);
  ensureDemoPartner(db);
  migrateSemiligudaDemoLocation(db);
  db.prepare(`
    UPDATE stations SET name = ?, address = ?, lat = ?, lng = ?
    WHERE id = ?
  `).run(
    FASTGO_PICKUP_LOCATION.name,
    FASTGO_PICKUP_LOCATION.address,
    FASTGO_PICKUP_LOCATION.lat,
    FASTGO_PICKUP_LOCATION.lng,
    FASTGO_PICKUP_LOCATION.id,
  );
  ensureAdminAccount(db);
  db.prepare(`
    INSERT OR IGNORE INTO promos (
      code, discountType, discountValue, maxDiscount, minSpend, active, expiresAt
    ) VALUES ('SEMILIGUDA15', 'percent', 15, 50, 0, 1, NULL)
  `).run();
  db.prepare(`
    DELETE FROM promos
    WHERE code = 'SEMILIGUDA10' AND discountType = 'percent'
      AND discountValue = 10 AND maxDiscount = 50 AND minSpend = 0
  `).run();
  return db;
}

function migrateIndianDemoFleet(db: DatabaseSync): void {
  const migrationName = 'indian-local-fleet-v1';
  const migration = db.prepare('SELECT name FROM app_migrations WHERE name = ?').get(migrationName);
  if (migration) return;

  db.prepare(`
    UPDATE bikes
    SET name = 'Honda Activa 6G', brand = 'Honda', model = 'Activa 6G',
      batteryPct = NULL, rangeKm = NULL, plateNumber = NULL, imageUrl = NULL,
      pricePerHour = 150, pricePerTwoHours = 250, pricePerThreeHours = 350
    WHERE id = 'bk-301' AND brand = 'Vespa'
  `).run();
  db.prepare(`
    UPDATE bikes
    SET name = 'Hero Splendor Plus', brand = 'Hero', model = 'Splendor Plus',
      batteryPct = NULL, rangeKm = NULL, plateNumber = NULL, imageUrl = NULL,
      pricePerHour = 180, pricePerTwoHours = 300, pricePerThreeHours = 400
    WHERE id = 'bk-302' AND brand = 'Yamaha'
  `).run();
  db.prepare(`
    UPDATE bookings SET bikeName = 'Hero Splendor Plus'
    WHERE bikeId = 'bk-302' AND bikeName = 'Yamaha NMAX 155'
  `).run();

  const insertBike = db.prepare(`
    INSERT OR IGNORE INTO bikes (
      id, code, name, brand, model, category, ownershipType, status, batteryPct, rangeKm,
      plateNumber, helmetIncluded, depositRequired, pricePerHour, pricePerTwoHours,
      pricePerThreeHours, pricePerDay, pricePerWeek, pricePerMonth, odometerKm,
      nextMaintenanceDate, lat, lng, stationId, rating, totalBookings, imageUrl
    ) VALUES (?, ?, ?, ?, ?, 'motorbike', 'fastgo_company', 'available', NULL, NULL,
      NULL, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 4.8, 0, NULL)
  `);
  const nextMaintenanceDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  insertBike.run(
    'bk-305', 'FG-MB-305', 'Bajaj Pulsar N160', 'Bajaj', 'Pulsar N160',
    120, 220, 380, 520, 89, 490, 1490, 0, nextMaintenanceDate,
    FASTGO_PICKUP_LOCATION.lat, FASTGO_PICKUP_LOCATION.lng, FASTGO_PICKUP_LOCATION.id,
  );
  insertBike.run(
    'bk-306', 'FG-MB-306', 'TVS Jupiter 125', 'TVS', 'Jupiter 125',
    90, 150, 250, 350, 68, 375, 1150, 0, nextMaintenanceDate,
    FASTGO_PICKUP_LOCATION.lat, FASTGO_PICKUP_LOCATION.lng, FASTGO_PICKUP_LOCATION.id,
  );
  db.prepare('INSERT INTO app_migrations (name, appliedAt) VALUES (?, ?)').run(
    migrationName,
    new Date().toISOString(),
  );
}

function migrateAdditionalIndianFleet(db: DatabaseSync): void {
  const migrationName = 'indian-local-fleet-v2';
  const migration = db.prepare('SELECT name FROM app_migrations WHERE name = ?').get(migrationName);
  if (migration) return;

  const insertBike = db.prepare(`
    INSERT OR IGNORE INTO bikes (
      id, code, name, brand, model, category, ownershipType, status, batteryPct, rangeKm,
      plateNumber, helmetIncluded, depositRequired, pricePerHour, pricePerTwoHours,
      pricePerThreeHours, pricePerDay, pricePerWeek, pricePerMonth, odometerKm,
      nextMaintenanceDate, lat, lng, stationId, rating, totalBookings, imageUrl
    ) VALUES (?, ?, ?, ?, ?, 'motorbike', 'fastgo_company', 'available', NULL, NULL,
      NULL, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 4.8, 0, NULL)
  `);
  const nextMaintenanceDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const bikes = [
    ['bk-307', 'FG-MB-307', 'Bajaj Platina 110', 'Bajaj', 'Platina 110', 90, 180, 300, 400, 68, 375, 1150, 0],
    ['bk-308', 'FG-MB-308', 'TVS Apache RTR 160 4V', 'TVS', 'Apache RTR 160 4V', 120, 220, 380, 520, 89, 490, 1490, 0],
    ['bk-309', 'FG-MB-309', 'TVS Ntorq 125', 'TVS', 'Ntorq 125', 90, 150, 250, 350, 68, 375, 1150, 0],
    ['bk-310', 'FG-MB-310', 'Royal Enfield Classic 350', 'Royal Enfield', 'Classic 350', 180, 220, 380, 520, 120, 650, 1950, 0],
    ['bk-311', 'FG-MB-311', 'Bajaj Dominar 400', 'Bajaj', 'Dominar 400', 180, 220, 380, 520, 120, 650, 1950, 0],
    ['bk-312', 'FG-MB-312', 'Bajaj CT 100', 'Bajaj', 'CT 100', 90, 180, 300, 400, 68, 375, 1150, 0],
  ] as const;
  for (const bike of bikes) {
    insertBike.run(
      ...bike,
      nextMaintenanceDate,
      FASTGO_PICKUP_LOCATION.lat,
      FASTGO_PICKUP_LOCATION.lng,
      FASTGO_PICKUP_LOCATION.id,
    );
  }
  db.prepare('INSERT INTO app_migrations (name, appliedAt) VALUES (?, ?)').run(
    migrationName,
    new Date().toISOString(),
  );
}

function initializeHourlyPrices(db: DatabaseSync): void {
  db.prepare(`
    UPDATE pricing_config
    SET baseDailyRate = 1000
    WHERE id = 'central' AND (baseDailyRate IS NULL OR baseDailyRate <= 0)
  `).run();
  db.prepare(`
    UPDATE bikes
    SET
      pricePerHour = CASE
        WHEN lower(brand || ' ' || name || ' ' || model) LIKE '%maestro%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%scooty%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%scooter%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%activa%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%jupiter%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%ntorq%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%vespa%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%nmax%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%pcx%' THEN 150
        WHEN lower(brand || ' ' || name || ' ' || model) LIKE '%splendor%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%glamour%' THEN 180
        WHEN lower(brand || ' ' || name || ' ' || model) LIKE '%pulsar%' THEN 220
        ELSE pricePerHour
      END,
      pricePerTwoHours = CASE
        WHEN lower(brand || ' ' || name || ' ' || model) LIKE '%maestro%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%scooty%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%scooter%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%activa%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%jupiter%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%ntorq%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%vespa%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%nmax%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%pcx%' THEN 250
        WHEN lower(brand || ' ' || name || ' ' || model) LIKE '%splendor%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%glamour%' THEN 300
        WHEN lower(brand || ' ' || name || ' ' || model) LIKE '%pulsar%' THEN 380
        ELSE ROUND(pricePerHour * 2, 2)
      END,
      pricePerThreeHours = CASE
        WHEN lower(brand || ' ' || name || ' ' || model) LIKE '%maestro%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%scooty%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%scooter%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%activa%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%jupiter%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%ntorq%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%vespa%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%nmax%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%pcx%' THEN 350
        WHEN lower(brand || ' ' || name || ' ' || model) LIKE '%splendor%'
          OR lower(brand || ' ' || name || ' ' || model) LIKE '%glamour%' THEN 400
        WHEN lower(brand || ' ' || name || ' ' || model) LIKE '%pulsar%' THEN 520
        ELSE ROUND(pricePerHour * 3, 2)
      END
    WHERE pricePerTwoHours = 0 OR pricePerThreeHours = 0
  `).run();

  const migrationName = 'scooter-hourly-prices-inr-v1';
  const migration = db.prepare('SELECT name FROM app_migrations WHERE name = ?').get(migrationName);
  if (!migration) {
    db.prepare(`
      UPDATE bikes
      SET pricePerHour = 150, pricePerTwoHours = 250, pricePerThreeHours = 350
      WHERE id IN ('bk-301', 'bk-302', 'bk-303')
        AND (
          (pricePerHour = 16 AND pricePerTwoHours = 32 AND pricePerThreeHours = 48)
          OR (pricePerHour = 17 AND pricePerTwoHours = 34 AND pricePerThreeHours = 51)
          OR (pricePerHour = 18 AND pricePerTwoHours = 36 AND pricePerThreeHours = 54)
        )
    `).run();
    db.prepare('INSERT INTO app_migrations (name, appliedAt) VALUES (?, ?)').run(
      migrationName,
      new Date().toISOString(),
    );
  }
}

function ensureDemoPartner(db: DatabaseSync): void {
  if (process.env.FASTGO_SEED_DEMO_DATA !== 'true') {
    db.prepare(`
      UPDATE users
      SET passwordHash = ?, emailVerified = 0, authVersion = authVersion + 1
      WHERE email IN (
        'sam@fastgo.app', 'alex@fastgo.app', 'maya@fastgo.app', 'partner@fastgo.app'
      ) AND emailVerified = 1
    `).run(hashPassword(crypto.randomBytes(32).toString('hex')));
    return;
  }

  const now = new Date().toISOString();
  db.prepare(`
    INSERT OR IGNORE INTO users (
      id, name, email, phone, passwordHash, role, kycStatus,
      totalBookings, completedBookings, createdAt
    ) VALUES (?, ?, ?, ?, ?, 'partner_owner', 'verified', 0, 0, ?)
  `).run(
    'usr-partner-demo',
    'CityRide Rentals',
    'partner@fastgo.app',
    '+1 415 555 0188',
    hashPassword('partner123'),
    now,
  );
  db.prepare(`
    INSERT OR IGNORE INTO partners (id, name, ownerUserId, verificationStatus)
    VALUES ('partner-cityride', 'CityRide Rentals', 'usr-partner-demo', 'verified')
  `).run();
  db.prepare(`
    UPDATE bikes
    SET ownershipType = 'partner', partnerId = 'partner-cityride'
    WHERE id IN ('bk-303', 'bk-304') AND partnerId IS NULL
  `).run();
  db.prepare(`
    UPDATE bookings
    SET approvalAuthority = CASE
      WHEN bikeId IN (SELECT id FROM bikes WHERE ownershipType = 'partner') THEN 'partner_owner'
      ELSE 'fastgo_admin'
    END
    WHERE approvalAuthority = 'fastgo_admin'
      AND bikeId IN (SELECT id FROM bikes WHERE ownershipType = 'partner')
  `).run();
}

function migrateSemiligudaDemoLocation(db: DatabaseSync): void {
  const legacyDemo = db.prepare(`
    SELECT id FROM stations
    WHERE id = 'st-market' AND address LIKE '%San Francisco%'
  `).get();
  if (!legacyDemo) return;

  db.prepare(`
    INSERT OR IGNORE INTO stations (
      id, name, address, lat, lng, radiusMeters, capacity, type, openHours
    ) VALUES (?, ?, ?, ?, ?, 150, 30, 'both', '07:00 - 22:00')
  `).run(
    FASTGO_PICKUP_LOCATION.id,
    FASTGO_PICKUP_LOCATION.name,
    FASTGO_PICKUP_LOCATION.address,
    FASTGO_PICKUP_LOCATION.lat,
    FASTGO_PICKUP_LOCATION.lng,
  );
  db.prepare(`
    UPDATE bikes
    SET stationId = ?, lat = ?, lng = ?
    WHERE stationId IN ('st-market', 'st-ferry', 'st-mission', 'st-marina', 'st-ggp', 'st-soma')
  `).run(
    FASTGO_PICKUP_LOCATION.id,
    FASTGO_PICKUP_LOCATION.lat,
    FASTGO_PICKUP_LOCATION.lng,
  );
  db.prepare(`
    UPDATE bookings
    SET startStationId = ?, endStationId = ?
    WHERE startStationId IN ('st-market', 'st-ferry', 'st-mission', 'st-marina', 'st-ggp', 'st-soma')
       OR endStationId IN ('st-market', 'st-ferry', 'st-mission', 'st-marina', 'st-ggp', 'st-soma')
  `).run(FASTGO_PICKUP_LOCATION.id, FASTGO_PICKUP_LOCATION.id);
  db.prepare(`
    UPDATE bookings
    SET deliveryAddress = ?, deliveryLat = ?, deliveryLng = ?
    WHERE id = 'bkg-seed-2'
  `).run(
    FASTGO_PICKUP_LOCATION.address,
    FASTGO_PICKUP_LOCATION.lat,
    FASTGO_PICKUP_LOCATION.lng,
  );
  db.prepare(`
    DELETE FROM stations
    WHERE id IN ('st-market', 'st-ferry', 'st-mission', 'st-marina', 'st-ggp', 'st-soma')
  `).run();
}

function seedIfEmpty(db: DatabaseSync): void {
  const row = db.prepare('SELECT COUNT(*) as cnt FROM stations').get() as { cnt: number };
  if (row.cnt > 0) return;

  const now = new Date().toISOString();
  const nextMonth = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString().slice(0, 10);
  const nextWeek = new Date(Date.now() + 1000 * 60 * 60 * 24 * 7).toISOString().slice(0, 10);

  db.prepare(`
    INSERT INTO pricing_config (
      id, baseDailyRate, firstBookingDiscountPct, regularBookingDiscountPct,
      firstBookingOfferActive, regularBookingOfferActive, doorstepDeliveryFee, taxPct, updatedAt
    ) VALUES ('central', 1000, 20, 10, 1, 1, 8, 5, ?)
  `).run(now);

  const insertStation = db.prepare(`
    INSERT INTO stations (id, name, address, lat, lng, radiusMeters, capacity, type, openHours)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const stations = [[
    FASTGO_PICKUP_LOCATION.id,
    FASTGO_PICKUP_LOCATION.name,
    FASTGO_PICKUP_LOCATION.address,
    FASTGO_PICKUP_LOCATION.lat,
    FASTGO_PICKUP_LOCATION.lng,
    150,
    30,
    'both',
    '07:00 - 22:00',
  ]] as const;
  for (const s of stations) insertStation.run(...s);

  const insertBike = db.prepare(`
    INSERT INTO bikes (
      id, code, name, brand, model, category, ownershipType, status, batteryPct, rangeKm,
      plateNumber, helmetIncluded, depositRequired, pricePerHour, pricePerDay, pricePerWeek,
      pricePerMonth, odometerKm, nextMaintenanceDate, lat, lng, stationId, rating, totalBookings
    ) VALUES (?, ?, ?, ?, ?, ?, 'fastgo_company', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const bikes = [
    ['bk-101', 'FG-BC-101', 'FastGo Metro 7', 'Priority', 'Classic 7-Speed', 'bicycle', 'available', null, null, null, 1, 20, 5, 18, 85, 260, 412, nextMonth, FASTGO_PICKUP_LOCATION.lat, FASTGO_PICKUP_LOCATION.lng, FASTGO_PICKUP_LOCATION.id, 4.8, 32],
    ['bk-102', 'FG-BC-102', 'FastGo Cruiser S', 'Trek', 'FX 2 Disc', 'bicycle', 'available', null, null, null, 1, 20, 6, 20, 95, 290, 305, nextMonth, FASTGO_PICKUP_LOCATION.lat, FASTGO_PICKUP_LOCATION.lng, FASTGO_PICKUP_LOCATION.id, 4.7, 24],
    ['bk-103', 'FG-BC-103', 'FastGo Park Rider', 'Specialized', 'Sirrus X', 'bicycle', 'available', null, null, null, 1, 20, 6, 20, 95, 290, 520, nextMonth, FASTGO_PICKUP_LOCATION.lat, FASTGO_PICKUP_LOCATION.lng, FASTGO_PICKUP_LOCATION.id, 4.9, 41],
    ['bk-104', 'FG-BC-104', 'FastGo City Loop', 'Cannondale', 'Quick 4', 'bicycle', 'maintenance', null, null, null, 1, 20, 5, 18, 85, 260, 890, nextWeek, FASTGO_PICKUP_LOCATION.lat, FASTGO_PICKUP_LOCATION.lng, FASTGO_PICKUP_LOCATION.id, 4.6, 19],

    ['bk-201', 'FG-EB-201', 'VoltGlide Pro', 'VanMoof', 'S5 Electric', 'ebike', 'available', 94, 65, null, 1, 35, 11, 39, 195, 590, 740, nextMonth, FASTGO_PICKUP_LOCATION.lat, FASTGO_PICKUP_LOCATION.lng, FASTGO_PICKUP_LOCATION.id, 4.9, 54],
    ['bk-202', 'FG-EB-202', 'VoltGlide Cargo', 'Rad Power', 'RadRunner 3', 'ebike', 'available', 88, 58, null, 1, 40, 12, 42, 210, 640, 615, nextMonth, FASTGO_PICKUP_LOCATION.lat, FASTGO_PICKUP_LOCATION.lng, FASTGO_PICKUP_LOCATION.id, 4.8, 37],
    ['bk-203', 'FG-EB-203', 'VoltGlide Coast', 'Aventon', 'Pace 500.3', 'ebike', 'available', 82, 52, null, 1, 35, 11, 39, 195, 590, 480, nextMonth, FASTGO_PICKUP_LOCATION.lat, FASTGO_PICKUP_LOCATION.lng, FASTGO_PICKUP_LOCATION.id, 4.9, 29],
    ['bk-204', 'FG-EB-204', 'VoltGlide Sprint', 'Cowboy', 'Cruiser ST', 'ebike', 'booked', 90, 60, null, 1, 35, 11, 39, 195, 590, 320, nextMonth, FASTGO_PICKUP_LOCATION.lat, FASTGO_PICKUP_LOCATION.lng, FASTGO_PICKUP_LOCATION.id, 4.7, 18],

    ['bk-301', 'FG-MB-301', 'Honda Activa 6G', 'Honda', 'Activa 6G', 'motorbike', 'available', null, null, null, 1, 75, 150, 58, 320, 990, 1120, nextMonth, FASTGO_PICKUP_LOCATION.lat, FASTGO_PICKUP_LOCATION.lng, FASTGO_PICKUP_LOCATION.id, 4.9, 27],
    ['bk-302', 'FG-MB-302', 'Hero Splendor Plus', 'Hero', 'Splendor Plus', 'motorbike', 'available', null, null, null, 1, 90, 180, 68, 375, 1150, 2340, nextMonth, FASTGO_PICKUP_LOCATION.lat, FASTGO_PICKUP_LOCATION.lng, FASTGO_PICKUP_LOCATION.id, 5.0, 46],
    ['bk-303', 'FG-MB-303', 'Honda PCX 160', 'Honda', 'PCX 160', 'motorbike', 'available', 93, 240, 'FG-7319', 1, 90, 17, 64, 350, 1080, 1890, nextMonth, FASTGO_PICKUP_LOCATION.lat, FASTGO_PICKUP_LOCATION.lng, FASTGO_PICKUP_LOCATION.id, 4.8, 31],
    ['bk-304', 'FG-MB-304', 'Zero FXE Urban', 'Zero', 'FXE Supermoto', 'motorbike', 'available', 87, 145, 'FG-5502', 1, 120, 24, 89, 490, 1490, 980, nextMonth, FASTGO_PICKUP_LOCATION.lat, FASTGO_PICKUP_LOCATION.lng, FASTGO_PICKUP_LOCATION.id, 4.9, 15],
  ] as const;
  for (const b of bikes) insertBike.run(...b);

  const insertPromo = db.prepare(`
    INSERT INTO promos (code, discountType, discountValue, maxDiscount, minSpend, active, expiresAt)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insertPromo.run('WEEKEND25', 'percent', 25, 40, 60, 1, null);
  insertPromo.run('LONGTERM15', 'percent', 15, 150, 150, 1, null);

  if (process.env.FASTGO_SEED_DEMO_DATA !== 'true') return;

  const insertUser = db.prepare(`
    INSERT INTO users (
      id, name, email, phone, passwordHash, role, kycStatus, licenseNumber,
      licenseExpiry, idDocumentType,
      totalBookings, completedBookings, createdAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertUser.run(
    'usr-rider-1',
    'Alex Rivera',
    'alex@fastgo.app',
    '+1 415 555 0142',
    hashPassword('rider123'),
    'user',
    'verified',
    'CA-DL-882941',
    '2029-08-15',
    'Driver License',
    1,
    1,
    now,
  );

  insertUser.run(
    'usr-rider-2',
    'Maya Lin',
    'maya@fastgo.app',
    '+1 415 555 0199',
    hashPassword('rider123'),
    'user',
    'pending',
    'CA-DL-553120',
    '2028-11-20',
    'Driver License',
    1,
    0,
    now,
  );

  insertUser.run(
    'usr-rider-3',
    'Sam Carter',
    'sam@fastgo.app',
    '+1 415 555 0177',
    hashPassword('rider123'),
    'user',
    'verified',
    'CA-DL-774019',
    '2030-03-10',
    'Driver License',
    0,
    0,
    now,
  );

  const insertBooking = db.prepare(`
    INSERT INTO bookings (
      id, userId, bikeId, bikeName, bikeCode, category, rentalPlan, quantity, status,
      paymentStatus, paymentMethod, fulfillmentType, deliveryAddress, deliveryLat, deliveryLng,
      deliveryStatus, deliveryAgent, startStationId, endStationId, pickupTime, returnTime,
      baseFare, offerType, discountAmount, deliveryFee, taxAmount, depositAmount, totalPayable,
      depositStatus, depositRefundedAmount, damageNotes, promoCode, createdAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const pastPickup = new Date(Date.now() - 1000 * 60 * 60 * 72).toISOString();
  const pastReturn = new Date(Date.now() - 1000 * 60 * 60 * 48).toISOString();
  insertBooking.run(
    'bkg-seed-1',
    'usr-rider-1',
    'bk-302',
    'Hero Splendor Plus',
    'FG-MB-302',
    'motorbike',
    'daily',
    1,
    'completed',
    'paid',
    'whatsapp',
    'hub_pickup',
    null,
    null,
    null,
    'not_applicable',
    null,
    FASTGO_PICKUP_LOCATION.id,
    FASTGO_PICKUP_LOCATION.id,
    pastPickup,
    pastReturn,
    68,
    'first_booking',
    13.6,
    0,
    2.72,
    90,
    147.12,
    'refunded',
    90,
    'Returned clean, deposit fully refunded.',
    null,
    pastPickup,
  );

  const futurePickup = new Date(Date.now() + 1000 * 60 * 60 * 24).toISOString();
  const futureReturn = new Date(Date.now() + 1000 * 60 * 60 * 24 * 3).toISOString();
  insertBooking.run(
    'bkg-seed-2',
    'usr-rider-2',
    'bk-204',
    'VoltGlide Sprint',
    'FG-EB-204',
    'ebike',
    'daily',
    2,
    'pending_approval',
    'paid',
    'card',
    'doorstep_delivery',
    FASTGO_PICKUP_LOCATION.address,
    FASTGO_PICKUP_LOCATION.lat,
    FASTGO_PICKUP_LOCATION.lng,
    'scheduled',
    'Marcus V.',
    FASTGO_PICKUP_LOCATION.id,
    FASTGO_PICKUP_LOCATION.id,
    futurePickup,
    futureReturn,
    78,
    'first_booking',
    15.6,
    8,
    3.52,
    35,
    108.92,
    'held',
    0,
    null,
    null,
    now,
  );

  const insertMaint = db.prepare(`
    INSERT INTO maintenance_logs (id, bikeId, serviceType, notes, cost, technician, performedAt, nextDueDate, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertMaint.run(
    'mnt-seed-1',
    'bk-104',
    'brake_tire',
    'Replacing rear brake pads and truing rear wheel.',
    42.5,
    'Diego Torres',
    now,
    nextMonth,
    'in_progress',
  );
  insertMaint.run(
    'mnt-seed-2',
    'bk-302',
    'routine',
    '1000km oil change, tire pressure & ABS sensor check.',
    65.0,
    'Diego Torres',
    pastPickup,
    nextMonth,
    'completed',
  );

  const insertIssue = db.prepare(`
    INSERT INTO issues (id, userId, bikeId, bookingId, category, subject, description, status, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertIssue.run(
    'iss-seed-1',
    'usr-rider-1',
    'bk-302',
    'bkg-seed-1',
    'deposit',
    'Confirm deposit refund receipt',
    'Wanted to confirm my ₹90 security deposit was credited back.',
    'resolved',
    pastReturn,
  );
  insertIssue.run(
    'iss-seed-2',
    'usr-rider-2',
    'bk-204',
    'bkg-seed-2',
    'delivery',
    'Gate code for doorstep delivery',
    'Please call when arriving at Valencia St — gate code #4412.',
    'open',
    now,
  );

  const insertNotif = db.prepare(`
    INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
    VALUES (?, ?, ?, ?, ?, 0, ?)
  `);
  insertNotif.run(
    'ntf-seed-1',
    'usr-rider-1',
    'Security Deposit Refunded',
    'Your ₹90.00 deposit for booking bkg-seed-1 has been refunded in full.',
    'deposit',
    pastReturn,
  );
  insertNotif.run(
    'ntf-seed-2',
    'usr-rider-2',
    'Booking Received (20% First Offer Applied)',
    'Booking bkg-seed-2 is awaiting FASTGO approval. You saved ₹15.60 with the First Booking 20% offer.',
    'booking',
    now,
  );

  db.prepare(`
    INSERT INTO audit_logs (id, actorId, actorName, action, targetType, targetId, details, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'aud-seed-1',
    'system',
    'FASTGO',
    'INIT_CENTRAL_PRICING',
    'pricing_config',
    'central',
    'Configured FASTGO pricing and customer offers.',
    now,
  );
}

function ensureAdminAccount(db: DatabaseSync): void {
  const email = process.env.FASTGO_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.FASTGO_ADMIN_PASSWORD;
  if (!email || !password) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('FASTGO_ADMIN_EMAIL and FASTGO_ADMIN_PASSWORD must be configured');
    }
    db.prepare(`
      UPDATE users
      SET passwordHash = ?, emailVerified = 0, authVersion = authVersion + 1
      WHERE role = 'admin'
    `).run(hashPassword(crypto.randomBytes(32).toString('hex')));
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 14 || password.length > 128) {
    throw new Error('FASTGO_ADMIN_EMAIL must be valid and FASTGO_ADMIN_PASSWORD must be 14 to 128 characters');
  }

  const account = (db.prepare('SELECT id FROM users WHERE email = ? LIMIT 1').get(email) ??
    db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get()) as
    | { id: string }
    | undefined;
  if (account) {
    db.prepare(`
      UPDATE users
      SET email = ?, passwordHash = ?, role = 'admin', emailVerified = 1,
          deletedAt = NULL, authVersion = authVersion + 1
      WHERE id = ?
    `).run(email, hashPassword(password), account.id);
    db.prepare(`
      UPDATE users SET role = 'user', authVersion = authVersion + 1
      WHERE role = 'admin' AND id != ?
    `).run(account.id);
    return;
  }

  db.prepare(`
    INSERT INTO users (
      id, name, email, phone, passwordHash, emailVerified, role, kycStatus, createdAt
      ) VALUES (?, 'Dibesh', ?, '', ?, 1, 'admin', 'verified', ?)
  `).run(`usr-admin-${Date.now()}`, email, hashPassword(password), new Date().toISOString());
}
