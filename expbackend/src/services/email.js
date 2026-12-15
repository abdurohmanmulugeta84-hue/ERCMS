const nodemailer = require('nodemailer');

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;

  const user = process.env.EMAIL_HOST_USER || '';
  const pass = process.env.EMAIL_HOST_PASSWORD || '';

  if (user && !user.startsWith('your-')) {
    transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      auth: { user, pass },
    });
  } else {
    // Development fallback — log to console
    transporter = {
      sendMail: async (opts) => {
        console.log('\n[EMAIL - CONSOLE BACKEND]');
        console.log('To:', opts.to);
        console.log('Subject:', opts.subject);
        console.log('Body:', opts.text);
        console.log('---');
        return { messageId: 'console' };
      },
    };
  }
  return transporter;
}

async function sendEmail({ to, subject, text }) {
  const t = getTransporter();
  try {
    await t.sendMail({
      from: process.env.DEFAULT_FROM_EMAIL || process.env.EMAIL_HOST_USER || 'noreply@ercms.local',
      to,
      subject,
      text,
    });
  } catch (err) {
    console.error('[EMAIL ERROR]', err.message);
  }
}

module.exports = { sendEmail };
