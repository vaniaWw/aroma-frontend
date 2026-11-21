/**
 * chat.js – Aroma Bakery AI Inventory Assistant
 * Menghubungkan tampilan chat ke /api/chat (Vercel Function -> Gemini).
 * Pengaturan (URL, key, dll.) ada di config.js.
 */

const CFG = window.AROMA_CONFIG || {};
const STOK_CSV_PATH = CFG.STOK_CSV_PATH || "stok_aroma.txt";
const TIMEOUT_MS = CFG.TIMEOUT_MS || 60000;

/* ------------------------------------------------------------------ */
/*  DOM References                                                      */
/* ------------------------------------------------------------------ */
const chatMessages = document.getElementById("chatMessages");
const chatInput = document.getElementById("chatInput");
const sendBtn = document.getElementById("sendBtn");
const statusDot = document.getElementById("statusDot");
const statusText = document.getElementById("statusText");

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
  // Pesan user selalu teks biasa → tidak bisa menyisipkan HTML/script.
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
  if (statusDot) statusDot.style.background = online ? "#22c55e" : "#dc2626";
  if (statusText) statusText.textContent = online ? "Online" : "Offline – server AI tidak terhubung";
}

function formatBotText(raw) {
  if (!raw) return "";

  let text = escapeHtml(raw)
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
    .replace(/^(?:-|\*) (.*)$/gm, "<li>$1</li>")
    .replace(/\n/g, "<br>");

  text = text.replace(/(?:<li>.*?<\/li>(?:<br>)*)+/g, (match) => {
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

    const raw = await res.text();
    const rows = raw
      .trim()
      .split(/\r?\n/)
      .map((r) => r.trim())
      .filter(Boolean);

    const parsed = rows.map((r) => r.split(",").map((c) => c.trim()));
    const cols = parsed[0].length;

    const widths = Array.from({ length: cols }, (_, i) => Math.max(...parsed.map((r) => (r[i] || "").length)));

    const pad = (str, w) => String(str || "").padEnd(w);
    const sep = widths.map((w) => "-".repeat(w)).join("-+-");

    const tableLines = parsed.map((r, idx) => {
      const line = r.map((c, i) => pad(c, widths[i])).join(" | ");
      return idx === 0 ? line + "\n" + sep : line;
    });

    // Tanggal terbaru per cabang: supaya "hari ini" untuk tiap cabang memakai data cabang itu sendiri
    const latest = {};
    parsed.slice(1).forEach(([tgl, cab]) => {
      if (tgl && cab && (!latest[cab] || tgl > latest[cab])) latest[cab] = tgl;
    });
    const info = Object.entries(latest)
      .sort()
      .map(([c, t]) => `${c} = ${t}`)
      .join("; ");

    // Rata-rata terjual per hari tiap cabang+produk: dihitung di sini supaya AI tinggal membaca, tidak menghitung sendiri
    const grup = {};
    const semuaTanggal = new Set();
    parsed.slice(1).forEach(([tgl, cab, prod, , terjual, sisa]) => {
      if (!tgl || !cab || !prod) return;
      semuaTanggal.add(tgl);
      (grup[cab + "|" + prod] = grup[cab + "|" + prod] || []).push({ tgl, terjual: Number(terjual) || 0, sisa: Number(sisa) || 0 });
    });
    const urutTanggal = [...semuaTanggal].sort();
    const barisRata = Object.keys(grup)
      .sort()
      .map((k) => {
        const [cab, prod] = k.split("|");
        const arr = grup[k].sort((a, b) => a.tgl.localeCompare(b.tgl));
        const rata = Math.round(arr.reduce((t, r) => t + r.terjual, 0) / arr.length);
        const habis = arr.filter((r) => r.sisa === 0).length;
        const akhir = arr[arr.length - 1];
        return `${cab} | ${prod} | rata-rata terjual ${rata}/hari | habis ${habis} dari ${arr.length} hari | sisa terakhir ${akhir.sisa} (${akhir.tgl})`;
      });
    const blokRata = `RATA-RATA TERJUAL PER HARI (sudah dihitung dari ${urutTanggal.length} hari data, ` + `${urutTanggal[0]} s/d ${urutTanggal[urutTanggal.length - 1]}; jangan dihitung ulang):\n` + barisRata.join("\n");

    _stokCache = tableLines.join("\n") + "\n\nTANGGAL DATA TERBARU PER CABANG: " + info + "\n\n" + blokRata;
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

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let response;
  try {
    response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: userMessage, stock: dataStok }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    let msg = "";
    try {
      msg = (await response.json()).error || "";
    } catch {
      /* abaikan */
    }
    throw new Error(msg || `HTTP ${response.status}`);
  }

  const data = await response.json();
  return data?.text || "Maaf, saya tidak mendapat respons yang valid dari server.";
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
let lastQuestion = "";

async function sendMessage() {
  if (!chatInput || isSending) return;
  const text = chatInput.value.trim();
  if (!text) return;

  isSending = true;
  lastQuestion = text;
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
    appendMessage("bot", `⚠️ Gagal menghubungi server AI.<br><small style="opacity:.7">${escapeHtml(friendlyError(err))}</small>` + `<br><button type="button" class="retry-btn"><i class="bi bi-arrow-clockwise me-1"></i>Coba lagi</button>`);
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

// Satu listener untuk semua chip (termasuk chip cabang yang dibuat otomatis) dan tombol "Coba lagi"
document.addEventListener("click", (e) => {
  const chip = e.target.closest(".chip");
  if (chip && chatInput && chip.dataset.prompt) {
    chatInput.value = chip.dataset.prompt;
    chatInput.dispatchEvent(new Event("input"));
    sendMessage();
    return;
  }
  const retry = e.target.closest(".retry-btn");
  if (retry && chatInput && lastQuestion && !isSending) {
    retry.disabled = true;
    chatInput.value = lastQuestion;
    sendMessage();
  }
});

window.addEventListener("DOMContentLoaded", () => {
  if (chatMessages && chatMessages.children.length === 0) {
    setTimeout(() => {
      if (chatMessages.children.length > 0) return;
      appendMessage("bot", "👋 Halo! Saya <strong>Aroma AI</strong>, asisten inventaris pintar Aroma Bakery.<br>" + "Tanyakan apa saja tentang stok roti, rekomendasi restok, atau laporan cabang. 🍞");
    }, 600);
  }
});
