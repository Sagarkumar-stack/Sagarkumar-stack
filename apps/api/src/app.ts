import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import type { Db, Document } from 'mongodb';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import {
  FASTGO_PICKUP_LOCATION,
  calculateRentalQuote,
  computeReturnIso,
  formatCurrency,
  getDefaultHourlyPrices,
  getDefaultVehicleImage,
  type AvailabilitySlot,
  type BackupFile,
  type Bike,
  type Booking,
  type BusinessReport,
  type CentralPricingConfig,
  type CustomerReview,
  type PromoCode,
  type RentalPlan,
  type Station,
  type SupportConfig,
  type SupportIssue,
  type SupportMessage,
  type User,
} from '@fastgo/shared';
import { sendAuthEmail, type AuthEmailSender } from './mailer.ts';
import {
  hashPassword,
  requireAdmin,
  requireAuth,
  signToken,
  verifyPassword,
  verifyToken,
  type AuthedRequest,
} from './auth.ts';
import { createNavigationRouter } from './routes/navigation.ts';

type FastgoDocument = Document & { _id: string };

function sanitizeUser(row: Record<string, unknown>): User {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    emailVerified: Boolean(row.emailVerified),
    phone: String(row.phone),
    role: row.role as User['role'],
    kycStatus: row.kycStatus as User['kycStatus'],
    licenseNumber: row.licenseNumber ? String(row.licenseNumber) : null,
    licenseExpiry: row.licenseExpiry ? String(row.licenseExpiry) : null,
    idDocumentType: row.idDocumentType ? String(row.idDocumentType) : null,
    totalBookings: Number(row.totalBookings),
    completedBookings: Number(row.completedBookings),
    createdAt: String(row.createdAt),
  };
}

function mapSupportIssue(
  row: Record<string, unknown>,
  messages: Array<Record<string, unknown>>,
): SupportIssue {
  const hasBookingDetails = row.bookingBikeName !== null && row.bookingBikeName !== undefined;
  return {
    id: String(row.id),
    userId: String(row.userId),
    userName: row.userName ? String(row.userName) : undefined,
    bikeId: row.bikeId ? String(row.bikeId) : null,
    bikeCode: row.bikeCode ? String(row.bikeCode) : null,
    bookingId: row.bookingId ? String(row.bookingId) : null,
    bookingDetails: hasBookingDetails
      ? {
          bikeName: String(row.bookingBikeName),
          rentalPlan: String(row.bookingRentalPlan),
          pickupTime: String(row.bookingPickupTime),
          returnTime: String(row.bookingReturnTime),
          status: String(row.bookingStatus),
          totalPayable: Number(row.bookingTotalPayable),
          depositAmount: Number(row.bookingDepositAmount),
        }
      : null,
    category: row.category as SupportIssue['category'],
    subject: String(row.subject),
    description: String(row.description),
    status: row.status as SupportIssue['status'],
    createdAt: String(row.createdAt),
    attachmentData: row.attachmentData ? String(row.attachmentData) : null,
    messages: messages.map(
      (message): SupportMessage => ({
        id: String(message.id),
        issueId: String(message.issueId),
        authorId: String(message.authorId),
        authorName: String(message.authorName),
        authorRole: message.authorRole as SupportMessage['authorRole'],
        message: String(message.message),
        createdAt: String(message.createdAt),
      }),
    ),
  };
}

async function loadSupportIssue(db: Db, issue: Record<string, unknown>): Promise<SupportIssue> {
  const [user, bike, booking, messages] = await Promise.all([
    db.collection('users').findOne({ id: issue.userId }, { projection: { name: 1 } }),
    issue.bikeId
      ? db.collection('bikes').findOne({ id: issue.bikeId }, { projection: { code: 1 } })
      : Promise.resolve(null),
    issue.bookingId
      ? db.collection('bookings').findOne({ id: issue.bookingId, userId: issue.userId })
      : Promise.resolve(null),
    db.collection('issue_messages').find({ issueId: issue.id }).sort({ createdAt: 1 }).toArray(),
  ]);
  const row: Record<string, unknown> = {
    ...issue,
    userName: user?.name,
    bikeCode: bike?.code,
    bookingBikeName: booking?.bikeName,
    bookingRentalPlan: booking?.rentalPlan,
    bookingPickupTime: booking?.pickupTime,
    bookingReturnTime: booking?.returnTime,
    bookingStatus: booking?.status,
    bookingTotalPayable: booking?.totalPayable,
    bookingDepositAmount: booking?.depositAmount,
  };
  return mapSupportIssue(row, messages as Array<Record<string, unknown>>);
}

function mapSupportConfig(row: Record<string, unknown>): SupportConfig {
  return {
    phone: String(row.phone),
    whatsappUrl: String(row.whatsappUrl),
    supportHours: String(row.supportHours),
    updatedAt: String(row.updatedAt),
  };
}

function mapBike(row: Record<string, unknown>): Bike {
  const category = row.category as Bike['category'];
  const name = `${String(row.brand)} ${String(row.name)} ${String(row.model)}`;
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    brand: String(row.brand),
    model: String(row.model),
    category,
    ownershipType: row.ownershipType as Bike['ownershipType'],
    partnerId: row.partnerId ? String(row.partnerId) : null,
    partnerName: row.partnerName ? String(row.partnerName) : null,
    status: row.status as Bike['status'],
    batteryPct: row.batteryPct === null ? null : Number(row.batteryPct),
    rangeKm: row.rangeKm === null ? null : Number(row.rangeKm),
    plateNumber: row.plateNumber ? String(row.plateNumber) : null,
    helmetIncluded: Boolean(row.helmetIncluded),
    depositRequired: Number(row.depositRequired),
    pricePerHour: Number(row.pricePerHour),
    pricePerTwoHours: Number(row.pricePerTwoHours),
    pricePerThreeHours: Number(row.pricePerThreeHours),
    pricePerDay: Number(row.pricePerDay),
    pricePerWeek: Number(row.pricePerWeek),
    pricePerMonth: Number(row.pricePerMonth),
    odometerKm: Number(row.odometerKm),
    nextMaintenanceDate: String(row.nextMaintenanceDate),
    lat: Number(row.lat),
    lng: Number(row.lng),
    stationId: row.stationId ? String(row.stationId) : null,
    rating: Number(row.rating),
    totalBookings: Number(row.totalBookings),
    imageUrl: row.imageUrl
      ? String(row.imageUrl)
      : row.vehicleImageUrl
        ? String(row.vehicleImageUrl)
        : getDefaultVehicleImage(category, name),
    imageAttribution: row.vehicleImageAttribution ? String(row.vehicleImageAttribution) : null,
    imageSourceUrl: row.vehicleImageSourceUrl ? String(row.vehicleImageSourceUrl) : null,
    imageLicense: row.vehicleImageLicense ? String(row.vehicleImageLicense) : null,
    imageLicenseUrl: row.vehicleImageLicenseUrl ? String(row.vehicleImageLicenseUrl) : null,
  };
}

const VEHICLE_IMAGE_QUERIES = [
  { modelKey: 'activa', search: 'Honda Activa 6G scooter' },
  { modelKey: 'splendor', search: 'Hero Splendor Plus motorcycle' },
  { modelKey: 'pulsar', search: 'Bajaj Pulsar motorcycle' },
  { modelKey: 'jupiter', search: 'TVS Jupiter scooter' },
  { modelKey: 'platina', search: 'Bajaj Platina 110 motorcycle' },
  { modelKey: 'apache', search: 'TVS Apache RTR 160 4V motorcycle' },
  { modelKey: 'ntorq', search: 'TVS NTorq 125 scooter' },
  { modelKey: 'classic', search: 'Royal Enfield Classic 350 motorcycle' },
  { modelKey: 'dominar', search: 'Bajaj Dominar 400 motorcycle' },
  { modelKey: 'ct 100', search: 'Bajaj CT 100 motorcycle' },
] as const;

interface VehicleImage {
  modelKey: string;
  fileName: string;
  imageUrl: string;
  attribution: string;
  sourceUrl: string;
  license: string;
  licenseUrl: string;
  updatedAt: string;
}

function stripHtml(value: string): string {
  return value.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

async function fetchWikimediaImage(search: string): Promise<Omit<VehicleImage, 'modelKey' | 'updatedAt'>> {
  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: `filetype:bitmap ${search}`,
    gsrnamespace: '6',
    gsrlimit: '10',
    prop: 'imageinfo',
    iiprop: 'url|extmetadata',
    iiurlwidth: '900',
    format: 'json',
    origin: '*',
  });
  const response = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`, {
    headers: { 'User-Agent': 'FASTGO-Rental/1.0 (licensed image metadata)' },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Wikimedia Commons returned HTTP ${response.status}`);
  const data = (await response.json()) as {
    query?: {
      pages?: Record<string, {
        title?: string;
        index?: number;
        imageinfo?: Array<{
          thumburl?: string;
          descriptionurl?: string;
          extmetadata?: Record<string, { value?: string }>;
        }>;
      }>;
    };
  };
  const pages = Object.values(data.query?.pages ?? {}).sort(
    (left, right) => (left.index ?? Number.MAX_SAFE_INTEGER) - (right.index ?? Number.MAX_SAFE_INTEGER),
  );
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    const metadata = info?.extmetadata;
    const license = stripHtml(metadata?.LicenseShortName?.value ?? '');
    if (
      !info?.thumburl?.startsWith('https://') ||
      !info.descriptionurl?.startsWith('https://') ||
      !/^(CC BY(-SA)?|CC0|Public domain)/i.test(license)
    ) continue;
    const creator = stripHtml(metadata?.Artist?.value ?? metadata?.Credit?.value ?? 'Unknown creator');
    const licenseUrl = metadata?.LicenseUrl?.value ?? info.descriptionurl;
    return {
      fileName: String(page.title ?? 'Vehicle image'),
      imageUrl: info.thumburl,
      attribution: creator,
      sourceUrl: info.descriptionurl,
      license,
      licenseUrl: licenseUrl.startsWith('https://') ? licenseUrl : info.descriptionurl,
    };
  }
  throw new Error(`No commercially compatible, attributed Wikimedia image found for ${search}`);
}

async function createAuthToken(db: Db, userId: string, type: 'verify_email' | 'reset_password'): Promise<string> {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = new Date();
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  await db.collection('auth_tokens').deleteMany({ userId, type });
  await db.collection<FastgoDocument>('auth_tokens').insertOne({
    _id: tokenHash,
    tokenHash,
    userId,
    type,
    expiresAt: new Date(now.getTime() + (type === 'verify_email' ? 24 : 1) * 60 * 60 * 1000).toISOString(),
    consumedAt: null,
    createdAt: now.toISOString(),
  });
  return token;
}

function emailActionLink(pathname: string, token: string): string {
  const baseUrl = (process.env.FASTGO_WEB_URL ?? 'http://localhost:5173').replace(/\/+$/, '');
  return `${baseUrl}/${pathname}?token=${encodeURIComponent(token)}`;
}

function developmentEmailPreviewEnabled(): boolean {
  const port = Number(process.env.FASTGO_SMTP_PORT ?? 587);
  return (
    process.env.NODE_ENV !== 'production' &&
    (!process.env.FASTGO_SMTP_HOST?.trim() ||
      !process.env.FASTGO_SMTP_FROM?.trim() ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535)
  );
}

function redactDiagnostic(value: string): string {
  return value
    .replace(/(password|token|secret|authorization)\s*[:=]\s*[^,\s;]+/gi, '$1=[redacted]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[redacted-email]');
}

function refundBookingPayment(booking: Booking): Booking['paymentStatus'] {
  if (booking.paymentStatus !== 'paid') return booking.paymentStatus;
  return 'refund_pending';
}

function mapPricingConfig(row: Record<string, unknown>): CentralPricingConfig {
  const hourlyDurations =
    typeof row.availableHourlyDurations === 'string'
      ? JSON.parse(row.availableHourlyDurations)
      : row.availableHourlyDurations;
  return {
    baseDailyRate: Number(row.baseDailyRate ?? 1000),
    firstBookingDiscountPct: Number(row.firstBookingDiscountPct),
    regularBookingDiscountPct: Number(row.regularBookingDiscountPct),
    firstBookingOfferActive: Boolean(row.firstBookingOfferActive),
    regularBookingOfferActive: Boolean(row.regularBookingOfferActive),
    availableHourlyDurations: z.array(z.number().int().min(1).max(3)).parse(hourlyDurations),
    doorstepDeliveryFee: Number(row.doorstepDeliveryFee),
    lateReturnFeePerHour: Number(row.lateReturnFeePerHour),
    taxPct: Number(row.taxPct),
    updatedAt: String(row.updatedAt),
  };
}

function mapPromo(row: Record<string, unknown>): PromoCode {
  return {
    code: String(row.code),
    discountType: row.discountType as PromoCode['discountType'],
    discountValue: Number(row.discountValue),
    maxDiscount: row.maxDiscount === null ? null : Number(row.maxDiscount),
    minSpend: Number(row.minSpend),
    active: Boolean(row.active),
    expiresAt: row.expiresAt ? String(row.expiresAt) : null,
  };
}

function mapReview(row: Record<string, unknown>): CustomerReview {
  const nameParts = String(row.customerName).trim().split(/\s+/);
  return {
    id: String(row.id),
    customerName: nameParts.length > 1 ? `${nameParts[0]} ${nameParts[1][0]}.` : nameParts[0],
    rating: Number(row.rating),
    comment: String(row.comment),
    createdAt: String(row.createdAt),
  };
}

function pushNotification(
  db: Db,
  userId: string,
  title: string,
  message: string,
  type: 'booking' | 'payment' | 'kyc' | 'delivery' | 'deposit' | 'support',
  scheduledAt: string | null = null,
  relatedBookingId: string | null = null,
): Promise<void> {
  const id = `ntf-${crypto.randomUUID().slice(0, 8)}`;
  return db.collection<FastgoDocument>('notifications').insertOne({
    _id: id,
    id,
    userId,
    title,
    message,
    type,
    isRead: 0,
    createdAt: new Date().toISOString(),
    scheduledAt,
    relatedBookingId,
  }).then(() => undefined);
}

async function notifyAdmins(db: Db, title: string, message: string): Promise<void> {
  const admins = await db.collection('users').find({ role: 'admin' }, { projection: { id: 1 } }).toArray();
  await Promise.all(admins.map((admin) => pushNotification(db, String(admin.id), title, message, 'support')));
}

async function cancelReturnReminder(db: Db, bookingId: string): Promise<void> {
  await db.collection('notifications').deleteMany({
    relatedBookingId: bookingId,
    title: 'Return-Time Reminder',
  });
}

async function pushAudit(
  db: Db,
  actorId: string,
  action: string,
  targetType: string,
  targetId: string,
  details: string,
): Promise<void> {
  const actor = await db.collection('users').findOne({ id: actorId }, { projection: { name: 1 } });
  const id = `aud-${crypto.randomUUID().slice(0, 8)}`;
  await db.collection<FastgoDocument>('audit_logs').insertOne({
    _id: id,
    id,
    actorId,
    actorName: String(actor?.name ?? 'System'),
    action,
    targetType,
    targetId,
    details,
    createdAt: new Date().toISOString(),
  });
}

async function hasBookingConflict(
  db: Db,
  bikeId: string,
  pickupIso: string,
  returnIso: string,
): Promise<boolean> {
  const overlap = await db.collection('bookings').findOne({
    bikeId,
    status: { $in: ['pending_approval', 'approved', 'active'] },
    pickupTime: { $lt: returnIso },
    returnTime: { $gt: pickupIso },
  }, { projection: { _id: 1 } });
  return overlap !== null;
}

async function isFirstBookingForUser(db: Db, userId: string): Promise<boolean> {
  return (await db.collection('bookings').countDocuments({
    userId,
    status: { $nin: ['rejected', 'cancelled'] },
  })) === 0;
}

async function acquireBookingLock(db: Db, bikeId: string): Promise<string | null> {
  const token = crypto.randomUUID();
  try {
    await db.collection<FastgoDocument>('booking_locks').findOneAndUpdate(
      { _id: bikeId, expiresAt: { $lte: new Date().toISOString() } },
      { $set: { token, expiresAt: new Date(Date.now() + 30_000).toISOString() } },
      { upsert: true },
    );
    return token;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 11000) return null;
    throw error;
  }
}

async function releaseBookingLock(db: Db, bikeId: string, token: string): Promise<void> {
  await db.collection<FastgoDocument>('booking_locks').deleteOne({ _id: bikeId, token });
}

function hasVerifiedBookingKyc(userRow: Record<string, unknown>): boolean {
  const expiry = Date.parse(String(userRow.licenseExpiry ?? ''));
  return (
    userRow.kycStatus === 'verified' &&
    String(userRow.licenseNumber ?? '').trim().length >= 4 &&
    Boolean(userRow.idDocumentType) &&
    Number.isFinite(expiry) &&
    expiry > Date.now()
  );
}

export function createApp(db: Db, backupDir?: string, emailSender: AuthEmailSender = sendAuthEmail) {
  const app = express();
  app.set('trust proxy', 1);
  const webIndexPath = path.resolve(process.cwd(), '..', 'web', 'dist', 'index.html');
  if (process.env.NODE_ENV === 'production') {
    if (!fs.existsSync(webIndexPath)) {
      throw new Error(`Production web build not found at ${webIndexPath}`);
    }
    app.use(express.static(path.dirname(webIndexPath), { index: false }));
  }
  app.set('json replacer', (key: string, value: unknown) => key === '_id' ? undefined : value);
  app.use(cors());
  app.use(
    express.json({ limit: '6mb' }),
  );
  app.use('/api', async (req, _res, next) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      next();
      return;
    }
    const payload = verifyToken(header.slice(7));
    if (!payload) {
      req.headers.authorization = '';
      next();
      return;
    }
    const user = await db.collection('users').findOne(
      { id: payload.userId },
      { projection: { authVersion: 1, deletedAt: 1 } },
    ) as { authVersion: number; deletedAt: string | null } | null;
    if (!user || user.deletedAt || Number(user.authVersion) !== payload.tokenVersion) {
      req.headers.authorization = '';
      next();
      return;
    }
    next();
  });

  const backupsFolder = backupDir ?? path.resolve(process.cwd(), 'backups');
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Try again later.' },
  });
  const recoveryLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many recovery attempts. Try again later.' },
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'fastgo-api', business: 'FASTGO bike rentals', timestamp: new Date().toISOString() });
  });

  // ---------------- AUTH ----------------
  app.post('/api/auth/register', authLimiter, async (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(100),
      email: z.string().email().max(254),
      phone: z.string().trim().min(5).max(30),
      password: z.string().min(10).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const existing = await db.collection('users').findOne({ email }, { projection: { _id: 1 } });
    if (existing) {
      res.status(409).json({ error: 'Unable to create account with this email address.' });
      return;
    }

    const id = `usr-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    await db.collection<FastgoDocument>('users').insertOne({
      _id: id,
      id,
      name: parsed.data.name,
      email,
      phone: parsed.data.phone,
      passwordHash: hashPassword(parsed.data.password),
      emailVerified: 0,
      authVersion: 0,
      deletedAt: null,
      role: 'user',
      kycStatus: 'unverified',
      licenseNumber: null,
      licenseExpiry: null,
      idDocumentType: null,
      totalBookings: 0,
      completedBookings: 0,
      createdAt: now,
    });

    const token = await createAuthToken(db, id, 'verify_email');
    const verifyUrl = emailActionLink('verify-email', token);
    try {
      await emailSender({
        to: email,
        subject: 'Verify your FASTGO account',
        text: `Verify your email address to activate your FASTGO account: ${verifyUrl}`,
        html: `<p>Verify your email address to activate your FASTGO account.</p><p><a href="${verifyUrl}">Verify email</a></p>`,
      });
    } catch (error) {
      console.error(JSON.stringify({ type: 'auth_email_error', action: 'verify_email', message: error instanceof Error ? error.message : 'Email delivery failed' }));
      await db.collection('users').deleteOne({ id });
      res.status(503).json({ error: 'Unable to send verification email. Please try again later.' });
      return;
    }
    res.status(201).json({
      needsEmailVerification: true,
      email,
      ...(developmentEmailPreviewEnabled() ? { developmentVerificationUrl: verifyUrl } : {}),
    });
  });

  app.post('/api/auth/verify-email', recoveryLimiter, async (req, res) => {
    const parsed = z.object({ token: z.string().min(20).max(200) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'A valid verification link is required.' });
      return;
    }
    const tokenHash = crypto.createHash('sha256').update(parsed.data.token).digest('hex');
    const tokenRow = await db.collection('auth_tokens').findOne({
      tokenHash,
      type: 'verify_email',
      consumedAt: null,
      expiresAt: { $gt: new Date().toISOString() },
    }) as { userId: string } | null;
    if (!tokenRow) {
      res.status(400).json({ error: 'This verification link is invalid or expired. Request a new one.' });
      return;
    }
    await db.collection('users').updateOne({ id: tokenRow.userId }, { $set: { emailVerified: 1 } });
    await db.collection('auth_tokens').updateOne(
      { tokenHash, consumedAt: null },
      { $set: { consumedAt: new Date().toISOString() } },
    );
    res.json({ message: 'Email verified. You can now sign in.' });
  });

  app.post('/api/auth/verify-email/resend', recoveryLimiter, async (req, res) => {
    const parsed = z.object({ email: z.string().email().max(254) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'A valid email address is required.' });
      return;
    }
    const row = await db.collection('users').findOne(
      { email: parsed.data.email.trim().toLowerCase() },
      { projection: { id: 1, emailVerified: 1 } },
    ) as { id: string; emailVerified: number } | null;
    let developmentVerificationUrl: string | undefined;
    if (row && !row.emailVerified) {
      const token = await createAuthToken(db, row.id, 'verify_email');
      const verifyUrl = emailActionLink('verify-email', token);
      if (developmentEmailPreviewEnabled()) developmentVerificationUrl = verifyUrl;
      try {
        await emailSender({
          to: parsed.data.email,
          subject: 'Verify your FASTGO account',
          text: `Verify your email address to activate your FASTGO account: ${verifyUrl}`,
          html: `<p>Verify your email address to activate your FASTGO account.</p><p><a href="${verifyUrl}">Verify email</a></p>`,
        });
      } catch (error) {
        console.error(JSON.stringify({ type: 'auth_email_error', action: 'verify_email_resend', message: error instanceof Error ? error.message : 'Email delivery failed' }));
        res.status(503).json({ error: 'Unable to send verification email. Please try again later.' });
        return;
      }
    }
    res.json({
      message: 'If that account needs verification, an email has been sent.',
      ...(developmentVerificationUrl ? { developmentVerificationUrl } : {}),
    });
  });

  app.post('/api/auth/password-reset', recoveryLimiter, async (req, res) => {
    const parsed = z.object({ email: z.string().email().max(254) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'A valid email address is required.' });
      return;
    }
    const row = await db.collection('users').findOne(
      { email: parsed.data.email.trim().toLowerCase(), deletedAt: null },
      { projection: { id: 1, email: 1 } },
    ) as { id: string; email: string } | null;
    let developmentResetUrl: string | undefined;
    if (row) {
      const token = await createAuthToken(db, row.id, 'reset_password');
      const resetUrl = emailActionLink('reset-password', token);
      if (developmentEmailPreviewEnabled()) developmentResetUrl = resetUrl;
      try {
        await emailSender({
          to: row.email,
          subject: 'Reset your FASTGO password',
          text: `Reset your FASTGO password: ${resetUrl}`,
          html: `<p>Reset your FASTGO password using the link below.</p><p><a href="${resetUrl}">Reset password</a></p>`,
        });
      } catch (error) {
        console.error(JSON.stringify({ type: 'auth_email_error', action: 'password_reset', message: error instanceof Error ? error.message : 'Email delivery failed' }));
        res.status(503).json({ error: 'Unable to send password reset email. Please try again later.' });
        return;
      }
    }
    res.json({
      message: 'If an account exists for that email, password reset instructions have been sent.',
      ...(developmentResetUrl ? { developmentResetUrl } : {}),
    });
  });

  app.post('/api/auth/password-reset/confirm', recoveryLimiter, async (req, res) => {
    const parsed = z.object({
      token: z.string().min(20).max(200),
      password: z.string().min(10).max(128),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'A valid reset link and password of at least 10 characters are required.' });
      return;
    }
    const tokenHash = crypto.createHash('sha256').update(parsed.data.token).digest('hex');
    const tokenRow = await db.collection('auth_tokens').findOne({
      tokenHash,
      type: 'reset_password',
      consumedAt: null,
      expiresAt: { $gt: new Date().toISOString() },
    }) as { userId: string } | null;
    if (!tokenRow) {
      res.status(400).json({ error: 'This reset link is invalid or expired. Request another one.' });
      return;
    }
    await db.collection('users').updateOne(
      { id: tokenRow.userId },
      { $set: { passwordHash: hashPassword(parsed.data.password) }, $inc: { authVersion: 1 } },
    );
    await db.collection('auth_tokens').updateOne(
      { tokenHash, consumedAt: null },
      { $set: { consumedAt: new Date().toISOString() } },
    );
    res.json({ message: 'Password updated. Sign in with your new password.' });
  });

  app.post('/api/auth/login', authLimiter, async (req, res) => {
    const schema = z.object({
      email: z.string().email().max(254),
      password: z.string().min(1).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Email and password required' });
      return;
    }

    const row = await db.collection('users').findOne({
      email: parsed.data.email.trim().toLowerCase(),
      deletedAt: null,
    }) as Record<string, unknown> | null;

    if (!row || !verifyPassword(parsed.data.password, String(row.passwordHash))) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }
    if (!row.emailVerified) {
      res.status(403).json({ error: 'Verify your email before signing in.', code: 'EMAIL_NOT_VERIFIED' });
      return;
    }

    const user = sanitizeUser(row);
    const token = signToken({
      userId: user.id,
      role: user.role,
      tokenVersion: Number(row.authVersion),
    });
    res.json({ token, user });
  });

  app.post('/api/auth/logout', requireAuth, async (req: AuthedRequest, res) => {
    await db.collection('users').updateOne({ id: req.auth!.userId }, { $inc: { authVersion: 1 } });
    res.json({ message: 'Signed out.' });
  });

  app.get('/api/auth/me', requireAuth, async (req: AuthedRequest, res) => {
    const row = await db.collection('users').findOne({
      id: req.auth!.userId,
      deletedAt: null,
    }) as Record<string, unknown> | null;
    if (!row) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user: sanitizeUser(row) });
  });

  app.delete('/api/user/account', requireAuth, async (req: AuthedRequest, res) => {
    const user = await db.collection('users').findOne(
      { id: req.auth!.userId, deletedAt: null },
      { projection: { role: 1 } },
    ) as { role: string } | null;
    if (!user || user.role !== 'user') {
      res.status(403).json({ error: 'This account cannot be deleted from the customer profile.' });
      return;
    }
    const activeBooking = await db.collection('bookings').findOne({
      userId: req.auth!.userId,
      status: { $in: ['pending_approval', 'approved', 'active'] },
    }, { projection: { _id: 1 } });
    if (activeBooking) {
      res.status(409).json({ error: 'Contact FASTGO Support to resolve active bookings before deleting your account.' });
      return;
    }
    const deletedAt = new Date().toISOString();
    const replacementEmail = `deleted-${crypto.randomUUID()}@deleted.fastgo.invalid`;
    const ownedIssues = await db.collection('issues').find(
      { userId: req.auth!.userId },
      { projection: { id: 1 } },
    ).toArray();
    const issueIds = ownedIssues.map((issue) => issue.id);
    await Promise.all([
      db.collection('auth_tokens').deleteMany({ userId: req.auth!.userId }),
      db.collection('bookings').updateMany(
        { userId: req.auth!.userId },
        { $set: { deliveryAddress: null, deliveryLat: null, deliveryLng: null } },
      ),
      db.collection('reviews').deleteMany({ userId: req.auth!.userId }),
      db.collection('issues').updateMany(
        { userId: req.auth!.userId },
        {
          $set: {
            subject: 'Deleted customer request',
            description: 'Request details removed after account deletion.',
            attachmentData: null,
          },
        },
      ),
      ...(issueIds.length
        ? [
            db.collection('issue_messages').updateMany(
              { issueId: { $in: issueIds }, authorRole: 'customer' },
              { $set: { authorName: 'Deleted Customer', message: 'Message removed after account deletion.' } },
            ),
            db.collection('issue_messages').updateMany(
              { issueId: { $in: issueIds }, authorRole: 'admin' },
              { $set: { authorName: 'FASTGO Support', message: 'Message removed after account deletion.' } },
            ),
          ]
        : []),
      db.collection('notifications').deleteMany({ userId: req.auth!.userId }),
    ]);
    await db.collection('users').updateOne({ id: req.auth!.userId }, {
      $set: {
        name: 'Deleted Customer',
        email: replacementEmail,
        phone: '',
        passwordHash: hashPassword(crypto.randomBytes(32).toString('hex')),
        emailVerified: 0,
        deletedAt,
        kycStatus: 'unverified',
        licenseNumber: null,
        licenseExpiry: null,
        idDocumentType: null,
      },
      $inc: { authVersion: 1 },
    });
    await db.collection('issue_messages').updateMany(
      { authorId: req.auth!.userId },
      { $set: { authorName: 'Deleted Customer' } },
    );
    res.json({ message: 'Account data has been anonymized and your sessions have been revoked.' });
  });

  const clientErrorLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
  });
  app.post('/api/client-errors', clientErrorLimiter, async (req, res) => {
    const parsed = z.object({
      message: z.string().trim().min(1).max(2000),
      stack: z.string().max(8000).optional(),
      route: z.string().max(500).optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid error report.' });
      return;
    }
    const id = `err-${crypto.randomUUID().slice(0, 12)}`;
    const createdAt = new Date().toISOString();
    await db.collection<FastgoDocument>('error_events').insertOne({
      _id: id,
      id,
      source: 'web',
      message: redactDiagnostic(parsed.data.message),
      stack: parsed.data.stack ? redactDiagnostic(parsed.data.stack) : null,
      route: parsed.data.route ? redactDiagnostic(parsed.data.route).slice(0, 500) : null,
      createdAt,
    });
    await db.collection('error_events').deleteMany({
      createdAt: { $lt: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString() },
    });
    console.error(JSON.stringify({ type: 'client_error', id, message: redactDiagnostic(parsed.data.message) }));
    res.status(202).json({ accepted: true });
  });

  // ---------------- CENTRAL PRICING, STATIONS & FLEET ----------------
  app.get('/api/pricing-config', async (_req, res) => {
    const row = await db.collection('pricing_config').findOne({ id: 'central' }) as Record<string, unknown> | null;
    if (!row) {
      res.status(503).json({ error: 'Pricing configuration is unavailable' });
      return;
    }
    res.json({ pricingConfig: mapPricingConfig(row) });
  });

  app.get('/api/stations', async (_req, res) => {
    const rows = await db.collection('stations').find().sort({ name: 1 }).toArray();

    const stations: Station[] = await Promise.all(rows.map(async (r) => ({
      id: String(r.id),
      name: String(r.name),
      address: String(r.address),
      lat: Number(r.lat),
      lng: Number(r.lng),
      radiusMeters: Number(r.radiusMeters),
      capacity: Number(r.capacity),
      type: r.type as Station['type'],
      openHours: String(r.openHours),
      availableCount: await db.collection('bikes').countDocuments({ stationId: r.id, status: 'available' }),
    })));
    res.json({ stations });
  });

  app.get('/api/vehicle-images', async (_req, res) => {
    const now = new Date();
    const cachedRows = await db.collection('vehicle_images').find().toArray() as Array<Record<string, unknown>>;
    const cached = new Map(cachedRows.map((row) => [String(row.modelKey), row]));
    const stale = VEHICLE_IMAGE_QUERIES.filter((entry) => {
      const row = cached.get(entry.modelKey);
      return !row || now.getTime() - Date.parse(String(row.updatedAt)) > 30 * 24 * 60 * 60 * 1000;
    });
    const results = await Promise.allSettled(
      stale.map(async (entry) => ({
        modelKey: entry.modelKey,
        ...(await fetchWikimediaImage(entry.search)),
      })),
    );
    const errors: string[] = [];
    for (const result of results) {
      if (result.status === 'fulfilled') {
        const image = result.value;
        await db.collection<FastgoDocument>('vehicle_images').updateOne(
          { modelKey: image.modelKey },
          { $set: { ...image, updatedAt: now.toISOString() }, $setOnInsert: { _id: image.modelKey } },
          { upsert: true },
        );
      } else {
        errors.push(result.reason instanceof Error ? result.reason.message : 'Image source failed');
      }
    }

    const rows = await db.collection('vehicle_images').find().sort({ modelKey: 1 }).toArray() as Array<Record<string, unknown>>;
    const images: VehicleImage[] = rows.map((row) => ({
      modelKey: String(row.modelKey),
      fileName: String(row.fileName),
      imageUrl: String(row.imageUrl),
      attribution: String(row.attribution),
      sourceUrl: String(row.sourceUrl),
      license: String(row.license),
      licenseUrl: String(row.licenseUrl),
      updatedAt: String(row.updatedAt),
    }));
    if (images.length === 0 && errors.length > 0) {
      console.error(JSON.stringify({ type: 'vehicle_image_source_error', errors }));
      res.status(502).json({ error: 'Licensed vehicle images are temporarily unavailable.' });
      return;
    }
    if (errors.length > 0) {
      console.warn(JSON.stringify({ type: 'vehicle_image_refresh_warning', errors }));
    }
    res.json({ images });
  });

  app.get('/api/bikes', async (req, res) => {
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const stationId = typeof req.query.stationId === 'string' ? req.query.stationId : '';
    const ownershipType = typeof req.query.ownershipType === 'string' ? req.query.ownershipType : '';

    const filter: Record<string, unknown> = {};
    if (category && ['bicycle', 'ebike', 'motorbike'].includes(category)) filter.category = category;
    if (status) filter.status = status;
    if (stationId) filter.stationId = stationId;
    if (ownershipType && ['fastgo_company', 'partner'].includes(ownershipType)) filter.ownershipType = ownershipType;

    const [rows, partners, images] = await Promise.all([
      db.collection('bikes').find(filter).sort({ code: 1 }).toArray(),
      db.collection('partners').find({ verificationStatus: 'verified' }).toArray(),
      db.collection('vehicle_images').find().toArray(),
    ]);
    const partnerNames = new Map(partners.map((partner) => [String(partner.id), String(partner.name)]));
    const bikesWithMetadata = rows
      .filter((row) => !row.partnerId || partnerNames.has(String(row.partnerId)))
      .map((row) => {
        const searchableName = `${row.brand ?? ''} ${row.name ?? ''} ${row.model ?? ''}`.toLowerCase();
        const image = images.find((entry) => searchableName.includes(String(entry.modelKey).toLowerCase()));
        return {
          ...row,
          partnerName: row.partnerId ? partnerNames.get(String(row.partnerId)) ?? null : null,
          vehicleImageUrl: image?.imageUrl,
          vehicleImageAttribution: image?.attribution,
          vehicleImageSourceUrl: image?.sourceUrl,
          vehicleImageLicense: image?.license,
          vehicleImageLicenseUrl: image?.licenseUrl,
        } as Record<string, unknown>;
      });
    let bikes = bikesWithMetadata.map(mapBike);
    if (search) {
      bikes = bikes.filter(
        (b) =>
          b.name.toLowerCase().includes(search) ||
          b.code.toLowerCase().includes(search) ||
          b.brand.toLowerCase().includes(search) ||
          b.model.toLowerCase().includes(search),
      );
    }

    res.json({ bikes });
  });

  app.get('/api/bikes/:id/availability', async (req, res) => {
    const bikeId = String(req.params.id);
    const bikeRow = await db.collection('bikes').findOne(
      { id: bikeId },
      { projection: { id: 1, status: 1 } },
    ) as { id: string; status: string } | null;
    if (!bikeRow) {
      res.status(404).json({ error: 'Vehicle not found' });
      return;
    }

    const bookingRows = await db.collection('bookings').find(
      { bikeId, status: { $in: ['pending_approval', 'approved', 'active'] } },
      { projection: { id: 1, pickupTime: 1, returnTime: 1, status: 1 } },
    ).sort({ pickupTime: 1 }).toArray();
    const slots: AvailabilitySlot[] = bookingRows.map((booking) => ({
      bookingId: String(booking.id),
      pickupTime: String(booking.pickupTime),
      returnTime: String(booking.returnTime),
      status: String(booking.status) as AvailabilitySlot['status'],
    }));

    let slotAvailable = bikeRow.status !== 'maintenance';
    const pickupTime = typeof req.query.pickupTime === 'string' ? req.query.pickupTime : '';
    const returnTime = typeof req.query.returnTime === 'string' ? req.query.returnTime : '';
    if (slotAvailable && pickupTime && returnTime) {
      slotAvailable = !(await hasBookingConflict(db, bikeId, pickupTime, returnTime));
    }

    res.json({ slots, slotAvailable, bikeStatus: bikeRow.status });
  });

  app.get('/api/promos', async (_req, res) => {
    const rows = await db.collection('promos').find({ active: 1 }).toArray() as Array<Record<string, unknown>>;
    res.json({ promos: rows.map(mapPromo) });
  });

  app.get('/api/reviews', async (_req, res) => {
    const reviews = await db.collection('reviews').find().sort({ createdAt: -1 }).limit(50).toArray();
    const userIds = [...new Set(reviews.map((review) => String(review.userId)))];
    const users = await db.collection('users').find(
      { id: { $in: userIds } },
      { projection: { id: 1, name: 1 } },
    ).toArray();
    const names = new Map(users.map((user) => [String(user.id), String(user.name)]));
    const rows = reviews.map((review) => ({
      ...review,
      customerName: names.get(String(review.userId)) ?? 'FASTGO Customer',
    }));
    res.json({ reviews: rows.map(mapReview) });
  });

  app.post('/api/reviews', requireAuth, async (req: AuthedRequest, res) => {
    const parsed = z.object({
      bookingId: z.string().min(1),
      rating: z.number().int().min(1).max(5),
      comment: z.string().trim().min(10).max(500),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Choose a 1–5 star rating and enter a review of at least 10 characters' });
      return;
    }

    const booking = await db.collection('bookings').findOne(
      { id: parsed.data.bookingId, userId: req.auth!.userId },
      { projection: { id: 1, status: 1 } },
    ) as { id: string; status: string } | null;
    if (!booking) {
      res.status(404).json({ error: 'Completed booking not found for this account' });
      return;
    }
    if (booking.status !== 'completed') {
      res.status(409).json({ error: 'Reviews can be submitted after a rental is completed' });
      return;
    }
    const existing = await db.collection('reviews').findOne({ bookingId: booking.id }, { projection: { _id: 1 } });
    if (existing) {
      res.status(409).json({ error: 'A review has already been submitted for this booking' });
      return;
    }

    const id = `rev-${crypto.randomUUID().slice(0, 8)}`;
    const createdAt = new Date().toISOString();
    try {
      await db.collection<FastgoDocument>('reviews').insertOne({
        _id: id,
        id,
        bookingId: booking.id,
        userId: req.auth!.userId,
        rating: parsed.data.rating,
        comment: parsed.data.comment,
        createdAt,
      });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 11000) {
        res.status(409).json({ error: 'A review has already been submitted for this booking' });
        return;
      }
      throw error;
    }
    const user = await db.collection('users').findOne({ id: req.auth!.userId }, { projection: { name: 1 } });
    const row = { id, rating: parsed.data.rating, comment: parsed.data.comment, createdAt, customerName: user?.name ?? 'FASTGO Customer' };
    res.status(201).json({ review: mapReview(row) });
  });

  app.use('/api/navigation', createNavigationRouter());

  // ---------------- BOOKINGS & QUOTES ----------------
  app.post('/api/bookings/quote', requireAuth, async (req: AuthedRequest, res) => {
    const schema = z.object({
      bikeId: z.string().min(1),
      rentalPlan: z.enum(['hourly', 'daily', 'weekly', 'monthly']),
      quantity: z.number().int().min(1).max(365),
      fulfillmentType: z.enum(['hub_pickup', 'doorstep_delivery']),
      promoCode: z.string().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid quote parameters' });
      return;
    }
    const bikeRow = await db.collection('bikes').findOne({ id: parsed.data.bikeId }) as Record<string, unknown> | null;
    if (!bikeRow) {
      res.status(404).json({ error: 'Vehicle not found' });
      return;
    }
    const bike = mapBike(bikeRow);
    if (bike.ownershipType === 'partner') {
      const partner = await db.collection('partners').findOne(
        { id: bike.partnerId },
        { projection: { verificationStatus: 1 } },
      ) as { verificationStatus: string } | null;
      if (partner?.verificationStatus !== 'verified') {
        res.status(409).json({ error: 'This partner vehicle is not currently approved for booking' });
        return;
      }
    }
    const configRow = await db.collection('pricing_config').findOne({ id: 'central' }) as Record<string, unknown> | null;
    if (!configRow) {
      res.status(503).json({ error: 'Pricing configuration is unavailable' });
      return;
    }
    const pricingConfig = mapPricingConfig(configRow);
    if (
      parsed.data.rentalPlan === 'hourly' &&
      !pricingConfig.availableHourlyDurations.includes(parsed.data.quantity)
    ) {
      res.status(400).json({ error: 'Selected hourly booking duration is not currently available' });
      return;
    }
    let promo: PromoCode | null = null;
    if (parsed.data.promoCode) {
      const pRow = await db.collection('promos').findOne({
        code: parsed.data.promoCode.toUpperCase(),
        active: 1,
      }) as Record<string, unknown> | null;
      if (pRow) promo = mapPromo(pRow);
    }

    const isFirst = await isFirstBookingForUser(db, req.auth!.userId);
    const quote = calculateRentalQuote({
      bike,
      rentalPlan: parsed.data.rentalPlan,
      quantity: parsed.data.quantity,
      fulfillmentType: parsed.data.fulfillmentType,
      isFirstBooking: isFirst,
      pricingConfig,
      promo,
    });
    res.json({ quote, isFirstBooking: isFirst });
  });

  app.get('/api/bookings', requireAuth, async (req: AuthedRequest, res) => {
    const rows = await db.collection('bookings').find({ userId: req.auth!.userId }).sort({ createdAt: -1 }).toArray() as unknown as Booking[];
    res.json({ bookings: rows });
  });

  app.post('/api/bookings', requireAuth, async (req: AuthedRequest, res) => {
    const schema = z.object({
      bikeId: z.string().min(1),
      rentalPlan: z.enum(['hourly', 'daily', 'weekly', 'monthly']),
      quantity: z.number().int().min(1).max(365),
      pickupTime: z.string().min(10),
      fulfillmentType: z.enum(['hub_pickup', 'doorstep_delivery']),
      deliveryAddress: z.string().nullable().optional(),
      deliveryLat: z.number().nullable().optional(),
      deliveryLng: z.number().nullable().optional(),
      paymentMethod: z.literal('whatsapp').default('whatsapp'),
      promoCode: z.string().nullable().optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid booking request' });
      return;
    }
    const pickupDate = new Date(parsed.data.pickupTime);
    if (Number.isNaN(pickupDate.getTime())) {
      res.status(400).json({ error: 'Invalid pickup date/time' });
      return;
    }
    if (pickupDate.getTime() <= Date.now()) {
      res.status(400).json({ error: 'Bookings must start at a future date and time' });
      return;
    }
    const pickupIso = pickupDate.toISOString();
    const returnIso = computeReturnIso(pickupIso, parsed.data.rentalPlan, parsed.data.quantity);

    if (parsed.data.fulfillmentType === 'doorstep_delivery' && !parsed.data.deliveryAddress?.trim()) {
      res.status(400).json({ error: 'Delivery address is required for doorstep delivery' });
      return;
    }

    const userRow = await db.collection('users').findOne({ id: req.auth!.userId }) as Record<string, unknown> | null;
    if (!userRow) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const bikeRow = await db.collection('bikes').findOne({ id: parsed.data.bikeId }) as Record<string, unknown> | null;
    if (!bikeRow) {
      res.status(404).json({ error: 'Vehicle not found' });
      return;
    }

    const bike = mapBike(bikeRow);
    if (bike.status === 'maintenance') {
      res.status(409).json({ error: `Vehicle ${bike.code} is currently under maintenance` });
      return;
    }

    if (!hasVerifiedBookingKyc(userRow)) {
      res.status(403).json({
        error: 'Verified ID and a valid driving licence (KYC) are required to book',
      });
      return;
    }

    const lockToken = await acquireBookingLock(db, bike.id);
    if (!lockToken) {
      res.status(409).json({
        error: 'Another booking request for this vehicle is being processed. Try again shortly.',
      });
      return;
    }

    try {
    if (await hasBookingConflict(db, bike.id, pickupIso, returnIso)) {
      res.status(409).json({
        error: 'Selected dates overlap an existing booking on the availability calendar',
      });
      return;
    }

    const configRow = await db.collection('pricing_config').findOne({ id: 'central' }) as Record<string, unknown> | null;
    if (!configRow) {
      res.status(503).json({ error: 'Pricing configuration is unavailable' });
      return;
    }
    const pricingConfig = mapPricingConfig(configRow);
    if (
      parsed.data.rentalPlan === 'hourly' &&
      !pricingConfig.availableHourlyDurations.includes(parsed.data.quantity)
    ) {
      res.status(400).json({ error: 'Selected hourly booking duration is not currently available' });
      return;
    }

    let promo: PromoCode | null = null;
    if (parsed.data.promoCode) {
      const pRow = await db.collection('promos').findOne({
        code: parsed.data.promoCode.toUpperCase(),
        active: 1,
      }) as Record<string, unknown> | null;
      if (!pRow) {
        res.status(400).json({ error: 'Promo code is invalid or inactive' });
        return;
      }
      promo = mapPromo(pRow);
    }

    const isFirst = await isFirstBookingForUser(db, req.auth!.userId);
    const quote = calculateRentalQuote({
      bike,
      rentalPlan: parsed.data.rentalPlan,
      quantity: parsed.data.quantity,
      fulfillmentType: parsed.data.fulfillmentType,
      isFirstBooking: isFirst,
      pricingConfig,
      promo,
    });

    const paymentStatus = 'unpaid';

    const bookingId = `bkg-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const deliveryStatus =
      parsed.data.fulfillmentType === 'doorstep_delivery' ? 'scheduled' : 'not_applicable';
    const approvalAuthority =
      bike.ownershipType === 'partner' ? 'partner_owner' : 'fastgo_admin';

    const bookingDocument = {
      _id: bookingId,
      id: bookingId,
      userId: req.auth!.userId,
      bikeId: bike.id,
      bikeName: bike.name,
      bikeCode: bike.code,
      category: bike.category,
      rentalPlan: parsed.data.rentalPlan,
      quantity: parsed.data.quantity,
      status: 'pending_approval',
      approvalAuthority,
      paymentStatus,
      paymentMethod: parsed.data.paymentMethod,
      fulfillmentType: parsed.data.fulfillmentType,
      deliveryAddress: parsed.data.deliveryAddress ?? null,
      deliveryLat: parsed.data.deliveryLat ?? null,
      deliveryLng: parsed.data.deliveryLng ?? null,
      deliveryStatus,
      deliveryAgent: null,
      startStationId: bike.stationId,
      endStationId: bike.stationId,
      pickupTime: pickupIso,
      returnTime: returnIso,
      baseFare: quote.baseFare,
      offerType: quote.offerType,
      discountAmount: quote.discountAmount,
      deliveryFee: quote.deliveryFee,
      taxAmount: quote.taxAmount,
      depositAmount: quote.depositAmount,
      totalPayable: quote.totalPayable,
      depositStatus: 'none',
      depositRefundedAmount: 0,
      damageNotes: null,
      promoCode: quote.offerType === 'promo' ? promo?.code ?? null : null,
      createdAt: now,
    };
    await db.collection<FastgoDocument>('bookings').insertOne(bookingDocument);
    await Promise.all([
      db.collection('users').updateOne({ id: req.auth!.userId }, { $inc: { totalBookings: 1 } }),
      db.collection('bikes').updateOne({ id: bike.id }, { $set: { status: 'booked' }, $inc: { totalBookings: 1 } }),
    ]);

    await pushNotification(
      db,
      req.auth!.userId,
      'Booking Submitted for Approval',
      `Booking ${bookingId} for ${bike.name} is awaiting ${
        approvalAuthority === 'partner_owner' ? 'partner approval' : 'FASTGO approval'
        } and WhatsApp payment confirmation.`,
      'booking',
    );
    await pushNotification(
      db,
      req.auth!.userId,
      'Return-Time Reminder',
      `Return ${bike.name} by ${new Date(returnIso).toLocaleString()}. The configured late-return rate is ${formatCurrency(pricingConfig.lateReturnFeePerHour)} per hour.`,
      'booking',
      new Date(Math.max(Date.now(), new Date(returnIso).getTime() - 60 * 60 * 1000)).toISOString(),
      bookingId,
    );

    const created = await db.collection('bookings').findOne({ id: bookingId });
    const updatedUserRow = await db.collection('users').findOne({ id: req.auth!.userId }) as Record<string, unknown> | null;
    if (!updatedUserRow) throw new Error('Booking user disappeared after booking creation');
    const updatedUser = sanitizeUser(updatedUserRow);
    res.status(201).json({ booking: created, user: updatedUser });
    } finally {
      await releaseBookingLock(db, bike.id, lockToken);
    }
  });

  app.post('/api/bookings/:id/cancel', requireAuth, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const booking = await db.collection('bookings').findOne({ id }) as Booking | null;
    if (!booking || (booking.userId !== req.auth!.userId && req.auth!.role !== 'admin')) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }
    if (booking.status !== 'pending_approval' && booking.status !== 'approved') {
      res.status(409).json({ error: 'Only pending or approved bookings can be cancelled' });
      return;
    }
    let paymentStatus: Booking['paymentStatus'];
    try {
      paymentStatus = await refundBookingPayment(booking);
    } catch (error) {
      console.error(`Booking ${booking.id} refund failed:`, error);
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Unable to refund booking payment',
      });
      return;
    }

    await db.collection('bookings').updateOne({ id }, {
      $set: {
        status: 'cancelled',
        paymentStatus,
        depositStatus: paymentStatus === 'refunded'
          ? 'refunded'
          : paymentStatus === 'refund_pending'
            ? 'held'
            : 'none',
        ...(paymentStatus === 'refunded' ? { depositRefundedAmount: booking.depositAmount } : {}),
      },
    });
    await cancelReturnReminder(db, id);
    await db.collection('bikes').updateOne({ id: booking.bikeId }, { $set: { status: 'available' } });

    await pushNotification(
      db,
      booking.userId,
      paymentStatus === 'refund_pending' ? 'Booking Cancelled - Refund Pending' : 'Booking Cancelled',
      paymentStatus === 'refunded'
        ? `Booking ${booking.id} was cancelled and its payment was refunded.`
        : paymentStatus === 'refund_pending'
          ? `Booking ${booking.id} was cancelled. Contact FASTGO on WhatsApp to arrange the manual refund.`
          : `Booking ${booking.id} was cancelled. No payment was captured.`,
      'payment',
    );

    res.json({ booking: await db.collection('bookings').findOne({ id }) });
  });

  // ---------------- USER PANEL: PROFILE, KYC, NOTIFICATIONS, SUPPORT ----------------
  app.patch('/api/user/profile', requireAuth, async (req: AuthedRequest, res) => {
    const schema = z.object({
      name: z.string().min(2).optional(),
      phone: z.string().min(5).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile update' });
      return;
    }
    const changes: Record<string, string> = {};
    if (parsed.data.name !== undefined) changes.name = parsed.data.name;
    if (parsed.data.phone !== undefined) changes.phone = parsed.data.phone;
    if (Object.keys(changes).length) await db.collection('users').updateOne({ id: req.auth!.userId }, { $set: changes });
    const row = await db.collection('users').findOne({ id: req.auth!.userId }) as Record<string, unknown> | null;
    if (!row) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user: sanitizeUser(row) });
  });

  app.post('/api/user/kyc', requireAuth, async (req: AuthedRequest, res) => {
    const schema = z.object({
      licenseNumber: z.string().trim().min(4),
      licenseExpiry: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .refine((value) => {
          const expiry = Date.parse(`${value}T23:59:59.999Z`);
          return Number.isFinite(expiry) && expiry > Date.now();
        }, 'Driving licence must not be expired'),
      idDocumentType: z.enum(['Driver License', 'Passport', 'National ID']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'A valid ID type, driving licence number, and future expiry date are required',
      });
      return;
    }

    await db.collection('users').updateOne(
      { id: req.auth!.userId },
      { $set: {
        kycStatus: 'pending',
        licenseNumber: parsed.data.licenseNumber,
        licenseExpiry: parsed.data.licenseExpiry,
        idDocumentType: parsed.data.idDocumentType,
      } },
    );

    await pushNotification(
      db,
      req.auth!.userId,
      'KYC Submitted for Review',
      `Your ${parsed.data.idDocumentType} (${parsed.data.licenseNumber}) is queued for admin verification.`,
      'kyc',
    );

    const row = await db.collection('users').findOne({ id: req.auth!.userId }) as Record<string, unknown> | null;
    if (!row) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user: sanitizeUser(row) });
  });

  app.get('/api/notifications', requireAuth, async (req: AuthedRequest, res) => {
    const rows = await db.collection('notifications').find({
      userId: req.auth!.userId,
      $or: [{ scheduledAt: null }, { scheduledAt: { $lte: new Date().toISOString() } }],
    }).sort({ createdAt: -1 }).limit(50).toArray() as Array<Record<string, unknown>>;
    res.json({
      notifications: rows.map((r) => ({
        id: String(r.id),
        userId: String(r.userId),
        title: String(r.title),
        message: String(r.message),
        type: r.type,
        isRead: Boolean(r.isRead),
        createdAt: String(r.createdAt),
      })),
    });
  });

  app.post('/api/notifications/read-all', requireAuth, async (req: AuthedRequest, res) => {
    await db.collection('notifications').updateMany({
      userId: req.auth!.userId,
      $or: [{ scheduledAt: null }, { scheduledAt: { $lte: new Date().toISOString() } }],
    }, { $set: { isRead: 1 } });
    res.json({ ok: true });
  });

  app.get('/api/support/config', async (_req, res) => {
    const row = await db.collection('support_config').findOne(
      { id: 'main' },
      { projection: { phone: 1, whatsappUrl: 1, supportHours: 1, updatedAt: 1 } },
    ) as Record<string, unknown> | null;
    if (!row) {
      res.status(500).json({ error: 'Support settings are unavailable' });
      return;
    }
    res.json({ supportConfig: mapSupportConfig(row) });
  });

  app.get('/api/user/issues', requireAuth, async (req: AuthedRequest, res) => {
    const rows = await db.collection('issues').find({ userId: req.auth!.userId }).sort({ createdAt: -1 }).toArray();
    res.json({ issues: await Promise.all(rows.map((row) => loadSupportIssue(db, row))) });
  });

  app.post('/api/user/issues', requireAuth, async (req: AuthedRequest, res) => {
    const schema = z.object({
      bikeId: z.string().nullable().optional(),
      bookingId: z.string().nullable().optional(),
      category: z.enum([
        'mechanical',
        'battery',
        'billing',
        'delivery',
        'deposit',
        'booking_confirmation',
        'vehicle_availability',
        'payment',
        'refund_deposit',
        'breakdown_emergency',
        'late_return_extension',
        'cancellation',
        'complaint',
        'other',
      ]),
      subject: z.string().trim().min(3).max(120),
      description: z.string().trim().min(5).max(2000),
      attachmentData: z.string().max(5_600_000).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all support ticket fields' });
      return;
    }

    const attachmentData = parsed.data.attachmentData ?? null;
    if (
      attachmentData &&
      (!/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(attachmentData) ||
        Buffer.from(attachmentData.slice(attachmentData.indexOf(',') + 1), 'base64').length > 4 * 1024 * 1024)
    ) {
      res.status(400).json({ error: 'Attach a JPG, PNG, or WebP image smaller than 4 MB' });
      return;
    }

    let bikeId = parsed.data.bikeId ?? null;
    if (parsed.data.bookingId) {
      const booking = await db.collection('bookings').findOne(
        { id: parsed.data.bookingId, userId: req.auth!.userId },
        { projection: { id: 1, bikeId: 1 } },
      ) as { id: string; bikeId: string } | null;
      if (!booking) {
        res.status(404).json({ error: 'Selected booking was not found' });
        return;
      }
      bikeId = booking.bikeId;
    }

    const id = `iss-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const customer = await db.collection('users').findOne(
      { id: req.auth!.userId },
      { projection: { name: 1 } },
    ) as { name: string } | null;
    if (!customer) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const issue = {
      _id: id,
      id,
      userId: req.auth!.userId,
      bikeId,
      bookingId: parsed.data.bookingId ?? null,
      category: parsed.data.category,
      subject: parsed.data.subject,
      description: parsed.data.description,
      status: 'open',
      createdAt: now,
      attachmentData,
    };
    const firstMessageId = `msg-${crypto.randomUUID().slice(0, 8)}`;
    try {
        await db.collection<FastgoDocument>('issues').insertOne(issue);
        await db.collection<FastgoDocument>('issue_messages').insertOne({
        _id: firstMessageId,
        id: firstMessageId,
        issueId: id,
        authorId: req.auth!.userId,
        authorName: customer.name,
        authorRole: 'customer',
        message: parsed.data.description,
        createdAt: now,
      });
    } catch (error) {
      await Promise.all([
        db.collection('issues').deleteOne({ id }),
        db.collection('issue_messages').deleteOne({ id: firstMessageId }),
      ]);
      throw error;
    }
    await pushNotification(
      db,
      req.auth!.userId,
      'Support Ticket Created',
      `Ticket ${id} ("${parsed.data.subject}") has been logged.`,
      'support',
    );
    await notifyAdmins(db, 'New Customer Support Ticket', `${id}: ${parsed.data.subject}`);
    res.status(201).json({ issue: await loadSupportIssue(db, issue) });
  });

  app.post('/api/user/issues/:id/messages', requireAuth, async (req: AuthedRequest, res) => {
    const parsed = z.object({ message: z.string().trim().min(1).max(2000) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a message of up to 2,000 characters' });
      return;
    }
    const issue = await db.collection('issues').findOne(
      { id: String(req.params.id) },
      { projection: { id: 1, userId: 1, status: 1 } },
    ) as { id: string; userId: string; status: string } | null;
    if (!issue || issue.userId !== req.auth!.userId) {
      res.status(404).json({ error: 'Support ticket not found' });
      return;
    }
    const customer = await db.collection('users').findOne(
      { id: req.auth!.userId },
      { projection: { name: 1 } },
    ) as { name: string } | null;
    if (!customer) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const now = new Date().toISOString();
    const messageId = `msg-${crypto.randomUUID().slice(0, 8)}`;
    await db.collection<FastgoDocument>('issue_messages').insertOne({
      _id: messageId,
      id: messageId,
      issueId: issue.id,
      authorId: req.auth!.userId,
      authorName: customer.name,
      authorRole: 'customer',
      message: parsed.data.message,
      createdAt: now,
    });
    if (issue.status === 'resolved') {
      await db.collection('issues').updateOne({ id: issue.id }, { $set: { status: 'open' } });
    }
    await notifyAdmins(db, 'Customer Replied to Support', `There is a new customer reply on ticket ${issue.id}.`);
    res.status(201).json({ ok: true });
  });

  // ---------------- ADMIN DASHBOARD ----------------
  app.get('/api/admin/reports', requireAdmin, async (_req, res) => {
    const [bikeRows, userRows, bookingFacets, openIssues, maintenanceTotals] = await Promise.all([
      db.collection('bikes').aggregate([
        { $group: {
          _id: null,
          totalBikes: { $sum: 1 },
          availableBikes: { $sum: { $cond: [{ $eq: ['$status', 'available'] }, 1, 0] } },
          inUseOrBookedBikes: { $sum: { $cond: [{ $in: ['$status', ['booked', 'in_use']] }, 1, 0] } },
          maintenanceBikes: { $sum: { $cond: [{ $eq: ['$status', 'maintenance'] }, 1, 0] } },
        } },
      ]).toArray(),
      db.collection('users').aggregate([
        { $group: {
          _id: null,
          totalUsers: { $sum: 1 },
          pendingKyc: { $sum: { $cond: [{ $eq: ['$kycStatus', 'pending'] }, 1, 0] } },
        } },
      ]).toArray(),
      db.collection('bookings').aggregate([
        { $facet: {
          totals: [{ $group: {
            _id: null,
            totalBookings: { $sum: 1 },
            pendingApprovals: { $sum: { $cond: [{ $eq: ['$status', 'pending_approval'] }, 1, 0] } },
            pendingDeliveries: { $sum: { $cond: [
              { $and: [
                { $eq: ['$fulfillmentType', 'doorstep_delivery'] },
                { $in: ['$deliveryStatus', ['scheduled', 'out_for_delivery', 'pickup_scheduled']] },
              ] },
              1,
              0,
            ] } },
            grossRentalRevenue: { $sum: { $cond: [
              { $in: ['$status', ['approved', 'active', 'completed']] },
              { $subtract: ['$baseFare', '$discountAmount'] },
              0,
            ] } },
            totalDiscountsGiven: { $sum: { $cond: [{ $in: ['$status', ['approved', 'active', 'completed']] }, '$discountAmount', 0] } },
            totalDeliveryRevenue: { $sum: { $cond: [{ $in: ['$status', ['approved', 'active', 'completed']] }, '$deliveryFee', 0] } },
            depositsCurrentlyHeld: { $sum: { $cond: [{ $eq: ['$depositStatus', 'held'] }, '$depositAmount', 0] } },
            depositsRefunded: { $sum: '$depositRefundedAmount' },
          } }],
          plans: [
            { $match: { status: { $in: ['approved', 'active', 'completed'] } } },
            { $group: { _id: '$rentalPlan', rev: { $sum: { $subtract: ['$baseFare', '$discountAmount'] } } } },
          ],
          categories: [
            { $match: { status: { $in: ['approved', 'active', 'completed'] } } },
            { $group: { _id: '$category', rev: { $sum: { $subtract: ['$baseFare', '$discountAmount'] } } } },
          ],
        } },
      ]).toArray(),
      db.collection('issues').countDocuments({ status: { $ne: 'resolved' } }),
      db.collection('maintenance_logs').aggregate([
        { $group: { _id: null, total: { $sum: '$cost' } } },
      ]).toArray(),
    ]);
    const bikeStats = bikeRows[0] ?? {};
    const userStats = userRows[0] ?? {};
    const bookingStats = bookingFacets[0]?.totals?.[0] ?? {};
    const openIssuesCount = openIssues;
    const maintenanceCostTotal = maintenanceTotals[0]?.total ?? 0;
    const revPlanRows = (bookingFacets[0]?.plans ?? []) as Array<{ _id: RentalPlan; rev: number }>;

    const revenueByPlan: Record<RentalPlan, number> = {
      hourly: 0,
      daily: 0,
      weekly: 0,
      monthly: 0,
    };
    for (const r of revPlanRows) revenueByPlan[r._id] = Math.round(r.rev * 100) / 100;

    const revCatRows = (bookingFacets[0]?.categories ?? []) as Array<{
      _id: 'bicycle' | 'ebike' | 'motorbike';
      rev: number;
    }>;

    const revenueByCategory = { bicycle: 0, ebike: 0, motorbike: 0 };
    for (const r of revCatRows) revenueByCategory[r._id] = Math.round(r.rev * 100) / 100;

    const totalBikes = Number(bikeStats.totalBikes ?? 0);
    const inUseOrBookedBikes = Number(bikeStats.inUseOrBookedBikes ?? 0);
    const gross = Number(bookingStats.grossRentalRevenue ?? 0);
    const deliveryRev = Number(bookingStats.totalDeliveryRevenue ?? 0);

    const report: BusinessReport = {
      totalBikes,
      availableBikes: Number(bikeStats.availableBikes ?? 0),
      inUseOrBookedBikes,
      maintenanceBikes: Number(bikeStats.maintenanceBikes ?? 0),
      utilizationPct: totalBikes > 0 ? Math.round((inUseOrBookedBikes / totalBikes) * 100) : 0,
      totalUsers: Number(userStats.totalUsers ?? 0),
      pendingKyc: Number(userStats.pendingKyc ?? 0),
      pendingApprovals: Number(bookingStats.pendingApprovals ?? 0),
      pendingDeliveries: Number(bookingStats.pendingDeliveries ?? 0),
      openIssues: openIssuesCount,
      totalBookings: Number(bookingStats.totalBookings ?? 0),
      grossRentalRevenue: Math.round(gross * 100) / 100,
      totalDiscountsGiven: Math.round(Number(bookingStats.totalDiscountsGiven ?? 0) * 100) / 100,
      totalDeliveryRevenue: Math.round(deliveryRev * 100) / 100,
      depositsCurrentlyHeld: Math.round(Number(bookingStats.depositsCurrentlyHeld ?? 0) * 100) / 100,
      depositsRefunded: Math.round(Number(bookingStats.depositsRefunded ?? 0) * 100) / 100,
      maintenanceCostTotal: Math.round(Number(maintenanceCostTotal) * 100) / 100,
      netRevenue: Math.round((gross + deliveryRev - Number(maintenanceCostTotal)) * 100) / 100,
      revenueByPlan,
      revenueByCategory,
    };

    res.json({ report });
  });

  app.patch('/api/admin/pricing-config', requireAdmin, async (req: AuthedRequest, res) => {
    const schema = z.object({
      baseDailyRate: z.number().min(100).max(100000).optional(),
      firstBookingDiscountPct: z.number().min(0).max(80).optional(),
      regularBookingDiscountPct: z.number().min(0).max(80).optional(),
      firstBookingOfferActive: z.boolean().optional(),
      regularBookingOfferActive: z.boolean().optional(),
      availableHourlyDurations: z
        .array(z.number().int().min(1).max(3))
        .max(3)
        .refine((durations) => new Set(durations).size === durations.length)
        .optional(),
      doorstepDeliveryFee: z.number().min(0).max(200).optional(),
      lateReturnFeePerHour: z.number().min(0).max(1000).optional(),
      taxPct: z.number().min(0).max(30).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid pricing configuration' });
      return;
    }

    const now = new Date().toISOString();
    const updates = {
      ...parsed.data,
      updatedAt: now,
    };
    await db.collection('pricing_config').updateOne({ id: 'central' }, { $set: updates });

    await pushAudit(
      db,
      req.auth!.userId,
      'UPDATE_CENTRAL_PRICING',
      'pricing_config',
      'central',
      JSON.stringify(parsed.data),
    );

    const row = await db.collection('pricing_config').findOne({ id: 'central' }) as Record<string, unknown> | null;
    if (!row) {
      res.status(503).json({ error: 'Pricing configuration is unavailable' });
      return;
    }
    res.json({ pricingConfig: mapPricingConfig(row) });
  });

  app.post('/api/admin/bikes', requireAdmin, async (req: AuthedRequest, res) => {
    const schema = z.object({
      code: z.string().min(3),
      name: z.string().min(2),
      brand: z.string().min(2),
      model: z.string().min(1),
      category: z.enum(['bicycle', 'ebike', 'motorbike']),
      batteryPct: z.number().int().min(0).max(100).nullable().optional(),
      rangeKm: z.number().int().min(0).nullable().optional(),
      plateNumber: z.string().nullable().optional(),
      helmetIncluded: z.boolean().default(true),
      depositRequired: z.number().min(0).default(25),
      pricePerHour: z.number().min(1),
      pricePerTwoHours: z.number().min(1).optional(),
      pricePerThreeHours: z.number().min(1).optional(),
      pricePerDay: z.number().min(5),
      pricePerWeek: z.number().min(20),
      pricePerMonth: z.number().min(50),
      imageUrl: z
        .string()
        .url()
        .refine((value) => new URL(value).protocol === 'https:', 'Image URL must use HTTPS')
        .nullable()
        .optional(),
      stationId: z.string().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid vehicle data' });
      return;
    }

    let lat: number = FASTGO_PICKUP_LOCATION.lat;
    let lng: number = FASTGO_PICKUP_LOCATION.lng;
    if (parsed.data.stationId) {
      const station = await db.collection('stations').findOne(
        { id: parsed.data.stationId },
        { projection: { lat: 1, lng: 1 } },
      ) as { lat: number; lng: number } | null;
      if (station) {
        lat = station.lat;
        lng = station.lng;
      }
    }

    const id = `bk-${crypto.randomUUID().slice(0, 6)}`;
    const nextMaint = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString().slice(0, 10);
    const hourlyPrices = getDefaultHourlyPrices(
      parsed.data.name,
      parsed.data.brand,
      parsed.data.model,
      parsed.data.pricePerHour,
    );
    try {
      await db.collection<FastgoDocument>('bikes').insertOne({
        _id: id,
        id,
        code: parsed.data.code.toUpperCase(),
        name: parsed.data.name,
        brand: parsed.data.brand,
        model: parsed.data.model,
        category: parsed.data.category,
        ownershipType: 'fastgo_company',
        partnerId: null,
        status: 'available',
        batteryPct: parsed.data.batteryPct ?? null,
        rangeKm: parsed.data.rangeKm ?? null,
        plateNumber: parsed.data.plateNumber ?? null,
        helmetIncluded: parsed.data.helmetIncluded ? 1 : 0,
        depositRequired: parsed.data.depositRequired,
        pricePerHour: hourlyPrices.pricePerHour,
        pricePerTwoHours: parsed.data.pricePerTwoHours ?? hourlyPrices.pricePerTwoHours,
        pricePerThreeHours: parsed.data.pricePerThreeHours ?? hourlyPrices.pricePerThreeHours,
        pricePerDay: parsed.data.pricePerDay,
        pricePerWeek: parsed.data.pricePerWeek,
        pricePerMonth: parsed.data.pricePerMonth,
        odometerKm: 0,
        nextMaintenanceDate: nextMaint,
        lat,
        lng,
        stationId: parsed.data.stationId ?? null,
        rating: 5,
        totalBookings: 0,
        imageUrl: parsed.data.imageUrl ?? null,
      });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 11000) {
        res.status(409).json({ error: 'Vehicle code already exists' });
        return;
      }
      throw error;
    }

    await pushAudit(db, req.auth!.userId, 'ADD_FLEET_VEHICLE', 'bike', id, `Added ${parsed.data.code}`);
    const row = await db.collection('bikes').findOne({ id }) as Record<string, unknown>;
    res.status(201).json({ bike: mapBike(row) });
  });

  app.patch('/api/admin/bikes/:id', requireAdmin, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const schema = z.object({
      status: z.enum(['available', 'booked', 'in_use', 'maintenance']).optional(),
      batteryPct: z.number().int().min(0).max(100).nullable().optional(),
      stationId: z.string().nullable().optional(),
      pricePerHour: z.number().min(1).optional(),
      pricePerTwoHours: z.number().min(1).optional(),
      pricePerThreeHours: z.number().min(1).optional(),
      pricePerDay: z.number().min(5).optional(),
      pricePerWeek: z.number().min(20).optional(),
      pricePerMonth: z.number().min(50).optional(),
      depositRequired: z.number().min(0).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid bike update' });
      return;
    }

    const existing = await db.collection('bikes').findOne({ id });
    if (!existing) {
      res.status(404).json({ error: 'Vehicle not found' });
      return;
    }

    const updates = Object.fromEntries(
      Object.entries(parsed.data).filter(([, value]) => value !== undefined && value !== null),
    );
    if (Object.keys(updates).length) await db.collection('bikes').updateOne({ id }, { $set: updates });

    await pushAudit(db, req.auth!.userId, 'UPDATE_VEHICLE', 'bike', id, JSON.stringify(parsed.data));
    const updated = await db.collection('bikes').findOne({ id }) as Record<string, unknown>;
    res.json({ bike: mapBike(updated) });
  });

  app.post('/api/admin/stations', requireAdmin, async (req: AuthedRequest, res) => {
    const schema = z.object({
      name: z.string().min(2),
      address: z.string().min(4),
      lat: z.number(),
      lng: z.number(),
      radiusMeters: z.number().int().min(50).max(1000).default(150),
      capacity: z.number().int().min(4).max(200).default(25),
      type: z.enum(['hub', 'depot', 'both']).default('both'),
      openHours: z.string().default('07:00 - 22:00'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid station data' });
      return;
    }
    const id = `st-${crypto.randomUUID().slice(0, 6)}`;
    await db.collection<FastgoDocument>('stations').insertOne({ _id: id, id, ...parsed.data });
    await pushAudit(db, req.auth!.userId, 'ADD_STATION', 'station', id, parsed.data.name);
    res.status(201).json({ station: await db.collection('stations').findOne({ id }) });
  });

  app.get('/api/admin/users', requireAdmin, async (_req, res) => {
    const rows = await db.collection('users').find().sort({ createdAt: -1 }).toArray() as Array<Record<string, unknown>>;
    res.json({ users: rows.map(sanitizeUser) });
  });

  app.patch('/api/admin/users/:id/kyc', requireAdmin, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const schema = z.object({
      kycStatus: z.enum(['verified', 'rejected', 'pending']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid KYC status' });
      return;
    }
    const existing = await db.collection('users').findOne({ id }, { projection: { _id: 1 } });
    if (!existing) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    await db.collection('users').updateOne({ id }, { $set: { kycStatus: parsed.data.kycStatus } });
    await pushNotification(
      db,
      id,
      `KYC ${parsed.data.kycStatus === 'verified' ? 'Approved' : 'Updated'}`,
      `Your driving licence / ID verification status is now ${parsed.data.kycStatus.toUpperCase()}.`,
      'kyc',
    );
    await pushAudit(db, req.auth!.userId, 'KYC_DECISION', 'user', id, parsed.data.kycStatus);
    const row = await db.collection('users').findOne({ id }) as Record<string, unknown>;
    res.json({ user: sanitizeUser(row) });
  });

  app.get('/api/admin/bookings', requireAdmin, async (_req, res) => {
    const bookings = await db.collection('bookings').find().sort({ createdAt: -1 }).toArray();
    const userIds = [...new Set(bookings.map((booking) => String(booking.userId)))];
    const users = await db.collection('users').find(
      { id: { $in: userIds } },
      { projection: { id: 1, name: 1, email: 1, kycStatus: 1 } },
    ).toArray();
    const usersById = new Map(users.map((user) => [String(user.id), user]));
    const rows = bookings.map((booking) => {
      const user = usersById.get(String(booking.userId));
      return { ...booking, userName: user?.name ?? null, userEmail: user?.email ?? null, userKycStatus: user?.kycStatus ?? null };
    });
    res.json({ bookings: rows });
  });

  app.get('/api/partner/bookings', requireAuth, async (req: AuthedRequest, res) => {
    if (req.auth!.role !== 'partner_owner') {
      res.status(403).json({ error: 'Partner owner access required' });
      return;
    }
    const partner = await db.collection('partners').findOne(
      { ownerUserId: req.auth!.userId, verificationStatus: 'verified' },
      { projection: { id: 1 } },
    ) as { id: string } | null;
    if (!partner) {
      res.status(403).json({ error: 'A verified partner profile is required' });
      return;
    }
    const bikes = await db.collection('bikes').find({ partnerId: partner.id }, { projection: { id: 1 } }).toArray();
    const bookings = await db.collection('bookings').find(
      { bikeId: { $in: bikes.map((bike) => bike.id) } },
    ).sort({ createdAt: -1 }).toArray();
    res.json({ bookings });
  });

  app.patch('/api/partner/bookings/:id/decision', requireAuth, async (req: AuthedRequest, res) => {
    if (req.auth!.role !== 'partner_owner') {
      res.status(403).json({ error: 'Partner owner access required' });
      return;
    }
    const partner = await db.collection('partners').findOne(
      { ownerUserId: req.auth!.userId, verificationStatus: 'verified' },
      { projection: { id: 1 } },
    ) as { id: string } | null;
    if (!partner) {
      res.status(403).json({ error: 'A verified partner profile is required' });
      return;
    }
    const parsed = z.object({ action: z.enum(['approve', 'reject']) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid booking decision' });
      return;
    }
    const candidate = await db.collection('bookings').findOne({ id: String(req.params.id) }) as Booking | null;
    const assignedBike = candidate
      ? await db.collection('bikes').findOne({ id: candidate.bikeId, partnerId: partner.id }, { projection: { _id: 1 } })
      : null;
    const booking = assignedBike ? candidate : null;
    if (!booking) {
      res.status(404).json({ error: 'Partner booking not found' });
      return;
    }
    if (booking.status !== 'pending_approval') {
      res.status(409).json({ error: 'Only pending bookings can be decided' });
      return;
    }
    if (parsed.data.action === 'approve' && booking.paymentStatus !== 'paid') {
      res.status(409).json({ error: 'Booking cannot be approved until payment is complete' });
      return;
    }

    if (parsed.data.action === 'approve') {
      const updated = await db.collection('bookings').updateOne(
        { id: booking.id, status: 'pending_approval', paymentStatus: 'paid' },
        { $set: { status: 'approved' } },
      );
      if (!updated.modifiedCount) {
        res.status(409).json({ error: 'Booking has already been updated' });
        return;
      }
      await pushNotification(
        db,
        booking.userId,
        'Partner Approved Your Booking',
        `Your booking ${booking.id} for ${booking.bikeName} has been approved by its verified owner.`,
        'booking',
      );
    } else {
      let paymentStatus: Booking['paymentStatus'];
      try {
        paymentStatus = await refundBookingPayment(booking);
      } catch (error) {
        console.error(`Partner booking ${booking.id} refund failed:`, error);
        res.status(502).json({
          error: error instanceof Error ? error.message : 'Unable to refund booking payment',
        });
        return;
      }
      await db.collection('bookings').updateOne({ id: booking.id, status: 'pending_approval' }, {
        $set: {
          status: 'rejected',
          paymentStatus,
          depositStatus: paymentStatus === 'refunded' ? 'refunded' : paymentStatus === 'refund_pending' ? 'held' : 'none',
          ...(paymentStatus === 'refunded' ? { depositRefundedAmount: booking.depositAmount } : {}),
        },
      });
      await cancelReturnReminder(db, booking.id);
      await db.collection('bikes').updateOne({ id: booking.bikeId }, { $set: { status: 'available' } });
      await pushNotification(
        db,
        booking.userId,
        'Partner Declined Your Booking',
        paymentStatus === 'refunded'
          ? `Booking ${booking.id} was declined by its owner and the payment was refunded.`
          : paymentStatus === 'refund_pending'
            ? `Booking ${booking.id} was declined by its owner. Contact FASTGO on WhatsApp to arrange the manual refund.`
            : `Booking ${booking.id} was declined by its owner. No payment was captured.`,
        'booking',
      );
    }
    await pushAudit(
      db,
      req.auth!.userId,
      `PARTNER_BOOKING_${parsed.data.action.toUpperCase()}`,
      'booking',
      booking.id,
      booking.bikeName,
    );
    const updated = await db.collection('bookings').findOne({ id: booking.id });
    res.json({ booking: updated });
  });

  app.patch('/api/admin/bookings/:id/payment', requireAdmin, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const parsed = z.object({ action: z.enum(['confirm_received', 'confirm_refunded']) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid manual payment action' });
      return;
    }

    const booking = await db.collection('bookings').findOne({ id }) as Booking | null;
    if (!booking) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }
    if (booking.paymentMethod !== 'whatsapp') {
      res.status(409).json({ error: 'Only WhatsApp bookings support manual payment confirmation' });
      return;
    }

    if (parsed.data.action === 'confirm_received') {
      if (
        booking.paymentStatus !== 'unpaid' ||
        !['pending_approval', 'approved'].includes(booking.status)
      ) {
        res.status(409).json({ error: 'This booking is not awaiting payment confirmation' });
        return;
      }
      const result = await db.collection('bookings').updateOne(
        { id, paymentStatus: 'unpaid', status: { $in: ['pending_approval', 'approved'] } },
        { $set: { paymentStatus: 'paid', depositStatus: booking.depositAmount > 0 ? 'held' : 'none' } },
      );
      if (!result.modifiedCount) {
        res.status(409).json({ error: 'This booking has already been updated' });
        return;
      }
      await pushNotification(
        db,
        booking.userId,
        'Payment Confirmed',
        `FASTGO has manually confirmed payment for booking ${id}. Your booking still requires approval.`,
        'payment',
      );
      await pushAudit(db, req.auth!.userId, 'MANUAL_PAYMENT_CONFIRMED', 'booking', id, booking.bikeName);
    } else {
      if (booking.paymentStatus !== 'refund_pending') {
        res.status(409).json({ error: 'This booking is not awaiting a manual refund' });
        return;
      }
      const result = await db.collection('bookings').updateOne(
        { id, paymentStatus: 'refund_pending' },
        { $set: { paymentStatus: 'refunded', depositStatus: 'refunded', depositRefundedAmount: booking.depositAmount } },
      );
      if (!result.modifiedCount) {
        res.status(409).json({ error: 'This booking has already been updated' });
        return;
      }
      await pushNotification(
        db,
        booking.userId,
        'Refund Confirmed',
        `FASTGO has manually confirmed the refund for booking ${id}.`,
        'payment',
      );
      await pushAudit(db, req.auth!.userId, 'MANUAL_REFUND_CONFIRMED', 'booking', id, booking.bikeName);
    }

    res.json({ booking: await db.collection('bookings').findOne({ id }) });
  });

  app.patch('/api/admin/bookings/:id/decision', requireAdmin, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const schema = z.object({
      action: z.enum(['approve', 'reject', 'activate', 'complete']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid booking decision' });
      return;
    }

    const booking = await db.collection('bookings').findOne({ id }) as Booking | null;
    if (!booking) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }

    const act = parsed.data.action;
    if (act === 'approve') {
      if (booking.paymentStatus !== 'paid') {
        res.status(409).json({ error: 'Booking cannot be approved until payment is complete' });
        return;
      }
      await db.collection('bookings').updateOne({ id, status: 'pending_approval' }, { $set: { status: 'approved' } });
      await pushNotification(
        db,
        booking.userId,
        'Booking Approved',
        `Your booking ${id} for ${booking.bikeName} has been approved by FastGo.`,
        'booking',
      );
    } else if (act === 'reject') {
      let paymentStatus: Booking['paymentStatus'];
      try {
        paymentStatus = await refundBookingPayment(booking);
      } catch (error) {
        console.error(`Admin booking ${booking.id} refund failed:`, error);
        res.status(502).json({
          error: error instanceof Error ? error.message : 'Unable to refund booking payment',
        });
        return;
      }
      await db.collection('bookings').updateOne({ id }, {
        $set: {
          status: 'rejected',
          paymentStatus,
          depositStatus: paymentStatus === 'refunded' ? 'refunded' : paymentStatus === 'refund_pending' ? 'held' : 'none',
          ...(paymentStatus === 'refunded' ? { depositRefundedAmount: booking.depositAmount } : {}),
        },
      });
      await cancelReturnReminder(db, id);
      await db.collection('bikes').updateOne({ id: booking.bikeId }, { $set: { status: 'available' } });
      await pushNotification(
        db,
        booking.userId,
        paymentStatus === 'refunded' ? 'Booking Rejected & Refunded' : 'Booking Rejected',
        paymentStatus === 'refunded'
          ? `Booking ${id} was rejected and the payment was refunded.`
          : paymentStatus === 'refund_pending'
            ? `Booking ${id} was rejected. Contact FASTGO on WhatsApp to arrange the manual refund.`
            : `Booking ${id} was rejected. No payment was captured.`,
        'booking',
      );
    } else if (act === 'activate') {
      await db.collection('bookings').updateOne({ id }, { $set: { status: 'active' } });
      await db.collection('bikes').updateOne({ id: booking.bikeId }, { $set: { status: 'in_use' } });
      await pushNotification(
        db,
        booking.userId,
        'Rental Handover Complete',
        `Your rental ${id} (${booking.bikeCode}) is now active. Ride safely!`,
        'booking',
      );
    } else if (act === 'complete') {
      await db.collection('bookings').updateOne({ id }, { $set: { status: 'completed' } });
      await cancelReturnReminder(db, id);
      await db.collection('bikes').updateOne({ id: booking.bikeId }, { $set: { status: 'available' } });
      await db.collection('users').updateOne({ id: booking.userId }, { $inc: { completedBookings: 1 } });
      await pushNotification(
        db,
        booking.userId,
        'Rental Completed',
        `Thank you for returning ${booking.bikeCode}. Security deposit review is underway.`,
        'booking',
      );
    }

    await pushAudit(db, req.auth!.userId, `BOOKING_${act.toUpperCase()}`, 'booking', id, booking.bikeCode);
    res.json({ booking: await db.collection('bookings').findOne({ id }) });
  });

  app.post('/api/admin/bookings/:id/deposit', requireAdmin, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const schema = z.object({
      action: z.enum(['refund_full', 'refund_partial', 'forfeit']),
      refundedAmount: z.number().min(0).optional(),
      damageNotes: z.string().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid deposit action' });
      return;
    }

    const booking = await db.collection('bookings').findOne({ id }) as Booking | null;
    if (!booking) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }
    if (booking.depositStatus !== 'held') {
      res.status(409).json({ error: 'No held security deposit on this booking' });
      return;
    }

    let refundAmt = 0;
    let nextStatus: Booking['depositStatus'] = 'refunded';
    if (parsed.data.action === 'refund_full') {
      refundAmt = booking.depositAmount;
      nextStatus = 'refunded';
    } else if (parsed.data.action === 'refund_partial') {
      refundAmt = Math.min(booking.depositAmount, Math.max(0, parsed.data.refundedAmount ?? 0));
      nextStatus = 'partially_forfeited';
    } else {
      refundAmt = 0;
      nextStatus = 'forfeited';
    }

    await db.collection('bookings').updateOne({ id, depositStatus: 'held' }, {
      $set: { depositStatus: nextStatus, depositRefundedAmount: refundAmt, damageNotes: parsed.data.damageNotes ?? null },
    });

    await pushNotification(
      db,
      booking.userId,
      'Security Deposit Update',
      `Deposit status for ${id}: ${nextStatus.replace('_', ' ')}. Refunded ${formatCurrency(refundAmt)}.`,
      'deposit',
    );
    await pushAudit(
      db,
      req.auth!.userId,
      'DEPOSIT_SETTLEMENT',
      'booking',
      id,
      `${nextStatus} (${formatCurrency(refundAmt)})`,
    );

    res.json({ booking: await db.collection('bookings').findOne({ id }) });
  });

  app.patch('/api/admin/bookings/:id/delivery', requireAdmin, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const schema = z.object({
      deliveryStatus: z.enum([
        'scheduled',
        'out_for_delivery',
        'delivered',
        'pickup_scheduled',
        'picked_up',
      ]),
      deliveryAgent: z.string().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid delivery update' });
      return;
    }

    const booking = await db.collection('bookings').findOne({ id }) as Booking | null;
    if (!booking) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }

    const updates: Record<string, string> = { deliveryStatus: parsed.data.deliveryStatus };
    if (parsed.data.deliveryAgent != null) updates.deliveryAgent = parsed.data.deliveryAgent;
    await db.collection('bookings').updateOne({ id }, { $set: updates });

    await pushNotification(
      db,
      booking.userId,
      'Doorstep Delivery Update',
      `Your vehicle ${booking.bikeCode} delivery status is now "${parsed.data.deliveryStatus.replaceAll('_', ' ')}".`,
      'delivery',
    );
    await pushAudit(
      db,
      req.auth!.userId,
      'DELIVERY_UPDATE',
      'booking',
      id,
      `${parsed.data.deliveryStatus} (${parsed.data.deliveryAgent ?? 'unassigned'})`,
    );

    res.json({ booking: await db.collection('bookings').findOne({ id }) });
  });

  // ---------------- MAINTENANCE LOGS ----------------
  app.get('/api/admin/maintenance', requireAdmin, async (_req, res) => {
    const logs = await db.collection('maintenance_logs').find().sort({ performedAt: -1 }).toArray();
    const bikeIds = [...new Set(logs.map((log) => String(log.bikeId)))];
    const bikes = await db.collection('bikes').find(
      { id: { $in: bikeIds } },
      { projection: { id: 1, code: 1, name: 1 } },
    ).toArray();
    const bikesById = new Map(bikes.map((bike) => [String(bike.id), bike]));
    const rows = logs.flatMap((log) => {
      const bike = bikesById.get(String(log.bikeId));
      return bike ? [{ ...log, bikeCode: bike.code, bikeName: bike.name }] : [];
    });
    res.json({ logs: rows });
  });

  app.post('/api/admin/maintenance', requireAdmin, async (req: AuthedRequest, res) => {
    const schema = z.object({
      bikeId: z.string().min(1),
      serviceType: z.enum(['routine', 'brake_tire', 'battery', 'engine', 'repair']),
      notes: z.string().min(3),
      cost: z.number().min(0),
      technician: z.string().min(2),
      nextDueDate: z.string().min(4),
      status: z.enum(['scheduled', 'in_progress', 'completed']).default('in_progress'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid maintenance record' });
      return;
    }
    const id = `mnt-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    await db.collection<FastgoDocument>('maintenance_logs').insertOne({
      _id: id,
      id,
      bikeId: parsed.data.bikeId,
      serviceType: parsed.data.serviceType,
      notes: parsed.data.notes,
      cost: parsed.data.cost,
      technician: parsed.data.technician,
      performedAt: now,
      nextDueDate: parsed.data.nextDueDate,
      status: parsed.data.status,
    });

    await db.collection('bikes').updateOne({ id: parsed.data.bikeId }, {
      $set: {
        status: parsed.data.status !== 'completed' ? 'maintenance' : 'available',
        nextMaintenanceDate: parsed.data.nextDueDate,
      },
    });

    await pushAudit(db, req.auth!.userId, 'LOG_MAINTENANCE', 'bike', parsed.data.bikeId, parsed.data.notes);
    res.status(201).json({ log: await db.collection('maintenance_logs').findOne({ id }) });
  });

  app.patch('/api/admin/maintenance/:id', requireAdmin, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const schema = z.object({ status: z.enum(['scheduled', 'in_progress', 'completed']) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid maintenance status' });
      return;
    }
    const log = await db.collection('maintenance_logs').findOne(
      { id },
      { projection: { bikeId: 1 } },
    ) as { bikeId: string } | null;
    if (!log) {
      res.status(404).json({ error: 'Maintenance log not found' });
      return;
    }
    await db.collection('maintenance_logs').updateOne({ id }, { $set: { status: parsed.data.status } });
    if (parsed.data.status === 'completed') {
      await db.collection('bikes').updateOne({ id: log.bikeId }, { $set: { status: 'available' } });
    }
    res.json({ log: await db.collection('maintenance_logs').findOne({ id }) });
  });

  // ---------------- ISSUES & PROMOS ----------------
  app.get('/api/admin/issues', requireAdmin, async (_req, res) => {
    const rows = await db.collection('issues').find().sort({ createdAt: -1 }).toArray();
    res.json({ issues: await Promise.all(rows.map((row) => loadSupportIssue(db, row))) });
  });

  app.patch('/api/admin/issues/:id', requireAdmin, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const schema = z.object({ status: z.enum(['open', 'in_progress', 'resolved']) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid issue status' });
      return;
    }
    const existing = await db.collection('issues').findOne(
      { id },
      { projection: { userId: 1 } },
    ) as { userId: string } | null;
    if (!existing) {
      res.status(404).json({ error: 'Support ticket not found' });
      return;
    }
    await db.collection('issues').updateOne({ id }, { $set: { status: parsed.data.status } });
    await pushAudit(db, req.auth!.userId, 'UPDATE_ISSUE', 'issue', id, parsed.data.status);
    const statusLabel = parsed.data.status === 'open'
      ? 'Pending'
      : parsed.data.status === 'in_progress'
        ? 'In Progress'
        : 'Resolved';
    await pushNotification(db, existing.userId, 'Support Ticket Updated', `Ticket ${id} is now ${statusLabel}.`, 'support');
    const row = await db.collection('issues').findOne({ id });
    if (!row) {
      res.status(404).json({ error: 'Support ticket not found' });
      return;
    }
    res.json({ issue: await loadSupportIssue(db, row) });
  });

  app.post('/api/admin/issues/:id/replies', requireAdmin, async (req: AuthedRequest, res) => {
    const parsed = z.object({ message: z.string().trim().min(1).max(2000) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a reply of up to 2,000 characters' });
      return;
    }
    const id = String(req.params.id);
    const issue = await db.collection('issues').findOne(
      { id },
      { projection: { userId: 1, status: 1 } },
    ) as { userId: string; status: string } | null;
    if (!issue) {
      res.status(404).json({ error: 'Support ticket not found' });
      return;
    }
    const admin = await db.collection('users').findOne(
      { id: req.auth!.userId },
      { projection: { name: 1 } },
    ) as { name: string } | null;
    if (!admin) {
      res.status(404).json({ error: 'Admin user not found' });
      return;
    }
    const now = new Date().toISOString();
    const messageId = `msg-${crypto.randomUUID().slice(0, 8)}`;
    await db.collection<FastgoDocument>('issue_messages').insertOne({
      _id: messageId,
      id: messageId,
      issueId: id,
      authorId: req.auth!.userId,
      authorName: admin.name,
      authorRole: 'admin',
      message: parsed.data.message,
      createdAt: now,
    });
    if (issue.status === 'open') {
      await db.collection('issues').updateOne({ id }, { $set: { status: 'in_progress' } });
    }
    await pushNotification(db, issue.userId, 'FASTGO Support Replied', `There is a new reply on ticket ${id}.`, 'support');
    await pushAudit(db, req.auth!.userId, 'REPLY_TO_ISSUE', 'issue', id, parsed.data.message.slice(0, 120));
    res.status(201).json({ ok: true });
  });

  app.patch('/api/admin/support/config', requireAdmin, async (req: AuthedRequest, res) => {
    const parsed = z.object({
      phone: z.string().trim().regex(/^\+?[0-9][0-9\s()-]{6,19}$/),
      whatsappUrl: z.string().url().refine((value) => {
        const url = new URL(value);
        return url.protocol === 'https:' && url.hostname === 'wa.me' && /^\/\d{7,15}$/.test(url.pathname);
      }),
      supportHours: z.string().trim().min(3).max(120),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid phone, WhatsApp link, and support hours' });
      return;
    }
    const updatedAt = new Date().toISOString();
    await db.collection('support_config').updateOne(
      { id: 'main' },
      { $set: { ...parsed.data, updatedAt } },
    );
    await pushAudit(db, req.auth!.userId, 'UPDATE_SUPPORT_CONFIG', 'support', 'main', parsed.data.supportHours);
    const row = await db.collection('support_config').findOne(
      { id: 'main' },
      { projection: { phone: 1, whatsappUrl: 1, supportHours: 1, updatedAt: 1 } },
    ) as Record<string, unknown> | null;
    if (!row) {
      res.status(500).json({ error: 'Support settings are unavailable' });
      return;
    }
    res.json({ supportConfig: mapSupportConfig(row) });
  });

  app.post('/api/admin/promos', requireAdmin, async (req: AuthedRequest, res) => {
    const schema = z.object({
      code: z.string().min(3),
      discountType: z.enum(['percent', 'flat']),
      discountValue: z.number().positive(),
      maxDiscount: z.number().positive().nullable().optional(),
      minSpend: z.number().min(0).default(0),
      active: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid promo payload' });
      return;
    }
    const upper = parsed.data.code.toUpperCase();
    await db.collection('promos').updateOne(
      { code: upper },
      {
        $set: {
          code: upper,
          discountType: parsed.data.discountType,
          discountValue: parsed.data.discountValue,
          maxDiscount: parsed.data.maxDiscount ?? null,
          minSpend: parsed.data.minSpend,
          active: parsed.data.active ? 1 : 0,
          expiresAt: null,
        },
        $setOnInsert: { _id: upper },
      },
      { upsert: true },
    );
    await pushAudit(db, req.auth!.userId, 'SAVE_PROMO', 'promo', upper, `${parsed.data.discountValue}`);
    const row = await db.collection('promos').findOne({ code: upper }) as Record<string, unknown>;
    res.status(201).json({ promo: mapPromo(row) });
  });

  // ---------------- SECURITY AUDIT & BACKUPS ----------------
  app.get('/api/admin/audit-logs', requireAdmin, async (_req, res) => {
    const rows = await db.collection('audit_logs').find().sort({ createdAt: -1 }).limit(100).toArray();
    res.json({ logs: rows });
  });

  app.get('/api/admin/backups', requireAdmin, (_req, res) => {
    fs.mkdirSync(backupsFolder, { recursive: true });
    const files: BackupFile[] = fs
      .readdirSync(backupsFolder)
      .filter((f) => f.endsWith('.json'))
      .map((filename) => {
        const st = fs.statSync(path.join(backupsFolder, filename));
        return {
          filename,
          sizeBytes: st.size,
          createdAt: st.mtime.toISOString(),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ backups: files });
  });

  app.post('/api/admin/backups/create', requireAdmin, async (req: AuthedRequest, res) => {
    fs.mkdirSync(backupsFolder, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `fastgo-backup-${stamp}.json`;
    const snapshot = {
      exportedAt: new Date().toISOString(),
      pricingConfig: await db.collection('pricing_config').find().toArray(),
      stations: await db.collection('stations').find().toArray(),
      bikes: await db.collection('bikes').find().toArray(),
      promos: await db.collection('promos').find().toArray(),
      bookings: await db.collection('bookings').find().toArray(),
      maintenanceLogs: await db.collection('maintenance_logs').find().toArray(),
      issues: await db.collection('issues').find().toArray(),
    };
    const fullPath = path.join(backupsFolder, filename);
    fs.writeFileSync(fullPath, JSON.stringify(snapshot, null, 2), 'utf8');
    const st = fs.statSync(fullPath);
    await pushAudit(db, req.auth!.userId, 'CREATE_BACKUP', 'backup', filename, `${st.size} bytes`);
    res.status(201).json({
      backup: {
        filename,
        sizeBytes: st.size,
        createdAt: st.mtime.toISOString(),
      },
    });
  });

  app.get('/api/admin/backup/export', requireAdmin, async (_req, res) => {
    const snapshot = {
      exportedAt: new Date().toISOString(),
      pricingConfig: await db.collection('pricing_config').find().toArray(),
      stations: await db.collection('stations').find().toArray(),
      bikes: await db.collection('bikes').find().toArray(),
      promos: await db.collection('promos').find().toArray(),
      bookings: await db.collection('bookings').find().toArray(),
      maintenanceLogs: await db.collection('maintenance_logs').find().toArray(),
      issues: await db.collection('issues').find().toArray(),
    };
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="fastgo-backup.json"');
    res.send(JSON.stringify(snapshot, null, 2));
  });

  app.get('/api/admin/errors', requireAdmin, async (_req, res) => {
    await db.collection('error_events').deleteMany({
      createdAt: { $lt: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString() },
    });
    const errors = await db.collection('error_events').find(
      {},
      { projection: { id: 1, message: 1, stack: 1, route: 1, createdAt: 1 } },
    ).sort({ createdAt: -1 }).limit(100).toArray();
    res.json({ errors });
  });

  if (process.env.NODE_ENV === 'production') {
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path === '/api' || req.path.startsWith('/api/') || !req.accepts('html')) {
        next();
        return;
      }
      res.sendFile(webIndexPath, (error) => {
        if (error) next(error);
      });
    });
  }

  app.use(async (error: Error, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const id = `err-${crypto.randomUUID().slice(0, 12)}`;
    const message = redactDiagnostic(error.message).slice(0, 2000);
    const stack = error.stack ? redactDiagnostic(error.stack).slice(0, 8000) : null;
    try {
      await db.collection<FastgoDocument>('error_events').insertOne({
        _id: id,
        id,
        source: 'api',
        message,
        stack,
        route: `${req.method} ${req.path}`.slice(0, 500),
        createdAt: new Date().toISOString(),
      });
    } catch (storageError) {
      console.error(JSON.stringify({
        type: 'error_event_storage_failure',
        message: storageError instanceof Error ? storageError.message : 'Failed to persist API error',
      }));
    }
    console.error(JSON.stringify({ type: 'api_error', id, method: req.method, route: req.path, message, stack }));
    res.status(500).json({ error: `Unexpected server error (reference ${id}).` });
  });

  return app;
}
