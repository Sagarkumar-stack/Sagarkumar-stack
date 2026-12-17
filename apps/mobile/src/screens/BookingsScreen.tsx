import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { formatCurrency, type Booking } from '@fastgo/shared';

interface BookingsScreenProps {
  bookings: Booking[];
  onGoHome: () => void;
  onGoToSupport: () => void;
}

export function BookingsScreen({ bookings, onGoHome, onGoToSupport }: BookingsScreenProps) {
  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <View>
        <Text style={styles.eyebrow}>YOUR FASTGO RIDES</Text>
        <Text style={styles.title}>Bookings</Text>
      </View>
      {bookings.length === 0 ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>No bookings yet</Text>
          <Text style={styles.sub}>Choose a scooty or bike and your booking details will appear here.</Text>
          <Pressable style={styles.primaryButton} onPress={onGoHome}>
            <Text style={styles.primaryButtonText}>Find a ride</Text>
          </Pressable>
        </View>
      ) : bookings.map((booking) => (
        <View style={styles.card} key={booking.id}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{booking.bikeName}</Text>
              <Text style={styles.sub}>{booking.bikeCode} · {booking.id}</Text>
            </View>
            <Text style={[
              styles.status,
              booking.status === 'completed' ? styles.statusDone : booking.status === 'cancelled' || booking.status === 'rejected' ? styles.statusClosed : styles.statusPending,
            ]}>
              {booking.status === 'pending_approval'
                ? 'Pending approval'
                : booking.status.replaceAll('_', ' ')}
            </Text>
          </View>
          <Text style={styles.sub}>
            {new Date(booking.pickupTime).toLocaleString('en-IN')} →{' '}
            {new Date(booking.returnTime).toLocaleString('en-IN')}
          </Text>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Rental · {booking.quantity} × {booking.rentalPlan}</Text>
            <Text style={styles.summaryValue}>{formatCurrency(booking.totalPayable)}</Text>
          </View>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Refundable deposit · {booking.depositStatus.replaceAll('_', ' ')}</Text>
            <Text style={styles.summaryValue}>{formatCurrency(booking.depositAmount)}</Text>
          </View>
          <Text style={styles.sub}>
            Payment: {booking.paymentStatus} · Pickup: {booking.fulfillmentType === 'hub_pickup' ? 'Semiliguda Bus Stand' : 'Doorstep delivery'}
          </Text>
          <Pressable style={styles.secondaryButton} onPress={onGoToSupport}>
            <Text style={styles.secondaryButtonText}>Need help with this booking?</Text>
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: '#F3F6FA' },
  content: { padding: 16, gap: 13, paddingBottom: 28 },
  eyebrow: { color: '#A27A00', fontSize: 10, fontWeight: '900', letterSpacing: 1 },
  title: { color: '#101B33', fontSize: 25, fontWeight: '900', marginTop: 3 },
  card: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E1E6EF', borderRadius: 18, padding: 15, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  cardTitle: { color: '#101B33', fontSize: 15, fontWeight: '900' },
  sub: { color: '#64748B', fontSize: 12, lineHeight: 18 },
  status: { fontSize: 10, fontWeight: '800', textTransform: 'capitalize', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 99, overflow: 'hidden' },
  statusDone: { backgroundColor: '#E8F7EE', color: '#176B3A' },
  statusClosed: { backgroundColor: '#FCE8E8', color: '#9B2C2C' },
  statusPending: { backgroundColor: '#FFF4C2', color: '#7A5A00' },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  summaryLabel: { color: '#64748B', fontSize: 12 },
  summaryValue: { color: '#101B33', fontSize: 12, fontWeight: '800' },
  primaryButton: { backgroundColor: '#FFC928', borderRadius: 11, padding: 12, alignItems: 'center' },
  primaryButtonText: { color: '#101B33', fontWeight: '900' },
  secondaryButton: { alignSelf: 'flex-start', borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10, backgroundColor: '#F1F5F9' },
  secondaryButtonText: { color: '#101B33', fontWeight: '700', fontSize: 12 },
});
