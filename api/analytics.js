import { BetaAnalyticsDataClient } from "@google-analytics/data";

const ALLOWED_DAYS = [7, 14, 28];
const METRIC_NAMES = [
  "activeUsers",
  "newUsers",
  "sessions",
  "screenPageViews",
  "averageSessionDuration",
  "engagementRate",
];

function dateKey(date) {
  return date.toISOString().slice(0, 10);
}

function rangeDates(days, offsetDays = 0) {
  const end = new Date();
  end.setUTCDate(end.getUTCDate() - offsetDays);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - (days - 1));
  return { startDate: dateKey(start), endDate: dateKey(end) };
}

function metricValues(row) {
  if (!row || !Array.isArray(row.metricValues)) return [];
  return row.metricValues.map((m) => Number(m.value) || 0);
}

function totalsOf(report) {
  const source = report && report.totals && report.totals[0]
    ? report.totals[0]
    : report && report.rows && report.rows[0]
      ? report.rows[0]
      : null;
  if (!source) return null;
  const v = metricValues(source);
  if (!v.length) return null;
  return {
    users: v[0] || 0,
    newUsers: v[1] || 0,
    sessions: v[2] || 0,
    views: v[3] || 0,
    avgDuration: v[4] || 0,
    engagement: v[5] || 0,
  };
}

function sumRows(rows) {
  const out = { users: 0, newUsers: 0, sessions: 0, views: 0, avgDuration: 0, engagement: 0 };
  rows.forEach((r) => {
    out.users += r.users;
    out.newUsers += r.newUsers;
    out.sessions += r.sessions;
    out.views += r.views;
    out.avgDuration += r.avgDuration;
    out.engagement += r.engagement;
  });
  if (rows.length) {
    out.avgDuration = out.avgDuration / rows.length;
    out.engagement = out.engagement / rows.length;
  }
  return out;
}

function parseDays(req) {
  let raw = null;
  if (req.query && (req.query.days != null || req.query.range != null)) {
    raw = req.query.days != null ? req.query.days : req.query.range;
  } else if (req.url) {
    try {
      const url = new URL(req.url, "http://localhost");
      raw = url.searchParams.get("days") || url.searchParams.get("range");
    } catch (e) {}
  }
  const n = Number(raw);
  return ALLOWED_DAYS.includes(n) ? n : 28;
}

function normalizePrivateKey(value) {
  let key = String(value || "").trim();
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'"))
  ) {
    key = key.slice(1, -1);
  }
  return key.replace(/\\n/g, "\n");
}

export default async function handler(req, res) {
  if (typeof res.setHeader === "function") {
    res.setHeader("Cache-Control", "no-store, max-age=0");
  }

  if (req.method && req.method !== "GET") {
    return res.status(405).json({ success: false, error: "Method tidak diizinkan" });
  }

  const days = parseDays(req);
  const propertyId = String(process.env.GA_PROPERTY_ID || "").replace(/\D/g, "");
  const clientEmail = String(process.env.GA_CLIENT_EMAIL || "").trim();
  const privateKey = normalizePrivateKey(process.env.GA_PRIVATE_KEY);

  if (!propertyId || !clientEmail || !privateKey) {
    return res.status(500).json({
      success: false,
      error:
        "Environment GA_PROPERTY_ID / GA_CLIENT_EMAIL / GA_PRIVATE_KEY belum lengkap di server. Atur di .env.local (lokal) atau Vercel Environment Variables (production).",
    });
  }

  let client;
  try {
    client = new BetaAnalyticsDataClient({
      credentials: {
        client_email: clientEmail,
        private_key: privateKey,
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: "Konfigurasi kredensial GA4 di server tidak valid: " + error.message,
    });
  }

  const property = "properties/" + propertyId;
  const metrics = METRIC_NAMES.map((name) => ({ name }));
  const currentRange = rangeDates(days, 0);
  const previousRange = rangeDates(days, days);

  const realtimePromise = client
    .runRealtimeReport({ property, metrics: [{ name: "activeUsers" }] })
    .then(([report]) => {
      const row = report && report.rows && report.rows[0];
      return row ? metricValues(row)[0] || 0 : 0;
    })
    .catch(() => 0);

  try {
    const [dailyRes, previousRes, pagesRes, sourcesRes, devicesRes] = await Promise.all([
      client.runReport({
        property,
        dateRanges: [currentRange],
        dimensions: [{ name: "date" }],
        metrics,
        orderBys: [{ dimension: { dimensionName: "date" } }],
        limit: 400,
      }),
      client.runReport({
        property,
        dateRanges: [previousRange],
        metrics,
      }),
      client.runReport({
        property,
        dateRanges: [currentRange],
        dimensions: [{ name: "pagePath" }],
        metrics: [{ name: "screenPageViews" }, { name: "activeUsers" }],
        orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }],
        limit: 8,
      }),
      client.runReport({
        property,
        dateRanges: [currentRange],
        dimensions: [{ name: "sessionDefaultChannelGroup" }],
        metrics: [{ name: "sessions" }],
        orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
        limit: 6,
      }),
      client.runReport({
        property,
        dateRanges: [currentRange],
        dimensions: [{ name: "deviceCategory" }],
        metrics: [{ name: "activeUsers" }],
        orderBys: [{ metric: { metricName: "activeUsers" }, desc: true }],
        limit: 4,
      }),
    ]);

    const [daily] = dailyRes;
    const [previousReport] = previousRes;
    const [pagesReport] = pagesRes;
    const [sourcesReport] = sourcesRes;
    const [devicesReport] = devicesRes;

    const rows = (daily.rows || []).map((row) => {
      const raw = String(row.dimensionValues && row.dimensionValues[0] ? row.dimensionValues[0].value : "");
      const v = metricValues(row);
      return {
        date: raw.length === 8 ? raw.slice(0, 4) + "-" + raw.slice(4, 6) + "-" + raw.slice(6, 8) : raw,
        users: v[0] || 0,
        newUsers: v[1] || 0,
        sessions: v[2] || 0,
        views: v[3] || 0,
        avgDuration: v[4] || 0,
        engagement: v[5] || 0,
      };
    });

    const current =
      daily.totals && daily.totals[0] ? totalsOf(daily) : sumRows(rows);
    const previous = totalsOf(previousReport);

    if (typeof res.setHeader === "function") {
      res.setHeader("Cache-Control", "no-store, max-age=0");
    }

    return res.status(200).json({
      success: true,
      demo: false,
      range: days,
      propertyId,
      rows,
      current,
      previous,
      pages: (pagesReport.rows || []).map((r) => ({
        label: r.dimensionValues && r.dimensionValues[0] ? r.dimensionValues[0].value : "",
        views: metricValues(r)[0] || 0,
        users: metricValues(r)[1] || 0,
      })),
      sources: (sourcesReport.rows || []).map((r) => ({
        label: r.dimensionValues && r.dimensionValues[0] ? r.dimensionValues[0].value : "",
        value: metricValues(r)[0] || 0,
      })),
      devices: (devicesReport.rows || []).map((r) => ({
        label: r.dimensionValues && r.dimensionValues[0] ? r.dimensionValues[0].value : "",
        value: metricValues(r)[0] || 0,
      })),
      realtime: await realtimePromise,
    });
  } catch (error) {
    const message = String((error && error.message) || error || "unknown error");
    const code = String((error && error.code) || "");
    const combined = code + " " + message;

    if (/PERMISSION_DENIED|permission|403/i.test(combined)) {
      return res.status(403).json({
        success: false,
        error:
          "Service account " + clientEmail + " belum punya akses ke properti GA4 " + propertyId +
          ". Tambahkan email ini di GA4 → Admin → Property access management (role Viewer). Detail Google: " + message,
      });
    }
    if (/UNAUTHENTICATED|unauthorized|401/i.test(combined)) {
      return res.status(401).json({
        success: false,
        error:
          "Kredensial service account ditolak Google. Periksa GA_CLIENT_EMAIL / GA_PRIVATE_KEY di environment server. Detail: " + message,
      });
    }
    return res.status(502).json({
      success: false,
      error: "Gagal mengambil data GA4: " + message,
    });
  }
}
