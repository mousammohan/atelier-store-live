// Atelier Store Live — one artifact, one shared backend, two faces:
//   #/        customer store (default)
//   #/admin   separate admin page, never linked from store navigation
//   anything else -> branded 404
import { useEffect, useState } from "react";
import { Store } from "./store";
import { Admin } from "./admin";

function routeFromHash(): "store" | "admin" | "notfound" {
  const hash = window.location.hash.replace(/^#/, "");
  if (hash === "" || hash === "/") return "store";
  if (hash === "/admin" || hash === "/admin/") return "admin";
  return "notfound";
}

export function App() {
  const [route, setRoute] = useState<"store" | "admin" | "notfound">(routeFromHash);

  useEffect(() => {
    const onHash = () => {
      setRoute(routeFromHash());
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  if (route === "admin") return <Admin />;
  if (route === "notfound") return <NotFound />;
  return <Store />;
}

function NotFound() {
  return (
    <div className="grid min-h-[100svh] place-items-center bg-[var(--bg)] px-4 text-center text-[var(--text)]">
      <section className="anim-layer py-16">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--dim)]">Atelier</p>
        <p className="mt-4 text-[110px] font-extrabold leading-none tracking-[-0.05em] sm:text-[160px]">404</p>
        <h1 className="mt-2 text-[34px] font-semibold">Off the rail.</h1>
        <p className="mx-auto mt-3 max-w-[46ch] leading-relaxed text-[var(--dim)]">
          That page doesn't exist. Head back to the new arrivals — the good stuff is still there.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <a href="#/" className="btn btn-dark">Shop Now</a>
          <a href="#/" className="btn btn-ghost">Home</a>
        </div>
      </section>
    </div>
  );
}
