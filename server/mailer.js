import nodemailer from 'nodemailer';
import QRCode from 'qrcode';

let transporter;

function hasSmtpConfig() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

async function transport() {
  if (transporter) return transporter;

  if (hasSmtpConfig()) {
    const port = Number(process.env.SMTP_PORT || 465);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST.trim(),
      port,
      secure: port === 465,
      auth: {
        user: process.env.SMTP_USER.trim(),
        // Google displays App Passwords with spaces; remove them if pasted as displayed.
        pass: process.env.SMTP_PASS.replace(/\s+/g, '')
      },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 20000,
      pool: true,
      maxConnections: 3,
      maxMessages: 100
    });
    return transporter;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('Email is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER and SMTP_PASS.');
  }

  const account = await nodemailer.createTestAccount();
  transporter = nodemailer.createTransport({
    host: 'smtp.ethereal.email', port: 587, secure: false,
    auth: { user: account.user, pass: account.pass },
    connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000
  });
  console.log("SMTP is not configured: development emails use Ethereal test inbox (test messages do not reach real inboxes).");
  return transporter;
}

export async function verifyEmailTransport() {
  const tx = await transport();
  await tx.verify();
  console.log('Email SMTP connection verified.');
  return true;
}

export async function sendMail(to, subject, html, attachments = []) {
  if (!to) throw new Error('Email recipient is missing.');
  const tx = await transport();
  const from = process.env.MAIL_FROM || (process.env.SMTP_USER ? `SMARTCARE <${process.env.SMTP_USER}>` : 'SMARTCARE <no-reply@example.test>');
  try {
    const info = await tx.sendMail({ from, to, subject, html, attachments });
    if (!info.accepted?.length) throw new Error('SMTP server did not accept the recipient address.');
    const preview = nodemailer.getTestMessageUrl(info);
    if (preview) console.log('Ethereal email preview:', preview);
    else console.log(`Email accepted by SMTP for ${to}. Message ID: ${info.messageId}`);
    return info;
  } catch (error) {
    console.error('Email delivery failed:', error);
    throw new Error(`Unable to send email: ${error.message}`);
  }
}

export const fmt = d => d ? new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }) : '-';
const e = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const receiptHtml = (r, title) => `<div style="font-family:Arial,sans-serif;max-width:520px"><h2 style="color:#0e7c86">${e(title)}</h2>
<table cellpadding="6" style="border-collapse:collapse">${[['Booking code', r.code], ['Hospital', `${r.hospital?.name}, ${r.hospital?.city}`],
  ['Patient', r.patientName], ['Bed type', r.bedType], ['Check-in', fmt(r.checkIn)], ['Check-out', fmt(r.checkOut)], ['Amount', `₹${r.amount}`],
  ['Payment', `${r.payment?.method} · ${r.payment?.txnId} · ${r.payment?.status}`], ['Status', r.status]]
  .map(([k, v]) => `<tr><td style="color:#5b7680">${k}</td><td><b>${e(v)}</b></td></tr>`).join('')}</table></div>`;
export async function sendReceipt(r) {
  const png = await QRCode.toBuffer(r.code, { width: 220, margin: 1 });
  await sendMail(r.patient.email, `Booking receipt ${r.code}`, receiptHtml(r, 'Payment received: your bed is confirmed') +
    '<p><img src="cid:bookingqr" alt="Booking QR"/></p><p>Show this QR code at hospital reception. The hospital admits you by scanning it.</p>',
    [{ filename: `${r.code}.png`, content: png, cid: 'bookingqr' }]);
}
