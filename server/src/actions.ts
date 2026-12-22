// Atelier Store Live — one shared backend for the customer store and the
// separate admin page.
//
// Store actions (public): getStorefront, placeOrder, joinWaitlist, seedCatalog.
// Admin actions: every one requires a server-checked PIN session. The PIN is
// stored salted + SHA-256 hashed, sessions are random tokens stored hashed
// with a sliding 30-minute expiry, 5 failed attempts lock login for
// 5 minutes, and the client keeps the token in memory only (never web
// storage). Checkout is a preview: orders are saved as pending payment and
// no card data is ever collected or stored.

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const SESSION_MS = 30 * 60 * 1000;
const MAX_FAILED = 5;
const LOCKOUT_MS = 5 * 60 * 1000;
const BUNDLE_RATE = 0.15;
// Complete-the-set partner per category (mirrors the storefront).
const BUNDLE_WITH: Record<string, string> = {
  Hoodies: "cargo-pant",
  Knitwear: "cargo-pant",
  Outerwear: "dune-hoodie",
  "T-Shirts": "cargo-pant",
  Trousers: "rib-tee",
  Accessories: "dune-hoodie",
  Women: "crew-hoodie",
};

const pinField = z.string().trim().regex(/^\d{6,8}$/, "PIN must be 6 to 8 digits");
const tokenField = z.string().min(16).max(200);
const cleanText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => s.replace(/[<>\u0000-\u001f]/g, "").trim());
const requiredText = (max: number, label: string) =>
  cleanText(max).pipe(z.string().min(1, `${label} is required`));
const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .max(160)
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a valid email address");

async function sha256(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function audit(ctx: Ctx, action: string, detail = "") {
  await ctx.db<typeof schema>().insert(schema.auditLog).values({ action, detail });
}

async function createSession(ctx: Ctx) {
  const token = `${crypto.randomUUID()}.${crypto.randomUUID()}`;
  const expiresAt = new Date(Date.now() + SESSION_MS);
  await ctx.db<typeof schema>().insert(schema.adminSessions).values({
    tokenHash: await sha256(token),
    expiresAt,
  });
  return { token, expiresAt: expiresAt.toISOString() };
}

/** Verifies the session token and slides its expiry. Throws when locked. */
async function requireSession(ctx: Ctx, token: string) {
  const db = ctx.db<typeof schema>();
  const hash = await sha256(token);
  const [session] = await db
    .select()
    .from(schema.adminSessions)
    .where(eq(schema.adminSessions.tokenHash, hash));
  if (!session || session.expiresAt.getTime() < Date.now()) {
    if (session) await db.delete(schema.adminSessions).where(eq(schema.adminSessions.tokenHash, hash));
    throw new Error("Session locked. Enter your PIN again.");
  }
  await db
    .update(schema.adminSessions)
    .set({ expiresAt: new Date(Date.now() + SESSION_MS) })
    .where(eq(schema.adminSessions.tokenHash, hash));
}

const sessionResponse = z.object({ token: z.string(), expiresAt: z.string() });
const okResponse = z.object({ ok: z.boolean() });

const productShape = z.object({
  id: z.number(),
  slug: z.string(),
  name: z.string(),
  sku: z.string(),
  category: z.string(),
  badge: z.string().nullable(),
  description: z.string(),
  priceCents: z.number(),
  compareAtCents: z.number().nullable(),
  stock: z.number(),
  status: z.enum(["active", "draft", "archived"]),
  imageKey: z.string(),
  imageKey2: z.string(),
  colors: z.array(z.string()),
  colorNames: z.array(z.string()),
  sizes: z.array(z.string()),
  soldOut: z.array(z.string()),
  women: z.boolean(),
  sortOrder: z.number(),
});
type ProductRow = typeof schema.products.$inferSelect;
const parseList = (json: string): string[] => {
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};
const toProduct = (r: ProductRow) => ({
  id: r.id,
  slug: r.slug,
  name: r.name,
  sku: r.sku,
  category: r.category,
  badge: r.badge,
  description: r.description,
  priceCents: r.priceCents,
  compareAtCents: r.compareAtCents,
  stock: r.stock,
  status: r.status,
  imageKey: r.imageKey,
  imageKey2: r.imageKey2,
  colors: parseList(r.colorsJson),
  colorNames: parseList(r.colorNamesJson),
  sizes: parseList(r.sizesJson),
  soldOut: parseList(r.soldOutJson),
  women: r.women === 1,
  sortOrder: r.sortOrder,
});

const orderItemShape = z.object({
  slug: z.string(),
  name: z.string(),
  size: z.string(),
  color: z.string(),
  qty: z.number(),
  priceCents: z.number(),
  imageKey: z.string(),
});
const orderShape = z.object({
  id: z.number(),
  number: z.string(),
  customerName: z.string(),
  customerEmail: z.string(),
  phone: z.string(),
  address: z.string(),
  city: z.string(),
  postalCode: z.string(),
  country: z.string(),
  currency: z.string(),
  subtotalCents: z.number(),
  shippingCents: z.number(),
  discountCents: z.number(),
  totalCents: z.number(),
  status: z.enum(["new", "processing", "shipped", "delivered", "cancelled"]),
  paymentStatus: z.enum(["pending_payment", "paid", "refunded", "cancelled"]),
  paymentLabel: z.string(),
  offerCode: z.string(),
  items: z.array(orderItemShape),
  createdAt: z.string(),
});
type OrderRow = typeof schema.orders.$inferSelect;
const toOrder = (r: OrderRow) => ({
  id: r.id,
  number: r.number,
  customerName: r.customerName,
  customerEmail: r.customerEmail,
  phone: r.phone,
  address: r.address,
  city: r.city,
  postalCode: r.postalCode,
  country: r.country,
  currency: r.currency,
  subtotalCents: r.subtotalCents,
  shippingCents: r.shippingCents,
  discountCents: r.discountCents,
  totalCents: r.totalCents,
  status: r.status,
  paymentStatus: r.paymentStatus,
  paymentLabel: r.paymentLabel,
  offerCode: r.offerCode,
  items: (() => {
    try {
      const v = JSON.parse(r.itemsJson) as unknown;
      return Array.isArray(v) ? (v as z.infer<typeof orderItemShape>[]) : [];
    } catch {
      return [];
    }
  })(),
  createdAt: r.createdAt.toISOString(),
});

const bannerShape = z.object({
  announcement: z.string(),
  headline: z.string(),
  subheadline: z.string(),
  ctaLabel: z.string(),
  secondaryLabel: z.string(),
});
const settingsShape = z.object({
  storeName: z.string(),
  currency: z.string(),
  contactEmail: z.string(),
  lowStockThreshold: z.number(),
  freeShippingCents: z.number(),
  shippingCents: z.number(),
});
const offerShape = z.object({
  id: z.number(),
  code: z.string(),
  kind: z.enum(["percent", "fixed"]),
  value: z.number(),
  minSpendCents: z.number(),
  active: z.boolean(),
  startsOn: z.string(),
  endsOn: z.string(),
});
type OfferRow = typeof schema.offers.$inferSelect;
const toOffer = (r: OfferRow) => ({
  id: r.id,
  code: r.code,
  kind: r.kind,
  value: r.value,
  minSpendCents: r.minSpendCents,
  active: r.active === 1,
  startsOn: r.startsOn,
  endsOn: r.endsOn,
});

async function loadSettings(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.id, 1));
  if (row) return row;
  const [created] = await db.insert(schema.settings).values({ id: 1 }).returning();
  if (!created) throw new Error("Could not load settings.");
  return created;
}

async function loadBanner(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const [row] = await db.select().from(schema.banner).where(eq(schema.banner.id, 1));
  if (row) return row;
  const [created] = await db
    .insert(schema.banner)
    .values({
      id: 1,
      announcement: "Free shipping over €150 · Free returns within 30 days · New drop live",
      headline: "Walk the city soft.",
      subheadline: "Heavyweight neutrals, cut boxy and finished soft. New season, same quiet palette.",
      ctaLabel: "Shop Now",
      secondaryLabel: "Collections",
    })
    .returning();
  if (!created) throw new Error("Could not load banner.");
  return created;
}

const CATALOG: Array<{
  slug: string; name: string; category: string; price: number; was: number | null;
  badge: string | null; img: string; img2: string; colors: string[]; colorNames: string[];
  sizes: string[]; sold: string[]; desc: string; women: boolean; stock: number;
}> = [
  { slug: "dune-hoodie", name: "Dune Hoodie", category: "Hoodies", price: 89, was: null, badge: "New in", img: "hoodie1", img2: "hoodie2", colors: ["#d8c3ab", "#3B2A20", "#EDEDED"], colorNames: ["Dune", "Espresso", "Ecru"], sizes: ["XS", "S", "M", "L", "XL"], sold: ["XS"], desc: "Heavyweight brushed fleece with a dropped shoulder and a clean, unbranded front. Cut boxy, finished soft.", women: false, stock: 24 },
  { slug: "wall-hoodie", name: "Wall Hoodie", category: "Hoodies", price: 95, was: 120, badge: "Sale", img: "hoodie2", img2: "hoodie1", colors: ["#c9b8a6", "#222222"], colorNames: ["Stone", "Black"], sizes: ["XS", "S", "M", "L", "XL"], sold: ["XL"], desc: "Garment-dyed for a lived-in wash. Double-lined hood, hidden phone pocket, ribbed side gussets.", women: false, stock: 17 },
  { slug: "ecru-knit", name: "Ecru Cable Knit", category: "Knitwear", price: 129, was: null, badge: "New in", img: "knit1", img2: "knit2", colors: ["#efe6d8", "#b99f83"], colorNames: ["Ecru", "Camel"], sizes: ["XS", "S", "M", "L", "XL"], sold: [], desc: "Chunky cable knit in a wool blend. Relaxed through the body with a soft roll neck.", women: true, stock: 19 },
  { slug: "cloud-knit", name: "Cloud Knit", category: "Knitwear", price: 119, was: null, badge: null, img: "knit2", img2: "knit1", colors: ["#f4f1ea", "#8d7a68"], colorNames: ["Cloud", "Taupe"], sizes: ["XS", "S", "M", "L", "XL"], sold: ["S"], desc: "Featherlight knit with an oversized sleeve. Layer it over tees or wear it on its own.", women: true, stock: 5 },
  { slug: "stone-puffer", name: "Stone Puffer", category: "Outerwear", price: 189, was: 240, badge: "Sale", img: "jacket1", img2: "jacket2", colors: ["#b7ac9c", "#2c2c2c"], colorNames: ["Stone", "Black"], sizes: ["XS", "S", "M", "L", "XL"], sold: [], desc: "Matte recycled shell, responsibly sourced fill and a storm placket. Warm without the bulk.", women: false, stock: 14 },
  { slug: "city-puffer", name: "City Puffer", category: "Outerwear", price: 199, was: null, badge: "New in", img: "jacket2", img2: "jacket1", colors: ["#a99e8d", "#3B2A20"], colorNames: ["Sage stone", "Espresso"], sizes: ["XS", "S", "M", "L", "XL"], sold: ["XS", "XL"], desc: "Cropped city puffer with a high collar and two-way zip. Made for cold platforms and late trains.", women: false, stock: 11 },
  { slug: "camel-coat", name: "Camel Long Coat", category: "Outerwear", price: 249, was: null, badge: null, img: "coat2", img2: "coat1", colors: ["#b98a5e", "#3B2A20"], colorNames: ["Camel", "Espresso"], sizes: ["XS", "S", "M", "L", "XL"], sold: [], desc: "Floor-skimming tailored coat in a wool blend. Sharp lapel, hidden closure, fully lined.", women: true, stock: 8 },
  { slug: "street-coat", name: "Street Coat", category: "Outerwear", price: 239, was: 290, badge: "Sale", img: "coat1", img2: "coat2", colors: ["#c09a6d", "#222222"], colorNames: ["Tan", "Black"], sizes: ["XS", "S", "M", "L", "XL"], sold: ["M"], desc: "An oversized overcoat with dropped shoulders. Throw it over everything from October to March.", women: true, stock: 9 },
  { slug: "rib-tee", name: "Rib Tee", category: "T-Shirts", price: 45, was: null, badge: "New in", img: "tee1", img2: "tee2", colors: ["#f2ede3", "#222222", "#9aa08d"], colorNames: ["Ecru", "Black", "Sage"], sizes: ["XS", "S", "M", "L", "XL"], sold: [], desc: "Heavyweight 240gsm cotton with a ribbed collar that keeps its shape wash after wash.", women: false, stock: 42 },
  { slug: "sage-tee", name: "Sage Tee", category: "T-Shirts", price: 45, was: 55, badge: "Sale", img: "tee2", img2: "tee1", colors: ["#b9bda9", "#f2ede3"], colorNames: ["Sage", "Ecru"], sizes: ["XS", "S", "M", "L", "XL"], sold: ["XS"], desc: "Garment-dyed sage tee, boxy through the body with a slightly longer sleeve.", women: false, stock: 31 },
  { slug: "cargo-pant", name: "Cargo Pant", category: "Trousers", price: 99, was: null, badge: null, img: "cargo1", img2: "cargo2", colors: ["#222222", "#6b6a55"], colorNames: ["Black", "Olive"], sizes: ["XS", "S", "M", "L", "XL"], sold: [], desc: "Wide-leg cargo in heavy twill. Six pockets, adjustable hem, sits low on the waist.", women: false, stock: 26 },
  { slug: "duo-cargo", name: "Duo Cargo Set", category: "Trousers", price: 109, was: null, badge: "New in", img: "cargo2", img2: "cargo1", colors: ["#6b6a55", "#222222"], colorNames: ["Olive", "Black"], sizes: ["XS", "S", "M", "L", "XL"], sold: ["L"], desc: "Utility cargo with a cropped companion top in mind. Built to move, cut to stack over boots.", women: true, stock: 15 },
  { slug: "studio-cap", name: "Studio Cap", category: "Accessories", price: 39, was: null, badge: null, img: "cap1", img2: "cap2", colors: ["#222222", "#d8c3ab"], colorNames: ["Black", "Dune"], sizes: ["One size"], sold: [], desc: "Six-panel cap in washed twill with an adjustable strap and tonal embroidery.", women: false, stock: 36 },
  { slug: "court-cap", name: "Court Cap", category: "Accessories", price: 39, was: 49, badge: "Sale", img: "cap2", img2: "cap1", colors: ["#222222", "#EDEDED"], colorNames: ["Black", "Ecru"], sizes: ["One size"], sold: [], desc: "Low-profile court cap. Unstructured crown, curved brim, goes with the whole rail.", women: false, stock: 3 },
  { slug: "matching-set", name: "Matching Set", category: "Women", price: 149, was: null, badge: "New in", img: "women2", img2: "women1", colors: ["#e3cdb4", "#3B2A20"], colorNames: ["Sand", "Espresso"], sizes: ["XS", "S", "M", "L", "XL"], sold: [], desc: "A soft two-piece in brushed jersey — hoodie and wide-leg trouser, dyed to match.", women: true, stock: 13 },
  { slug: "crew-hoodie", name: "Crew Hoodie", category: "Women", price: 85, was: null, badge: null, img: "women1", img2: "women2", colors: ["#d8c3ab", "#222222"], colorNames: ["Dune", "Black"], sizes: ["XS", "S", "M", "L", "XL"], sold: ["S", "M"], desc: "The crew's favourite: relaxed hoodie in loopback cotton with a kangaroo pocket.", women: true, stock: 4 },
];

/** Seeds the starting catalogue/banner/offer once; never overwrites edits. */
async function ensureSeed(ctx: Ctx): Promise<boolean> {
  const db = ctx.db<typeof schema>();
  await loadSettings(ctx);
  await loadBanner(ctx);
  const existing = await db.select({ id: schema.products.id }).from(schema.products).limit(1);
  if (existing.length > 0) return false;
  await db.insert(schema.products).values(
    CATALOG.map((p, i) => ({
      slug: p.slug,
      name: p.name,
      sku: `ATL-${1001 + i}`,
      category: p.category,
      badge: p.badge,
      description: p.desc,
      priceCents: p.price * 100,
      compareAtCents: p.was ? p.was * 100 : null,
      stock: p.stock,
      status: "active" as const,
      imageKey: p.img,
      imageKey2: p.img2,
      colorsJson: JSON.stringify(p.colors),
      colorNamesJson: JSON.stringify(p.colorNames),
      sizesJson: JSON.stringify(p.sizes),
      soldOutJson: JSON.stringify(p.sold),
      women: p.women ? 1 : 0,
      sortOrder: i,
    })),
  );
  const offers = await db.select({ id: schema.offers.id }).from(schema.offers).limit(1);
  if (offers.length === 0) {
    await db.insert(schema.offers).values({
      code: "SOFT10", kind: "percent", value: 10, minSpendCents: 0, active: 1,
    });
  }
  await audit(ctx, "Catalogue seeded", `${CATALOG.length} products`);
  return true;
}

function offerLive(o: OfferRow, today: string): boolean {
  if (o.active !== 1) return false;
  if (o.startsOn && o.startsOn > today) return false;
  if (o.endsOn && o.endsOn < today) return false;
  return true;
}

export const Actions = {
  /* ---------------- store (public) ---------------- */

  seedCatalog: defineAction({
    description: "Seeds the starting product catalogue, banner and welcome offer once; safe to call again, never overwrites admin edits.",
    request: z.object({}),
    response: z.object({ seeded: z.boolean(), products: z.number() }),
    async handler(ctx) {
      const seeded = await ensureSeed(ctx);
      const rows = await ctx.db<typeof schema>().select({ id: schema.products.id }).from(schema.products);
      ctx.invalidateQueries();
      return { seeded, products: rows.length };
    },
  }),

  getStorefront: defineAction({
    description: "Returns everything the customer store renders: active products, homepage banner, shipping settings and live offers.",
    request: z.object({}),
    response: z.object({
      products: z.array(productShape),
      banner: bannerShape,
      settings: settingsShape,
      offers: z.array(offerShape),
    }),
    async handler(ctx) {
      await ensureSeed(ctx);
      const db = ctx.db<typeof schema>();
      const [productRows, bannerRow, settingsRow, offerRows] = await Promise.all([
        db.select().from(schema.products).where(eq(schema.products.status, "active"))
          .orderBy(asc(schema.products.sortOrder), asc(schema.products.name)),
        loadBanner(ctx),
        loadSettings(ctx),
        db.select().from(schema.offers).orderBy(asc(schema.offers.code)),
      ]);
      const today = new Date().toISOString().slice(0, 10);
      return {
        products: productRows.map(toProduct),
        banner: {
          announcement: bannerRow.announcement,
          headline: bannerRow.headline,
          subheadline: bannerRow.subheadline,
          ctaLabel: bannerRow.ctaLabel,
          secondaryLabel: bannerRow.secondaryLabel,
        },
        settings: {
          storeName: settingsRow.storeName,
          currency: settingsRow.currency,
          contactEmail: settingsRow.contactEmail,
          lowStockThreshold: settingsRow.lowStockThreshold,
          freeShippingCents: settingsRow.freeShippingCents,
          shippingCents: settingsRow.shippingCents,
        },
        offers: offerRows.filter((o) => offerLive(o, today)).map(toOffer),
      };
    },
  }),

  placeOrder: defineAction({
    description: "Places a guest checkout order: prices, bundle saving, offer and shipping are recomputed server-side, stock is decremented, the customer is saved, and the order appears in admin as pending payment (preview checkout, no payment taken).",
    request: z.object({
      name: requiredText(120, "Full name"),
      email: emailField,
      phone: cleanText(40).default(""),
      address: requiredText(240, "Address"),
      city: requiredText(100, "City"),
      postalCode: requiredText(20, "Postcode"),
      country: requiredText(100, "Country"),
      currency: z.enum(["EUR", "USD", "GBP"]).default("EUR"),
      delivery: z.enum(["standard", "express"]).default("standard"),
      offerCode: cleanText(40).default(""),
      items: z.array(z.object({
        slug: z.string().trim().min(1).max(120),
        size: z.string().trim().min(1).max(20),
        color: cleanText(60).default(""),
        qty: z.number().int().min(1).max(5),
        setWith: z.string().trim().max(120).default(""),
      })).min(1, "Your bag is empty").max(30),
    }),
    response: z.object({ order: orderShape }),
    async handler(ctx, args) {
      await ensureSeed(ctx);
      const db = ctx.db<typeof schema>();
      const settingsRow = await loadSettings(ctx);
      const all = await db.select().from(schema.products);
      const bySlug = new Map(all.map((p) => [p.slug, p]));

      const lines = args.items.map((item) => {
        const product = bySlug.get(item.slug);
        if (!product || product.status !== "active") {
          throw new Error("One item in your bag is no longer available. Refresh the store and try again.");
        }
        const sizes = parseList(product.sizesJson);
        const soldOut = parseList(product.soldOutJson);
        if (sizes.length > 0 && !sizes.includes(item.size)) {
          throw new Error(`${product.name} does not come in size ${item.size}.`);
        }
        if (soldOut.includes(item.size)) {
          throw new Error(`${product.name} in size ${item.size} just sold out. Pick another size.`);
        }
        if (product.stock <= 0) {
          throw new Error(`${product.name} is out of stock.`);
        }
        return { item, product };
      });

      const subtotalCents = lines.reduce((s, l) => s + l.product.priceCents * l.item.qty, 0);

      // Complete-the-set saving: 15% on a verified bundle pair, once per pair.
      let bundleDiscount = 0;
      const counted = new Set<string>();
      lines.forEach((line, i) => {
        const partnerSlug = line.item.setWith;
        if (!partnerSlug) return;
        const j = lines.findIndex((l) => l.product.slug === partnerSlug);
        if (j < 0 || j === i) return;
        const partner = lines[j];
        if (!partner) return;
        const validPair =
          BUNDLE_WITH[line.product.category] === partner.product.slug ||
          BUNDLE_WITH[partner.product.category] === line.product.slug;
        if (!validPair) return;
        const key = [Math.min(i, j), Math.max(i, j)].join(":");
        if (counted.has(key)) return;
        counted.add(key);
        const pairs = Math.min(line.item.qty, partner.item.qty);
        bundleDiscount += Math.round(
          (line.product.priceCents + partner.product.priceCents) * pairs * BUNDLE_RATE,
        );
      });

      // Offer code, validated server-side.
      let offerDiscount = 0;
      let appliedCode = "";
      const code = args.offerCode.trim().toUpperCase();
      if (code) {
        const [offer] = await db.select().from(schema.offers).where(eq(schema.offers.code, code));
        const today = new Date().toISOString().slice(0, 10);
        if (!offer || !offerLive(offer, today)) {
          throw new Error(`Code ${code} is not valid.`);
        }
        if (subtotalCents < offer.minSpendCents) {
          throw new Error(
            `Code ${code} needs a minimum spend of €${(offer.minSpendCents / 100).toFixed(0)}.`,
          );
        }
        const base = Math.max(0, subtotalCents - bundleDiscount);
        offerDiscount = offer.kind === "percent"
          ? Math.round((base * Math.min(offer.value, 90)) / 100)
          : Math.min(offer.value, base);
        appliedCode = code;
      }

      const discountCents = Math.min(subtotalCents, bundleDiscount + offerDiscount);
      const afterDiscount = subtotalCents - discountCents;
      const shippingCents = args.delivery === "express"
        ? 1295
        : afterDiscount >= settingsRow.freeShippingCents ? 0 : settingsRow.shippingCents;
      const totalCents = afterDiscount + shippingCents;

      const itemsSnapshot = lines.map((l) => ({
        slug: l.product.slug,
        name: l.product.name,
        size: l.item.size,
        color: l.item.color,
        qty: l.item.qty,
        priceCents: l.product.priceCents,
        imageKey: l.product.imageKey,
      }));

      const [inserted] = await db.insert(schema.orders).values({
        number: `ATL-TMP-${crypto.randomUUID().slice(0, 8)}`,
        customerName: args.name,
        customerEmail: args.email,
        phone: args.phone,
        address: args.address,
        city: args.city,
        postalCode: args.postalCode,
        country: args.country,
        currency: args.currency,
        subtotalCents,
        shippingCents,
        discountCents,
        totalCents,
        status: "new",
        paymentStatus: "pending_payment",
        offerCode: appliedCode,
        itemsJson: JSON.stringify(itemsSnapshot),
      }).returning();
      if (!inserted) throw new Error("Order could not be placed. Please try again.");
      const number = `ATL-${1000 + inserted.id}`;
      await db.update(schema.orders).set({ number }).where(eq(schema.orders.id, inserted.id));

      // Stock down, customer upserted from the order.
      for (const l of lines) {
        await db.update(schema.products)
          .set({ stock: Math.max(0, l.product.stock - l.item.qty), updatedAt: new Date() })
          .where(eq(schema.products.id, l.product.id));
      }
      const [existingCustomer] = await db.select().from(schema.customers)
        .where(eq(schema.customers.email, args.email));
      if (existingCustomer) {
        await db.update(schema.customers).set({
          name: args.name, phone: args.phone || existingCustomer.phone,
          city: args.city, country: args.country, updatedAt: new Date(),
        }).where(eq(schema.customers.id, existingCustomer.id));
      } else {
        await db.insert(schema.customers).values({
          name: args.name, email: args.email, phone: args.phone,
          city: args.city, country: args.country,
        });
      }
      await audit(ctx, "Order placed", `${number} · ${args.email} · €${(totalCents / 100).toFixed(2)} · pending payment`);
      ctx.invalidateQueries();
      return { order: toOrder({ ...inserted, number }) };
    },
  }),

  joinWaitlist: defineAction({
    description: "Adds an email to the drop waitlist or newsletter, stored server-side only.",
    request: z.object({
      email: emailField,
      kind: z.enum(["drop", "newsletter"]).default("drop"),
      editPref: cleanText(40).default(""),
    }),
    response: z.object({ ok: z.boolean(), already: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.waitlist).where(eq(schema.waitlist.email, args.email));
      if (rows.some((r) => r.kind === args.kind)) return { ok: true, already: true };
      await db.insert(schema.waitlist).values({
        email: args.email, kind: args.kind, editPref: args.editPref,
      });
      await audit(ctx, args.kind === "drop" ? "Drop waitlist joined" : "Newsletter joined", args.email);
      ctx.invalidateQueries();
      return { ok: true, already: false };
    },
  }),

  /* ---------------- admin auth ---------------- */

  authState: defineAction({
    description: "Reports whether the admin PIN still needs first-time setup and whether login is locked out.",
    request: z.object({}),
    response: z.object({
      setupRequired: z.boolean(),
      isOwner: z.boolean(),
      lockedUntil: z.string().nullable(),
      attemptsLeft: z.number(),
    }),
    async handler(ctx) {
      const [auth] = await ctx.db<typeof schema>().select().from(schema.adminAuth).where(eq(schema.adminAuth.id, 1));
      const lockedUntil =
        auth?.lockedUntil && auth.lockedUntil.getTime() > Date.now() ? auth.lockedUntil.toISOString() : null;
      return {
        setupRequired: !auth,
        isOwner: Boolean(ctx.viewer?.isOwner && ctx.viewer.source === "local" && ctx.viewer.authenticated),
        lockedUntil,
        attemptsLeft: Math.max(0, MAX_FAILED - (auth?.failedAttempts ?? 0)),
      };
    },
  }),

  setupPin: defineAction({
    description: "First-time setup: creates the admin PIN (stored hashed server-side) and opens a session. Owner only.",
    request: z.object({ pin: pinField }),
    response: sessionResponse,
    async handler(ctx, args) {
      // Initial PIN creation is restricted to the authenticated owner in
      // their own Muse client (verified local viewer). Guests, shared-link
      // visitors and peer collaborators can never claim the admin, and the
      // existing-row check below permanently disables setup once a PIN exists.
      const viewer = ctx.viewer;
      if (!viewer?.isOwner || viewer.source !== "local" || !viewer.authenticated) {
        throw new Error("Only the store owner can create the admin PIN. Open this admin from the owner account.");
      }
      const db = ctx.db<typeof schema>();
      const [existing] = await db.select().from(schema.adminAuth).where(eq(schema.adminAuth.id, 1));
      if (existing) throw new Error("A PIN is already set. Sign in instead.");
      const salt = crypto.randomUUID();
      await db.insert(schema.adminAuth).values({ id: 1, salt, pinHash: await sha256(`${salt}:${args.pin}`) });
      await audit(ctx, "Admin PIN created", "First-time setup");
      await ensureSeed(ctx);
      ctx.invalidateQueries();
      return createSession(ctx);
    },
  }),

  login: defineAction({
    description: "Checks the admin PIN with failed-attempt lockout and opens a session.",
    request: z.object({ pin: pinField }),
    response: sessionResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [auth] = await db.select().from(schema.adminAuth).where(eq(schema.adminAuth.id, 1));
      if (!auth) throw new Error("No PIN set yet. Create one first.");
      if (auth.lockedUntil && auth.lockedUntil.getTime() > Date.now()) {
        const mins = Math.ceil((auth.lockedUntil.getTime() - Date.now()) / 60000);
        throw new Error(`Too many failed attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`);
      }
      const match = (await sha256(`${auth.salt}:${args.pin}`)) === auth.pinHash;
      if (!match) {
        const failed = auth.failedAttempts + 1;
        const locked = failed >= MAX_FAILED;
        await db.update(schema.adminAuth).set({
          failedAttempts: locked ? 0 : failed,
          lockedUntil: locked ? new Date(Date.now() + LOCKOUT_MS) : null,
        }).where(eq(schema.adminAuth.id, 1));
        await audit(ctx, "Failed sign-in", locked ? "Lockout started" : `Attempt ${failed} of ${MAX_FAILED}`);
        ctx.invalidateQueries();
        throw new Error(
          locked
            ? "Too many failed attempts. Admin locked for 5 minutes."
            : `Wrong PIN. ${MAX_FAILED - failed} attempt${MAX_FAILED - failed === 1 ? "" : "s"} left before lockout.`,
        );
      }
      await db.update(schema.adminAuth).set({ failedAttempts: 0, lockedUntil: null }).where(eq(schema.adminAuth.id, 1));
      await audit(ctx, "Signed in");
      ctx.invalidateQueries();
      return createSession(ctx);
    },
  }),

  logout: defineAction({
    description: "Ends the admin session server-side (lock / sign out).",
    request: z.object({ token: tokenField }),
    response: okResponse,
    async handler(ctx, args) {
      await ctx.db<typeof schema>().delete(schema.adminSessions)
        .where(eq(schema.adminSessions.tokenHash, await sha256(args.token)));
      await audit(ctx, "Session locked");
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  changePin: defineAction({
    description: "Changes the admin PIN after checking the current one.",
    request: z.object({ token: tokenField, currentPin: pinField, newPin: pinField }),
    response: okResponse,
    async handler(ctx, args) {
      await requireSession(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const [auth] = await db.select().from(schema.adminAuth).where(eq(schema.adminAuth.id, 1));
      if (!auth || (await sha256(`${auth.salt}:${args.currentPin}`)) !== auth.pinHash) {
        throw new Error("Current PIN is wrong.");
      }
      const salt = crypto.randomUUID();
      await db.update(schema.adminAuth).set({ salt, pinHash: await sha256(`${salt}:${args.newPin}`) })
        .where(eq(schema.adminAuth.id, 1));
      await audit(ctx, "Admin PIN changed");
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  /* ---------------- admin data (session required) ---------------- */

  getDashboard: defineAction({
    description: "Dashboard totals, last-7-days sales, recent orders and low-stock products.",
    request: z.object({ token: tokenField }),
    response: z.object({
      settings: settingsShape,
      revenueCents: z.number(),
      ordersCount: z.number(),
      newOrders: z.number(),
      pendingPayment: z.number(),
      customersCount: z.number(),
      waitlistCount: z.number(),
      productsCount: z.number(),
      last7Days: z.array(z.object({ label: z.string(), totalCents: z.number(), orders: z.number() })),
      recentOrders: z.array(orderShape),
      lowStock: z.array(productShape),
    }),
    async handler(ctx, args) {
      await requireSession(ctx, args.token);
      await ensureSeed(ctx);
      const db = ctx.db<typeof schema>();
      const [settingsRow, orderRows, productRows, customerRows, waitlistRows] = await Promise.all([
        loadSettings(ctx),
        db.select().from(schema.orders).orderBy(desc(schema.orders.id)),
        db.select().from(schema.products).orderBy(asc(schema.products.sortOrder)),
        db.select().from(schema.customers),
        db.select().from(schema.waitlist),
      ]);
      const live = orderRows.filter((o) => o.status !== "cancelled");
      const days: Array<{ label: string; totalCents: number; orders: number }> = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const key = d.toDateString();
        const dayOrders = live.filter((o) => o.createdAt.toDateString() === key);
        days.push({
          label: d.toLocaleDateString("en-GB", { weekday: "short" }),
          totalCents: dayOrders.reduce((s, o) => s + o.totalCents, 0),
          orders: dayOrders.length,
        });
      }
      return {
        settings: {
          storeName: settingsRow.storeName, currency: settingsRow.currency,
          contactEmail: settingsRow.contactEmail,
          lowStockThreshold: settingsRow.lowStockThreshold,
          freeShippingCents: settingsRow.freeShippingCents,
          shippingCents: settingsRow.shippingCents,
        },
        revenueCents: live.reduce((s, o) => s + o.totalCents, 0),
        ordersCount: orderRows.length,
        newOrders: orderRows.filter((o) => o.status === "new").length,
        pendingPayment: orderRows.filter((o) => o.paymentStatus === "pending_payment").length,
        customersCount: customerRows.length,
        waitlistCount: waitlistRows.length,
        productsCount: productRows.filter((p) => p.status === "active").length,
        last7Days: days,
        recentOrders: orderRows.slice(0, 6).map(toOrder),
        lowStock: productRows
          .filter((p) => p.status === "active" && p.stock <= settingsRow.lowStockThreshold)
          .map(toProduct),
      };
    },
  }),

  listProducts: defineAction({
    description: "Lists every product for admin, including drafts and archived.",
    request: z.object({ token: tokenField }),
    response: z.object({ products: z.array(productShape) }),
    async handler(ctx, args) {
      await requireSession(ctx, args.token);
      await ensureSeed(ctx);
      const rows = await ctx.db<typeof schema>().select().from(schema.products)
        .orderBy(asc(schema.products.sortOrder), asc(schema.products.name));
      return { products: rows.map(toProduct) };
    },
  }),

  saveProduct: defineAction({
    description: "Creates or updates a product; price, stock, status and copy changes appear in the store immediately.",
    request: z.object({
      token: tokenField,
      id: z.number().int().positive().nullable().default(null),
      name: requiredText(120, "Product name"),
      category: requiredText(60, "Category"),
      badge: cleanText(30).nullable().default(null),
      description: cleanText(600).default(""),
      priceCents: z.number().int().min(0).max(10000000),
      compareAtCents: z.number().int().min(0).max(10000000).nullable().default(null),
      stock: z.number().int().min(0).max(100000),
      status: z.enum(["active", "draft", "archived"]).default("active"),
      imageKey: cleanText(60).default(""),
      imageKey2: cleanText(60).default(""),
      colors: z.array(z.string().trim().max(20)).max(6).default([]),
      colorNames: z.array(cleanText(40)).max(6).default([]),
      sizes: z.array(cleanText(20)).min(1).max(10),
      soldOut: z.array(cleanText(20)).max(10).default([]),
      women: z.boolean().default(false),
    }),
    response: z.object({ product: productShape }),
    async handler(ctx, args) {
      await requireSession(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const values = {
        name: args.name,
        category: args.category,
        badge: args.badge && args.badge.trim() ? args.badge.trim() : null,
        description: args.description,
        priceCents: args.priceCents,
        compareAtCents: args.compareAtCents && args.compareAtCents > args.priceCents ? args.compareAtCents : null,
        stock: args.stock,
        status: args.status,
        imageKey: args.imageKey,
        imageKey2: args.imageKey2,
        colorsJson: JSON.stringify(args.colors),
        colorNamesJson: JSON.stringify(args.colorNames),
        sizesJson: JSON.stringify(args.sizes),
        soldOutJson: JSON.stringify(args.soldOut.filter((s) => args.sizes.includes(s))),
        women: args.women ? 1 : 0,
        updatedAt: new Date(),
      };
      let row: ProductRow | undefined;
      if (args.id) {
        [row] = await db.update(schema.products).set(values)
          .where(eq(schema.products.id, args.id)).returning();
        if (!row) throw new Error("Product not found.");
        await audit(ctx, "Product updated", `${row.name} · €${(row.priceCents / 100).toFixed(2)} · stock ${row.stock} · ${row.status}`);
      } else {
        const base = args.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "product";
        let slug = base;
        let n = 2;
        const existing = await db.select({ slug: schema.products.slug }).from(schema.products);
        const taken = new Set(existing.map((p) => p.slug));
        while (taken.has(slug)) slug = `${base}-${n++}`;
        const maxSort = await db.select({ sortOrder: schema.products.sortOrder }).from(schema.products);
        [row] = await db.insert(schema.products).values({
          ...values,
          slug,
          sku: `ATL-${2000 + existing.length + 1}`,
          sortOrder: Math.max(0, ...maxSort.map((p) => p.sortOrder)) + 1,
        }).returning();
        if (!row) throw new Error("Product could not be created.");
        await audit(ctx, "Product created", row.name);
      }
      ctx.invalidateQueries();
      return { product: toProduct(row) };
    },
  }),

  adjustStock: defineAction({
    description: "Adjusts a product's stock up or down, never below zero; the store reflects it immediately.",
    request: z.object({
      token: tokenField,
      id: z.number().int().positive(),
      delta: z.number().int().min(-1000).max(1000),
    }),
    response: z.object({ product: productShape }),
    async handler(ctx, args) {
      await requireSession(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const [current] = await db.select().from(schema.products).where(eq(schema.products.id, args.id));
      if (!current) throw new Error("Product not found.");
      const [row] = await db.update(schema.products)
        .set({ stock: Math.max(0, current.stock + args.delta), updatedAt: new Date() })
        .where(eq(schema.products.id, args.id)).returning();
      if (!row) throw new Error("Stock could not be updated.");
      await audit(ctx, "Stock adjusted", `${row.name} → ${row.stock}`);
      ctx.invalidateQueries();
      return { product: toProduct(row) };
    },
  }),

  deleteProduct: defineAction({
    description: "Deletes a product permanently; past orders keep their item snapshot.",
    request: z.object({ token: tokenField, id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args) {
      await requireSession(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const [current] = await db.select().from(schema.products).where(eq(schema.products.id, args.id));
      await db.delete(schema.products).where(eq(schema.products.id, args.id));
      await audit(ctx, "Product deleted", current?.name ?? `#${args.id}`);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listOrders: defineAction({
    description: "Lists store orders newest first, optionally filtered by fulfilment status.",
    request: z.object({
      token: tokenField,
      status: z.enum(["all", "new", "processing", "shipped", "delivered", "cancelled"]).default("all"),
    }),
    response: z.object({ orders: z.array(orderShape) }),
    async handler(ctx, args) {
      await requireSession(ctx, args.token);
      const rows = await ctx.db<typeof schema>().select().from(schema.orders)
        .orderBy(desc(schema.orders.id));
      return {
        orders: rows.filter((o) => args.status === "all" || o.status === args.status).map(toOrder),
      };
    },
  }),

  updateOrderStatus: defineAction({
    description: "Moves an order to a new fulfilment and/or payment status.",
    request: z.object({
      token: tokenField,
      id: z.number().int().positive(),
      status: z.enum(["new", "processing", "shipped", "delivered", "cancelled"]).optional(),
      paymentStatus: z.enum(["pending_payment", "paid", "refunded", "cancelled"]).optional(),
    }),
    response: z.object({ order: orderShape }),
    async handler(ctx, args) {
      await requireSession(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const [current] = await db.select().from(schema.orders).where(eq(schema.orders.id, args.id));
      if (!current) throw new Error("Order not found.");
      const paymentStatus = args.paymentStatus ?? current.paymentStatus;
      const [row] = await db.update(schema.orders).set({
        status: args.status ?? current.status,
        paymentStatus,
        paymentLabel:
          paymentStatus === "paid" ? "Paid"
          : paymentStatus === "refunded" ? "Refunded"
          : paymentStatus === "cancelled" ? "Payment cancelled"
          : "Pending payment — preview checkout, no payment taken",
        updatedAt: new Date(),
      }).where(eq(schema.orders.id, args.id)).returning();
      if (!row) throw new Error("Order could not be updated.");
      await audit(ctx, "Order updated", `${row.number} · ${row.status} · ${row.paymentStatus}`);
      ctx.invalidateQueries();
      return { order: toOrder(row) };
    },
  }),

  listCustomers: defineAction({
    description: "Lists customers (created from store orders) with order count and total spend.",
    request: z.object({ token: tokenField }),
    response: z.object({
      customers: z.array(z.object({
        id: z.number(), name: z.string(), email: z.string(), phone: z.string(),
        city: z.string(), country: z.string(), note: z.string(),
        ordersCount: z.number(), spentCents: z.number(), lastOrderAt: z.string().nullable(),
      })),
    }),
    async handler(ctx, args) {
      await requireSession(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const [customerRows, orderRows] = await Promise.all([
        db.select().from(schema.customers).orderBy(asc(schema.customers.name)),
        db.select().from(schema.orders).orderBy(desc(schema.orders.id)),
      ]);
      return {
        customers: customerRows.map((c) => {
          const mine = orderRows.filter((o) => o.customerEmail === c.email && o.status !== "cancelled");
          return {
            id: c.id, name: c.name, email: c.email, phone: c.phone,
            city: c.city, country: c.country, note: c.note,
            ordersCount: mine.length,
            spentCents: mine.reduce((s, o) => s + o.totalCents, 0),
            lastOrderAt: mine[0]?.createdAt.toISOString() ?? null,
          };
        }),
      };
    },
  }),

  saveCustomer: defineAction({
    description: "Creates or updates a customer record.",
    request: z.object({
      token: tokenField,
      id: z.number().int().positive().nullable().default(null),
      name: requiredText(120, "Name"),
      email: emailField,
      phone: cleanText(40).default(""),
      city: cleanText(100).default(""),
      country: cleanText(100).default(""),
      note: cleanText(400).default(""),
    }),
    response: okResponse,
    async handler(ctx, args) {
      await requireSession(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const values = {
        name: args.name, email: args.email, phone: args.phone,
        city: args.city, country: args.country, note: args.note, updatedAt: new Date(),
      };
      if (args.id) {
        await db.update(schema.customers).set(values).where(eq(schema.customers.id, args.id));
        await audit(ctx, "Customer updated", args.email);
      } else {
        const [existing] = await db.select().from(schema.customers)
          .where(eq(schema.customers.email, args.email));
        if (existing) throw new Error("A customer with that email already exists.");
        await db.insert(schema.customers).values(values);
        await audit(ctx, "Customer created", args.email);
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteCustomer: defineAction({
    description: "Deletes a customer record; their orders remain in the orders list.",
    request: z.object({ token: tokenField, id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args) {
      await requireSession(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const [current] = await db.select().from(schema.customers).where(eq(schema.customers.id, args.id));
      await db.delete(schema.customers).where(eq(schema.customers.id, args.id));
      await audit(ctx, "Customer deleted", current?.email ?? `#${args.id}`);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listOffers: defineAction({
    description: "Lists discount offers.",
    request: z.object({ token: tokenField }),
    response: z.object({ offers: z.array(offerShape) }),
    async handler(ctx, args) {
      await requireSession(ctx, args.token);
      const rows = await ctx.db<typeof schema>().select().from(schema.offers)
        .orderBy(asc(schema.offers.code));
      return { offers: rows.map(toOffer) };
    },
  }),

  saveOffer: defineAction({
    description: "Creates or updates a discount offer; active codes work at store checkout immediately.",
    request: z.object({
      token: tokenField,
      id: z.number().int().positive().nullable().default(null),
      code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,30}$/, "Code must be 3–30 letters, numbers or dashes"),
      kind: z.enum(["percent", "fixed"]).default("percent"),
      value: z.number().int().min(1).max(1000000),
      minSpendCents: z.number().int().min(0).max(10000000).default(0),
      active: z.boolean().default(true),
      startsOn: z.string().trim().max(10).default(""),
      endsOn: z.string().trim().max(10).default(""),
    }),
    response: z.object({ offer: offerShape }),
    async handler(ctx, args) {
      await requireSession(ctx, args.token);
      if (args.kind === "percent" && args.value > 90) {
        throw new Error("Percent offers can be at most 90%.");
      }
      const db = ctx.db<typeof schema>();
      const values = {
        code: args.code, kind: args.kind, value: args.value,
        minSpendCents: args.minSpendCents, active: args.active ? 1 : 0,
        startsOn: args.startsOn, endsOn: args.endsOn,
      };
      let row: OfferRow | undefined;
      if (args.id) {
        [row] = await db.update(schema.offers).set(values)
          .where(eq(schema.offers.id, args.id)).returning();
        if (!row) throw new Error("Offer not found.");
        await audit(ctx, "Offer updated", row.code);
      } else {
        const [existing] = await db.select().from(schema.offers).where(eq(schema.offers.code, args.code));
        if (existing) throw new Error(`Code ${args.code} already exists.`);
        [row] = await db.insert(schema.offers).values(values).returning();
        if (!row) throw new Error("Offer could not be created.");
        await audit(ctx, "Offer created", row.code);
      }
      ctx.invalidateQueries();
      return { offer: toOffer(row) };
    },
  }),

  deleteOffer: defineAction({
    description: "Deletes a discount offer permanently.",
    request: z.object({ token: tokenField, id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args) {
      await requireSession(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const [current] = await db.select().from(schema.offers).where(eq(schema.offers.id, args.id));
      await db.delete(schema.offers).where(eq(schema.offers.id, args.id));
      await audit(ctx, "Offer deleted", current?.code ?? `#${args.id}`);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getBannerAndSettings: defineAction({
    description: "Returns the homepage banner copy and store settings for editing.",
    request: z.object({ token: tokenField }),
    response: z.object({ banner: bannerShape, settings: settingsShape }),
    async handler(ctx, args) {
      await requireSession(ctx, args.token);
      const [bannerRow, settingsRow] = await Promise.all([loadBanner(ctx), loadSettings(ctx)]);
      return {
        banner: {
          announcement: bannerRow.announcement, headline: bannerRow.headline,
          subheadline: bannerRow.subheadline, ctaLabel: bannerRow.ctaLabel,
          secondaryLabel: bannerRow.secondaryLabel,
        },
        settings: {
          storeName: settingsRow.storeName, currency: settingsRow.currency,
          contactEmail: settingsRow.contactEmail,
          lowStockThreshold: settingsRow.lowStockThreshold,
          freeShippingCents: settingsRow.freeShippingCents,
          shippingCents: settingsRow.shippingCents,
        },
      };
    },
  }),

  saveBanner: defineAction({
    description: "Saves the homepage announcement, headline and button labels; the store shows them immediately.",
    request: z.object({
      token: tokenField,
      announcement: cleanText(200),
      headline: requiredText(120, "Headline"),
      subheadline: cleanText(240).default(""),
      ctaLabel: requiredText(40, "Main button label"),
      secondaryLabel: cleanText(40).default(""),
    }),
    response: z.object({ banner: bannerShape }),
    async handler(ctx, args) {
      await requireSession(ctx, args.token);
      await loadBanner(ctx);
      const [row] = await ctx.db<typeof schema>().update(schema.banner).set({
        announcement: args.announcement, headline: args.headline,
        subheadline: args.subheadline, ctaLabel: args.ctaLabel,
        secondaryLabel: args.secondaryLabel, updatedAt: new Date(),
      }).where(eq(schema.banner.id, 1)).returning();
      if (!row) throw new Error("Banner could not be saved.");
      await audit(ctx, "Banner updated", row.headline);
      ctx.invalidateQueries();
      return {
        banner: {
          announcement: row.announcement, headline: row.headline,
          subheadline: row.subheadline, ctaLabel: row.ctaLabel,
          secondaryLabel: row.secondaryLabel,
        },
      };
    },
  }),

  saveSettings: defineAction({
    description: "Saves store name, contact email and shipping/stock thresholds.",
    request: z.object({
      token: tokenField,
      storeName: requiredText(60, "Store name"),
      contactEmail: z.union([emailField, z.literal("")]).default(""),
      lowStockThreshold: z.number().int().min(0).max(1000),
      freeShippingCents: z.number().int().min(0).max(10000000),
      shippingCents: z.number().int().min(0).max(100000),
    }),
    response: z.object({ settings: settingsShape }),
    async handler(ctx, args) {
      await requireSession(ctx, args.token);
      await loadSettings(ctx);
      const [row] = await ctx.db<typeof schema>().update(schema.settings).set({
        storeName: args.storeName, contactEmail: args.contactEmail,
        lowStockThreshold: args.lowStockThreshold,
        freeShippingCents: args.freeShippingCents, shippingCents: args.shippingCents,
      }).where(eq(schema.settings.id, 1)).returning();
      if (!row) throw new Error("Settings could not be saved.");
      await audit(ctx, "Settings updated");
      ctx.invalidateQueries();
      return {
        settings: {
          storeName: row.storeName, currency: row.currency, contactEmail: row.contactEmail,
          lowStockThreshold: row.lowStockThreshold,
          freeShippingCents: row.freeShippingCents, shippingCents: row.shippingCents,
        },
      };
    },
  }),

  listWaitlist: defineAction({
    description: "Lists drop-waitlist and newsletter signups from the store.",
    request: z.object({ token: tokenField }),
    response: z.object({
      entries: z.array(z.object({
        id: z.number(), email: z.string(),
        kind: z.enum(["drop", "newsletter"]), editPref: z.string(), createdAt: z.string(),
      })),
    }),
    async handler(ctx, args) {
      await requireSession(ctx, args.token);
      const rows = await ctx.db<typeof schema>().select().from(schema.waitlist)
        .orderBy(desc(schema.waitlist.id)).limit(500);
      return {
        entries: rows.map((r) => ({
          id: r.id, email: r.email, kind: r.kind, editPref: r.editPref,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  listAudit: defineAction({
    description: "Lists recent store and admin activity from the audit log.",
    request: z.object({ token: tokenField }),
    response: z.object({
      entries: z.array(z.object({
        id: z.number(), action: z.string(), detail: z.string(), createdAt: z.string(),
      })),
    }),
    async handler(ctx, args) {
      await requireSession(ctx, args.token);
      const rows = await ctx.db<typeof schema>().select().from(schema.auditLog)
        .orderBy(desc(schema.auditLog.id)).limit(200);
      return {
        entries: rows.map((r) => ({
          id: r.id, action: r.action, detail: r.detail,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),
} satisfies ActionsModule;
