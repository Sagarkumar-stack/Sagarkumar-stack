import { useCallback, useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { formatCurrency, type Booking, type User } from '@fastgo/shared';
import { api } from '../api';

interface PartnerPanelProps {
  user: User | null;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function PartnerPanel({ user, onNotify }: PartnerPanelProps) {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const result = await api.getPartnerBookings();
      setBookings(result.bookings);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Could not load partner bookings', true);
    }
  }, [onNotify]);

  useEffect(() => {
    if (user?.role === 'partner_owner') void refresh();
  }, [refresh, user?.role]);

  async function decide(booking: Booking, action: 'approve' | 'reject') {
    setBusyId(booking.id);
    try {
      await api.decidePartnerBooking(booking.id, action);
      await refresh();
      onNotify(action === 'approve' ? 'Booking approved.' : 'Booking declined and refunded.');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Could not update booking', true);
    } finally {
      setBusyId(null);
    }
  }

  if (user?.role !== 'partner_owner') {
    return (
      <div className="page-container" style={{ maxWidth: 720 }}>
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Partner workspace</h2>
          <p className="muted">
            Sign in with a verified partner-owner account to review requests for your listed vehicles.
            FASTGO administers partner verification and provides marketplace oversight.
          </p>
        </div>
      </div>
    );
  }

  const pending = bookings.filter((booking) => booking.status === 'pending_approval');

  return (
    <div className="page-container">
      <div className="row-between">
        <div>
          <h2 style={{ margin: 0 }}>Partner bookings</h2>
          <p className="muted">Requests stay unconfirmed until you approve them.</p>
        </div>
        <button className="btn" onClick={() => void refresh()}>Refresh</button>
      </div>
      {pending.length === 0 && <div className="card muted">No booking requests need your review.</div>}
      {bookings.map((booking) => (
        <article className="card" key={booking.id}>
          <div className="row-between" style={{ flexWrap: 'wrap' }}>
            <div>
              <strong>{booking.bikeName}</strong>
              <div className="muted" style={{ fontSize: '.84rem' }}>
                {booking.id} · {new Date(booking.pickupTime).toLocaleString()} –{' '}
                {new Date(booking.returnTime).toLocaleString()}
              </div>
            </div>
            <span className={`pill ${booking.status === 'pending_approval' ? 'amber' : 'green'}`}>
              {booking.status === 'pending_approval' ? 'Awaiting your approval' : booking.status.replace('_', ' ')}
            </span>
          </div>
          <div className="row-between" style={{ marginTop: 12 }}>
            <span className="muted">Customer payment: {booking.paymentStatus}</span>
            <strong>{formatCurrency(booking.totalPayable)}</strong>
          </div>
          {booking.status === 'pending_approval' && (
            <div className="row" style={{ marginTop: 12 }}>
              <button
                className="btn btn-primary"
                disabled={busyId === booking.id}
                onClick={() => void decide(booking, 'approve')}
              >
                <Check size={15} /> Approve request
              </button>
              <button
                className="btn btn-danger"
                disabled={busyId === booking.id}
                onClick={() => void decide(booking, 'reject')}
              >
                <X size={15} /> Decline & refund
              </button>
            </div>
          )}
        </article>
      ))}
    </div>
  );
}
