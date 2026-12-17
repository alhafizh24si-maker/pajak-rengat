import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import qrcode from 'qrcode-terminal';
import pkg from 'whatsapp-web.js';
const { Client, LocalAuth } = pkg;
import { createClient } from '@supabase/supabase-js';
import { WA_MENU_GREETING, findAnswer, isResetToAiCommand } from './knowledge.js';
import { askGeminiWhatsApp } from './ai.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ENGINE_DIR = path.resolve(__dirname, '..');
const ROOT_DIR = path.resolve(ENGINE_DIR, '..');

// Muat environment dari whatsapp-engine/.env dan root .env (agar VITE_GEMINI_API_KEY terbaca otomatis)
dotenv.config({ path: path.join(ENGINE_DIR, '.env') });
dotenv.config({ path: path.join(ROOT_DIR, '.env') });
dotenv.config({ path: path.join(ROOT_DIR, '.env.local') });

// ── 1. KONFIGURASI SUPABASE (MODE OFFLINE-SAFE) ──
const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  '';

const supabase =
  supabaseUrl && supabaseKey
    ? createClient(supabaseUrl, supabaseKey, {
        auth: { persistSession: false },
        realtime: { params: { eventsPerSecond: 10 } },
      })
    : null;

let isSupabaseOnline = false;

async function probeSupabaseHealth() {
  if (!supabase || !supabaseUrl) {
    console.log('⚠️ Supabase belum dikonfigurasi. Bot berjalan dalam Mode Lokal (Gemini AI + Menu KPP).');
    return false;
  }

  console.log('🔗 Memeriksa koneksi Supabase:', supabaseUrl);
  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/`, {
      method: 'HEAD',
      headers: { apikey: supabaseKey },
      signal: AbortSignal.timeout(3500),
    });
    if (res.ok || res.status === 401 || res.status === 404) {
      console.log('✅ Koneksi Supabase aktif (Mode Sinkronisasi & Admin Relay ON).');
      return true;
    }
  } catch (err) {
    console.warn(
      `⚠️ Supabase tidak terjangkau (${err?.cause?.code || err?.message || 'offline'}).`
    );
  }
  console.log('🛡️ Mode Offline-Safe aktif: Bot WhatsApp tetap berjalan normal dengan Gemini AI & Knowledge Base lokal.');
  return false;
}

// Penyimpanan sesi & riwayat percakapan di memori (dipakai saat offline maupun untuk konteks AI)
const localSessions = new Map();
const conversationHistories = new Map();
const HISTORY_TTL_MS = 30 * 60 * 1000;

function getLocalSession(sessionId, wpName = 'Wajib Pajak') {
  const existing = localSessions.get(sessionId);
  if (existing) {
    if (wpName && wpName !== 'Wajib Pajak') existing.wp_name = wpName;
    return existing;
  }
  const created = {
    session_id: sessionId,
    channel: 'whatsapp',
    status: 'active',
    wp_name: wpName,
    message_count: 0,
    escalatedNoticeSent: false,
    updatedAt: Date.now(),
  };
  localSessions.set(sessionId, created);
  return created;
}

function getConversationHistory(sessionId) {
  const entry = conversationHistories.get(sessionId);
  if (!entry) return [];
  if (Date.now() - entry.updatedAt > HISTORY_TTL_MS) {
    conversationHistories.delete(sessionId);
    return [];
  }
  return entry.items;
}

function appendConversationHistory(sessionId, role, text) {
  if (!text) return;
  const items = getConversationHistory(sessionId);
  items.push({ role, text: text.slice(0, 800) });
  conversationHistories.set(sessionId, {
    items: items.slice(-6),
    updatedAt: Date.now(),
  });
}

// Helper penunda waktu (human-like delay)
const delay = (ms) => new Promise((res) => setTimeout(res, ms));

// Helper format ID WhatsApp
function formatToWhatsAppId(rawPhone) {
  let cleaned = String(rawPhone || '').replace(/[^0-9]/g, '');
  if (cleaned.startsWith('0')) {
    cleaned = '62' + cleaned.slice(1);
  }
  if (!cleaned.endsWith('@c.us')) {
    cleaned = cleaned + '@c.us';
  }
  return cleaned;
}

function cleanSessionId(waId) {
  return String(waId || '').replace('@c.us', '').replace('@lid', '');
}

// ── 2. INISIALISASI WHATSAPP CLIENT DENGAN STEALTH & TIMEOUT AMAN ──
const client = new Client({
  authStrategy: new LocalAuth({
    dataPath: path.join(ENGINE_DIR, '.wwebjs_auth'),
  }),
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  authTimeoutMs: 90000,
  puppeteer: {
    headless: true,
    timeout: 120000,
    protocolTimeout: 240000,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-accelerated-2d-canvas',
      '--no-first-run',
      '--disable-gpu',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-blink-features=AutomationControlled',
    ],
  },
});

// ── 3. EVENT HANDLERS WHATSAPP & PROGRESS LOADING ──
let lastLoadingLog = -1;
client.on('loading_screen', (percent, message) => {
  if (percent !== lastLoadingLog) {
    lastLoadingLog = percent;
    console.log(`⏳ Memuat WhatsApp Web: ${percent}% (${message || 'WhatsApp'})...`);
  }
});

client.on('change_state', (state) => {
  console.log(`🔄 Status Koneksi WhatsApp: ${state}`);
});

client.on('qr', (qr) => {
  console.log('\n=============================================================');
  console.log('📲 SCAN QR CODE INI MENGGUNAKAN WHATSAPP KPP PRATAMA RENGAT:');
  console.log('=============================================================\n');
  qrcode.generate(qr, { small: true });
  console.log('\nBuka WhatsApp di HP > Perangkat Tertaut > Tautkan Perangkat\n');

  const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=350x350&data=${encodeURIComponent(qr)}`;
  const scanQrPath = path.join(ENGINE_DIR, 'scan-qr.html');
  console.log('💡 TIPS: Jika QR di terminal lonjong atau sulit di-scan kamera HP:');
  console.log('👉 Buka file ini di browser Anda: file:///' + scanQrPath.replace(/\\/g, '/'));
  console.log('👉 Atau buka link gambar ini langsung:\n   ' + qrImageUrl + '\n');

  try {
    const htmlContent = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <title>Scan QR WhatsApp KPP Pratama Rengat</title>
  <style>
    body { display: flex; flex-direction: column; align-items: center; justify-content: center; height: 95vh; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f0f2f5; margin: 0; }
    .card { background: white; padding: 32px; border-radius: 16px; box-shadow: 0 4px 24px rgba(0,0,0,0.1); text-align: center; max-width: 420px; }
    h2 { color: #0b3954; margin-top: 0; margin-bottom: 8px; font-size: 20px; }
    p { color: #555; font-size: 14px; margin-bottom: 20px; line-height: 1.5; }
    img { width: 300px; height: 300px; border: 8px solid #fff; border-radius: 12px; box-shadow: 0 2px 10px rgba(0,0,0,0.12); }
    .badge { display: inline-block; background: #e8f5e9; color: #2e7d32; font-weight: bold; font-size: 12px; padding: 4px 12px; border-radius: 20px; margin-bottom: 12px; }
    .footer { font-size: 12px; color: #888; margin-top: 16px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">WhatsApp Helpdesk KPP Pratama Rengat</div>
    <h2>Tautkan Perangkat WhatsApp</h2>
    <p>Buka WhatsApp di HP &gt; <b>Perangkat Tertaut</b> &gt; <b>Tautkan Perangkat</b>, lalu pindai kode di bawah ini:</p>
    <img src="${qrImageUrl}" alt="WhatsApp QR Code">
    <div class="footer">QR Code otomatis diperbarui setiap kali generate</div>
  </div>
</body>
</html>`;
    fs.writeFileSync(scanQrPath, htmlContent);
  } catch {}
});

client.on('authenticated', () => {
  console.log('✅ Otentikasi WhatsApp Berhasil! Sedang menyinkronkan percakapan...');
  try {
    const scanQrPath = path.join(ENGINE_DIR, 'scan-qr.html');
    if (fs.existsSync(scanQrPath)) fs.unlinkSync(scanQrPath);
  } catch {}
});

client.on('auth_failure', (msg) => {
  console.error('❌ Gagal otentikasi WhatsApp:', msg);
});

let adminDispatcherChannel = null;

function setupAdminDispatcher() {
  if (!isSupabaseOnline || !supabase || adminDispatcherChannel) {
    return;
  }

  console.log('🎧 Memulai Real-time Listener balasan Admin dari Supabase...');

  adminDispatcherChannel = supabase
    .channel('wa-admin-dispatcher')
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'chat_messages',
        filter: 'role=eq.admin',
      },
      async (payload) => {
        const newMsg = payload.new;
        if (!newMsg || !newMsg.session_id) return;

        console.log(`\n📨 Balasan Admin diterima dari Dashboard untuk sesi: ${newMsg.session_id}`);

        try {
          const { data: session } = await supabase
            .from('chat_sessions')
            .select('channel')
            .eq('session_id', newMsg.session_id)
            .maybeSingle();

          if (session && session.channel === 'whatsapp') {
            const recipientWaId = formatToWhatsAppId(newMsg.session_id);
            const replyText = newMsg.text || newMsg.content;
            if (!replyText) return;

            const adminReplyDelay = Math.floor(Math.random() * 1500) + 1500;
            await delay(adminReplyDelay);

            await client.sendMessage(recipientWaId, replyText);

            await supabase
              .from('chat_messages')
              .update({ message_status: 'sent_to_wa' })
              .eq('id', newMsg.id);

            console.log(`✅ Pesan admin terkirim ke Wajib Pajak (${recipientWaId}).`);
          }
        } catch (err) {
          console.error(`❌ Gagal mengirim balasan admin ke WA (${newMsg.session_id}):`, err?.message || err);
        }
      }
    )
    .subscribe((status) => {
      console.log(`📡 Status Realtime Supabase Dispatcher: ${status}`);
    });
}

client.on('ready', async () => {
  const aiReady = Boolean((process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '').trim());
  console.log('\n=============================================================');
  console.log('🚀 MESIN WHATSAPP BOT KPP PRATAMA RENGAT AKTIF & SIAP!');
  console.log(`🤖 Mesin AI Gemini   : ${aiReady ? 'AKTIF (Gratis via API Key)' : 'Fallback Lokal'}`);
  console.log(`🗄️ Sinkron Supabase  : ${isSupabaseOnline ? 'TERHUBUNG' : 'MODE LOKAL (Offline-Safe)'}`);
  console.log('🛡️ Anti-Spam Engine  : AKTIF (Debounce 1.5s + Deduplikasi)');
  console.log('=============================================================\n');

  setupAdminDispatcher();
});

client.on('disconnected', (reason) => {
  console.warn('⚠️ WhatsApp client terputus:', reason);
  if (reason === 'LOGOUT' || reason === 'UNPAIRED') {
    console.log('💡 Sesi keluar dari HP. Menghapus sesi lokal agar bisa scan ulang QR baru...');
    try {
      const authPath = path.join(ENGINE_DIR, '.wwebjs_auth');
      if (fs.existsSync(authPath)) {
        fs.rmSync(authPath, { recursive: true, force: true });
      }
    } catch {}
  }
  console.log('👉 Silakan jalankan ulang "npm start" jika perlu menghubungkan ulang.');
});

// ── 4. HELPER DATABASE SAFE-WRAPPER ──
async function syncSessionStart(sessionId, wpName) {
  const localSess = getLocalSession(sessionId, wpName);
  if (!isSupabaseOnline || !supabase) return localSess;

  try {
    let { data: session } = await supabase
      .from('chat_sessions')
      .select('*')
      .eq('session_id', sessionId)
      .maybeSingle();

    if (!session) {
      const payload = {
        session_id: sessionId,
        channel: 'whatsapp',
        status: 'active',
        wp_name: wpName,
        primary_category: 'Konsultasi',
        message_count: 0,
        started_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      let { data: newSession, error: sErr } = await supabase
        .from('chat_sessions')
        .insert(payload)
        .select()
        .maybeSingle();

      if (sErr && sErr.message?.includes('wp_name')) {
        delete payload.wp_name;
        const retry = await supabase.from('chat_sessions').insert(payload).select().maybeSingle();
        newSession = retry.data;
      }
      session = newSession;
    } else if (wpName && wpName !== 'Wajib Pajak' && (!session.wp_name || session.wp_name === 'Wajib Pajak')) {
      await supabase
        .from('chat_sessions')
        .update({ wp_name: wpName, updated_at: new Date().toISOString() })
        .eq('session_id', sessionId);
    }

    if (session?.status) {
      localSess.status = session.status;
    }
    return session || localSess;
  } catch (err) {
    console.warn('⚠️ Gagal sinkron sesi Supabase (lanjut mode lokal):', err?.message || err);
    return localSess;
  }
}

async function safeInsertChatMessage(payload, incrementCount = true) {
  if (!isSupabaseOnline || !supabase) return;
  try {
    let { error } = await supabase.from('chat_messages').insert(payload);
    if (error && error.message?.includes('content')) {
      const cloned = { ...payload };
      delete cloned.content;
      await supabase.from('chat_messages').insert(cloned);
    }
    if (incrementCount) {
      const { data: sess } = await supabase
        .from('chat_sessions')
        .select('message_count')
        .eq('session_id', payload.session_id)
        .maybeSingle();

      if (sess) {
        await supabase
          .from('chat_sessions')
          .update({
            message_count: (sess.message_count || 0) + 1,
            updated_at: new Date().toISOString(),
          })
          .eq('session_id', payload.session_id);
      }
    }
  } catch (err) {
    console.warn('⚠️ Gagal log pesan Supabase (diabaikan):', err?.message || err);
  }
}

async function safeUpdateSessionStatus(sessionId, status) {
  const localSess = getLocalSession(sessionId);
  localSess.status = status;
  if (!isSupabaseOnline || !supabase) return;
  try {
    await supabase
      .from('chat_sessions')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('session_id', sessionId);
  } catch (err) {
    console.warn('⚠️ Gagal update status sesi Supabase:', err?.message || err);
  }
}

// ── 5. ANTI-SPAM & MESSAGE CONSOLIDATION ENGINE (PER PENGIRIM) ──
const DEBOUNCE_WINDOW_MS = 1500;
const pendingBatches = new Map();
const activeSenders = new Set();
const queuedAfterActive = new Map();

async function sendTypingReply(rawSender, chatObj, replyText) {
  try {
    if (chatObj && typeof chatObj.sendStateTyping === 'function') {
      await chatObj.sendStateTyping();
    }
  } catch {}

  const humanDelay = Math.floor(Math.random() * 1000) + 1100;
  await delay(humanDelay);

  try {
    if (chatObj && typeof chatObj.clearState === 'function') {
      await chatObj.clearState();
    }
  } catch {}

  await client.sendMessage(rawSender, replyText);
}

async function processConsolidatedBatch(batch) {
  const { sessionId, rawSender, wpName, chatObj, texts } = batch;
  activeSenders.add(sessionId);

  try {
    // Saring spam duplikat identik (misal kirim "p", "p", "p" atau pertanyaan sama beruntun)
    const uniqueTexts = Array.from(new Set(texts.map((t) => t.trim()))).filter(Boolean);
    if (uniqueTexts.length === 0) return;

    const consolidatedText = uniqueTexts.join('\n');
    const isMultiMessage = uniqueTexts.length > 1;

    console.log(
      `\n💬 Memproses ${texts.length} pesan dari WP [${sessionId} - ${wpName}]: "${consolidatedText.replace(/\n/g, ' | ')}"`
    );

    const session = await syncSessionStart(sessionId, wpName);
    const localSess = getLocalSession(sessionId, wpName);
    localSess.message_count += 1;

    await safeInsertChatMessage({
      session_id: sessionId,
      role: 'user',
      text: consolidatedText,
      content: consolidatedText,
      message_status: 'received',
      created_at: new Date().toISOString(),
    });

    // 1. Cek perintah keluar dari mode petugas kembali ke AI
    if (isResetToAiCommand(consolidatedText)) {
      await safeUpdateSessionStatus(sessionId, 'active');
      localSess.escalatedNoticeSent = false;
      const aiBackMsg =
        '🤖 *Mode Asisten AI Aktif Kembali*\n\nSilakan ketik pertanyaan perpajakan Anda atau ketik *menu* untuk melihat daftar layanan.';
      await sendTypingReply(rawSender, chatObj, aiBackMsg);
      await safeInsertChatMessage(
        {
          session_id: sessionId,
          role: 'bot',
          text: aiBackMsg,
          content: aiBackMsg,
          category: 'Sistem',
          priority: 'P4',
          message_status: 'sent_to_wa',
          created_at: new Date().toISOString(),
        },
        false
      );
      return;
    }

    // 2. Jika sesi sedang eskalasi ke petugas manusia, jangan dibalas bot bertubi-tubi
    if (session?.status === 'escalated' || localSess.status === 'escalated') {
      console.log(`⏳ Sesi ${sessionId} berstatus ESKALASI. Menunggu balasan petugas.`);
      if (!localSess.escalatedNoticeSent) {
        localSess.escalatedNoticeSent = true;
        const notice =
          '📨 Pesan Anda sudah diteruskan ke antrean *Petugas Helpdesk KPP Pratama Rengat*. Mohon tunggu balasan petugas kami.\n\n_(Ingin tanya AI lagi secara otomatis? Ketik: *kembali ke ai*)_';
        await sendTypingReply(rawSender, chatObj, notice);
      }
      return;
    }

    // 3. Cek menu angka eksak (1-6, 1A-1C) atau keyword cepat
    const answerResult = !isMultiMessage ? findAnswer(consolidatedText) : null;
    if (answerResult) {
      if (answerResult.type === 'ESCALATION') {
        await safeUpdateSessionStatus(sessionId, 'escalated');
        localSess.escalatedNoticeSent = true;
        console.log(`⚠️ Sesi ${sessionId} dieskalasi ke Petugas.`);
      }

      await sendTypingReply(rawSender, chatObj, answerResult.reply);
      appendConversationHistory(sessionId, 'user', consolidatedText);
      appendConversationHistory(sessionId, 'model', answerResult.reply);

      await safeInsertChatMessage(
        {
          session_id: sessionId,
          role: 'bot',
          text: answerResult.reply,
          content: answerResult.reply,
          category: answerResult.category || 'Konsultasi',
          priority: answerResult.priority || 'P3',
          message_status: 'sent_to_wa',
          created_at: new Date().toISOString(),
        },
        false
      );
      return;
    }

    // 4. Cek sapaan murni (tanpa pertanyaan lanjutan)
    const lower = consolidatedText.toLowerCase().trim();
    const cleanGreeting = lower.replace(/[^a-z0-9\s]/g, ' ').trim();
    const pureGreetings = [
      'halo',
      'hai',
      'hi',
      'p',
      'permisi',
      'assalamualaikum',
      'selamat pagi',
      'selamat siang',
      'selamat sore',
      'selamat malam',
      'menu',
      'bantuan',
      'info',
    ];
    if (pureGreetings.includes(cleanGreeting)) {
      await sendTypingReply(rawSender, chatObj, WA_MENU_GREETING);
      appendConversationHistory(sessionId, 'user', consolidatedText);
      appendConversationHistory(sessionId, 'model', WA_MENU_GREETING);

      await safeInsertChatMessage(
        {
          session_id: sessionId,
          role: 'bot',
          text: WA_MENU_GREETING,
          content: WA_MENU_GREETING,
          category: 'Menu',
          priority: 'P4',
          message_status: 'sent_to_wa',
          created_at: new Date().toISOString(),
        },
        false
      );
      return;
    }

    // 5. Jawab pertanyaan bebas atau multi-chat tergabung menggunakan Google Gemini AI
    const history = getConversationHistory(sessionId);
    const aiResult = await askGeminiWhatsApp(consolidatedText, history, isMultiMessage);
    console.log(`🤖 Dijawab via [${aiResult.model}] untuk sesi ${sessionId}`);

    await sendTypingReply(rawSender, chatObj, aiResult.text);
    appendConversationHistory(sessionId, 'user', consolidatedText);
    appendConversationHistory(sessionId, 'model', aiResult.text);

    await safeInsertChatMessage(
      {
        session_id: sessionId,
        role: 'bot',
        text: aiResult.text,
        content: aiResult.text,
        category: 'Konsultasi AI',
        priority: 'P3',
        message_status: 'sent_to_wa',
        created_at: new Date().toISOString(),
      },
      false
    );
  } catch (err) {
    console.error(`❌ Gagal memproses pesan dari ${sessionId}:`, err?.message || err);
  } finally {
    activeSenders.delete(sessionId);

    // Jika ada pesan baru yang masuk saat AI sedang memproses jawaban sebelumnya
    const nextBatch = queuedAfterActive.get(sessionId);
    if (nextBatch && nextBatch.texts.length > 0) {
      queuedAfterActive.delete(sessionId);
      setTimeout(() => {
        processConsolidatedBatch(nextBatch);
      }, 400);
    }
  }
}

// ── 6. LISTENER PESAN MASUK WHATSAPP ──
client.on('message', async (msg) => {
  // Abaikan grup, status broadcast, atau pesan dari bot sendiri
  if (msg.from.includes('@g.us') || msg.from === 'status@broadcast' || msg.fromMe) {
    return;
  }

  const rawSender = msg.from;
  const sessionId = cleanSessionId(rawSender);
  const text = (msg.body || '').trim();
  const wpName = msg._data?.notifyName || msg._data?.pushname || 'Wajib Pajak';

  // Abaikan pesan kosong tanpa teks (kecuali media tanpa caption)
  if (!text) {
    if (msg.hasMedia) {
      console.log(`📎 Media tanpa caption diterima dari [${sessionId} - ${wpName}]`);
    }
    return;
  }

  let chatObj = null;
  try {
    chatObj = await msg.getChat();
  } catch {}

  // Jika bot sedang memproses pesan pengirim ini, tampung di antrean berikutnya
  if (activeSenders.has(sessionId)) {
    const existingQ = queuedAfterActive.get(sessionId) || {
      sessionId,
      rawSender,
      wpName,
      chatObj,
      texts: [],
    };
    existingQ.texts.push(text);
    queuedAfterActive.set(sessionId, existingQ);
    return;
  }

  // Kumpulkan pesan beruntun selama DEBOUNCE_WINDOW_MS (1.5 detik) agar menjadi 1 balasan
  const existingBatch = pendingBatches.get(sessionId) || {
    sessionId,
    rawSender,
    wpName,
    chatObj,
    texts: [],
    timer: null,
  };

  if (existingBatch.timer) {
    clearTimeout(existingBatch.timer);
  }

  existingBatch.texts.push(text);
  existingBatch.chatObj = chatObj || existingBatch.chatObj;
  existingBatch.timer = setTimeout(() => {
    pendingBatches.delete(sessionId);
    processConsolidatedBatch(existingBatch);
  }, DEBOUNCE_WINDOW_MS);

  pendingBatches.set(sessionId, existingBatch);
});

// ── 7. STARTUP & GRACEFUL SHUTDOWN ──
async function startEngine() {
  isSupabaseOnline = await probeSupabaseHealth();
  console.log('🚀 Memulai WhatsApp Engine (membutuhkan ±15-45 detik pada startup pertama)...');

  try {
    await client.initialize();
  } catch (err) {
    const errMsg = err?.message || String(err);
    console.error('❌ Terjadi error saat inisialisasi WhatsApp client:', errMsg);

    // Tutup browser Puppeteer agar tidak meninggalkan proses menggantung / lockfile
    await client.destroy().catch(() => {});

    if (
      errMsg.includes('Execution context was destroyed') ||
      errMsg.includes('Session closed') ||
      errMsg.includes('auth timeout')
    ) {
      console.log('💡 Sesi WhatsApp sebelumnya terputus atau kadaluwarsa. Menghapus sesi lama...');
      try {
        const authPath = path.join(ENGINE_DIR, '.wwebjs_auth');
        if (fs.existsSync(authPath)) fs.rmSync(authPath, { recursive: true, force: true });
      } catch {}
    } else if (errMsg.includes('timed out') || errMsg.includes('already running')) {
      console.log('💡 Browser Puppeteer lambat merespons atau masih terkunci proses sebelumnya.');
      console.log('👉 Jika terulang: tutup semua jendela terminal lama, hapus folder .wwebjs_auth dan .wwebjs_cache, lalu jalankan "npm start" lagi.');
    }
    process.exit(1);
  }
}

async function shutdown() {
  console.log('\n🛑 Menghentikan WhatsApp Engine dengan aman...');
  for (const batch of pendingBatches.values()) {
    if (batch.timer) clearTimeout(batch.timer);
  }
  await client.destroy().catch(() => {});
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

startEngine();
