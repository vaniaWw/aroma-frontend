// Vercel Serverless Function: jembatan frontend -> Langflow.
// Kredensial Langflow hanya ada di server (Environment Variables Vercel), tidak pernah ke browser.

const MAX_QUESTION_CHARS = 1000;
const MAX_STOCK_CHARS = 20000;
const UPSTREAM_TIMEOUT_MS = 55000;

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { question, stock } = req.body || {};
  if (
    typeof question !== "string" || !question.trim() || question.length > MAX_QUESTION_CHARS ||
    typeof stock !== "string" || !stock.trim() || stock.length > MAX_STOCK_CHARS
  ) {
    return res.status(400).json({ error: "Invalid request body" });
  }

  const baseUrl = process.env.LANGFLOW_BASE_URL;
  const flowId = process.env.LANGFLOW_FLOW_ID;
  const apiKey = process.env.LANGFLOW_API_KEY; // opsional kalau Langflow-mu tidak meminta key

  if (!baseUrl || !flowId) {
    return res.status(500).json({ error: "Server environment is incomplete (LANGFLOW_BASE_URL / LANGFLOW_FLOW_ID)" });
  }

  // Data stok + pertanyaan digabung jadi satu pesan, sama seperti saat dites lokal.
  const input_value =
    "DATA STOK (kolom: Tanggal | Cabang | Nama Roti | Dikirim | Terjual | Sisa). " +
    "Jika tanggal tidak disebut, untuk setiap cabang pakai tanggal data terbaru milik cabang itu (lihat baris TANGGAL DATA TERBARU PER CABANG di bawah tabel), dan sebutkan tanggal yang kamu pakai di jawaban.\n" +
    stock +
    "\n\nPERTANYAAN: " + question;

  // Hanya field ini yang diteruskan ke Langflow.
  const payload = { input_value, input_type: "chat", output_type: "chat" };

  const headers = {
    "Content-Type": "application/json",
    "ngrok-skip-browser-warning": "true" // lewati halaman peringatan ngrok (free)
  };
  if (apiKey) headers["x-api-key"] = apiKey;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const response = await fetch(
      `${baseUrl.replace(/\/+$/, "")}/api/v1/run/${encodeURIComponent(flowId)}`,
      { method: "POST", headers, body: JSON.stringify(payload), signal: controller.signal }
    );

    const raw = await response.text();
    let data;
    try { data = JSON.parse(raw); } catch { data = null; }

    if (!data) {
      return res.status(502).json({
        error: "Langflow tidak membalas dengan benar. Pastikan Langflow & tunnel sedang menyala."
      });
    }
    if (!response.ok) {
      const detail = typeof data.detail === "string" ? data.detail : `HTTP ${response.status}`;
      console.error("[Langflow error]", response.status, JSON.stringify(data).slice(0, 500));
      return res.status(response.status === 401 || response.status === 403 ? 502 : response.status)
        .json({ error: "Langflow error: " + detail });
    }

    const out = data?.outputs?.[0]?.outputs?.[0];
    const text =
      out?.results?.message?.text ||
      out?.messages?.[0]?.message ||
      out?.artifacts?.message ||
      "";

    if (!text) {
      return res.status(502).json({ error: "Langflow tidak mengembalikan jawaban." });
    }
    return res.status(200).json({ text });
  } catch (error) {
    const timedOut = error && error.name === "AbortError";
    return res.status(timedOut ? 504 : 502).json({
      error: timedOut
        ? "Langflow terlalu lama merespons"
        : "Tidak bisa terhubung ke Langflow. Pastikan Langflow & tunnel sedang menyala."
    });
  } finally {
    clearTimeout(timer);
  }
}
