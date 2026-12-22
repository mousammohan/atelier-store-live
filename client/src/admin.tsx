// Atelier Admin — separate page, never linked from the store. Reached only
// via the #/admin route. Every data action requires the server-checked PIN
// session; the token lives in memory only and expires after 30 minutes.

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";
import { IMAGE_KEYS, img } from "./assets";

type Product = ApiResponse<typeof api, "listProducts">["products"][number];
type Order = ApiResponse<typeof api, "listOrders">["orders"][number];
type Offer = ApiResponse<typeof api, "listOffers">["offers"][number];
type Customer = ApiResponse<typeof api, "listCustomers">["customers"][number];
type Tab = "dashboard" | "orders" | "products" | "customers" | "offers" | "banner" | "waitlist" | "audit" | "settings";

const eur = (cents: number) => `€${(cents / 100).toFixed(2).replace(/\.00$/, "")}`;
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const SESSION_MS = 30 * 60 * 1000;
const ORDER_STATUSES = ["new", "processing", "shipped", "delivered", "cancelled"] as const;
const PAYMENT_STATUSES = ["pending_payment", "paid", "refunded", "cancelled"] as const;
const statusLabel = (s: string) =>
  s === "pending_payment" ? "Pending payment" : s.charAt(0).toUpperCase() + s.slice(1);

export function Admin() {
  const queryClient = useQueryClient();
  const [token, setToken] = useState("");
  const [expiresAt, setExpiresAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [tab, setTab] = useState<Tab>("dashboard");
  const [notice, setNotice] = useState("");

  const authState = useQuery({ queryKey: ["admin-auth"], queryFn: () => api.authState({}) });

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => {
    if (token && expiresAt && now > expiresAt) {
      setToken("");
      setNotice("Session expired after 30 minutes. Enter your PIN again.");
      queryClient.invalidateQueries({ queryKey: ["admin-auth"] });
    }
  }, [now, token, expiresAt, queryClient]);

  const onSession = (res: { token: string; expiresAt: string }) => {
    setToken(res.token);
    setExpiresAt(new Date(res.expiresAt).getTime());
    setNotice("");
    setTab("dashboard");
  };
  const lock = (msg = "") => {
    if (token) void api.logout({ token }).catch(() => undefined);
    setToken("");
    setExpiresAt(0);
    setNotice(msg);
    queryClient.invalidateQueries({ queryKey: ["admin-auth"] });
  };
  /** Any admin error: session problems send us back to the PIN gate. */
  const guardError = (e: unknown): string => {
    const message = e instanceof Error ? e.message : "Something went wrong. Try again.";
    if (message.includes("Session locked")) {
      setToken("");
      setNotice("Session locked. Enter your PIN again.");
    }
    return message;
  };
  const touchSession = () => setExpiresAt(Date.now() + SESSION_MS);

  if (!token) {
    return (
      <PinGate
        setupRequired={authState.data?.setupRequired ?? false}
        isOwner={authState.data?.isOwner ?? false}
        lockedUntil={authState.data?.lockedUntil ?? null}
        attemptsLeft={authState.data?.attemptsLeft ?? 5}
        loading={authState.isPending}
        notice={notice}
        onSession={onSession}
        refreshAuth={() => authState.refetch()}
      />
    );
  }

  const minsLeft = Math.max(0, Math.floor((expiresAt - now) / 60000));
  const secsLeft = Math.max(0, Math.floor(((expiresAt - now) % 60000) / 1000));

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] lg:grid lg:grid-cols-[260px_1fr]">
      {/* Sidebar (desktop) / top bar (mobile) */}
      <aside className="bg-[var(--accent)] text-[var(--surface)] lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
        <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-safe lg:pt-7">
          <div>
            <p className="text-[22px] font-extrabold leading-none tracking-[-0.04em]">
              atelier<sup className="text-[9px] font-semibold">®</sup>
            </p>
            <p className="mt-1 text-[11px] font-semibold uppercase tracking-[0.16em] opacity-70">Admin · private</p>
          </div>
          <button type="button" onClick={() => lock("Admin locked.")}
            className="min-h-[42px] border border-[rgba(255,253,248,0.35)] px-4 text-sm font-semibold hover:bg-[rgba(255,253,248,0.12)]">
            Lock
          </button>
        </div>
        <AdminNav tab={tab} setTab={setTab} token={token} />
        <div className="hidden px-5 py-5 text-sm opacity-80 lg:mt-auto lg:block">
          <p>Session locks in {minsLeft}:{String(secsLeft).padStart(2, "0")}</p>
          <p className="mt-1 leading-relaxed">Store orders, products and banner all share this backend.</p>
        </div>
      </aside>

      <main className="mx-auto w-full max-w-[1180px] px-4 py-6 pb-16 sm:px-6 lg:px-10 lg:py-10">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 lg:hidden">
          <p className="text-sm text-[var(--dim)]">Session locks in {minsLeft}:{String(secsLeft).padStart(2, "0")}</p>
        </div>
        {tab === "dashboard" && (
          <Dashboard token={token} goTab={setTab} guardError={guardError} touchSession={touchSession} />
        )}
        {tab === "orders" && (
          <Orders token={token} guardError={guardError} touchSession={touchSession} />
        )}
        {tab === "products" && (
          <Products token={token} guardError={guardError} touchSession={touchSession} />
        )}
        {tab === "customers" && (
          <Customers token={token} guardError={guardError} touchSession={touchSession} />
        )}
        {tab === "offers" && (
          <Offers token={token} guardError={guardError} touchSession={touchSession} />
        )}
        {tab === "banner" && (
          <BannerEditor token={token} guardError={guardError} touchSession={touchSession} />
        )}
        {tab === "waitlist" && <Waitlist token={token} guardError={guardError} />}
        {tab === "audit" && <Audit token={token} guardError={guardError} />}
        {tab === "settings" && (
          <Settings token={token} guardError={guardError} touchSession={touchSession} lock={() => lock("Admin locked.")} />
        )}
      </main>
    </div>
  );
}

type SectionProps = {
  token: string;
  guardError: (e: unknown) => string;
  touchSession: () => void;
};

function AdminNav({ tab, setTab, token }: { tab: Tab; setTab: (t: Tab) => void; token: string }) {
  const dashboard = useQuery({
    queryKey: ["admin-dashboard", token],
    queryFn: () => api.getDashboard({ token }),
    refetchInterval: 30000,
  });
  const items: Array<[Tab, string, number?]> = [
    ["dashboard", "Dashboard"],
    ["orders", "Orders", dashboard.data?.newOrders],
    ["products", "Products"],
    ["customers", "Customers"],
    ["offers", "Offers"],
    ["banner", "Banner"],
    ["waitlist", "Waitlist", dashboard.data?.waitlistCount],
    ["audit", "Audit log"],
    ["settings", "Settings"],
  ];
  return (
    <nav aria-label="Admin sections" className="no-scrollbar flex gap-1 overflow-x-auto px-3 pb-4 lg:flex-col lg:overflow-visible lg:px-3 lg:pb-0">
      {items.map(([key, label, badge]) => (
        <button key={key} type="button" aria-current={tab === key ? "page" : undefined}
          onClick={() => setTab(key)}
          className={`flex min-h-[46px] shrink-0 items-center justify-between gap-3 px-4 text-left text-[15px] font-semibold transition lg:w-full ${
            tab === key ? "bg-[var(--surface)] text-[var(--accent)]" : "text-[var(--surface)] hover:bg-[rgba(255,253,248,0.12)]"
          }`}>
          {label}
          {badge != null && badge > 0 && (
            <span className={`grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-xs font-bold ${tab === key ? "bg-[var(--accent)] text-[var(--surface)]" : "bg-[var(--peach)] text-[var(--accent)]"}`}>
              {badge}
            </span>
          )}
        </button>
      ))}
    </nav>
  );
}

function PinGate(props: {
  setupRequired: boolean;
  isOwner: boolean;
  lockedUntil: string | null;
  attemptsLeft: number;
  loading: boolean;
  notice: string;
  onSession: (res: { token: string; expiresAt: string }) => void;
  refreshAuth: () => void;
}) {
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const locked = props.lockedUntil != null && new Date(props.lockedUntil).getTime() > Date.now();
  const lockMins = locked ? Math.max(1, Math.ceil((new Date(props.lockedUntil ?? 0).getTime() - Date.now()) / 60000)) : 0;

  const submit = useMutation({
    mutationFn: async () => {
      if (!/^\d{6,8}$/.test(pin)) throw new Error("PIN must be 6 to 8 digits.");
      if (props.setupRequired) {
        if (pin !== confirm) throw new Error("PINs do not match. Type the same PIN twice.");
        return api.setupPin({ pin });
      }
      return api.login({ pin });
    },
    onSuccess: (res) => { setPin(""); setConfirm(""); props.onSession(res); },
    onError: (e) => {
      setError(e instanceof Error ? e.message : "Could not sign in.");
      setPin("");
      props.refreshAuth();
    },
  });

  return (
    <div className="grid min-h-[100svh] place-items-center bg-[var(--accent)] px-4 py-10 text-[var(--surface)]">
      <div className="anim-layer w-full max-w-[420px]">
        <p className="text-center text-[34px] font-extrabold tracking-[-0.05em]">
          atelier<sup className="text-[11px] font-semibold">®</sup>
        </p>
        <p className="mt-1 text-center text-[11px] font-semibold uppercase tracking-[0.18em] opacity-70">
          Admin · private
        </p>
        <form
          className="mt-8 bg-[var(--surface)] p-6 text-[var(--text)] sm:p-8"
          onSubmit={(e) => { e.preventDefault(); setError(""); submit.mutate(); }}
        >
          <h1 className="text-2xl font-semibold">
            {props.loading ? "Checking…" : props.setupRequired ? "Create your admin PIN" : "Enter your PIN"}
          </h1>
          <p className="mt-2 leading-relaxed text-[var(--dim)]">
            {props.setupRequired
              ? "First open: choose a 6–8 digit PIN. It is hashed on the server — there is no default password and nothing is stored in this browser."
              : "Orders, products, offers and the homepage banner live behind this gate. The session locks after 30 minutes."}
          </p>
          {props.notice && <p role="status" className="mt-4 bg-[var(--sand)] px-4 py-3 text-sm font-medium">{props.notice}</p>}
          {locked && (
            <p role="alert" className="mt-4 bg-[#f7e3d3] px-4 py-3 text-sm font-semibold text-[#7a3a14]">
              Too many failed attempts. Admin locked — try again in {lockMins} minute{lockMins === 1 ? "" : "s"}.
            </p>
          )}
          {props.setupRequired && !props.isOwner && !props.loading && (
            <p role="alert" className="mt-4 bg-[#f7e3d3] px-4 py-3 text-sm font-semibold text-[#7a3a14]">
              Only the store owner can create the admin PIN. Open this admin from the owner account.
            </p>
          )}
          <div className="mt-6 space-y-4">
            <div>
              <label htmlFor="admin-pin" className="mb-1.5 block text-sm font-semibold">
                {props.setupRequired ? "New PIN (6–8 digits)" : "PIN"}
              </label>
              <input id="admin-pin" aria-label="Admin PIN" type="password" inputMode="numeric" autoComplete="off"
                placeholder="••••••" value={pin} disabled={locked}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
                className="adm-input text-center text-2xl tracking-[0.4em]" />
            </div>
            {props.setupRequired && (
              <div>
                <label htmlFor="admin-pin-confirm" className="mb-1.5 block text-sm font-semibold">Repeat PIN</label>
                <input id="admin-pin-confirm" aria-label="Repeat admin PIN" type="password" inputMode="numeric" autoComplete="off"
                  placeholder="••••••" value={confirm}
                  onChange={(e) => setConfirm(e.target.value.replace(/\D/g, "").slice(0, 8))}
                  className="adm-input text-center text-2xl tracking-[0.4em]" />
              </div>
            )}
          </div>
          {error && <p role="alert" className="mt-4 text-sm font-semibold text-[#b3261e]">{error}</p>}
          {!props.setupRequired && !locked && props.attemptsLeft < 5 && (
            <p className="mt-3 text-sm text-[var(--dim)]">{props.attemptsLeft} attempt{props.attemptsLeft === 1 ? "" : "s"} left before a 5-minute lockout.</p>
          )}
          <button type="submit" className="btn btn-dark mt-6 w-full"
            disabled={submit.isPending || locked || props.loading || (props.setupRequired && !props.isOwner)}>
            {submit.isPending ? "Checking…" : props.setupRequired ? "Create PIN and open admin" : "Open admin"}
          </button>
        </form>
        <p className="mt-5 text-center text-sm opacity-70">
          Customers never see this page — it is not linked anywhere in the store.
        </p>
        <p className="mt-3 text-center">
          <a href="#/" className="inline-block min-h-[44px] px-4 py-2.5 text-sm font-semibold underline underline-offset-4">
            Back to store
          </a>
        </p>
      </div>
    </div>
  );
}

function SectionTitle({ title, sub, action }: { title: string; sub?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[32px] font-semibold leading-none sm:text-[40px]">{title}</h1>
        {sub && <p className="mt-2 text-[var(--dim)]">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

function ErrorBox({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div className="border border-[var(--border)] bg-[var(--surface)] p-6 text-center">
      <p role="alert" className="font-semibold">{message}</p>
      {retry && <button type="button" className="btn btn-dark btn-sm mt-4" onClick={retry}>Try again</button>}
    </div>
  );
}

function Dashboard({ token, goTab, guardError, touchSession }: SectionProps & { goTab: (t: Tab) => void }) {
  const query = useQuery({
    queryKey: ["admin-dashboard", token],
    queryFn: () => api.getDashboard({ token }),
    refetchInterval: 30000,
  });
  if (query.isPending) return <p className="py-16 text-center text-[var(--dim)]">Loading dashboard…</p>;
  if (query.isError || !query.data) return <ErrorBox message={guardError(query.error)} retry={() => query.refetch()} />;
  const d = query.data;
  const maxDay = Math.max(1, ...d.last7Days.map((x) => x.totalCents));
  const stats: Array<[string, string, string]> = [
    ["Revenue (orders)", eur(d.revenueCents), "All non-cancelled orders"],
    ["Orders", String(d.ordersCount), `${d.newOrders} new · ${d.pendingPayment} pending payment`],
    ["Customers", String(d.customersCount), "Created from store orders"],
    ["Live products", String(d.productsCount), `${d.waitlistCount} waitlist signups`],
  ];
  return (
    <div>
      <SectionTitle
        title="Dashboard"
        sub="Store orders land here the moment a customer checks out."
        action={<button type="button" className="btn btn-ghost btn-sm" onClick={() => { touchSession(); query.refetch(); }}>Refresh</button>}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map(([label, value, sub]) => (
          <div key={label} className="border border-[var(--border)] bg-[var(--surface)] p-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--dim)]">{label}</p>
            <p className="mt-2 text-[30px] font-semibold leading-none">{value}</p>
            <p className="mt-1.5 text-sm text-[var(--dim)]">{sub}</p>
          </div>
        ))}
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <section className="border border-[var(--border)] bg-[var(--surface)] p-5" aria-label="Last 7 days">
          <h2 className="font-semibold">Last 7 days</h2>
          <div className="mt-5 flex h-36 items-end gap-2">
            {d.last7Days.map((day, i) => (
              <div key={i} className="flex flex-1 flex-col items-center gap-2">
                <span className="text-xs font-medium text-[var(--dim)]">{day.totalCents ? eur(day.totalCents) : ""}</span>
                <div className="w-full bg-[var(--peach)] transition-all duration-500"
                  style={{ height: `${Math.max(4, (day.totalCents / maxDay) * 96)}px` }}
                  role="img" aria-label={`${day.label}: ${eur(day.totalCents)} from ${day.orders} orders`} />
                <span className="text-xs font-semibold">{day.label}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="border border-[var(--border)] bg-[var(--surface)] p-5" aria-label="Low stock">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Low stock</h2>
            <button type="button" className="text-sm font-semibold underline underline-offset-4" onClick={() => goTab("products")}>
              Manage products
            </button>
          </div>
          {d.lowStock.length === 0 ? (
            <p className="mt-4 text-[var(--dim)]">Nothing at or below {d.settings.lowStockThreshold} pieces. The rail is healthy.</p>
          ) : (
            <ul className="mt-3 divide-y divide-[var(--border)]">
              {d.lowStock.map((p) => (
                <li key={p.id} className="flex items-center gap-3 py-2.5">
                  <span className="h-12 w-9 shrink-0 overflow-hidden bg-[var(--sand)]">
                    <img src={img(p.imageKey)} alt="" className="h-full w-full object-cover" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{p.name}</span>
                    <span className="block text-sm text-[var(--dim)]">{p.category} · {eur(p.priceCents)}</span>
                  </span>
                  <span className={`px-2.5 py-1 text-sm font-bold ${p.stock === 0 ? "bg-[var(--accent)] text-[var(--surface)]" : "bg-[#f7e3d3] text-[#7a3a14]"}`}>
                    {p.stock === 0 ? "Sold out" : `${p.stock} left`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="mt-5 border border-[var(--border)] bg-[var(--surface)] p-5" aria-label="Recent orders">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Recent orders</h2>
          <button type="button" className="text-sm font-semibold underline underline-offset-4" onClick={() => goTab("orders")}>
            All orders
          </button>
        </div>
        {d.recentOrders.length === 0 ? (
          <p className="mt-4 leading-relaxed text-[var(--dim)]">
            No orders yet. Place a test order in the store checkout and it appears here instantly, marked pending payment.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-[var(--border)]">
            {d.recentOrders.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
                <span className="font-semibold">{o.number}</span>
                <span className="text-[var(--dim)]">{o.customerName} · {o.city}</span>
                <span className="ml-auto font-semibold">{eur(o.totalCents)}</span>
                <OrderBadges order={o} />
                <span className="w-full text-sm text-[var(--dim)] sm:w-auto">{when(o.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function OrderBadges({ order }: { order: Order }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      <span className={`px-2.5 py-1 text-xs font-bold uppercase tracking-wide ${
        order.status === "new" ? "bg-[var(--sage-tint)] text-[#3d4a2f]"
        : order.status === "cancelled" ? "bg-[var(--sand)] text-[var(--dim)]"
        : "bg-[var(--sand)] text-[var(--accent)]"
      }`}>
        {statusLabel(order.status)}
      </span>
      <span className={`px-2.5 py-1 text-xs font-bold uppercase tracking-wide ${
        order.paymentStatus === "paid" ? "bg-[var(--sage-tint)] text-[#3d4a2f]"
        : order.paymentStatus === "pending_payment" ? "bg-[#f7e3d3] text-[#7a3a14]"
        : "bg-[var(--sand)] text-[var(--dim)]"
      }`}>
        {statusLabel(order.paymentStatus)}
      </span>
    </span>
  );
}

function Orders({ token, guardError, touchSession }: SectionProps) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<(typeof ORDER_STATUSES)[number] | "all">("all");
  const [openId, setOpenId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const query = useQuery({
    queryKey: ["admin-orders", token, filter],
    queryFn: () => api.listOrders({ token, status: filter }),
    refetchInterval: 20000,
  });
  const update = useMutation({
    mutationFn: (args: { id: number; status?: (typeof ORDER_STATUSES)[number]; paymentStatus?: (typeof PAYMENT_STATUSES)[number] }) =>
      api.updateOrderStatus({ token, ...args }),
    onSuccess: () => {
      touchSession();
      setError("");
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
      queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["admin-audit"] });
    },
    onError: (e) => setError(guardError(e)),
  });
  return (
    <div>
      <SectionTitle
        title="Orders"
        sub="Every store checkout saves here instantly, as pending payment until you mark it paid."
        action={<button type="button" className="btn btn-ghost btn-sm" onClick={() => { touchSession(); query.refetch(); }}>Refresh</button>}
      />
      <div className="no-scrollbar -mx-4 mb-5 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0" role="tablist" aria-label="Order status filter">
        {(["all", ...ORDER_STATUSES] as const).map((s) => (
          <button key={s} type="button" role="tab" aria-selected={filter === s} onClick={() => setFilter(s)}
            className={`min-h-[42px] whitespace-nowrap border px-4 text-sm font-semibold ${filter === s ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]" : "border-[var(--border)] bg-[var(--surface)]"}`}>
            {s === "all" ? "All orders" : statusLabel(s)}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="mb-4 bg-[#f7e3d3] px-4 py-3 text-sm font-semibold text-[#7a3a14]">{error}</p>}
      {query.isPending ? (
        <p className="py-16 text-center text-[var(--dim)]">Loading orders…</p>
      ) : query.isError || !query.data ? (
        <ErrorBox message={guardError(query.error)} retry={() => query.refetch()} />
      ) : query.data.orders.length === 0 ? (
        <div className="border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
          <h2 className="text-xl font-semibold">No {filter === "all" ? "" : `${filter} `}orders yet</h2>
          <p className="mx-auto mt-2 max-w-[48ch] text-[var(--dim)]">
            When a customer checks out in the store, the order appears here with their details, items and total.
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {query.data.orders.map((o) => (
            <li key={o.id} className="border border-[var(--border)] bg-[var(--surface)]">
              <button type="button" aria-expanded={openId === o.id}
                onClick={() => setOpenId(openId === o.id ? null : o.id)}
                className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4 text-left">
                <span className="font-bold">{o.number}</span>
                <span className="min-w-0">
                  <span className="block truncate font-medium">{o.customerName}</span>
                  <span className="block truncate text-sm text-[var(--dim)]">{o.customerEmail} · {o.city}, {o.country}</span>
                </span>
                <span className="ml-auto text-lg font-semibold">{eur(o.totalCents)}</span>
                <OrderBadges order={o} />
                <span className="text-sm text-[var(--dim)]">{when(o.createdAt)}</span>
                <span aria-hidden="true" className="text-[var(--dim)]">{openId === o.id ? "−" : "+"}</span>
              </button>
              {openId === o.id && (
                <div className="anim-layer grid gap-6 border-t border-[var(--border)] px-5 py-5 lg:grid-cols-2">
                  <div>
                    <h3 className="font-semibold">Items</h3>
                    <ul className="mt-3 space-y-3">
                      {o.items.map((item, i) => (
                        <li key={i} className="flex items-center gap-3">
                          <span className="h-16 w-12 shrink-0 overflow-hidden bg-[var(--sand)]">
                            <img src={img(item.imageKey)} alt="" className="h-full w-full object-cover" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-semibold">{item.name}</span>
                            <span className="block text-sm text-[var(--dim)]">
                              {item.color ? `${item.color} · ` : ""}Size {item.size} × {item.qty}
                            </span>
                          </span>
                          <span className="font-semibold">{eur(item.priceCents * item.qty)}</span>
                        </li>
                      ))}
                    </ul>
                    <dl className="mt-4 space-y-1.5 border-t border-[var(--border)] pt-3 text-[15px]">
                      <div className="flex justify-between"><dt className="text-[var(--dim)]">Subtotal</dt><dd>{eur(o.subtotalCents)}</dd></div>
                      {o.discountCents > 0 && (
                        <div className="flex justify-between text-[var(--sage)]">
                          <dt>Saving{o.offerCode ? ` (${o.offerCode})` : ""}</dt><dd>−{eur(o.discountCents)}</dd>
                        </div>
                      )}
                      <div className="flex justify-between"><dt className="text-[var(--dim)]">Shipping</dt><dd>{o.shippingCents === 0 ? "Free" : eur(o.shippingCents)}</dd></div>
                      <div className="flex justify-between text-lg font-semibold"><dt>Total</dt><dd>{eur(o.totalCents)}</dd></div>
                      <p className="pt-1 text-sm text-[var(--dim)]">
                        {o.paymentLabel} · shown in {o.currency} at checkout, recorded in EUR.
                      </p>
                    </dl>
                  </div>
                  <div>
                    <h3 className="font-semibold">Customer</h3>
                    <address className="mt-3 leading-relaxed text-[var(--dim)] not-italic">
                      {o.customerName}<br />
                      {o.address}<br />
                      {o.city} {o.postalCode}<br />
                      {o.country}<br />
                      {o.customerEmail}{o.phone ? <><br />{o.phone}</> : null}
                    </address>
                    <div className="mt-5 grid gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor={`order-status-${o.id}`} className="mb-1.5 block text-sm font-semibold">Fulfilment status</label>
                        <select id={`order-status-${o.id}`} aria-label={`Fulfilment status for ${o.number}`}
                          className="adm-input" value={o.status} disabled={update.isPending}
                          onChange={(e) => update.mutate({ id: o.id, status: e.target.value as (typeof ORDER_STATUSES)[number] })}>
                          {ORDER_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
                        </select>
                      </div>
                      <div>
                        <label htmlFor={`order-payment-${o.id}`} className="mb-1.5 block text-sm font-semibold">Payment status</label>
                        <select id={`order-payment-${o.id}`} aria-label={`Payment status for ${o.number}`}
                          className="adm-input" value={o.paymentStatus} disabled={update.isPending}
                          onChange={(e) => update.mutate({ id: o.id, paymentStatus: e.target.value as (typeof PAYMENT_STATUSES)[number] })}>
                          {PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
                        </select>
                      </div>
                    </div>
                    <p className="mt-3 text-sm text-[var(--dim)]">
                      Mark paid only when money actually arrives — preview checkout never charges the customer.
                    </p>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Products({ token, guardError, touchSession }: SectionProps) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [savedMsg, setSavedMsg] = useState("");
  const query = useQuery({
    queryKey: ["admin-products", token],
    queryFn: () => api.listProducts({ token }),
  });
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-products"] });
    queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
    queryClient.invalidateQueries({ queryKey: ["storefront"] });
    queryClient.invalidateQueries({ queryKey: ["admin-audit"] });
  };
  const adjust = useMutation({
    mutationFn: (args: { id: number; delta: number }) => api.adjustStock({ token, ...args }),
    onSuccess: () => { touchSession(); setError(""); invalidate(); },
    onError: (e) => setError(guardError(e)),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteProduct({ token, id }),
    onSuccess: () => { touchSession(); setConfirmDelete(null); setSavedMsg("Product deleted. The store no longer shows it. Past orders keep their snapshot."); invalidate(); },
    onError: (e) => setError(guardError(e)),
  });
  const list = useMemo(() => {
    const all = query.data?.products ?? [];
    const q = search.trim().toLowerCase();
    return q ? all.filter((p) => [p.name, p.category, p.sku].join(" ").toLowerCase().includes(q)) : all;
  }, [query.data, search]);

  return (
    <div>
      <SectionTitle
        title="Products"
        sub="Price, stock and status edits appear in the store immediately."
        action={<button type="button" className="btn btn-dark btn-sm" onClick={() => { setEditing("new"); setSavedMsg(""); }}>Add product</button>}
      />
      <input aria-label="Search products" placeholder="Search name, category or SKU…"
        value={search} onChange={(e) => setSearch(e.target.value)} className="adm-input mb-5 max-w-[420px]" />
      {error && <p role="alert" className="mb-4 bg-[#f7e3d3] px-4 py-3 text-sm font-semibold text-[#7a3a14]">{error}</p>}
      {savedMsg && <p role="status" className="mb-4 bg-[var(--sage-tint)] px-4 py-3 text-sm font-semibold text-[#3d4a2f]">{savedMsg}</p>}
      {editing && (
        <ProductForm
          key={editing === "new" ? "new" : editing.id}
          token={token}
          product={editing === "new" ? null : editing}
          guardError={guardError}
          onDone={(msg) => { touchSession(); setEditing(null); setSavedMsg(msg); invalidate(); }}
          onCancel={() => setEditing(null)}
        />
      )}
      {query.isPending ? (
        <p className="py-16 text-center text-[var(--dim)]">Loading products…</p>
      ) : query.isError || !query.data ? (
        <ErrorBox message={guardError(query.error)} retry={() => query.refetch()} />
      ) : list.length === 0 ? (
        <p className="border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-[var(--dim)]">
          No products match “{search}”.
        </p>
      ) : (
        <ul className="space-y-3">
          {list.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5">
              <span className="h-[72px] w-[54px] shrink-0 overflow-hidden bg-[var(--sand)]">
                {img(p.imageKey)
                  ? <img src={img(p.imageKey)} alt="" className="h-full w-full object-cover" />
                  : <span className="grid h-full place-items-center px-1 text-center text-[10px] text-[var(--dim)]">No photo</span>}
              </span>
              <span className="min-w-[160px] flex-1">
                <span className="block font-semibold leading-snug">{p.name}</span>
                <span className="block text-sm text-[var(--dim)]">
                  {p.category} · {p.sku} · {p.status}{p.badge ? ` · ${p.badge}` : ""}
                </span>
                <span className="block text-sm text-[var(--dim)]">
                  Sizes {p.sizes.join(", ")}{p.soldOut.length ? ` · sold out: ${p.soldOut.join(", ")}` : ""}
                </span>
              </span>
              <span className="text-right">
                <span className="block text-lg font-semibold">{eur(p.priceCents)}</span>
                {p.compareAtCents != null && (
                  <span className="block text-sm text-[var(--dim)] line-through">{eur(p.compareAtCents)}</span>
                )}
              </span>
              <span className="flex items-center gap-1" aria-label={`Stock for ${p.name}: ${p.stock}`}>
                <button type="button" aria-label={`Decrease stock of ${p.name}`} disabled={adjust.isPending}
                  onClick={() => adjust.mutate({ id: p.id, delta: -1 })}
                  className="grid h-10 w-10 place-items-center border border-[var(--border)] text-lg font-semibold hover:border-[var(--accent)]">−</button>
                <span className={`w-14 text-center text-sm font-bold ${p.stock <= 5 ? "text-[#9a4a1f]" : ""}`}>
                  {p.stock} in stock
                </span>
                <button type="button" aria-label={`Increase stock of ${p.name}`} disabled={adjust.isPending}
                  onClick={() => adjust.mutate({ id: p.id, delta: 1 })}
                  className="grid h-10 w-10 place-items-center border border-[var(--border)] text-lg font-semibold hover:border-[var(--accent)]">+</button>
              </span>
              <span className="flex gap-2">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setEditing(p); setSavedMsg(""); window.scrollTo(0, 0); }}>
                  Edit
                </button>
                {confirmDelete === p.id ? (
                  <button type="button" className="btn btn-dark btn-sm" disabled={remove.isPending}
                    onClick={() => remove.mutate(p.id)}>
                    Confirm delete
                  </button>
                ) : (
                  <button type="button" aria-label={`Delete ${p.name}`}
                    className="btn btn-ghost btn-sm !border-[#d8a48f] text-[#9a4a1f]"
                    onClick={() => setConfirmDelete(p.id)}>
                    Delete
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ProductForm({ token, product, guardError, onDone, onCancel }: {
  token: string;
  product: Product | null;
  guardError: (e: unknown) => string;
  onDone: (msg: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(product?.name ?? "");
  const [category, setCategory] = useState(product?.category ?? "Hoodies");
  const [badge, setBadge] = useState(product?.badge ?? "");
  const [description, setDescription] = useState(product?.description ?? "");
  const [price, setPrice] = useState(product ? String(product.priceCents / 100) : "");
  const [compareAt, setCompareAt] = useState(product?.compareAtCents != null ? String(product.compareAtCents / 100) : "");
  const [stock, setStock] = useState(product ? String(product.stock) : "10");
  const [status, setStatus] = useState<Product["status"]>(product?.status ?? "active");
  const [imageKey, setImageKey] = useState(product?.imageKey ?? "hoodie1");
  const [imageKey2, setImageKey2] = useState(product?.imageKey2 ?? "hoodie2");
  const [sizesText, setSizesText] = useState((product?.sizes ?? ["XS", "S", "M", "L", "XL"]).join(", "));
  const [soldOut, setSoldOut] = useState<string[]>(product?.soldOut ?? []);
  const [colorsText, setColorsText] = useState((product?.colors ?? ["#d8c3ab"]).join(", "));
  const [colorNamesText, setColorNamesText] = useState((product?.colorNames ?? ["Dune"]).join(", "));
  const [women, setWomen] = useState(product?.women ?? false);
  const [error, setError] = useState("");
  const sizes = sizesText.split(",").map((s) => s.trim()).filter(Boolean);

  const save = useMutation({
    mutationFn: () => {
      const priceCents = Math.round(Number(price) * 100);
      if (!name.trim()) throw new Error("Product name is required.");
      if (!Number.isFinite(priceCents) || priceCents < 0) throw new Error("Enter a valid price in euros.");
      if (sizes.length === 0) throw new Error("Add at least one size (or One size).");
      return api.saveProduct({
        token,
        id: product?.id ?? null,
        name: name.trim(),
        category: category.trim() || "Hoodies",
        badge: badge.trim() || null,
        description: description.trim(),
        priceCents,
        compareAtCents: compareAt.trim() ? Math.round(Number(compareAt) * 100) : null,
        stock: Math.max(0, Math.round(Number(stock) || 0)),
        status,
        imageKey,
        imageKey2,
        colors: colorsText.split(",").map((s) => s.trim()).filter(Boolean),
        colorNames: colorNamesText.split(",").map((s) => s.trim()).filter(Boolean),
        sizes,
        soldOut: soldOut.filter((s) => sizes.includes(s)),
        women,
      });
    },
    onSuccess: ({ product: saved }) =>
      onDone(`${saved.name} saved at ${eur(saved.priceCents)} with ${saved.stock} in stock — the store shows it now.`),
    onError: (e) => setError(guardError(e)),
  });

  const field = (label: string, node: React.ReactNode) => (
    <div>
      <span className="mb-1.5 block text-sm font-semibold">{label}</span>
      {node}
    </div>
  );

  return (
    <form className="anim-layer mb-6 border border-[var(--accent)] bg-[var(--surface)] p-5 sm:p-6"
      onSubmit={(e) => { e.preventDefault(); setError(""); save.mutate(); }}>
      <h2 className="text-xl font-semibold">{product ? `Edit ${product.name}` : "Add product"}</h2>
      <p className="mt-1 text-sm text-[var(--dim)]">Saving updates the customer store immediately — no separate publish step.</p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {field("Name", <input aria-label="Product name" value={name} onChange={(e) => setName(e.target.value)} className="adm-input" placeholder="Dune Hoodie" />)}
        {field("Category", (
          <select aria-label="Product category" value={category} onChange={(e) => setCategory(e.target.value)} className="adm-input">
            {["Hoodies", "Knitwear", "Outerwear", "T-Shirts", "Trousers", "Accessories", "Women"].map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        ))}
        {field("Badge (optional)", <input aria-label="Product badge" value={badge} onChange={(e) => setBadge(e.target.value)} className="adm-input" placeholder="New in / Sale / blank" />)}
        {field("Price (€)", <input aria-label="Price in euros" type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className="adm-input" placeholder="89" />)}
        {field("Compare-at price (€, optional)", <input aria-label="Compare-at price in euros" type="number" min={0} step="0.01" value={compareAt} onChange={(e) => setCompareAt(e.target.value)} className="adm-input" placeholder="120" />)}
        {field("Stock", <input aria-label="Stock" type="number" min={0} step="1" value={stock} onChange={(e) => setStock(e.target.value)} className="adm-input" />)}
        {field("Status", (
          <select aria-label="Product status" value={status} onChange={(e) => setStatus(e.target.value as Product["status"])} className="adm-input">
            <option value="active">Active — visible in store</option>
            <option value="draft">Draft — hidden</option>
            <option value="archived">Archived — hidden</option>
          </select>
        ))}
        {field("Main photo", (
          <select aria-label="Main photo" value={imageKey} onChange={(e) => setImageKey(e.target.value)} className="adm-input">
            <option value="">No photo</option>
            {IMAGE_KEYS.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        ))}
        {field("Second photo", (
          <select aria-label="Second photo" value={imageKey2} onChange={(e) => setImageKey2(e.target.value)} className="adm-input">
            <option value="">No photo</option>
            {IMAGE_KEYS.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        ))}
        {field("Sizes (comma separated)", <input aria-label="Sizes" value={sizesText} onChange={(e) => setSizesText(e.target.value)} className="adm-input" placeholder="XS, S, M, L, XL" />)}
        {field("Colour hexes (comma separated)", <input aria-label="Colour hexes" value={colorsText} onChange={(e) => setColorsText(e.target.value)} className="adm-input" placeholder="#d8c3ab, #222222" />)}
        {field("Colour names (comma separated)", <input aria-label="Colour names" value={colorNamesText} onChange={(e) => setColorNamesText(e.target.value)} className="adm-input" placeholder="Dune, Black" />)}
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_240px]">
        {field("Description", <textarea aria-label="Product description" value={description} onChange={(e) => setDescription(e.target.value)} className="adm-input" placeholder="Heavyweight brushed fleece…" />)}
        <div className="flex gap-3">
          {imageKey && img(imageKey) && <img src={img(imageKey)} alt="Main photo preview" className="h-28 w-[84px] object-cover" />}
          {imageKey2 && img(imageKey2) && <img src={img(imageKey2)} alt="Second photo preview" className="h-28 w-[84px] object-cover" />}
        </div>
      </div>
      <fieldset className="mt-4">
        <legend className="text-sm font-semibold">Sold-out sizes</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {sizes.map((s) => (
            <button key={s} type="button" aria-pressed={soldOut.includes(s)}
              aria-label={`Mark size ${s} sold out`}
              onClick={() => setSoldOut((list) => list.includes(s) ? list.filter((x) => x !== s) : [...list, s])}
              className={`min-h-[42px] min-w-[52px] border px-3 text-sm font-semibold ${soldOut.includes(s) ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)] line-through" : "border-[var(--border)]"}`}>
              {s}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="mt-4 flex min-h-[44px] cursor-pointer items-center gap-3 font-medium">
        <input type="checkbox" checked={women} onChange={(e) => setWomen(e.target.checked)} className="h-5 w-5 accent-[#3b2a20]" />
        Show in Women's Exclusive
      </label>
      {error && <p role="alert" className="mt-3 text-sm font-semibold text-[#b3261e]">{error}</p>}
      <div className="mt-5 flex flex-wrap gap-3">
        <button type="submit" className="btn btn-dark btn-sm" disabled={save.isPending}>
          {save.isPending ? "Saving…" : product ? "Save product" : "Add product to store"}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function Customers({ token, guardError, touchSession }: SectionProps) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Customer | "new" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const query = useQuery({
    queryKey: ["admin-customers", token],
    queryFn: () => api.listCustomers({ token }),
  });
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-customers"] });
    queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
    queryClient.invalidateQueries({ queryKey: ["admin-audit"] });
  };
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteCustomer({ token, id }),
    onSuccess: () => { touchSession(); setConfirmDelete(null); setMsg("Customer deleted. Their orders remain in Orders."); invalidate(); },
    onError: (e) => setError(guardError(e)),
  });
  return (
    <div>
      <SectionTitle
        title="Customers"
        sub="Created automatically from store orders; add notes or records by hand."
        action={<button type="button" className="btn btn-dark btn-sm" onClick={() => setEditing("new")}>Add customer</button>}
      />
      {error && <p role="alert" className="mb-4 bg-[#f7e3d3] px-4 py-3 text-sm font-semibold text-[#7a3a14]">{error}</p>}
      {msg && <p role="status" className="mb-4 bg-[var(--sage-tint)] px-4 py-3 text-sm font-semibold text-[#3d4a2f]">{msg}</p>}
      {editing && (
        <CustomerForm
          key={editing === "new" ? "new" : editing.id}
          token={token}
          customer={editing === "new" ? null : editing}
          guardError={guardError}
          onDone={() => { touchSession(); setEditing(null); setMsg("Customer saved."); invalidate(); }}
          onCancel={() => setEditing(null)}
        />
      )}
      {query.isPending ? (
        <p className="py-16 text-center text-[var(--dim)]">Loading customers…</p>
      ) : query.isError || !query.data ? (
        <ErrorBox message={guardError(query.error)} retry={() => query.refetch()} />
      ) : query.data.customers.length === 0 ? (
        <p className="border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-[var(--dim)]">
          No customers yet — the first store order creates one automatically.
        </p>
      ) : (
        <ul className="space-y-3">
          {query.data.customers.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 border border-[var(--border)] bg-[var(--surface)] px-5 py-4">
              <span className="min-w-[200px] flex-1">
                <span className="block font-semibold">{c.name}</span>
                <span className="block text-sm text-[var(--dim)]">
                  {c.email}{c.city ? ` · ${c.city}` : ""}{c.country ? `, ${c.country}` : ""}{c.phone ? ` · ${c.phone}` : ""}
                </span>
                {c.note && <span className="mt-1 block text-sm italic text-[var(--dim)]">“{c.note}”</span>}
              </span>
              <span className="text-right">
                <span className="block font-semibold">{c.ordersCount} order{c.ordersCount === 1 ? "" : "s"} · {eur(c.spentCents)}</span>
                <span className="block text-sm text-[var(--dim)]">
                  {c.lastOrderAt ? `Last order ${when(c.lastOrderAt)}` : "No orders yet"}
                </span>
              </span>
              <span className="flex gap-2">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setEditing(c); window.scrollTo(0, 0); }}>Edit</button>
                {confirmDelete === c.id ? (
                  <button type="button" className="btn btn-dark btn-sm" disabled={remove.isPending} onClick={() => remove.mutate(c.id)}>
                    Confirm delete
                  </button>
                ) : (
                  <button type="button" aria-label={`Delete customer ${c.name}`} className="btn btn-ghost btn-sm !border-[#d8a48f] text-[#9a4a1f]"
                    onClick={() => setConfirmDelete(c.id)}>
                    Delete
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CustomerForm({ token, customer, guardError, onDone, onCancel }: {
  token: string;
  customer: Customer | null;
  guardError: (e: unknown) => string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(customer?.name ?? "");
  const [email, setEmail] = useState(customer?.email ?? "");
  const [phone, setPhone] = useState(customer?.phone ?? "");
  const [city, setCity] = useState(customer?.city ?? "");
  const [country, setCountry] = useState(customer?.country ?? "");
  const [note, setNote] = useState(customer?.note ?? "");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => api.saveCustomer({
      token, id: customer?.id ?? null, name: name.trim(), email: email.trim(),
      phone: phone.trim(), city: city.trim(), country: country.trim(), note: note.trim(),
    }),
    onSuccess: onDone,
    onError: (e) => setError(guardError(e)),
  });
  return (
    <form className="anim-layer mb-6 border border-[var(--accent)] bg-[var(--surface)] p-5 sm:p-6"
      onSubmit={(e) => { e.preventDefault(); setError(""); save.mutate(); }}>
      <h2 className="text-xl font-semibold">{customer ? `Edit ${customer.name}` : "Add customer"}</h2>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        {([
          ["Name", name, setName, "Customer name"],
          ["Email", email, setEmail, "Customer email"],
          ["Phone", phone, setPhone, "Customer phone"],
          ["City", city, setCity, "Customer city"],
          ["Country", country, setCountry, "Customer country"],
        ] as const).map(([label, value, setter, aria]) => (
          <div key={label}>
            <label className="mb-1.5 block text-sm font-semibold" htmlFor={`cust-${label}`}>{label}</label>
            <input id={`cust-${label}`} aria-label={aria} value={value}
              type={label === "Email" ? "email" : "text"}
              onChange={(e) => setter(e.target.value)} className="adm-input" />
          </div>
        ))}
        <div className="sm:col-span-2">
          <label className="mb-1.5 block text-sm font-semibold" htmlFor="cust-note">Note</label>
          <textarea id="cust-note" aria-label="Customer note" value={note}
            onChange={(e) => setNote(e.target.value)} className="adm-input" placeholder="Prefers size M, VIP, wholesale…" />
        </div>
      </div>
      {error && <p role="alert" className="mt-3 text-sm font-semibold text-[#b3261e]">{error}</p>}
      <div className="mt-5 flex gap-3">
        <button type="submit" className="btn btn-dark btn-sm" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save customer"}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function Offers({ token, guardError, touchSession }: SectionProps) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Offer | "new" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const query = useQuery({
    queryKey: ["admin-offers", token],
    queryFn: () => api.listOffers({ token }),
  });
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-offers"] });
    queryClient.invalidateQueries({ queryKey: ["storefront"] });
    queryClient.invalidateQueries({ queryKey: ["admin-audit"] });
  };
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteOffer({ token, id }),
    onSuccess: () => { touchSession(); setConfirmDelete(null); setMsg("Offer deleted — the code no longer works at checkout."); invalidate(); },
    onError: (e) => setError(guardError(e)),
  });
  const toggle = useMutation({
    mutationFn: (offer: Offer) => api.saveOffer({
      token, id: offer.id, code: offer.code, kind: offer.kind, value: offer.value,
      minSpendCents: offer.minSpendCents, active: !offer.active,
      startsOn: offer.startsOn, endsOn: offer.endsOn,
    }),
    onSuccess: ({ offer }) => {
      touchSession();
      setMsg(offer.active ? `${offer.code} is live at checkout.` : `${offer.code} paused.`);
      invalidate();
    },
    onError: (e) => setError(guardError(e)),
  });
  return (
    <div>
      <SectionTitle
        title="Offers"
        sub="Active codes work in the store bag and checkout immediately."
        action={<button type="button" className="btn btn-dark btn-sm" onClick={() => setEditing("new")}>Add offer</button>}
      />
      {error && <p role="alert" className="mb-4 bg-[#f7e3d3] px-4 py-3 text-sm font-semibold text-[#7a3a14]">{error}</p>}
      {msg && <p role="status" className="mb-4 bg-[var(--sage-tint)] px-4 py-3 text-sm font-semibold text-[#3d4a2f]">{msg}</p>}
      {editing && (
        <OfferForm
          key={editing === "new" ? "new" : editing.id}
          token={token}
          offer={editing === "new" ? null : editing}
          guardError={guardError}
          onDone={(m) => { touchSession(); setEditing(null); setMsg(m); invalidate(); }}
          onCancel={() => setEditing(null)}
        />
      )}
      {query.isPending ? (
        <p className="py-16 text-center text-[var(--dim)]">Loading offers…</p>
      ) : query.isError || !query.data ? (
        <ErrorBox message={guardError(query.error)} retry={() => query.refetch()} />
      ) : query.data.offers.length === 0 ? (
        <p className="border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-[var(--dim)]">
          No offers yet. Add a code like SOFT10 for 10% off.
        </p>
      ) : (
        <ul className="space-y-3">
          {query.data.offers.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 border border-[var(--border)] bg-[var(--surface)] px-5 py-4">
              <span className="min-w-[180px] flex-1">
                <span className="block text-lg font-bold tracking-wide">{o.code}</span>
                <span className="block text-sm text-[var(--dim)]">
                  {o.kind === "percent" ? `${o.value}% off` : `${eur(o.value)} off`}
                  {o.minSpendCents > 0 ? ` · min spend ${eur(o.minSpendCents)}` : " · no minimum"}
                  {o.startsOn ? ` · from ${o.startsOn}` : ""}{o.endsOn ? ` · until ${o.endsOn}` : ""}
                </span>
              </span>
              <span className={`px-2.5 py-1 text-xs font-bold uppercase tracking-wide ${o.active ? "bg-[var(--sage-tint)] text-[#3d4a2f]" : "bg-[var(--sand)] text-[var(--dim)]"}`}>
                {o.active ? "Live" : "Paused"}
              </span>
              <span className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-ghost btn-sm" disabled={toggle.isPending} onClick={() => toggle.mutate(o)}>
                  {o.active ? "Pause" : "Activate"}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setEditing(o); window.scrollTo(0, 0); }}>Edit</button>
                {confirmDelete === o.id ? (
                  <button type="button" className="btn btn-dark btn-sm" disabled={remove.isPending} onClick={() => remove.mutate(o.id)}>
                    Confirm delete
                  </button>
                ) : (
                  <button type="button" aria-label={`Delete offer ${o.code}`} className="btn btn-ghost btn-sm !border-[#d8a48f] text-[#9a4a1f]"
                    onClick={() => setConfirmDelete(o.id)}>
                    Delete
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function OfferForm({ token, offer, guardError, onDone, onCancel }: {
  token: string;
  offer: Offer | null;
  guardError: (e: unknown) => string;
  onDone: (msg: string) => void;
  onCancel: () => void;
}) {
  const [code, setCode] = useState(offer?.code ?? "");
  const [kind, setKind] = useState<Offer["kind"]>(offer?.kind ?? "percent");
  const [value, setValue] = useState(offer ? String(offer.kind === "fixed" ? offer.value / 100 : offer.value) : "10");
  const [minSpend, setMinSpend] = useState(offer ? String(offer.minSpendCents / 100) : "0");
  const [active, setActive] = useState(offer?.active ?? true);
  const [startsOn, setStartsOn] = useState(offer?.startsOn ?? "");
  const [endsOn, setEndsOn] = useState(offer?.endsOn ?? "");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => api.saveOffer({
      token,
      id: offer?.id ?? null,
      code: code.trim().toUpperCase(),
      kind,
      value: kind === "fixed" ? Math.round(Number(value) * 100) : Math.round(Number(value)),
      minSpendCents: Math.round((Number(minSpend) || 0) * 100),
      active,
      startsOn,
      endsOn,
    }),
    onSuccess: ({ offer: saved }) => onDone(`${saved.code} saved${saved.active ? " and live at checkout" : " (paused)"}.`),
    onError: (e) => setError(guardError(e)),
  });
  return (
    <form className="anim-layer mb-6 border border-[var(--accent)] bg-[var(--surface)] p-5 sm:p-6"
      onSubmit={(e) => { e.preventDefault(); setError(""); save.mutate(); }}>
      <h2 className="text-xl font-semibold">{offer ? `Edit ${offer.code}` : "Add offer"}</h2>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <label className="mb-1.5 block text-sm font-semibold" htmlFor="offer-code">Code</label>
          <input id="offer-code" aria-label="Offer code" value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())} className="adm-input uppercase" placeholder="SOFT10" />
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-semibold" htmlFor="offer-kind">Type</label>
          <select id="offer-kind" aria-label="Offer type" value={kind}
            onChange={(e) => setKind(e.target.value as Offer["kind"])} className="adm-input">
            <option value="percent">Percent off</option>
            <option value="fixed">Fixed amount off (€)</option>
          </select>
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-semibold" htmlFor="offer-value">
            {kind === "percent" ? "Percent (max 90)" : "Amount (€)"}
          </label>
          <input id="offer-value" aria-label="Offer value" type="number" min={1} step="0.01" value={value}
            onChange={(e) => setValue(e.target.value)} className="adm-input" />
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-semibold" htmlFor="offer-min">Minimum spend (€)</label>
          <input id="offer-min" aria-label="Minimum spend in euros" type="number" min={0} step="0.01" value={minSpend}
            onChange={(e) => setMinSpend(e.target.value)} className="adm-input" />
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-semibold" htmlFor="offer-starts">Starts (optional)</label>
          <input id="offer-starts" aria-label="Offer start date" type="date" value={startsOn}
            onChange={(e) => setStartsOn(e.target.value)} className="adm-input" />
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-semibold" htmlFor="offer-ends">Ends (optional)</label>
          <input id="offer-ends" aria-label="Offer end date" type="date" value={endsOn}
            onChange={(e) => setEndsOn(e.target.value)} className="adm-input" />
        </div>
      </div>
      <label className="mt-4 flex min-h-[44px] cursor-pointer items-center gap-3 font-medium">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-5 w-5 accent-[#3b2a20]" />
        Active at checkout
      </label>
      {error && <p role="alert" className="mt-3 text-sm font-semibold text-[#b3261e]">{error}</p>}
      <div className="mt-5 flex gap-3">
        <button type="submit" className="btn btn-dark btn-sm" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save offer"}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function BannerEditor({ token, guardError, touchSession }: SectionProps) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["admin-banner", token],
    queryFn: () => api.getBannerAndSettings({ token }),
  });
  if (query.isPending) return <p className="py-16 text-center text-[var(--dim)]">Loading banner…</p>;
  if (query.isError || !query.data) return <ErrorBox message={guardError(query.error)} retry={() => query.refetch()} />;
  return (
    <BannerForm
      key={JSON.stringify(query.data.banner)}
      token={token}
      initial={query.data.banner}
      guardError={guardError}
      onSaved={() => {
        touchSession();
        queryClient.invalidateQueries({ queryKey: ["storefront"] });
        queryClient.invalidateQueries({ queryKey: ["admin-banner"] });
        queryClient.invalidateQueries({ queryKey: ["admin-audit"] });
      }}
    />
  );
}

function BannerForm({ token, initial, guardError, onSaved }: {
  token: string;
  initial: ApiResponse<typeof api, "getBannerAndSettings">["banner"];
  guardError: (e: unknown) => string;
  onSaved: () => void;
}) {
  const [announcement, setAnnouncement] = useState(initial.announcement);
  const [headline, setHeadline] = useState(initial.headline);
  const [subheadline, setSubheadline] = useState(initial.subheadline);
  const [ctaLabel, setCtaLabel] = useState(initial.ctaLabel);
  const [secondaryLabel, setSecondaryLabel] = useState(initial.secondaryLabel);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const save = useMutation({
    mutationFn: () => api.saveBanner({
      token, announcement: announcement.trim(), headline: headline.trim(),
      subheadline: subheadline.trim(), ctaLabel: ctaLabel.trim(),
      secondaryLabel: secondaryLabel.trim(),
    }),
    onSuccess: () => { setMsg("Banner saved — the store homepage shows it now."); onSaved(); },
    onError: (e) => setError(guardError(e)),
  });
  return (
    <div>
      <SectionTitle title="Homepage banner" sub="Announcement bar, hero headline and buttons. Saving updates the store instantly." />
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <form className="border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6"
          onSubmit={(e) => { e.preventDefault(); setError(""); setMsg(""); save.mutate(); }}>
          <div className="space-y-4">
            {([
              ["Announcement bar", announcement, setAnnouncement, "Announcement text"],
              ["Hero headline", headline, setHeadline, "Hero headline"],
              ["Main button label", ctaLabel, setCtaLabel, "Main button label"],
              ["Second button label", secondaryLabel, setSecondaryLabel, "Second button label"],
            ] as const).map(([label, value, setter, aria]) => (
              <div key={label}>
                <label className="mb-1.5 block text-sm font-semibold" htmlFor={`banner-${label}`}>{label}</label>
                <input id={`banner-${label}`} aria-label={aria} value={value}
                  onChange={(e) => setter(e.target.value)} className="adm-input" />
              </div>
            ))}
            <div>
              <label className="mb-1.5 block text-sm font-semibold" htmlFor="banner-sub">Hero subheadline</label>
              <textarea id="banner-sub" aria-label="Hero subheadline" value={subheadline}
                onChange={(e) => setSubheadline(e.target.value)} className="adm-input" />
            </div>
          </div>
          {error && <p role="alert" className="mt-3 text-sm font-semibold text-[#b3261e]">{error}</p>}
          {msg && <p role="status" className="mt-3 bg-[var(--sage-tint)] px-4 py-3 text-sm font-semibold text-[#3d4a2f]">{msg}</p>}
          <button type="submit" className="btn btn-dark mt-5" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save banner"}
          </button>
        </form>
        <div aria-label="Banner preview">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--dim)]">Preview</p>
          <div className="overflow-hidden border border-[var(--border)]">
            <div className="flex h-9 items-center justify-center overflow-hidden bg-[var(--peach)] px-4 text-center text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--accent)]">
              {announcement || "Announcement bar"}
            </div>
            <div className="relative">
              <img src={img("group1")} alt="" className="aspect-[4/3] w-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-[rgba(30,20,14,0.5)] to-transparent" />
              <div className="absolute inset-x-0 bottom-6 px-5 text-center text-white">
                <p className="text-[34px] font-semibold leading-[1.02]">{headline || "Headline"}</p>
                {subheadline && <p className="mx-auto mt-2 max-w-[44ch] text-sm opacity-95">{subheadline}</p>}
                <div className="mt-4 flex justify-center gap-2">
                  <span className="rounded-full bg-[var(--surface)] px-5 py-3 text-sm font-semibold text-[var(--text)]">{ctaLabel || "Shop Now"}</span>
                  {secondaryLabel && <span className="rounded-full bg-[var(--surface)] px-5 py-3 text-sm font-semibold text-[var(--text)]">{secondaryLabel}</span>}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Waitlist({ token, guardError }: { token: string; guardError: (e: unknown) => string }) {
  const query = useQuery({
    queryKey: ["admin-waitlist", token],
    queryFn: () => api.listWaitlist({ token }),
  });
  return (
    <div>
      <SectionTitle title="Waitlist" sub="Drop waitlist and newsletter signups from the store, newest first." />
      {query.isPending ? (
        <p className="py-16 text-center text-[var(--dim)]">Loading signups…</p>
      ) : query.isError || !query.data ? (
        <ErrorBox message={guardError(query.error)} retry={() => query.refetch()} />
      ) : query.data.entries.length === 0 ? (
        <p className="border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-[var(--dim)]">
          No signups yet. The drop waitlist and footer newsletter on the store feed this list.
        </p>
      ) : (
        <ul className="divide-y divide-[var(--border)] border border-[var(--border)] bg-[var(--surface)] px-5">
          {query.data.entries.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3.5">
              <span className="font-semibold">{entry.email}</span>
              <span className={`px-2.5 py-1 text-xs font-bold uppercase tracking-wide ${entry.kind === "drop" ? "bg-[var(--peach)] text-[var(--accent)]" : "bg-[var(--sand)] text-[var(--dim)]"}`}>
                {entry.kind === "drop" ? "Drop waitlist" : "Newsletter"}
              </span>
              {entry.editPref && <span className="text-sm text-[var(--dim)]">{entry.editPref} edit</span>}
              <span className="ml-auto text-sm text-[var(--dim)]">{when(entry.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Audit({ token, guardError }: { token: string; guardError: (e: unknown) => string }) {
  const query = useQuery({
    queryKey: ["admin-audit", token],
    queryFn: () => api.listAudit({ token }),
  });
  return (
    <div>
      <SectionTitle title="Audit log" sub="Sign-ins, orders, product, offer and banner changes — newest first." />
      {query.isPending ? (
        <p className="py-16 text-center text-[var(--dim)]">Loading audit log…</p>
      ) : query.isError || !query.data ? (
        <ErrorBox message={guardError(query.error)} retry={() => query.refetch()} />
      ) : query.data.entries.length === 0 ? (
        <p className="border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-[var(--dim)]">Nothing logged yet.</p>
      ) : (
        <ul className="divide-y divide-[var(--border)] border border-[var(--border)] bg-[var(--surface)] px-5">
          {query.data.entries.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 py-3">
              <span className="font-semibold">{entry.action}</span>
              {entry.detail && <span className="text-sm text-[var(--dim)]">{entry.detail}</span>}
              <span className="ml-auto text-sm text-[var(--dim)]">{when(entry.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Settings({ token, guardError, touchSession, lock }: SectionProps & { lock: () => void }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["admin-banner", token],
    queryFn: () => api.getBannerAndSettings({ token }),
  });
  return (
    <div>
      <SectionTitle title="Settings" sub="Store details, shipping thresholds and admin security." />
      {query.isPending ? (
        <p className="py-16 text-center text-[var(--dim)]">Loading settings…</p>
      ) : query.isError || !query.data ? (
        <ErrorBox message={guardError(query.error)} retry={() => query.refetch()} />
      ) : (
        <SettingsForm
          key={JSON.stringify(query.data.settings)}
          token={token}
          initial={query.data.settings}
          guardError={guardError}
          onSaved={() => {
            touchSession();
            queryClient.invalidateQueries({ queryKey: ["storefront"] });
            queryClient.invalidateQueries({ queryKey: ["admin-banner"] });
            queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
          }}
        />
      )}
      <ChangePin token={token} guardError={guardError} touchSession={touchSession} />
      <section className="mt-5 border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6" aria-label="Security">
        <h2 className="text-lg font-semibold">Security</h2>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 leading-relaxed text-[var(--dim)]">
          <li>PIN is salted and hashed on the server; it is never stored in this browser.</li>
          <li>Session token lives in memory only and expires after 30 minutes.</li>
          <li>5 wrong PIN attempts lock admin for 5 minutes; every attempt is audit-logged.</li>
          <li>Checkout is a preview: orders save as pending payment, no card data is collected or stored.</li>
          <li>Before real orders: connect Stripe, put the store on its own domain with HTTPS, and keep this admin unlinked.</li>
        </ul>
        <button type="button" className="btn btn-dark btn-sm mt-5" onClick={lock}>Lock admin now</button>
      </section>
    </div>
  );
}

function SettingsForm({ token, initial, guardError, onSaved }: {
  token: string;
  initial: ApiResponse<typeof api, "getBannerAndSettings">["settings"];
  guardError: (e: unknown) => string;
  onSaved: () => void;
}) {
  const [storeName, setStoreName] = useState(initial.storeName);
  const [contactEmail, setContactEmail] = useState(initial.contactEmail);
  const [lowStock, setLowStock] = useState(String(initial.lowStockThreshold));
  const [freeShipping, setFreeShipping] = useState(String(initial.freeShippingCents / 100));
  const [shipping, setShipping] = useState(String(initial.shippingCents / 100));
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const save = useMutation({
    mutationFn: () => api.saveSettings({
      token,
      storeName: storeName.trim(),
      contactEmail: contactEmail.trim(),
      lowStockThreshold: Math.max(0, Math.round(Number(lowStock) || 0)),
      freeShippingCents: Math.round((Number(freeShipping) || 0) * 100),
      shippingCents: Math.round((Number(shipping) || 0) * 100),
    }),
    onSuccess: () => { setMsg("Settings saved — shipping rules apply in the store now."); onSaved(); },
    onError: (e) => setError(guardError(e)),
  });
  return (
    <form className="border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6"
      onSubmit={(e) => { e.preventDefault(); setError(""); setMsg(""); save.mutate(); }}>
      <h2 className="text-lg font-semibold">Store settings</h2>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        {([
          ["Store name", storeName, setStoreName, "Store name", "text"],
          ["Contact email", contactEmail, setContactEmail, "Contact email", "email"],
          ["Low-stock threshold (pieces)", lowStock, setLowStock, "Low stock threshold", "number"],
          ["Free shipping over (€)", freeShipping, setFreeShipping, "Free shipping threshold in euros", "number"],
          ["Standard shipping (€)", shipping, setShipping, "Standard shipping in euros", "number"],
        ] as const).map(([label, value, setter, aria, type]) => (
          <div key={label}>
            <label className="mb-1.5 block text-sm font-semibold" htmlFor={`setting-${label}`}>{label}</label>
            <input id={`setting-${label}`} aria-label={aria} type={type} value={value}
              min={type === "number" ? 0 : undefined} step={type === "number" ? "0.01" : undefined}
              onChange={(e) => setter(e.target.value)} className="adm-input" />
          </div>
        ))}
      </div>
      {error && <p role="alert" className="mt-3 text-sm font-semibold text-[#b3261e]">{error}</p>}
      {msg && <p role="status" className="mt-3 bg-[var(--sage-tint)] px-4 py-3 text-sm font-semibold text-[#3d4a2f]">{msg}</p>}
      <button type="submit" className="btn btn-dark btn-sm mt-5" disabled={save.isPending}>
        {save.isPending ? "Saving…" : "Save settings"}
      </button>
    </form>
  );
}

function ChangePin({ token, guardError, touchSession }: SectionProps) {
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const change = useMutation({
    mutationFn: () => api.changePin({ token, currentPin, newPin }),
    onSuccess: () => {
      touchSession();
      setCurrentPin("");
      setNewPin("");
      setMsg("PIN changed. Use the new PIN next time you open admin.");
    },
    onError: (e) => setError(guardError(e)),
  });
  return (
    <form className="mt-5 border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6"
      onSubmit={(e) => { e.preventDefault(); setError(""); setMsg(""); change.mutate(); }}>
      <h2 className="text-lg font-semibold">Change PIN</h2>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1.5 block text-sm font-semibold" htmlFor="pin-current">Current PIN</label>
          <input id="pin-current" aria-label="Current PIN" type="password" inputMode="numeric" autoComplete="off"
            value={currentPin} onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
            className="adm-input tracking-[0.3em]" />
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-semibold" htmlFor="pin-new">New PIN (6–8 digits)</label>
          <input id="pin-new" aria-label="New PIN" type="password" inputMode="numeric" autoComplete="off"
            value={newPin} onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
            className="adm-input tracking-[0.3em]" />
        </div>
      </div>
      {error && <p role="alert" className="mt-3 text-sm font-semibold text-[#b3261e]">{error}</p>}
      {msg && <p role="status" className="mt-3 bg-[var(--sage-tint)] px-4 py-3 text-sm font-semibold text-[#3d4a2f]">{msg}</p>}
      <button type="submit" className="btn btn-dark btn-sm mt-5" disabled={change.isPending}>
        {change.isPending ? "Changing…" : "Change PIN"}
      </button>
    </form>
  );
}
