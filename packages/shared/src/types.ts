export type VehicleCategory = 'bicycle' | 'ebike' | 'motorbike';
export type RentalPlan = 'hourly' | 'daily' | 'weekly' | 'monthly';
export type BikeStatus = 'available' | 'booked' | 'in_use' | 'maintenance';
export type BookingStatus =
  | 'pending_approval'
  | 'approved'
  | 'active'
  | 'completed'
  | 'rejected'
  | 'cancelled';
export type PaymentStatus = 'unpaid' | 'paid' | 'refund_pending' | 'refunded';
export type PaymentMethod = 'whatsapp' | 'legacy';
export type DepositStatus =
  | 'none'
  | 'held'
  | 'refunded'
  | 'partially_forfeited'
  | 'forfeited';
export type FulfillmentType = 'hub_pickup' | 'doorstep_delivery';
export type DeliveryStatus =
  | 'not_applicable'
  | 'scheduled'
  | 'out_for_delivery'
  | 'delivered'
  | 'pickup_scheduled'
  | 'picked_up';
export type KycStatus = 'unverified' | 'pending' | 'verified' | 'rejected';
export type UserRole = 'user' | 'partner_owner' | 'admin';
export type StationType = 'hub' | 'depot' | 'both';
export type OwnershipType = 'fastgo_company' | 'partner';
export type ApprovalAuthority = 'fastgo_admin' | 'partner_owner';

export interface Partner {
  id: string;
  name: string;
  ownerUserId: string;
  verificationStatus: 'pending' | 'verified' | 'rejected';
}

export interface Station {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  capacity: number;
  type: StationType;
  openHours: string;
  availableCount?: number;
}

export interface Bike {
  id: string;
  code: string;
  name: string;
  brand: string;
  model: string;
  category: VehicleCategory;
  ownershipType: OwnershipType;
  partnerId: string | null;
  partnerName: string | null;
  status: BikeStatus;
  batteryPct: number | null;
  rangeKm: number | null;
  plateNumber: string | null;
  helmetIncluded: boolean;
  depositRequired: number;
  pricePerHour: number;
  pricePerTwoHours: number;
  pricePerThreeHours: number;
  pricePerDay: number;
  pricePerWeek: number;
  pricePerMonth: number;
  odometerKm: number;
  nextMaintenanceDate: string;
  lat: number;
  lng: number;
  stationId: string | null;
  rating: number;
  totalBookings: number;
  imageUrl: string | null;
  imageAttribution?: string | null;
  imageSourceUrl?: string | null;
  imageLicense?: string | null;
  imageLicenseUrl?: string | null;
}

export interface VehicleImage {
  modelKey: string;
  fileName: string;
  imageUrl: string;
  attribution: string;
  sourceUrl: string;
  license: string;
  licenseUrl: string;
  updatedAt: string;
}

export interface CentralPricingConfig {
  baseDailyRate: number;
  firstBookingDiscountPct: number;
  regularBookingDiscountPct: number;
  firstBookingOfferActive: boolean;
  regularBookingOfferActive: boolean;
  availableHourlyDurations: number[];
  doorstepDeliveryFee: number;
  lateReturnFeePerHour: number;
  taxPct: number;
  updatedAt: string;
}

export interface Booking {
  id: string;
  userId: string;
  userName?: string;
  userEmail?: string;
  userKycStatus?: KycStatus;
  bikeId: string;
  bikeName: string;
  bikeCode: string;
  category: VehicleCategory;
  rentalPlan: RentalPlan;
  quantity: number;
  status: BookingStatus;
  approvalAuthority: ApprovalAuthority;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
  fulfillmentType: FulfillmentType;
  deliveryAddress: string | null;
  deliveryLat: number | null;
  deliveryLng: number | null;
  deliveryStatus: DeliveryStatus;
  deliveryAgent: string | null;
  startStationId: string | null;
  endStationId: string | null;
  pickupTime: string;
  returnTime: string;
  baseFare: number;
  offerType: 'first_booking' | 'regular_booking' | 'promo' | 'none';
  discountAmount: number;
  deliveryFee: number;
  taxAmount: number;
  depositAmount: number;
  totalPayable: number;
  depositStatus: DepositStatus;
  depositRefundedAmount: number;
  damageNotes: string | null;
  promoCode: string | null;
  createdAt: string;
}

export interface CustomerReview {
  id: string;
  customerName: string;
  rating: number;
  comment: string;
  createdAt: string;
  isDemo?: boolean;
}

export interface AvailabilitySlot {
  bookingId: string;
  pickupTime: string;
  returnTime: string;
  status: BookingStatus;
}

export interface User {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  phone: string;
  role: UserRole;
  kycStatus: KycStatus;
  licenseNumber: string | null;
  licenseExpiry: string | null;
  idDocumentType: string | null;
  totalBookings: number;
  completedBookings: number;
  createdAt: string;
}

export interface PromoCode {
  code: string;
  discountType: 'percent' | 'flat';
  discountValue: number;
  maxDiscount: number | null;
  minSpend: number;
  active: boolean;
  expiresAt: string | null;
}

export interface SupportIssue {
  id: string;
  userId: string;
  userName?: string;
  bikeId: string | null;
  bikeCode?: string | null;
  bookingId: string | null;
  bookingDetails?: {
    bikeName: string;
    rentalPlan: string;
    pickupTime: string;
    returnTime: string;
    status: string;
    totalPayable: number;
    depositAmount: number;
  } | null;
  category:
    | 'mechanical'
    | 'battery'
    | 'billing'
    | 'delivery'
    | 'deposit'
    | 'booking_confirmation'
    | 'vehicle_availability'
    | 'payment'
    | 'refund_deposit'
    | 'breakdown_emergency'
    | 'late_return_extension'
    | 'cancellation'
    | 'complaint'
    | 'other';
  subject: string;
  description: string;
  status: 'open' | 'in_progress' | 'resolved';
  createdAt: string;
  attachmentData?: string | null;
  messages?: SupportMessage[];
}

export interface SupportMessage {
  id: string;
  issueId: string;
  authorId: string;
  authorName: string;
  authorRole: 'customer' | 'admin';
  message: string;
  createdAt: string;
}

export interface SupportConfig {
  phone: string;
  whatsappUrl: string;
  supportHours: string;
  updatedAt: string;
}

export interface MaintenanceLog {
  id: string;
  bikeId: string;
  bikeCode?: string;
  bikeName?: string;
  serviceType: 'routine' | 'brake_tire' | 'battery' | 'engine' | 'repair';
  notes: string;
  cost: number;
  technician: string;
  performedAt: string;
  nextDueDate: string;
  status: 'scheduled' | 'in_progress' | 'completed';
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: 'booking' | 'payment' | 'kyc' | 'delivery' | 'deposit' | 'support';
  isRead: boolean;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorName: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: string;
}

export interface BackupFile {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

export interface NavigationStep {
  instruction: string;
  distanceMeters: number;
  durationSeconds: number;
  maneuverType: string;
  lat: number;
  lng: number;
}

export interface NavigationRoute {
  distanceMeters: number;
  durationSeconds: number;
  coordinates: [number, number][];
  steps: NavigationStep[];
  source: 'osrm' | 'fallback';
}

export interface BusinessReport {
  totalBikes: number;
  availableBikes: number;
  inUseOrBookedBikes: number;
  maintenanceBikes: number;
  utilizationPct: number;
  totalUsers: number;
  pendingKyc: number;
  pendingApprovals: number;
  pendingDeliveries: number;
  openIssues: number;
  totalBookings: number;
  grossRentalRevenue: number;
  totalDiscountsGiven: number;
  totalDeliveryRevenue: number;
  depositsCurrentlyHeld: number;
  depositsRefunded: number;
  maintenanceCostTotal: number;
  netRevenue: number;
  revenueByPlan: Record<RentalPlan, number>;
  revenueByCategory: Record<VehicleCategory, number>;
}
