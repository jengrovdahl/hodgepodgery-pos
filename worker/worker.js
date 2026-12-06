// The Hodgepodgery ledger proxy — Cloudflare Worker in front of its own Turso DB.
// Stores the joint app's copy of every booth sale. Each brand's sales are
// still written permanently to that brand's own database by the app itself.
//
// Secrets:  wrangler secret put TURSO_AUTH_TOKEN
// Vars:     TURSO_URL (wrangler.toml)

async function turso(env, statements) {
  const res = await fetch(`${env.TURSO_URL}/v2/pipeline`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.TURSO_AUTH_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ requests: [...statements, { type: "close" }] }),
  });
  if (!res.ok) throw new Error(await res.text());
  const out = await res.json();
  out.results.forEach(r => { if (r.type === "error") throw new Error(JSON.stringify(r.error)); });
  return out;
}

function rows(out, i) {
  const { cols, rows } = out.results[i].response.result;
  return rows.map(row => {
    const o = {};
    cols.forEach((c, j) => { o[c.name] = row[j].type === "null" ? null : row[j].value; });
    return o;
  });
}

const t = v => (v === null || v === undefined ? { type: "null" } : { type: "text", value: String(v) });
const f = v => ({ type: "float", value: Number(v) || 0 });
const n = v => ({ type: "integer", value: String(v ? 1 : 0) });

const SCHEMA = `CREATE TABLE IF NOT EXISTS joint_sales (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  sale_date TEXT NOT NULL,
  booth TEXT,
  location TEXT,
  payment_method TEXT,
  collected_by TEXT,
  customer_total REAL NOT NULL,
  hh_total REAL NOT NULL DEFAULT 0,
  tt_total REAL NOT NULL DEFAULT 0,
  hh_synced INTEGER NOT NULL DEFAULT 0,
  tt_synced INTEGER NOT NULL DEFAULT 0,
  payload TEXT NOT NULL
)`;

export default {
  async fetch(request, env) {
    const cors = {
      "Access-Control-Allow-Origin": "https://jengrovdahl.github.io",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
    const url = new URL(request.url);

    try {
      await turso(env, [{ type: "execute", stmt: { sql: SCHEMA } }]);

      // GET /ledger?from=YYYY-MM-DD&to=YYYY-MM-DD
      if (url.pathname === "/ledger" && request.method === "GET") {
        const from = url.searchParams.get("from") || "0000-00-00";
        const to = url.searchParams.get("to") || "9999-99-99";
        const out = await turso(env, [{ type: "execute", stmt: {
          sql: "SELECT payload, hh_synced, tt_synced FROM joint_sales WHERE sale_date BETWEEN ? AND ? ORDER BY created_at DESC",
          args: [t(from), t(to)],
        } }]);
        const sales = rows(out, 0).map(r => ({ ...JSON.parse(r.payload), hhSynced: String(r.hh_synced) === "1", ttSynced: String(r.tt_synced) === "1" }));
        return json({ sales });
      }

      // POST /ledger  { sale }  — upsert (idempotent on id; sync flags only ever go 0 → 1)
      if (url.pathname === "/ledger" && request.method === "POST") {
        const { sale } = await request.json();
        if (!sale || !sale.id || typeof sale.customerTotal !== "number") return json({ error: "Missing sale" }, 400);
        await turso(env, [{ type: "execute", stmt: {
          sql: `INSERT INTO joint_sales (id, created_at, sale_date, booth, location, payment_method, collected_by, customer_total, hh_total, tt_total, hh_synced, tt_synced, payload)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
                ON CONFLICT(id) DO UPDATE SET
                  hh_synced = MAX(hh_synced, excluded.hh_synced),
                  tt_synced = MAX(tt_synced, excluded.tt_synced),
                  payload = excluded.payload`,
          args: [t(sale.id), t(sale.createdAt), t(sale.date), t(sale.booth), t(sale.location), t(sale.paymentMethod), t(sale.collectedBy),
                 f(sale.customerTotal), f(sale.hh?.total), f(sale.tt?.total), n(sale.hhSynced), n(sale.ttSynced), t(JSON.stringify(sale))],
        } }]);
        return json({ ok: true, id: sale.id });
      }

      return json({ error: "Not found" }, 404);
    } catch (err) {
      return json({ error: String(err.message || err) }, 500);
    }
  },
};
