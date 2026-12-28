'use strict';
const { z } = require('zod');

const text = (min, max) => z.string().trim().min(min, `Must be at least ${min} characters.`).max(max);
const email = z.string().trim().toLowerCase().email('Enter a valid email address.').max(120);
const phone = z.string().trim().regex(/^\+?[0-9][0-9\s-]{8,14}$/, 'Enter a valid phone number.');
const pincode = z.string().trim().regex(/^[1-9][0-9]{5}$/, 'Enter a valid 6-digit pincode.');
const password = z.string().min(8, 'Password must be at least 8 characters.').max(72);
const ORDER_STATUSES = ['pending_payment', 'paid', 'packed', 'shipped', 'delivered', 'cancelled', 'refunded'];

const address = z.object({
  name: text(2, 80),
  email,
  phone,
  address1: text(5, 160),
  address2: z.string().trim().max(160).optional().default(''),
  city: text(2, 60),
  state: text(2, 60),
  pincode,
});

const productQuery = z.object({
  category: z.string().max(40).optional(),
  search: z.string().max(80).optional(),
  sort: z.enum(['featured', 'newest', 'rating', 'price-asc', 'price-desc']).catch('featured'),
});

const orderCreate = z.object({
  items: z.array(z.object({
    id: z.string().trim().min(1).max(40),
    color: z.string().trim().min(1).max(40),
    qty: z.coerce.number().int().min(1, 'Quantity must be at least 1.').max(10),
  })).min(1, 'Your bag is empty.').max(20),
  promo: z.string().trim().max(30).optional().default(''),
  customer: address,
  paymentMethod: z.enum(['online', 'cod']).catch('online'),
  giftWrap: z.boolean().optional().default(false),
});

const contact = z.object({
  name: text(2, 80),
  email,
  topic: z.enum(['General', 'Order help', 'Wholesale', 'Custom engraving', 'Collab']).catch('General'),
  message: text(10, 1000),
  company: z.string().max(200).optional().default(''), // honeypot
  'cf-turnstile-response': z.string().max(2048).optional(),
});

const newsletter = z.object({ email, company: z.string().max(200).optional().default('') });

const register = z.object({ name: text(2, 80), email, phone: phone.optional().or(z.literal('')), password });
const login = z.object({ email, password: z.string().min(1).max(72) });
const forgot = z.object({ email });
const resetPassword = z.object({ token: z.string().min(20).max(200), password });

const trackQuery = z.object({ orderId: z.string().trim().min(4).max(40), email });

const reviewCreate = z.object({
  name: text(2, 60),
  email,
  rating: z.coerce.number().int().min(1).max(5),
  title: text(3, 80),
  body: text(10, 1000),
});
const reviewModerate = z.object({ status: z.enum(['approved', 'rejected']) });
const notifyCreate = z.object({ email, colorName: text(1, 40) });

const productInput = z.object({
  id: z.string().regex(/^[a-z0-9-]{3,40}$/, 'Use lowercase letters, numbers and dashes.').optional(),
  name: text(2, 120),
  tagline: z.string().trim().max(160).default(''),
  category: text(2, 40),
  price: z.coerce.number().int().min(1).max(500000),
  compareAt: z.coerce.number().int().min(0).nullable().optional(),
  currency: z.string().max(4).default('₹'),
  badge: z.string().trim().max(30).nullable().optional(),
  description: z.string().trim().max(3000).default(''),
  specifications: z.record(z.string(), z.string().max(200)).default({}),
  highlights: z.array(z.string().trim().max(160)).max(8).default([]),
  images: z.array(z.string().max(300)).max(8).default([]),
  isNew: z.boolean().default(false),
  active: z.boolean().default(true),
  variants: z.array(z.object({
    colorName: text(1, 40),
    colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Colour must be a hex code like #1E1E1E.'),
    stock: z.coerce.number().int().min(0).max(100000),
  })).min(1).max(8),
});
const productPatch = productInput.partial();

const promoCreate = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3,20}$/, 'Code: 3–20 letters or digits.'),
  percent: z.coerce.number().int().min(1).max(90),
  label: text(3, 80),
  active: z.boolean().default(true),
  maxUses: z.coerce.number().int().min(1).nullable().optional(),
  expiresAt: z.string().max(40).nullable().optional(),
});
const promoPatch = promoCreate.omit({ code: true }).partial();

const adminOrderPatch = z.object({
  status: z.enum(ORDER_STATUSES),
  trackingNumber: z.string().trim().max(60).optional(),
  courier: z.string().trim().max(40).optional(),
});
const messagePatch = z.object({ status: z.enum(['new', 'open', 'closed']) });
const returnPatch = z.object({ status: z.enum(['requested', 'approved', 'received', 'refunded', 'rejected']) });
const returnRequest = z.object({ reason: text(5, 500), token: z.string().max(100).optional() });

module.exports = {
  ORDER_STATUSES, address, productQuery, orderCreate, contact, newsletter, register, login, forgot,
  resetPassword, trackQuery, reviewCreate, reviewModerate, notifyCreate, productInput, productPatch,
  promoCreate, promoPatch, adminOrderPatch, messagePatch, returnPatch, returnRequest,
};
