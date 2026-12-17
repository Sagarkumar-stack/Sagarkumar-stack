import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Battery,
  Bike as BikeIcon,
  Building2,
  Calendar,
  CheckCircle2,
  Compass,
  ArrowRight,
  Landmark,
  MapPin,
  MessageCircle,
  Mountain,
  Navigation,
  Phone,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  TreePine,
  Truck,
  Waves,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
  FASTGO_BOOKING_PHONE_DISPLAY,
  FASTGO_PICKUP_LOCATION,
  FASTGO_WHATSAPP_URL,
  calculateRentalQuote,
  calculateDynamicHourlyRate,
  computeReturnIso,
  formatCurrency,
  formatDuration,
  getDefaultVehicleImage,
  type AvailabilitySlot,
  type Bike,
  type Booking,
  type CentralPricingConfig,
  type CustomerReview,
  type FulfillmentType,
  type NavigationRoute,
  type PromoCode,
  type RentalPlan,
  type Station,
  type SupportConfig,
  type User,
} from '@fastgo/shared';
import { api } from '../api';

interface MapExplorerProps {
  user: User | null;
  bikes: Bike[];
  stations: Station[];
  promos: PromoCode[];
  bookings: Booking[];
  reviews: CustomerReview[];
  pricingConfig: CentralPricingConfig | null;
  supportConfig: SupportConfig | null;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
  onGoToUserPanel: () => void;
  onGoToSupport: () => void;
}

const DEFAULT_USER_POS: [number, number] = [
  FASTGO_PICKUP_LOCATION.lat,
  FASTGO_PICKUP_LOCATION.lng,
];

const travelPlaces: Array<{
  name: string;
  area: string;
  description: string;
  mapQuery: string;
  icon: LucideIcon;
}> = [
  {
    name: 'Deomali Peak',
    area: 'Pottangi · Koraput',
    description: 'Odisha’s highest peak, with sweeping hill and valley views.',
    mapQuery: 'Deomali Peak, Koraput, Odisha',
    icon: Mountain,
  },
  {
    name: 'Duduma Waterfall',
    area: 'Machkund · Koraput',
    description: 'A spectacular waterfall on the Machkund River; seasonal flow varies.',
    mapQuery: 'Duduma Waterfall, Koraput, Odisha',
    icon: Waves,
  },
  {
    name: 'Gupteswar Cave Temple',
    area: 'Ramagiri · Jeypore side',
    description: 'A revered cave shrine set among forested hills.',
    mapQuery: 'Gupteswar Cave Temple, Koraput, Odisha',
    icon: Landmark,
  },
  {
    name: 'Kolab Reservoir',
    area: 'Koraput',
    description: 'A scenic reservoir framed by the Eastern Ghats.',
    mapQuery: 'Kolab Reservoir, Koraput, Odisha',
    icon: Waves,
  },
  {
    name: 'Sabara Srikhetra',
    area: 'Koraput town',
    description: 'Koraput’s well-known Jagannath temple and cultural landmark.',
    mapQuery: 'Sabara Srikhetra, Koraput, Odisha',
    icon: Landmark,
  },
  {
    name: 'Tribal Museum',
    area: 'Koraput town',
    description: 'Discover the region’s tribal heritage, crafts, and traditions.',
    mapQuery: 'Tribal Museum, Koraput, Odisha',
    icon: Building2,
  },
  {
    name: 'Bagra Waterfall',
    area: 'Koraput district',
    description: 'A peaceful waterfall stop surrounded by green countryside.',
    mapQuery: 'Bagra Waterfall, Koraput, Odisha',
    icon: Waves,
  },
  {
    name: 'Rani Duduma Waterfall',
    area: 'Jeypore side',
    description: 'A local waterfall escape; check seasonal road access before travelling.',
    mapQuery: 'Rani Duduma Waterfall, Jeypore, Odisha',
    icon: TreePine,
  },
  {
    name: 'Nandapur Batrisa Simhasana',
    area: 'Nandapur · Koraput',
    description: 'A historic heritage site in the former Nandapur region.',
    mapQuery: 'Batrisa Simhasana, Nandapur, Odisha',
    icon: Landmark,
  },
  {
    name: 'Subai Jain Temples',
    area: 'Subai · Koraput',
    description: 'A historic Jain temple complex and an important local heritage stop.',
    mapQuery: 'Subai Jain Temple, Koraput, Odisha',
    icon: Landmark,
  },
  {
    name: 'Jagannath Sagar',
    area: 'Jeypore',
    description: 'A lakeside pause within Jeypore town.',
    mapQuery: 'Jagannath Sagar, Jeypore, Odisha',
    icon: Waves,
  },
  {
    name: 'Onukudelli Market',
    area: 'Onukudelli · Koraput district',
    description: 'A remote weekly market; confirm the market day and road conditions locally.',
    mapQuery: 'Onukudelli Market, Koraput, Odisha',
    icon: Building2,
  },
];

function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function MapExplorer({
  user,
  bikes,
  stations,
  promos,
  bookings,
  reviews,
  pricingConfig,
  supportConfig,
  onRefresh,
  onNotify,
  onGoToUserPanel,
  onGoToSupport,
}: MapExplorerProps) {
  const mapDivRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);

  const [search, setSearch] = useState('');
  const [selectedBikeId, setSelectedBikeId] = useState<string | null>(null);
  const [reviewBookingId, setReviewBookingId] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const supportPhone = supportConfig?.phone ?? FASTGO_BOOKING_PHONE_DISPLAY;
  const supportTel = supportPhone.replace(/[^\d+]/g, '');
  const supportWhatsApp = supportConfig?.whatsappUrl ?? FASTGO_WHATSAPP_URL;

  // V1 Rental & Advance Calendar state
  const [rentalPlan, setRentalPlan] = useState<RentalPlan>('daily');
  const [quantity, setQuantity] = useState<number>(1);
  const [customDuration, setCustomDuration] = useState(false);
  const [pickupLocal, setPickupLocal] = useState<string>(() =>
    toLocalDateTimeInput(new Date(Date.now() + 1000 * 60 * 60 * 2)),
  );
  const [fulfillmentType, setFulfillmentType] = useState<FulfillmentType>('hub_pickup');
  const [deliveryAddress, setDeliveryAddress] = useState<string>(FASTGO_PICKUP_LOCATION.address);
  const [promoCode, setPromoCode] = useState<string>('');
  const [availabilitySlots, setAvailabilitySlots] = useState<AvailabilitySlot[]>([]);
  const [slotAvailable, setSlotAvailable] = useState<boolean>(true);
  const [busy, setBusy] = useState(false);
  const [paymentWhatsAppUrl, setPaymentWhatsAppUrl] = useState('');

  // Navigation state
  const [userPos, setUserPos] = useState<[number, number]>(DEFAULT_USER_POS);
  const [navDestId, setNavDestId] = useState<string>('');
  const [navProfile, setNavProfile] = useState<'cycling' | 'driving'>('cycling');
  const [activeRoute, setActiveRoute] = useState<NavigationRoute | null>(null);
  const [navLoading, setNavLoading] = useState(false);

  const publicFleet = useMemo(
    () => bikes.filter((bike) => bike.category === 'motorbike' && bike.ownershipType === 'fastgo_company'),
    [bikes],
  );
  const filteredBikes = useMemo(() => {
    return publicFleet.filter((b) => {
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          b.name.toLowerCase().includes(q) ||
          b.code.toLowerCase().includes(q) ||
          b.brand.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [publicFleet, search]);

  const selectedBike = useMemo(
    () => filteredBikes.find((b) => b.id === selectedBikeId) ?? filteredBikes[0] ?? null,
    [bikes, selectedBikeId, filteredBikes],
  );

  const pickupIso = useMemo(() => {
    const d = new Date(pickupLocal);
    return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
  }, [pickupLocal]);

  const returnIso = useMemo(
    () => computeReturnIso(pickupIso, rentalPlan, quantity),
    [pickupIso, rentalPlan, quantity],
  );

  // Fetch calendar availability whenever bike or dates change
  useEffect(() => {
    if (!selectedBike) return;
    let active = true;
    api
      .getBikeAvailability(selectedBike.id, pickupIso, returnIso)
      .then((res) => {
        if (!active) return;
        setAvailabilitySlots(res.slots);
        setSlotAvailable(res.slotAvailable);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedBike, pickupIso, returnIso, bookings.length]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapDivRef.current || mapRef.current) return;
    const map = L.map(mapDivRef.current, { center: DEFAULT_USER_POS, zoom: 13 });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);
    markersLayerRef.current = L.layerGroup().addTo(map);
    routeLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => setUserPos([pos.coords.latitude, pos.coords.longitude]),
        () => {},
        { timeout: 3000 },
      );
    }
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Render pickup locations and FASTGO fleet vehicles on the map
  useEffect(() => {
    const layer = markersLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    const userIcon = L.divIcon({
      className: '',
      html: `<div style="width:16px;height:16px;border-radius:999px;background:#38bdf8;border:3px solid #fff;box-shadow:0 0 0 6px rgba(56,189,248,0.3);"></div>`,
      iconSize: [16, 16],
      iconAnchor: [8, 8],
    });
    L.marker(userPos, { icon: userIcon }).bindPopup('<b>Your Location</b>').addTo(layer);

    for (const st of stations) {
      const availableFleetCount = publicFleet.filter(
        (bike) => bike.stationId === st.id && bike.status === 'available',
      ).length;
      L.circle([st.lat, st.lng], {
        radius: st.radiusMeters,
        color: '#FFC928',
        weight: 1.5,
        fillColor: '#FFC928',
        fillOpacity: 0.08,
      }).addTo(layer);

      const stIcon = L.divIcon({
        className: '',
        html: `<div style="padding:3px 8px;border-radius:999px;background:#101B33;color:#FFC928;border:1.5px solid #FFC928;font-weight:700;font-size:11px;white-space:nowrap;">Pickup · ${availableFleetCount}</div>`,
        iconSize: [84, 24],
        iconAnchor: [42, 12],
      });

      L.marker([st.lat, st.lng], { icon: stIcon })
        .bindPopup(`<b>${st.name}</b><br/>${st.address}<br/>Hours: ${st.openHours}`)
        .on('click', () => setNavDestId(st.id))
        .addTo(layer);
    }

    for (const bike of filteredBikes) {
      const color =
        bike.status === 'maintenance'
          ? '#ef4444'
          : bike.status !== 'available'
            ? '#94a3b8'
            : '#FFC928';
      const label = bike.category === 'motorbike' ? 'M' : bike.category === 'ebike' ? 'E' : 'B';
      const isSelected = selectedBike?.id === bike.id;
      const icon = L.divIcon({
        className: '',
        html: `<div style="width:28px;height:28px;border-radius:999px;background:${color};color:#101B33;font-weight:800;font-size:12px;display:flex;align-items:center;justify-content:center;border:${isSelected ? '3px solid #FFC928' : '2px solid #101B33'};box-shadow:0 4px 12px rgba(16,27,51,0.24);">${label}</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      L.marker([bike.lat, bike.lng], { icon })
        .on('click', () => {
          setSelectedBikeId(bike.id);
          setNavProfile(bike.category === 'motorbike' ? 'driving' : 'cycling');
        })
        .bindPopup(
          `<b>${bike.name}</b> (${bike.code})<br/>${formatCurrency(bike.pricePerHour)}/hr · ${formatCurrency(bike.pricePerDay)}/day · ${formatCurrency(bike.pricePerWeek)}/wk<br/>Deposit: ${formatCurrency(bike.depositRequired)}`,
        )
        .addTo(layer);
    }
  }, [filteredBikes, publicFleet, stations, userPos, selectedBike]);

  useEffect(() => {
    const layer = routeLayerRef.current;
    const map = mapRef.current;
    if (!layer || !map) return;
    layer.clearLayers();
    if (!activeRoute || activeRoute.coordinates.length === 0) return;
    const poly = L.polyline(activeRoute.coordinates, { color: '#38bdf8', weight: 5, opacity: 0.9 }).addTo(layer);
    map.fitBounds(poly.getBounds(), { padding: [50, 50] });
  }, [activeRoute]);

  const isFirstBooking = useMemo(() => {
    if (!user) return true;
    return bookings.filter((b) => b.status !== 'rejected' && b.status !== 'cancelled').length === 0;
  }, [user, bookings]);

  const matchedPromo = useMemo(
    () => promos.find((p) => p.code.toUpperCase() === promoCode.trim().toUpperCase()) ?? null,
    [promos, promoCode],
  );

  const quotePreview = useMemo(() => {
    if (!selectedBike || !pricingConfig) return null;
    return calculateRentalQuote({
      bike: selectedBike,
      rentalPlan,
      quantity,
      fulfillmentType,
      isFirstBooking,
      pricingConfig,
      promo: matchedPromo,
    });
  }, [selectedBike, pricingConfig, rentalPlan, quantity, fulfillmentType, isFirstBooking, matchedPromo]);

  const hasBookingKyc = Boolean(
    user?.kycStatus === 'verified' &&
      user.licenseNumber &&
      user.idDocumentType &&
      user.licenseExpiry &&
      new Date(`${user.licenseExpiry}T23:59:59.999Z`).getTime() > Date.now(),
  );
  const completedBookings = useMemo(
    () => bookings.filter((booking) => booking.status === 'completed'),
    [bookings],
  );

  async function handleReviewSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!user) {
      onNotify('Sign in before submitting a review.', true);
      onGoToUserPanel();
      return;
    }
    if (!completedBookings.some((booking) => booking.id === reviewBookingId)) {
      onNotify('Choose one of your completed bookings to leave a review.', true);
      return;
    }

    setReviewBusy(true);
    try {
      await api.createReview({
        bookingId: reviewBookingId,
        rating: reviewRating,
        comment: reviewComment,
      });
      setReviewComment('');
      setReviewBookingId('');
      await onRefresh();
      onNotify('Thanks for sharing your FASTGO ride experience.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not submit your review.', true);
    } finally {
      setReviewBusy(false);
    }
  }

  async function handleNavigateTo(toLat: number, toLng: number, profile: 'cycling' | 'driving') {
    setNavLoading(true);
    try {
      const route = await api.getRoute({
        fromLat: userPos[0],
        fromLng: userPos[1],
        toLat,
        toLng,
        profile,
      });
      setActiveRoute(route);
      onNotify(
        `Route ready (${(route.distanceMeters / 1000).toFixed(2)} km · ${formatDuration(route.durationSeconds)})`,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Navigation failed', true);
    } finally {
      setNavLoading(false);
    }
  }

  async function handleBookSubmit() {
    if (!selectedBike) return;
    if (!user) {
      onNotify('Please sign in via Account & KYC tab to complete your booking', true);
      onGoToUserPanel();
      return;
    }
    if (!hasBookingKyc) {
      onNotify('Submit your ID type and valid driving licence details, then wait for admin verification before booking.', true);
      onGoToUserPanel();
      return;
    }
    setBusy(true);
    setPaymentWhatsAppUrl('');
    try {
      const res = await api.createBooking({
        bikeId: selectedBike.id,
        rentalPlan,
        quantity,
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
      setPaymentWhatsAppUrl(
        `${supportWhatsApp.split('?')[0]}?text=${encodeURIComponent(message)}`,
      );
      onNotify(
        `Request ${res.booking.id} created. Continue in WhatsApp to arrange payment; FASTGO staff will confirm it manually.`,
      );
      try {
        await onRefresh();
      } catch (error) {
        onNotify(
          error instanceof Error
            ? `Booking created, but the booking list could not refresh: ${error.message}`
            : 'Booking created, but the booking list could not refresh.',
          true,
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Booking failed', true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="booking-site">
      <section className="hero-section">
        <div className="hero-copy">
          <div className="hero-eyebrow"><MapPin size={15} /> LOCAL RIDES · SEMILIGUDA</div>
          <h1>Find your ride.<br /><span>Make the day yours.</span></h1>
          <p>
            Easy, dependable scooty and bike rentals from FASTGO. Pick up near Sagar Hotel at
            Semiliguda Bus Stand, with clear prices and friendly local support.
          </p>
          <div className="hero-actions">
            <a className="hero-cta hero-cta-primary" href="#booking">
              Explore our rides <ArrowRight size={17} />
            </a>
            <a className="hero-cta hero-cta-outline" href={`tel:${supportTel}`}>
              <Phone size={17} /> Call {supportPhone}
            </a>
            <a
              className="hero-cta hero-cta-whatsapp"
              href={supportWhatsApp}
              target="_blank"
              rel="noreferrer"
            >
              <MessageCircle size={17} /> WhatsApp
            </a>
            <a className="hero-cta hero-cta-outline" href="#customer-support">
              Customer support
            </a>
          </div>
          <div className="hero-location">
            <MapPin size={16} />
            <span><strong>Pickup point</strong>{FASTGO_PICKUP_LOCATION.name}</span>
          </div>
        </div>
        <div className="hero-visual">
          {selectedBike && (
            <>
              <img
                src={selectedBike.imageUrl ?? getDefaultVehicleImage(selectedBike.category, selectedBike.name)}
                alt={`${selectedBike.name} available to rent from FASTGO`}
                fetchPriority="high"
                onError={(event) => {
                  event.currentTarget.onerror = null;
                  event.currentTarget.src = getDefaultVehicleImage(selectedBike.category, selectedBike.name);
                  event.currentTarget.parentElement?.querySelector('.image-attribution')?.remove();
                }}
              />
              {selectedBike.imageAttribution && selectedBike.imageSourceUrl && (
                <a className="image-attribution hero-image-attribution" href={selectedBike.imageSourceUrl} target="_blank" rel="noopener noreferrer">
                  Photo: {selectedBike.imageAttribution} · {selectedBike.imageLicense}
                </a>
              )}
            </>
          )}
          <div className="hero-image-shade" />
          <div className="hero-price">
            <span>Ride from</span>
            <strong>{formatCurrency(selectedBike?.pricePerHour ?? 150)}<small> / hour</small></strong>
          </div>
          <div className="hero-visual-label">
            <span className="hero-live-dot" /> Scooties & bikes, ready when you are
          </div>
        </div>
      </section>

      <section className="booking-section" id="booking">
        <div className="section-heading">
          <div>
            <span className="section-eyebrow">YOUR NEXT RIDE</span>
            <h2>Choose your ride</h2>
            <p>One local fleet, straightforward booking, and pickup right in Semiliguda.</p>
          </div>
          <div className="offer-ribbon">
            <Sparkles size={16} />
            {isFirstBooking
              ? `First booking · ${pricingConfig?.firstBookingDiscountPct ?? 20}% off`
              : `Returning rider · ${pricingConfig?.regularBookingDiscountPct ?? 10}% off`}
          </div>
        </div>

        <div className="map-layout">
          <aside className="sidebar-panel">
            <div className="sidebar-scroll">
              <div className="fleet-search">
                <Search size={17} />
                <input
                  aria-label="Search FASTGO scooties and bikes"
                  placeholder="Search scooties and bikes"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <div className="pickup-note">
                <MapPin size={16} />
                <span><strong>Local pickup</strong>{FASTGO_PICKUP_LOCATION.name} · PIN {FASTGO_PICKUP_LOCATION.pinCode}</span>
              </div>

          {/* Advance Booking & Availability Calendar Panel */}
          {selectedBike && (
            <div className="card" style={{ borderColor: 'rgba(255,201,40,0.75)' }}>
              <img
                className="vehicle-detail-photo"
                src={selectedBike.imageUrl ?? getDefaultVehicleImage(selectedBike.category, selectedBike.name)}
                alt={`${selectedBike.name} rental vehicle`}
                loading="lazy"
                decoding="async"
                onError={(event) => {
                  event.currentTarget.onerror = null;
                  event.currentTarget.src = getDefaultVehicleImage(selectedBike.category, selectedBike.name);
                  event.currentTarget.parentElement?.querySelector('.image-attribution')?.remove();
                }}
              />
              {selectedBike.imageAttribution && selectedBike.imageSourceUrl && (
                <a className="image-attribution" href={selectedBike.imageSourceUrl} target="_blank" rel="noopener noreferrer">
                  Photo: {selectedBike.imageAttribution} · {selectedBike.imageLicense}
                </a>
              )}
              <div className="row-between">
                <div>
                  <div style={{ fontWeight: 800, fontSize: '1rem' }}>{selectedBike.name}</div>
                  <div className="muted" style={{ fontSize: '0.78rem' }}>
                    {selectedBike.brand} {selectedBike.model} · {selectedBike.code}
                  </div>
                </div>
                <span className={`pill ${slotAvailable ? 'green' : 'red'}`}>
                  {slotAvailable ? 'Dates Open' : 'Slot Conflict'}
                </span>
              </div>

              <div className="row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
                {selectedBike.batteryPct !== null && (
                  <span className="pill blue">
                    <Battery size={13} /> {selectedBike.batteryPct}% ({selectedBike.rangeKm} km)
                  </span>
                )}
                <span className="pill">
                  <ShieldCheck size={13} /> Deposit {formatCurrency(selectedBike.depositRequired)}
                </span>
                {pricingConfig && (
                  <span className="pill green">
                    Dynamic hourly from {formatCurrency(calculateDynamicHourlyRate(pricingConfig.baseDailyRate, 1))}
                  </span>
                )}
                <span className={`pill ${selectedBike.ownershipType === 'partner' ? 'purple' : 'green'}`}>
                  {selectedBike.ownershipType === 'partner'
                    ? `Verified partner${selectedBike.partnerName ? ` · ${selectedBike.partnerName}` : ''}`
                    : 'FASTGO Company Bike'}
                </span>
              </div>

              {/* FASTGO supports both short hourly rentals and flexible multi-day dates. */}
              <div className="muted" style={{ fontSize: '.74rem', marginTop: 10 }}>Choose a rental duration</div>
              <div className="row" style={{ marginTop: 12, flexWrap: 'wrap' }}>
                {[
                  ...(pricingConfig?.availableHourlyDurations ?? [1, 2, 3]).map(
                    (duration) => ['hourly', duration, `${duration} ${duration === 1 ? 'hour' : 'hours'}`] as const,
                  ),
                  ['daily', 1, '1 day'] as const,
                  ['daily', 2, '2 days'] as const,
                  ['daily', 3, '3 days'] as const,
                  ['daily', 5, '5 days'] as const,
                  ['daily', 7, '7 days'] as const,
                ].map(([plan, duration, label]) => (
                  <button
                    key={label}
                    className={`btn btn-sm ${!customDuration && rentalPlan === plan && quantity === duration ? 'btn-primary' : ''}`}
                    onClick={() => {
                      setRentalPlan(plan as RentalPlan);
                      setQuantity(duration);
                      setCustomDuration(false);
                    }}
                  >
                    {label}
                  </button>
                ))}
                <button
                  className={`btn btn-sm ${customDuration ? 'btn-primary' : ''}`}
                  onClick={() => {
                    if (rentalPlan === 'hourly') {
                      setRentalPlan('daily');
                      setQuantity(1);
                    }
                    setCustomDuration(true);
                  }}
                >
                  Custom
                </button>
              </div>

              {customDuration && (
                <div className="row" style={{ marginTop: 8 }}>
                  <select
                    className="select"
                    aria-label="Custom rental unit"
                    value={rentalPlan}
                    onChange={(e) => setRentalPlan(e.target.value as RentalPlan)}
                  >
                    <option value="daily">Days</option>
                    <option value="weekly">Weeks</option>
                    <option value="monthly">Months</option>
                  </select>
                  <input
                    className="input"
                    type="number"
                    min={1}
                    max={365}
                    aria-label="Custom rental duration"
                    value={quantity}
                    onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                  />
                </div>
              )}

              {/* Future pickup date/time */}
              <div className="row" style={{ marginTop: 10 }}>
                <div style={{ flex: 2 }}>
                  <label className="muted" style={{ fontSize: '0.74rem' }}>
                    <Calendar size={12} /> Pickup date & time
                  </label>
                  <input
                    className="input"
                    type="datetime-local"
                    min={toLocalDateTimeInput(new Date())}
                    value={pickupLocal}
                    onChange={(e) => setPickupLocal(e.target.value)}
                  />
                </div>
              </div>

              <div className="muted" style={{ fontSize: '0.75rem', marginTop: 6 }}>
                Return: {new Date(returnIso).toLocaleString()}
              </div>

              {/* Calendar Booked Slots */}
              {availabilitySlots.length > 0 && (
                <div className="card-subtle" style={{ marginTop: 8, padding: 8 }}>
                  <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#101B33' }}>
                    Reserved Calendar Windows:
                  </div>
                  {availabilitySlots.map((slot) => (
                    <div key={slot.bookingId} className="muted" style={{ fontSize: '0.72rem', marginTop: 2 }}>
                      • {new Date(slot.pickupTime).toLocaleDateString()} –{' '}
                      {new Date(slot.returnTime).toLocaleDateString()} ({slot.status})
                    </div>
                  ))}
                </div>
              )}

              {/* Pickup point vs doorstep delivery */}
              <div className="row" style={{ marginTop: 10 }}>
                <button
                  className={`btn btn-sm ${fulfillmentType === 'hub_pickup' ? 'btn-primary' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setFulfillmentType('hub_pickup')}
                >
                  Semiliguda Bus Stand - Sagar Hotel (Free)
                </button>
                <button
                  className={`btn btn-sm ${fulfillmentType === 'doorstep_delivery' ? 'btn-primary' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setFulfillmentType('doorstep_delivery')}
                >
                  <Truck size={13} />                   Doorstep (+{formatCurrency(pricingConfig?.doorstepDeliveryFee ?? 8)})
                </button>
              </div>

              {fulfillmentType === 'doorstep_delivery' && (
                <input
                  className="input"
                  style={{ marginTop: 8 }}
                  placeholder="Doorstep delivery & pickup address"
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                />
              )}

              {/* Promo & Payment */}
              <div className="row" style={{ marginTop: 10 }}>
                <input
                  className="input"
                  placeholder="Promo code (SEMILIGUDA15)"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value)}
                />
                <span className="muted" style={{ fontSize: '0.76rem' }}>Payment: WhatsApp, confirmed manually by FASTGO</span>
              </div>

              {/* Price Breakdown */}
              {quotePreview && (
                <div className="card-subtle" style={{ marginTop: 10, fontSize: '0.8rem' }}>
                  <div className="row-between">
                    <span className="muted">Rental ({quantity}x {rentalPlan})</span>
                    <span>{formatCurrency(quotePreview.baseFare)}</span>
                  </div>
                  <div className="row-between" style={{ color: '#101B33' }}>
                    <span>{quotePreview.offerLabel}</span>
                    <span>-{formatCurrency(quotePreview.discountAmount)}</span>
                  </div>
                  {quotePreview.deliveryFee > 0 && (
                    <div className="row-between">
                      <span className="muted">Doorstep Delivery & Pickup</span>
                      <span>{formatCurrency(quotePreview.deliveryFee)}</span>
                    </div>
                  )}
                  <div className="row-between">
                    <span className="muted">Tax ({pricingConfig?.taxPct ?? 5}%)</span>
                    <span>{formatCurrency(quotePreview.taxAmount)}</span>
                  </div>
                  <div className="row-between">
                    <span className="muted">Refundable Security Deposit</span>
                    <span>{formatCurrency(quotePreview.depositAmount)}</span>
                  </div>
                  <div className="muted" style={{ marginTop: 5, fontSize: '0.74rem' }}>
                    Late return: {formatCurrency(pricingConfig?.lateReturnFeePerHour ?? 0)} per hour after the return time (not included).
                  </div>
                  <div
                    className="row-between"
                    style={{
                      marginTop: 6,
                      paddingTop: 6,
                      borderTop: '1px solid #283548',
                      fontWeight: 800,
                      fontSize: '0.95rem',
                    }}
                  >
                    <span>Total Payable</span>
                    <span style={{ color: '#101B33' }}>{formatCurrency(quotePreview.totalPayable)}</span>
                  </div>
                </div>
              )}

              {!user && (
                <div className="card-subtle" style={{ marginTop: 8, fontSize: '0.76rem' }}>
                  Sign in or create an account to book. Your ID and driving licence must be submitted and verified first.
                </div>
              )}
              {user && !hasBookingKyc && (
                <div className="card-subtle" style={{ marginTop: 8, fontSize: '0.76rem' }}>
                  Verified ID and a valid driving licence are required before booking. Submit both in the Customer Panel.
                </div>
              )}

              <div className="row" style={{ marginTop: 12 }}>
                <button
                  className="btn btn-primary"
                  style={{ flex: 1 }}
                  disabled={busy || !slotAvailable || selectedBike.status === 'maintenance'}
                  onClick={handleBookSubmit}
                >
                  <CheckCircle2 size={16} />
                  {selectedBike.status === 'maintenance'
                    ? 'In Maintenance'
                    : !slotAvailable
                      ? 'Dates Unavailable'
                      : !user
                        ? 'Sign in to Book'
                        : !hasBookingKyc
                          ? 'Complete KYC to Book'
                          : 'Request & Arrange Payment'}
                </button>
                <button
                  className="btn"
                  disabled={navLoading}
                  onClick={() =>
                    handleNavigateTo(
                      selectedBike.lat,
                      selectedBike.lng,
                      selectedBike.category === 'motorbike' ? 'driving' : 'cycling',
                    )
                  }
                  title={`Navigate to ${FASTGO_PICKUP_LOCATION.name}`}
                >
                  <Navigation size={16} />
                </button>
              </div>
              {paymentWhatsAppUrl && (
                <a
                  className="btn btn-primary"
                  style={{ marginTop: 8, justifyContent: 'center' }}
                  href={paymentWhatsAppUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <MessageCircle size={16} /> Continue to WhatsApp
                </a>
              )}
              <button
                className="support-booking-link"
                type="button"
                onClick={onGoToSupport}
              >
                Need help with this booking? Contact FASTGO Support
              </button>
            </div>
          )}

          <div className="fleet-list-heading">
            <div>
              <span className="section-eyebrow">FASTGO FLEET</span>
              <strong>Available scooties & bikes</strong>
            </div>
            <span className="fleet-count">{filteredBikes.length}</span>
          </div>
          {filteredBikes.map((b) => (
            <div
              key={b.id}
              className={`card vehicle-card ${selectedBike?.id === b.id ? 'selected' : ''}`}
              onClick={() => {
                setSelectedBikeId(b.id);
                mapRef.current?.panTo([b.lat, b.lng]);
              }}
            >
              <img
                className="vehicle-photo"
                src={b.imageUrl ?? getDefaultVehicleImage(b.category, b.name)}
                alt={`${b.name} rental vehicle`}
                loading="lazy"
                decoding="async"
                onError={(event) => {
                  event.currentTarget.onerror = null;
                  event.currentTarget.src = getDefaultVehicleImage(b.category, b.name);
                  event.currentTarget.parentElement?.querySelector('.image-attribution')?.remove();
                }}
              />
              {b.imageAttribution && b.imageSourceUrl && (
                <a className="image-attribution" href={b.imageSourceUrl} target="_blank" rel="noopener noreferrer">
                  Photo: {b.imageAttribution} · {b.imageLicense}
                </a>
              )}
              <div className="row-between">
                <div className="row">
                  <BikeIcon
                    size={18}
                    color="#101B33"
                  />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{b.name}</div>
                    <div className="muted" style={{ fontSize: '0.75rem' }}>
                      {formatCurrency(b.pricePerHour)}/hour · {formatCurrency(b.pricePerDay)}/day
                    </div>
                  </div>
                </div>
                <span
                  className={`pill ${
                    b.status === 'available'
                      ? 'green'
                      : b.status === 'maintenance'
                        ? 'red'
                        : 'amber'
                  }`}
                >
                  {b.status}
                </span>
              </div>
            </div>
          ))}
          {filteredBikes.length === 0 && (
            <div className="card">
              <strong>No matching FASTGO rides found</strong>
              <div className="muted" style={{ fontSize: '.84rem', marginTop: 6 }}>
                Try a different search or call us at {supportPhone}.
              </div>
            </div>
          )}
        </div>
      </aside>

      <section className="map-stage">
        <div ref={mapDivRef} style={{ width: '100%', height: '100%' }} />

        <div className="map-overlay-card">
          <div className="row-between" style={{ marginBottom: 8 }}>
            <span className="row" style={{ fontWeight: 700, fontSize: '0.88rem' }}>
            <Compass size={16} /> Explore the pickup area
            </span>
            {activeRoute && (
              <button className="btn btn-sm" onClick={() => setActiveRoute(null)}>
                Clear
              </button>
            )}
          </div>
          <div className="row" style={{ marginBottom: 8 }}>
            <select
              className="select"
              value={navDestId}
              onChange={(e) => setNavDestId(e.target.value)}
            >
              <option value="">Select pickup location...</option>
              {stations.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({publicFleet.filter((bike) => bike.stationId === s.id && bike.status === 'available').length} open)
                </option>
              ))}
            </select>
            <select
              className="select"
              style={{ width: 95 }}
              value={navProfile}
              onChange={(e) => setNavProfile(e.target.value as 'cycling' | 'driving')}
            >
              <option value="cycling">Bike</option>
              <option value="driving">Moto</option>
            </select>
          </div>
          <button
            className="btn btn-primary btn-sm"
            style={{ width: '100%' }}
            disabled={!navDestId || navLoading}
            onClick={() => {
              const st = stations.find((s) => s.id === navDestId);
              if (st) handleNavigateTo(st.lat, st.lng, navProfile);
            }}
          >
            <Navigation size={14} /> {navLoading ? 'Routing...' : 'Navigate to pickup'}
          </button>

          {activeRoute && (
            <div style={{ marginTop: 10, maxHeight: 170, overflowY: 'auto' }}>
              <div className="row-between" style={{ marginBottom: 6, fontSize: '0.8rem' }}>
                <span className="pill blue">{(activeRoute.distanceMeters / 1000).toFixed(2)} km</span>
                <span className="pill green">{formatDuration(activeRoute.durationSeconds)}</span>
              </div>
              {activeRoute.steps.slice(0, 5).map((step, i) => (
                <div
                  key={i}
                  style={{
                    padding: '5px 0',
                    borderTop: '1px solid rgba(148,163,184,0.15)',
                    fontSize: '0.78rem',
                  }}
                >
                  {step.instruction}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
      </div>
      </section>

      <section className="places-section">
        <div className="section-heading">
          <div>
            <span className="section-eyebrow">TAKE THE LONG WAY</span>
            <h2>Explore Koraput & Jeypore</h2>
            <p>Waterfalls, hill views, temples, and local culture—choose a stop and open directions.</p>
          </div>
        </div>
        <div className="places-grid">
          {travelPlaces.map((place) => {
            const PlaceIcon = place.icon;
            return (
              <a
                className="place-card"
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.mapQuery)}`}
                key={place.name}
                target="_blank"
                rel="noreferrer"
              >
                <span className="place-icon"><PlaceIcon size={20} /></span>
                <span className="place-area">{place.area}</span>
                <strong>{place.name}</strong>
                <span className="place-description">{place.description}</span>
                <span className="place-directions"><MapPin size={14} /> Open in Maps <ArrowRight size={14} /></span>
              </a>
            );
          })}
        </div>
        <p className="travel-note">
          Travel times, opening hours, weather, and road access can change. Check local conditions before setting off,
          especially for remote hill and waterfall routes.
        </p>
      </section>

      <section className="support-section" id="customer-support">
        <div className="section-heading">
          <div>
            <span className="section-eyebrow">HERE WHEN YOU NEED US</span>
            <h2>FASTGO Customer Support</h2>
            <p>Get help with bookings, payments, deposits, late returns, or an urgent vehicle issue.</p>
          </div>
        </div>
        <div className="support-layout">
          <div className="support-contact-card">
            <h3>Talk to our local team</h3>
            <p>Support hours: {supportConfig?.supportHours ?? 'Daily, 7:00 AM – 10:00 PM IST'}</p>
            <a className="btn btn-primary" href={`tel:${supportTel}`}>
              <Phone size={16} /> Call {supportPhone}
            </a>
            <a className="btn" href={supportWhatsApp} target="_blank" rel="noreferrer">
              <MessageCircle size={16} /> WhatsApp FASTGO
            </a>
            <button className="btn" type="button" onClick={onGoToSupport}>
              Submit a support request
            </button>
            <small>For a breakdown or road emergency, stop in a safe place and call us.</small>
          </div>
          <div className="support-faq">
            <h3>Frequently asked questions</h3>
            <details>
              <summary>Where can I find my booking confirmation?</summary>
              <p>Open Account & KYC to see your booking status and payment details. Contact us if your confirmation is missing.</p>
            </details>
            <details>
              <summary>What if my selected vehicle is unavailable?</summary>
              <p>Availability is checked before a booking is accepted. Submit a request or message us for help choosing another ride.</p>
            </details>
            <details>
              <summary>I have a payment problem. What should I do?</summary>
              <p>Check your account booking and payment status before retrying. Include the booking ID in your support request.</p>
            </details>
            <details>
              <summary>How are the security deposit and refund handled?</summary>
              <p>The refundable security deposit is separate from rental and delivery charges. It is reviewed after the vehicle return.</p>
            </details>
            <details>
              <summary>What should I do if the vehicle breaks down?</summary>
              <p>Move to a safe place, stop riding, and call FASTGO. Share your booking and location details with our team.</p>
            </details>
            <details>
              <summary>Can I extend my rental or report a late return?</summary>
              <p>Request an extension before your return time. It depends on vehicle availability and may involve an additional charge.</p>
            </details>
            <details>
              <summary>How do I cancel a booking or make a complaint?</summary>
              <p>Use your booking details to submit a support request. Our team will review it under the applicable booking policy.</p>
            </details>
          </div>
        </div>
      </section>

      <section className="reviews-section">
        <div className="section-heading reviews-heading">
          <div>
            <span className="section-eyebrow">RIDER NOTES</span>
            <h2>Good rides start with good service.</h2>
            <p>Share your experience after your booking is completed.</p>
          </div>
        </div>
        {reviews.length === 0 && (
          <p className="review-empty">Verified rider reviews will appear here after completed rentals.</p>
        )}
        {reviews.some((review) => review.isDemo) && (
          <p className="review-demo-notice" role="note">
            Demo reviews are sample content only; they are not actual customer testimonials.
          </p>
        )}
        <div className="reviews-grid">
          {reviews.map((review) => (
            <article className="review-card" key={review.id}>
              {review.isDemo && <span className="review-demo-label">DEMO SAMPLE</span>}
              <div className="review-stars" aria-label={`${review.rating} out of 5 stars`}>
                {Array.from({ length: review.rating }, (_, index) => <Star key={index} size={16} fill="currentColor" />)}
              </div>
              <p>“{review.comment}”</p>
              <div className="review-byline">
                <span className="review-avatar">{review.customerName.charAt(0)}</span>
                <span>
                  <strong>{review.customerName}</strong>
                  <small>{review.createdAt ? new Date(review.createdAt).toLocaleDateString('en-IN') : 'Verified FASTGO rider'}</small>
                </span>
              </div>
            </article>
          ))}
        </div>

        <form className="review-form" onSubmit={handleReviewSubmit}>
          <div className="review-form-copy">
            <span className="section-eyebrow">YOUR EXPERIENCE MATTERS</span>
            <h3>Leave a review</h3>
            <p>Reviews are accepted from customers with a completed FASTGO rental.</p>
          </div>
          {user ? (
            completedBookings.length > 0 ? (
              <div className="review-fields">
                <label>
                  Completed booking
                  <select
                    className="select"
                    value={reviewBookingId}
                    onChange={(event) => setReviewBookingId(event.target.value)}
                    required
                  >
                    <option value="">Choose a completed ride</option>
                    {completedBookings.map((booking) => (
                      <option key={booking.id} value={booking.id}>
                        {booking.bikeName} · {new Date(booking.pickupTime).toLocaleDateString('en-IN')}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Your rating
                  <select
                    className="select"
                    value={reviewRating}
                    onChange={(event) => setReviewRating(Number(event.target.value))}
                  >
                    {[5, 4, 3, 2, 1].map((rating) => (
                      <option key={rating} value={rating}>{rating} {rating === 1 ? 'star' : 'stars'}</option>
                    ))}
                  </select>
                </label>
                <label className="review-comment-field">
                  Your review
                  <textarea
                    className="textarea"
                    minLength={10}
                    maxLength={500}
                    placeholder="How was your FASTGO ride?"
                    value={reviewComment}
                    onChange={(event) => setReviewComment(event.target.value)}
                    required
                  />
                </label>
                <button className="btn btn-primary" type="submit" disabled={reviewBusy}>
                  {reviewBusy ? 'Submitting…' : 'Submit review'}
                </button>
              </div>
            ) : (
              <p className="review-eligibility">Your completed rentals will appear here when they’re ready for a review.</p>
            )
          ) : (
            <button className="btn btn-primary" type="button" onClick={onGoToUserPanel}>
              Sign in to leave a review
            </button>
          )}
        </form>
      </section>

      <footer className="site-footer">
        <div className="footer-brand">
          <strong>FASTGO</strong>
          <span>Local scooty & bike rentals in Semiliguda.</span>
        </div>
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${FASTGO_PICKUP_LOCATION.lat},${FASTGO_PICKUP_LOCATION.lng}`}
          target="_blank"
          rel="noreferrer"
        >
          <MapPin size={16} /> {FASTGO_PICKUP_LOCATION.address}
        </a>
        <div className="footer-contact">
          <a href={`tel:${supportTel}`}><Phone size={16} /> {supportPhone}</a>
          <a href={supportWhatsApp} target="_blank" rel="noreferrer"><MessageCircle size={16} /> WhatsApp us</a>
        </div>
      </footer>
    </div>
  );
}
