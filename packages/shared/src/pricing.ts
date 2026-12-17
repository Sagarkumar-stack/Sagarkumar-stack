import type {
  Bike,
  CentralPricingConfig,
  FulfillmentType,
  PromoCode,
  RentalPlan,
} from './types.js';

export interface RentalQuoteInput {
  bike: Pick<
    Bike,
    | 'pricePerHour'
    | 'pricePerTwoHours'
    | 'pricePerThreeHours'
    | 'pricePerDay'
    | 'pricePerWeek'
    | 'pricePerMonth'
    | 'depositRequired'
  >;
  rentalPlan: RentalPlan;
  quantity: number;
  fulfillmentType: FulfillmentType;
  isFirstBooking: boolean;
  pricingConfig: CentralPricingConfig;
  promo?: PromoCode | null;
}

export interface RentalQuoteBreakdown {
  baseFare: number;
  offerType: 'first_booking' | 'regular_booking' | 'promo' | 'none';
  offerLabel: string;
  discountAmount: number;
  deliveryFee: number;
  taxAmount: number;
  depositAmount: number;
  totalPayable: number;
}

export function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

export function calculateDynamicHourlyRate(baseDailyRate: number, hours: number): number {
  const safeBase = Math.max(1, roundCurrency(baseDailyRate));
  const safeHours = Math.max(1, Math.min(24, Math.floor(hours)));
  return roundCurrency((safeBase / 24) * safeHours);
}

export function getDefaultHourlyPrices(
  name: string,
  brand: string,
  model: string,
  pricePerHour: number,
): Pick<Bike, 'pricePerHour' | 'pricePerTwoHours' | 'pricePerThreeHours'> {
  const description = `${brand} ${name} ${model}`.toLowerCase();
  if (/maestro|scooty|scooter|activa|jupiter|vespa|nmax|pcx/.test(description)) {
    return { pricePerHour: 150, pricePerTwoHours: 250, pricePerThreeHours: 350 };
  }
  if (/splendor|glamour/.test(description)) {
    return { pricePerHour: 180, pricePerTwoHours: 300, pricePerThreeHours: 400 };
  }
  if (/pulsar/.test(description)) {
    return { pricePerHour: 220, pricePerTwoHours: 380, pricePerThreeHours: 520 };
  }
  return {
    pricePerHour,
    pricePerTwoHours: roundCurrency(pricePerHour * 2),
    pricePerThreeHours: roundCurrency(pricePerHour * 3),
  };
}

export function computeReturnIso(
  pickupIso: string,
  rentalPlan: RentalPlan,
  quantity: number,
): string {
  const start = new Date(pickupIso);
  const q = Math.max(1, Math.floor(quantity));
  const msMap: Record<RentalPlan, number> = {
    hourly: 60 * 60 * 1000,
    daily: 24 * 60 * 60 * 1000,
    weekly: 7 * 24 * 60 * 60 * 1000,
    monthly: 30 * 24 * 60 * 60 * 1000,
  };
  return new Date(start.getTime() + q * msMap[rentalPlan]).toISOString();
}

export function calculateRentalQuote(input: RentalQuoteInput): RentalQuoteBreakdown {
  const qty = Math.max(1, Math.floor(input.quantity));
  const rateMap: Record<RentalPlan, number> = {
    hourly:
      qty === 2
        ? input.bike.pricePerTwoHours
        : qty === 3
          ? input.bike.pricePerThreeHours
          : input.bike.pricePerHour,
    daily: input.bike.pricePerDay,
    weekly: input.bike.pricePerWeek,
    monthly: input.bike.pricePerMonth,
  };

  const baseFare = roundCurrency(
    input.rentalPlan === 'hourly' ? rateMap.hourly : qty * rateMap[input.rentalPlan],
  );

  let autoPct = 0;
  let autoType: 'first_booking' | 'regular_booking' | 'none' = 'none';
  let autoLabel = 'Standard Rate';

  if (input.isFirstBooking && input.pricingConfig.firstBookingOfferActive) {
    autoPct = input.pricingConfig.firstBookingDiscountPct;
    autoType = 'first_booking';
    autoLabel = `First Booking Offer (${autoPct}% OFF)`;
  } else if (!input.isFirstBooking && input.pricingConfig.regularBookingOfferActive) {
    autoPct = input.pricingConfig.regularBookingDiscountPct;
    autoType = 'regular_booking';
    autoLabel = `Regular Rider Offer (${autoPct}% OFF)`;
  }

  let discountAmount = roundCurrency((baseFare * autoPct) / 100);
  let offerType: RentalQuoteBreakdown['offerType'] = autoType;
  let offerLabel = autoLabel;

  const promo = input.promo;
  if (promo && promo.active && baseFare >= promo.minSpend) {
    let promoDisc =
      promo.discountType === 'percent'
        ? (baseFare * promo.discountValue) / 100
        : promo.discountValue;
    if (promo.discountType === 'percent' && promo.maxDiscount !== null) {
      promoDisc = Math.min(promoDisc, promo.maxDiscount);
    }
    promoDisc = Math.min(baseFare, roundCurrency(promoDisc));
    if (promoDisc > discountAmount) {
      discountAmount = promoDisc;
      offerType = 'promo';
      offerLabel = `Promo ${promo.code}`;
    }
  }

  discountAmount = Math.min(baseFare, discountAmount);
  const discountedRental = roundCurrency(Math.max(0, baseFare - discountAmount));
  const deliveryFee =
    input.fulfillmentType === 'doorstep_delivery'
      ? roundCurrency(input.pricingConfig.doorstepDeliveryFee)
      : 0;
  const taxAmount = roundCurrency(
    ((discountedRental + deliveryFee) * input.pricingConfig.taxPct) / 100,
  );
  const depositAmount = roundCurrency(input.bike.depositRequired);
  const totalPayable = roundCurrency(
    discountedRental + deliveryFee + taxAmount + depositAmount,
  );

  return {
    baseFare,
    offerType,
    offerLabel,
    discountAmount,
    deliveryFee,
    taxAmount,
    depositAmount,
    totalPayable,
  };
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatDuration(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}
