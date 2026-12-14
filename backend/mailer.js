const nodemailer = require('nodemailer');

let transporter = null;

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
      auth: { user, pass }
    });
    return transporter;
  }

  // Fallback: Ethereal Test Account agar SMTP_USER set nahi hai
  const testAccount = await nodemailer.createTestAccount();
  transporter = nodemailer.createTransport({
    host: 'smtp.ethereal.email',
    port: 587,
    secure: false,
    auth: {
      user: testAccount.user,
      pass: testAccount.pass
    }
  });
  console.log('⚠️ SMTP configured nahi hai, Ethereal Test Mailer active hai.');
  return transporter;
}

async function sendMail({ to, subject, html }) {
  const mailer = await getTransporter();
  const fromAddress = process.env.SMTP_USER || 'noreply@oncampusfood.com';

  const info = await mailer.sendMail({
    from: `"OnCampusFood" <${fromAddress}>`,
    to,
    subject,
    html
  });

  const previewUrl = nodemailer.getTestMessageUrl(info);
  if (previewUrl) {
    console.log(`📩 Test Email Preview URL (${to}): ${previewUrl}`);
  } else {
    console.log(`✅ Email sent to ${to} (MessageID: ${info.messageId})`);
  }
  return info;
}

module.exports = { sendMail };
