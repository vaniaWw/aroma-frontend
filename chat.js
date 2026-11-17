/**
 * chat.js â€“ Aroma Bakery AI Inventory Assistant
 * Menghubungkan tampilan chat ke API Langflow lokal.
 * Pengaturan (URL, key, dll.) ada di config.js.
 */

const CFG = window.AROMA_CONFIG || {};
const PROMPT_COMPONENT_ID = CFG.PROMPT_COMPONENT_ID || "";
const STOK_CSV_PATH       = CFG.STOK_CSV_PATH       || "stok_aroma.txt";
const TIMEOUT_MS          = CFG.TIMEOUT_MS          || 60000;

// ID Prompt masih placeholder? Kalau ya, data stok dikirim lewat isi pesan.
const PROMPT_ID_VALID = PROMPT_COMPONENT_ID && !/X{3,}/i.test(PROMPT_COMPONENT_ID);

/* ------------------------------------------------------------------ */
/*  DOM References                                                      */
/* ------------------------------------------------------------------ */
const chatMessages = document.getElementById("chatMessages");
const chatInput    = document.getElementById("chatInput");
const sendBtn      = document.getElementById("sendBtn");
const statusDot    = document.getElementById("statusDot");
const statusText   = document.getElementById("statusText");

/* ------------------------------------------------------------------ */
/*  Helpers                                                             */
/* ------------------------------------------------------------------ */
function getTime() {
  return new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
}

function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * @param {"user"|"bot"} role
 * @param {string} content  teks biasa (user) atau HTML yang sudah aman (bot)
 */
function appendMessage(role, content) {
  if (!chatMessages) return null;

  const msg = document.createElement("div");
  msg.classList.add("msg", role);

  const bubble = document.createElement("div");
  bubble.classList.add("bubble");
  // Pesan user selalu teks biasa â†’ tidak bisa menyisipkan HTML/script.
  if (role === "user") bubble.textContent = content;
  else bubble.innerHTML = content;

  const time = document.createElement("span");
  time.classList.add("msg-time");
  time.textContent = getTime();

  msg.appendChild(bubble);
  msg.appendChild(time);
  chatMessages.appendChild(msg);
  scrollToBottom();
  return msg;
}

function showTyping() {
  if (!chatMessages) return;
  const msg = document.createElement("div");
  msg.classList.add("msg", "bot");
  msg.id = "typingIndicator";

  const bubble = document.createElement("div");
  bubble.classList.add("bubble", "typing-indicator");
  bubble.innerHTML = "<span></span><span></span><span></span>";

  msg.appendChild(bubble);
  chatMessages.appendChild(msg);
  scrollToBottom();
}

function removeTyping() {
  const el = document.getElementById("typingIndicator");
  if (el) el.remove();
}

function scrollToBottom() {
  if (chatMessages) chatMessages.scrollTop = chatMessages.scrollHeight;
}

function setStatus(online) {
  if (statusDot)  statusDot.style.background = online ? "#22c55e" : "#dc2626";
  if (statusText) statusText.textContent     = online ? "Online"  : "Offline â€“ Langflow tidak terhubung";
}

function formatBotText(raw) {
  if (!raw) return "";

  let text = escapeHtml(raw)
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
    .replace(/^(?:-|\*) (.*)$/gm, "<li>$1</li>")
    .replace(/\n/g, "<br>");

  text = text.replace(/(?:<li>.*?<\/li>(?:<br>)*)+/g, match => {
    const cleanList = match.replace(/<br>/g, "");
    return `<ul style="margin-top: 8px; margin-bottom: 8px; padding-left: 20px;">${cleanList}</ul>`;
  });

  return text;
}

/* ------------------------------------------------------------------ */
/*  CSV Loader                                                          */
/* ------------------------------------------------------------------ */
let _stokCache = null;

async function loadStokData() {
  if (_stokCache) return _stokCache;

  try {
    const res = await fetch(STOK_CSV_PATH);
    if (!res.ok) throw new Error(`Gagal memuat ${STOK_CSV_PATH}: HTTP ${res.status}`);

    const raw  = await res.text();
    const rows = raw.trim().split(/\r?\n/).map(r => r.trim()).filter(Boolean);

    const parsed = rows.map(r => r.split(",").map(c => c.trim()));
    const cols   = parsed[0].length;

    const widths = Array.from({ length: cols }, (_, i) =>
      Math.max(...parsed.map(r => (r[i] || "").length))
    );

    const pad = (str, w) => String(str || "").padEnd(w);
    const sep = widths.map(w => "-".repeat(w)).join("-+-");

    const tableLines = parsed.map((r, idx) => {
      const line = r.map((c, i) => pad(c, widths[i])).join(" | ");
      return idx === 0 ? line + "\n" + sep : line;
    });

    _stokCache = tableLines.join("\n");
    return _stokCache;
  } catch (err) {
    console.warn("[StokLoader]", err.message);
    // Tidak di-cache supaya dicoba lagi di pesan berikutnya.
    return "(Data stok tidak dapat dimuat. Periksa file " + STOK_CSV_PATH + ")";
  }
}

/* ------------------------------------------------------------------ */
/*  Langflow API Call                                                   */
/* ------------------------------------------------------------------ */
async function callLangflow(userMessage) {


  const dataStok = await loadStokData();

  const body = { output_type: "chat", input_type: "chat" };

  if (PROMPT_ID_VALID) {
    // Cara asli: isi variabel data_stok di node Prompt Langflow.
    body.input_value = userMessage;
    body.tweaks = { [PROMPT_COMPONENT_ID]: { data_stok: dataStok } };
  } else {
    // Cadangan: ID Prompt belum diisi â†’ sertakan data stok di dalam pesan.
    body.input_value =
      "DATA STOK (kolom: Tanggal | Cabang | Nama Roti | Dikirim | Terjual | Sisa). " +
      "Jika tanggal tidak disebut, pakai tanggal terbaru.\n" +
      dataStok +
      "\n\nPERTANYAAN: " + userMessage;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let response;
  try {
    response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body }),
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`HTTP ${response.status}: ${errText.slice(0, 300)}`);
  }

  const data = await response.json();
  const out  = data?.outputs?.[0]?.outputs?.[0];

  return (
    out?.results?.message?.text ||
    out?.messages?.[0]?.message ||
    out?.artifacts?.message ||
    "Maaf, saya tidak mendapat respons yang valid dari server."
  );
}

function friendlyError(err) {
  if (err.name === "AbortError") {
    return `Jawaban terlalu lama (lebih dari ${Math.round(TIMEOUT_MS / 1000)} detik). Coba lagi sebentar.`;
  }
  if (err instanceof TypeError) {
    return "Tidak bisa terhubung ke server AI. Coba lagi sebentar.";
  }
  return err.message;
}

/* ------------------------------------------------------------------ */
/*  Send Message Handler                                                */
/* ------------------------------------------------------------------ */
let isSending = false;

async function sendMessage() {
  if (!chatInput || isSending) return;
  const text = chatInput.value.trim();
  if (!text) return;

  isSending = true;
  appendMessage("user", text);
  chatInput.value = "";
  chatInput.style.height = "auto";
  if (sendBtn) sendBtn.disabled = true;

  showTyping();

  try {
    const reply = await callLangflow(text);
    removeTyping();
    appendMessage("bot", formatBotText(reply));
    setStatus(true);
  } catch (err) {
    removeTyping();
    appendMessage(
      "bot",
      `âš ï¸ Gagal menghubungi server AI.<br><small style="opacity:.7">${escapeHtml(friendlyError(err))}</small>`
    );
    setStatus(false);
    console.error("[Langflow Error]", err);
  } finally {
    isSending = false;
    if (sendBtn) sendBtn.disabled = false;
    chatInput.focus();
  }
}

/* ------------------------------------------------------------------ */
/*  Event Listeners & Initialization                                   */
/* ------------------------------------------------------------------ */
if (sendBtn) {
  sendBtn.addEventListener("click", sendMessage);
}

if (chatInput) {
  chatInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendMessage();
    }
  });

  chatInput.addEventListener("input", () => {
    chatInput.style.height = "auto";
    chatInput.style.height = Math.min(chatInput.scrollHeight, 100) + "px";
  });
}

document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    if (!chatInput) return;
    chatInput.value = chip.dataset.prompt;
    chatInput.dispatchEvent(new Event("input"));
    sendMessage();
  });
});

window.addEventListener("DOMContentLoaded", () => {
  if (chatMessages && chatMessages.children.length === 0) {
    setTimeout(() => {
      if (chatMessages.children.length > 0) return;
      appendMessage(
        "bot",
        "ðŸ‘‹ Halo! Saya <strong>Aroma AI</strong>, asisten inventaris pintar Aroma Bakery.<br>" +
          "Tanyakan apa saja tentang stok roti, rekomendasi restok, atau laporan cabang. ðŸž"
      );
    }, 600);
  }
});


