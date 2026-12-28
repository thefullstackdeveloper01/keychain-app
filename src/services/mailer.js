'use strict';
const nodemailer = require('nodemailer');
const config = require('../config');
const logger = require('../lib/logger');

let transport;
function getTransport() {
  if (transport) return transport;
  transport = config.smtp.host
    ? nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
    })
    : nodemailer.createTransport({ jsonTransport: true }); // dev: builds the message, sends nothing
  return transport;
}

/** Never throws: email problems must not break a checkout. */
async function send({ to, subject, text }) {
  try {
    await getTransport().sendMail({ from: config.smtp.from, to, subject, text });
    if (!config.smtp.host) logger.info({ to, subject }, 'email logged (SMTP not configured)');
    return true;
  } catch (err) {
    logger.error({ err, to, subject }, 'email failed');
    return false;
  }
}

const money = (n) => `₹${Number(n).toLocaleString('en-IN')}`;

function orderConfirmation(order) {
  const lines = order.items.map((i) => `  - ${i.name} (${i.color}) x${i.qty}: ${money(i.lineTotal)}`).join('\n');
  return send({
    to: order.email,
    subject: `Order ${order.id} confirmed 🎉`,
    text: `Hi ${order.name},\n\nThanks for your order! We're packing it now.\n\n${lines}\n\nTotal paid: ${money(order.total)} (incl. GST)\nShipping to: ${order.address.line1}, ${order.address.city} ${order.address.pincode}\n\nTrack anytime at ${config.siteUrl}/track\n\n— Carry Co.`,
  });
}

function orderStatus(order) {
  const tracking = order.trackingNumber ? `\nCourier: ${order.courier || '-'}\nTracking: ${order.trackingNumber}` : '';
  return send({
    to: order.email,
    subject: `Order ${order.id} is now ${order.status.replace('_', ' ')}`,
    text: `Hi ${order.name},\n\nYour order ${order.id} status: ${order.status}.${tracking}\n\n— Carry Co.`,
  });
}

function contactAlert(msg) {
  return send({
    to: config.smtp.adminTo,
    subject: `[Contact] ${msg.topic} from ${msg.name}`,
    text: `From: ${msg.name} <${msg.email}>\nTopic: ${msg.topic}\n\n${msg.message}`,
  });
}

function newsletterConfirm(email, url) {
  return send({
    to: email,
    subject: 'Confirm your Carry Co. drop list',
    text: `Tap to confirm and get early access to every drop:\n${url}\n\nIf you didn't ask for this, ignore this email.`,
  });
}

module.exports = { send, orderConfirmation, orderStatus, contactAlert, newsletterConfirm };
