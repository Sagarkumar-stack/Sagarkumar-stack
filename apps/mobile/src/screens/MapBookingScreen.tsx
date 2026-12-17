import { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  calculateRentalQuote,
  computeReturnIso,
  formatCurrency,
  formatDuration,
  FASTGO_WHATSAPP_URL,
  FASTGO_PICKUP_LOCATION,
  type AvailabilitySlot,
  type Bike,
  type Booking,
  type CentralPricingConfig,
  type FulfillmentType,
  type NavigationRoute,
  type PromoCode,
  type RentalPlan,
  type Station,
  type User,
} from '@fastgo/shared';
import { mobileApi } from '../api';
import { LeafletMapView } from '../components/LeafletMapView';
import { VehiclePhoto } from '../components/VehiclePhoto';

interface MapBookingScreenProps {
  user: User | null;
  bikes: Bike[];
  stations: Station[];
  promos: PromoCode[];
  bookings: Booking[];
  pricingConfig: CentralPricingConfig | null;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
  onGoToUser: () => void;
}

type FleetCategory = 'all' | 'bikes' | 'scooties' | 'premium';

export function MapBookingScreen({
  user,
  bikes,
  stations,
  promos,
  bookings,
  pricingConfig,
  onRefresh,
  onToast,
  onGoToUser,
}: MapBookingScreenProps) {
  const [category, setCategory] = useState<FleetCategory>('all');
  const [location, setLocation] = useState<string>(FASTGO_PICKUP_LOCATION.city);
  const [selectedBikeId, setSelectedBikeId] = useState<string | null>(null);
  const [rentalPlan, setRentalPlan] = useState<RentalPlan>('daily');
  const [quantity, setQuantity] = useState('1');
  const [customDuration, setCustomDuration] = useState(false);
  const [pickupDate, setPickupDate] = useState(() =>
    new Date(Date.now() + 86400000).toISOString().slice(0, 16),
  );
  const [fulfillmentType, setFulfillmentType] = useState<FulfillmentType>('hub_pickup');
  const [deliveryAddress, setDeliveryAddress] = useState<string>(FASTGO_PICKUP_LOCATION.address);
  const [promoCode, setPromoCode] = useState('');
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [slotAvailable, setSlotAvailable] = useState(true);
  const [route, setRoute] = useState<NavigationRoute | null>(null);
  const [busy, setBusy] = useState(false);

  const publicFleet = useMemo(
    () => bikes.filter((bike) => bike.category === 'motorbike' && bike.ownershipType === 'fastgo_company'),
    [bikes],
  );

  const filteredBikes = useMemo(() => {
    const query = location.trim().toLowerCase();
    const matchingStations = query
      ? new Set(
          stations
            .filter((station) => `${station.name} ${station.address}`.toLowerCase().includes(query))
            .map((station) => station.id),
        )
      : null;
    return publicFleet.filter((bike) => {
      const model = `${bike.name} ${bike.model}`.toLowerCase();
      const isScooty = /(activa|jupiter|scooty|scooter|maestro)/.test(model);
      if (category === 'scooties' && !isScooty) return false;
      if (category === 'bikes' && isScooty) return false;
      if (category === 'premium' && !/pulsar/.test(model)) return false;
      if (matchingStations && (!bike.stationId || !matchingStations.has(bike.stationId))) return false;
      return true;
    });
  }, [publicFleet, category, location, stations]);

  const selectedBike = useMemo(
    () => filteredBikes.find((b) => b.id === selectedBikeId) ?? filteredBikes[0] ?? null,
    [selectedBikeId, filteredBikes],
  );

  const qtyNum = Math.max(1, Number(quantity) || 1);
  const pickupIso = useMemo(() => {
    const selected = new Date(pickupDate);
    return Number.isNaN(selected.getTime()) ? new Date().toISOString() : selected.toISOString();
  }, [pickupDate]);
  const returnIso = useMemo(
    () => computeReturnIso(pickupIso, rentalPlan, qtyNum),
    [pickupIso, rentalPlan, qtyNum],
  );

  useEffect(() => {
    if (!selectedBike) return;
    mobileApi
      .getBikeAvailability(selectedBike.id, pickupIso, returnIso)
      .then((res) => {
        setSlots(res.slots);
        setSlotAvailable(res.slotAvailable);
      })
      .catch(() => {});
  }, [selectedBike, pickupIso, returnIso, bookings.length]);

  const isFirstBooking = useMemo(() => {
    if (!user) return true;
    return bookings.filter((b) => b.status !== 'rejected' && b.status !== 'cancelled').length === 0;
  }, [user, bookings]);

  const matchedPromo = useMemo(
    () => promos.find((p) => p.code.toUpperCase() === promoCode.trim().toUpperCase()) ?? null,
    [promos, promoCode],
  );

  const quote = useMemo(() => {
    if (!selectedBike || !pricingConfig) return null;
    return calculateRentalQuote({
      bike: selectedBike,
      rentalPlan,
      quantity: qtyNum,
      fulfillmentType,
      isFirstBooking,
      pricingConfig,
      promo: matchedPromo,
    });
  }, [selectedBike, pricingConfig, rentalPlan, qtyNum, fulfillmentType, isFirstBooking, matchedPromo]);

  const hasBookingKyc = Boolean(
    user?.kycStatus === 'verified' &&
      user.licenseNumber &&
      user.idDocumentType &&
      user.licenseExpiry &&
      new Date(`${user.licenseExpiry}T23:59:59.999Z`).getTime() > Date.now(),
  );

  async function handleBook() {
    if (!selectedBike) return;
    if (!user) {
      onToast('Sign in from Account tab first', true);
      onGoToUser();
      return;
    }
    if (!hasBookingKyc) {
      onToast('Submit your ID type and valid driving licence details, then wait for admin verification before booking.', true);
      onGoToUser();
      return;
    }
    setBusy(true);
    try {
      const res = await mobileApi.createBooking({
        bikeId: selectedBike.id,
        rentalPlan,
        quantity: qtyNum,
        pickupTime: pickupIso,
        fulfillmentType,
        deliveryAddress: fulfillmentType === 'doorstep_delivery' ? deliveryAddress : null,
        paymentMethod: 'whatsapp',
        promoCode: promoCode.trim() || null,
      });
      const message = [
        'Hi FASTGO, I submitted a booking request.',
        `Booking ID: ${res.booking.id}`,
        `Vehicle: ${selectedBike.name} (${selectedBike.code})`,
        `Pickup: ${new Date(res.booking.pickupTime).toLocaleString('en-IN')}`,
        `Total: ${formatCurrency(res.booking.totalPayable)}`,
        'Please share payment instructions and confirm the booking.',
      ].join('\n');
      const paymentUrl = `${FASTGO_WHATSAPP_URL.split('?')[0]}?text=${encodeURIComponent(message)}`;
      onToast(`Request ${res.booking.id} created. Opening WhatsApp to arrange manual payment.`);
      try {
        await onRefresh();
      } catch (error) {
        onToast(
          error instanceof Error
            ? `Booking created, but the booking list could not refresh: ${error.message}`
            : 'Booking created, but the booking list could not refresh.',
          true,
        );
      }
      try {
        await Linking.openURL(paymentUrl);
      } catch (error) {
        onToast(
          error instanceof Error
            ? `Booking created, but WhatsApp could not be opened: ${error.message}`
            : 'Booking created, but WhatsApp could not be opened.',
          true,
        );
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Booking failed', true);
    } finally {
      setBusy(false);
    }
  }

  async function handleNavigate() {
    if (!selectedBike) return;
    setBusy(true);
    try {
      const r = await mobileApi.getRoute({
        fromLat: FASTGO_PICKUP_LOCATION.lat,
        fromLng: FASTGO_PICKUP_LOCATION.lng,
        toLat: selectedBike.lat,
        toLng: selectedBike.lng,
        profile: selectedBike.category === 'motorbike' ? 'driving' : 'cycling',
      });
      setRoute(r);
      onToast(`Route: ${(r.distanceMeters / 1000).toFixed(2)} km · ${formatDuration(r.durationSeconds)}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Route error', true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <View style={styles.searchCard}>
        <View style={styles.locationField}>
          <Ionicons name="location" size={20} color="#071A39" />
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Pickup location</Text>
            <TextInput
              style={styles.locationInput}
              placeholder="Search city or PIN code"
              placeholderTextColor="#64748B"
              value={location}
              onChangeText={setLocation}
            />
          </View>
          <Ionicons name="chevron-down" size={18} color="#64748B" />
        </View>
        <View style={styles.dateRow}>
          <View style={styles.dateCell}>
            <Ionicons name="calendar-outline" size={19} color="#071A39" />
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Pickup date & time</Text>
              <TextInput
                style={styles.dateInput}
                value={pickupDate}
                onChangeText={setPickupDate}
                accessibilityLabel="Pickup date and time"
              />
            </View>
          </View>
          <View style={styles.dateDivider} />
          <View style={styles.dateCell}>
            <Ionicons name="calendar-outline" size={19} color="#071A39" />
            <View>
              <Text style={styles.label}>Return</Text>
              <Text style={styles.dateValue}>
                {new Date(returnIso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
              </Text>
            </View>
          </View>
        </View>
        <Pressable
          style={styles.searchButton}
          onPress={() => {
            if (filteredBikes[0]) setSelectedBikeId(filteredBikes[0].id);
          }}
        >
          <Ionicons name="search" size={20} color="#101B33" />
          <Text style={styles.searchButtonText}>Search Bikes</Text>
        </Pressable>
      </View>

      <View style={styles.promoHero}>
        <View style={styles.promoCopy}>
          <Text style={styles.promoEyebrow}>FASTGO · SEMILIGUDA</Text>
          <Text style={styles.promoTitle}>Ride More.{'\n'}Explore Koraput.</Text>
          <Text style={styles.promoOffer}>
            {isFirstBooking
              ? `First booking · ${pricingConfig?.firstBookingDiscountPct ?? 20}% off`
              : `Returning rider · ${pricingConfig?.regularBookingDiscountPct ?? 10}% off`}
          </Text>
          <Text style={styles.promoNote}>Clear prices. Local support.</Text>
        </View>
        {selectedBike && (
          <VehiclePhoto
            style={styles.promoImage}
            bike={selectedBike}
          />
        )}
      </View>

      <View style={styles.sectionHeading}>
        <Text style={styles.sectionTitle}>Popular Categories</Text>
        <Pressable onPress={() => setCategory('all')}>
          <Text style={styles.seeAll}>See all  ›</Text>
        </Pressable>
      </View>
      <View style={styles.categoryGrid}>
        {([
          ['all', 'All rides', 'bicycle-outline'],
          ['bikes', 'Bikes', 'bicycle'],
          ['scooties', 'Scooties', 'speedometer-outline'],
          ['premium', 'Premium', 'star-outline'],
        ] as const).map(([cat, label, icon]) => (
          <Pressable
            key={cat}
            style={[styles.categoryCard, category === cat && styles.categoryCardActive]}
            onPress={() => setCategory(cat)}
          >
            <Ionicons name={icon} size={25} color="#071A39" />
            <Text style={styles.categoryLabel}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.sectionHeading}>
        <Text style={styles.sectionTitle}>Popular Vehicles</Text>
        <Text style={styles.seeAll}>{filteredBikes.length} available</Text>
      </View>
      <View style={styles.vehicleGrid}>
        {filteredBikes.map((bike) => (
          <Pressable
            style={[styles.vehicleTile, selectedBike?.id === bike.id && styles.vehicleTileSelected]}
            key={bike.id}
            onPress={() => setSelectedBikeId(bike.id)}
          >
            <VehiclePhoto
              style={styles.vehicleTileImage}
              bike={bike}
            />
            <View style={styles.vehicleTileTitleRow}>
              <Text style={styles.vehicleTileName} numberOfLines={1}>{bike.name}</Text>
              <Text style={styles.rating}>★ {bike.rating.toFixed(1)}</Text>
            </View>
            <View style={styles.vehicleTileBottom}>
              <Text style={styles.vehicleTilePrice}>
                {formatCurrency(bike.pricePerDay)}<Text style={styles.perDay}> /day</Text>
              </Text>
              <View style={styles.addButton}>
                <Ionicons name="add" size={19} color="#FFFFFF" />
              </View>
            </View>
          </Pressable>
        ))}
      </View>

      {filteredBikes.length === 0 && (
        <View style={styles.card}>
          <Text style={styles.title}>No vehicles match this search</Text>
          <Text style={styles.sub}>Try another category or location.</Text>
        </View>
      )}

      {selectedBike && (
        <View style={styles.card}>
          <VehiclePhoto
            style={styles.vehicleImage}
            bike={selectedBike}
          />
          <Text style={styles.title}>{selectedBike.name}</Text>
          <Text style={styles.sub}>
            {selectedBike.code} · {selectedBike.brand} · {selectedBike.ownershipType === 'partner'
              ? `Verified partner${selectedBike.partnerName ? ` · ${selectedBike.partnerName}` : ''}`
              : 'FASTGO Company Bike'}
          </Text>
          <Text style={styles.sub}>Refundable deposit: {formatCurrency(selectedBike.depositRequired)}</Text>
          <Text style={[styles.sub, { color: slotAvailable ? '#101B33' : '#b91c1c', fontWeight: '700' }]}>
            {slotAvailable ? 'Calendar Dates Available' : 'Date Conflict — Choose Other Dates'}
          </Text>

          <View style={[styles.row, { marginTop: 6 }]}>
            {([
              ...(pricingConfig?.availableHourlyDurations ?? [1, 2, 3]).map(
                (duration) =>
                  ['hourly', duration, `${duration} ${duration === 1 ? 'hour' : 'hours'}`] as const,
              ),
              ['daily', 1, '1 day'] as const,
              ['daily', 2, '2 days'] as const,
              ['daily', 3, '3 days'] as const,
              ['daily', 5, '5 days'] as const,
              ['daily', 7, '7 days'] as const,
            ]).map(([plan, duration, label]) => (
              <Pressable
                key={label}
                style={[styles.chip, !customDuration && rentalPlan === plan && qtyNum === duration && styles.chipActive]}
                onPress={() => {
                  setRentalPlan(plan);
                  setQuantity(String(duration));
                  setCustomDuration(false);
                }}
              >
                <Text style={[styles.chipText, !customDuration && rentalPlan === plan && qtyNum === duration && styles.chipTextActive]}>
                  {label}
                </Text>
              </Pressable>
            ))}
            <Pressable
              style={[styles.chip, customDuration && styles.chipActive]}
              onPress={() => {
                if (rentalPlan === 'hourly') {
                  setRentalPlan('daily');
                  setQuantity('1');
                }
                setCustomDuration(true);
              }}
            >
              <Text style={[styles.chipText, customDuration && styles.chipTextActive]}>Custom</Text>
            </Pressable>
          </View>

          {customDuration && (
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Unit</Text>
                <View style={styles.row}>
                  {(['daily', 'weekly', 'monthly'] as const).map((plan) => (
                    <Pressable key={plan} style={[styles.chip, rentalPlan === plan && styles.chipActive]} onPress={() => setRentalPlan(plan)}>
                      <Text style={[styles.chipText, rentalPlan === plan && styles.chipTextActive]}>{plan}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Duration</Text>
                <TextInput style={styles.input} keyboardType="numeric" value={quantity} onChangeText={setQuantity} />
              </View>
            </View>
          )}

          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Pickup date & time</Text>
              <TextInput
                style={styles.input}
                value={pickupDate}
                onChangeText={setPickupDate}
              />
            </View>
          </View>
          <Text style={styles.sub}>Return: {new Date(returnIso).toLocaleString()}</Text>

          {slots.length > 0 && (
            <Text style={styles.sub}>
              Existing reservations on calendar: {slots.length}
            </Text>
          )}

          <View style={styles.row}>
            {(['hub_pickup', 'doorstep_delivery'] as const).map((ft) => (
              <Pressable
                key={ft}
                style={[styles.chip, fulfillmentType === ft && styles.chipActive]}
                onPress={() => setFulfillmentType(ft)}
              >
                <Text style={[styles.chipText, fulfillmentType === ft && styles.chipTextActive]}>
                  {ft === 'hub_pickup'
                    ? 'Semiliguda Bus Stand - Sagar Hotel (Free)'
                    : `Doorstep (+${formatCurrency(pricingConfig?.doorstepDeliveryFee ?? 8)})`}
                </Text>
              </Pressable>
            ))}
          </View>

          {fulfillmentType === 'doorstep_delivery' && (
            <TextInput
              style={styles.input}
              placeholder="Delivery & pickup address"
              placeholderTextColor="#64748b"
              value={deliveryAddress}
              onChangeText={setDeliveryAddress}
            />
          )}

          <TextInput
            style={styles.input}
            placeholder="Promo code (SEMILIGUDA15)"
            placeholderTextColor="#64748b"
            value={promoCode}
            onChangeText={setPromoCode}
          />

          {quote && (
            <View style={styles.quoteBox}>
              <Text style={styles.sub}>
                Base: {formatCurrency(quote.baseFare)} · {quote.offerLabel}: -
                {formatCurrency(quote.discountAmount)}
              </Text>
              <Text style={styles.sub}>
                Delivery: {formatCurrency(quote.deliveryFee)} · Tax: {formatCurrency(quote.taxAmount)} ·
                Refundable Deposit: {formatCurrency(quote.depositAmount)}
              </Text>
              <Text style={styles.sub}>
                Late return: {formatCurrency(pricingConfig?.lateReturnFeePerHour ?? 0)} per hour after return time (not included).
              </Text>
              <Text style={styles.price}>Total Payable: {formatCurrency(quote.totalPayable)}</Text>
            </View>
          )}

          {user && !hasBookingKyc && (
            <Text style={styles.sub}>
              Verified ID and a valid driving licence are required before booking. Submit both in the Account tab.
            </Text>
          )}

          <View style={[styles.row, { marginTop: 8 }]}>
            <Pressable
              style={[styles.btnPrimary, { flex: 1 }]}
              disabled={busy || !slotAvailable || selectedBike.status === 'maintenance'}
              onPress={handleBook}
            >
              <Text style={styles.btnPrimaryText}>
                {selectedBike.status === 'maintenance' ? 'Unavailable' : 'Request booking'}
              </Text>
            </Pressable>
            <Pressable style={styles.btnSecondary} onPress={handleNavigate}>
              <Text style={styles.btnText}>Pickup route</Text>
            </Pressable>
          </View>
        </View>
      )}

      {route && (
        <View style={styles.card}>
          <Text style={styles.title}>
            Pickup directions ({(route.distanceMeters / 1000).toFixed(2)} km ·{' '}
            {formatDuration(route.durationSeconds)})
          </Text>
          {route.steps.slice(0, 5).map((s, idx) => (
            <Text key={idx} style={styles.sub}>
              • {s.instruction}
            </Text>
          ))}
        </View>
      )}
      <View style={styles.mapSection}>
        <Text style={styles.sectionTitle}>Find your pickup point</Text>
        <Text style={styles.sub}>{FASTGO_PICKUP_LOCATION.name} · PIN {FASTGO_PICKUP_LOCATION.pinCode}</Text>
        <LeafletMapView
          bikes={filteredBikes}
          stations={stations}
          route={route}
          selectedBikeId={selectedBike?.id ?? null}
          onSelectBike={setSelectedBikeId}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: '#F3F6FA' },
  content: { padding: 14, gap: 13, paddingBottom: 32 },
  searchCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 12,
    gap: 10,
    borderWidth: 1,
    borderColor: '#E1E6EF',
    shadowColor: '#071A39',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 2,
  },
  locationField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E1E6EF',
    borderRadius: 14,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  locationInput: { color: '#101B33', fontWeight: '700', paddingVertical: 2 },
  dateRow: {
    minHeight: 66,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E1E6EF',
    borderRadius: 14,
    paddingHorizontal: 10,
  },
  dateCell: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7 },
  dateDivider: { width: 1, height: 38, backgroundColor: '#D8E0EB', marginHorizontal: 7 },
  dateInput: { color: '#101B33', fontSize: 11, fontWeight: '700', paddingVertical: 2 },
  dateValue: { color: '#101B33', fontSize: 13, fontWeight: '800', paddingVertical: 2 },
  searchButton: {
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: '#FFC928',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  searchButtonText: { color: '#101B33', fontWeight: '900', fontSize: 17 },
  promoHero: {
    minHeight: 170,
    borderRadius: 20,
    padding: 17,
    overflow: 'hidden',
    backgroundColor: '#071A39',
    flexDirection: 'row',
    alignItems: 'center',
  },
  promoCopy: { flex: 1, zIndex: 1 },
  promoEyebrow: { color: '#FFC928', fontSize: 9, letterSpacing: 1, fontWeight: '900' },
  promoTitle: { color: '#FFFFFF', fontSize: 22, lineHeight: 25, fontStyle: 'italic', fontWeight: '900', marginTop: 7 },
  promoOffer: { color: '#FFC928', fontSize: 12, fontWeight: '800', marginTop: 8 },
  promoNote: { color: '#D7DFEB', fontSize: 10, marginTop: 4 },
  promoImage: { position: 'absolute', right: -14, bottom: 1, width: '59%', height: 142, resizeMode: 'contain' },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 3 },
  sectionTitle: { color: '#101B33', fontWeight: '900', fontSize: 18 },
  seeAll: { color: '#101B33', fontSize: 12, fontWeight: '800' },
  categoryGrid: { flexDirection: 'row', justifyContent: 'space-between', gap: 7 },
  categoryCard: {
    flex: 1,
    minHeight: 78,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    padding: 7,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E1E6EF',
    backgroundColor: '#FFFFFF',
  },
  categoryCardActive: { borderColor: '#FFC928', backgroundColor: '#FFF9E5' },
  categoryLabel: { color: '#101B33', fontSize: 10, fontWeight: '800', textAlign: 'center' },
  vehicleGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 },
  vehicleTile: {
    width: '48.5%',
    minHeight: 182,
    padding: 9,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E1E6EF',
    backgroundColor: '#FFFFFF',
  },
  vehicleTileSelected: { borderColor: '#FFC928', borderWidth: 2 },
  vehicleTileImage: { width: '100%', height: 103, borderRadius: 10, backgroundColor: '#F3F6FA' },
  vehicleTileTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4, marginTop: 5 },
  vehicleTileName: { flex: 1, color: '#101B33', fontSize: 11, fontWeight: '800' },
  rating: { color: '#101B33', backgroundColor: '#FFF4C2', paddingHorizontal: 5, paddingVertical: 3, borderRadius: 99, fontSize: 9, fontWeight: '900' },
  vehicleTileBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 5 },
  vehicleTilePrice: { color: '#101B33', fontWeight: '900', fontSize: 14 },
  perDay: { color: '#64748B', fontSize: 10, fontWeight: '600' },
  addButton: { width: 28, height: 28, borderRadius: 99, backgroundColor: '#071A39', alignItems: 'center', justifyContent: 'center' },
  mapSection: { gap: 7, marginTop: 4 },
  banner: {
    backgroundColor: '#FFF8DB',
    borderColor: '#FFC928',
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
  },
  bannerTitle: { color: '#101B33', fontWeight: '800', fontSize: 14 },
  bannerSub: { color: '#64748B', fontSize: 12, marginTop: 2 },
  card: {
    backgroundColor: '#FFFFFF',
    borderColor: '#D8E0EB',
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 8,
  },
  vehicleImage: { width: '100%', height: 190, borderRadius: 10, backgroundColor: '#F3F6FA' },
  quoteBox: {
    backgroundColor: '#F3F6FA',
    borderColor: '#D8E0EB',
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 3,
  },
  label: { color: '#64748B', fontSize: 10, marginBottom: 2 },
  title: { color: '#101B33', fontWeight: '800', fontSize: 16 },
  sub: { color: '#64748B', fontSize: 13 },
  price: { color: '#101B33', fontWeight: '800', fontSize: 17, marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  input: {
    backgroundColor: '#FFFFFF',
    borderColor: '#D8E0EB',
    borderWidth: 1,
    borderRadius: 10,
    color: '#101B33',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: '#D8E0EB',
    backgroundColor: '#FFFFFF',
  },
  chipActive: { backgroundColor: '#FFC928', borderColor: '#FFC928' },
  chipText: { color: '#101B33', fontSize: 12, fontWeight: '700' },
  chipTextActive: { color: '#101B33' },
  btnPrimary: {
    backgroundColor: '#FFC928',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
  },
  btnPrimaryText: { color: '#101B33', fontWeight: '800', fontSize: 14 },
  btnSecondary: {
    backgroundColor: '#FFFFFF',
    borderColor: '#D8E0EB',
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 10,
  },
  btnText: { color: '#101B33', fontWeight: '700', fontSize: 13 },
});
