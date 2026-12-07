// mailer.js — sends real order-confirmation emails via Gmail SMTP.
//
// Requires two environment variables (set in a local .env file — see
// .env.example — NEVER commit real credentials):
//   GMAIL_USER          your full Gmail address
//   GMAIL_APP_PASSWORD  a 16-character App Password (NOT your normal
//                        Gmail password — see README for how to create one)
require('dotenv').config();
const nodemailer = require('nodemailer');

const GMAIL_USER = process.env.GMAIL_USER;
const GMAIL_APP_PASSWORD = process.env.GMAIL_APP_PASSWORD;

let transporter = null;
if (GMAIL_USER && GMAIL_APP_PASSWORD) {
  transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD }
  });
} else {
  console.warn(
    'GMAIL_USER / GMAIL_APP_PASSWORD not set — emails will be logged to the ' +
    'console instead of actually sent. See notification-service/.env.example.'
  );
}

function buildOrderConfirmationEmail(order) {
  const { orderId, customerId, items, total, deliveryAddress } = order;

  const itemLines = items.map(i => `  • ${i.cakeName} x ${i.quantity} — ₹${i.price * i.quantity}`).join('\n');

  const text = `Hi,

Your CakeDelight order #${orderId} is confirmed!

${itemLines}

Total: ₹${total}
Delivery address: ${deliveryAddress || 'Not provided'}
Estimated delivery: 2-5 working days

Track it anytime on the CakeDelight homepage under "My Orders" using your order ID (#${orderId}).

Thanks for ordering with CakeDelight!`;

  const itemsHtml = items.map(i =>
    `<li>${i.cakeName} × ${i.quantity} — ₹${i.price * i.quantity}</li>`
  ).join('');

  const html = `
    <p>Hi,</p>
    <p>Your CakeDelight order <strong>#${orderId}</strong> is confirmed!</p>
    <ul>${itemsHtml}</ul>
    <p><strong>Total:</strong> ₹${total}<br/>
    <strong>Delivery address:</strong> ${deliveryAddress || 'Not provided'}<br/>
    <strong>Estimated delivery:</strong> 2-5 working days</p>
    <p>Track it anytime on the CakeDelight homepage under "My Orders" using your order ID (#${orderId}).</p>
    <p>Thanks for ordering with CakeDelight!</p>
  `;

  return {
    subject: `Your CakeDelight order #${orderId} is confirmed`,
    text,
    html
  };
}

// Sends the confirmation email. Returns { sent: boolean, mode: 'smtp' | 'logged' }
// so the caller can record accurate delivery status.
async function sendOrderConfirmationEmail(order, toEmail) {
  const { subject, text, html } = buildOrderConfirmationEmail(order);

  if (!transporter || !toEmail) {
    // No SMTP configured, or no customer email captured yet — log instead
    // of failing, so the demo flow still completes end to end.
    console.log(`[EMAIL - not sent, logged only] To: ${toEmail || '(no email on file)'}\n${text}`);
    return { sent: false, mode: 'logged' };
  }

  await transporter.sendMail({
    from: `"CakeDelight" <${GMAIL_USER}>`,
    to: toEmail,
    subject,
    text,
    html
  });

  return { sent: true, mode: 'smtp' };
}

module.exports = { sendOrderConfirmationEmail };
