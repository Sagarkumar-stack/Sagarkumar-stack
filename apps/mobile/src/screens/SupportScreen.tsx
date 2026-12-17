import { useState } from 'react';
import { Image, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  FASTGO_BOOKING_PHONE_DISPLAY,
  FASTGO_WHATSAPP_URL,
  type Booking,
  type SupportConfig,
  type SupportIssue,
  type User,
} from '@fastgo/shared';
import { mobileApi } from '../api';

interface SupportScreenProps {
  user: User | null;
  bookings: Booking[];
  issues: SupportIssue[];
  supportConfig: SupportConfig | null;
  onRefresh: () => Promise<void>;
  onToast: (message: string, isError?: boolean) => void;
  onGoToAccount: () => void;
}

const issueCategories: Array<{ value: SupportIssue['category']; label: string }> = [
  { value: 'booking_confirmation', label: 'Booking' },
  { value: 'vehicle_availability', label: 'Availability' },
  { value: 'payment', label: 'Payment' },
  { value: 'refund_deposit', label: 'Refund / deposit' },
  { value: 'breakdown_emergency', label: 'Breakdown' },
  { value: 'late_return_extension', label: 'Late return' },
  { value: 'cancellation', label: 'Cancellation' },
  { value: 'complaint', label: 'Complaint' },
  { value: 'other', label: 'Other' },
];

const faqs = [
  ['Booking confirmation', 'Check your booking status under Bookings. A request is confirmed only after the required approval.'],
  ['Vehicle availability', 'Availability is checked before a booking is accepted. Contact FASTGO if you need help finding another ride.'],
  ['Payment and refunds', 'Review your payment status in your booking details. Security deposits are separate and reviewed after return.'],
  ['Breakdown or emergency', 'Stop riding and move to a safe place. Call FASTGO and share your booking ID and location.'],
  ['Late return or extension', 'Request an extension before the return time. It depends on vehicle availability and may cost extra.'],
  ['Cancellation or complaint', 'Select your booking in a support request and our team will review it under the booking policy.'],
];

export function SupportScreen({
  user,
  bookings,
  issues,
  supportConfig,
  onRefresh,
  onToast,
  onGoToAccount,
}: SupportScreenProps) {
  const [category, setCategory] = useState<SupportIssue['category']>('booking_confirmation');
  const [bookingId, setBookingId] = useState('');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [busy, setBusy] = useState(false);

  const phone = supportConfig?.phone ?? FASTGO_BOOKING_PHONE_DISPLAY;
  const tel = phone.replace(/[^\d+]/g, '');
  const whatsappUrl = supportConfig?.whatsappUrl ?? FASTGO_WHATSAPP_URL;

  async function openContact(url: string) {
    try {
      await Linking.openURL(url);
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Could not open contact link', true);
    }
  }

  async function submitTicket() {
    if (!user) {
      onToast('Sign in before submitting a support ticket.', true);
      onGoToAccount();
      return;
    }
    if (subject.trim().length < 3 || description.trim().length < 5) {
      onToast('Enter a subject and describe the issue.', true);
      return;
    }
    setBusy(true);
    try {
      const { issue } = await mobileApi.createIssue({
        bookingId: bookingId || null,
        category,
        subject: subject.trim(),
        description: description.trim(),
      });
      setSubject('');
      setDescription('');
      setBookingId('');
      await onRefresh();
      onToast(`Support ticket ${issue.id} created.`);
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Could not create support ticket', true);
    } finally {
      setBusy(false);
    }
  }

  async function sendReply(issueId: string) {
    const message = replyDrafts[issueId]?.trim();
    if (!message) return;
    setBusy(true);
    try {
      await mobileApi.replyToIssue(issueId, message);
      setReplyDrafts((drafts) => ({ ...drafts, [issueId]: '' }));
      await onRefresh();
      onToast('Reply sent to FASTGO Support.');
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Could not send reply', true);
    } finally {
      setBusy(false);
    }
  }

  function statusLabel(status: SupportIssue['status']) {
    return status === 'open' ? 'Pending' : status === 'in_progress' ? 'In Progress' : 'Resolved';
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <View style={styles.hero}>
        <Text style={styles.eyebrow}>FASTGO CUSTOMER CARE</Text>
        <Text style={styles.heroTitle}>How can we help?</Text>
        <Text style={styles.heroSub}>
          {supportConfig?.supportHours ?? 'Daily, 7:00 AM – 10:00 PM IST'}
        </Text>
        <Pressable style={styles.primaryButton} onPress={() => openContact(`tel:${tel}`)}>
          <Text style={styles.primaryText}>Call {phone}</Text>
        </Pressable>
        <Pressable style={styles.whatsappButton} onPress={() => openContact(whatsappUrl)}>
          <Text style={styles.whatsappText}>WhatsApp FASTGO</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.heading}>Frequently asked questions</Text>
        {faqs.map(([question, answer], index) => (
          <View style={styles.faq} key={question}>
            <Pressable
              style={styles.faqTrigger}
              onPress={() => setOpenFaq((current) => current === index ? null : index)}
            >
              <Text style={styles.faqQuestion}>{question}</Text>
              <Text style={styles.faqToggle}>{openFaq === index ? '−' : '+'}</Text>
            </Pressable>
            {openFaq === index && <Text style={styles.bodyText}>{answer}</Text>}
          </View>
        ))}
      </View>

      <View style={styles.card}>
        <Text style={styles.heading}>Submit a support request</Text>
        {!user && (
          <Text style={styles.bodyText}>Sign in to link a booking and follow your ticket history.</Text>
        )}
        <Text style={styles.label}>Related booking (optional)</Text>
        <View style={styles.chipRow}>
          <Pressable
            style={[styles.chip, !bookingId && styles.chipActive]}
            onPress={() => setBookingId('')}
          >
            <Text style={[styles.chipText, !bookingId && styles.chipTextActive]}>General</Text>
          </Pressable>
          {bookings.map((booking) => (
            <Pressable
              key={booking.id}
              style={[styles.chip, bookingId === booking.id && styles.chipActive]}
              onPress={() => setBookingId(booking.id)}
            >
              <Text style={[styles.chipText, bookingId === booking.id && styles.chipTextActive]}>
                {booking.id}
              </Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.label}>Issue category</Text>
        <View style={styles.chipRow}>
          {issueCategories.map((item) => (
            <Pressable
              key={item.value}
              style={[styles.chip, category === item.value && styles.chipActive]}
              onPress={() => setCategory(item.value)}
            >
              <Text style={[styles.chipText, category === item.value && styles.chipTextActive]}>
                {item.label}
              </Text>
            </Pressable>
          ))}
        </View>
        <TextInput
          style={styles.input}
          placeholder="Subject"
          placeholderTextColor="#64748B"
          maxLength={120}
          value={subject}
          onChangeText={setSubject}
        />
        <TextInput
          style={[styles.input, styles.multiline]}
          placeholder="Describe your issue or request"
          placeholderTextColor="#64748B"
          maxLength={2000}
          multiline
          value={description}
          onChangeText={setDescription}
        />
        <Pressable style={styles.primaryButton} disabled={busy} onPress={submitTicket}>
          <Text style={styles.primaryText}>{busy ? 'Sending…' : 'Create support ticket'}</Text>
        </Pressable>
      </View>

      {user && (
        <View style={styles.card}>
          <Text style={styles.heading}>Your ticket history ({issues.length})</Text>
          {issues.length === 0 ? (
            <Text style={styles.bodyText}>Your support tickets and replies will appear here.</Text>
          ) : issues.map((issue) => (
            <View style={styles.ticket} key={issue.id}>
              <View style={styles.ticketTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.ticketTitle}>{issue.id} · {issue.subject}</Text>
                  {issue.bookingId && <Text style={styles.bodyText}>Booking {issue.bookingId}</Text>}
                </View>
                <Text style={styles.status}>{statusLabel(issue.status)}</Text>
              </View>
              {issue.attachmentData && (
                <Image
                  source={{ uri: issue.attachmentData }}
                  style={styles.attachment}
                  accessibilityLabel={`Support attachment for ${issue.subject}`}
                />
              )}
              {(issue.messages?.length ? issue.messages : []).map((message) => (
                <View
                  key={message.id}
                  style={[styles.message, message.authorRole === 'admin' && styles.adminMessage]}
                >
                  <Text style={styles.messageAuthor}>
                    {message.authorRole === 'admin' ? 'FASTGO Support' : message.authorName}
                  </Text>
                  <Text style={styles.bodyText}>{message.message}</Text>
                </View>
              ))}
              <TextInput
                style={styles.input}
                placeholder="Reply to FASTGO Support"
                placeholderTextColor="#64748B"
                value={replyDrafts[issue.id] ?? ''}
                onChangeText={(text) => setReplyDrafts((drafts) => ({ ...drafts, [issue.id]: text }))}
              />
              <Pressable
                style={styles.secondaryButton}
                disabled={busy || !(replyDrafts[issue.id] ?? '').trim()}
                onPress={() => sendReply(issue.id)}
              >
                <Text style={styles.secondaryText}>Send reply</Text>
              </Pressable>
            </View>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: '#F3F6FA' },
  content: { padding: 16, gap: 14, paddingBottom: 30 },
  hero: { backgroundColor: '#071A39', borderRadius: 22, padding: 20, gap: 10 },
  eyebrow: { color: '#FFC928', fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  heroTitle: { color: '#FFFFFF', fontSize: 25, fontWeight: '800' },
  heroSub: { color: '#D5DDED', fontSize: 13, marginBottom: 4 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 16, gap: 12, borderWidth: 1, borderColor: '#E1E6EF' },
  heading: { color: '#101B33', fontWeight: '800', fontSize: 17 },
  bodyText: { color: '#64748B', fontSize: 13, lineHeight: 19 },
  faq: { borderTopWidth: 1, borderTopColor: '#E6EAF0', paddingTop: 10 },
  faqTrigger: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  faqQuestion: { flex: 1, color: '#101B33', fontSize: 14, fontWeight: '700' },
  faqToggle: { color: '#101B33', fontSize: 20, fontWeight: '700' },
  label: { color: '#64748B', fontSize: 12, fontWeight: '700' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: { borderRadius: 99, borderWidth: 1, borderColor: '#D8E0EB', paddingHorizontal: 10, paddingVertical: 7 },
  chipActive: { backgroundColor: '#FFC928', borderColor: '#FFC928' },
  chipText: { color: '#475569', fontSize: 11, fontWeight: '700' },
  chipTextActive: { color: '#101B33' },
  input: { borderWidth: 1, borderColor: '#D8E0EB', backgroundColor: '#FFFFFF', borderRadius: 11, paddingHorizontal: 12, paddingVertical: 11, color: '#101B33' },
  multiline: { minHeight: 96, textAlignVertical: 'top' },
  primaryButton: { backgroundColor: '#FFC928', borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  primaryText: { color: '#101B33', fontWeight: '800' },
  whatsappButton: { backgroundColor: '#FFFFFF', borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  whatsappText: { color: '#101B33', fontWeight: '800' },
  ticket: { borderTopWidth: 1, borderTopColor: '#E6EAF0', paddingTop: 12, gap: 9 },
  attachment: { width: '100%', height: 190, borderRadius: 12, backgroundColor: '#F3F6FA', resizeMode: 'contain' },
  ticketTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  ticketTitle: { color: '#101B33', fontSize: 14, fontWeight: '800' },
  status: { color: '#7A5A00', backgroundColor: '#FFF4C2', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 99, fontSize: 11, fontWeight: '800' },
  message: { backgroundColor: '#F1F5F9', borderRadius: 10, padding: 10, gap: 4 },
  adminMessage: { backgroundColor: '#FFF8DB' },
  messageAuthor: { color: '#101B33', fontSize: 12, fontWeight: '800' },
  secondaryButton: { alignSelf: 'flex-start', borderWidth: 1, borderColor: '#D8E0EB', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9 },
  secondaryText: { color: '#101B33', fontWeight: '700', fontSize: 12 },
});
