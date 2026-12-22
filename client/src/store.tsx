// Atelier customer store. Everything rendered here comes from the shared
// backend (products, banner, offers, shipping settings); cart, wishlist and
// currency live in memory only — nothing is stored in the browser. Checkout
// posts the order to the backend, where it appears in admin instantly as
// pending payment (preview checkout, no payment taken, no card fields).

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { HERO_VIDEO, img } from "./assets";

const FIELDS = actionFields<typeof Actions>();

type Storefront = ApiResponse<typeof api, "getStorefront">;
type Product = Storefront["products"][number];
type Order = ApiResponse<typeof api, "placeOrder">["order"];
type Currency = "EUR" | "USD" | "GBP";

const CURRENCIES: Record<Currency, { symbol: string; rate: number; label: string }> = {
  EUR: { symbol: "€", rate: 1, label: "EN · EUR €" },
  USD: { symbol: "$", rate: 1.08, label: "EN · USD $" },
  GBP: { symbol: "£", rate: 0.85, label: "EN · GBP £" },
};
const CATS = ["All", "New in", "Hoodies", "Knitwear", "Outerwear", "T-Shirts", "Trousers", "Accessories", "Women", "Sale"];
const NAV: Array<{ label: string; cat: string; subs: Array<[string, string]> }> = [
  { label: "New Arrivals", cat: "New in", subs: [["New this week", "New in"], ["Back in stock", "All"], ["Sale", "Sale"], ["Gift guide", "All"]] },
  { label: "Clothing", cat: "All", subs: [["Hoodies", "Hoodies"], ["Knitwear", "Knitwear"], ["Outerwear", "Outerwear"], ["T-Shirts", "T-Shirts"], ["Trousers", "Trousers"]] },
  { label: "Accessories", cat: "Accessories", subs: [["Caps", "Accessories"], ["All accessories", "Accessories"], ["Gift cards", "Accessories"]] },
  { label: "Women's Exclusive", cat: "Women", subs: [["Matching sets", "Women"], ["Knitwear", "Knitwear"], ["Coats", "Outerwear"], ["All women", "Women"]] },
  { label: "Collections", cat: "All", subs: [["Autumn City", "Outerwear"], ["Soft Neutrals", "Knitwear"], ["Studio Staples", "T-Shirts"], ["Everything", "All"]] },
  { label: "Universe", cat: "All", subs: [["Community", "All"], ["Stores", "All"], ["Journal", "All"]] },
  { label: "Support", cat: "All", subs: [["Shipping & returns", "All"], ["Size guide", "All"], ["Contact", "All"]] },
];
const BUNDLE_WITH: Record<string, string> = {
  Hoodies: "cargo-pant", Knitwear: "cargo-pant", Outerwear: "dune-hoodie",
  "T-Shirts": "cargo-pant", Trousers: "rib-tee", Accessories: "dune-hoodie", Women: "crew-hoodie",
};
const STAFF = [
  { name: "Ren", role: "Studio", slug: "dune-hoodie", image: "staff1", size: "M", note: "Sized up for the slouch. It still looks clean, not sloppy." },
  { name: "Kenji", role: "Barcelona store", slug: "stone-puffer", image: "jacket2", size: "L", note: "Warm on the platform at 7am, no bulk on the train." },
  { name: "Lena", role: "Design", slug: "ecru-knit", image: "knit2", size: "S", note: "True to size. The knit softens after the first wash." },
  { name: "Aya", role: "Madrid store", slug: "cargo-pant", image: "cargo2", size: "M", note: "Stacks over boots exactly how I wanted." },
  { name: "Sofia", role: "Community", slug: "matching-set", image: "women1", size: "S", note: "Airport uniform. Matching set, zero thinking." },
];
const LOOK_DOTS = [
  { slug: "court-cap", x: 88, y: 21 },
  { slug: "matching-set", x: 38, y: 54 },
  { slug: "cargo-pant", x: 66, y: 76 },
];
const REVIEWS = [
  { name: "Anna", image: "review1", size: "M", stars: 5, fit: 52, text: "Wore it three days straight. Fit is exactly like the photos." },
  { name: "Ines", image: "review2", size: "S", stars: 5, fit: 64, text: "Slightly roomy in a good way. Fabric feels heavy, premium." },
  { name: "Marta", image: "review3", size: "M", stars: 4, fit: 46, text: "True to size on me. Wish I had grabbed the matching piece too." },
];
const FABRIC: Record<string, [string, string, string]> = {
  Hoodies: ["420 GSM", "80% organic cotton · 20% recycled poly", "Brushed fleece"],
  Knitwear: ["7-gauge knit", "55% wool · 45% recycled poly", "Soft-touch yarn"],
  Outerwear: ["Matte shell", "100% recycled nylon", "Responsible fill"],
  "T-Shirts": ["240 GSM", "100% organic cotton", "Ribbed collar"],
  Trousers: ["320 GSM twill", "98% cotton · 2% elastane", "Garment dyed"],
  Accessories: ["Washed twill", "100% cotton", "Tonal embroidery"],
  Women: ["360 GSM", "Brushed jersey", "Dyed to match"],
};

type CartItem = { slug: string; size: string; color: string; qty: number; setWith: string };
type View =
  | { kind: "home" }
  | { kind: "collection"; cat: string }
  | { kind: "product"; slug: string }
  | { kind: "wishlist" }
  | { kind: "checkout" }
  | { kind: "confirmation"; order: Order }
  | { kind: "notfound"; msg?: string };

const isOneSize = (p: Product) => p.sizes.length <= 1;
const availableSizes = (p: Product) => p.sizes.filter((s) => !p.soldOut.includes(s));
const defaultSize = (p: Product) => {
  const avail = availableSizes(p);
  return avail.includes("M") ? "M" : (avail[0] ?? p.sizes[0] ?? "One size");
};
const inCategory = (p: Product, cat: string) =>
  cat === "All" ? true
  : cat === "New in" ? p.badge === "New in"
  : cat === "Sale" ? p.compareAtCents != null
  : cat === "Women" ? p.women
  : p.category === cat;

function Reveal({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.getBoundingClientRect().top < window.innerHeight * 0.95) {
      el.classList.add("in");
      return;
    }
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => { if (e.isIntersecting) { el.classList.add("in"); io.disconnect(); } }),
      { threshold: 0.08 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div
      ref={(el) => {
        ref.current = el;
        if (el && el.getBoundingClientRect().top < window.innerHeight * 0.95) el.classList.add("in");
      }}
      className={`reveal ${className}`}
    >
      {children}
    </div>
  );
}

const Icon = ({ d, label }: { d: string; label?: string }) => (
  <svg viewBox="0 0 24 24" className="h-[21px] w-[21px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden={label ? undefined : true} role={label ? "img" : undefined} aria-label={label}>
    <path d={d} />
  </svg>
);
const ICONS = {
  menu: "M4 7h16M4 12h16M4 17h10",
  search: "M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12Zm4.5 10.5L20 20",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8c1.2-3.2 3.8-4.5 7-4.5s5.8 1.3 7 4.5",
  heart: "M12 20.5C6 16.5 3 13.3 3 9.6 3 6.8 5.1 5 7.6 5c1.7 0 3.4 1 4.4 2.5C13 6 14.7 5 16.4 5 18.9 5 21 6.8 21 9.6c0 3.7-3 6.9-9 10.9Z",
  bag: "M5 8h14l-1.2 12H6.2L5 8Zm3.5 0V6.5a3.5 3.5 0 0 1 7 0V8",
  x: "M5 5l14 14M19 5L5 19",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
};

export function Store() {
  const queryClient = useQueryClient();
  const storefront = useQuery({ queryKey: ["storefront"], queryFn: () => api.getStorefront({}) });
  const [view, setView] = useState<View>({ kind: "home" });
  const [currency, setCurrency] = useState<Currency>("EUR");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [wish, setWish] = useState<Set<string>>(new Set());
  const [recent, setRecent] = useState<string[]>([]);
  const [toastMsg, setToastMsg] = useState("");
  const [scrolled, setScrolled] = useState(false);
  const [mega, setMega] = useState<number | null>(null);
  const [layer, setLayer] = useState<null | "menu" | "search" | "account" | "cart" | "info">(null);
  const [menuNav, setMenuNav] = useState<number | null>(null);
  const [infoTopic, setInfoTopic] = useState("Shipping & returns");
  const [quickAdd, setQuickAdd] = useState<string | null>(null);
  const [lookOpen, setLookOpen] = useState(false);
  const [zoomKey, setZoomKey] = useState<string | null>(null);
  const [offerCode, setOfferCode] = useState("");
  const [appliedOffer, setAppliedOffer] = useState("");
  const [offerMsg, setOfferMsg] = useState("");
  const [cardColors, setCardColors] = useState<Record<string, number>>({});
  const [sort, setSort] = useState("featured");
  const [sizeFilter, setSizeFilter] = useState<string[]>([]);
  const [maxPrice, setMaxPrice] = useState(99900);
  const [shown, setShown] = useState(8);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [wishTab, setWishTab] = useState<"wish" | "recent">("wish");
  const [pdpSize, setPdpSize] = useState<string | null>(null);
  const [pdpColor, setPdpColor] = useState(0);
  const [pdpImg, setPdpImg] = useState(0);
  const [pdpError, setPdpError] = useState("");
  const [sizeFinderOpen, setSizeFinderOpen] = useState(false);
  const [sfHeight, setSfHeight] = useState("");
  const [sfWeight, setSfWeight] = useState("");
  const [sfFit, setSfFit] = useState<"fitted" | "regular" | "relaxed">("regular");
  const [searchQ, setSearchQ] = useState("");
  const [accEmail, setAccEmail] = useState("");
  const [accPass, setAccPass] = useState("");
  const [accNotice, setAccNotice] = useState("");
  const [qaSize, setQaSize] = useState<string | null>(null);
  const [lookSizes, setLookSizes] = useState<Record<string, string>>({});
  const [guestStarted, setGuestStarted] = useState(false);
  const [delivery, setDelivery] = useState<"standard" | "express">("standard");
  const [co, setCo] = useState({ email: "", name: "", phone: "", address: "", city: "", postalCode: "", country: "" });
  const [coErrors, setCoErrors] = useState<Partial<Record<keyof typeof co, string>>>({});
  const [coNotice, setCoNotice] = useState("");
  const toastTimer = useRef<number | undefined>(undefined);

  const data = storefront.data;
  const products = useMemo(() => data?.products ?? [], [data]);
  const bySlug = useMemo(() => new Map(products.map((p) => [p.slug, p])), [products]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setLayer(null); setQuickAdd(null); setLookOpen(false); setZoomKey(null); setMega(null); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const fmt = (cents: number) => {
    const c = CURRENCIES[currency];
    const v = (cents / 100) * c.rate;
    return c.symbol + v.toFixed(2).replace(/\.00$/, "");
  };
  const toast = (msg: string) => {
    setToastMsg(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(""), 2800);
  };
  const go = (v: View) => {
    setView(v);
    setLayer(null);
    setMega(null);
    window.scrollTo(0, 0);
  };
  const openCollection = (cat: string) => { setShown(8); go({ kind: "collection", cat }); };
  const openProduct = (slug: string) => {
    if (!bySlug.has(slug)) { go({ kind: "notfound", msg: "That piece is no longer on the rail." }); return; }
    setRecent((r) => [slug, ...r.filter((s) => s !== slug)].slice(0, 8));
    setPdpSize(null);
    setPdpColor(0);
    setPdpImg(0);
    setPdpError("");
    go({ kind: "product", slug });
  };
  const toggleWish = (p: Product) => {
    setWish((w) => {
      const next = new Set(w);
      if (next.has(p.slug)) { next.delete(p.slug); toast("Removed from wishlist"); }
      else { next.add(p.slug); toast(`${p.name} saved to wishlist`); }
      return next;
    });
  };
  const addToCart = (item: CartItem, openBag = true) => {
    setCart((c) => {
      const key = (i: CartItem) => `${i.slug}|${i.size}|${i.color}|${i.setWith}`;
      const found = c.find((i) => key(i) === key(item));
      if (found) return c.map((i) => (key(i) === key(item) ? { ...i, qty: Math.min(5, i.qty + item.qty) } : i));
      return [...c, item];
    });
    if (openBag) { setQuickAdd(null); setLookOpen(false); setLayer("cart"); }
  };

  useEffect(() => { setQaSize(null); }, [quickAdd]);

  const placeOrderMut = useMutation({
    mutationFn: (args: Parameters<typeof api.placeOrder>[0]) => api.placeOrder(args),
    onSuccess: ({ order }) => {
      setCart([]);
      setAppliedOffer("");
      setOfferCode("");
      setOfferMsg("");
      setCo({ email: "", name: "", phone: "", address: "", city: "", postalCode: "", country: "" });
      setGuestStarted(false);
      queryClient.invalidateQueries({ queryKey: ["storefront"] });
      go({ kind: "confirmation", order });
      toast(`Order ${order.number} placed — pending payment`);
    },
    onError: (e) => {
      setCoNotice(e instanceof Error ? e.message : "Order could not be placed. Please try again.");
      queryClient.invalidateQueries({ queryKey: ["storefront"] });
    },
  });

  /* Cart maths mirror the server exactly. */
  const cartLines = cart
    .map((item) => ({ item, product: bySlug.get(item.slug) }))
    .filter((l): l is { item: CartItem; product: Product } => Boolean(l.product));
  const subtotal = cartLines.reduce((s, l) => s + l.product.priceCents * l.item.qty, 0);
  const bundleSaving = useMemo(() => {
    let total = 0;
    const counted = new Set<string>();
    cartLines.forEach((line, i) => {
      if (!line.item.setWith) return;
      const j = cartLines.findIndex((l) => l.product.slug === line.item.setWith);
      if (j < 0 || j === i) return;
      const partner = cartLines[j];
      if (!partner) return;
      const valid = BUNDLE_WITH[line.product.category] === partner.product.slug
        || BUNDLE_WITH[partner.product.category] === line.product.slug;
      if (!valid) return;
      const key = [Math.min(i, j), Math.max(i, j)].join(":");
      if (counted.has(key)) return;
      counted.add(key);
      total += Math.round((line.product.priceCents + partner.product.priceCents)
        * Math.min(line.item.qty, partner.item.qty) * 0.15);
    });
    return total;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart, products]);
  const activeOffer = data?.offers.find((o) => o.code === appliedOffer);
  const offerSaving = activeOffer && subtotal >= activeOffer.minSpendCents
    ? activeOffer.kind === "percent"
      ? Math.round((Math.max(0, subtotal - bundleSaving) * Math.min(activeOffer.value, 90)) / 100)
      : Math.min(activeOffer.value, Math.max(0, subtotal - bundleSaving))
    : 0;
  const discount = Math.min(subtotal, bundleSaving + offerSaving);
  const freeShipAt = data?.settings.freeShippingCents ?? 15000;
  const shipFee = data?.settings.shippingCents ?? 495;
  const cartCount = cart.reduce((s, i) => s + i.qty, 0);

  // Owner entry to the separate admin page: the admin is not linked anywhere
  // in store navigation; it lives at #/admin behind the PIN gate. Five quick
  // taps on the wordmark open it (the in-app equivalent of typing the route).
  const logoTaps = useRef<number[]>([]);
  const logoTap = () => {
    const nowMs = Date.now();
    logoTaps.current = [...logoTaps.current.filter((t) => nowMs - t < 2500), nowMs];
    if (logoTaps.current.length >= 5) {
      logoTaps.current = [];
      window.location.hash = "/admin";
      return;
    }
    go({ kind: "home" });
  };

  const bundlePartner = (p: Product): Product | undefined => {
    const slug = BUNDLE_WITH[p.category] ?? "rib-tee";
    return bySlug.get(slug === p.slug ? "studio-cap" : slug);
  };

  /* ---------- product card ---------- */
  const ProductCard = ({ p }: { p: Product }) => {
    const colorIdx = cardColors[p.slug] ?? 0;
    const setColorIdx = (i: number) => setCardColors((m) => ({ ...m, [p.slug]: i }));
    const first = img(colorIdx === 0 ? p.imageKey : p.imageKey2 || p.imageKey);
    const second = img(p.imageKey2 || p.imageKey);
    const wished = wish.has(p.slug);
    return (
      <article className="group">
        <div className="relative aspect-[3/4] overflow-hidden rounded-none bg-[var(--sand)]">
          <button type="button" className="absolute inset-0 h-full w-full rounded-none" aria-label={`View ${p.name}`} onClick={() => openProduct(p.slug)}>
            {first
              ? <img src={first} alt={p.name} loading="lazy" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]" />
              : <span className="grid h-full place-items-center px-4 text-center text-sm text-[var(--dim)]">{p.name}</span>}
            {second && second !== first && (
              <img src={second} alt="" aria-hidden="true" loading="lazy" className="absolute inset-0 h-full w-full object-cover opacity-0 transition-opacity duration-500 group-hover:opacity-100" />
            )}
          </button>
          {p.badge && (
            <span className={`absolute left-3 top-3 rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] ${p.badge === "Sale" ? "bg-[var(--peach)] text-[var(--accent)]" : "bg-[var(--surface)] text-[var(--text)]"}`}>
              {p.badge}
            </span>
          )}
          {p.stock <= 0 && (
            <span className="absolute left-3 top-11 rounded-lg bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--surface)]">Sold out</span>
          )}
          <button
            type="button"
            aria-label={wished ? `Remove ${p.name} from wishlist` : `Add ${p.name} to wishlist`}
            aria-pressed={wished}
            onClick={() => toggleWish(p)}
            className={`absolute right-2 top-2 grid h-11 w-11 place-items-center rounded-full transition ${wished ? "bg-[var(--accent)] text-[var(--surface)]" : "bg-[var(--surface)]/85 text-[var(--text)] hover:bg-[var(--surface)]"}`}
          >
            <Icon d={ICONS.heart} />
          </button>
          <button
            type="button"
            aria-label={`Quick add ${p.name}`}
            onClick={() => setQuickAdd(p.slug)}
            className="absolute inset-x-3 bottom-3 flex min-h-[44px] items-center justify-between bg-[var(--surface)]/94 px-4 text-sm font-semibold text-[var(--text)] opacity-100 backdrop-blur transition hover:bg-[var(--surface)] lg:translate-y-2 lg:opacity-0 lg:group-hover:translate-y-0 lg:group-hover:opacity-100"
          >
            <span>Quick add</span><span aria-hidden="true" className="text-lg leading-none">+</span>
          </button>
        </div>
        <div className="pt-3">
          <div className="flex items-baseline justify-between gap-3">
            <button type="button" onClick={() => openProduct(p.slug)} className="text-left text-[15px] font-semibold leading-snug hover:underline hover:underline-offset-4">
              {p.name}
            </button>
            <span className="whitespace-nowrap text-[15px] font-semibold">
              {p.compareAtCents != null && (
                <span className="mr-2 font-normal text-[var(--dim)] line-through">{fmt(p.compareAtCents)}</span>
              )}
              {fmt(p.priceCents)}
            </span>
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            {p.colors.map((c, i) => (
              <button
                key={`${p.slug}-${c}-${i}`}
                type="button"
                aria-label={`Colour ${p.colorNames[i] ?? c} for ${p.name}`}
                aria-pressed={colorIdx === i}
                onClick={() => setColorIdx(i)}
                className={`h-5 w-5 rounded-full border ${colorIdx === i ? "ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg)]" : "border-[var(--border)]"}`}
                style={{ background: c }}
              />
            ))}
            <span className="ml-1 text-xs text-[var(--dim)]">{p.colorNames[colorIdx] ?? ""}</span>
          </div>
          {p.stock > 0 && p.stock <= 5 && (
            <p className="mt-1.5 text-xs font-semibold text-[#9a4a1f]">Last pieces — only {p.stock} left</p>
          )}
        </div>
      </article>
    );
  };

  const SectionHead = ({ title, action }: { title: string; action?: ReactNode }) => (
    <div className="mb-5 flex items-end justify-between gap-4">
      <h2 className="text-[26px] font-semibold leading-none sm:text-[32px]">{title}</h2>
      {action}
    </div>
  );

  /* ---------- home ---------- */
  const HomeView = () => {
    const banner = data?.banner;
    const newIn = products.filter((p) => p.badge === "New in").slice(0, 8);
    const lookProducts = LOOK_DOTS.map((d) => ({ ...d, product: bySlug.get(d.slug) }))
      .filter((d): d is typeof d & { product: Product } => Boolean(d.product));
    const lookTotal = lookProducts.reduce((s, d) => s + d.product.priceCents, 0);
    const tiles: Array<[string, string, string]> = [
      ["Hoodies", "Hoodies", "hoodie1"],
      ["Knitwear", "Knitwear", "knit1"],
      ["Outerwear", "Outerwear", "jacket1"],
      ["Women's Exclusive", "Women", "women2"],
    ];
    return (
      <div>
        {/* Video hero */}
        <section className="relative flex h-[88svh] min-h-[540px] overflow-hidden bg-[#cbb9a6]" aria-label="Featured collection">
          <img src={img("group1")} alt="" className="hero-media absolute inset-0 h-full w-full object-cover object-[center_30%]" />
          <video
            className="hero-media absolute inset-0 h-full w-full object-cover object-[center_30%]"
            src={HERO_VIDEO}
            poster={img("group1")}
            autoPlay muted loop playsInline
            aria-label="Atelier campaign film"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[rgba(30,20,14,0.45)] via-transparent to-transparent" />
          <div className="absolute inset-x-0 bottom-[9%] z-[2] px-5 text-center text-white">
            <p className="rise text-[11px] font-semibold uppercase tracking-[0.14em] opacity-90" style={{ animationDelay: "0.15s" }}>
              Autumn City · New season
            </p>
            <h1 className="rise mx-auto mt-3 max-w-[12ch] text-[52px] font-semibold leading-[0.98] sm:text-[76px] lg:text-[92px]" style={{ animationDelay: "0.3s" }}>
              {banner?.headline || "Walk the city soft."}
            </h1>
            {banner?.subheadline && (
              <p className="rise mx-auto mt-4 max-w-[52ch] text-[15px] leading-relaxed opacity-95" style={{ animationDelay: "0.42s" }}>
                {banner.subheadline}
              </p>
            )}
            <div className="rise mt-7 flex flex-wrap items-center justify-center gap-3" style={{ animationDelay: "0.55s" }}>
              <button type="button" className="btn min-w-[168px]" onClick={() => openCollection("New in")}>
                {banner?.ctaLabel || "Shop Now"}
              </button>
              <button type="button" className="btn min-w-[168px]" onClick={() => openCollection("All")}>
                {banner?.secondaryLabel || "Collections"}
              </button>
            </div>
          </div>
        </section>

        {/* Category tiles */}
        <section className="grid grid-cols-2 lg:grid-cols-4" aria-label="Shop by category">
          {tiles.map(([label, cat, image]) => (
            <button key={label} type="button" onClick={() => openCollection(cat)} className="group relative aspect-[3/4] overflow-hidden rounded-none text-left sm:aspect-[4/5]">
              <img src={img(image)} alt={label} loading="lazy" className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.05]" />
              <span className="absolute bottom-4 left-4 rounded-full bg-[var(--surface)]/94 px-5 py-3 text-sm font-semibold backdrop-blur">
                {label}
              </span>
            </button>
          ))}
        </section>

        {/* New in */}
        <section className="mx-auto max-w-[1440px] px-4 py-14 sm:px-6 lg:px-[5vw] lg:py-20">
          <Reveal>
            <SectionHead
              title="New in"
              action={<button type="button" className="btn btn-ghost btn-sm" onClick={() => openCollection("New in")}>View all</button>}
            />
          </Reveal>
          <div className="grid grid-cols-2 gap-x-3 gap-y-8 sm:gap-x-5 lg:grid-cols-4">
            {newIn.map((p) => <Reveal key={p.slug}><ProductCard p={p} /></Reveal>)}
          </div>
        </section>

        {/* Shop the look */}
        <section className="bg-[var(--sand)]" aria-label="Shop the look">
          <div className="mx-auto grid max-w-[1440px] gap-8 px-4 py-14 sm:px-6 lg:grid-cols-2 lg:items-center lg:px-[5vw] lg:py-20">
            <Reveal>
              <div className="relative overflow-hidden">
                <img src={img("group2")} alt="The full look worn together" loading="lazy" className="aspect-[4/5] w-full object-cover sm:aspect-[5/4] lg:aspect-[4/5]" />
                {lookProducts.map((d) => (
                  <button
                    key={d.slug}
                    type="button"
                    aria-label={`Shop ${d.product.name}, ${fmt(d.product.priceCents)}`}
                    onClick={() => setQuickAdd(d.slug)}
                    className="look-dot absolute grid h-9 w-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-[var(--surface)] text-base font-semibold text-[var(--text)]"
                    style={{ left: `${d.x}%`, top: `${d.y}%` }}
                  >
                    +
                  </button>
                ))}
              </div>
            </Reveal>
            <Reveal>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--dim)]">Shop the look</p>
              <h2 className="mt-3 text-[34px] font-semibold leading-[1.02] sm:text-[44px]">One outfit,<br />zero thinking.</h2>
              <p className="mt-4 max-w-[46ch] leading-relaxed text-[var(--dim)]">
                Tap a dot on the photo, or take the whole look in one go. Every piece is cut to sit with the others.
              </p>
              <ul className="mt-6 divide-y divide-[var(--border)] border-y border-[var(--border)]">
                {lookProducts.map((d) => (
                  <li key={d.slug}>
                    <button type="button" onClick={() => openProduct(d.slug)} className="flex w-full items-center justify-between py-3.5 text-left">
                      <span className="font-semibold">{d.product.name}</span>
                      <span className="text-[var(--dim)]">{d.product.category} · {fmt(d.product.priceCents)}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <div className="mt-5 flex flex-wrap items-center gap-4">
                <button type="button" className="btn btn-dark" onClick={() => setLookOpen(true)}>
                  Add full look — {fmt(lookTotal)}
                </button>
                <p className="text-sm text-[var(--dim)]">Outfit total <b className="text-[var(--text)]">{fmt(lookTotal)}</b></p>
              </div>
            </Reveal>
          </div>
        </section>

        {/* Worn by staff */}
        <section className="mx-auto max-w-[1440px] px-4 py-14 sm:px-6 lg:px-[5vw] lg:py-20" aria-label="Worn by staff">
          <Reveal><SectionHead title="Worn by staff" /></Reveal>
          <div className="grid grid-cols-2 gap-x-3 gap-y-8 sm:gap-x-5 lg:grid-cols-5">
            {STAFF.map((s) => {
              const p = bySlug.get(s.slug);
              return (
                <Reveal key={s.name}>
                  <button type="button" className="group block w-full rounded-none text-left" onClick={() => p && openProduct(p.slug)} aria-label={`Shop ${s.name}'s pick${p ? `: ${p.name}` : ""}`}>
                    <span className="block aspect-[3/4] overflow-hidden bg-[var(--sand)]">
                      <img src={img(s.image)} alt={`${s.name} wearing ${p?.name ?? "Atelier"}`} loading="lazy" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.05]" />
                    </span>
                    <span className="mt-3 block text-sm font-semibold">{s.name} · {s.role}</span>
                    <span className="mt-0.5 block text-sm text-[var(--dim)]">
                      {p ? `${p.name} · ${fmt(p.priceCents)} · wears ${s.size}` : ""}
                    </span>
                    <span className="mt-1.5 block text-sm leading-relaxed text-[var(--dim)]">“{s.note}”</span>
                  </button>
                </Reveal>
              );
            })}
          </div>
        </section>

        <DropWaitlist fmt={fmt} toast={toast} />

        {/* Photo reviews */}
        <section className="mx-auto max-w-[1440px] px-4 py-14 sm:px-6 lg:px-[5vw] lg:py-20" aria-label="Customer photo reviews">
          <Reveal><SectionHead title="On real people" /></Reveal>
          <div className="grid gap-5 sm:grid-cols-3">
            {REVIEWS.map((r) => (
              <Reveal key={r.name}>
                <figure className="bg-[var(--surface)]">
                  <img src={img(r.image)} alt={`Photo review by ${r.name}`} loading="lazy" className="aspect-[4/5] w-full object-cover" />
                  <figcaption className="p-5">
                    <p aria-label={`${r.stars} out of 5 stars`} className="tracking-[0.2em] text-[var(--accent)]">
                      {"★".repeat(r.stars)}<span className="text-[var(--border)]">{"★".repeat(5 - r.stars)}</span>
                    </p>
                    <blockquote className="mt-2 leading-relaxed">“{r.text}”</blockquote>
                    <p className="mt-3 text-sm text-[var(--dim)]">{r.name} · bought size {r.size} · fit {r.fit < 45 ? "runs small" : r.fit > 58 ? "runs roomy" : "true to size"}</p>
                    <div className="mt-3" aria-hidden="true">
                      <div className="relative h-1 bg-[var(--sand)]">
                        <span className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--accent)]" style={{ left: `${r.fit}%` }} />
                      </div>
                      <div className="mt-1.5 flex justify-between text-[11px] uppercase tracking-wide text-[var(--dim)]">
                        <span>Small</span><span>True</span><span>Roomy</span>
                      </div>
                    </div>
                  </figcaption>
                </figure>
              </Reveal>
            ))}
          </div>
        </section>

        {/* Stores */}
        <section id="storeRail" className="bg-[var(--accent)] text-[var(--surface)]" aria-label="Our stores">
          <div className="mx-auto max-w-[1440px] px-4 py-14 sm:px-6 lg:px-[5vw] lg:py-20">
            <Reveal>
              <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
                <h2 className="text-[30px] font-semibold leading-none sm:text-[40px]">Visit the rail</h2>
                <p className="max-w-[44ch] text-sm leading-relaxed opacity-80">
                  Heavyweight fabrics, neutral palettes and cuts made to be worn on repeat. Free shipping over {fmt(freeShipAt)}, free returns within 30 days.
                </p>
              </div>
            </Reveal>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {(["store1", "store2", "store3", "store4"] as const).map((key, i) => (
                <Reveal key={key}>
                  <figure className="group overflow-hidden">
                    <img src={img(key)} alt={["Barcelona store", "Madrid store", "Studio rail", "Fitting room"][i]} loading="lazy" className="aspect-[3/4] w-full object-cover transition-transform duration-700 group-hover:scale-[1.05]" />
                    <figcaption className="py-3 text-sm font-semibold">{["Barcelona", "Madrid", "The studio", "Fitting room"][i]}</figcaption>
                  </figure>
                </Reveal>
              ))}
            </div>
          </div>
        </section>
      </div>
    );
  };

  /* ---------- collection ---------- */
  const CollectionView = ({ cat }: { cat: string }) => {
    let list = products.filter((p) => inCategory(p, cat));
    if (sizeFilter.length) list = list.filter((p) => sizeFilter.some((s) => availableSizes(p).includes(s)));
    list = list.filter((p) => p.priceCents <= maxPrice);
    if (sort === "price-asc") list = [...list].sort((a, b) => a.priceCents - b.priceCents);
    if (sort === "price-desc") list = [...list].sort((a, b) => b.priceCents - a.priceCents);
    if (sort === "name") list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    const visible = list.slice(0, shown);
    const toggleSize = (s: string) =>
      setSizeFilter((f) => (f.includes(s) ? f.filter((x) => x !== s) : [...f, s]));
    return (
      <div className="mx-auto max-w-[1440px] px-4 pb-20 pt-8 sm:px-6 lg:px-[5vw] lg:pt-12">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--dim)]">Collection</p>
        <h1 className="mt-2 text-[40px] font-semibold leading-none sm:text-[56px]">
          {cat === "All" ? "Everything" : cat}<sup className="ml-2 text-lg font-medium text-[var(--dim)]">{list.length}</sup>
        </h1>
        <div className="no-scrollbar -mx-4 mt-7 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0" role="tablist" aria-label="Categories">
          {CATS.map((c) => (
            <button
              key={c} type="button" role="tab" aria-selected={cat === c}
              onClick={() => openCollection(c)}
              className={`min-h-[40px] whitespace-nowrap border px-4 text-sm font-semibold transition ${cat === c ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]" : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]"}`}
            >
              {c}
            </button>
          ))}
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-ghost btn-sm" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((o) => !o)}>
            Filters{sizeFilter.length || maxPrice < 99900 ? ` (${sizeFilter.length + (maxPrice < 99900 ? 1 : 0)})` : ""}
          </button>
          <label className="flex items-center gap-2 text-sm font-medium">
            Sort
            <select aria-label="Sort products" value={sort} onChange={(e) => setSort(e.target.value)} className="adm-input !w-auto">
              <option value="featured">Featured</option>
              <option value="price-asc">Price: low to high</option>
              <option value="price-desc">Price: high to low</option>
              <option value="name">Name A–Z</option>
            </select>
          </label>
          <span className="text-sm text-[var(--dim)]">{list.length} piece{list.length === 1 ? "" : "s"}</span>
        </div>
        {filtersOpen && (
          <div className="anim-layer mt-4 grid gap-6 border border-[var(--border)] bg-[var(--surface)] p-5 sm:grid-cols-2">
            <fieldset>
              <legend className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--dim)]">Size available</legend>
              <div className="mt-3 flex flex-wrap gap-2">
                {["XS", "S", "M", "L", "XL", "One size"].map((s) => (
                  <button key={s} type="button" aria-pressed={sizeFilter.includes(s)} onClick={() => toggleSize(s)}
                    className={`min-h-[40px] min-w-[48px] border px-3 text-sm font-semibold ${sizeFilter.includes(s) ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]" : "border-[var(--border)] hover:border-[var(--accent)]"}`}>
                    {s}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--dim)]">Price</legend>
              <div className="mt-3 flex flex-wrap gap-2">
                {([[99900, "All prices"], [5000, `Under ${fmt(5000)}`], [10000, `Under ${fmt(10000)}`], [15000, `Under ${fmt(15000)}`], [20000, `Under ${fmt(20000)}`]] as Array<[number, string]>).map(([v, label]) => (
                  <button key={label} type="button" aria-pressed={maxPrice === v} onClick={() => setMaxPrice(v)}
                    className={`min-h-[40px] border px-3 text-sm font-semibold ${maxPrice === v ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]" : "border-[var(--border)] hover:border-[var(--accent)]"}`}>
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
            {(sizeFilter.length > 0 || maxPrice < 99900) && (
              <button type="button" className="justify-self-start text-sm font-semibold underline underline-offset-4"
                onClick={() => { setSizeFilter([]); setMaxPrice(99900); }}>
                Clear all filters
              </button>
            )}
          </div>
        )}
        {visible.length === 0 ? (
          <div className="py-20 text-center">
            <h2 className="text-2xl font-semibold">Nothing on this rail</h2>
            <p className="mx-auto mt-2 max-w-[42ch] text-[var(--dim)]">No pieces match those filters. Loosen one and the rail fills back up.</p>
            <button type="button" className="btn btn-dark mt-6" onClick={() => { setSizeFilter([]); setMaxPrice(99900); }}>
              Clear filters
            </button>
          </div>
        ) : (
          <>
            <div className="mt-8 grid grid-cols-2 gap-x-3 gap-y-9 sm:gap-x-5 lg:grid-cols-4">
              {visible.map((p) => <Reveal key={p.slug}><ProductCard p={p} /></Reveal>)}
            </div>
            {shown < list.length && (
              <div className="mt-12 text-center">
                <button type="button" className="btn btn-ghost" onClick={() => setShown((s) => s + 8)}>
                  Show more ({list.length - shown} left)
                </button>
              </div>
            )}
          </>
        )}
      </div>
    );
  };

  /* ---------- product ---------- */
  const ProductView = (p: Product) => {
    const partner = bundlePartner(p);
    const fabric = FABRIC[p.category] ?? FABRIC["T-Shirts"] ?? ["", "", ""];
    const fit = p.women ? { height: 172, size: "S" } : { height: 180, size: "M" };
    const gallery = [p.imageKey, p.imageKey2].filter(Boolean);
    const activeImg = gallery[pdpImg] ?? gallery[0] ?? "";
    const bundleFull = partner ? p.priceCents + partner.priceCents : 0;
    const bundlePrice = Math.round(bundleFull * 0.85);
    const related = products.filter((x) => x.slug !== p.slug && (x.category === p.category || x.women === p.women)).slice(0, 4);
    const addMain = () => {
      if (!isOneSize(p) && !pdpSize) { setPdpError("Select a size first."); return; }
      setPdpError("");
      addToCart({
        slug: p.slug, size: pdpSize ?? defaultSize(p),
        color: p.colorNames[pdpColor] ?? "", qty: 1, setWith: "",
      });
      toast(`${p.name} added to bag`);
    };
    const addSet = () => {
      if (!partner) return;
      const mainSize = isOneSize(p) ? defaultSize(p) : (pdpSize ?? defaultSize(p));
      const partnerSize = isOneSize(partner) ? defaultSize(partner)
        : isOneSize(p) ? defaultSize(partner)
        : availableSizes(partner).includes(mainSize) ? mainSize : defaultSize(partner);
      addToCart({ slug: p.slug, size: mainSize, color: p.colorNames[pdpColor] ?? "", qty: 1, setWith: partner.slug }, false);
      addToCart({ slug: partner.slug, size: partnerSize, color: partner.colorNames[0] ?? "", qty: 1, setWith: p.slug });
      toast("Complete set added — 15% saving applied in the bag");
    };
    return (
      <div className="mx-auto max-w-[1440px] px-4 pb-20 pt-6 sm:px-6 lg:px-[5vw] lg:pt-10">
        <nav aria-label="Breadcrumb" className="text-sm text-[var(--dim)]">
          <button type="button" className="hover:underline hover:underline-offset-4" onClick={() => go({ kind: "home" })}>Home</button>
          <span aria-hidden="true"> / </span>
          <button type="button" className="hover:underline hover:underline-offset-4" onClick={() => openCollection(p.category)}>{p.category}</button>
          <span aria-hidden="true"> / </span>
          <span className="font-medium text-[var(--text)]">{p.name}</span>
        </nav>
        <div className="mt-6 grid gap-10 lg:grid-cols-2 lg:gap-16">
          {/* Gallery */}
          <div>
            <div className="relative aspect-[3/4] overflow-hidden rounded-none bg-[var(--sand)]">
              {img(activeImg)
                ? <img key={activeImg} src={img(activeImg)} alt={p.name} className="anim-fade h-full w-full object-cover" />
                : <span className="grid h-full place-items-center text-[var(--dim)]">{p.name}</span>}
              {p.badge && <span className="absolute left-4 top-4 rounded-full bg-[var(--surface)] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.08em]">{p.badge}</span>}
              <button type="button" aria-label={`Zoom ${p.name} photo`} onClick={() => setZoomKey(activeImg)}
                className="absolute bottom-4 right-4 bg-[var(--surface)]/94 px-4 py-2.5 text-sm font-semibold backdrop-blur">
                Zoom
              </button>
            </div>
            <div className="mt-3 grid grid-cols-4 gap-3">
              {gallery.map((key, i) => (
                <button key={key} type="button" aria-label={`Photo ${i + 1} of ${p.name}`} aria-pressed={pdpImg === i}
                  onClick={() => setPdpImg(i)}
                  className={`aspect-[3/4] overflow-hidden rounded-none bg-[var(--sand)] ${pdpImg === i ? "ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg)]" : ""}`}>
                  <img src={img(key)} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
              <button type="button" aria-label="Fabric close-up" onClick={() => setZoomKey(p.imageKey2 || p.imageKey)}
                className="relative aspect-[3/4] overflow-hidden rounded-none bg-[var(--sand)]">
                <img src={img(p.imageKey2 || p.imageKey)} alt="" className="h-full w-full scale-[1.9] object-cover" />
                <span className="absolute inset-x-0 bottom-0 bg-[var(--surface)]/92 py-1.5 text-center text-[11px] font-semibold uppercase tracking-wide">Fabric</span>
              </button>
            </div>
            {/* Fit photos */}
            <div className="mt-8">
              <h2 className="text-lg font-semibold">Fit photos</h2>
              <div className="mt-3 grid grid-cols-3 gap-3">
                {[
                  { key: p.imageKey, cap: `Model ${fit.height}cm · wears ${fit.size}` },
                  { key: p.imageKey2 || p.imageKey, cap: "Back / second angle" },
                  { key: p.women ? "review2" : "staff1", cap: p.women ? "Customer photo · size S" : "Staff photo · size M" },
                ].map((f) => (
                  <figure key={f.cap}>
                    <button type="button" aria-label={`Zoom fit photo: ${f.cap}`} onClick={() => setZoomKey(f.key)} className="block aspect-[3/4] w-full overflow-hidden rounded-none bg-[var(--sand)]">
                      <img src={img(f.key)} alt={f.cap} loading="lazy" className="h-full w-full object-cover" />
                    </button>
                    <figcaption className="mt-1.5 text-xs text-[var(--dim)]">{f.cap}</figcaption>
                  </figure>
                ))}
              </div>
            </div>
          </div>

          {/* Buy panel */}
          <div className="lg:sticky lg:top-24 lg:self-start">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--dim)]">{p.category}</p>
            <h1 className="mt-2 text-[38px] font-semibold leading-[1.02] sm:text-[48px]">{p.name}</h1>
            <p className="mt-3 text-xl font-semibold">
              {p.compareAtCents != null && <span className="mr-2 font-normal text-[var(--dim)] line-through">{fmt(p.compareAtCents)}</span>}
              {fmt(p.priceCents)}
              {p.compareAtCents != null && (
                <span className="ml-3 rounded-full bg-[var(--peach)] px-2 py-1 align-middle text-xs font-semibold">
                  Save {Math.round((1 - p.priceCents / p.compareAtCents) * 100)}%
                </span>
              )}
            </p>
            <p className="mt-4 max-w-[52ch] leading-relaxed text-[var(--dim)]">{p.description}</p>
            {p.stock > 0 && p.stock <= 5 && (
              <p className="mt-4 inline-block bg-[#f7e3d3] px-3 py-2 text-sm font-semibold text-[#9a4a1f]">
                Last pieces — only {p.stock} left in stock
              </p>
            )}
            {p.stock <= 0 && (
              <p className="mt-4 inline-block bg-[var(--accent)] px-3 py-2 text-sm font-semibold text-[var(--surface)]">
                Sold out — join the drop waitlist below
              </p>
            )}

            <div className="mt-7">
              <p className="text-sm font-semibold">Colour — <span className="font-normal text-[var(--dim)]">{p.colorNames[pdpColor] ?? ""}</span></p>
              <div className="mt-2.5 flex gap-2">
                {p.colors.map((c, i) => (
                  <button key={`${c}-${i}`} type="button" aria-label={`Colour ${p.colorNames[i] ?? c}`} aria-pressed={pdpColor === i}
                    onClick={() => { setPdpColor(i); setPdpImg(i === 0 ? 0 : Math.min(1, gallery.length - 1)); }}
                    className={`h-10 w-10 rounded-full border ${pdpColor === i ? "ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg)]" : "border-[var(--border)]"}`}
                    style={{ background: c }} />
                ))}
              </div>
            </div>

            <div className="mt-7">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-semibold">{isOneSize(p) ? "Size — One size" : "Select size"}</p>
                {!isOneSize(p) && (
                  <button type="button" className="text-sm font-semibold underline underline-offset-4" onClick={() => setSizeFinderOpen(true)}>
                    Size finder
                  </button>
                )}
              </div>
              {!isOneSize(p) && (
                <div className="mt-2.5 grid grid-cols-5 gap-2" role="radiogroup" aria-label="Size">
                  {p.sizes.map((s) => {
                    const sold = p.soldOut.includes(s);
                    return (
                      <button key={s} type="button" role="radio" aria-checked={pdpSize === s} disabled={sold}
                        aria-label={sold ? `Size ${s}, sold out` : `Size ${s}`}
                        onClick={() => { setPdpSize(s); setPdpError(""); }}
                        className={`min-h-[52px] border text-sm font-semibold transition ${pdpSize === s ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]" : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]"} ${sold ? "cursor-not-allowed text-[var(--dim)] line-through opacity-50" : ""}`}>
                        {s}
                      </button>
                    );
                  })}
                </div>
              )}
              {pdpError && <p role="alert" className="mt-2 text-sm font-medium text-[#b3261e]">{pdpError}</p>}
              <p className="mt-2.5 text-sm text-[var(--dim)]">
                Model is {fit.height}cm and wears size {fit.size}. {isOneSize(p) ? "Adjustable strap, fits everyone." : "Cut boxy — size down for a regular fit."}
              </p>
            </div>

            <div className="mt-7 flex gap-3">
              <button type="button" className="btn btn-dark flex-1" disabled={p.stock <= 0} onClick={addMain}>
                {p.stock <= 0 ? "Sold out" : isOneSize(p) || pdpSize ? `Add to bag — ${fmt(p.priceCents)}` : "Select a size"}
              </button>
              <button type="button" aria-label={wish.has(p.slug) ? `Remove ${p.name} from wishlist` : `Add ${p.name} to wishlist`}
                aria-pressed={wish.has(p.slug)} onClick={() => toggleWish(p)}
                className={`grid min-h-[52px] w-[52px] place-items-center border transition ${wish.has(p.slug) ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]" : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]"}`}>
                <Icon d={ICONS.heart} />
              </button>
            </div>

            {/* Complete the set */}
            {partner && (
              <div className="mt-8 border border-[var(--border)] bg-[var(--surface)] p-5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--dim)]">Complete the set · save 15%</p>
                <div className="mt-4 flex items-center gap-4">
                  <button type="button" onClick={() => openProduct(partner.slug)} aria-label={`View ${partner.name}`} className="h-24 w-[72px] shrink-0 overflow-hidden rounded-none bg-[var(--sand)]">
                    <img src={img(partner.imageKey)} alt={partner.name} loading="lazy" className="h-full w-full object-cover" />
                  </button>
                  <div className="min-w-0">
                    <button type="button" onClick={() => openProduct(partner.slug)} className="text-left font-semibold hover:underline hover:underline-offset-4">
                      {partner.name}
                    </button>
                    <p className="text-sm text-[var(--dim)]">
                      {partner.category} · {fmt(partner.priceCents)}
                      {isOneSize(partner) ? " · One size" : ""}
                    </p>
                    <p className="mt-1.5 text-sm text-[var(--dim)]">
                      {isOneSize(p) && !isOneSize(partner)
                        ? `${p.name} is one size; the ${partner.name.toLowerCase()} comes in size ${defaultSize(partner)}. Set price applied in the bag.`
                        : isOneSize(partner)
                          ? `Your size ${pdpSize ?? defaultSize(p)}, plus the one-size ${partner.name.toLowerCase()}. Set price applied in the bag.`
                          : "Both pieces in your size. Set price applied in the bag."}
                    </p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-4">
                  <p className="text-lg font-semibold">
                    {fmt(bundlePrice)} <span className="ml-1 text-sm font-normal text-[var(--dim)] line-through">{fmt(bundleFull)}</span>
                  </p>
                  <button type="button" className="btn btn-ghost btn-sm flex-1 sm:flex-none" onClick={addSet}>
                    Add both — save {fmt(bundleFull - bundlePrice)}
                  </button>
                </div>
              </div>
            )}

            {/* Fabric close-up */}
            <div className="mt-8 grid grid-cols-[110px_1fr] items-stretch gap-4 border border-[var(--border)] bg-[var(--surface)] p-4">
              <button type="button" aria-label="Zoom fabric close-up" onClick={() => setZoomKey(p.imageKey2 || p.imageKey)} className="overflow-hidden rounded-none bg-[var(--sand)]">
                <img src={img(p.imageKey2 || p.imageKey)} alt={`${p.name} fabric close-up`} loading="lazy" className="h-full min-h-[110px] w-full scale-[2.1] object-cover" />
              </button>
              <div>
                <h2 className="font-semibold">Fabric close-up</h2>
                <ul className="mt-2 space-y-1 text-sm text-[var(--dim)]">
                  <li>{fabric[0]}</li>
                  <li>{fabric[1]}</li>
                  <li>{fabric[2]}</li>
                </ul>
              </div>
            </div>

            <div className="mt-8 divide-y divide-[var(--border)] border-y border-[var(--border)]">
              {[
                ["Shipping & returns", `Free shipping on orders over ${fmt(freeShipAt)} (otherwise ${fmt(shipFee)}). Delivery in 2–4 working days. Free returns within 30 days, no questions asked.`],
                ["Fabric & care", `${fabric[1]}. ${fabric[0]}. Wash cold, inside out. Do not tumble dry.`],
                ["Size & fit", isOneSize(p) ? "One size with an adjustable strap." : `Model is ${fit.height}cm and wears size ${fit.size}. Cut boxy with a dropped shoulder; size down for a regular fit.`],
              ].map(([title, body]) => (
                <details key={title} className="group py-1">
                  <summary className="flex min-h-[48px] cursor-pointer list-none items-center justify-between font-semibold [&::-webkit-details-marker]:hidden">
                    {title}
                    <span aria-hidden="true" className="text-xl font-normal transition-transform group-open:rotate-45">+</span>
                  </summary>
                  <p className="pb-4 leading-relaxed text-[var(--dim)]">{body}</p>
                </details>
              ))}
            </div>
          </div>
        </div>

        {/* Photo reviews */}
        <section className="mt-16" aria-label="Photo reviews">
          <SectionHead title="Photo reviews" />
          <div className="grid gap-5 sm:grid-cols-3">
            {REVIEWS.map((r) => (
              <figure key={r.name} className="bg-[var(--surface)]">
                <img src={img(r.image)} alt={`Photo review by ${r.name}`} loading="lazy" className="aspect-[4/3] w-full object-cover" />
                <figcaption className="p-5">
                  <p aria-label={`${r.stars} out of 5 stars`} className="tracking-[0.2em]">{"★".repeat(r.stars)}<span className="text-[var(--border)]">{"★".repeat(5 - r.stars)}</span></p>
                  <blockquote className="mt-2 leading-relaxed">“{r.text}”</blockquote>
                  <p className="mt-2 text-sm text-[var(--dim)]">{r.name} · bought size {r.size}</p>
                </figcaption>
              </figure>
            ))}
          </div>
        </section>

        {related.length > 0 && (
          <section className="mt-16" aria-label="You may also like">
            <SectionHead title="Pairs well with" />
            <div className="grid grid-cols-2 gap-x-3 gap-y-8 sm:gap-x-5 lg:grid-cols-4">
              {related.map((x) => <ProductCard key={x.slug} p={x} />)}
            </div>
          </section>
        )}
      </div>
    );
  };

  /* ---------- wishlist ---------- */
  const WishlistView = () => {
    const wished = products.filter((p) => wish.has(p.slug));
    const recentProducts = recent.map((s) => bySlug.get(s)).filter((p): p is Product => Boolean(p));
    const list = wishTab === "wish" ? wished : recentProducts;
    return (
      <div className="mx-auto max-w-[1440px] px-4 pb-20 pt-8 sm:px-6 lg:px-[5vw] lg:pt-12">
        <h1 className="text-[40px] font-semibold leading-none sm:text-[56px]">
          Wishlist<sup className="ml-2 text-lg font-medium text-[var(--dim)]">{wished.length}</sup>
        </h1>
        <div className="mt-7 flex gap-2" role="tablist" aria-label="Wishlist tabs">
          {([["wish", `Saved (${wished.length})`], ["recent", `Recently viewed (${recentProducts.length})`]] as const).map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={wishTab === key} onClick={() => setWishTab(key)}
              className={`min-h-[42px] border px-4 text-sm font-semibold ${wishTab === key ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]" : "border-[var(--border)] bg-[var(--surface)]"}`}>
              {label}
            </button>
          ))}
        </div>
        {list.length === 0 ? (
          <div className="py-20 text-center">
            <h2 className="text-2xl font-semibold">{wishTab === "wish" ? "Nothing saved yet" : "Nothing viewed yet"}</h2>
            <p className="mx-auto mt-2 max-w-[42ch] text-[var(--dim)]">Tap the heart on any piece to keep it here for later.</p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <button type="button" className="btn btn-dark" onClick={() => openCollection("New in")}>Shop new arrivals</button>
              <button type="button" className="btn btn-ghost" onClick={() => openCollection("Sale")}>Shop sale</button>
            </div>
          </div>
        ) : (
          <div className="mt-8 grid grid-cols-2 gap-x-3 gap-y-9 sm:gap-x-5 lg:grid-cols-4">
            {list.map((p) => <ProductCard key={p.slug} p={p} />)}
          </div>
        )}
      </div>
    );
  };

  const NotFoundView = ({ msg }: { msg?: string }) => (
    <section className="mx-auto max-w-[900px] px-4 py-20 text-center sm:py-28">
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--dim)]">Atelier</p>
      <p className="mt-4 text-[110px] font-extrabold leading-none tracking-[-0.05em] sm:text-[160px]">404</p>
      <h1 className="mt-2 text-[34px] font-semibold">Off the rail.</h1>
      <p className="mx-auto mt-3 max-w-[46ch] leading-relaxed text-[var(--dim)]">
        {msg || "That page doesn't exist."} Head back to the new arrivals — the good stuff is still there.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <button type="button" className="btn btn-dark" onClick={() => openCollection("New in")}>Shop Now</button>
        <button type="button" className="btn btn-ghost" onClick={() => go({ kind: "home" })}>Home</button>
      </div>
    </section>
  );

  /* ---------- checkout (soft corners live here) ---------- */
  const CheckoutView = () => {
    const shipping = delivery === "express" ? 1295
      : subtotal - discount >= freeShipAt ? 0 : shipFee;
    const total = subtotal - discount + shipping;
    if (cartLines.length === 0) {
      return (
        <div className="mx-auto max-w-[900px] px-4 pb-20 pt-10 text-center">
          <h1 className="text-[40px] font-semibold">Checkout</h1>
          <h2 className="mt-10 text-2xl font-semibold">Your bag is empty</h2>
          <p className="mt-2 text-[var(--dim)]">Add a piece or two first — checkout will be right here.</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button type="button" className="btn btn-dark btn-soft" onClick={() => openCollection("New in")}>Shop Now</button>
            <button type="button" className="btn btn-ghost btn-soft" onClick={() => go({ kind: "home" })}>Home</button>
          </div>
        </div>
      );
    }
    const field = (
      key: keyof typeof co, label: string, props: Record<string, string> = {},
    ) => (
      <div>
        <label htmlFor={`co-${key}`} className="mb-1.5 block text-sm font-semibold">{label}</label>
        <input
          id={`co-${key}`}
          aria-label={label}
          value={co[key]}
          aria-invalid={Boolean(coErrors[key])}
          onChange={(e) => {
            setCo((c) => ({ ...c, [key]: e.target.value }));
            setCoErrors((err) => ({ ...err, [key]: "" }));
          }}
          className={`co-input ${coErrors[key] ? "invalid" : ""}`}
          {...props}
        />
        {coErrors[key] && <p role="alert" className="mt-1.5 text-sm font-medium text-[#b3261e]">{coErrors[key]}</p>}
      </div>
    );
    const submit = () => {
      const errors: Partial<Record<keyof typeof co, string>> = {};
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(co.email.trim())) errors.email = "Enter a valid email address.";
      if (co.name.trim().length < 2) errors.name = "Enter your full name.";
      if (co.address.trim().length < 6) errors.address = "Enter your street address.";
      if (co.city.trim().length < 2) errors.city = "Enter your city.";
      if (co.postalCode.trim().length < 3) errors.postalCode = "Enter your postcode.";
      if (co.country.trim().length < 2) errors.country = "Enter your country.";
      setCoErrors(errors);
      if (Object.keys(errors).length > 0) {
        setCoNotice("Please fix the highlighted fields to continue.");
        return;
      }
      setCoNotice("");
      placeOrderMut.mutate({
        name: co.name.trim(), email: co.email.trim(), phone: co.phone.trim(),
        address: co.address.trim(), city: co.city.trim(),
        postalCode: co.postalCode.trim(), country: co.country.trim(),
        currency, delivery, offerCode: appliedOffer,
        items: cartLines.map((l) => ({
          slug: l.product.slug, size: l.item.size, color: l.item.color,
          qty: l.item.qty, setWith: l.item.setWith,
        })),
      });
    };
    return (
      <div className="mx-auto max-w-[1200px] px-4 pb-20 pt-8 sm:px-6 lg:pt-12">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--dim)]">Bag / Checkout</p>
        <h1 className="mt-2 text-[40px] font-semibold leading-none sm:text-[52px]">Checkout</h1>
        <div className="mt-8 grid items-start gap-6 lg:grid-cols-[1fr_400px]">
          <div className="space-y-5">
            <section className="co-card" aria-label="Guest checkout">
              <h2 className="text-lg font-semibold">Sign in or check out as guest</h2>
              <p className="mt-1.5 leading-relaxed text-[var(--dim)]">
                Guest checkout is always available — no account needed. Sign in only if you want order history and faster details.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <button type="button" className="btn btn-ghost btn-soft" onClick={() => setLayer("account")}>Sign in</button>
                <button type="button" className="btn btn-dark btn-soft" onClick={() => setGuestStarted(true)}>
                  Continue as guest
                </button>
              </div>
            </section>

            {guestStarted && (
              <section className="co-card anim-layer" aria-label="Guest details">
                <h2 className="text-lg font-semibold">Guest details</h2>
                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">{field("email", "Email", { type: "email", placeholder: "you@example.com", autoComplete: "email", inputMode: "email" })}</div>
                  <div className="sm:col-span-2">{field("name", "Full name", { placeholder: "Your name", autoComplete: "name" })}</div>
                  {field("phone", "Phone (optional)", { type: "tel", placeholder: "+34 600 000 000", autoComplete: "tel" })}
                  {field("country", "Country", { placeholder: "Spain", autoComplete: "country-name" })}
                  <div className="sm:col-span-2">{field("address", "Address", { placeholder: "Street and number", autoComplete: "street-address" })}</div>
                  {field("city", "City", { placeholder: "Barcelona", autoComplete: "address-level2" })}
                  {field("postalCode", "Postcode", { placeholder: "08001", autoComplete: "postal-code" })}
                </div>

                <h3 className="mt-7 font-semibold">Delivery</h3>
                <div className="mt-3 grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Delivery method">
                  {([
                    ["standard", "Standard", "2–4 working days", subtotal - discount >= freeShipAt ? "Free" : fmt(shipFee)],
                    ["express", "Express", "Next working day", fmt(1295)],
                  ] as const).map(([key, label, sub, price]) => (
                    <button key={key} type="button" role="radio" aria-checked={delivery === key}
                      onClick={() => setDelivery(key)}
                      className={`rounded-2xl border p-4 text-left transition ${delivery === key ? "border-[var(--accent)] bg-[var(--sand)]" : "border-[var(--border)] bg-[var(--bg)]"}`}>
                      <span className="flex items-center justify-between font-semibold">{label}<span>{price}</span></span>
                      <span className="mt-0.5 block text-sm text-[var(--dim)]">{sub}</span>
                    </button>
                  ))}
                </div>

                <h3 className="mt-7 font-semibold">Payment</h3>
                <div className="mt-3 rounded-2xl border border-dashed border-[var(--border)] bg-[var(--sand)] p-4">
                  <p className="font-semibold">Preview checkout — no payment taken</p>
                  <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
                    Placing this order saves it to the store backend as <b>pending payment</b> so the owner can see it in admin.
                    No card is asked for, charged or stored. A live store connects Stripe here before taking real orders.
                  </p>
                </div>

                {coNotice && <p role="alert" className="mt-4 rounded-2xl bg-[#f7e3d3] px-4 py-3 text-sm font-medium text-[#7a3a14]">{coNotice}</p>}
                <button type="button" className="btn btn-dark btn-soft mt-6 w-full" disabled={placeOrderMut.isPending} onClick={submit}>
                  {placeOrderMut.isPending ? "Placing order…" : `Place order — ${fmt(total)}`}
                </button>
                <p className="mt-3 text-center text-sm text-[var(--dim)]">
                  Pending payment · free returns within 30 days
                </p>
              </section>
            )}
          </div>

          <aside className="co-card lg:sticky lg:top-24" aria-label="Order summary">
            <h2 className="text-lg font-semibold">Order summary</h2>
            <ul className="mt-4 space-y-3">
              {cartLines.map((l, i) => (
                <li key={`${l.item.slug}-${l.item.size}-${i}`} className="flex gap-3">
                  <span className="h-16 w-12 shrink-0 overflow-hidden rounded-xl bg-[var(--sand)]">
                    <img src={img(l.product.imageKey)} alt="" className="h-full w-full object-cover" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{l.product.name}</span>
                    <span className="block text-sm text-[var(--dim)]">
                      {l.item.color ? `${l.item.color} · ` : ""}Size {l.item.size} × {l.item.qty}
                    </span>
                    {l.item.setWith && <span className="block text-xs font-medium text-[var(--sage)]">Set price applied below</span>}
                  </span>
                  <span className="font-semibold">{fmt(l.product.priceCents * l.item.qty)}</span>
                </li>
              ))}
            </ul>
            <dl className="mt-5 space-y-2 border-t border-[var(--border)] pt-4 text-[15px]">
              <div className="flex justify-between"><dt className="text-[var(--dim)]">Subtotal</dt><dd className="font-medium">{fmt(subtotal)}</dd></div>
              {bundleSaving > 0 && (
                <div className="flex justify-between text-[var(--sage)]"><dt>Bundle saving (15% set)</dt><dd>−{fmt(bundleSaving)}</dd></div>
              )}
              {offerSaving > 0 && (
                <div className="flex justify-between text-[var(--sage)]"><dt>Offer {appliedOffer}</dt><dd>−{fmt(offerSaving)}</dd></div>
              )}
              <div className="flex justify-between"><dt className="text-[var(--dim)]">Shipping</dt><dd className="font-medium">{shipping === 0 ? "Free" : fmt(shipping)}</dd></div>
              <div className="flex justify-between border-t border-[var(--border)] pt-3 text-lg font-semibold">
                <dt>Total</dt><dd>{fmt(total)}</dd>
              </div>
            </dl>
            <p className="mt-3 text-sm text-[var(--dim)]">
              {currency !== "EUR"
                ? `Shown in ${currency} at a preview rate; the order is recorded in EUR.`
                : "Prices include VAT where applicable."}
            </p>
          </aside>
        </div>
      </div>
    );
  };

  const ConfirmationView = (order: Order) => (
    <div className="mx-auto max-w-[820px] px-4 pb-20 pt-12 sm:pt-16">
      <div className="co-card anim-layer text-center">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--dim)]">Order {order.number}</p>
        <h1 className="mt-3 text-[36px] font-semibold leading-tight">Order placed — pending payment</h1>
        <p className="mx-auto mt-3 max-w-[54ch] leading-relaxed text-[var(--dim)]">
          Thanks {order.customerName.split(" ")[0]}. Your order is saved in the store backend and now visible to the owner in admin.
          This is a preview checkout, so <b className="text-[var(--text)]">no payment was taken</b> — the order sits as pending payment until a live payment step is connected.
        </p>
        <span className="mt-5 inline-block rounded-full bg-[#f7e3d3] px-4 py-2 text-sm font-semibold text-[#7a3a14]">
          Pending payment · {fmt(order.totalCents)}
        </span>
        <ul className="mx-auto mt-7 max-w-[520px] space-y-3 text-left">
          {order.items.map((item, i) => (
            <li key={i} className="flex items-center gap-3">
              <span className="h-14 w-11 shrink-0 overflow-hidden rounded-xl bg-[var(--sand)]">
                <img src={img(item.imageKey)} alt="" className="h-full w-full object-cover" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{item.name}</span>
                <span className="block text-sm text-[var(--dim)]">{item.color ? `${item.color} · ` : ""}Size {item.size} × {item.qty}</span>
              </span>
              <span className="font-semibold">{fmt(item.priceCents * item.qty)}</span>
            </li>
          ))}
        </ul>
        <dl className="mx-auto mt-6 max-w-[520px] space-y-1.5 border-t border-[var(--border)] pt-4 text-left text-[15px]">
          <div className="flex justify-between"><dt className="text-[var(--dim)]">Subtotal</dt><dd>{fmt(order.subtotalCents)}</dd></div>
          {order.discountCents > 0 && <div className="flex justify-between text-[var(--sage)]"><dt>Saving</dt><dd>−{fmt(order.discountCents)}</dd></div>}
          <div className="flex justify-between"><dt className="text-[var(--dim)]">Shipping</dt><dd>{order.shippingCents === 0 ? "Free" : fmt(order.shippingCents)}</dd></div>
          <div className="flex justify-between text-lg font-semibold"><dt>Total due</dt><dd>{fmt(order.totalCents)}</dd></div>
          <div className="flex justify-between pt-2 text-sm"><dt className="text-[var(--dim)]">Deliver to</dt><dd className="text-right">{order.address}, {order.city} {order.postalCode}, {order.country}</dd></div>
          <div className="flex justify-between text-sm"><dt className="text-[var(--dim)]">Confirmation email</dt><dd>{order.customerEmail}</dd></div>
        </dl>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <button type="button" className="btn btn-dark btn-soft" onClick={() => openCollection("New in")}>Continue shopping</button>
          <button type="button" className="btn btn-ghost btn-soft" onClick={() => go({ kind: "home" })}>Home</button>
        </div>
      </div>
    </div>
  );

  /* ---------- overlays ---------- */
  const OverlayShell = ({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) => (
    <div className="fixed inset-0 z-[80]" role="dialog" aria-modal="true" aria-label={label}>
      <button type="button" aria-label={`Close ${label}`} className="anim-fade absolute inset-0 bg-[rgba(30,20,14,0.45)]" onClick={() => { setLayer(null); setQuickAdd(null); setLookOpen(false); setSizeFinderOpen(false); }} />
      {children}
      {wide ? null : null}
    </div>
  );

  const MenuDrawer = () => (
    <OverlayShell label="Menu">
      <aside className="anim-drawer-left absolute inset-y-0 left-0 flex w-[min(88vw,380px)] flex-col bg-[var(--surface)]">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <span className="text-xl font-extrabold tracking-[-0.04em]">atelier<sup className="text-[9px] font-semibold">®</sup></span>
          <button type="button" aria-label="Close menu" onClick={() => setLayer(null)} className="grid h-11 w-11 place-items-center rounded-full hover:bg-[var(--sand)]">
            <Icon d={ICONS.x} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5">
          {menuNav === null ? (
            <>
              <button type="button" onClick={() => { setLayer("search"); }}
                className="flex min-h-[52px] w-full items-center gap-3 border border-[var(--border)] bg-[var(--bg)] px-4 text-left font-medium text-[var(--dim)]">
                <Icon d={ICONS.search} /> Search the store
              </button>
              <nav className="mt-4" aria-label="Store menu">
                {NAV.map((n, i) => (
                  <button key={n.label} type="button" onClick={() => setMenuNav(i)}
                    className="flex min-h-[56px] w-full items-center justify-between border-b border-[var(--border)] text-left text-[19px] font-semibold">
                    {n.label}
                    <span aria-hidden="true" className="text-[var(--dim)]">›</span>
                  </button>
                ))}
              </nav>
              <div className="mt-6 flex flex-wrap gap-2">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLayer("account")}>Account</button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => go({ kind: "wishlist" })}>Wishlist</button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { go({ kind: "home" }); window.setTimeout(() => document.getElementById("storeRail")?.scrollIntoView({ behavior: "smooth" }), 80); }}>
                  Stores
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 text-sm text-[var(--dim)]">
                <button type="button" className="font-semibold text-[var(--text)]" onClick={() => setMenuNav(null)}>‹ Back</button>
                <span aria-hidden="true">/</span><span>{NAV[menuNav]?.label}</span>
              </div>
              <nav className="mt-4" aria-label={`${NAV[menuNav]?.label} submenu`}>
                {NAV[menuNav]?.subs.map(([label, cat]) => {
                  const count = products.filter((p) => inCategory(p, cat)).length;
                  return (
                    <button key={label} type="button" onClick={() => { setMenuNav(null); openCollection(cat); }}
                      className="flex min-h-[56px] w-full items-center justify-between border-b border-[var(--border)] text-left text-[18px] font-semibold">
                      {label}
                      <span className="text-sm font-normal text-[var(--dim)]">{count} pieces</span>
                    </button>
                  );
                })}
              </nav>
            </>
          )}
        </div>
        <div className="border-t border-[var(--border)] px-5 py-4">
          <CurrencySwitch currency={currency} setCurrency={setCurrency} />
        </div>
      </aside>
    </OverlayShell>
  );

  const SearchOverlay = () => {
    const q = searchQ.trim().toLowerCase();
    const matches = q
      ? products.filter((p) =>
          [p.name, p.category, ...p.colorNames].join(" ").toLowerCase().includes(q)
          || q.split(/\s+/).every((w) => [p.name, p.category].join(" ").toLowerCase().includes(w)))
      : [];
    const suggestions = matches.slice(0, 5);
    const recommended = products.filter((p) => p.badge === "New in").slice(0, 4);
    return (
      <OverlayShell label="Search">
        <section className="anim-layer absolute inset-x-0 top-0 max-h-[92svh] overflow-y-auto bg-[var(--surface)] pb-10 pt-safe">
          <div className="mx-auto max-w-[1100px] px-4 sm:px-6">
            <div className="flex items-center gap-3 border-b border-[var(--border)] py-4">
              <Icon d={ICONS.search} />
              <input
                autoFocus
                aria-label="Search products"
                placeholder="Search hoodies, knitwear, caps…"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                className="min-h-[48px] flex-1 bg-transparent text-lg font-medium outline-none placeholder:text-[var(--dim)]"
              />
              <button type="button" aria-label="Close search" onClick={() => setLayer(null)} className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-[var(--sand)]">
                <Icon d={ICONS.x} />
              </button>
            </div>
            {!q ? (
              <div className="pt-6">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--dim)]">Popular right now</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {["Hoodie", "Knit", "Puffer", "Coat", "Cap", "Sale"].map((c) => (
                    <button key={c} type="button" onClick={() => setSearchQ(c === "Sale" ? "sale" : c)}
                      className="min-h-[42px] border border-[var(--border)] bg-[var(--bg)] px-4 text-sm font-semibold hover:border-[var(--accent)]">
                      {c}
                    </button>
                  ))}
                </div>
                <p className="mt-8 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--dim)]">Recommended for you</p>
                <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-7 lg:grid-cols-4">
                  {recommended.map((p) => <ProductCard key={p.slug} p={p} />)}
                </div>
              </div>
            ) : matches.length === 0 ? (
              <div className="py-14 text-center">
                <h2 className="text-2xl font-semibold">No matches for “{searchQ.trim()}”</h2>
                <p className="mt-2 text-[var(--dim)]">Try a category like hoodie, knit or cap.</p>
                <button type="button" className="btn btn-dark mt-6" onClick={() => { setSearchQ(""); setLayer(null); openCollection("New in"); }}>
                  Shop new arrivals
                </button>
              </div>
            ) : (
              <div className="pt-6">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--dim)]">Suggestions</p>
                <ul className="mt-2 divide-y divide-[var(--border)]">
                  {suggestions.map((p) => (
                    <li key={p.slug}>
                      <button type="button" onClick={() => { setLayer(null); setSearchQ(""); openProduct(p.slug); }}
                        className="flex min-h-[56px] w-full items-center justify-between gap-3 text-left">
                        <span className="font-semibold">{p.name}</span>
                        <span className="text-sm text-[var(--dim)]">{p.category} · {fmt(p.priceCents)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="mt-7 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--dim)]">
                  {matches.length} result{matches.length === 1 ? "" : "s"}
                </p>
                <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-7 lg:grid-cols-4">
                  {matches.slice(0, 8).map((p) => <ProductCard key={p.slug} p={p} />)}
                </div>
              </div>
            )}
          </div>
        </section>
      </OverlayShell>
    );
  };

  const AccountOverlay = () => (
    <OverlayShell label="Account">
      <section className="anim-drawer absolute inset-y-0 right-0 flex w-[min(92vw,420px)] flex-col bg-[var(--surface)]">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <h2 className="text-lg font-semibold">Account</h2>
          <button type="button" aria-label="Close account" onClick={() => setLayer(null)} className="grid h-11 w-11 place-items-center rounded-full hover:bg-[var(--sand)]">
            <Icon d={ICONS.x} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-6">
          <h3 className="text-[28px] font-semibold">Welcome back</h3>
          <p className="mt-2 leading-relaxed text-[var(--dim)]">
            Sign in for faster checkout and order updates — or keep shopping as a guest, always.
          </p>
          <div className="mt-6 space-y-4">
            <div>
              <label htmlFor="acc-email" className="mb-1.5 block text-sm font-semibold">Email</label>
              <input id="acc-email" aria-label="Account email" type="email" placeholder="you@example.com" autoComplete="email"
                value={accEmail} onChange={(e) => setAccEmail(e.target.value)} className="adm-input" />
            </div>
            <div>
              <label htmlFor="acc-pass" className="mb-1.5 block text-sm font-semibold">Password</label>
              <input id="acc-pass" aria-label="Account password" type="password" placeholder="••••••••" autoComplete="current-password"
                value={accPass} onChange={(e) => setAccPass(e.target.value)} className="adm-input" />
            </div>
          </div>
          <button type="button" className="btn btn-dark mt-6 w-full"
            onClick={() => setAccNotice("This is a store preview — customer accounts aren't connected yet, so nothing was signed in and your password was not stored. Guest checkout works the same way in the bag.")}>
            Sign in
          </button>
          <button type="button" className="btn btn-ghost mt-3 w-full" onClick={() => setLayer(null)}>
            Continue as guest
          </button>
          {accNotice && <p role="status" className="mt-5 bg-[var(--sand)] px-4 py-3 text-sm leading-relaxed">{accNotice}</p>}
        </div>
      </section>
    </OverlayShell>
  );

  const InfoOverlay = () => {
    const bodies: Record<string, string> = {
      "Shipping & returns": `Free shipping on orders over ${fmt(freeShipAt)} (otherwise ${fmt(shipFee)}). Standard delivery in 2–4 working days, express next working day. Free returns within 30 days, no questions asked.`,
      "Size guide": "XS fits chest 84–89cm, S 89–94cm, M 94–99cm, L 99–104cm, XL 104–110cm. Everything is cut boxy with a dropped shoulder — size down for a regular fit. Caps are one size with an adjustable strap.",
      "Contact": data?.settings.contactEmail
        ? `Write to ${data.settings.contactEmail} and a human replies within one working day.`
        : "Write to the studio from the footer newsletter and a human replies within one working day.",
      "Track order": "Order updates are emailed as soon as the owner moves your order to processing and shipped in admin.",
    };
    return (
      <OverlayShell label={infoTopic}>
        <section className="anim-layer absolute inset-x-4 top-[12svh] mx-auto max-w-[560px] bg-[var(--surface)] p-6 sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <h2 className="text-2xl font-semibold">{infoTopic}</h2>
            <button type="button" aria-label="Close" onClick={() => setLayer(null)} className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-[var(--sand)]">
              <Icon d={ICONS.x} />
            </button>
          </div>
          <p className="mt-3 leading-relaxed text-[var(--dim)]">{bodies[infoTopic] ?? bodies["Shipping & returns"]}</p>
          <button type="button" className="btn btn-dark mt-6" onClick={() => setLayer(null)}>Got it</button>
        </section>
      </OverlayShell>
    );
  };

  const CartDrawer = () => {
    const afterDiscount = subtotal - discount;
    const toFree = Math.max(0, freeShipAt - afterDiscount);
    const applyOffer = () => {
      const code = offerCode.trim().toUpperCase();
      if (!code) { setOfferMsg("Enter a code first."); return; }
      const offer = data?.offers.find((o) => o.code === code);
      if (!offer) { setOfferMsg(`Code ${code} is not valid.`); return; }
      if (subtotal < offer.minSpendCents) {
        setOfferMsg(`Code ${code} needs a minimum spend of ${fmt(offer.minSpendCents)}.`);
        return;
      }
      setAppliedOffer(code);
      setOfferMsg(`${code} applied.`);
      toast(`Offer ${code} applied`);
    };
    return (
      <OverlayShell label="Shopping bag">
        <aside className="anim-drawer absolute inset-y-0 right-0 flex w-[min(94vw,440px)] flex-col bg-[var(--surface)]">
          <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
            <h2 className="text-lg font-semibold">Your bag{cartCount ? ` (${cartCount})` : ""}</h2>
            <button type="button" aria-label="Close bag" onClick={() => setLayer(null)} className="grid h-11 w-11 place-items-center rounded-full hover:bg-[var(--sand)]">
              <Icon d={ICONS.x} />
            </button>
          </div>
          {cartLines.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
              <h3 className="text-2xl font-semibold">Your bag is empty</h3>
              <p className="mt-2 text-[var(--dim)]">The rail is full though — start with the new arrivals.</p>
              <button type="button" className="btn btn-dark mt-6" onClick={() => openCollection("New in")}>Shop Now</button>
            </div>
          ) : (
            <>
              <div className="border-b border-[var(--border)] px-5 py-4">
                <p className="text-sm font-medium">
                  {toFree > 0 ? `You're ${fmt(toFree)} away from free shipping` : "Free shipping unlocked"}
                </p>
                <div className="mt-2 h-1.5 bg-[var(--sand)]" role="progressbar" aria-label="Progress to free shipping"
                  aria-valuenow={Math.min(100, Math.round((afterDiscount / freeShipAt) * 100))} aria-valuemin={0} aria-valuemax={100}>
                  <div className="h-full bg-[var(--sage)] transition-all duration-500" style={{ width: `${Math.min(100, (afterDiscount / freeShipAt) * 100)}%` }} />
                </div>
              </div>
              <ul className="flex-1 divide-y divide-[var(--border)] overflow-y-auto px-5">
                {cartLines.map((l, i) => (
                  <li key={`${l.item.slug}-${l.item.size}-${l.item.setWith}-${i}`} className="flex gap-4 py-4">
                    <button type="button" aria-label={`View ${l.product.name}`} onClick={() => openProduct(l.product.slug)} className="h-24 w-[72px] shrink-0 overflow-hidden rounded-none bg-[var(--sand)]">
                      <img src={img(l.product.imageKey)} alt="" className="h-full w-full object-cover" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <button type="button" onClick={() => openProduct(l.product.slug)} className="text-left font-semibold leading-snug hover:underline hover:underline-offset-4">
                          {l.product.name}
                        </button>
                        <span className="font-semibold">{fmt(l.product.priceCents * l.item.qty)}</span>
                      </div>
                      <p className="mt-0.5 text-sm text-[var(--dim)]">
                        {l.item.color ? `${l.item.color} · ` : ""}Size {l.item.size}
                      </p>
                      {l.item.setWith && <p className="text-xs font-medium text-[var(--sage)]">Complete-the-set price applied below</p>}
                      <div className="mt-2.5 flex items-center gap-3">
                        <div className="flex items-center border border-[var(--border)]">
                          <button type="button" aria-label={`Decrease quantity of ${l.product.name}`}
                            className="grid h-10 w-10 place-items-center"
                            onClick={() => setCart((c) => c.map((x, xi) => xi === i ? { ...x, qty: x.qty - 1 } : x).filter((x) => x.qty > 0))}>
                            <Icon d={ICONS.minus} />
                          </button>
                          <span className="w-8 text-center text-sm font-semibold" aria-label={`Quantity ${l.item.qty}`}>{l.item.qty}</span>
                          <button type="button" aria-label={`Increase quantity of ${l.product.name}`}
                            className="grid h-10 w-10 place-items-center"
                            onClick={() => setCart((c) => c.map((x, xi) => xi === i ? { ...x, qty: Math.min(5, x.qty + 1) } : x))}>
                            <Icon d={ICONS.plus} />
                          </button>
                        </div>
                        <button type="button" aria-label={`Remove ${l.product.name} from bag`}
                          className="text-sm font-medium text-[var(--dim)] underline underline-offset-4"
                          onClick={() => setCart((c) => c.filter((_, xi) => xi !== i))}>
                          Remove
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="border-t border-[var(--border)] px-5 py-5 pb-safe">
                <div className="flex gap-2">
                  <input aria-label="Offer code" placeholder="Offer code (try SOFT10)" value={offerCode}
                    onChange={(e) => setOfferCode(e.target.value.toUpperCase())}
                    className="adm-input flex-1 uppercase" />
                  <button type="button" className="btn btn-ghost btn-sm shrink-0" onClick={applyOffer}>Apply</button>
                </div>
                {offerMsg && <p role="status" className="mt-2 text-sm font-medium">{offerMsg}</p>}
                <dl className="mt-4 space-y-1.5 text-[15px]">
                  <div className="flex justify-between"><dt className="text-[var(--dim)]">Subtotal</dt><dd className="font-medium">{fmt(subtotal)}</dd></div>
                  {bundleSaving > 0 && <div className="flex justify-between text-[var(--sage)]"><dt>Bundle saving (15% set)</dt><dd>−{fmt(bundleSaving)}</dd></div>}
                  {offerSaving > 0 && <div className="flex justify-between text-[var(--sage)]"><dt>Offer {appliedOffer}</dt><dd>−{fmt(offerSaving)}</dd></div>}
                  <div className="flex justify-between text-lg font-semibold"><dt>{cartLines.length > 1 ? "Outfit total" : "Total"}</dt><dd>{fmt(afterDiscount)}</dd></div>
                </dl>
                <p className="mt-2 text-sm text-[var(--dim)]">Shipping calculated at checkout. Free returns within 30 days.</p>
                <button type="button" className="btn btn-dark mt-4 w-full" onClick={() => go({ kind: "checkout" })}>
                  Checkout as guest
                </button>
                <button type="button" className="mt-2 min-h-[44px] w-full text-sm font-semibold underline underline-offset-4" onClick={() => setLayer(null)}>
                  Continue shopping
                </button>
              </div>
            </>
          )}
        </aside>
      </OverlayShell>
    );
  };

  const QuickAddSheet = () => {
    const p = quickAdd ? bySlug.get(quickAdd) : undefined;
    if (!p) return null;
    return (
      <OverlayShell label={`Quick add ${p.name}`}>
        <section className="anim-sheet absolute inset-x-0 bottom-0 mx-auto max-w-[640px] bg-[var(--surface)] p-5 pb-safe sm:bottom-6 sm:p-6">
          <div className="flex gap-4">
            <span className="h-28 w-[84px] shrink-0 overflow-hidden bg-[var(--sand)]">
              <img src={img(p.imageKey)} alt={p.name} className="h-full w-full object-cover" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-lg font-semibold leading-snug">{p.name}</h2>
                <button type="button" aria-label="Close quick add" onClick={() => setQuickAdd(null)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-[var(--sand)]">
                  <Icon d={ICONS.x} />
                </button>
              </div>
              <p className="text-sm text-[var(--dim)]">{p.category} · {fmt(p.priceCents)}</p>
              {p.stock > 0 && p.stock <= 5 && <p className="mt-1 text-xs font-semibold text-[#9a4a1f]">Last pieces — only {p.stock} left</p>}
              <button type="button" className="mt-1 text-sm font-semibold underline underline-offset-4" onClick={() => { setQuickAdd(null); openProduct(p.slug); }}>
                Full details
              </button>
            </div>
          </div>
          {isOneSize(p) ? (
            <p className="mt-5 text-sm font-medium">One size — adjustable strap.</p>
          ) : (
            <div className="mt-5 grid grid-cols-5 gap-2" role="radiogroup" aria-label={`Size for ${p.name}`}>
              {p.sizes.map((s) => {
                const sold = p.soldOut.includes(s);
                return (
                  <button key={s} type="button" role="radio" aria-checked={qaSize === s} disabled={sold}
                    aria-label={sold ? `Size ${s}, sold out` : `Size ${s}`}
                    onClick={() => setQaSize(s)}
                    className={`min-h-[50px] border text-sm font-semibold ${qaSize === s ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]" : "border-[var(--border)] hover:border-[var(--accent)]"} ${sold ? "cursor-not-allowed line-through opacity-50" : ""}`}>
                    {s}
                  </button>
                );
              })}
            </div>
          )}
          <button type="button" className="btn btn-dark mt-5 w-full" disabled={p.stock <= 0 || (!isOneSize(p) && !qaSize)}
            onClick={() => {
              addToCart({ slug: p.slug, size: qaSize ?? defaultSize(p), color: p.colorNames[0] ?? "", qty: 1, setWith: "" });
              toast(`${p.name} added to bag`);
            }}>
            {p.stock <= 0 ? "Sold out" : qaSize || isOneSize(p) ? `Add to bag — ${fmt(p.priceCents)}` : "Select a size"}
          </button>
        </section>
      </OverlayShell>
    );
  };

  const LookSheet = () => {
    const items = LOOK_DOTS.map((d) => bySlug.get(d.slug)).filter((p): p is Product => Boolean(p));
    const total = items.reduce((s, p) => s + p.priceCents, 0);
    return (
      <OverlayShell label="Add the full look">
        <section className="anim-sheet absolute inset-x-0 bottom-0 mx-auto max-h-[92svh] max-w-[640px] overflow-y-auto bg-[var(--surface)] p-5 pb-safe sm:bottom-6 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold">The full look</h2>
              <p className="mt-0.5 text-sm text-[var(--dim)]">Pick a size for each piece. Outfit total {fmt(total)}.</p>
            </div>
            <button type="button" aria-label="Close full look" onClick={() => setLookOpen(false)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-[var(--sand)]">
              <Icon d={ICONS.x} />
            </button>
          </div>
          <ul className="mt-5 space-y-4">
            {items.map((p) => (
              <li key={p.slug} className="flex gap-4">
                <span className="h-24 w-[72px] shrink-0 overflow-hidden rounded-none bg-[var(--sand)]">
                  <img src={img(p.imageKey)} alt={p.name} className="h-full w-full object-cover" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold">{p.name}</span>
                    <span className="font-semibold">{fmt(p.priceCents)}</span>
                  </div>
                  {isOneSize(p) ? (
                    <p className="mt-1 text-sm text-[var(--dim)]">One size</p>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label={`Size for ${p.name}`}>
                      {p.sizes.map((s) => {
                        const sold = p.soldOut.includes(s);
                        const selected = (lookSizes[p.slug] ?? defaultSize(p)) === s;
                        return (
                          <button key={s} type="button" role="radio" aria-checked={selected} disabled={sold}
                            aria-label={sold ? `${p.name} size ${s}, sold out` : `${p.name} size ${s}`}
                            onClick={() => setLookSizes((m) => ({ ...m, [p.slug]: s }))}
                            className={`min-h-[40px] min-w-[46px] border px-2 text-sm font-semibold ${selected ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]" : "border-[var(--border)]"} ${sold ? "cursor-not-allowed line-through opacity-50" : ""}`}>
                            {s}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn-dark mt-6 w-full"
            onClick={() => {
              items.forEach((p, i) => addToCart({
                slug: p.slug, size: lookSizes[p.slug] ?? defaultSize(p),
                color: p.colorNames[0] ?? "", qty: 1, setWith: "",
              }, i === items.length - 1));
              toast("Full look added to bag");
            }}>
            Add full look — {fmt(total)}
          </button>
        </section>
      </OverlayShell>
    );
  };

  const SizeFinder = () => {
    const p = view.kind === "product" ? bySlug.get(view.slug) : undefined;
    const height = Number(sfHeight);
    const weight = Number(sfWeight);
    const valid = height >= 130 && height <= 220 && weight >= 35 && weight <= 180;
    let recommended = "";
    if (valid && p) {
      const bmi = weight / Math.pow(height / 100, 2);
      const idx = bmi < 18.5 ? 0 : bmi < 21 ? 1 : bmi < 24 ? 2 : bmi < 27.5 ? 3 : 4;
      const shifted = sfFit === "relaxed" ? Math.min(4, idx + 1) : sfFit === "fitted" ? Math.max(0, idx - 1) : idx;
      recommended = ["XS", "S", "M", "L", "XL"][shifted] ?? "M";
      if (p.soldOut.includes(recommended)) {
        recommended = availableSizes(p).includes(recommended) ? recommended : defaultSize(p);
      }
    }
    return (
      <OverlayShell label="Size finder">
        <section className="anim-layer absolute inset-x-4 top-[10svh] mx-auto max-w-[520px] bg-[var(--surface)] p-6 sm:p-8">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-2xl font-semibold">Size finder</h2>
              <p className="mt-1 text-sm text-[var(--dim)]">Two numbers, one honest size. Nothing is stored.</p>
            </div>
            <button type="button" aria-label="Close size finder" onClick={() => setSizeFinderOpen(false)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-[var(--sand)]">
              <Icon d={ICONS.x} />
            </button>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="sf-height" className="mb-1.5 block text-sm font-semibold">Height (cm)</label>
              <input id="sf-height" aria-label="Height in centimetres" type="number" inputMode="numeric" min={130} max={220}
                placeholder="178" value={sfHeight} onChange={(e) => setSfHeight(e.target.value)} className="adm-input" />
            </div>
            <div>
              <label htmlFor="sf-weight" className="mb-1.5 block text-sm font-semibold">Weight (kg)</label>
              <input id="sf-weight" aria-label="Weight in kilograms" type="number" inputMode="numeric" min={35} max={180}
                placeholder="74" value={sfWeight} onChange={(e) => setSfWeight(e.target.value)} className="adm-input" />
            </div>
          </div>
          <fieldset className="mt-5">
            <legend className="text-sm font-semibold">How do you like the fit?</legend>
            <div className="mt-2.5 grid grid-cols-3 gap-2">
              {([["fitted", "Fitted"], ["regular", "Regular"], ["relaxed", "Relaxed"]] as const).map(([key, label]) => (
                <button key={key} type="button" aria-pressed={sfFit === key} onClick={() => setSfFit(key)}
                  className={`min-h-[46px] border text-sm font-semibold ${sfFit === key ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]" : "border-[var(--border)]"}`}>
                  {label}
                </button>
              ))}
            </div>
          </fieldset>
          {valid && recommended ? (
            <div className="mt-6 bg-[var(--sand)] p-5 text-center">
              <p className="text-sm text-[var(--dim)]">We recommend</p>
              <p className="mt-1 text-[44px] font-extrabold leading-none">{recommended}</p>
              <p className="mt-2 text-sm text-[var(--dim)]">
                {p?.name} is cut boxy; {sfFit === "relaxed" ? "this keeps the slouch." : sfFit === "fitted" ? "this trims the boxiness." : "this is the intended fit."}
              </p>
              <button type="button" className="btn btn-dark mt-4 w-full"
                onClick={() => { setPdpSize(recommended); setPdpError(""); setSizeFinderOpen(false); toast(`Size ${recommended} selected`); }}>
                Use size {recommended}
              </button>
            </div>
          ) : (
            <p className="mt-6 text-sm text-[var(--dim)]">Enter height and weight to see your size.</p>
          )}
        </section>
      </OverlayShell>
    );
  };

  /* ---------- chrome ---------- */
  const Header = () => {
    const megaNav = mega != null ? NAV[mega] : undefined;
    const megaCols = mega != null
      ? [NAV[mega], NAV[(mega + 1) % NAV.length], NAV[(mega + 2) % NAV.length]]
        .filter((n): n is (typeof NAV)[number] => Boolean(n))
      : [];
    const megaImgs: Record<string, string> = {
      "New in": "coat2", All: "group1", Accessories: "cap1", Women: "women2",
      Hoodies: "hoodie1", Knitwear: "knit1", Outerwear: "jacket1",
    };
    return (
      <div className="sticky top-0 z-[60] bg-[var(--peach)] pt-safe">
        {data?.banner.announcement && (
          <button type="button" aria-label="Announcement: shop new arrivals"
            onClick={() => openCollection("New in")}
            className="marquee-wrap block h-9 w-full overflow-hidden rounded-none bg-[var(--peach)] text-[var(--accent)]">
            <span className="marquee-track flex h-9 w-max items-center whitespace-nowrap">
              {[0, 1].map((half) => (
                <span key={half} className="flex items-center" aria-hidden={half === 1}>
                  {Array.from({ length: 4 }).map((_, i) => (
                    <span key={i} className="px-7 text-[11px] font-semibold uppercase tracking-[0.12em]">
                      {data.banner.announcement}
                    </span>
                  ))}
                </span>
              ))}
            </span>
          </button>
        )}
        <header
          className={`relative flex h-16 items-center gap-1 px-3 transition-all duration-300 sm:px-5 lg:px-[4vw] ${
            scrolled || mega != null
              ? "border-b border-[var(--border)] bg-[rgba(255,253,248,0.9)] shadow-[0_10px_34px_rgba(59,42,32,0.08)] backdrop-blur-xl"
              : "bg-[var(--bg)]/70 backdrop-blur-md"
          }`}
          onMouseLeave={() => setMega(null)}
        >
          <button type="button" aria-label="Open menu" onClick={() => { setMenuNav(null); setLayer("menu"); }}
            className="grid h-11 w-11 place-items-center rounded-full hover:bg-[rgba(59,42,32,0.08)] lg:hidden">
            <Icon d={ICONS.menu} />
          </button>
          <button type="button" aria-label="Atelier home" onClick={logoTap}
            className="px-1 py-2 text-[25px] font-extrabold leading-none tracking-[-0.05em]">
            atelier<sup className="text-[10px] font-semibold">®</sup>
          </button>
          <nav className="ml-6 hidden items-center gap-1 lg:flex" aria-label="Main">
            {NAV.map((n, i) => (
              <button key={n.label} type="button"
                onMouseEnter={() => setMega(i)}
                onFocus={() => setMega(i)}
                onClick={() => openCollection(n.cat)}
                aria-expanded={mega === i}
                className="relative px-3 py-2.5 text-sm font-medium">
                {n.label}
                <span aria-hidden="true" className={`absolute inset-x-3 bottom-1 h-px origin-left bg-[var(--text)] transition-transform duration-300 ${mega === i ? "scale-x-100" : "scale-x-0"}`} />
              </button>
            ))}
          </nav>
          <div className="ml-auto flex items-center">
            <button type="button" aria-label="Search" onClick={() => setLayer("search")}
              className="grid h-11 w-11 place-items-center rounded-full hover:bg-[rgba(59,42,32,0.08)]">
              <Icon d={ICONS.search} />
            </button>
            <button type="button" aria-label="Account" onClick={() => setLayer("account")}
              className="hidden h-11 w-11 place-items-center rounded-full hover:bg-[rgba(59,42,32,0.08)] sm:grid">
              <Icon d={ICONS.user} />
            </button>
            <button type="button" aria-label={`Wishlist, ${wish.size} saved`} onClick={() => go({ kind: "wishlist" })}
              className="relative grid h-11 w-11 place-items-center rounded-full hover:bg-[rgba(59,42,32,0.08)]">
              <Icon d={ICONS.heart} />
              {wish.size > 0 && (
                <span key={wish.size} className="badge-pop absolute right-1 top-1 grid h-[17px] min-w-[17px] place-items-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-bold text-[var(--surface)]">
                  {wish.size}
                </span>
              )}
            </button>
            <button type="button" aria-label={`Shopping bag, ${cartCount} items`} onClick={() => setLayer("cart")}
              className="relative grid h-11 w-11 place-items-center rounded-full hover:bg-[rgba(59,42,32,0.08)]">
              <Icon d={ICONS.bag} />
              {cartCount > 0 && (
                <span key={cartCount} className="badge-pop absolute right-1 top-1 grid h-[17px] min-w-[17px] place-items-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-bold text-[var(--surface)]">
                  {cartCount}
                </span>
              )}
            </button>
          </div>
          {megaNav && (
            <div className="anim-mega absolute inset-x-0 top-full hidden border-b border-[var(--border)] border-t-2 border-t-[var(--sage)] bg-[rgba(250,246,239,0.98)] px-[5vw] py-9 backdrop-blur-xl lg:block">
              <div className="grid grid-cols-4 gap-10">
                {megaCols.map((col) => (
                  <div key={col.label}>
                    <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--dim)]">{col.label}</h3>
                    <ul className="mt-3 space-y-1">
                      {col.subs.map(([label, cat]) => (
                        <li key={label}>
                          <button type="button" onClick={() => openCollection(cat)}
                            className="py-1.5 text-left text-base font-medium hover:underline hover:underline-offset-4">
                            {label}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                <button type="button" onClick={() => openCollection(megaNav.cat)}
                  aria-label={`Shop ${megaNav.label}`}
                  className="group relative aspect-[3/4] max-h-[320px] w-full overflow-hidden rounded-none text-left">
                  <img src={img(megaImgs[megaNav.cat] ?? "hoodie1")} alt="" className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />
                  <span className="absolute bottom-3.5 left-3.5 rounded-full bg-[var(--surface)]/94 px-4 py-2.5 text-sm font-semibold">
                    Shop {megaNav.label}
                  </span>
                </button>
              </div>
            </div>
          )}
        </header>
      </div>
    );
  };

  const Footer = () => (
    <footer className="border-t border-[var(--border)] bg-[var(--surface)]">
      <div className="mx-auto max-w-[1440px] px-4 py-14 sm:px-6 lg:px-[5vw]">
        <div className="grid gap-10 lg:grid-cols-[1.3fr_1fr_1fr_1fr]">
          <div>
            <p className="text-[30px] font-extrabold tracking-[-0.05em]">atelier<sup className="text-[11px] font-semibold">®</sup></p>
            <p className="mt-3 max-w-[40ch] leading-relaxed text-[var(--dim)]">
              Heavyweight neutrals, cut boxy and finished soft. Designed in the studio, worn everywhere.
            </p>
            <NewsletterForm toast={toast} />
          </div>
          {([
            ["Shop", [["New arrivals", () => openCollection("New in")], ["Hoodies", () => openCollection("Hoodies")], ["Knitwear", () => openCollection("Knitwear")], ["Sale", () => openCollection("Sale")]]],
            ["Help", [["Shipping & returns", () => { setInfoTopic("Shipping & returns"); setLayer("info"); }], ["Size guide", () => { setInfoTopic("Size guide"); setLayer("info"); }], ["Track order", () => { setInfoTopic("Track order"); setLayer("info"); }], ["Contact", () => { setInfoTopic("Contact"); setLayer("info"); }]]],
            ["Atelier", [["Wishlist", () => go({ kind: "wishlist" })], ["Stores", () => { go({ kind: "home" }); window.setTimeout(() => document.getElementById("storeRail")?.scrollIntoView({ behavior: "smooth" }), 80); }], ["Women's exclusive", () => openCollection("Women")], ["Accessories", () => openCollection("Accessories")]]],
          ] as Array<[string, Array<[string, () => void]>]>).map(([title, links]) => (
            <nav key={title} aria-label={title}>
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--dim)]">{title}</h3>
              <ul className="mt-4 space-y-1">
                {links.map(([label, fn]) => (
                  <li key={label}>
                    <button type="button" onClick={fn} className="min-h-[40px] py-1 text-left font-medium hover:underline hover:underline-offset-4">
                      {label}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border)] pt-6">
          <p className="text-sm text-[var(--dim)]">© {new Date().getFullYear()} Atelier. Preview store — orders are pending payment.</p>
          <CurrencySwitch currency={currency} setCurrency={setCurrency} />
        </div>
      </div>
    </footer>
  );

  /* ---------- render ---------- */
  if (storefront.isPending) {
    return (
      <div className="grid min-h-[70svh] place-items-center px-4 text-center">
        <div>
          <p className="text-[34px] font-extrabold tracking-[-0.05em]">atelier<sup className="text-[11px] font-semibold">®</sup></p>
          <p className="mt-2 text-[var(--dim)]">Loading the rail…</p>
        </div>
      </div>
    );
  }
  if (storefront.isError || !data) {
    return (
      <div className="grid min-h-[70svh] place-items-center px-4 text-center">
        <div>
          <h1 className="text-3xl font-semibold">The store could not load</h1>
          <p className="mx-auto mt-2 max-w-[44ch] text-[var(--dim)]">
            Products live in the backend, and it did not answer. Try again in a moment.
          </p>
          <button type="button" className="btn btn-dark mt-6" onClick={() => storefront.refetch()}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  const currentProduct = view.kind === "product" ? bySlug.get(view.slug) : undefined;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <Header />
      <main>
        {view.kind === "home" && HomeView()}
        {view.kind === "collection" && CollectionView({ cat: view.cat })}
        {view.kind === "product" && (currentProduct ? ProductView(currentProduct) : NotFoundView({ msg: "That piece is no longer on the rail." }))}
        {view.kind === "wishlist" && WishlistView()}
        {view.kind === "checkout" && CheckoutView()}
        {view.kind === "confirmation" && ConfirmationView(view.order)}
        {view.kind === "notfound" && NotFoundView({ msg: view.msg })}
      </main>
      <Footer />

      {layer === "menu" && MenuDrawer()}
      {layer === "search" && SearchOverlay()}
      {layer === "account" && AccountOverlay()}
      {layer === "info" && InfoOverlay()}
      {layer === "cart" && CartDrawer()}
      {quickAdd && QuickAddSheet()}
      {lookOpen && LookSheet()}
      {sizeFinderOpen && SizeFinder()}
      {zoomKey && (
        <div className="fixed inset-0 z-[90] bg-[rgba(20,14,10,0.92)]" role="dialog" aria-modal="true" aria-label="Zoomed photo">
          <button type="button" aria-label="Close zoom" onClick={() => setZoomKey(null)}
            className="absolute right-4 top-4 z-[2] grid h-11 w-11 place-items-center rounded-full bg-[var(--surface)] text-[var(--text)]">
            <Icon d={ICONS.x} />
          </button>
          <img src={img(zoomKey)} alt="Product photo enlarged" className="anim-fade h-full w-full object-contain" />
        </div>
      )}
      {toastMsg && (
        <div role="status" className="anim-toast fixed bottom-6 left-1/2 z-[95] w-max max-w-[92vw] -translate-x-1/2 rounded-full bg-[var(--accent)] px-5 py-3.5 text-center text-sm font-semibold text-[var(--surface)] shadow-[0_16px_40px_rgba(30,20,14,0.3)]">
          {toastMsg}
        </div>
      )}
    </div>
  );
}

function CurrencySwitch({ currency, setCurrency }: { currency: Currency; setCurrency: (c: Currency) => void }) {
  return (
    <div className="flex items-center gap-1" role="group" aria-label="Currency">
      {(Object.keys(CURRENCIES) as Currency[]).map((c) => (
        <button key={c} type="button" aria-pressed={currency === c} aria-label={`Prices in ${c}`}
          onClick={() => setCurrency(c)}
          className={`min-h-[40px] border px-3 text-sm font-semibold ${currency === c ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]" : "border-[var(--border)] bg-[var(--surface)]"}`}>
          {CURRENCIES[c].label}
        </button>
      ))}
    </div>
  );
}

function NewsletterForm({ toast }: { toast: (msg: string) => void }) {
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState("");
  const join = useMutation({
    mutationFn: (value: string) => api.joinWaitlist({ email: value, kind: "newsletter", editPref: "" }),
    onSuccess: (res) => {
      setMsg(res.already ? "You're already on the list." : "You're in. Drops and restocks, twice a month.");
      setEmail("");
      toast("Newsletter signup saved");
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : "Could not sign up. Try again."),
  });
  return (
    <form
      className="mt-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setMsg("Enter a valid email address."); return; }
        join.mutate(email.trim());
      }}
    >
      <label htmlFor="newsletter-email" className="text-sm font-semibold">Drops, restocks, members-only prices</label>
      <div className="mt-2.5 flex max-w-[420px] gap-2">
        <input {...FIELDS.joinWaitlist.email} id="newsletter-email" aria-label="Newsletter email" type="email" placeholder="you@example.com"
          value={email} onChange={(e) => setEmail(e.target.value)} className="adm-input flex-1" />
        <button type="submit" className="btn btn-dark btn-sm shrink-0" disabled={join.isPending}>
          {join.isPending ? "Joining…" : "Join"}
        </button>
      </div>
      {msg && <p role="status" className="mt-2 text-sm font-medium">{msg}</p>}
    </form>
  );
}

function DropWaitlist({ fmt, toast }: { fmt: (cents: number) => string; toast: (msg: string) => void }) {
  const [email, setEmail] = useState("");
  const [edit, setEdit] = useState("All");
  const [msg, setMsg] = useState("");
  const join = useMutation({
    mutationFn: () => api.joinWaitlist({ email: email.trim(), kind: "drop", editPref: edit }),
    onSuccess: (res) => {
      setMsg(res.already ? "You're already on the waitlist for this drop." : "You're on the list. Early access link lands before the public drop.");
      setEmail("");
      toast("Drop waitlist saved");
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : "Could not join. Try again."),
  });
  return (
    <section className="bg-[var(--peach)]" aria-label="Next drop waitlist">
      <div className="mx-auto grid max-w-[1440px] gap-8 px-4 py-14 sm:px-6 lg:grid-cols-2 lg:items-center lg:px-[5vw] lg:py-20">
        <Reveal>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--accent)]">Next drop · Studio Staples 02</p>
          <h2 className="mt-3 text-[34px] font-semibold leading-[1.02] sm:text-[46px]">Early access,<br />before the rail empties.</h2>
          <p className="mt-4 max-w-[48ch] leading-relaxed text-[#5c4633]">
            Join the waitlist for first access to the next drop, members-only prices and free returns on every order.
            Free to join, no card required. Last drop's matching sets went in under a day.
          </p>
          <p className="mt-4 text-sm font-semibold">Members save 10% with SOFT10 · free shipping over {fmt(15000)}</p>
        </Reveal>
        <Reveal>
          <form
            className="bg-[var(--surface)] p-6 sm:p-8"
            onSubmit={(e) => {
              e.preventDefault();
              if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setMsg("Enter a valid email address."); return; }
              join.mutate();
            }}
          >
            <h3 className="text-lg font-semibold">Join the drop waitlist</h3>
            <p className="mt-1 text-sm text-[var(--dim)]">Pick your edit — we only email about that rail.</p>
            <div className="mt-4 flex gap-2" role="group" aria-label="Waitlist edit preference">
              {["All", "Women", "Men"].map((option) => (
                <button key={option} type="button" aria-pressed={edit === option} onClick={() => setEdit(option)}
                  className={`min-h-[42px] flex-1 border text-sm font-semibold ${edit === option ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]" : "border-[var(--border)]"}`}>
                  {option}
                </button>
              ))}
            </div>
            <label htmlFor="waitlist-email" className="mb-1.5 mt-5 block text-sm font-semibold">Email</label>
            <input {...FIELDS.joinWaitlist.email} id="waitlist-email" aria-label="Waitlist email" type="email" placeholder="you@example.com"
              value={email} onChange={(e) => setEmail(e.target.value)} className="adm-input" />
            <button type="submit" className="btn btn-dark mt-4 w-full" disabled={join.isPending}>
              {join.isPending ? "Joining…" : "Join waitlist"}
            </button>
            {msg && <p role="status" className="mt-3 text-sm font-medium">{msg}</p>}
          </form>
        </Reveal>
      </div>
    </section>
  );
}
