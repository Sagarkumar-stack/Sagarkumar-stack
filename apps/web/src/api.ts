import type {
  AuditLog,
  AvailabilitySlot,
  BackupFile,
  Bike,
  Booking,
  BusinessReport,
  CentralPricingConfig,
  CustomerReview,
  DeliveryStatus,
  FulfillmentType,
  MaintenanceLog,
  NavigationRoute,
  NotificationItem,
  PromoCode,
  RentalPlan,
  RentalQuoteBreakdown,
  Station,
  SupportConfig,
  SupportIssue,
  User,
  VehicleImage,
} from '@fastgo/shared';

const API_BASE = import.meta.env.VITE_API_URL || '';

export function getStoredToken(): string | null {
  return localStorage.getItem('fastgo_token');
}

export function setStoredToken(token: string | null): void {
  if (token) localStorage.setItem('fastgo_token', token);
  else localStorage.removeItem('fastgo_token');
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  login: (email: string, password: string) =>
    request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  register: (payload: { name: string; email: string; phone: string; password: string }) =>
    request<{
      needsEmailVerification: boolean;
      email: string;
      developmentVerificationUrl?: string;
    }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  verifyEmail: (token: string) =>
    request<{ message: string }>('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }),
  resendVerification: (email: string) =>
    request<{ message: string; developmentVerificationUrl?: string }>('/api/auth/verify-email/resend', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  requestPasswordReset: (email: string) =>
    request<{ message: string; developmentResetUrl?: string }>('/api/auth/password-reset', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  resetPassword: (token: string, password: string) =>
    request<{ message: string }>('/api/auth/password-reset/confirm', {
      method: 'POST',
      body: JSON.stringify({ token, password }),
    }),
  logout: () => request<{ message: string }>('/api/auth/logout', { method: 'POST' }),
  me: () => request<{ user: User }>('/api/auth/me'),
  deleteAccount: () => request<{ message: string }>('/api/user/account', { method: 'DELETE' }),
  reportClientError: (payload: { message: string; stack?: string; route?: string }) =>
    request<{ accepted: boolean }>('/api/client-errors', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getPricingConfig: () => request<{ pricingConfig: CentralPricingConfig }>('/api/pricing-config'),

  getStations: () => request<{ stations: Station[] }>('/api/stations'),

  getBikes: (params?: {
    category?: string;
    status?: string;
    search?: string;
    ownershipType?: 'fastgo_company' | 'partner';
  }) => {
    const qs = new URLSearchParams();
    if (params?.category) qs.set('category', params.category);
    if (params?.status) qs.set('status', params.status);
    if (params?.search) qs.set('search', params.search);
    if (params?.ownershipType) qs.set('ownershipType', params.ownershipType);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ bikes: Bike[] }>(`/api/bikes${query}`);
  },
  getVehicleImages: () => request<{ images: VehicleImage[] }>('/api/vehicle-images'),

  getBikeAvailability: (bikeId: string, pickupTime?: string, returnTime?: string) => {
    const qs = new URLSearchParams();
    if (pickupTime) qs.set('pickupTime', pickupTime);
    if (returnTime) qs.set('returnTime', returnTime);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ slots: AvailabilitySlot[]; slotAvailable: boolean; bikeStatus: string }>(
      `/api/bikes/${bikeId}/availability${query}`,
    );
  },

  getPromos: () => request<{ promos: PromoCode[] }>('/api/promos'),
  getReviews: () => request<{ reviews: CustomerReview[] }>('/api/reviews'),
  createReview: (payload: { bookingId: string; rating: number; comment: string }) =>
    request<{ review: CustomerReview }>('/api/reviews', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getRoute: (params: {
    fromLat: number;
    fromLng: number;
    toLat: number;
    toLng: number;
    profile: 'cycling' | 'driving';
  }) => {
    const qs = new URLSearchParams({
      fromLat: String(params.fromLat),
      fromLng: String(params.fromLng),
      toLat: String(params.toLat),
      toLng: String(params.toLng),
      profile: params.profile,
    });
    return request<NavigationRoute>(`/api/navigation/route?${qs.toString()}`);
  },

  getQuote: (payload: {
    bikeId: string;
    rentalPlan: RentalPlan;
    quantity: number;
    fulfillmentType: FulfillmentType;
    promoCode?: string | null;
  }) =>
    request<{ quote: RentalQuoteBreakdown; isFirstBooking: boolean }>('/api/bookings/quote', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMyBookings: () => request<{ bookings: Booking[] }>('/api/bookings'),

  createBooking: (payload: {
    bikeId: string;
    rentalPlan: RentalPlan;
    quantity: number;
    pickupTime: string;
    fulfillmentType: FulfillmentType;
    deliveryAddress?: string | null;
    paymentMethod: 'whatsapp';
    promoCode?: string | null;
  }) =>
    request<{ booking: Booking; user: User }>('/api/bookings', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  cancelBooking: (id: string) =>
    request<{ booking: Booking }>(`/api/bookings/${id}/cancel`, { method: 'POST' }),

  submitKyc: (payload: {
    licenseNumber: string;
    licenseExpiry: string;
    idDocumentType: 'Driver License' | 'Passport' | 'National ID';
  }) =>
    request<{ user: User }>('/api/user/kyc', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getNotifications: () => request<{ notifications: NotificationItem[] }>('/api/notifications'),
  markAllNotificationsRead: () => request<{ ok: boolean }>('/api/notifications/read-all', { method: 'POST' }),

  getSupportConfig: () => request<{ supportConfig: SupportConfig }>('/api/support/config'),
  getMyIssues: () => request<{ issues: SupportIssue[] }>('/api/user/issues'),
  createIssue: (payload: {
    bikeId?: string | null;
    bookingId?: string | null;
    category: SupportIssue['category'];
    subject: string;
    description: string;
    attachmentData?: string | null;
  }) =>
    request<{ issue: SupportIssue }>('/api/user/issues', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  replyToIssue: (id: string, message: string) =>
    request<{ ok: boolean }>(`/api/user/issues/${id}/messages`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    }),

  // Admin
  getAdminReports: () => request<{ report: BusinessReport }>('/api/admin/reports'),
  updatePricingConfig: (payload: Partial<CentralPricingConfig>) =>
    request<{ pricingConfig: CentralPricingConfig }>('/api/admin/pricing-config', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  getAdminUsers: () => request<{ users: User[] }>('/api/admin/users'),
  updateUserKyc: (id: string, kycStatus: 'verified' | 'rejected' | 'pending') =>
    request<{ user: User }>(`/api/admin/users/${id}/kyc`, {
      method: 'PATCH',
      body: JSON.stringify({ kycStatus }),
    }),
  createBike: (payload: {
    code: string;
    name: string;
    brand: string;
    model: string;
    category: 'bicycle' | 'ebike' | 'motorbike';
    batteryPct: number | null;
    rangeKm: number | null;
    plateNumber: string | null;
    helmetIncluded: boolean;
    depositRequired: number;
    pricePerHour: number;
    pricePerTwoHours?: number;
    pricePerThreeHours?: number;
    pricePerDay: number;
    pricePerWeek: number;
    pricePerMonth: number;
    imageUrl?: string | null;
    stationId: string | null;
  }) =>
    request<{ bike: Bike }>('/api/admin/bikes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateBike: (
    id: string,
    payload: {
      status?: Bike['status'];
      batteryPct?: number | null;
      stationId?: string | null;
      pricePerHour?: number;
      pricePerTwoHours?: number;
      pricePerThreeHours?: number;
      pricePerDay?: number;
      pricePerWeek?: number;
      pricePerMonth?: number;
      depositRequired?: number;
    },
  ) =>
    request<{ bike: Bike }>(`/api/admin/bikes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  createStation: (payload: {
    name: string;
    address: string;
    lat: number;
    lng: number;
    radiusMeters: number;
    capacity: number;
    type: 'hub' | 'depot' | 'both';
    openHours: string;
  }) =>
    request<{ station: Station }>('/api/admin/stations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getAdminBookings: () => request<{ bookings: Booking[] }>('/api/admin/bookings'),
  getPartnerBookings: () => request<{ bookings: Booking[] }>('/api/partner/bookings'),
  decidePartnerBooking: (id: string, action: 'approve' | 'reject') =>
    request<{ booking: Booking }>(`/api/partner/bookings/${id}/decision`, {
      method: 'PATCH',
      body: JSON.stringify({ action }),
    }),
  decideBooking: (id: string, action: 'approve' | 'reject' | 'activate' | 'complete') =>
    request<{ booking: Booking }>(`/api/admin/bookings/${id}/decision`, {
      method: 'PATCH',
      body: JSON.stringify({ action }),
    }),

  updateBookingPayment: (id: string, action: 'confirm_received' | 'confirm_refunded') =>
    request<{ booking: Booking }>(`/api/admin/bookings/${id}/payment`, {
      method: 'PATCH',
      body: JSON.stringify({ action }),
    }),
  settleDeposit: (
    id: string,
    payload: {
      action: 'refund_full' | 'refund_partial' | 'forfeit';
      refundedAmount?: number;
      damageNotes?: string | null;
    },
  ) =>
    request<{ booking: Booking }>(`/api/admin/bookings/${id}/deposit`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateDelivery: (
    id: string,
    payload: { deliveryStatus: Exclude<DeliveryStatus, 'not_applicable'>; deliveryAgent?: string | null },
  ) =>
    request<{ booking: Booking }>(`/api/admin/bookings/${id}/delivery`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  getMaintenanceLogs: () => request<{ logs: MaintenanceLog[] }>('/api/admin/maintenance'),
  createMaintenanceLog: (payload: {
    bikeId: string;
    serviceType: MaintenanceLog['serviceType'];
    notes: string;
    cost: number;
    technician: string;
    nextDueDate: string;
    status: MaintenanceLog['status'];
  }) =>
    request<{ log: MaintenanceLog }>('/api/admin/maintenance', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateMaintenanceStatus: (id: string, status: MaintenanceLog['status']) =>
    request<{ log: MaintenanceLog }>(`/api/admin/maintenance/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  getAdminIssues: () => request<{ issues: SupportIssue[] }>('/api/admin/issues'),
  updateAdminIssue: (id: string, status: SupportIssue['status']) =>
    request<{ issue: SupportIssue }>(`/api/admin/issues/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  replyToAdminIssue: (id: string, message: string) =>
    request<{ ok: boolean }>(`/api/admin/issues/${id}/replies`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    }),
  updateSupportConfig: (payload: Omit<SupportConfig, 'updatedAt'>) =>
    request<{ supportConfig: SupportConfig }>('/api/admin/support/config', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  createPromo: (payload: {
    code: string;
    discountType: 'percent' | 'flat';
    discountValue: number;
    maxDiscount: number | null;
    minSpend: number;
    active: boolean;
  }) =>
    request<{ promo: PromoCode }>('/api/admin/promos', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getAuditLogs: () => request<{ logs: AuditLog[] }>('/api/admin/audit-logs'),
  getBackups: () => request<{ backups: BackupFile[] }>('/api/admin/backups'),
  getAdminErrors: () =>
    request<{ errors: Array<{ id: string; message: string; stack: string | null; route: string | null; createdAt: string }> }>(
      '/api/admin/errors',
    ),
  createBackup: () => request<{ backup: BackupFile }>('/api/admin/backups/create', { method: 'POST' }),
  downloadBackupSnapshot: async () => {
    const token = getStoredToken();
    const res = await fetch(`${API_BASE}/api/admin/backup/export`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error('Failed to export backup');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fastgo-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  },
};
