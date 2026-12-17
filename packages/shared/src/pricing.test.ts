import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateRentalQuote,
  calculateDynamicHourlyRate,
  computeReturnIso,
  formatCurrency,
  getDefaultHourlyPrices,
  haversineDistanceKm,
} from './pricing.ts';
import type { CentralPricingConfig } from './types.ts';

const sampleMotorbike = {
  pricePerHour: 18,
  pricePerTwoHours: 36,
  pricePerThreeHours: 54,
  pricePerDay: 65,
  pricePerWeek: 360,
  pricePerMonth: 1200,
  depositRequired: 75,
};

const defaultConfig: CentralPricingConfig = {
  baseDailyRate: 1000,
  firstBookingDiscountPct: 20,
  regularBookingDiscountPct: 10,
  firstBookingOfferActive: true,
  regularBookingOfferActive: true,
  availableHourlyDurations: [1, 2, 3],
  doorstepDeliveryFee: 8,
  taxPct: 5,
  updatedAt: '2026-11-29T00:00:00.000Z',
};

test('calculateRentalQuote applies automatic 20% first booking offer + doorstep fee + deposit', () => {
  const res = calculateRentalQuote({
    bike: sampleMotorbike,
    rentalPlan: 'daily',
    quantity: 2,
    fulfillmentType: 'doorstep_delivery',
    isFirstBooking: true,
    pricingConfig: defaultConfig,
  });
  assert.equal(res.baseFare, 130);
  assert.equal(res.offerType, 'first_booking');
  assert.equal(res.discountAmount, 26);
  assert.equal(res.deliveryFee, 8);
  assert.equal(res.taxAmount, 5.6);
  assert.equal(res.depositAmount, 75);
  assert.equal(res.totalPayable, 192.6);
});

test('calculateRentalQuote applies automatic 10% regular booking offer for weekly/monthly plans', () => {
  const res = calculateRentalQuote({
    bike: sampleMotorbike,
    rentalPlan: 'weekly',
    quantity: 1,
    fulfillmentType: 'hub_pickup',
    isFirstBooking: false,
    pricingConfig: defaultConfig,
  });
  assert.equal(res.baseFare, 360);
  assert.equal(res.offerType, 'regular_booking');
  assert.equal(res.discountAmount, 36);
  assert.equal(res.deliveryFee, 0);
  assert.equal(res.taxAmount, 16.2);
  assert.equal(res.totalPayable, 415.2);
});

test('hourly quotes use the configured price for 1, 2, or 3 hours', () => {
  const bike = {
    ...sampleMotorbike,
    pricePerHour: 150,
    pricePerTwoHours: 250,
    pricePerThreeHours: 350,
  };
  for (const [quantity, expected] of [[1, 150], [2, 250], [3, 350]] as const) {
    const quote = calculateRentalQuote({
      bike,
      rentalPlan: 'hourly',
      quantity,
      fulfillmentType: 'hub_pickup',
      isFirstBooking: false,
      pricingConfig: { ...defaultConfig, regularBookingOfferActive: false },
    });
    assert.equal(quote.baseFare, expected);
  }
});

test('default hourly pricing uses the suggested vehicle model tiers', () => {
  assert.deepEqual(getDefaultHourlyPrices('Scooty Zest', 'TVS', 'Zest', 20), {
    pricePerHour: 150,
    pricePerTwoHours: 250,
    pricePerThreeHours: 350,
  });
  assert.deepEqual(getDefaultHourlyPrices('Vespa Elettrica', 'Vespa', 'Elettrica', 16), {
    pricePerHour: 150,
    pricePerTwoHours: 250,
    pricePerThreeHours: 350,
  });
  assert.deepEqual(getDefaultHourlyPrices('Splendor Plus', 'Hero', 'Splendor Plus', 180), {
    pricePerHour: 180,
    pricePerTwoHours: 300,
    pricePerThreeHours: 400,
  });
  assert.deepEqual(getDefaultHourlyPrices('Pulsar N160', 'Bajaj', 'N160', 20), {
    pricePerHour: 220,
    pricePerTwoHours: 380,
    pricePerThreeHours: 520,
  });
});

test('dynamic hourly rate is derived from the 1000 rupee daily base', () => {
  assert.equal(calculateDynamicHourlyRate(1000, 1), 41.67);
  assert.equal(calculateDynamicHourlyRate(1000, 2), 83.33);
  assert.equal(calculateDynamicHourlyRate(1000, 3), 125);
});

test('computeReturnIso advances properly for monthly rental', () => {
  const start = '2026-12-01T10:00:00.000Z';
  const ret = computeReturnIso(start, 'monthly', 1);
  assert.equal(ret, '2026-12-31T10:00:00.000Z');
});

test('haversineDistanceKm calculates realistic distance', () => {
  const km = haversineDistanceKm(37.7749, -122.4194, 37.7849, -122.4094);
  assert.ok(km > 1.2 && km < 1.6);
});

test('formatCurrency displays Indian rupees', () => {
  assert.match(formatCurrency(1234.5), /₹/);
});
