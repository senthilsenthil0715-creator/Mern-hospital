import 'dotenv/config';
import { sendMail, verifyEmailTransport } from './mailer.js';

const recipient = process.argv[2];
if (!recipient) {
  console.error('Usage: npm run test:email -- recipient@example.com');
  process.exit(1);
}

try {
  await verifyEmailTransport();
  await sendMail(
    recipient,
    'SMARTCARE email configuration test',
    '<div style="font-family:Arial,sans-serif"><h2>SMARTCARE email test successful</h2><p>Your SMTP configuration can send email.</p></div>'
  );
  console.log(`Test email accepted by SMTP for ${recipient}. Check Inbox and Spam/Junk.`);
} catch (error) {
  console.error('Email test failed:', error.message);
  process.exitCode = 1;
}
