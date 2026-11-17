// Vercel Serverless Function: jembatan frontend -> Langflow.
// API key Langflow hanya ada di server (Environment Variables Vercel), tidak pernah ke browser.

const MAX_INPUT_CHARS = 20000;   // batasi supaya tidak disalahgunakan
const UPSTREAM_TIMEOUT_MS = 55000;

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const input = req.body && req.body.input_value;
  if (typeof input !== "string" || !input.trim() || input.length > MAX_INPUT_CHARS) {
    return res.status(400).json({ error: "Invalid request body" });
  }

  const baseUrl = process.env.LANGFLOW_BASE_URL;
  const flowId = process.env.LANGFLOW_FLOW_ID;
  const apiKey = process.env.LANGFLOW_API_KEY;

  if (!baseUrl || !flowId || !apiKey) {
    return res.status(500).json({ error: "Server environment is incomplete" });
  }

  // Hanya field ini yang diteruskan; client tidak bisa menyisipkan tweaks/field lain.
  const payload = { input_value: input, input_type: "chat", output_type: "chat" };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const response = await fetch(
      `${baseUrl.replace(/\/+$/, "")}/api/v1/run/${encodeURIComponent(flowId)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": apiKey },
        body: JSON.stringify(payload),
        signal: controller.signal
      }
    );

    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      // Langflow sedang starting/tidur atau mengembalikan HTML error
      return res.status(502).json({ error: "Langflow mengembalikan respons tidak valid (mungkin masih starting)." });
    }
    return res.status(response.status).json(data);
  } catch (error) {
    const timedOut = error && error.name === "AbortError";
    return res.status(timedOut ? 504 : 502).json({
      error: timedOut ? "Langflow terlalu lama merespons" : "Langflow connection failed"
    });
  } finally {
    clearTimeout(timer);
  }
}
