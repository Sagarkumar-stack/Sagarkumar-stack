import { Platform } from 'react-native';
import type {
  AvailabilitySlot,
  Bike,
  Booking,
  CentralPricingConfig,
  FulfillmentType,
  NavigationRoute,
  NotificationItem,
  PromoCode,
  RentalPlan,
  Station,
  SupportConfig,
  SupportIssue,
  User,
  VehicleImage,
} from '@fastgo/shared';

const DEFAULT_API =
  Platform.OS === 'android' ? 'http://10.0.2.2:4000' : 'http://localhost:4000';

export const MOBILE_API_BASE =
  process.env.EXPO_PUBLIC_API_URL || DEFAULT_API;

let memoryToken: string | null = null;

export function setMobileToken(token: string | null) {
  memoryToken = token;
}

export function getMobileToken() {
  return memoryToken;
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string> | undefined),
  };
  if (init.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }

  const res = await fetch(`${MOBILE_API_BASE}${path}`, { ...init, headers });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `API error (${res.status})`);
  }
  return data;
}

export const mobileApi = {
  login: (email: string, password: string) =>
    req<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  register: (payload: { name: string; email: string; phone: string; password: string }) =>
    req<{ needsEmailVerification: boolean; email: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  verifyEmail: (token: string) =>
    req<{ message: string }>('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }),
  resendVerification: (email: string) =>
    req<{ message: string }>('/api/auth/verify-email/resend', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  requestPasswordReset: (email: string) =>
    req<{ message: string }>('/api/auth/password-reset', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  resetPassword: (token: string, password: string) =>
    req<{ message: string }>('/api/auth/password-reset/confirm', {
      method: 'POST',
      body: JSON.stringify({ token, password }),
    }),
  logout: () => req<{ message: string }>('/api/auth/logout', { method: 'POST' }),
  me: () => req<{ user: User }>('/api/auth/me'),
  deleteAccount: () => req<{ message: string }>('/api/user/account', { method: 'DELETE' }),
  getPricingConfig: () => req<{ pricingConfig: CentralPricingConfig }>('/api/pricing-config'),
  getStations: () => req<{ stations: Station[] }>('/api/stations'),
  getBikes: () => req<{ bikes: Bike[] }>('/api/bikes'),
  getVehicleImages: () => req<{ images: VehicleImage[] }>('/api/vehicle-images'),
  getBikeAvailability: (bikeId: string, pickupTime?: string, returnTime?: string) => {
    const qs = new URLSearchParams();
    if (pickupTime) qs.set('pickupTime', pickupTime);
    if (returnTime) qs.set('returnTime', returnTime);
    const q = qs.toString() ? `?${qs.toString()}` : '';
    return req<{ slots: AvailabilitySlot[]; slotAvailable: boolean; bikeStatus: string }>(
      `/api/bikes/${bikeId}/availability${q}`,
    );
  },
  getPromos: () => req<{ promos: PromoCode[] }>('/api/promos'),
  getSupportConfig: () => req<{ supportConfig: SupportConfig }>('/api/support/config'),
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
    return req<NavigationRoute>(`/api/navigation/route?${qs.toString()}`);
  },
  getMyBookings: () => req<{ bookings: Booking[] }>('/api/bookings'),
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
    req<{ booking: Booking; user: User }>('/api/bookings', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  cancelBooking: (id: string) =>
    req<{ booking: Booking }>(`/api/bookings/${id}/cancel`, { method: 'POST' }),
  submitKyc: (payload: {
    licenseNumber: string;
    licenseExpiry: string;
    idDocumentType: 'Driver License' | 'Passport' | 'National ID';
  }) =>
    req<{ user: User }>('/api/user/kyc', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getNotifications: () => req<{ notifications: NotificationItem[] }>('/api/notifications'),
  markAllNotificationsRead: () => req<{ ok: boolean }>('/api/notifications/read-all', { method: 'POST' }),
  getMyIssues: () => req<{ issues: SupportIssue[] }>('/api/user/issues'),
  createIssue: (payload: {
    bikeId?: string | null;
    bookingId?: string | null;
    category: SupportIssue['category'];
    subject: string;
    description: string;
    attachmentData?: string | null;
  }) =>
    req<{ issue: SupportIssue }>('/api/user/issues', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  replyToIssue: (id: string, message: string) =>
    req<{ ok: boolean }>(`/api/user/issues/${id}/messages`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    }),
};
