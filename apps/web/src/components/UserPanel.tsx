import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  Eye,
  EyeOff,
  LogIn,
  LogOut,
  Mail,
  Phone,
  ShieldCheck,
  Truck,
  UserCheck,
} from 'lucide-react';
import {
  FASTGO_BOOKING_PHONE_DISPLAY,
  FASTGO_WHATSAPP_URL,
  formatCurrency,
  type Booking,
  type NotificationItem,
  type SupportConfig,
  type SupportIssue,
  type User,
} from '@fastgo/shared';
import { api, setStoredToken } from '../api';

interface UserPanelProps {
  user: User | null;
  bookings: Booking[];
  issues: SupportIssue[];
  notifications: NotificationItem[];
  supportConfig: SupportConfig | null;
  onAuthChange: (user: User | null) => Promise<void>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function UserPanel({
  user,
  bookings,
  issues,
  notifications,
  supportConfig,
  onAuthChange,
  onRefresh,
  onNotify,
}: UserPanelProps) {
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'forgot' | 'reset'>(
    window.location.pathname === '/reset-password' ? 'reset' : 'login',
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetToken, setResetToken] = useState(
    new URLSearchParams(window.location.search).get('token') ?? '',
  );
  const [accountNotice, setAccountNotice] = useState('');
  const [verificationPreviewUrl, setVerificationPreviewUrl] = useState('');
  const [previewLinkLabel, setPreviewLinkLabel] = useState('Open development email verification');
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');

  const [docType, setDocType] = useState<'Driver License' | 'Passport' | 'National ID'>(
    'Driver License',
  );
  const [licenseNumber, setLicenseNumber] = useState('');
  const [licenseExpiry, setLicenseExpiry] = useState('2029-12-31');

  const [issueBookingId, setIssueBookingId] = useState('');
  const [issueCategory, setIssueCategory] = useState<SupportIssue['category']>('booking_confirmation');
  const [issueSubject, setIssueSubject] = useState('');
  const [issueDesc, setIssueDesc] = useState('');
  const [issueAttachment, setIssueAttachment] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('token');
    if (window.location.pathname === '/verify-email' && token) {
      setBusy(true);
      api.verifyEmail(token)
        .then((result) => {
          setAccountNotice(result.message);
          setVerificationPreviewUrl('');
          setAuthMode('login');
          window.history.replaceState({}, '', '/');
        })
        .catch((error: unknown) => {
          setAccountNotice(error instanceof Error ? error.message : 'Email verification failed.');
        })
        .finally(() => setBusy(false));
    }
  }, []);

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      setAccountNotice('');
      setVerificationPreviewUrl('');
      if (authMode === 'register') {
        const normalizedEmail = email.trim().toLowerCase();
        const result = await api.register({ name: name.trim(), email: normalizedEmail, phone: phone.trim(), password });
        setEmail(result.email);
        setPassword('');
        setAuthMode('login');
        setVerificationPreviewUrl(result.developmentVerificationUrl ?? '');
        setPreviewLinkLabel('Open development email verification');
        setAccountNotice(
          result.developmentVerificationUrl
            ? 'Account created. Open the development verification link below to activate your account.'
            : 'Account created. Check your email and verify your address before signing in.',
        );
      } else if (authMode === 'forgot') {
        const result = await api.requestPasswordReset(email.trim().toLowerCase());
        setAccountNotice(result.message);
        setVerificationPreviewUrl(result.developmentResetUrl ?? '');
        setPreviewLinkLabel('Open development password-reset link');
        setAuthMode('login');
      } else if (authMode === 'reset') {
        const result = await api.resetPassword(resetToken, resetPassword);
        setAccountNotice(result.message);
        setPassword('');
        setResetPassword('');
        setAuthMode('login');
        window.history.replaceState({}, '', '/');
      } else {
        const res = await api.login(email.trim().toLowerCase(), password);
        setStoredToken(res.token);
        await onAuthChange(res.user);
        onNotify(`Welcome, ${res.user.name}!`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Authentication failed';
      setAccountNotice(message);
      onNotify(message, true);
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    let remoteRevoked = true;
    try {
      await api.logout();
    } catch (error) {
      remoteRevoked = false;
      onNotify(error instanceof Error ? `Signed out here, but the server could not revoke the session: ${error.message}` : 'Signed out here, but the server could not revoke the session.', true);
    }
    setStoredToken(null);
    await onAuthChange(null);
    if (remoteRevoked) onNotify('Signed out.');
  }

  async function handleDeleteAccount() {
    if (!window.confirm('Delete your FASTGO account? Your personal details will be anonymized and your sessions revoked.')) return;
    setBusy(true);
    try {
      const result = await api.deleteAccount();
      setStoredToken(null);
      await onAuthChange(null);
      onNotify(result.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete the account.', true);
    } finally {
      setBusy(false);
    }
  }

  async function handleKycSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.submitKyc({
        idDocumentType: docType,
        licenseNumber,
        licenseExpiry,
      });
      await onAuthChange(res.user);
      setLicenseNumber('');
      onNotify('KYC & Driving Licence submitted for admin verification.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'KYC submission failed', true);
    } finally {
      setBusy(false);
    }
  }

  async function handleIssueSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.createIssue({
        bookingId: issueBookingId || null,
        category: issueCategory,
        subject: issueSubject,
        description: issueDesc,
        attachmentData: issueAttachment,
      });
      setIssueBookingId('');
      setIssueSubject('');
      setIssueDesc('');
      setIssueAttachment(null);
      await onRefresh();
      onNotify('Support ticket created.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not submit issue', true);
    } finally {
      setBusy(false);
    }
  }

  function handleIssueAttachment(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      onNotify('Please attach a JPG, PNG, or WebP image.', true);
      event.target.value = '';
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      onNotify('Image attachments must be smaller than 4 MB.', true);
      event.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setIssueAttachment(reader.result);
      else onNotify('Could not read the selected image.', true);
    };
    reader.onerror = () => onNotify('Could not read the selected image.', true);
    reader.readAsDataURL(file);
  }

  async function handleIssueReply(issueId: string) {
    const message = replyDrafts[issueId]?.trim();
    if (!message) return;
    setBusy(true);
    try {
      await api.replyToIssue(issueId, message);
      setReplyDrafts((drafts) => ({ ...drafts, [issueId]: '' }));
      await onRefresh();
      onNotify('Reply added to your support ticket.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not send your reply', true);
    } finally {
      setBusy(false);
    }
  }

  const supportPhone = supportConfig?.phone ?? FASTGO_BOOKING_PHONE_DISPLAY;
  const supportTel = supportPhone.replace(/[^\d+]/g, '');
  const supportWhatsApp = supportConfig?.whatsappUrl ?? FASTGO_WHATSAPP_URL;

  if (!user) {
    return (
      <main className="auth-page">
        <section className="auth-shell" aria-label="FASTGO account access">
          <aside className="auth-showcase">
            <div className="auth-showcase-brand">
              <img src="/fastgo-logo.jpeg" alt="FASTGO" />
              <span>FASTGO</span>
            </div>
            <div className="auth-showcase-copy">
              <span className="auth-eyebrow">SEMILIGUDA RIDES</span>
              <h1>Your next ride starts here.</h1>
              <p>Sign in securely to manage bookings, KYC, WhatsApp payments, and live rental history.</p>
            </div>
            <div className="auth-benefits">
              <div><ShieldCheck size={18} /><span><strong>Secure account</strong><small>Protected API authentication</small></span></div>
              <div><Phone size={18} /><span><strong>WhatsApp payments</strong><small>Staff confirms payments manually</small></span></div>
              <div><CheckCircle2 size={18} /><span><strong>Instant updates</strong><small>Booking and return notifications</small></span></div>
            </div>
          </aside>

          <div className="auth-card">
            <div className="auth-card-header">
              <span className="auth-eyebrow">
                {authMode === 'register' ? 'NEW ACCOUNT' : authMode === 'forgot' ? 'ACCOUNT RECOVERY' : authMode === 'reset' ? 'RESET PASSWORD' : 'WELCOME BACK'}
              </span>
              <h2>
                {authMode === 'register'
                  ? 'Create your FASTGO account'
                  : authMode === 'forgot'
                    ? 'Recover your password'
                    : authMode === 'reset'
                      ? 'Choose a new password'
                      : 'Sign in to FASTGO'}
              </h2>
              <p>
                {authMode === 'register'
                  ? 'Use a valid email and a secure 10-character password.'
                  : authMode === 'forgot'
                    ? 'We will send recovery instructions to your registered email.'
                    : authMode === 'reset'
                      ? 'Enter and save your replacement password.'
                      : 'Enter your account credentials to continue.'}
              </p>
            </div>

            {(authMode === 'login' || authMode === 'register') && (
              <div className="auth-mode-switch" role="tablist" aria-label="Authentication mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={authMode === 'login'}
                  className={authMode === 'login' ? 'active' : ''}
                  onClick={() => { setAuthMode('login'); setAccountNotice(''); }}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={authMode === 'register'}
                  className={authMode === 'register' ? 'active' : ''}
                  onClick={() => { setAuthMode('register'); setAccountNotice(''); }}
                >
                  Create account
                </button>
              </div>
            )}

            <form className="auth-form" onSubmit={handleAuthSubmit}>
              {authMode === 'register' && (
                <div className="auth-grid">
                  <label className="auth-field">
                    <span>Full name</span>
                    <div className="auth-input-wrap">
                      <UserCheck size={17} />
                      <input
                        placeholder="Enter your full name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        autoComplete="name"
                        required
                      />
                    </div>
                  </label>
                  <label className="auth-field">
                    <span>Phone number</span>
                    <div className="auth-input-wrap">
                      <Phone size={17} />
                      <input
                        placeholder="+91 91243 14053"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        autoComplete="tel"
                        required
                      />
                    </div>
                  </label>
                </div>
              )}

              {authMode !== 'reset' && (
                <label className="auth-field">
                  <span>Email address</span>
                  <div className="auth-input-wrap">
                    <Mail size={17} />
                    <input
                      type="email"
                      placeholder="you@example.com"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                  </div>
                </label>
              )}

              {(authMode === 'login' || authMode === 'register') && (
                <label className="auth-field">
                  <span>{authMode === 'register' ? 'Create password' : 'Password'}</span>
                  <div className="auth-input-wrap">
                    <ShieldCheck size={17} />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      placeholder={authMode === 'register' ? 'At least 10 characters' : 'Enter your password'}
                      autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                      minLength={authMode === 'register' ? 10 : undefined}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                    />
                    <button
                      className="auth-password-toggle"
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((visible) => !visible)}
                    >
                      {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                </label>
              )}

              {authMode === 'reset' && (
                <label className="auth-field">
                  <span>New password</span>
                  <div className="auth-input-wrap">
                    <ShieldCheck size={17} />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      placeholder="At least 10 characters"
                      autoComplete="new-password"
                      minLength={10}
                      value={resetPassword}
                      onChange={(e) => setResetPassword(e.target.value)}
                      required
                    />
                    <button
                      className="auth-password-toggle"
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((visible) => !visible)}
                    >
                      {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                </label>
              )}

              {accountNotice && (
                <div className={`auth-notice ${accountNotice.toLowerCase().includes('invalid') || accountNotice.toLowerCase().includes('failed') ? 'error' : 'success'}`} role="status">
                  {accountNotice.toLowerCase().includes('invalid') || accountNotice.toLowerCase().includes('failed')
                    ? <AlertTriangle size={17} />
                    : <CheckCircle2 size={17} />}
                  <span>{accountNotice}</span>
                </div>
              )}

              {verificationPreviewUrl && (
                <a className="auth-verification-link" href={verificationPreviewUrl}>
                  {previewLinkLabel} <ArrowRight size={16} />
                </a>
              )}
              {authMode === 'reset' && !resetToken && (
                <div className="auth-notice" role="status">
                  <AlertTriangle size={17} />
                  <span>Open the password-reset link from your email to continue.</span>
                </div>
              )}

              <button className="auth-submit" type="submit" disabled={busy}>
                {busy ? <span className="auth-spinner" aria-hidden="true" /> : <LogIn size={17} />}
                {busy
                  ? 'Please wait…'
                  : authMode === 'register'
                    ? 'Create secure account'
                    : authMode === 'forgot'
                      ? 'Send recovery link'
                      : authMode === 'reset'
                        ? 'Update password'
                        : 'Sign in securely'}
                {!busy && <ArrowRight size={17} />}
              </button>
            </form>

            {authMode === 'login' && (
              <div className="auth-secondary-actions">
                <button type="button" onClick={() => { setAuthMode('forgot'); setAccountNotice(''); setVerificationPreviewUrl(''); }}>
                  Forgot password?
                </button>
                <button
                  type="button"
                  disabled={busy || !email}
                  onClick={async () => {
                    setBusy(true);
                    setAccountNotice('');
                    setVerificationPreviewUrl('');
                    try {
                      const result = await api.resendVerification(email.trim().toLowerCase());
                      setAccountNotice(result.message);
                      setVerificationPreviewUrl(result.developmentVerificationUrl ?? '');
                      setPreviewLinkLabel('Open development email verification');
                    } catch (error) {
                      setAccountNotice(error instanceof Error ? error.message : 'Could not resend verification email.');
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Resend verification
                </button>
              </div>
            )}
            {authMode === 'forgot' && (
              <button className="auth-back" type="button" onClick={() => setAuthMode('login')}>
                <ArrowRight size={16} /> Back to sign in
              </button>
            )}
          </div>
        </section>
      </main>
    );
  }

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <div className="page-container">
      <div className="row-between" style={{ flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0 }}>Customer Panel — {user.name}</h2>
          <div className="muted" style={{ fontSize: '0.88rem' }}>
            {user.email} · {user.phone} · Loyalty Tier:{' '}
            {user.emailVerified ? 'Email verified' : 'Email verification required'} ·{' '}
            {user.totalBookings === 0 ? 'First Booking (20% OFF)' : 'Regular Rider (10% OFF)'}
          </div>
        </div>
        <div className="row">
          {user.role === 'user' && (
            <button className="btn btn-danger btn-sm" disabled={busy} onClick={handleDeleteAccount}>
              Delete account
            </button>
          )}
          <button className="btn btn-sm" disabled={busy} onClick={handleLogout}>
            <LogOut size={15} /> Sign Out
          </button>
        </div>
      </div>

      <div className="card" aria-label="Rental onboarding progress">
        <strong>Rental setup</strong>
        <div className="muted">
          Email {user.emailVerified ? 'verified' : 'needs verification'} · ID and driving licence{' '}
          {user.kycStatus === 'verified' ? 'verified' : user.kycStatus.replace('_', ' ')} ·{' '}
          {user.kycStatus === 'verified' ? 'You can book FASTGO vehicles.' : 'Complete document review before booking.'}
        </div>
      </div>

      {/* KPIs */}
      <div className="grid-cards">
        <div className="card">
          <div className="row muted" style={{ fontSize: '0.82rem' }}>
            <ShieldCheck size={15} /> KYC & Driving Licence
          </div>
          <div className="kpi-value" style={{ fontSize: '1.2rem', marginTop: 8 }}>
            <span
              className={`pill ${
                user.kycStatus === 'verified'
                  ? 'green'
                  : user.kycStatus === 'pending'
                    ? 'amber'
                    : 'red'
              }`}
            >
              {user.kycStatus.toUpperCase()}
            </span>
          </div>
          <div className="muted" style={{ fontSize: '0.78rem', marginTop: 8 }}>
            {user.licenseNumber
              ? `${user.idDocumentType}: ${user.licenseNumber} (Exp ${user.licenseExpiry ?? '—'})`
              : 'Submit licence to unlock motorbikes'}
          </div>
        </div>

        <div className="card">
          <div className="row muted" style={{ fontSize: '0.82rem' }}>
            <Phone size={15} /> WhatsApp Payment
          </div>
          <div className="muted" style={{ fontSize: '0.86rem', marginTop: 8 }}>
            Booking requests are reserved in the app. Arrange payment with FASTGO on WhatsApp; staff
            will manually confirm receipt before approving the booking.
          </div>
        </div>

        <div className="card">
          <div className="row muted" style={{ fontSize: '0.82rem' }}>
            <CheckCircle2 size={15} /> Bookings
          </div>
          <div className="kpi-value">{user.totalBookings}</div>
          <div className="muted" style={{ fontSize: '0.78rem', marginTop: 8 }}>
            Completed: {user.completedBookings}
          </div>
        </div>
      </div>

      {/* Notifications Inbox */}
      <div className="card">
        <div className="row-between" style={{ marginBottom: 10 }}>
          <h3 style={{ margin: 0 }} className="row">
            <Bell size={18} color="#38bdf8" /> Notifications ({unreadCount} unread)
          </h3>
          {unreadCount > 0 && (
            <button
              className="btn btn-sm"
              onClick={async () => {
                await api.markAllNotificationsRead();
                await onRefresh();
              }}
            >
              Mark All Read
            </button>
          )}
        </div>
        {notifications.length === 0 ? (
          <div className="muted" style={{ fontSize: '0.85rem' }}>
            No notifications yet.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {notifications.slice(0, 6).map((n) => (
              <div
                key={n.id}
                className="card-subtle"
                style={{ borderColor: n.isRead ? '#283548' : 'rgba(56,189,248,0.5)' }}
              >
                <div className="row-between">
                  <strong style={{ fontSize: '0.88rem' }}>{n.title}</strong>
                  <span className="pill blue">{n.type}</span>
                </div>
                <div className="muted" style={{ fontSize: '0.82rem', marginTop: 4 }}>
                  {n.message}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid-2">
        {/* KYC Verification Form */}
        <div className="card">
          <h3 style={{ marginTop: 0 }} className="row">
            <UserCheck size={18} color="#FFC928" /> Driving Licence & KYC Verification
          </h3>
          <form onSubmit={handleKycSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <select
              className="select"
              value={docType}
              onChange={(e) =>
                setDocType(e.target.value as 'Driver License' | 'Passport' | 'National ID')
              }
            >
              <option value="Driver License">Driver License</option>
              <option value="Passport">Passport</option>
              <option value="National ID">National ID</option>
            </select>
            <input
              className="input"
              placeholder="Licence / ID Number (e.g. CA-DL-991822)"
              value={licenseNumber}
              onChange={(e) => setLicenseNumber(e.target.value)}
              required
            />
            <div className="row">
              <div style={{ flex: 1 }}>
                <label className="muted" style={{ fontSize: '0.75rem' }}>
                  Expiry Date
                </label>
                <input
                  className="input"
                  type="date"
                  min={new Date().toISOString().slice(0, 10)}
                  value={licenseExpiry}
                  onChange={(e) => setLicenseExpiry(e.target.value)}
                  required
                />
              </div>
            </div>
            <button className="btn btn-primary" type="submit" disabled={busy}>
              <UserCheck size={15} /> Submit for Admin Verification
            </button>
          </form>
        </div>

        {/* Support Issue Form */}
        <div className="card support-request-card" id="support-ticket-form">
          <h3 style={{ marginTop: 0 }} className="row">
            <AlertTriangle size={18} color="#fbbf24" /> Customer Support & Issue Ticket
          </h3>
          <div className="support-inline-contact">
            <span>Support hours: {supportConfig?.supportHours ?? 'Daily, 7:00 AM – 10:00 PM IST'}</span>
            <a href={`tel:${supportTel}`}>Call {supportPhone}</a>
            <a href={supportWhatsApp} target="_blank" rel="noreferrer">WhatsApp FASTGO</a>
          </div>
          <form onSubmit={handleIssueSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <label>
              Select a booking (optional)
              <select
                className="select"
                value={issueBookingId}
                onChange={(e) => setIssueBookingId(e.target.value)}
              >
                <option value="">General request (not linked to a booking)</option>
                {bookings.map((booking) => (
                  <option key={booking.id} value={booking.id}>
                    {booking.id} · {booking.bikeName} · {new Date(booking.pickupTime).toLocaleDateString('en-IN')}
                  </option>
                ))}
              </select>
            </label>
            <label>
              What do you need help with?
              <select
                className="select"
                value={issueCategory}
                onChange={(e) => setIssueCategory(e.target.value as SupportIssue['category'])}
              >
                <option value="booking_confirmation">Booking confirmation</option>
                <option value="vehicle_availability">Vehicle availability</option>
                <option value="payment">Payment problem</option>
                <option value="refund_deposit">Refund / security deposit</option>
                <option value="breakdown_emergency">Vehicle breakdown / emergency</option>
                <option value="late_return_extension">Late return / extension request</option>
                <option value="cancellation">Cancellation</option>
                <option value="complaint">Complaint</option>
                <option value="other">Other</option>
              </select>
            </label>
            <input
              className="input"
              maxLength={120}
              placeholder="Subject"
              value={issueSubject}
              onChange={(e) => setIssueSubject(e.target.value)}
              required
            />
            <textarea
              className="textarea"
              rows={3}
              maxLength={2000}
              placeholder="Describe your request or issue..."
              value={issueDesc}
              onChange={(e) => setIssueDesc(e.target.value)}
              required
            />
            <label>
              Add a photo if it helps (JPG, PNG, or WebP; up to 4 MB)
              <input
                className="input"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleIssueAttachment}
              />
            </label>
            {issueAttachment && (
              <div className="support-attachment-preview">
                <img src={issueAttachment} alt="Selected support attachment preview" />
                <button className="btn btn-sm" type="button" onClick={() => setIssueAttachment(null)}>
                  Remove photo
                </button>
              </div>
            )}
            <button className="btn" type="submit" disabled={busy}>
              Submit Support Ticket
            </button>
          </form>
        </div>
      </div>

      {/* Bookings & Security Deposit Status */}
      <div className="card">
        <h3 style={{ marginTop: 0 }}>My Rentals, Delivery Status & Security Deposits ({bookings.length})</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Vehicle & Plan</th>
                <th>Dates</th>
                <th>Fulfillment</th>
                <th>Approval / Payment</th>
                <th>Security Deposit</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {bookings.map((b) => (
                <tr key={b.id}>
                  <td>
                    <strong>{b.bikeName}</strong> ({b.bikeCode})
                    <div className="muted" style={{ fontSize: '0.76rem' }}>
                      {b.quantity}x {b.rentalPlan} · Offer: {b.offerType.replace('_', ' ')}
                    </div>
                  </td>
                  <td style={{ fontSize: '0.78rem' }}>
                    {new Date(b.pickupTime).toLocaleDateString()} →{' '}
                    {new Date(b.returnTime).toLocaleDateString()}
                  </td>
                  <td>
                    {b.fulfillmentType === 'doorstep_delivery' ? (
                      <div>
                        <span className="pill blue">
                          <Truck size={12} /> {b.deliveryStatus.replaceAll('_', ' ')}
                        </span>
                        <div className="muted" style={{ fontSize: '0.72rem' }}>
                          {b.deliveryAddress}
                        </div>
                      </div>
                    ) : (
                      <span className="pill">Hub Pickup</span>
                    )}
                  </td>
                  <td>
                    <span
                      className={`pill ${
                        b.status === 'completed' || b.status === 'approved'
                          ? 'green'
                          : b.status === 'rejected' || b.status === 'cancelled'
                            ? 'red'
                            : 'amber'
                      }`}
                    >
                      {b.status === 'pending_approval'
                        ? `Awaiting ${b.approvalAuthority === 'partner_owner' ? 'partner owner' : 'FASTGO'} approval`
                        : b.status.replace('_', ' ')}
                    </span>
                    <div style={{ fontWeight: 700, marginTop: 4 }}>
                      {formatCurrency(b.totalPayable)} ·{' '}
                      {b.paymentMethod === 'whatsapp' ? 'WhatsApp payment' : 'Previous payment'}{' '}
                      {b.paymentStatus.replace('_', ' ')}
                    </div>
                  </td>
                  <td>
                    <span className="pill purple">{b.depositStatus.replace('_', ' ')}</span>
                    <div className="muted" style={{ fontSize: '0.74rem', marginTop: 3 }}>
                      Held: {formatCurrency(b.depositAmount)} · Refunded:{' '}
                      {formatCurrency(b.depositRefundedAmount)}
                    </div>
                  </td>
                  <td>
                    {(b.status === 'pending_approval' || b.status === 'approved') && (
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={async () => {
                          await api.cancelBooking(b.id);
                          await onRefresh();
                          onNotify('Booking cancelled. Check its payment status for the refund update.');
                        }}
                      >
                        Cancel Booking
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card support-history">
        <h3 style={{ marginTop: 0 }}>My Support Tickets ({issues.length})</h3>
        {issues.length === 0 ? (
          <p className="muted">Your submitted requests and replies will appear here.</p>
        ) : (
          <div className="support-ticket-list">
            {issues.map((issue) => {
              const statusLabel = issue.status === 'open'
                ? 'Pending'
                : issue.status === 'in_progress'
                  ? 'In Progress'
                  : 'Resolved';
              const messages = issue.messages ?? [];
              return (
                <article className="support-ticket-card" key={issue.id}>
                  <div className="row-between">
                    <div>
                      <strong>{issue.id} · {issue.subject}</strong>
                      <div className="muted support-ticket-meta">
                        {issue.category.replaceAll('_', ' ')} · {new Date(issue.createdAt).toLocaleString('en-IN')}
                        {issue.bookingId ? ` · Booking ${issue.bookingId}` : ''}
                      </div>
                    </div>
                    <span className={`pill ${issue.status === 'resolved' ? 'green' : issue.status === 'in_progress' ? 'blue' : 'amber'}`}>
                      {statusLabel}
                    </span>
                  </div>
                  {issue.attachmentData && (
                    <img className="support-attachment" src={issue.attachmentData} alt={`Attachment for ${issue.subject}`} />
                  )}
                  <div className="support-message-thread">
                    {messages.length > 0 ? messages.map((message) => (
                      <div className={`support-message ${message.authorRole}`} key={message.id}>
                        <div className="row-between">
                          <strong>{message.authorRole === 'admin' ? 'FASTGO Support' : message.authorName}</strong>
                          <small>{new Date(message.createdAt).toLocaleString('en-IN')}</small>
                        </div>
                        <p>{message.message}</p>
                      </div>
                    )) : (
                      <div className="support-message customer">
                        <strong>You</strong><p>{issue.description}</p>
                      </div>
                    )}
                  </div>
                  <div className="support-reply-form">
                    <textarea
                      className="textarea"
                      rows={2}
                      maxLength={2000}
                      placeholder="Add details or reply to FASTGO Support..."
                      value={replyDrafts[issue.id] ?? ''}
                      onChange={(event) => setReplyDrafts((drafts) => ({ ...drafts, [issue.id]: event.target.value }))}
                    />
                    <button
                      className="btn btn-primary btn-sm"
                      type="button"
                      disabled={busy || !(replyDrafts[issue.id] ?? '').trim()}
                      onClick={() => handleIssueReply(issue.id)}
                    >
                      Send reply
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        </div>
    </div>
  );
}
