const nodemailer = require('nodemailer');

const SMTP_CONNECT_TIMEOUT_MS = 5000;
const SMTP_GREETING_TIMEOUT_MS = 5000;
const SMTP_SOCKET_TIMEOUT_MS = 8000;
const SMTP_HARD_TIMEOUT_MS = 10000;

let transporter = null;

function resetTransporter() {
  if (transporter && typeof transporter.close === 'function') {
    try { transporter.close(); } catch {}
  }
  transporter = null;
}

async function getTransporter() {
  if (transporter) return transporter;

  const host = String(process.env.SMTP_HOST || '').trim();
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASS || '').trim();
  const port = Number(process.env.SMTP_PORT || 587);

  if (host && user && pass) {
    transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      pool: true,
      maxConnections: 3,
      maxMessages: 50,
      connectionTimeout: SMTP_CONNECT_TIMEOUT_MS,
      greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
      socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
      auth: { user, pass }
    });
    return transporter;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('SMTP configuration is missing in production environment.');
  }

  // Fallback: Ethereal Test Account agar SMTP_USER set nahi hai (non-production only)
  const testAccount = await nodemailer.createTestAccount();
  transporter = nodemailer.createTransport({
    host: 'smtp.ethereal.email',
    port: 587,
    secure: false,
    connectionTimeout: SMTP_CONNECT_TIMEOUT_MS,
    greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
    socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
    auth: {
      user: testAccount.user,
      pass: testAccount.pass
    }
  });
  console.log('⚠️ SMTP configured nahi hai, Ethereal Test Mailer active hai (development only).');
  return transporter;
}

async function sendMail({ to, subject, html }) {
  const mailer = await getTransporter();
  const fromAddress = process.env.SMTP_USER || 'noreply@oncampusfood.com';

  let timerId = null;
  try {
    const info = await Promise.race([
      mailer.sendMail({
        from: `"OnCampusFood" <${fromAddress}>`,
        to,
        subject,
        html
      }),
      new Promise((_, reject) => {
        timerId = setTimeout(() => {
          const tErr = new Error('SMTP send timed out.');
          tErr.code = 'ETIMEDOUT';
          reject(tErr);
        }, SMTP_HARD_TIMEOUT_MS);
      })
    ]);

    const previewUrl = nodemailer.getTestMessageUrl(info);
    if (previewUrl) {
      console.log(`📩 Test Email Preview URL (${to}): ${previewUrl}`);
    } else {
      console.log(`✅ Email sent to ${to} (MessageID: ${info.messageId})`);
    }
    return info;
  } catch (err) {
    const code = String(err?.code || '').toUpperCase();
    if (['ETIMEDOUT', 'ECONNECTION', 'ESOCKET', 'ECONNRESET', 'ECONNREFUSED', 'EDNS'].includes(code)) {
      resetTransporter();
    }
    throw err;
  } finally {
    if (timerId) clearTimeout(timerId);
  }
}

module.exports = { sendMail, resetTransporter };
