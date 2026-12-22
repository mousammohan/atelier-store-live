// Atelier Store Live — one shared backend for the customer store and the
// separate admin. Products, orders, customers, offers, banner, waitlist and
// the audit log all live here; the frontend stores nothing.

import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

const ts = (name: string) => integer(name, { mode: "timestamp_ms" });

export const adminAuth = sqliteTable("admin_auth", {
  id: integer("id").primaryKey(),
  pinHash: text("pin_hash").notNull(),
  salt: text("salt").notNull(),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  lockedUntil: ts("locked_until"),
  createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
});

export const adminSessions = sqliteTable("admin_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  expiresAt: ts("expires_at").notNull(),
  createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
});

export const products = sqliteTable("products", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  sku: text("sku").notNull().default(""),
  category: text("category").notNull(),
  badge: text("badge"),
  description: text("description").notNull().default(""),
  priceCents: integer("price_cents").notNull(),
  compareAtCents: integer("compare_at_cents"),
  stock: integer("stock").notNull().default(0),
  status: text("status", { enum: ["active", "draft", "archived"] }).notNull().default("active"),
  imageKey: text("image_key").notNull().default(""),
  imageKey2: text("image_key2").notNull().default(""),
  colorsJson: text("colors_json").notNull().default("[]"),
  colorNamesJson: text("color_names_json").notNull().default("[]"),
  sizesJson: text("sizes_json").notNull().default('["XS","S","M","L","XL"]'),
  soldOutJson: text("sold_out_json").notNull().default("[]"),
  women: integer("women").notNull().default(0),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
  updatedAt: ts("updated_at").notNull().$defaultFn(() => new Date()),
});

export const orders = sqliteTable("orders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  number: text("number").notNull().unique(),
  customerName: text("customer_name").notNull(),
  customerEmail: text("customer_email").notNull(),
  phone: text("phone").notNull().default(""),
  address: text("address").notNull().default(""),
  city: text("city").notNull().default(""),
  postalCode: text("postal_code").notNull().default(""),
  country: text("country").notNull().default(""),
  currency: text("currency").notNull().default("EUR"),
  subtotalCents: integer("subtotal_cents").notNull(),
  shippingCents: integer("shipping_cents").notNull().default(0),
  discountCents: integer("discount_cents").notNull().default(0),
  totalCents: integer("total_cents").notNull(),
  status: text("status", { enum: ["new", "processing", "shipped", "delivered", "cancelled"] })
    .notNull()
    .default("new"),
  paymentStatus: text("payment_status", {
    enum: ["pending_payment", "paid", "refunded", "cancelled"],
  })
    .notNull()
    .default("pending_payment"),
  paymentLabel: text("payment_label").notNull().default("Pending payment — preview checkout, no payment taken"),
  offerCode: text("offer_code").notNull().default(""),
  itemsJson: text("items_json").notNull().default("[]"),
  createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
  updatedAt: ts("updated_at").notNull().$defaultFn(() => new Date()),
});

export const customers = sqliteTable("customers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  phone: text("phone").notNull().default(""),
  city: text("city").notNull().default(""),
  country: text("country").notNull().default(""),
  note: text("note").notNull().default(""),
  createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
  updatedAt: ts("updated_at").notNull().$defaultFn(() => new Date()),
});

export const offers = sqliteTable("offers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  code: text("code").notNull().unique(),
  kind: text("kind", { enum: ["percent", "fixed"] }).notNull().default("percent"),
  value: integer("value").notNull(),
  minSpendCents: integer("min_spend_cents").notNull().default(0),
  active: integer("active").notNull().default(1),
  startsOn: text("starts_on").notNull().default(""),
  endsOn: text("ends_on").notNull().default(""),
  createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
});

export const banner = sqliteTable("banner", {
  id: integer("id").primaryKey(),
  announcement: text("announcement").notNull().default(""),
  headline: text("headline").notNull().default(""),
  subheadline: text("subheadline").notNull().default(""),
  ctaLabel: text("cta_label").notNull().default(""),
  secondaryLabel: text("secondary_label").notNull().default(""),
  updatedAt: ts("updated_at").notNull().$defaultFn(() => new Date()),
});

export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey(),
  storeName: text("store_name").notNull().default("Atelier"),
  currency: text("currency").notNull().default("EUR"),
  contactEmail: text("contact_email").notNull().default(""),
  lowStockThreshold: integer("low_stock_threshold").notNull().default(5),
  freeShippingCents: integer("free_shipping_cents").notNull().default(15000),
  shippingCents: integer("shipping_cents").notNull().default(495),
});

export const waitlist = sqliteTable("waitlist", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  email: text("email").notNull(),
  kind: text("kind", { enum: ["drop", "newsletter"] }).notNull().default("drop"),
  editPref: text("edit_pref").notNull().default(""),
  createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
});

export const auditLog = sqliteTable("audit_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  action: text("action").notNull(),
  detail: text("detail").notNull().default(""),
  createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
});
