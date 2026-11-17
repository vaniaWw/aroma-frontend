export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { body } = req.body || {};

  if (!body || !body.input_value) {
    return res.status(400).json({ error: "Invalid request body" });
  }

  const baseUrl = process.env.LANGFLOW_BASE_URL;
  const flowId = process.env.LANGFLOW_FLOW_ID;
  const apiKey = process.env.LANGFLOW_API_KEY;

  if (!baseUrl || !flowId || !apiKey) {
    return res.status(500).json({ error: "Server environment is incomplete" });
  }

  try {
    const response = await fetch(
      `${baseUrl.replace(/\/$/, "")}/api/v1/run/${flowId}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey
        },
        body: JSON.stringify(body)
      }
    );

    const data = await response.json();
    return res.status(response.status).json(data);
  } catch (error) {
    return res.status(502).json({ error: "Langflow connection failed" });
  }
}

