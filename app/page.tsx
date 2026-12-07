"use client";

import { useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import {
  parseStockFile,
  getStockGroup,
  type StockRow
} from "../lib/stock";

type StoredStock = StockRow & {
  id: string;
  updated_at: string;
};

const categories = [
  "All",
  "iPhone",
  "iPad",
  "Mac",
  "Apple Watch",
  "AirPods",
  "Accessories",
  "Other Apple"
];

const number = (value: number) =>
  value.toLocaleString("id-ID");

export default function Home() {
  const [session, setSession] = useState<Session | null>(null);
  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rows, setRows] = useState<StoredStock[]>([]);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [location, setLocation] = useState("All");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function loadStock() {
    const result: StoredStock[] = [];

    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase
        .from("stock_on_hand")
        .select("*")
        .order("id")
        .range(offset, offset + 999);

      if (error) throw error;

      result.push(...(data as StoredStock[]));

      if (data.length < 1000) break;
    }

    return result;
  }

  useEffect(() => {
    let active = true;

    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;

      if (error) setError(error.message);
      setSession(data.session);
      setLoading(false);
    });

    const { data: listener } =
      supabase.auth.onAuthStateChange((_event, next) => {
        if (active) setSession(next);
      });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const userId = session?.user.id;

  useEffect(() => {
    let active = true;

    setRole("");
    setRows([]);
    setMessage("");

    if (!userId) return;

    setLoading(true);

    async function initialize() {
      try {
        const { data, error } = await supabase
          .from("profiles")
          .select("role")
          .eq("id", userId!)
          .single();

        if (error) throw error;

        if (!["admin", "viewer"].includes(data.role)) {
          throw new Error("Access not authorized.");
        }

        const stock = await loadStock();

        if (active) {
          setRole(data.role);
          setRows(stock);
        }
      } catch (e) {
        if (active) {
          setError(
            e instanceof Error
              ? e.message
              : "Unable to load account or stock."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void initialize();

    return () => {
      active = false;
    };
  }, [userId]);

  async function login(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");

    try {
      const { error } =
        await supabase.auth.signInWithPassword({
          email,
          password
        });

      if (error) throw error;
      setPassword("");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Login failed."
      );
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    const { error } = await supabase.auth.signOut();

    if (error) {
      setError(error.message);
      return;
    }

    setRows([]);
    setRole("");
    setError("");
    setMessage("");
    setPassword("");
  }

  async function upload(file: File) {
    if (role !== "admin" || busy) return;

    setBusy(true);
    setError("");
    setMessage("");

    let saved = false;

    try {
      const parsed = await parseStockFile(file);

      const total = parsed.reduce(
        (sum, row) => sum + row.quantity,
        0
      );

      const confirmed = window.confirm(
        `Replace current stock with ${parsed.length} rows (${number(total)} units)?`
      );

      if (!confirmed) return;

      const { error } = await supabase.rpc(
        "replace_stock_on_hand",
        { p_rows: parsed }
      );

      if (error) throw error;

      saved = true;

      setRows(await loadStock());
      setLocation("All");
      setCategory("All");
      setSearch("");

      setMessage("Stock updated successfully.");
    } catch (e) {
      const detail =
        e instanceof Error
          ? e.message
          : String(
              (e as { message?: string })?.message ??
              "Unknown error"
            );

      setError(
        saved
          ? "Stock saved, but refresh failed. Reload the page."
          : "Upload failed: " + detail
      );
    } finally {
      setBusy(false);
    }
  }

  const locations = useMemo(
    () => [...new Set(rows.map(r => r.location))].sort(),
    [rows]
  );

  const filtered = useMemo(() => {
    const query = search.trim().toUpperCase();

    return rows.filter(row => {
      if (
        location !== "All" &&
        row.location !== location
      ) return false;

      if (
        category !== "All" &&
        getStockGroup(row) !== category
      ) return false;

      return (
        row.sku + " " + row.article
      ).toUpperCase().includes(query);
    });
  }, [rows, search, category, location]);

  const products = useMemo(() => {
    const map = new Map<string, StockRow>();

    for (const row of filtered) {
      const existing = map.get(row.sku);

      if (existing) {
        existing.quantity += Number(row.quantity);
      } else {
        map.set(row.sku, {
          ...row,
          quantity: Number(row.quantity)
        });
      }
    }

    return [...map.values()].sort(
      (a, b) => a.article.localeCompare(b.article)
    );
  }, [filtered]);

  const totalStock = products.reduce(
    (sum, row) => sum + row.quantity,
    0
  );

  const lastUpdated = rows.reduce(
    (latest, row) =>
      row.updated_at > latest ? row.updated_at : latest,
    ""
  );

  if (loading) {
    return (
      <main className="login-screen">
        <p className="muted">Loading inventory...</p>
      </main>
    );
  }

  if (!session) {
    return (
      <main className="login-screen">
        <div className="login-card">
          <div className="logo">Digimap</div>
          <div className="subtitle">
            ONLINE · INVENTORY MANAGEMENT
          </div>

          <h2 style={{ marginTop: 28 }}>
            Welcome back.
          </h2>

          <p className="muted" style={{ marginTop: 8 }}>
            Sign in to access Apple inventory.
          </p>

          <form onSubmit={login}>
            <input
              className="input"
              type="email"
              placeholder="Email address"
              value={email}
              onChange={e => setEmail(e.target.value)}
              autoComplete="email"
              required
            />

            <input
              className="input"
              type="password"
              placeholder="Password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />

            <button className="btn" disabled={busy}>
              {busy ? "Signing in..." : "Sign In"}
            </button>
          </form>

          {error && <div className="error">{error}</div>}
        </div>
      </main>
    );
  }

  if (!role) {
    return (
      <main className="login-screen">
        <div className="login-card">
          <h2>Access unavailable</h2>
          <p className="error">
            {error || "Contact your administrator."}
          </p>
          <button className="btn" onClick={logout}>
            Sign Out
          </button>
        </div>
      </main>
    );
  }

  return (
    <>
      <header className="header">
        <div>
          <div className="logo">Digimap</div>
          <div className="subtitle">
            ONLINE · INVENTORY
          </div>
        </div>

        <div style={{
          display: "flex",
          alignItems: "center",
          gap: 10
        }}>
          <span className="role">
            {role === "admin" ? "Administrator" : "Viewer"}
          </span>

          <button
            className="btn btn-secondary"
            onClick={logout}
            disabled={busy}
          >
            Sign Out
          </button>
        </div>
      </header>

      <main className="container">
        <h1 className="page-title">Stock On Hand</h1>

        <p className="muted" style={{ marginTop: 8 }}>
          Apple Product Inventory
        </p>

        <div className="summary-grid">
          <div className="card">
            <p className="muted">Total Stock</p>
            <div className="metric">{number(totalStock)}</div>
            <p className="muted">Units · current filter</p>
          </div>

          <div className="card">
            <p className="muted">Total SKU</p>
            <div className="metric">{products.length}</div>
            <p className="muted">Unique products</p>
          </div>

          <div className="card">
            <p className="muted">Last Updated</p>
            <div className="metric" style={{ fontSize: 20 }}>
              {lastUpdated
                ? new Date(lastUpdated).toLocaleTimeString(
                    "id-ID",
                    {
                      timeZone: "Asia/Jakarta",
                      hour: "2-digit",
                      minute: "2-digit"
                    }
                  )
                : "—"}
            </div>
            <p className="muted">
              {lastUpdated
                ? new Date(lastUpdated).toLocaleDateString(
                    "en-GB",
                    {
                      timeZone: "Asia/Jakarta",
                      day: "numeric",
                      month: "short",
                      year: "numeric"
                    }
                  )
                : "No report uploaded"}
            </p>
          </div>
        </div>

        {role === "admin" && (
          <div className="upload-box">
            <h3>Upload Stock Position Report</h3>

            <p className="muted" style={{ margin: "8px 0 18px" }}>
              XLS / XLSX · Apple devices only
            </p>

            <input
              type="file"
              accept=".xls,.xlsx"
              disabled={busy}
              onChange={e => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void upload(file);
              }}
            />

            {busy && (
              <p className="muted" style={{ marginTop: 12 }}>
                Updating inventory...
              </p>
            )}
          </div>
        )}

        {error && <div className="error">{error}</div>}

        {message && (
          <div className="success">{message}</div>
        )}

        <div className="toolbar">
          <input
            className="input"
            placeholder="Search SKU, product, color, capacity..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />

          <select
            className="input"
            style={{ maxWidth: 220 }}
            value={location}
            onChange={e => setLocation(e.target.value)}
          >
            <option value="All">All Locations</option>

            {locations.map(loc => (
              <option key={loc} value={loc}>
                {loc || "Unspecified"}
              </option>
            ))}
          </select>
        </div>

        <div className="filters">
          {categories.map(cat => (
            <button
              key={cat}
              className={
                "filter" + (category === cat ? " active" : "")
              }
              onClick={() => setCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>

        {products.length === 0 && (
          <div className="card empty">
            No stock found.
          </div>
        )}

        {categories.slice(1).map(cat => {
          const items = products.filter(
            row => getStockGroup(row) === cat
          );

          if (!items.length) return null;

          const total = items.reduce(
            (sum, row) => sum + row.quantity,
            0
          );

          return (
            <section className="stock-section" key={cat}>
              <div className="section-heading">
                <h2>{cat}</h2>
                <span className="muted">
                  {number(total)} units
                </span>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>SKU</th>
                      <th>Product Description</th>
                      <th className="qty">SOH</th>
                    </tr>
                  </thead>

                  <tbody>
                    {items.map(row => (
                      <tr key={row.sku}>
                        <td className="sku">{row.sku}</td>
                        <td>{row.article}</td>
                        <td className="qty">
                          {number(row.quantity)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}
      </main>

      <footer className="footer">
        DIGIMAP ONLINE · INVENTORY MANAGEMENT
      </footer>
    </>
  );
}
