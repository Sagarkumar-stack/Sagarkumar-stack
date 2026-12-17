import { MongoClient, type Db, type Document } from 'mongodb';
import crypto from 'node:crypto';
import {
  FASTGO_BOOKING_PHONE,
  FASTGO_PICKUP_LOCATION,
  FASTGO_WHATSAPP_URL,
} from '@fastgo/shared';
import { hashPassword } from './auth.ts';

type FastgoDocument = Document & { _id: string };

const DEMO_REVIEW_SAMPLES = [
  { customerName: 'Demo Rider 01', rating: 5, comment: 'The booking steps were easy to follow, and the pickup details were clear.' },
  { customerName: 'Demo Rider 02', rating: 4, comment: 'The scooter was clean and ready at the agreed pickup time.' },
  { customerName: 'Demo Rider 03', rating: 5, comment: 'A convenient way to explore Semiliguda. Support answered my questions quickly.' },
  { customerName: 'Demo Rider 04', rating: 4, comment: 'The price was clear before booking, and the vehicle handover was smooth.' },
  { customerName: 'Demo Rider 05', rating: 5, comment: 'Easy to reserve and straightforward to collect. I would consider booking again.' },
  { customerName: 'Demo Rider 06', rating: 4, comment: 'The bike suited my local trip, and the return instructions were simple.' },
  { customerName: 'Demo Rider 07', rating: 5, comment: 'Helpful staff and a simple booking process from start to finish.' },
  { customerName: 'Demo Rider 08', rating: 4, comment: 'Good option for getting around town. The booking information was easy to understand.' },
  { customerName: 'Demo Rider 09', rating: 5, comment: 'Pickup was convenient, and the scooter made local errands much easier.' },
  { customerName: 'Demo Rider 10', rating: 4, comment: 'Clear rental options and a friendly handover. The overall process felt simple.' },
  { customerName: 'Demo Rider 11', rating: 5, comment: 'The team explained the rental details clearly and helped me get started.' },
  { customerName: 'Demo Rider 12', rating: 4, comment: 'A useful local rental service with clear pricing and easy return guidance.' },
] as const;

export async function connectMongo(uri: string, databaseName?: string): Promise<{ client: MongoClient; db: Db }> {
  if (!uri.trim()) throw new Error('MONGODB_URI must be configured');
  const client = new MongoClient(uri, { appName: 'FASTGO API' });
  await client.connect();
  const db = client.db(databaseName);
  await initializeMongoIndexes(db);
  return { client, db };
}

export async function initializeMongoData(db: Db): Promise<void> {
  const now = new Date().toISOString();
  await Promise.all([
    db.collection<FastgoDocument>('pricing_config').updateOne(
      { id: 'central' },
      {
        $setOnInsert: {
          _id: 'central',
          id: 'central',
          baseDailyRate: 1000,
          firstBookingDiscountPct: 20,
          regularBookingDiscountPct: 10,
          firstBookingOfferActive: 1,
          regularBookingOfferActive: 1,
          availableHourlyDurations: '[1,2,3]',
          doorstepDeliveryFee: 8,
          lateReturnFeePerHour: 0,
          taxPct: 5,
          updatedAt: now,
        },
      },
      { upsert: true },
    ),
    db.collection<FastgoDocument>('stations').updateOne(
      { id: FASTGO_PICKUP_LOCATION.id },
      {
        $setOnInsert: {
          _id: FASTGO_PICKUP_LOCATION.id,
          id: FASTGO_PICKUP_LOCATION.id,
          name: FASTGO_PICKUP_LOCATION.name,
          address: FASTGO_PICKUP_LOCATION.address,
          lat: FASTGO_PICKUP_LOCATION.lat,
          lng: FASTGO_PICKUP_LOCATION.lng,
          radiusMeters: 150,
          capacity: 30,
          type: 'both',
          openHours: '07:00 - 22:00',
        },
      },
      { upsert: true },
    ),
    db.collection<FastgoDocument>('support_config').updateOne(
      { id: 'main' },
      {
        $setOnInsert: {
          _id: 'main',
          id: 'main',
          phone: FASTGO_BOOKING_PHONE,
          whatsappUrl: FASTGO_WHATSAPP_URL,
          supportHours: 'Every day, 7:00 AM - 10:00 PM',
          updatedAt: now,
        },
      },
      { upsert: true },
    ),
  ]);
  await Promise.all(
    DEMO_REVIEW_SAMPLES.map((sample, index) => {
      const suffix = String(index + 1).padStart(2, '0');
      const id = `demo-review-${suffix}`;
      return db.collection<FastgoDocument>('reviews').updateOne(
        { id },
        {
          $setOnInsert: {
            _id: id,
            id,
            bookingId: `demo-booking-review-${suffix}`,
            userId: `demo-rider-${suffix}`,
            ...sample,
            createdAt: new Date(Date.now() - index * 24 * 60 * 60 * 1000).toISOString(),
            isDemo: true,
          },
        },
        { upsert: true },
      );
    }),
  );
}

export async function ensureMongoAdmin(db: Db): Promise<void> {
  const email = process.env.FASTGO_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.FASTGO_ADMIN_PASSWORD;
  const admins = db.collection<FastgoDocument>('users');
  if (!email || !password) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('FASTGO_ADMIN_EMAIL and FASTGO_ADMIN_PASSWORD must be configured');
    }
    await admins.updateMany(
      { role: 'admin' },
      {
        $set: { passwordHash: hashPassword(crypto.randomBytes(32).toString('hex')), emailVerified: 0 },
        $inc: { authVersion: 1 },
      },
    );
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 14 || password.length > 128) {
    throw new Error('FASTGO_ADMIN_EMAIL must be valid and FASTGO_ADMIN_PASSWORD must be 14 to 128 characters');
  }

  const account = await admins.findOne({ email }, { projection: { id: 1 } }) ??
    await admins.findOne({ role: 'admin' }, { projection: { id: 1 } });
  if (account) {
    await admins.updateOne(
      { id: account.id },
      {
        $set: {
          email,
          passwordHash: hashPassword(password),
          role: 'admin',
          emailVerified: 1,
          deletedAt: null,
        },
        $inc: { authVersion: 1 },
      },
    );
    await admins.updateMany(
      { role: 'admin', id: { $ne: account.id } },
      { $set: { role: 'user' }, $inc: { authVersion: 1 } },
    );
    return;
  }
  const id = `usr-admin-${Date.now()}`;
  await admins.insertOne({
    _id: id,
    id,
    name: 'FASTGO Admin',
    email,
    phone: '',
    passwordHash: hashPassword(password),
    emailVerified: 1,
    authVersion: 0,
    deletedAt: null,
    role: 'admin',
    kycStatus: 'verified',
    licenseNumber: null,
    licenseExpiry: null,
    idDocumentType: null,
    totalBookings: 0,
    completedBookings: 0,
    createdAt: new Date().toISOString(),
  });
}

async function initializeMongoIndexes(db: Db): Promise<void> {
  const indexes: Array<[string, Document, { unique?: boolean; name: string }]> = [
    ['users', { id: 1 }, { unique: true, name: 'users_id_unique' }],
    ['users', { email: 1 }, { unique: true, name: 'users_email_unique' }],
    ['partners', { id: 1 }, { unique: true, name: 'partners_id_unique' }],
    ['partners', { ownerUserId: 1 }, { unique: true, name: 'partners_owner_unique' }],
    ['stations', { id: 1 }, { unique: true, name: 'stations_id_unique' }],
    ['bikes', { id: 1 }, { unique: true, name: 'bikes_id_unique' }],
    ['bikes', { code: 1 }, { unique: true, name: 'bikes_code_unique' }],
    ['bookings', { id: 1 }, { unique: true, name: 'bookings_id_unique' }],
    ['bookings', { bikeId: 1, status: 1, pickupTime: 1, returnTime: 1 }, { name: 'bookings_availability' }],
    ['bookings', { userId: 1, createdAt: -1 }, { name: 'bookings_user_history' }],
    ['reviews', { id: 1 }, { unique: true, name: 'reviews_id_unique' }],
    ['reviews', { bookingId: 1 }, { unique: true, name: 'reviews_booking_unique' }],
    ['maintenance_logs', { id: 1 }, { unique: true, name: 'maintenance_id_unique' }],
    ['issues', { id: 1 }, { unique: true, name: 'issues_id_unique' }],
    ['issue_messages', { id: 1 }, { unique: true, name: 'issue_messages_id_unique' }],
    ['support_config', { id: 1 }, { unique: true, name: 'support_config_id_unique' }],
    ['auth_tokens', { tokenHash: 1 }, { unique: true, name: 'auth_tokens_hash_unique' }],
    ['vehicle_images', { modelKey: 1 }, { unique: true, name: 'vehicle_images_key_unique' }],
    ['error_events', { id: 1 }, { unique: true, name: 'error_events_id_unique' }],
    ['notifications', { id: 1 }, { unique: true, name: 'notifications_id_unique' }],
    ['notifications', { userId: 1, createdAt: -1 }, { name: 'notifications_user_history' }],
    ['audit_logs', { id: 1 }, { unique: true, name: 'audit_logs_id_unique' }],
    ['promos', { code: 1 }, { unique: true, name: 'promos_code_unique' }],
    ['pricing_config', { id: 1 }, { unique: true, name: 'pricing_config_id_unique' }],
    ['app_migrations', { name: 1 }, { unique: true, name: 'app_migrations_name_unique' }],
  ];

  for (const [collectionName, keys, options] of indexes) {
    await db.collection(collectionName).createIndex(keys, options);
  }
}

