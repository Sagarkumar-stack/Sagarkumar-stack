import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Check,
  Database,
  DollarSign,
  Download,
  Lock,
  Plus,
  RotateCcw,
  ShieldAlert,
  Truck,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  formatCurrency,
  type AuditLog,
  type BackupFile,
  type Bike,
  type Booking,
  type BusinessReport,
  type CentralPricingConfig,
  type DeliveryStatus,
  type MaintenanceLog,
  type PromoCode,
  type Station,
  type SupportConfig,
  type SupportIssue,
  type User,
} from '@fastgo/shared';
import { api, setStoredToken } from '../api';

interface AdminPanelProps {
  user: User | null;
  bikes: Bike[];
  stations: Station[];
  promos: PromoCode[];
  pricingConfig: CentralPricingConfig | null;
  onAuthChange: (user: User | null) => Promise<void>;
  onRefreshFleet: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

type AdminTab =
  | 'reports'
  | 'approvals'
  | 'delivery'
  | 'fleet'
  | 'pricing'
  | 'kyc'
  | 'security';

export function AdminPanel({
  user,
  bikes,
  stations,
  promos,
  pricingConfig,
  onAuthChange,
  onRefreshFleet,
  onNotify,
}: AdminPanelProps) {
  const [tab, setTab] = useState<AdminTab>('reports');
  const [report, setReport] = useState<BusinessReport | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [maintenanceLogs, setMaintenanceLogs] = useState<MaintenanceLog[]>([]);
  const [issues, setIssues] = useState<SupportIssue[]>([]);
  const [supportConfig, setSupportConfig] = useState<SupportConfig | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [backups, setBackups] = useState<BackupFile[]>([]);
  const [adminErrors, setAdminErrors] = useState<Array<{ id: string; message: string; stack: string | null; route: string | null; createdAt: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [supportPhoneDraft, setSupportPhoneDraft] = useState('');
  const [supportWhatsAppDraft, setSupportWhatsAppDraft] = useState('');
  const [supportHoursDraft, setSupportHoursDraft] = useState('');
  const [issueReplyDrafts, setIssueReplyDrafts] = useState<Record<string, string>>({});

  // Central Pricing form
  const [baseDailyRate, setBaseDailyRate] = useState('1000');
  const [firstPct, setFirstPct] = useState('20');
  const [regPct, setRegPct] = useState('10');
  const [deliveryFee, setDeliveryFee] = useState('8');
  const [lateReturnFee, setLateReturnFee] = useState('0');
  const [hourlyDurations, setHourlyDurations] = useState<number[]>([1, 2, 3]);
  const [taxPct, setTaxPct] = useState('5');
  const [bikePricingDrafts, setBikePricingDrafts] = useState<
    Record<string, { oneHour: string; twoHours: string; threeHours: string; deposit: string }>
  >({});

  // Add bike form
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newBrand, setNewBrand] = useState('');
  const [newImageUrl, setNewImageUrl] = useState('');
  const [newCat, setNewCat] = useState<'bicycle' | 'ebike' | 'motorbike'>('ebike');
  const [newStation, setNewStation] = useState('st-sagar-hotel');

  // Maintenance form
  const [mntBikeId, setMntBikeId] = useState('bk-101');
  const [mntType, setMntType] = useState<MaintenanceLog['serviceType']>('routine');
  const [mntCost, setMntCost] = useState('45');
  const [mntTech, setMntTech] = useState('Diego Torres');
  const [mntNotes, setMntNotes] = useState('');

  // Partial deposit / delivery agent inputs
  const [partialAmtMap, setPartialAmtMap] = useState<Record<string, string>>({});
  const [damageNotesMap, setDamageNotesMap] = useState<Record<string, string>>({});
  const [agentMap, setAgentMap] = useState<Record<string, string>>({});

  useEffect(() => {
    if (pricingConfig) {
      setBaseDailyRate(String(pricingConfig.baseDailyRate));
      setFirstPct(String(pricingConfig.firstBookingDiscountPct));
      setRegPct(String(pricingConfig.regularBookingDiscountPct));
      setDeliveryFee(String(pricingConfig.doorstepDeliveryFee));
      setLateReturnFee(String(pricingConfig.lateReturnFeePerHour));
      setHourlyDurations(pricingConfig.availableHourlyDurations);
      setTaxPct(String(pricingConfig.taxPct));
    }
  }, [pricingConfig]);

  useEffect(() => {
    if (!supportConfig) return;
    setSupportPhoneDraft(supportConfig.phone);
    setSupportWhatsAppDraft(supportConfig.whatsappUrl);
    setSupportHoursDraft(supportConfig.supportHours);
  }, [supportConfig]);

  useEffect(() => {
    setBikePricingDrafts(
      Object.fromEntries(
        bikes.map((bike) => [
          bike.id,
          {
            oneHour: String(bike.pricePerHour),
            twoHours: String(bike.pricePerTwoHours),
            threeHours: String(bike.pricePerThreeHours),
            deposit: String(bike.depositRequired),
          },
        ]),
      ),
    );
  }, [bikes]);

  const loadAdminData = useCallback(async () => {
    if (user?.role !== 'admin') return;
    try {
      const [rep, us, bk, mnt, iss, aud, bkp, support, errors] = await Promise.all([
        api.getAdminReports(),
        api.getAdminUsers(),
        api.getAdminBookings(),
        api.getMaintenanceLogs(),
        api.getAdminIssues(),
        api.getAuditLogs(),
        api.getBackups(),
        api.getSupportConfig(),
        api.getAdminErrors(),
      ]);
      setReport(rep.report);
      setUsers(us.users);
      setBookings(bk.bookings);
      setMaintenanceLogs(mnt.logs);
      setIssues(iss.issues);
      setSupportConfig(support.supportConfig);
      setAuditLogs(aud.logs);
      setBackups(bkp.backups);
      setAdminErrors(errors.errors);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed loading admin data', true);
    }
  }, [user, onNotify]);

  async function handleSaveSupportConfig() {
    setBusy(true);
    try {
      const result = await api.updateSupportConfig({
        phone: supportPhoneDraft.trim(),
        whatsappUrl: supportWhatsAppDraft.trim(),
        supportHours: supportHoursDraft.trim(),
      });
      setSupportConfig(result.supportConfig);
      await onRefreshFleet();
      onNotify('Customer support contact settings updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update support settings', true);
    } finally {
      setBusy(false);
    }
  }

  async function handleAdminIssueReply(issueId: string) {
    const message = issueReplyDrafts[issueId]?.trim();
    if (!message) return;
    setBusy(true);
    try {
      await api.replyToAdminIssue(issueId, message);
      setIssueReplyDrafts((drafts) => ({ ...drafts, [issueId]: '' }));
      await loadAdminData();
      onNotify('Reply sent to the customer.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not send support reply', true);
    } finally {
      setBusy(false);
    }
  }

  async function handleAdminIssueStatus(issueId: string, status: SupportIssue['status']) {
    setBusy(true);
    try {
      await api.updateAdminIssue(issueId, status);
      await loadAdminData();
      onNotify(`Ticket ${issueId} marked ${status === 'open' ? 'Pending' : status.replace('_', ' ')}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update support ticket', true);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  async function signInAsAdmin(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const res = await api.login(adminEmail, adminPassword);
      setStoredToken(res.token);
      await onAuthChange(res.user);
      setAdminPassword('');
      onNotify('Signed in to the FASTGO admin dashboard.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Admin login failed', true);
    } finally {
      setBusy(false);
    }
  }

  function exportCsvReport() {
    if (!report) return;
    const rows = [
      ['Metric', 'Value'],
      ['Total Fleet', report.totalBikes],
      ['Available Bikes', report.availableBikes],
      ['Utilization %', report.utilizationPct],
      ['Gross Rental Revenue', report.grossRentalRevenue],
      ['Total Discounts Given', report.totalDiscountsGiven],
      ['Delivery Revenue', report.totalDeliveryRevenue],
      ['Deposits Held', report.depositsCurrentlyHeld],
      ['Deposits Refunded', report.depositsRefunded],
      ['Maintenance Cost', report.maintenanceCostTotal],
      ['Net Revenue', report.netRevenue],
    ];
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fastgo-business-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (!user || user.role !== 'admin') {
    return (
      <div className="page-container" style={{ maxWidth: 540 }}>
        <div className="card">
          <h2 style={{ marginTop: 0 }} className="row">
            <ShieldAlert size={22} color="#fbbf24" /> Admin Dashboard Access Required
          </h2>
          <p className="muted">
            Sign in as a FastGo administrator to manage bookings, KYC approvals, deposits, doorstep
            delivery, central pricing, maintenance, reports, and backups.
          </p>
          <p className="muted">Admin credentials are provisioned privately by the API operator and are never shown in the customer app.</p>
          <form onSubmit={signInAsAdmin} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <label>
              Admin email
              <input className="input" type="email" autoComplete="username" value={adminEmail} onChange={(event) => setAdminEmail(event.target.value)} required />
            </label>
            <label>
              Admin password
              <input className="input" type="password" autoComplete="current-password" value={adminPassword} onChange={(event) => setAdminPassword(event.target.value)} required />
            </label>
            <button className="btn btn-primary" type="submit" disabled={busy}>Sign in securely</button>
          </form>
        </div>
      </div>
    );
  }

  const deliveryBookings = bookings.filter((b) => b.fulfillmentType === 'doorstep_delivery');

  return (
    <div className="page-container">
      <div className="row-between" style={{ flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0 }}>{user.name}'s FASTGO Admin Dashboard</h2>
          <div className="muted" style={{ fontSize: '0.86rem' }}>
            FASTGO fleet · Central pricing · Approval oversight, deposits,
            delivery and backups
          </div>
        </div>
        <div className="row">
          <button className="btn btn-sm" onClick={exportCsvReport} disabled={!report}>
            <Download size={14} /> Export CSV Report
          </button>
          <button className="btn btn-primary btn-sm" onClick={loadAdminData}>
            Refresh
          </button>
        </div>
      </div>

      {/* Top KPI Cards */}
      {report && (
        <div className="grid-cards">
          <div className="card">
            <div className="row muted" style={{ fontSize: '0.78rem' }}>
              <DollarSign size={14} /> Net Revenue
            </div>
            <div className="kpi-value" style={{ color: '#101B33' }}>
              {formatCurrency(report.netRevenue)}
            </div>
            <div className="muted" style={{ fontSize: '0.76rem', marginTop: 4 }}>
              Gross: {formatCurrency(report.grossRentalRevenue)} · Discounts:{' '}
              {formatCurrency(report.totalDiscountsGiven)}
            </div>
          </div>

          <div className="card">
            <div className="row muted" style={{ fontSize: '0.78rem' }}>
              <Activity size={14} /> Marketplace Utilization
            </div>
            <div className="kpi-value">
              {report.utilizationPct}% ({report.availableBikes}/{report.totalBikes} free)
            </div>
            <div className="muted" style={{ fontSize: '0.76rem', marginTop: 4 }}>
              Maintenance: {report.maintenanceBikes} · Maint Cost:{' '}
              {formatCurrency(report.maintenanceCostTotal)}
            </div>
          </div>

          <div className="card">
            <div className="row muted" style={{ fontSize: '0.78rem' }}>
              <RotateCcw size={14} /> Security Deposits
            </div>
            <div className="kpi-value">{formatCurrency(report.depositsCurrentlyHeld)}</div>
            <div className="muted" style={{ fontSize: '0.76rem', marginTop: 4 }}>
              Held · Refunded: {formatCurrency(report.depositsRefunded)}
            </div>
          </div>

          <div className="card">
            <div className="row muted" style={{ fontSize: '0.78rem' }}>
              <Users size={14} /> Action Queues
            </div>
            <div className="kpi-value">
              {report.pendingApprovals + report.pendingKyc + report.pendingDeliveries}
            </div>
            <div className="muted" style={{ fontSize: '0.76rem', marginTop: 4 }}>
              Approvals: {report.pendingApprovals} · KYC: {report.pendingKyc} · Delivery:{' '}
              {report.pendingDeliveries}
            </div>
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="row" style={{ flexWrap: 'wrap' }}>
        {(
          [
            ['reports', 'Business Reports'],
            ['approvals', `Approvals & Deposits (${bookings.length})`],
            ['delivery', `Doorstep Delivery (${deliveryBookings.length})`],
            ['fleet', `Fleet & Maintenance (${bikes.length})`],
            ['pricing', 'Central Pricing & Offers'],
            ['kyc', `KYC & Support (${issues.length})`],
            ['security', 'Security & Backups'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            className={`btn btn-sm ${tab === k ? 'btn-primary' : ''}`}
            onClick={() => setTab(k)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Business Reports Tab */}
      {tab === 'reports' && report && (
        <div className="grid-2">
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Revenue by Rental Duration</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Plan</th>
                    <th>Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {(['hourly', 'daily', 'weekly', 'monthly'] as const).map((plan) => (
                    <tr key={plan}>
                      <td style={{ textTransform: 'capitalize' }}>{plan}</td>
                      <td>
                        <strong>{formatCurrency(report.revenueByPlan[plan])}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <h3 style={{ marginTop: 0 }}>Revenue by Vehicle Category</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Category</th>
                    <th>Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {(['bicycle', 'ebike', 'motorbike'] as const).map((cat) => (
                    <tr key={cat}>
                      <td style={{ textTransform: 'capitalize' }}>{cat}</td>
                      <td>
                        <strong>{formatCurrency(report.revenueByCategory[cat])}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Booking Approvals & Security Deposit Refunds */}
      {tab === 'approvals' && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Booking Approval Oversight & Security Deposits</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Customer / Vehicle</th>
                  <th>Plan & Offer</th>
                  <th>Status</th>
                  <th>Payment & Deposit</th>
                  <th>Approval Actions</th>
                </tr>
              </thead>
              <tbody>
                {bookings.map((b) => (
                  <tr key={b.id}>
                    <td>
                      <strong>{b.userName || b.userId}</strong>
                      <div className="muted" style={{ fontSize: '0.76rem' }}>
                        {b.bikeCode} — {b.bikeName} · KYC: {b.userKycStatus ?? '—'}
                      </div>
                    </td>
                    <td>
                      {b.quantity}x {b.rentalPlan} · {formatCurrency(b.totalPayable)}
                      <div className="muted" style={{ fontSize: '0.75rem' }}>
                        {b.offerType.replace('_', ' ')} (-{formatCurrency(b.discountAmount)})
                      </div>
                    </td>
                    <td>
                      <span
                        className={`pill ${
                          b.status === 'approved' || b.status === 'completed'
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
                    </td>
                    <td>
                      <span className={`pill ${b.paymentStatus === 'paid' ? 'green' : b.paymentStatus === 'refund_pending' ? 'amber' : 'purple'}`}>
                        {b.paymentMethod === 'whatsapp' ? 'WhatsApp payment' : 'Previous payment'}:{' '}
                        {b.paymentStatus.replace('_', ' ')}
                      </span>
                      <div className="muted" style={{ fontSize: '0.74rem', marginTop: 4 }}>
                        {b.paymentStatus === 'unpaid'
                          ? 'Confirm only after verifying payment with the customer.'
                          : b.paymentStatus === 'refund_pending'
                            ? 'Confirm refund only after sending it manually.'
                            : `Method: ${b.paymentMethod}`}
                      </div>
                      <span className="pill purple">{b.depositStatus.replace('_', ' ')}</span>
                      <div className="muted" style={{ fontSize: '0.74rem', marginTop: 4 }}>
                        Held: {formatCurrency(b.depositAmount)} · Refunded:{' '}
                        {formatCurrency(b.depositRefundedAmount)}
                      </div>
                      {b.paymentMethod === 'whatsapp' &&
                        b.paymentStatus === 'unpaid' &&
                        (b.status === 'pending_approval' || b.status === 'approved') && (
                          <button
                            className="btn btn-primary btn-sm"
                            style={{ marginTop: 6 }}
                            onClick={async () => {
                              await api.updateBookingPayment(b.id, 'confirm_received');
                              await loadAdminData();
                              onNotify(`Payment for ${b.id} manually confirmed.`);
                            }}
                          >
                            Confirm payment received
                          </button>
                        )}
                      {b.paymentMethod === 'whatsapp' && b.paymentStatus === 'refund_pending' && (
                        <button
                          className="btn btn-primary btn-sm"
                          style={{ marginTop: 6 }}
                          onClick={async () => {
                            await api.updateBookingPayment(b.id, 'confirm_refunded');
                            await loadAdminData();
                            onNotify(`Manual refund for ${b.id} confirmed.`);
                          }}
                        >
                          Confirm refund sent
                        </button>
                      )}
                      {b.depositStatus === 'held' && (
                        <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <div className="row">
                            <button
                              className="btn btn-primary btn-sm"
                              onClick={async () => {
                                await api.settleDeposit(b.id, { action: 'refund_full' });
                                await loadAdminData();
                                onNotify('Full deposit refunded.');
                              }}
                            >
                              Refund 100%
                            </button>
                            <button
                              className="btn btn-danger btn-sm"
                              onClick={async () => {
                                await api.settleDeposit(b.id, {
                                  action: 'forfeit',
                                  damageNotes: damageNotesMap[b.id] || 'Major damage / loss',
                                });
                                await loadAdminData();
                                onNotify('Deposit forfeited.');
                              }}
                            >
                              Forfeit
                            </button>
                          </div>
                          <div className="row">
                            <input
                              className="input"
                              style={{ width: 80, padding: '4px 6px' }}
                              placeholder="Partial refund ₹"
                              value={partialAmtMap[b.id] ?? ''}
                              onChange={(e) =>
                                setPartialAmtMap({ ...partialAmtMap, [b.id]: e.target.value })
                              }
                            />
                            <input
                              className="input"
                              style={{ width: 120, padding: '4px 6px' }}
                              placeholder="Damage notes"
                              value={damageNotesMap[b.id] ?? ''}
                              onChange={(e) =>
                                setDamageNotesMap({ ...damageNotesMap, [b.id]: e.target.value })
                              }
                            />
                            <button
                              className="btn btn-sm"
                              onClick={async () => {
                                await api.settleDeposit(b.id, {
                                  action: 'refund_partial',
                                  refundedAmount: Number(partialAmtMap[b.id] || 0),
                                  damageNotes: damageNotesMap[b.id] || 'Partial deduction',
                                });
                                await loadAdminData();
                                onNotify('Partial deposit refunded.');
                              }}
                            >
                              Partial
                            </button>
                          </div>
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="row" style={{ flexWrap: 'wrap' }}>
                        {b.status === 'pending_approval' && (
                          <>
                            <button
                              className="btn btn-primary btn-sm"
                              onClick={async () => {
                                await api.decideBooking(b.id, 'approve');
                                await Promise.all([onRefreshFleet(), loadAdminData()]);
                                onNotify(`Approved ${b.id}`);
                              }}
                            >
                              <Check size={13} /> Approve
                            </button>
                            <button
                              className="btn btn-danger btn-sm"
                              onClick={async () => {
                                await api.decideBooking(b.id, 'reject');
                                await Promise.all([onRefreshFleet(), loadAdminData()]);
                                onNotify(`Booking ${b.id} rejected. Check payment status for refund progress.`);
                              }}
                            >
                              <X size={13} /> Reject
                            </button>
                          </>
                        )}
                        {b.status === 'approved' && (
                          <button
                            className="btn btn-sm"
                            onClick={async () => {
                              await api.decideBooking(b.id, 'activate');
                              await Promise.all([onRefreshFleet(), loadAdminData()]);
                              onNotify(`Handover started for ${b.id}`);
                            }}
                          >
                            Start Handover
                          </button>
                        )}
                        {(b.status === 'active' || b.status === 'approved') && (
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={async () => {
                              await api.decideBooking(b.id, 'complete');
                              await Promise.all([onRefreshFleet(), loadAdminData()]);
                              onNotify(`Completed ${b.id}`);
                            }}
                          >
                            Complete Return
                          </button>
                        )}
                        {(b.status === 'pending_approval' || b.status === 'approved') && (
                          <button
                            className="btn btn-danger btn-sm"
                            onClick={async () => {
                              await api.cancelBooking(b.id);
                              await Promise.all([onRefreshFleet(), loadAdminData()]);
                              onNotify(`Booking ${b.id} cancelled. Check payment status for refund progress.`);
                            }}
                          >
                            Cancel Booking
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Doorstep Delivery & Pickup Tab */}
      {tab === 'delivery' && (
        <div className="card">
          <h3 style={{ marginTop: 0 }} className="row">
            <Truck size={18} color="#38bdf8" /> Doorstep Delivery & Pickup Dispatch
          </h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Booking / Customer</th>
                  <th>Address</th>
                  <th>Status</th>
                  <th>Delivery Agent</th>
                  <th>Update Dispatch</th>
                </tr>
              </thead>
              <tbody>
                {deliveryBookings.map((b) => (
                  <tr key={b.id}>
                    <td>
                      <strong>{b.bikeCode}</strong> — {b.userName || b.userId}
                    </td>
                    <td>{b.deliveryAddress}</td>
                    <td>
                      <span className="pill blue">{b.deliveryStatus.replaceAll('_', ' ')}</span>
                    </td>
                    <td>
                      <input
                        className="input"
                        style={{ width: 150, padding: '5px 8px' }}
                        placeholder="Assign agent"
                        value={agentMap[b.id] ?? b.deliveryAgent ?? ''}
                        onChange={(e) => setAgentMap({ ...agentMap, [b.id]: e.target.value })}
                      />
                    </td>
                    <td>
                      <div className="row" style={{ flexWrap: 'wrap' }}>
                        {(
                          [
                            'out_for_delivery',
                            'delivered',
                            'pickup_scheduled',
                            'picked_up',
                          ] as const
                        ).map((st: Exclude<DeliveryStatus, 'not_applicable'>) => (
                          <button
                            key={st}
                            className="btn btn-sm"
                            onClick={async () => {
                              await api.updateDelivery(b.id, {
                                deliveryStatus: st,
                                deliveryAgent: agentMap[b.id] ?? b.deliveryAgent,
                              });
                              await loadAdminData();
                              onNotify(`Updated delivery to ${st}`);
                            }}
                          >
                            {st.replaceAll('_', ' ')}
                          </button>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Company fleet & maintenance tab */}
      {tab === 'fleet' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <h3 style={{ marginTop: 0 }}>FastGo-Owned Fleet Inventory</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                try {
                  await api.createBike({
                    code: newCode.toUpperCase(),
                    name: newName,
                    brand: newBrand || 'FastGo',
                    model: '2026 V1',
                    category: newCat,
                    batteryPct: newCat === 'bicycle' ? null : 100,
                    rangeKm: newCat === 'bicycle' ? null : newCat === 'motorbike' ? 180 : 65,
                    plateNumber: newCat === 'motorbike' ? `FG-${Math.floor(1000 + Math.random() * 8999)}` : null,
                    helmetIncluded: true,
                    depositRequired: newCat === 'motorbike' ? 80 : newCat === 'ebike' ? 35 : 20,
                    pricePerHour: newCat === 'motorbike' ? 18 : newCat === 'ebike' ? 11 : 5,
                    pricePerDay: newCat === 'motorbike' ? 65 : newCat === 'ebike' ? 39 : 18,
                    pricePerWeek: newCat === 'motorbike' ? 360 : newCat === 'ebike' ? 195 : 85,
                    pricePerMonth: newCat === 'motorbike' ? 1100 : newCat === 'ebike' ? 590 : 260,
                    imageUrl: newImageUrl.trim() || null,
                    stationId: newStation,
                  });
                  setNewCode('');
                  setNewName('');
                  setNewImageUrl('');
                  await Promise.all([onRefreshFleet(), loadAdminData()]);
                  onNotify('Added FASTGO company vehicle!');
                } finally {
                  setBusy(false);
                }
              }}
              className="row"
              style={{ flexWrap: 'wrap', marginBottom: 14 }}
            >
              <input
                className="input"
                style={{ width: 130 }}
                placeholder="Code FG-EB-209"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                required
              />
              <input
                className="input"
                style={{ width: 170 }}
                placeholder="Vehicle Name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                required
              />
              <input
                className="input"
                style={{ width: 130 }}
                placeholder="Brand"
                value={newBrand}
                onChange={(e) => setNewBrand(e.target.value)}
              />
              <input
                className="input"
                style={{ width: 220 }}
                placeholder="Vehicle photo URL (HTTPS)"
                value={newImageUrl}
                onChange={(e) => setNewImageUrl(e.target.value)}
              />
              <select
                className="select"
                style={{ width: 130 }}
                value={newCat}
                onChange={(e) => setNewCat(e.target.value as 'bicycle' | 'ebike' | 'motorbike')}
              >
                <option value="bicycle">Bicycle</option>
                <option value="ebike">E-Bike</option>
                <option value="motorbike">Motorbike</option>
              </select>
              <select
                className="select"
                style={{ width: 180 }}
                value={newStation}
                onChange={(e) => setNewStation(e.target.value)}
              >
                {stations.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>
                <Plus size={14} /> Add FASTGO Company Vehicle
              </button>
            </form>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Code / Name</th>
                    <th>Status</th>
                    <th>Hourly (1h / 2h / 3h)</th>
                    <th>Deposit / Long-term rates</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {bikes.map((b) => (
                    <tr key={b.id}>
                      <td>
                        <strong>{b.code}</strong> — {b.name}
                      </td>
                      <td>
                        <span className={`pill ${b.status === 'available' ? 'green' : 'amber'}`}>
                          {b.status}
                        </span>
                      </td>
                      <td>
                        <div className="row" style={{ flexWrap: 'wrap', gap: 4 }}>
                          {(['oneHour', 'twoHours', 'threeHours'] as const).map((field, index) => (
                            <input
                              key={field}
                              className="input"
                              style={{ width: 76, padding: '4px 6px' }}
                              type="number"
                              min={1}
                              aria-label={`${b.name} ${index + 1} hour price`}
                              value={bikePricingDrafts[b.id]?.[field] ?? ''}
                              onChange={(e) =>
                                setBikePricingDrafts({
                                  ...bikePricingDrafts,
                                  [b.id]: {
                                    ...bikePricingDrafts[b.id],
                                    [field]: e.target.value,
                                  },
                                })
                              }
                            />
                          ))}
                        </div>
                      </td>
                      <td>
                        <label className="muted" style={{ fontSize: '0.72rem' }}>
                          Deposit (₹)
                        </label>
                        <input
                          className="input"
                          style={{ width: 90, padding: '4px 6px' }}
                          type="number"
                          min={0}
                          aria-label={`${b.name} refundable deposit`}
                          value={bikePricingDrafts[b.id]?.deposit ?? ''}
                          onChange={(e) =>
                            setBikePricingDrafts({
                              ...bikePricingDrafts,
                              [b.id]: {
                                ...bikePricingDrafts[b.id],
                                deposit: e.target.value,
                              },
                            })
                          }
                        />
                        <div className="muted" style={{ fontSize: '0.7rem', marginTop: 4 }}>
                          Daily / weekly / monthly: {formatCurrency(b.pricePerDay)} /{' '}
                          {formatCurrency(b.pricePerWeek)} / {formatCurrency(b.pricePerMonth)}
                        </div>
                      </td>
                      <td>
                        <button
                          className="btn btn-primary btn-sm"
                          onClick={async () => {
                            const draft = bikePricingDrafts[b.id];
                            if (!draft) return;
                            await api.updateBike(b.id, {
                              pricePerHour: Number(draft.oneHour),
                              pricePerTwoHours: Number(draft.twoHours),
                              pricePerThreeHours: Number(draft.threeHours),
                              depositRequired: Number(draft.deposit),
                            });
                            await onRefreshFleet();
                            onNotify(`Hourly prices and deposit updated for ${b.name}.`);
                          }}
                        >
                          Save Prices
                        </button>
                        <button
                          className="btn btn-sm"
                          onClick={async () => {
                            await api.updateBike(b.id, {
                              status: b.status === 'maintenance' ? 'available' : 'maintenance',
                            });
                            await Promise.all([onRefreshFleet(), loadAdminData()]);
                          }}
                        >
                          {b.status === 'maintenance' ? 'Set Available' : 'Send to Maint'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <h3 style={{ marginTop: 0 }} className="row">
              <Wrench size={18} color="#FFC928" /> Vehicle Maintenance Logs
            </h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await api.createMaintenanceLog({
                  bikeId: mntBikeId,
                  serviceType: mntType,
                  notes: mntNotes,
                  cost: Number(mntCost || 0),
                  technician: mntTech,
                  nextDueDate: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString().slice(0, 10),
                  status: 'in_progress',
                });
                setMntNotes('');
                await Promise.all([onRefreshFleet(), loadAdminData()]);
                onNotify('Maintenance ticket logged.');
              }}
              className="row"
              style={{ flexWrap: 'wrap', marginBottom: 14 }}
            >
              <select
                className="select"
                style={{ width: 170 }}
                value={mntBikeId}
                onChange={(e) => setMntBikeId(e.target.value)}
              >
                {bikes.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.name}
                  </option>
                ))}
              </select>
              <select
                className="select"
                style={{ width: 130 }}
                value={mntType}
                onChange={(e) => setMntType(e.target.value as MaintenanceLog['serviceType'])}
              >
                <option value="routine">Routine</option>
                <option value="brake_tire">Brake/Tire</option>
                <option value="battery">Battery</option>
                <option value="engine">Engine</option>
                <option value="repair">Repair</option>
              </select>
              <input
                className="input"
                style={{ width: 85 }}
                type="number"
                placeholder="Cost ₹"
                value={mntCost}
                onChange={(e) => setMntCost(e.target.value)}
              />
              <input
                className="input"
                style={{ width: 140 }}
                placeholder="Technician"
                value={mntTech}
                onChange={(e) => setMntTech(e.target.value)}
              />
              <input
                className="input"
                style={{ flex: 1, minWidth: 180 }}
                placeholder="Maintenance notes..."
                value={mntNotes}
                onChange={(e) => setMntNotes(e.target.value)}
                required
              />
              <button className="btn btn-primary btn-sm" type="submit">
                Log Maintenance
              </button>
            </form>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Vehicle</th>
                    <th>Service</th>
                    <th>Technician & Notes</th>
                    <th>Cost</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {maintenanceLogs.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <strong>{m.bikeCode}</strong> — {m.bikeName}
                      </td>
                      <td>{m.serviceType}</td>
                      <td>
                        {m.technician}: {m.notes}
                      </td>
                      <td>{formatCurrency(m.cost)}</td>
                      <td>
                        <div className="row">
                          <span className="pill amber">{m.status}</span>
                          {m.status !== 'completed' && (
                            <button
                              className="btn btn-primary btn-sm"
                              onClick={async () => {
                                await api.updateMaintenanceStatus(m.id, 'completed');
                                await Promise.all([onRefreshFleet(), loadAdminData()]);
                              }}
                            >
                              Complete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Central Pricing & Offers Tab */}
      {tab === 'pricing' && (
        <div className="grid-2">
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Central Pricing & Loyalty Offers</h3>
            <p className="muted" style={{ fontSize: '0.84rem' }}>
              FASTGO controls all prices and automatic offers centrally. Defaults: First Booking{' '}
              <strong>20% OFF</strong>, Regular Booking <strong>10% OFF</strong>.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <label className="muted" style={{ fontSize: '0.78rem' }}>
                  Base daily rental rate (₹)
                </label>
                <input
                  className="input"
                  type="number"
                  min={100}
                  value={baseDailyRate}
                  onChange={(e) => setBaseDailyRate(e.target.value)}
                />
              </div>
              <div>
                <label className="muted" style={{ fontSize: '0.78rem' }}>
                  First Booking Offer (%)
                </label>
                <input
                  className="input"
                  type="number"
                  value={firstPct}
                  onChange={(e) => setFirstPct(e.target.value)}
                />
              </div>
              <div>
                <label className="muted" style={{ fontSize: '0.78rem' }}>
                  Regular Booking Offer (%)
                </label>
                <input
                  className="input"
                  type="number"
                  value={regPct}
                  onChange={(e) => setRegPct(e.target.value)}
                />
              </div>
              <div>
                <label className="muted" style={{ fontSize: '0.78rem' }}>
                  Doorstep Delivery & Pickup Fee (₹)
                </label>
                <input
                  className="input"
                  type="number"
                  value={deliveryFee}
                  onChange={(e) => setDeliveryFee(e.target.value)}
                />
              </div>
              <div>
                <label className="muted" style={{ fontSize: '0.78rem' }}>
                  Late Return Charge (₹ per hour)
                </label>
                <input
                  className="input"
                  type="number"
                  min={0}
                  value={lateReturnFee}
                  onChange={(e) => setLateReturnFee(e.target.value)}
                />
              </div>
              <div>
                <div className="muted" style={{ fontSize: '0.78rem', marginBottom: 6 }}>
                  Available hourly durations
                </div>
                <div className="row" style={{ flexWrap: 'wrap' }}>
                  {[1, 2, 3].map((duration) => (
                    <label key={duration} className="row muted" style={{ fontSize: '0.8rem' }}>
                      <input
                        type="checkbox"
                        checked={hourlyDurations.includes(duration)}
                        onChange={(e) =>
                          setHourlyDurations(
                            e.target.checked
                              ? [...hourlyDurations, duration].sort()
                              : hourlyDurations.filter((value) => value !== duration),
                          )
                        }
                      />
                      {duration} {duration === 1 ? 'hour' : 'hours'}
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <label className="muted" style={{ fontSize: '0.78rem' }}>
                  Tax (%)
                </label>
                <input
                  className="input"
                  type="number"
                  value={taxPct}
                  onChange={(e) => setTaxPct(e.target.value)}
                />
              </div>
              <button
                className="btn btn-primary"
                onClick={async () => {
                  await api.updatePricingConfig({
                    baseDailyRate: Number(baseDailyRate),
                    firstBookingDiscountPct: Number(firstPct),
                    regularBookingDiscountPct: Number(regPct),
                    availableHourlyDurations: hourlyDurations,
                    doorstepDeliveryFee: Number(deliveryFee),
                    lateReturnFeePerHour: Number(lateReturnFee),
                    taxPct: Number(taxPct),
                  });
                  await onRefreshFleet();
                  await loadAdminData();
                  onNotify('Central pricing & offers updated!');
                }}
              >
                Save Central Pricing
              </button>
            </div>
          </div>

          <div className="card">
            <h3 style={{ marginTop: 0 }}>Active Campaign Promo Codes</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {promos.map((p) => (
                <div key={p.code} className="card-subtle">
                  <strong>{p.code}</strong> —{' '}
                  {p.discountType === 'percent' ? `${p.discountValue}%` : formatCurrency(p.discountValue)} off
                  (Min {formatCurrency(p.minSpend)})
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* KYC & Support Tab */}
      {tab === 'kyc' && (
        <div className="grid-2">
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Customer KYC & Driving Licence Queue</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Licence</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <strong>{u.name}</strong>
                        <div className="muted" style={{ fontSize: '0.75rem' }}>
                          {u.email}
                        </div>
                      </td>
                      <td style={{ fontSize: '0.78rem' }}>
                        {u.idDocumentType ?? '—'} {u.licenseNumber ?? ''}
                        {u.licenseExpiry && <div>Exp: {u.licenseExpiry}</div>}
                      </td>
                      <td>
                        <span
                          className={`pill ${
                            u.kycStatus === 'verified'
                              ? 'green'
                              : u.kycStatus === 'pending'
                                ? 'amber'
                                : 'red'
                          }`}
                        >
                          {u.kycStatus}
                        </span>
                      </td>
                      <td>
                        <div className="row">
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={async () => {
                              await api.updateUserKyc(u.id, 'verified');
                              await loadAdminData();
                              onNotify(`Verified ${u.name}`);
                            }}
                          >
                            Approve
                          </button>
                          <button
                            className="btn btn-danger btn-sm"
                            onClick={async () => {
                              await api.updateUserKyc(u.id, 'rejected');
                              await loadAdminData();
                            }}
                          >
                            Reject
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="support-admin-column">
            <div className="card">
              <h3 style={{ marginTop: 0 }}>Customer Support Settings</h3>
              <p className="muted">These details appear on the home screen and customer support page.</p>
              <div className="support-admin-settings">
                <label>
                  Phone
                  <input
                    className="input"
                    value={supportPhoneDraft}
                    onChange={(event) => setSupportPhoneDraft(event.target.value)}
                    placeholder="+919124314053"
                  />
                </label>
                <label>
                  WhatsApp URL
                  <input
                    className="input"
                    type="url"
                    value={supportWhatsAppDraft}
                    onChange={(event) => setSupportWhatsAppDraft(event.target.value)}
                    placeholder="https://wa.me/919124314053"
                  />
                </label>
                <label>
                  Support hours
                  <input
                    className="input"
                    value={supportHoursDraft}
                    onChange={(event) => setSupportHoursDraft(event.target.value)}
                    maxLength={120}
                    placeholder="Daily, 7:00 AM – 10:00 PM IST"
                  />
                </label>
                <button className="btn btn-primary btn-sm" disabled={busy} onClick={handleSaveSupportConfig}>
                  Save support details
                </button>
              </div>
            </div>
            <div className="card">
              <h3 style={{ marginTop: 0 }}>Customer Support Tickets ({issues.length})</h3>
              {issues.length === 0 ? (
                <p className="muted">New customer requests will appear here.</p>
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
                              {issue.userName ?? issue.userId} · {issue.category.replaceAll('_', ' ')} ·{' '}
                              {new Date(issue.createdAt).toLocaleString('en-IN')}
                            </div>
                          </div>
                          <span className={`pill ${issue.status === 'resolved' ? 'green' : issue.status === 'in_progress' ? 'blue' : 'amber'}`}>
                            {statusLabel}
                          </span>
                        </div>
                        {issue.bookingId && (
                          <div className="support-booking-details">
                            <strong>Booking {issue.bookingId}</strong>
                            {issue.bookingDetails ? (
                              <span>
                                {issue.bookingDetails.bikeName} · {issue.bookingDetails.rentalPlan} · {issue.bookingDetails.status.replaceAll('_', ' ')}
                                <br />
                                {new Date(issue.bookingDetails.pickupTime).toLocaleString('en-IN')} →{' '}
                                {new Date(issue.bookingDetails.returnTime).toLocaleString('en-IN')}
                                <br />
                                Rental {formatCurrency(issue.bookingDetails.totalPayable)} · Deposit {formatCurrency(issue.bookingDetails.depositAmount)}
                              </span>
                            ) : <span>Booking details are no longer available.</span>}
                          </div>
                        )}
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
                              <strong>Customer</strong><p>{issue.description}</p>
                            </div>
                          )}
                        </div>
                        <label>
                          Update ticket status
                          <select
                            className="select"
                            value={issue.status}
                            disabled={busy}
                            onChange={(event) => handleAdminIssueStatus(issue.id, event.target.value as SupportIssue['status'])}
                          >
                            <option value="open">Pending</option>
                            <option value="in_progress">In Progress</option>
                            <option value="resolved">Resolved</option>
                          </select>
                        </label>
                        <div className="support-reply-form">
                          <textarea
                            className="textarea"
                            rows={2}
                            maxLength={2000}
                            placeholder="Reply to the customer..."
                            value={issueReplyDrafts[issue.id] ?? ''}
                            onChange={(event) => setIssueReplyDrafts((drafts) => ({ ...drafts, [issue.id]: event.target.value }))}
                          />
                          <button
                            className="btn btn-primary btn-sm"
                            type="button"
                            disabled={busy || !(issueReplyDrafts[issue.id] ?? '').trim()}
                            onClick={() => handleAdminIssueReply(issue.id)}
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
        </div>
      )}

      {/* Security, Audit & Backups Tab */}
      {tab === 'security' && (
        <div className="grid-2">
          <div className="card">
            <h3 style={{ marginTop: 0 }} className="row">
              <Database size={18} color="#FFC928" /> Backups & Source-Code Ownership
            </h3>
            <p className="muted" style={{ fontSize: '0.85rem' }}>
              Create timestamped JSON snapshots in <code>apps/api/backups/</code> or download a
              full backup archive directly.
            </p>
            <div className="row" style={{ marginBottom: 12 }}>
              <button
                className="btn btn-primary btn-sm"
                onClick={async () => {
                  await api.createBackup();
                  await loadAdminData();
                  onNotify('Server backup created.');
                }}
              >
                Create Server Backup
              </button>
              <button
                className="btn btn-sm"
                onClick={async () => {
                  await api.downloadBackupSnapshot();
                  onNotify('Backup exported.');
                }}
              >
                <Download size={14} /> Download Snapshot JSON
              </button>
            </div>
            {backups.map((b) => (
              <div key={b.filename} className="card-subtle" style={{ marginBottom: 6 }}>
                <strong>{b.filename}</strong>
                <div className="muted" style={{ fontSize: '0.76rem' }}>
                  {(b.sizeBytes / 1024).toFixed(1)} KB · {new Date(b.createdAt).toLocaleString()}
                </div>
              </div>
            ))}
          </div>

          <div className="card">
            <h3 style={{ marginTop: 0 }} className="row">
              <Lock size={18} color="#38bdf8" /> Security Audit Trail
            </h3>
            <div style={{ maxHeight: 340, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {auditLogs.map((a) => (
                <div key={a.id} className="card-subtle">
                  <div className="row-between">
                    <strong style={{ fontSize: '0.82rem' }}>{a.action}</strong>
                    <span className="muted" style={{ fontSize: '0.72rem' }}>
                      {new Date(a.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <div className="muted" style={{ fontSize: '0.76rem', marginTop: 2 }}>
                    {a.actorName} → {a.targetType}/{a.targetId}: {a.details}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="card">
            <h3 style={{ marginTop: 0 }}>Application Errors ({adminErrors.length})</h3>
            <p className="muted">Recent first-party API and web error reports, retained for up to 90 days.</p>
            <div style={{ maxHeight: 340, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {adminErrors.length === 0 ? (
                <p className="muted">No application errors have been recorded.</p>
              ) : adminErrors.map((error) => (
                <article key={error.id} className="card-subtle">
                  <strong>{error.message}</strong>
                  <div className="muted" style={{ fontSize: '.76rem', marginTop: 4 }}>
                    {error.route ?? 'Web client'} · {new Date(error.createdAt).toLocaleString()}
                  </div>
                </article>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
