import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { formatCurrency, type Booking, type NotificationItem, type User } from '@fastgo/shared';
import { mobileApi, setMobileToken } from '../api';

interface UserPanelScreenProps {
  user: User | null;
  bookings: Booking[];
  notifications: NotificationItem[];
  onAuthChange: (user: User | null) => Promise<void>;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

export function UserPanelScreen({
  user,
  bookings,
  notifications,
  onAuthChange,
  onRefresh,
  onToast,
}: UserPanelScreenProps) {
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [accountNotice, setAccountNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [idDocumentType, setIdDocumentType] = useState<
    'Driver License' | 'Passport' | 'National ID'
  >('Driver License');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [licenseExpiry, setLicenseExpiry] = useState('2029-12-31');

  async function handleAuthSubmit() {
    setBusy(true);
    setAccountNotice('');
    try {
      if (authMode === 'register') {
        const result = await mobileApi.register({ name, email, phone, password });
        setEmail(result.email);
        setPassword('');
        setAuthMode('login');
        setAccountNotice('Account created. Check your email and verify your address before signing in.');
      } else if (authMode === 'forgot') {
        const result = await mobileApi.requestPasswordReset(email);
        setAccountNotice(result.message);
        onToast('If your account exists, password reset instructions are on the way.');
      } else {
        const res = await mobileApi.login(email, password);
        setMobileToken(res.token);
        await onAuthChange(res.user);
        onToast(`Signed in as ${res.user.name}`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Authentication failed';
      setAccountNotice(message);
      onToast(message, true);
    } finally {
      setBusy(false);
    }
  }

  if (!user) {
    return (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <Text style={styles.title}>FASTGO Customer Account</Text>
          <Text style={styles.sub}>Create your account, verify your email, then submit your ID type and driving licence details before booking.</Text>
          <View style={styles.row}>
            <Pressable style={authMode === 'login' ? styles.btnPrimary : styles.btnSecondary} onPress={() => setAuthMode('login')}>
              <Text style={authMode === 'login' ? styles.btnPrimaryText : styles.btnText}>Sign In</Text>
            </Pressable>
            <Pressable style={authMode === 'register' ? styles.btnPrimary : styles.btnSecondary} onPress={() => setAuthMode('register')}>
              <Text style={authMode === 'register' ? styles.btnPrimaryText : styles.btnText}>Create Account</Text>
            </Pressable>
          </View>
          {authMode === 'register' && (
            <>
              <TextInput style={styles.input} placeholder="Full name" placeholderTextColor="#64748b" value={name} onChangeText={setName} autoComplete="name" />
              <TextInput style={styles.input} placeholder="Phone number" placeholderTextColor="#64748b" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
            </>
          )}
          <TextInput
            style={styles.input}
            placeholder="Email"
            placeholderTextColor="#64748b"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
          />
          {authMode !== 'forgot' && (
            <TextInput
              style={styles.input}
              placeholder={authMode === 'register' ? 'Password (10+ characters)' : 'Password'}
              placeholderTextColor="#64748b"
              secureTextEntry
              value={password}
              onChangeText={setPassword}
              autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
            />
          )}
          {accountNotice ? <Text style={styles.sub}>{accountNotice}</Text> : null}
          <Pressable style={styles.btnPrimary} disabled={busy} onPress={() => void handleAuthSubmit()}>
            <Text style={styles.btnPrimaryText}>
              {busy ? 'Please wait…' : authMode === 'register' ? 'Create account' : authMode === 'forgot' ? 'Send reset link' : 'Sign in'}
            </Text>
          </Pressable>
          <View style={styles.row}>
            {authMode !== 'forgot' ? (
              <Pressable style={styles.btnSecondary} onPress={() => setAuthMode('forgot')}>
                <Text style={styles.btnText}>Forgot password?</Text>
              </Pressable>
            ) : (
              <Pressable style={styles.btnSecondary} onPress={() => setAuthMode('login')}>
                <Text style={styles.btnText}>Back to sign in</Text>
              </Pressable>
            )}
            {accountNotice.includes('Verify your email') && (
              <Pressable
                style={styles.btnSecondary}
                disabled={busy}
                onPress={async () => {
                  setBusy(true);
                  try {
                    const result = await mobileApi.resendVerification(email);
                    setAccountNotice(result.message);
                  } catch (error) {
                    setAccountNotice(error instanceof Error ? error.message : 'Could not resend verification email.');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <Text style={styles.btnText}>Resend verification</Text>
              </Pressable>
            )}
          </View>
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text style={styles.title}>{user.name}</Text>
        <Text style={styles.sub}>
          {user.email} · Email: {user.emailVerified ? 'VERIFIED' : 'PENDING'} · KYC: {user.kycStatus.toUpperCase()}
        </Text>
        <View style={styles.row}>
          <Pressable
            style={styles.btnDanger}
            onPress={async () => {
              let remoteRevoked = true;
              try {
                await mobileApi.logout();
              } catch (error) {
                remoteRevoked = false;
                onToast(error instanceof Error ? `Signed out here, but the server could not revoke the session: ${error.message}` : 'Signed out here, but the server could not revoke the session.', true);
              }
              setMobileToken(null);
              await onAuthChange(null);
              if (remoteRevoked) onToast('Signed out.');
            }}
          >
            <Text style={styles.btnText}>Sign Out</Text>
          </Pressable>
          <Pressable
            style={styles.btnDanger}
            onPress={() => Alert.alert(
              'Delete FASTGO account?',
              'Your personal details will be anonymized and your sessions revoked.',
              [
                { text: 'Keep account', style: 'cancel' },
                {
                  text: 'Delete account',
                  style: 'destructive',
                  onPress: async () => {
                    try {
                      const result = await mobileApi.deleteAccount();
                      setMobileToken(null);
                      await onAuthChange(null);
                      onToast(result.message);
                    } catch (error) {
                      onToast(error instanceof Error ? error.message : 'Could not delete the account.', true);
                    }
                  },
                },
              ],
            )}
          >
            <Text style={styles.btnText}>Delete Account</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>Notifications ({notifications.filter((n) => !n.isRead).length} unread)</Text>
        {notifications.slice(0, 4).map((n) => (
          <View key={n.id} style={styles.bookingRow}>
            <Text style={styles.bookingTitle}>{n.title}</Text>
            <Text style={styles.sub}>{n.message}</Text>
          </View>
        ))}
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>WhatsApp payment</Text>
        <Text style={styles.sub}>
          Booking requests are reserved in the app. Arrange payment through WhatsApp; FASTGO staff
          manually confirms receipt before approving the booking.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>ID & Driving Licence KYC</Text>
        <Text style={styles.sub}>Submit your ID type and driving licence details for admin verification before booking.</Text>
        <View style={styles.row}>
          {(['Driver License', 'Passport', 'National ID'] as const).map((type) => (
            <Pressable
              key={type}
              style={styles.btnSecondary}
              onPress={() => setIdDocumentType(type)}
            >
              <Text style={styles.btnText}>
                {idDocumentType === type ? `✓ ${type}` : type}
              </Text>
            </Pressable>
          ))}
        </View>
        <TextInput
          style={styles.input}
          placeholder="Licence Number (e.g. CA-DL-441122)"
          placeholderTextColor="#64748b"
          value={licenseNumber}
          onChangeText={setLicenseNumber}
        />
        <TextInput
          style={styles.input}
          placeholder="Expiry (YYYY-MM-DD)"
          placeholderTextColor="#64748b"
          value={licenseExpiry}
          onChangeText={setLicenseExpiry}
        />
        <Pressable
          style={styles.btnPrimary}
          onPress={async () => {
            if (!licenseNumber.trim()) {
              onToast('Enter your driving licence details.', true);
              return;
            }
            const res = await mobileApi.submitKyc({
              idDocumentType,
              licenseNumber: licenseNumber.trim(),
              licenseExpiry: licenseExpiry.trim(),
            });
            await onAuthChange(res.user);
            setLicenseNumber('');
            onToast('KYC submitted for review');
          }}
        >
          <Text style={styles.btnPrimaryText}>Submit KYC</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>My Rentals & Deposits ({bookings.length})</Text>
        {bookings.map((b) => (
          <View key={b.id} style={styles.bookingRow}>
            <Text style={styles.bookingTitle}>
              {b.bikeCode} — {b.bikeName}
            </Text>
            <Text style={styles.sub}>
              {b.status === 'pending_approval'
                ? `Awaiting ${b.approvalAuthority === 'partner_owner' ? 'partner owner' : 'FASTGO'} approval`
                : b.status.replace('_', ' ')} · {b.quantity}x {b.rentalPlan} ·{' '}
              {formatCurrency(b.totalPayable)}
            </Text>
            <Text style={styles.sub}>
              {b.paymentMethod === 'whatsapp' ? 'WhatsApp payment' : 'Previous payment'}: {b.paymentStatus} · Deposit: {b.depositStatus} (
              {formatCurrency(b.depositAmount)}) · Delivery: {b.deliveryStatus}
            </Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: '#F3F6FA' },
  content: { padding: 14, gap: 12, paddingBottom: 40 },
  card: {
    backgroundColor: '#FFFFFF',
    borderColor: '#D8E0EB',
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  title: { color: '#101B33', fontWeight: '800', fontSize: 16 },
  sub: { color: '#64748B', fontSize: 13 },
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  input: {
    backgroundColor: '#FFFFFF',
    borderColor: '#D8E0EB',
    borderWidth: 1,
    borderRadius: 10,
    color: '#101B33',
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  btnPrimary: {
    backgroundColor: '#FFC928',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  btnPrimaryText: { color: '#101B33', fontWeight: '800' },
  btnSecondary: {
    backgroundColor: '#FFFFFF',
    borderColor: '#D8E0EB',
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  btnDanger: {
    backgroundColor: '#7f1d1d',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
  },
  btnText: { color: '#101B33', fontWeight: '700' },
  bookingRow: {
    borderTopWidth: 1,
    borderTopColor: '#D8E0EB',
    paddingTop: 8,
    gap: 2,
  },
  bookingTitle: { color: '#101B33', fontWeight: '700' },
});
