import nodemailer from 'nodemailer';

export interface AuthEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export type AuthEmailSender = (email: AuthEmail) => Promise<void>;

export const sendAuthEmail: AuthEmailSender = async (email) => {
  const host = process.env.FASTGO_SMTP_HOST?.trim();
  const port = Number(process.env.FASTGO_SMTP_PORT ?? 587);
  const user = process.env.FASTGO_SMTP_USER?.trim();
  const pass = process.env.FASTGO_SMTP_PASSWORD;
  const from = process.env.FASTGO_SMTP_FROM?.trim();

  if (!host || !from || !Number.isInteger(port) || port < 1 || port > 65535) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('SMTP is not configured for sending account emails');
    }
    console.info(`[FASTGO email preview] To: ${email.to}\n${email.text}`);
    return;
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: process.env.FASTGO_SMTP_SECURE === 'true',
    ...(user && pass ? { auth: { user, pass } } : {}),
  });
  await transporter.sendMail({ from, ...email });
};
