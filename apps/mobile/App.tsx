import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { findVehicleImage } from '@fastgo/shared';
import type {
  Bike,
  Booking,
  CentralPricingConfig,
  NotificationItem,
  PromoCode,
  Station,
  SupportConfig,
  SupportIssue,
  User,
} from '@fastgo/shared';
import { getMobileToken, mobileApi, setMobileToken } from './src/api';
import { BookingsScreen } from './src/screens/BookingsScreen';
import { MapBookingScreen } from './src/screens/MapBookingScreen';
import { SupportScreen } from './src/screens/SupportScreen';
import { UserPanelScreen } from './src/screens/UserPanelScreen';

type Tab = 'home' | 'bookings' | 'support' | 'profile';

export default function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [user, setUser] = useState<User | null>(null);
  const [bikes, setBikes] = useState<Bike[]>([]);
  const [stations, setStations] = useState<Station[]>([]);
  const [promos, setPromos] = useState<PromoCode[]>([]);
  const [pricingConfig, setPricingConfig] = useState<CentralPricingConfig | null>(null);
  const [supportConfig, setSupportConfig] = useState<SupportConfig | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [issues, setIssues] = useState<SupportIssue[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [toast, setToast] = useState<{ msg: string; isError: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const showToast = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
    setTimeout(() => setToast(null), 3000);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [bRes, sRes, pRes, cRes, supportRes] = await Promise.all([
        mobileApi.getBikes(),
        mobileApi.getStations(),
        mobileApi.getPromos(),
        mobileApi.getPricingConfig(),
        mobileApi.getSupportConfig(),
      ]);
      let images: Awaited<ReturnType<typeof mobileApi.getVehicleImages>>['images'] = [];
      try {
        images = (await mobileApi.getVehicleImages()).images;
      } catch (error) {
        console.error('Licensed vehicle photos could not be loaded:', error);
        showToast('Vehicle photos are temporarily unavailable; showing FASTGO placeholders.', true);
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
      setSupportConfig(supportRes.supportConfig);

    } catch (error) {
      const message = error instanceof Error ? error.message : 'FASTGO could not load booking data.';
      setLoadError(message);
      showToast(message, true);
    } finally {
      setLoading(false);
    }

    if (getMobileToken()) {
      try {
        const [meRes, bkgRes, ntfRes, issRes] = await Promise.all([
          mobileApi.me(),
          mobileApi.getMyBookings(),
          mobileApi.getNotifications(),
          mobileApi.getMyIssues(),
        ]);
        setUser(meRes.user);
        setBookings(bkgRes.bookings);
        setNotifications(ntfRes.notifications);
        setIssues(issRes.issues);
      } catch (error) {
        setMobileToken(null);
        setUser(null);
        setBookings([]);
        setNotifications([]);
        setIssues([]);
        showToast(error instanceof Error ? error.message : 'Your session expired. Please sign in again.', true);
      }
    } else {
      setBookings([]);
      setNotifications([]);
      setIssues([]);
      setUser(null);
    }
  }, [showToast]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const timer = setInterval(() => {
      mobileApi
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
      clearInterval(timer);
    };
  }, [user?.id]);

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <View style={styles.headerBrand}>
          <Image
            source={require('./assets/fastgo-logo.jpeg')}
            style={styles.brandLogo}
            accessibilityLabel="FASTGO logo"
          />
          <View>
            <Text style={styles.brand}>FASTGO</Text>
            <Text style={styles.tagline}>Scooty & bike rentals</Text>
          </View>
        </View>
        <Text style={styles.location}>
          {user ? user.name : 'Koraput, Odisha'}
        </Text>
      </View>

      <View style={styles.body}>
        {tab === 'home' && loading && bikes.length === 0 && (
          <View style={styles.stateCard}>
            <Text style={styles.stateTitle}>Loading FASTGO bikes…</Text>
          </View>
        )}
        {tab === 'home' && !loading && loadError && bikes.length === 0 && (
          <View style={styles.stateCard}>
            <Text style={styles.stateTitle}>FASTGO is temporarily unavailable</Text>
            <Text style={styles.stateText}>{loadError}</Text>
            <Pressable style={styles.retryButton} onPress={() => void refresh()}>
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        )}
        {tab === 'home' && !loadError && !loading && (
          <MapBookingScreen
            user={user}
            bikes={bikes}
            stations={stations}
            promos={promos}
            bookings={bookings}
            pricingConfig={pricingConfig}
            onRefresh={refresh}
            onToast={showToast}
            onGoToUser={() => setTab('profile')}
          />
        )}
        {tab === 'bookings' && (
          <BookingsScreen
            bookings={bookings}
            onGoHome={() => setTab('home')}
            onGoToSupport={() => setTab('support')}
          />
        )}
        {tab === 'profile' && (
          <UserPanelScreen
            user={user}
            bookings={bookings}
            notifications={notifications}
            onAuthChange={async (u) => {
              setUser(u);
              await refresh();
            }}
            onRefresh={refresh}
            onToast={showToast}
          />
        )}
        {tab === 'support' && (
          <SupportScreen
            user={user}
            bookings={bookings}
            issues={issues}
            supportConfig={supportConfig}
            onRefresh={refresh}
            onToast={showToast}
            onGoToAccount={() => setTab('profile')}
          />
        )}
      </View>

      {toast && (
        <View style={[styles.toast, toast.isError && styles.toastError]}>
          <Text style={styles.toastText}>{toast.msg}</Text>
        </View>
      )}

      <View style={styles.tabbar}>
        {([
          ['home', 'Home', 'home-outline'],
          ['bookings', 'Bookings', 'calendar-outline'],
          ['support', 'Support', 'headset-outline'],
          ['profile', 'Profile', 'person-outline'],
        ] as const).map(([key, label, icon]) => (
          <Pressable key={key} style={styles.tabBtn} onPress={() => setTab(key)}>
            <Ionicons
              name={icon}
              size={21}
              color={tab === key ? '#FFC928' : '#C7D1E1'}
            />
            <Text style={[styles.tabText, tab === key && styles.tabTextActive]}>
              {label}
            </Text>
            {tab === key && <View style={styles.tabIndicator} />}
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F3F6FA' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#071A39',
  },
  headerBrand: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  brandLogo: { width: 43, height: 43, borderRadius: 12 },
  brand: { color: '#FFFFFF', fontWeight: '900', fontSize: 17, letterSpacing: 0.7 },
  tagline: { color: '#C7D1E1', fontSize: 10, fontWeight: '600' },
  location: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  body: { flex: 1 },
  stateCard: { margin: 18, padding: 18, borderRadius: 16, backgroundColor: '#FFFFFF', gap: 8 },
  stateTitle: { color: '#101B33', fontWeight: '800', fontSize: 17 },
  stateText: { color: '#64748B', fontSize: 14 },
  retryButton: { backgroundColor: '#101B33', padding: 12, borderRadius: 10, alignSelf: 'flex-start' },
  retryText: { color: '#FFFFFF', fontWeight: '700' },
  tabbar: {
    flexDirection: 'row',
    backgroundColor: '#071A39',
    paddingHorizontal: 6,
    paddingTop: 7,
    paddingBottom: 8,
  },
  tabBtn: {
    flex: 1,
    minHeight: 49,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  tabIndicator: { position: 'absolute', bottom: -8, width: 32, height: 3, borderRadius: 3, backgroundColor: '#FFC928' },
  tabText: { color: '#C7D1E1', fontWeight: '600', fontSize: 10 },
  tabTextActive: { color: '#FFC928', fontWeight: '800' },
  toast: {
    position: 'absolute',
    bottom: 72,
    left: 16,
    right: 16,
    backgroundColor: '#101B33',
    borderColor: '#FFC928',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
  },
  toastError: { borderColor: '#ef4444' },
  toastText: { color: '#FFFFFF', textAlign: 'center', fontWeight: '600' },
});
