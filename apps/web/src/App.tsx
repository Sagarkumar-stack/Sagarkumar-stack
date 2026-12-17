import { useCallback, useEffect, useState } from 'react';
import { Bike as BikeIcon, Map, MessageCircle, Phone, ShieldCheck, User as UserIcon } from 'lucide-react';
import {
  FASTGO_BOOKING_PHONE_DISPLAY,
  FASTGO_WHATSAPP_URL,
  type Bike,
  type Booking,
  type CentralPricingConfig,
  type CustomerReview,
  type NotificationItem,
  type PromoCode,
  type Station,
  type SupportConfig,
  type SupportIssue,
  type User,
} from '@fastgo/shared';
import { findVehicleImage } from '@fastgo/shared';
import { api, getStoredToken, setStoredToken } from './api';
import { AdminPanel } from './components/AdminPanel';
import { MapExplorer } from './components/MapExplorer';
import { UserPanel } from './components/UserPanel';
import { PartnerPanel } from './components/PartnerPanel';

type Page = 'map' | 'user' | 'partner' | 'admin';

export function App() {
  const [page, setPage] = useState<Page>(() =>
    window.location.pathname === '/verify-email' || window.location.pathname === '/reset-password'
      ? 'user'
      : 'map',
  );
  const [user, setUser] = useState<User | null>(null);
  const [bikes, setBikes] = useState<Bike[]>([]);
  const [stations, setStations] = useState<Station[]>([]);
  const [promos, setPromos] = useState<PromoCode[]>([]);
  const [reviews, setReviews] = useState<CustomerReview[]>([]);
  const [pricingConfig, setPricingConfig] = useState<CentralPricingConfig | null>(null);
  const [supportConfig, setSupportConfig] = useState<SupportConfig | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [issues, setIssues] = useState<SupportIssue[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [toast, setToast] = useState<{ msg: string; isError: boolean } | null>(null);
  const [publicLoading, setPublicLoading] = useState(true);
  const [publicLoadError, setPublicLoadError] = useState<string | null>(null);

  const notify = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
    setTimeout(() => {
      setToast((curr) => (curr?.msg === msg ? null : curr));
    }, 3500);
  }, []);

  const refreshPublic = useCallback(async () => {
    setPublicLoading((loading) => loading || bikes.length === 0);
    setPublicLoadError(null);
    try {
      const [bRes, sRes, pRes, cRes, rRes, scRes] = await Promise.all([
        api.getBikes(),
        api.getStations(),
        api.getPromos(),
        api.getPricingConfig(),
        api.getReviews(),
        api.getSupportConfig(),
      ]);
      let images: Awaited<ReturnType<typeof api.getVehicleImages>>['images'] = [];
      try {
        images = (await api.getVehicleImages()).images;
      } catch (error) {
        console.error('Licensed vehicle photos could not be loaded:', error);
        notify('Vehicle photos are temporarily unavailable; showing FASTGO placeholders.', true);
      }
      setBikes(bRes.bikes.map((bike) => {
        const image = findVehicleImage(bike, images);
        return image
          ? {
              ...bike,
              imageUrl: image.imageUrl,
              imageAttribution: image.attribution,
              imageSourceUrl: image.sourceUrl,
              imageLicense: image.license,
              imageLicenseUrl: image.licenseUrl,
            }
          : bike;
      }));
      setStations(sRes.stations);
      setPromos(pRes.promos);
      setPricingConfig(cRes.pricingConfig);
      setReviews(rRes.reviews);
      setSupportConfig(scRes.supportConfig);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'FASTGO could not load booking data.';
      setPublicLoadError(message);
      throw error;
    } finally {
      setPublicLoading(false);
    }
  }, [bikes.length, notify]);

  const refreshUserScope = useCallback(async (activeUser: User | null) => {
    if (!activeUser) {
      setBookings([]);
      setIssues([]);
      setNotifications([]);
      return;
    }
    const [meRes, bkgRes, issRes, ntfRes] = await Promise.all([
      api.me(),
      api.getMyBookings(),
      api.getMyIssues(),
      api.getNotifications(),
    ]);
    setUser(meRes.user);
    setBookings(bkgRes.bookings);
    setIssues(issRes.issues);
    setNotifications(ntfRes.notifications);
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      await refreshPublic();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'FASTGO could not load booking data.', true);
    }
    if (getStoredToken()) {
      try {
        const meRes = await api.me();
        await refreshUserScope(meRes.user);
      } catch (error) {
        setStoredToken(null);
        setUser(null);
        notify(error instanceof Error ? error.message : 'Your session expired. Please sign in again.', true);
      }
    }
  }, [notify, refreshPublic, refreshUserScope]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const timer = window.setInterval(() => {
      api
        .getNotifications()
        .then((result) => {
          if (active) setNotifications(result.notifications);
        })
        .catch((error: unknown) => {
          if (active) console.error('Notification refresh failed:', error);
        });
    }, 60_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [user?.id]);

  async function handleAuthChange(nextUser: User | null) {
    setUser(nextUser);
    await refreshPublic();
    await refreshUserScope(nextUser);
  }

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const supportPhone = supportConfig?.phone ?? FASTGO_BOOKING_PHONE_DISPLAY;
  const supportTel = supportPhone.replace(/[^\d+]/g, '');
  const supportWhatsApp = supportConfig?.whatsappUrl ?? FASTGO_WHATSAPP_URL;

  function goToSupport() {
    setPage('user');
    window.setTimeout(() => {
      document.getElementById('support-ticket-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 0);
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <img className="brand-logo" src="/fastgo-logo.jpeg" alt="FASTGO" />
          <span className="brand-tagline">Scooty & bike rentals · Semiliguda</span>
        </div>

        <nav className="nav-tabs">
          <button
            className={`nav-tab ${page === 'map' ? 'active' : ''}`}
            onClick={() => setPage('map')}
          >
            <Map size={16} /> Find a ride
          </button>
          <button
            className={`nav-tab ${page === 'user' ? 'active' : ''}`}
            onClick={() => setPage('user')}
          >
            <UserIcon size={16} /> Account & KYC{unreadCount > 0 ? ` (${unreadCount})` : ''}
          </button>
          <button className="nav-tab" onClick={goToSupport}>
            <MessageCircle size={16} /> Support
          </button>
          {user?.role === 'partner_owner' && (
            <button
              className={`nav-tab ${page === 'partner' ? 'active' : ''}`}
              onClick={() => setPage('partner')}
            >
              <BikeIcon size={16} /> Partner bookings
            </button>
          )}
          <button
            className={`nav-tab ${page === 'admin' ? 'active' : ''}`}
            onClick={() => setPage('admin')}
          >
            <ShieldCheck size={16} /> Admin Dashboard
          </button>
        </nav>

        <div className="topbar-contact">
          <a href={`tel:${supportTel}`} aria-label={`Call FASTGO at ${supportPhone}`}>
            <Phone size={15} /> <span>Call FASTGO</span>
          </a>
          <a href={supportWhatsApp} target="_blank" rel="noreferrer" aria-label="WhatsApp FASTGO">
            <MessageCircle size={15} /> <span>WhatsApp</span>
          </a>
        </div>

        <div className="user-chip">
          {user ? (
            <button className="btn btn-sm" onClick={() => setPage('user')}>
              <span>{user.name}</span>
            </button>
          ) : (
            <button className="btn btn-primary btn-sm" onClick={() => setPage('user')}>
              Sign In
            </button>
          )}
        </div>
      </header>

      {publicLoading && bikes.length === 0 && (
        <div className="page-container" role="status">Loading FASTGO bikes and booking options…</div>
      )}
      {!publicLoading && publicLoadError && bikes.length === 0 && (
        <div className="page-container">
          <div className="card">
            <h2>FASTGO is temporarily unavailable</h2>
            <p className="muted">{publicLoadError}</p>
            <button className="btn btn-primary" onClick={() => void refreshAll()}>Try again</button>
          </div>
        </div>
      )}

      <main className="main-area">
        {page === 'map' && !publicLoading && !publicLoadError && (
          <MapExplorer
            user={user}
            bikes={bikes}
            stations={stations}
            promos={promos}
            bookings={bookings}
            reviews={reviews}
            pricingConfig={pricingConfig}
            supportConfig={supportConfig}
            onRefresh={refreshAll}
            onNotify={notify}
            onGoToUserPanel={() => setPage('user')}
            onGoToSupport={goToSupport}
          />
        )}
        {page === 'user' && (
          <UserPanel
            user={user}
            bookings={bookings}
            issues={issues}
            notifications={notifications}
            supportConfig={supportConfig}
            onAuthChange={handleAuthChange}
            onRefresh={refreshAll}
            onNotify={notify}
          />
        )}
        {page === 'partner' && <PartnerPanel user={user} onNotify={notify} />}
        {page === 'admin' && (
          <AdminPanel
            user={user}
            bikes={bikes}
            stations={stations}
            promos={promos}
            pricingConfig={pricingConfig}
            onAuthChange={handleAuthChange}
            onRefreshFleet={refreshPublic}
            onNotify={notify}
          />
        )}
      </main>

      {toast && (
        <div className={`toast ${toast.isError ? 'error' : ''}`}>{toast.msg}</div>
      )}
    </div>
  );
}
