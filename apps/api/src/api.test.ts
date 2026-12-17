import 'dotenv/config';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import { createApp } from './app.ts';
import { createLegacySqliteFixture } from '../test/legacy-sqlite-fixture.ts';
import { connectMongo, ensureMongoAdmin, initializeMongoData } from './mongo.ts';
import { migrateLegacySqliteToMongo } from './sqlite-migration.ts';
import type { AuthEmail } from './mailer.ts';
import { FASTGO_PICKUP_LOCATION } from '@fastgo/shared';

process.env.FASTGO_SEED_DEMO_DATA = 'true';
process.env.FASTGO_ADMIN_EMAIL = 'admin@fastgo.test';
process.env.FASTGO_ADMIN_PASSWORD = 'FASTGO_Test_Admin_Password_2026!';
process.env.FASTGO_JWT_SECRET = 'FASTGO_test_secret_value_with_at_least_32_characters';

async function startTestServer() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fastgo-test-'));
  const legacyPath = path.join(tmpRoot, 'seed.sqlite');
  const legacyDb = createLegacySqliteFixture(legacyPath);
  legacyDb.close();
  const tmpBackups = path.join(tmpRoot, 'backups');
  const databaseName = `fastgo_test_${crypto.randomUUID().replaceAll('-', '')}`;
  const mongoUri = process.env.MONGODB_TEST_URI ?? process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/fastgo';
  const { client, db } = await connectMongo(mongoUri, databaseName);
  await migrateLegacySqliteToMongo(db, legacyPath);
  await initializeMongoData(db);
  await ensureMongoAdmin(db);
  const emails: AuthEmail[] = [];
  const app = createApp(db, tmpBackups, async (email) => {
    emails.push(email);
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    db,
    emails,
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
      await db.dropDatabase();
      await client.close();
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    },
  };
}

test('FastGo V1 API: advance calendar, first-booking 20% offer, admin approval, delivery, deposit refund, maintenance, and backups', async () => {
  const srv = await startTestServer();
  try {
    // 1. Login Sam (verified KYC, 0 bookings -> eligible for 20% First Booking Offer)
    const samLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'sam@fastgo.app', password: 'rider123' }),
    });
    assert.equal(samLogin.status, 200);
    const { token: samToken } = (await samLogin.json()) as { token: string };

    // 2. Check quote & availability for Vespa Elettrica (daily x 2 + doorstep delivery)
    const pickupTime = new Date(Date.now() + 1000 * 60 * 60 * 48).toISOString();
    const quoteRes = await fetch(`${srv.baseUrl}/api/bookings/quote`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${samToken}`,
      },
      body: JSON.stringify({
        bikeId: 'bk-301',
        rentalPlan: 'daily',
        quantity: 2,
        fulfillmentType: 'doorstep_delivery',
      }),
    });
    assert.equal(quoteRes.status, 200);
    const { quote, isFirstBooking } = (await quoteRes.json()) as {
      quote: { offerType: string; discountAmount: number; depositAmount: number; deliveryFee: number };
      isFirstBooking: boolean;
    };
    assert.equal(isFirstBooking, true);
    assert.equal(quote.offerType, 'first_booking');
    assert.equal(quote.discountAmount, 23.2); // 20% of 116
    assert.equal(quote.deliveryFee, 8);
    assert.equal(quote.depositAmount, 75);

    // 3. Create advance booking
    const bookRes = await fetch(`${srv.baseUrl}/api/bookings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${samToken}`,
      },
      body: JSON.stringify({
        bikeId: 'bk-301',
        rentalPlan: 'daily',
        quantity: 2,
        pickupTime,
        fulfillmentType: 'doorstep_delivery',
        deliveryAddress: '123 Howard St, SF',
        paymentMethod: 'whatsapp',
      }),
    });
    assert.equal(bookRes.status, 201);
    const { booking } = (await bookRes.json()) as {
      booking: { id: string; status: string; depositStatus: string; paymentStatus: string };
    };
    assert.equal(booking.status, 'pending_approval');
    assert.equal(booking.paymentStatus, 'unpaid');
    assert.equal(booking.depositStatus, 'none');

    const earlyReview = await fetch(`${srv.baseUrl}/api/reviews`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${samToken}`,
      },
      body: JSON.stringify({
        bookingId: booking.id,
        rating: 5,
        comment: 'A pleasant and easy rental experience.',
      }),
    });
    assert.equal(earlyReview.status, 409);

    // 4. Overlapping booking for same bike & dates should be blocked (409)
    const overlapRes = await fetch(`${srv.baseUrl}/api/bookings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${samToken}`,
      },
      body: JSON.stringify({
        bikeId: 'bk-301',
        rentalPlan: 'daily',
        quantity: 1,
        pickupTime,
        fulfillmentType: 'hub_pickup',
        paymentMethod: 'whatsapp',
      }),
    });
    assert.equal(overlapRes.status, 409);

    // 5. Admin approves booking, updates delivery, completes, and refunds security deposit
    const adminLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@fastgo.test', password: 'FASTGO_Test_Admin_Password_2026!' }),
    });
    const { token: adminToken } = (await adminLogin.json()) as { token: string };

    const confirmPayment = await fetch(`${srv.baseUrl}/api/admin/bookings/${booking.id}/payment`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ action: 'confirm_received' }),
    });
    assert.equal(confirmPayment.status, 200);

    const approveRes = await fetch(`${srv.baseUrl}/api/admin/bookings/${booking.id}/decision`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ action: 'approve' }),
    });
    assert.equal(approveRes.status, 200);

    const delRes = await fetch(`${srv.baseUrl}/api/admin/bookings/${booking.id}/delivery`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ deliveryStatus: 'out_for_delivery', deliveryAgent: 'Leo K.' }),
    });
    assert.equal(delRes.status, 200);

    const completeRes = await fetch(`${srv.baseUrl}/api/admin/bookings/${booking.id}/decision`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ action: 'complete' }),
    });
    assert.equal(completeRes.status, 200);

    const reviewRes = await fetch(`${srv.baseUrl}/api/reviews`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${samToken}`,
      },
      body: JSON.stringify({
        bookingId: booking.id,
        rating: 5,
        comment: 'A pleasant and easy rental experience.',
      }),
    });
    assert.equal(reviewRes.status, 201);
    const { review } = (await reviewRes.json()) as {
      review: { rating: number; comment: string };
    };
    assert.equal(review.rating, 5);
    assert.equal(review.comment, 'A pleasant and easy rental experience.');

    const duplicateReview = await fetch(`${srv.baseUrl}/api/reviews`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${samToken}`,
      },
      body: JSON.stringify({
        bookingId: booking.id,
        rating: 4,
        comment: 'Trying to add another review.',
      }),
    });
    assert.equal(duplicateReview.status, 409);
    const publicReviews = await fetch(`${srv.baseUrl}/api/reviews`);
    const { reviews } = (await publicReviews.json()) as {
      reviews: Array<{ id: string; rating: number; comment: string; customerName: string; isDemo?: boolean }>;
    };
    assert.ok(reviews.some((item) => item.rating === 5 && item.comment === 'A pleasant and easy rental experience.'));
    assert.ok(reviews.some((item) => item.customerName === 'Sam C.'));
    assert.ok(!reviews.some((item) => item.isDemo));

    await initializeMongoData(srv.db);
    const repeatedSeedResponse = await fetch(`${srv.baseUrl}/api/reviews`);
    const { reviews: repeatedSeedReviews } = (await repeatedSeedResponse.json()) as {
      reviews: Array<{ isDemo?: boolean }>;
    };
    assert.equal(repeatedSeedReviews.length, reviews.length);
    assert.ok(!repeatedSeedReviews.some((item) => item.isDemo));
    assert.equal(await srv.db.collection('reviews').countDocuments({ isDemo: true }), 0);

    const depRes = await fetch(`${srv.baseUrl}/api/admin/bookings/${booking.id}/deposit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ action: 'refund_partial', refundedAmount: 60, damageNotes: 'Minor mirror scratch' }),
    });
    assert.equal(depRes.status, 200);
    const depData = (await depRes.json()) as { booking: { depositStatus: string; depositRefundedAmount: number } };
    assert.equal(depData.booking.depositStatus, 'partially_forfeited');
    assert.equal(depData.booking.depositRefundedAmount, 60);

    // 6. Backup creation + business report
    const bkpRes = await fetch(`${srv.baseUrl}/api/admin/backups/create`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(bkpRes.status, 201);

    const repRes = await fetch(`${srv.baseUrl}/api/admin/reports`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(repRes.status, 200);
    const { report } = (await repRes.json()) as { report: { totalBikes: number; depositsRefunded: number } };
    assert.equal(report.totalBikes, 20);
    assert.ok(report.depositsRefunded >= 150);

    // 7. Notifications recorded for Sam
    const ntfRes = await fetch(`${srv.baseUrl}/api/notifications`, {
      headers: { Authorization: `Bearer ${samToken}` },
    });
    const { notifications } = (await ntfRes.json()) as { notifications: unknown[] };
    assert.ok(notifications.length >= 3);
  } finally {
    await srv.close();
  }
});

test('all ten FASTGO-owned Indian models can be quoted and booked', async () => {
  const srv = await startTestServer();
  try {
    await srv.db.collection('vehicle_images').updateMany({}, { $set: { category: 'legacy-extra-field' } });
    const login = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'sam@fastgo.app', password: 'rider123' }),
    });
    assert.equal(login.status, 200);
    const { token } = (await login.json()) as { token: string };

    const fleetResponse = await fetch(
      `${srv.baseUrl}/api/bikes?category=motorbike&ownershipType=fastgo_company`,
    );
    assert.equal(fleetResponse.status, 200);
    const { bikes } = (await fleetResponse.json()) as {
      bikes: Array<{ id: string; name: string; status: string }>;
    };
    const hourlyPrices = new Map([
      ['Honda Activa 6G', 150],
      ['Hero Splendor Plus', 180],
      ['Bajaj Pulsar N160', 220],
      ['TVS Jupiter 125', 150],
      ['Bajaj Platina 110', 180],
      ['TVS Apache RTR 160 4V', 220],
      ['TVS Ntorq 125', 150],
      ['Royal Enfield Classic 350', 220],
      ['Bajaj Dominar 400', 220],
      ['Bajaj CT 100', 180],
    ]);
    assert.equal(bikes.length, hourlyPrices.size);
    assert.deepEqual(new Set(bikes.map((bike) => bike.name)), new Set(hourlyPrices.keys()));

    for (const [index, bike] of bikes.entries()) {
      assert.equal(bike.status, 'available', `${bike.name} should be available for booking`);
      const pickupTime = new Date(Date.now() + 48 * 60 * 60 * 1000 + index * 4 * 60 * 60 * 1000).toISOString();
      const quoteResponse = await fetch(`${srv.baseUrl}/api/bookings/quote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          bikeId: bike.id,
          rentalPlan: 'hourly',
          quantity: 1,
          fulfillmentType: 'hub_pickup',
        }),
      });
      assert.equal(quoteResponse.status, 200, `${bike.name} should have a valid rental quote`);
      const { quote } = (await quoteResponse.json()) as { quote: { baseFare: number } };
      assert.equal(quote.baseFare, hourlyPrices.get(bike.name), `${bike.name} hourly price`);

      const bookingResponse = await fetch(`${srv.baseUrl}/api/bookings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          bikeId: bike.id,
          rentalPlan: 'hourly',
          quantity: 1,
          pickupTime,
          fulfillmentType: 'hub_pickup',
          paymentMethod: 'whatsapp',
        }),
      });
      const result = (await bookingResponse.json()) as {
        booking?: { paymentStatus: string };
        error?: string;
      };
      assert.equal(bookingResponse.status, 201, `${bike.name}: ${result.error ?? 'booking failed'}`);
      assert.equal(result.booking?.paymentStatus, 'unpaid');
    }
  } finally {
    await srv.close();
  }
});

test('hourly pricing, admin duration settings, KYC enforcement, and return reminders', async () => {
  const srv = await startTestServer();
  try {
    const login = async (email: string, password: string) => {
      const response = await fetch(`${srv.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      assert.equal(response.status, 200);
      return (await response.json()) as { token: string };
    };
    const { token: adminToken } = await login('admin@fastgo.test', 'FASTGO_Test_Admin_Password_2026!');
    const { token: samToken } = await login('sam@fastgo.app', 'rider123');
    const { token: mayaToken } = await login('maya@fastgo.app', 'rider123');

    const updateConfig = await fetch(`${srv.baseUrl}/api/admin/pricing-config`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ availableHourlyDurations: [1, 2], lateReturnFeePerHour: 40 }),
    });
    assert.equal(updateConfig.status, 200);
    const configData = (await updateConfig.json()) as {
      pricingConfig: { availableHourlyDurations: number[]; lateReturnFeePerHour: number };
    };
    assert.deepEqual(configData.pricingConfig.availableHourlyDurations, [1, 2]);
    assert.equal(configData.pricingConfig.lateReturnFeePerHour, 40);

    const addBike = await fetch(`${srv.baseUrl}/api/admin/bikes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        code: 'FG-MB-TEST',
        name: 'Pulsar N160',
        brand: 'Bajaj',
        model: 'N160',
        category: 'motorbike',
        plateNumber: 'FG-TEST',
        helmetIncluded: true,
        depositRequired: 120,
        pricePerHour: 18,
        pricePerDay: 1000,
        pricePerWeek: 5000,
        pricePerMonth: 15000,
        stationId: FASTGO_PICKUP_LOCATION.id,
      }),
    });
    assert.equal(addBike.status, 201);
    const bikeData = (await addBike.json()) as {
      bike: { id: string; pricePerHour: number; pricePerTwoHours: number; pricePerThreeHours: number };
    };
    assert.equal(bikeData.bike.pricePerHour, 220);
    assert.equal(bikeData.bike.pricePerTwoHours, 380);
    assert.equal(bikeData.bike.pricePerThreeHours, 520);

    const pickupTime = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const quoteResponse = await fetch(`${srv.baseUrl}/api/bookings/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${samToken}` },
      body: JSON.stringify({
        bikeId: bikeData.bike.id,
        rentalPlan: 'hourly',
        quantity: 2,
        fulfillmentType: 'hub_pickup',
      }),
    });
    assert.equal(quoteResponse.status, 200);
    const quoteData = (await quoteResponse.json()) as { quote: { baseFare: number } };
    assert.equal(quoteData.quote.baseFare, 380);

    const bookingResponse = await fetch(`${srv.baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${samToken}` },
      body: JSON.stringify({
        bikeId: bikeData.bike.id,
        rentalPlan: 'hourly',
        quantity: 2,
        pickupTime,
        fulfillmentType: 'hub_pickup',
        paymentMethod: 'whatsapp',
      }),
    });
    assert.equal(bookingResponse.status, 201);
    const { booking } = (await bookingResponse.json()) as {
      booking: { id: string; returnTime: string };
    };
    assert.equal(
      new Date(booking.returnTime).getTime() - new Date(pickupTime).getTime(),
      2 * 60 * 60 * 1000,
    );
    const reminder = await srv.db.collection('notifications').findOne(
      { relatedBookingId: booking.id, title: 'Return-Time Reminder' },
      { projection: { scheduledAt: 1 } },
    ) as { scheduledAt: string } | null;
    assert.ok(reminder);
    assert.equal(
      new Date(reminder.scheduledAt).getTime(),
      new Date(booking.returnTime).getTime() - 60 * 60 * 1000,
    );

    const unverifiedBooking = await fetch(`${srv.baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mayaToken}` },
      body: JSON.stringify({
        bikeId: bikeData.bike.id,
        rentalPlan: 'daily',
        quantity: 1,
        pickupTime,
        fulfillmentType: 'hub_pickup',
        paymentMethod: 'whatsapp',
      }),
    });
    assert.equal(unverifiedBooking.status, 403);
  } finally {
    await srv.close();
  }
});

test('KYC can be submitted without an ID photo URL', async () => {
  const srv = await startTestServer();
  try {
    const login = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'maya@fastgo.app', password: 'rider123' }),
    });
    const { token } = (await login.json()) as { token: string };
    const response = await fetch(`${srv.baseUrl}/api/user/kyc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        idDocumentType: 'Driver License',
        licenseNumber: 'OD-DL-553120',
        licenseExpiry: '2030-11-20',
      }),
    });
    assert.equal(response.status, 200);
    const { user } = (await response.json()) as {
      user: { kycStatus: string; documentPreviewUrl?: string };
    };
    assert.equal(user.kycStatus, 'pending');
    assert.equal(user.documentPreviewUrl, undefined);
    const storedUser = await srv.db.collection('users').findOne({ id: 'usr-rider-2' });
    assert.equal(storedUser && Object.hasOwn(storedUser, 'documentPreviewUrl'), false);
  } finally {
    await srv.close();
  }
});

test('database migration removes legacy wallet, ID-photo, and Razorpay fields while preserving bookings', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fastgo-payment-migration-'));
  const dbPath = path.join(tmpDir, 'fastgo.sqlite');
  let db: ReturnType<typeof createLegacySqliteFixture> | null = null;
  let migrated: ReturnType<typeof createLegacySqliteFixture> | null = null;
  try {
    db = createLegacySqliteFixture(dbPath);
    db.exec(`
      ALTER TABLE users ADD COLUMN documentPreviewUrl TEXT;
      ALTER TABLE users ADD COLUMN walletBalance REAL NOT NULL DEFAULT 0;
      ALTER TABLE bookings ADD COLUMN razorpayOrderId TEXT;
      ALTER TABLE bookings ADD COLUMN razorpayPaymentId TEXT;
      CREATE UNIQUE INDEX idx_bookings_razorpay_order
        ON bookings (razorpayOrderId) WHERE razorpayOrderId IS NOT NULL;
      CREATE UNIQUE INDEX idx_bookings_razorpay_payment
        ON bookings (razorpayPaymentId) WHERE razorpayPaymentId IS NOT NULL;
    `);
    const booking = db.prepare('SELECT id FROM bookings LIMIT 1').get() as { id: string };
    db.prepare(`
      UPDATE users SET documentPreviewUrl = 'https://example.test/id.jpg', walletBalance = 25
      WHERE id = 'usr-rider-1'
    `).run();
    db.prepare(`
      UPDATE bookings SET paymentMethod = 'razorpay',
        razorpayOrderId = 'order_legacy', razorpayPaymentId = 'payment_legacy'
      WHERE id = ?
    `).run(booking.id);
    db.close();
    db = null;

    migrated = createLegacySqliteFixture(dbPath);
    const userColumns = migrated.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
    const bookingColumns = migrated.prepare('PRAGMA table_info(bookings)').all() as Array<{ name: string }>;
    assert.equal(
      userColumns.some((column) => ['documentPreviewUrl', 'walletBalance'].includes(column.name)),
      false,
    );
    assert.equal(
      bookingColumns.some((column) => ['razorpayOrderId', 'razorpayPaymentId'].includes(column.name)),
      false,
    );
    const preservedBooking = migrated.prepare('SELECT * FROM bookings WHERE id = ?').get(booking.id) as {
      paymentMethod: string;
      bikeName: string;
    };
    assert.equal(preservedBooking.paymentMethod, 'legacy');
    assert.ok(preservedBooking.bikeName);
  } finally {
    db?.close();
    migrated?.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('partner vehicle requests stay pending until the verified owner approves them', async () => {
  const srv = await startTestServer();
  try {
    const customerLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'sam@fastgo.app', password: 'rider123' }),
    });
    const { token: customerToken } = (await customerLogin.json()) as { token: string };
    const pastBooking = await fetch(`${srv.baseUrl}/api/bookings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        bikeId: 'bk-303',
        rentalPlan: 'daily',
        quantity: 1,
        pickupTime: new Date(Date.now() - 1000).toISOString(),
        fulfillmentType: 'hub_pickup',
        paymentMethod: 'whatsapp',
      }),
    });
    assert.equal(pastBooking.status, 400);

    const bookingResponse = await fetch(`${srv.baseUrl}/api/bookings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        bikeId: 'bk-303',
        rentalPlan: 'daily',
        quantity: 1,
        pickupTime: new Date(Date.now() + 1000 * 60 * 60 * 24 * 10).toISOString(),
        fulfillmentType: 'hub_pickup',
        paymentMethod: 'whatsapp',
      }),
    });
    assert.equal(bookingResponse.status, 201);
    const { booking } = (await bookingResponse.json()) as {
      booking: { id: string; status: string; approvalAuthority: string };
    };
    assert.equal(booking.status, 'pending_approval');
    assert.equal(booking.approvalAuthority, 'partner_owner');

    const forbiddenDecision = await fetch(
      `${srv.baseUrl}/api/partner/bookings/${booking.id}/decision`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({ action: 'approve' }),
      },
    );
    assert.equal(forbiddenDecision.status, 403);

    const partnerLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'partner@fastgo.app', password: 'partner123' }),
    });
    const { token: partnerToken } = (await partnerLogin.json()) as { token: string };
    const partnerBookings = await fetch(`${srv.baseUrl}/api/partner/bookings`, {
      headers: { Authorization: `Bearer ${partnerToken}` },
    });
    assert.equal(partnerBookings.status, 200);
    const { bookings } = (await partnerBookings.json()) as {
      bookings: Array<{ id: string; status: string }>;
    };
    assert.ok(bookings.some((item) => item.id === booking.id && item.status === 'pending_approval'));

    const adminLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@fastgo.test', password: 'FASTGO_Test_Admin_Password_2026!' }),
    });
    const { token: adminToken } = (await adminLogin.json()) as { token: string };
    const confirmPayment = await fetch(`${srv.baseUrl}/api/admin/bookings/${booking.id}/payment`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ action: 'confirm_received' }),
    });
    assert.equal(confirmPayment.status, 200);

    const approvalResponse = await fetch(
      `${srv.baseUrl}/api/partner/bookings/${booking.id}/decision`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${partnerToken}`,
        },
        body: JSON.stringify({ action: 'approve' }),
      },
    );
    assert.equal(approvalResponse.status, 200);
    const { booking: approvedBooking } = (await approvalResponse.json()) as {
      booking: { status: string };
    };
    assert.equal(approvedBooking.status, 'approved');
  } finally {
    await srv.close();
  }
});

test('demo pickup and vehicle inventory are centered on Semiliguda Bus Stand by Sagar Hotel', async () => {
  const srv = await startTestServer();
  try {
    const [stationResponse, bikeResponse, promoResponse] = await Promise.all([
      fetch(`${srv.baseUrl}/api/stations`),
      fetch(`${srv.baseUrl}/api/bikes`),
      fetch(`${srv.baseUrl}/api/promos`),
    ]);
    assert.equal(stationResponse.status, 200);
    assert.equal(bikeResponse.status, 200);
    const { stations } = (await stationResponse.json()) as {
      stations: Array<{ id: string; address: string; lat: number; lng: number }>;
    };
    const { bikes } = (await bikeResponse.json()) as {
      bikes: Array<{
        id: string;
        name: string;
        stationId: string | null;
        lat: number;
        lng: number;
        imageUrl: string | null;
        pricePerHour: number;
        pricePerTwoHours: number;
        pricePerThreeHours: number;
      }>;
    };
    const { promos } = (await promoResponse.json()) as {
      promos: Array<{ code: string }>;
    };
    assert.equal(stations.length, 1);
    assert.equal(stations[0].id, FASTGO_PICKUP_LOCATION.id);
    assert.equal(stations[0].address, FASTGO_PICKUP_LOCATION.address);
    assert.equal(stations[0].lat, FASTGO_PICKUP_LOCATION.lat);
    assert.equal(stations[0].lng, FASTGO_PICKUP_LOCATION.lng);
    assert.equal(bikes.length, 20);
    assert.ok(
      bikes.every(
        (bike) =>
          bike.stationId === FASTGO_PICKUP_LOCATION.id &&
          bike.lat === FASTGO_PICKUP_LOCATION.lat &&
          bike.lng === FASTGO_PICKUP_LOCATION.lng &&
          typeof bike.imageUrl === 'string' &&
          (bike.imageUrl.startsWith('https://') || bike.imageUrl === '/vehicle-placeholder.svg'),
      ),
    );
    const expectedIndianFleet = [
      ['bk-301', 'Honda Activa 6G', 150, 250, 350],
      ['bk-302', 'Hero Splendor Plus', 180, 300, 400],
      ['bk-305', 'Bajaj Pulsar N160', 220, 380, 520],
      ['bk-306', 'TVS Jupiter 125', 150, 250, 350],
      ['bk-307', 'Bajaj Platina 110', 180, 300, 400],
      ['bk-308', 'TVS Apache RTR 160 4V', 220, 380, 520],
      ['bk-309', 'TVS Ntorq 125', 150, 250, 350],
      ['bk-310', 'Royal Enfield Classic 350', 220, 380, 520],
      ['bk-311', 'Bajaj Dominar 400', 220, 380, 520],
      ['bk-312', 'Bajaj CT 100', 180, 300, 400],
    ] as const;
    for (const [id, name, oneHour, twoHours, threeHours] of expectedIndianFleet) {
      const bike = bikes.find((item) => item.id === id);
      assert.ok(bike);
      assert.equal(bike.name, name);
      assert.deepEqual(
        [bike.pricePerHour, bike.pricePerTwoHours, bike.pricePerThreeHours],
        [oneHour, twoHours, threeHours],
      );
    }
    assert.ok(promos.some((promo) => promo.code === 'SEMILIGUDA15'));

    const adminLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@fastgo.test', password: 'FASTGO_Test_Admin_Password_2026!' }),
    });
    const { user } = (await adminLogin.json()) as { user: { name: string } };
    assert.equal(user.name, 'Dibesh');
  } finally {
    await srv.close();
  }
});

test('WhatsApp bookings require staff payment confirmation and refunds are manually confirmed', async () => {
  const srv = await startTestServer();
  try {
    assert.equal((await fetch(`${srv.baseUrl}/api/payments/razorpay/config`)).status, 404);
    assert.equal((await fetch(`${srv.baseUrl}/api/user/wallet/topup`, { method: 'POST' })).status, 404);

    const login = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'sam@fastgo.app', password: 'rider123' }),
    });
    const { token } = (await login.json()) as { token: string };
    const invalidPaymentMethod = await fetch(`${srv.baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        bikeId: 'bk-101',
        rentalPlan: 'daily',
        quantity: 1,
        pickupTime: new Date(Date.now() + 1000 * 60 * 60 * 48).toISOString(),
        fulfillmentType: 'hub_pickup',
        paymentMethod: 'razorpay',
      }),
    });
    assert.equal(invalidPaymentMethod.status, 400);

    const bookingResponse = await fetch(`${srv.baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        bikeId: 'bk-101',
        rentalPlan: 'daily',
        quantity: 1,
        pickupTime: new Date(Date.now() + 1000 * 60 * 60 * 48).toISOString(),
        fulfillmentType: 'hub_pickup',
        paymentMethod: 'whatsapp',
      }),
    });
    assert.equal(bookingResponse.status, 201);
    const { booking } = (await bookingResponse.json()) as {
      booking: { id: string; paymentStatus: string; paymentMethod: string; depositStatus: string };
    };
    assert.equal(booking.paymentStatus, 'unpaid');
    assert.equal(booking.paymentMethod, 'whatsapp');
    assert.equal(booking.depositStatus, 'none');

    const adminLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@fastgo.test', password: 'FASTGO_Test_Admin_Password_2026!' }),
    });
    const { token: adminToken } = (await adminLogin.json()) as { token: string };
    const approveUnpaid = await fetch(
      `${srv.baseUrl}/api/admin/bookings/${booking.id}/decision`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ action: 'approve' }),
      },
    );
    assert.equal(approveUnpaid.status, 409);

    const confirmPayment = await fetch(`${srv.baseUrl}/api/admin/bookings/${booking.id}/payment`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ action: 'confirm_received' }),
    });
    assert.equal(confirmPayment.status, 200);
    const { booking: paidBooking } = (await confirmPayment.json()) as {
      booking: { paymentStatus: string; depositStatus: string };
    };
    assert.equal(paidBooking.paymentStatus, 'paid');
    assert.equal(paidBooking.depositStatus, 'held');

    const cancelPaid = await fetch(`${srv.baseUrl}/api/bookings/${booking.id}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(cancelPaid.status, 200);
    const { booking: cancelledBooking } = (await cancelPaid.json()) as {
      booking: { paymentStatus: string };
    };
    assert.equal(cancelledBooking.paymentStatus, 'refund_pending');

    const confirmRefund = await fetch(`${srv.baseUrl}/api/admin/bookings/${booking.id}/payment`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ action: 'confirm_refunded' }),
    });
    assert.equal(confirmRefund.status, 200);
    const { booking: refundedBooking } = (await confirmRefund.json()) as {
      booking: { paymentStatus: string; depositStatus: string };
    };
    assert.equal(refundedBooking.paymentStatus, 'refunded');
    assert.equal(refundedBooking.depositStatus, 'refunded');
  } finally {
    await srv.close();
  }
});

test('existing San Francisco demo data migrates to the configured Semiliguda pickup point', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fastgo-location-'));
  const dbPath = path.join(tmpDir, 'fastgo.sqlite');
  let legacyDb: ReturnType<typeof createLegacySqliteFixture> | null = null;
  let migratedDb: ReturnType<typeof createLegacySqliteFixture> | null = null;
  try {
    legacyDb = createLegacySqliteFixture(dbPath);
    legacyDb.prepare(`
      INSERT INTO stations (id, name, address, lat, lng, radiusMeters, capacity, type, openHours)
      VALUES ('st-market', 'Market St Flagship Hub', '885 Market St, San Francisco', 37.7841, -122.4076, 150, 28, 'both', '06:00 - 23:00')
    `).run();
    legacyDb.prepare("UPDATE bikes SET stationId = 'st-market'").run();
    legacyDb.prepare(`
      UPDATE bookings SET startStationId = 'st-market', endStationId = 'st-market'
    `).run();
    legacyDb.prepare('DELETE FROM stations WHERE id = ?').run(FASTGO_PICKUP_LOCATION.id);
    legacyDb.close();
    legacyDb = null;

    migratedDb = createLegacySqliteFixture(dbPath);
    const stations = migratedDb.prepare('SELECT id, address FROM stations').all() as Array<{
      id: string;
      address: string;
    }>;
    const bikes = migratedDb.prepare('SELECT stationId, lat, lng FROM bikes').all() as Array<{
      stationId: string;
      lat: number;
      lng: number;
    }>;
    assert.equal(stations.length, 1);
    assert.equal(stations[0].id, FASTGO_PICKUP_LOCATION.id);
    assert.equal(stations[0].address, FASTGO_PICKUP_LOCATION.address);
    assert.ok(
      bikes.every(
        (bike) =>
          bike.stationId === FASTGO_PICKUP_LOCATION.id &&
          bike.lat === FASTGO_PICKUP_LOCATION.lat &&
          bike.lng === FASTGO_PICKUP_LOCATION.lng,
      ),
    );
  } finally {
    if (legacyDb) legacyDb.close();
    if (migratedDb) migratedDb.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('support tickets enforce booking ownership and preserve customer/admin replies and settings', async () => {
  const srv = await startTestServer();
  try {
    const supportConfigRes = await fetch(`${srv.baseUrl}/api/support/config`);
    assert.equal(supportConfigRes.status, 200);
    const initialConfig = (await supportConfigRes.json()) as {
      supportConfig: { phone: string; whatsappUrl: string; supportHours: string };
    };
    assert.match(initialConfig.supportConfig.phone, /9124314053/);
    assert.match(initialConfig.supportConfig.whatsappUrl, /wa\.me\/919124314053/);

    const customerLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'sam@fastgo.app', password: 'rider123' }),
    });
    const { token: customerToken } = (await customerLogin.json()) as { token: string };
    const otherCustomersBooking = await fetch(`${srv.baseUrl}/api/user/issues`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({
        bookingId: 'bkg-seed-1',
        category: 'booking_confirmation',
        subject: 'Booking confirmation',
        description: 'Please check this booking.',
      }),
    });
    assert.equal(otherCustomersBooking.status, 404);

    const createRes = await fetch(`${srv.baseUrl}/api/user/issues`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({
        category: 'breakdown_emergency',
        subject: 'Vehicle issue',
        description: 'I need help with my rental.',
        attachmentData: 'data:image/png;base64,SGVsbG8=',
      }),
    });
    assert.equal(createRes.status, 201);
    const { issue } = (await createRes.json()) as {
      issue: { id: string; status: string; attachmentData: string; messages: Array<{ message: string }> };
    };
    assert.match(issue.id, /^iss-[a-f0-9]{8}$/);
    assert.equal(issue.status, 'open');
    assert.equal(issue.attachmentData, 'data:image/png;base64,SGVsbG8=');
    assert.equal(issue.messages.length, 1);

    const otherLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'maya@fastgo.app', password: 'rider123' }),
    });
    const { token: otherToken } = (await otherLogin.json()) as { token: string };
    const unauthorizedReply = await fetch(`${srv.baseUrl}/api/user/issues/${issue.id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${otherToken}` },
      body: JSON.stringify({ message: 'Trying to access another customer ticket.' }),
    });
    assert.equal(unauthorizedReply.status, 404);

    const adminLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@fastgo.test', password: 'FASTGO_Test_Admin_Password_2026!' }),
    });
    const { token: adminToken } = (await adminLogin.json()) as { token: string };
    const adminReply = await fetch(`${srv.baseUrl}/api/admin/issues/${issue.id}/replies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ message: 'FASTGO Support is reviewing your request.' }),
    });
    assert.equal(adminReply.status, 201);

    const customerIssuesRes = await fetch(`${srv.baseUrl}/api/user/issues`, {
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    const customerIssues = (await customerIssuesRes.json()) as {
      issues: Array<{ id: string; status: string; messages: Array<{ authorRole: string; message: string }> }>;
    };
    assert.equal(customerIssues.issues[0].status, 'in_progress');
    assert.equal(customerIssues.issues[0].messages.length, 2);
    assert.equal(customerIssues.issues[0].messages[1].authorRole, 'admin');

    const statusRes = await fetch(`${srv.baseUrl}/api/admin/issues/${issue.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'resolved' }),
    });
    assert.equal(statusRes.status, 200);
    const reopenRes = await fetch(`${srv.baseUrl}/api/user/issues/${issue.id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ message: 'The issue is still happening.' }),
    });
    assert.equal(reopenRes.status, 201);
    const reopenedIssues = (await (await fetch(`${srv.baseUrl}/api/user/issues`, {
      headers: { Authorization: `Bearer ${customerToken}` },
    })).json()) as { issues: Array<{ id: string; status: string }> };
    assert.equal(reopenedIssues.issues[0].status, 'open');

    const configUpdate = await fetch(`${srv.baseUrl}/api/admin/support/config`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        phone: '+919999000000',
        whatsappUrl: 'https://wa.me/919999000000',
        supportHours: 'Every day, 8 AM to 9 PM IST',
      }),
    });
    assert.equal(configUpdate.status, 200);
    const updatedConfig = (await (await fetch(`${srv.baseUrl}/api/support/config`)).json()) as {
      supportConfig: { phone: string; supportHours: string };
    };
    assert.equal(updatedConfig.supportConfig.phone, '+919999000000');
    assert.equal(updatedConfig.supportConfig.supportHours, 'Every day, 8 AM to 9 PM IST');
  } finally {
    await srv.close();
  }
});

test('FASTGO account onboarding verifies email, resets passwords, revokes sessions, and anonymizes deletion', async () => {
  const srv = await startTestServer();
  const email = 'new-rider@example.test';
  const initialPassword = 'RiderPassword-2026!';
  try {
    const registration = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'New Rider', email, phone: '+919999000000', password: initialPassword }),
    });
    assert.equal(registration.status, 201);
    const registrationData = (await registration.json()) as {
      email: string;
      developmentVerificationUrl?: string;
    };
    assert.equal(registrationData.email, email);
    assert.equal(srv.emails.length, 1);
    const unverifiedLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: initialPassword }),
    });
    assert.equal(unverifiedLogin.status, 403);

    const resend = await fetch(`${srv.baseUrl}/api/auth/verify-email/resend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    assert.equal(resend.status, 200);
    const resendData = (await resend.json()) as { developmentVerificationUrl?: string };
    if (
      process.env.NODE_ENV !== 'production' &&
      (!process.env.FASTGO_SMTP_HOST?.trim() || !process.env.FASTGO_SMTP_FROM?.trim())
    ) {
      assert.ok(registrationData.developmentVerificationUrl);
      assert.ok(resendData.developmentVerificationUrl);
    }

    const verificationLink =
      resendData.developmentVerificationUrl ??
      /https?:\/\/\S+/.exec(srv.emails[1].text)?.[0];
    assert.ok(verificationLink);
    const verificationToken = new URL(verificationLink).searchParams.get('token');
    assert.ok(verificationToken);
    const verified = await fetch(`${srv.baseUrl}/api/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: verificationToken }),
    });
    assert.equal(verified.status, 200);

    const login = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: initialPassword }),
    });
    assert.equal(login.status, 200);
    const { token: beforeReset } = (await login.json()) as { token: string };

    const resetRequested = await fetch(`${srv.baseUrl}/api/auth/password-reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    assert.equal(resetRequested.status, 200);
    const resetRequestData = (await resetRequested.json()) as { developmentResetUrl?: string };
    if (
      process.env.NODE_ENV !== 'production' &&
      (!process.env.FASTGO_SMTP_HOST?.trim() || !process.env.FASTGO_SMTP_FROM?.trim())
    ) {
      assert.ok(resetRequestData.developmentResetUrl);
    }
    const resetLink = resetRequestData.developmentResetUrl ?? /https?:\/\/\S+/.exec(srv.emails[2].text)?.[0];
    assert.ok(resetLink);
    const resetToken = new URL(resetLink).searchParams.get('token');
    assert.ok(resetToken);
    const nextPassword = 'NewRiderPassword-2026!';
    const reset = await fetch(`${srv.baseUrl}/api/auth/password-reset/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: resetToken, password: nextPassword }),
    });
    assert.equal(reset.status, 200);
    const invalidatedSession = await fetch(`${srv.baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${beforeReset}` },
    });
    assert.equal(invalidatedSession.status, 401);
    const publicFleetWithOldSession = await fetch(`${srv.baseUrl}/api/bikes`, {
      headers: { Authorization: `Bearer ${beforeReset}` },
    });
    assert.equal(publicFleetWithOldSession.status, 200);

    const nextLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: nextPassword }),
    });
    const { token: beforeLogout } = (await nextLogin.json()) as { token: string };
    const logout = await fetch(`${srv.baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${beforeLogout}` },
    });
    assert.equal(logout.status, 200);
    assert.equal((await fetch(`${srv.baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${beforeLogout}` },
    })).status, 401);

    const activeLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: nextPassword }),
    });
    const { token: deletionToken } = (await activeLogin.json()) as { token: string };
    const deleted = await fetch(`${srv.baseUrl}/api/user/account`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${deletionToken}` },
    });
    assert.equal(deleted.status, 200);
    assert.equal((await fetch(`${srv.baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${deletionToken}` },
    })).status, 401);
    const retained = await srv.db.collection('users').findOne(
      { email: /^deleted-.*@deleted\.fastgo\.invalid$/ },
      { projection: { deletedAt: 1, email: 1, phone: 1 } },
    ) as { deletedAt: string; email: string; phone: string } | null;
    assert.ok(retained?.deletedAt);
    assert.equal(retained?.phone, '');
  } finally {
    await srv.close();
  }
});

test('FASTGO vehicle photo cache returns licensed attribution and admin error logs redact secrets', async () => {
  const srv = await startTestServer();
  try {
    await srv.db.collection('vehicle_images').updateOne(
      { modelKey: 'activa' },
      {
        $set: {
          modelKey: 'activa',
          fileName: 'File:Honda Activa 6G.jpg',
          imageUrl: 'https://upload.wikimedia.org/example/activa.jpg',
          attribution: 'Photographer Name',
          sourceUrl: 'https://commons.wikimedia.org/wiki/File:Honda_Activa_6G.jpg',
          license: 'CC BY-SA 4.0',
          licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
          updatedAt: new Date().toISOString(),
        },
        $setOnInsert: { _id: 'activa' },
      },
      { upsert: true },
    );
    const bikesResponse = await fetch(`${srv.baseUrl}/api/bikes`);
    const { bikes } = (await bikesResponse.json()) as {
      bikes: Array<{ name: string; imageUrl: string; imageAttribution?: string; imageLicense?: string }>;
    };
    const activa = bikes.find((bike) => bike.name === 'Honda Activa 6G');
    assert.equal(activa?.imageUrl, 'https://upload.wikimedia.org/example/activa.jpg');
    assert.equal(activa?.imageAttribution, 'Photographer Name');
    assert.equal(activa?.imageLicense, 'CC BY-SA 4.0');

    const report = await fetch(`${srv.baseUrl}/api/client-errors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Failure for rider@example.test with token=super-secret-token',
        route: '/reset-password?token=private-query-token',
      }),
    });
    assert.equal(report.status, 202);
    const adminLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@fastgo.test', password: 'FASTGO_Test_Admin_Password_2026!' }),
    });
    const { token } = (await adminLogin.json()) as { token: string };
    const adminErrors = await fetch(`${srv.baseUrl}/api/admin/errors`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const { errors } = (await adminErrors.json()) as { errors: Array<{ message: string; route: string }> };
    assert.equal(errors[0].message, 'Failure for [redacted-email] with token=[redacted]');
    assert.equal(errors[0].route, '/reset-password?token=[redacted]');
  } finally {
    await srv.close();
  }
});

test('FASTGO authentication endpoints throttle repeated failed login attempts', async () => {
  const srv = await startTestServer();
  try {
    let response: Response | undefined;
    for (let attempt = 0; attempt < 11; attempt += 1) {
      response = await fetch(`${srv.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'unknown@example.test', password: 'not-the-password' }),
      });
    }
    assert.equal(response?.status, 429);
  } finally {
    await srv.close();
  }
});

test('MongoDB booking lock rejects simultaneous overlapping reservations', async () => {
  const srv = await startTestServer();
  try {
    const login = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'sam@fastgo.app', password: 'rider123' }),
    });
    const { token } = (await login.json()) as { token: string };
    const pickupTime = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
    const payload = JSON.stringify({
      bikeId: 'bk-301',
      rentalPlan: 'daily',
      quantity: 1,
      pickupTime,
      fulfillmentType: 'hub_pickup',
      paymentMethod: 'whatsapp',
    });
    const submit = () => fetch(`${srv.baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: payload,
    });
    const results = await Promise.all([submit(), submit()]);
    assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
    assert.equal(
      await srv.db.collection('bookings').countDocuments({ bikeId: 'bk-301', pickupTime }),
      1,
    );
  } finally {
    await srv.close();
  }
});

test('SQLite import refuses to overwrite an existing MongoDB dataset', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fastgo-import-safety-'));
  const legacyPath = path.join(tmpRoot, 'legacy.sqlite');
  const legacyDb = createLegacySqliteFixture(legacyPath);
  legacyDb.close();
  const databaseName = `fastgo_test_${crypto.randomUUID().replaceAll('-', '')}`;
  const mongoUri = process.env.MONGODB_TEST_URI ?? process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/fastgo';
  const { client, db } = await connectMongo(mongoUri, databaseName);
  try {
    await db.collection('bikes').insertOne({ _id: 'preserve-this-record', id: 'preserve-this-record' });
    await assert.rejects(
      migrateLegacySqliteToMongo(db, legacyPath),
      /refusing to import SQLite over it/i,
    );
    assert.equal(await db.collection('bikes').countDocuments(), 1);
    assert.ok(await db.collection('bikes').findOne({ _id: 'preserve-this-record' }));
  } finally {
    await db.dropDatabase();
    await client.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Mongo initialization removes legacy demo reviews without adding sample reviews', async () => {
  const srv = await startTestServer();
  try {
    assert.equal(await srv.db.collection('reviews').countDocuments({ isDemo: true }), 0);
    await srv.db.collection('reviews').insertOne({
      _id: 'demo-review-cleanup-test',
      id: 'demo-review-cleanup-test',
      bookingId: 'demo-booking-review-cleanup-test',
      userId: 'demo-user-review-cleanup-test',
      customerName: 'Demo Rider',
      rating: 5,
      comment: 'This sample review must be removed.',
      createdAt: new Date().toISOString(),
      isDemo: true,
    });

    await initializeMongoData(srv.db);

    assert.equal(await srv.db.collection('reviews').countDocuments({ isDemo: true }), 0);
    assert.equal(await srv.db.collection('reviews').countDocuments({ id: /^demo-review-/ }), 0);
  } finally {
    await srv.close();
  }
});
