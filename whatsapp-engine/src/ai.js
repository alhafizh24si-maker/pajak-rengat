import { WA_MENU_GREETING } from './knowledge.js';

// Prioritaskan model aktif & cepat; model fallback otomatis jika kuota/versi berubah
const CANDIDATE_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-2.0-flash',
  'gemini-1.5-flash',
];

const SYSTEM_INSTRUCTION = `Anda adalah "Si Rengat", Asisten Virtual AI resmi untuk Kantor Pelayanan Pajak (KPP) Pratama Rengat, Direktorat Jenderal Pajak (DJP).
Tugas Anda adalah melayani dan menjawab pertanyaan Wajib Pajak melalui WhatsApp secara ramah, ringkas, solutif, dan akurat dalam Bahasa Indonesia.

ATURAN FORMAT WHATSAPP (WAJIB DIPATUHI):
1. Gunakan SATU bintang untuk huruf tebal, contoh: *teks tebal*. JANGAN gunakan dua bintang **teks**.
2. JANGAN gunakan tabel markdown. Gunakan poin-poin bullet (•) atau daftar angka.
3. Buat jawaban padat, jelas, dan nyaman dibaca di layar HP.
4. Ingatkan bahwa seluruh layanan perpajakan di KPP Pratama Rengat GRATIS (Rp 0).
5. Jika pengguna menanyakan beberapa poin pertanyaan sekaligus dalam satu pesan gabungan, jawab seluruh poin tersebut dalam SATU balasan terstruktur yang rapi.

INFORMASI KANTOR & LAYANAN KPP PRATAMA RENGAT:
• Alamat Kantor: Jalan Bupati Tulus No.9, Kampung Besar Kota, Kec. Rengat, Kabupaten Indragiri Hulu, Riau 29319.
• Wilayah Kerja Pengawasan: Kabupaten Indragiri Hulu (Inhu), Kabupaten Indragiri Hilir (Inhil), dan Kabupaten Kuantan Singingi (Kuansing).
• Jam Layanan Tatap Muka (TPT): Senin s.d. Jumat, pukul 08.00 - 16.00 WIB (Hari Kerja).
• Layanan Digital: Portal resmi Coretax DJP (pendaftaran NPWP/NITKU, pelaporan SPT Tahunan/Masa, pembuatan kode billing).
• Bantuan Petugas: Jika Wajib Pajak butuh bantuan petugas manusia (verifikasi EFIN/berkas khusus), arahkan mengetik angka *6*.

REGULASI & KEBIJAKAN PERPAJAKAN TERKINI (2026):
1. PP No. 20 Tahun 2026 (Perubahan PP 55/2022 - PPh Final UMKM 0,5%):
   • Subjek yang berhak tarif 0,5%: (a) Wajib Pajak Orang Pribadi (ada fasilitas bebas pajak s.d. omzet Rp 500 Juta/tahun), (b) Perseroan Perorangan (PT 1 Orang), dan (c) Koperasi.
   • Badan baru CV, Firma, dan PT Reguler TIDAK BERHAK memakai tarif 0,5% dan langsung dikenai tarif umum PPh Badan (Pasal 31E). Badan lama hanya berlaku hingga sisa masa berlakunya habis tanpa perpanjangan.
   • Pengecualian Pekerjaan Bebas Diperluas: Jasa kreator konten digital (influencer, selebgram, YouTuber, vlogger, blogger), penceramah, pengajar, moderator, dokter, notaris, akuntan, dan pengacara DILARANG menggunakan tarif 0,5% walau omzet di bawah Rp 4,8 Miliar (wajib tarif umum/NPPN).
   • Aturan Anti-Pecah Usaha: Omzet suami dan istri digabung, serta omzet Orang Pribadi dengan Perseroan Perorangan miliknya digabung untuk menguji batas Rp 4,8 Miliar/tahun.
   • Pasal 20A: Biaya suap dan gratifikasi dilarang dijadikan pengurang penghasilan bruto.

2. Penghapusan Sanksi Denda 100% (KEP-239/PJ/2026):
   • Pembebasan sanksi administrasi 100% untuk pelunasan pokok pajak kurang bayar SPT Tahunan (s.d. tahun pajak 2025) dan SPT Masa (s.d. September 2026) periode 8 Oktober s.d. 31 Desember 2026.
   • Pengurangan turun menjadi 50% pada Januari–Maret 2027 dan 25% pada April–Juni 2027.

3. Mekanisme Pembayaran Utang Pajak (PMK 71/2026):
   • Berlaku sejak 2 Oktober 2026: Setoran utang pajak memprioritaskan pelunasan POKOK UTANG PAJAK terlebih dahulu, bukan proporsional dengan denda.`;

/**
 * Konversi format Markdown standar (seperti **bold** atau [teks](url)) agar tampil rapi di WhatsApp
 */
export function formatForWhatsApp(text) {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(/\*\*(.+?)\*\*/g, '*$1*')
    .replace(/^#{1,6}\s+(.+)$/gm, '*$1*')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Fallback lokal cerdas berbasis regulasi resmi jika API Gemini sedang offline/limit
 */
export function getWhatsAppTaxFallback(query) {
  const q = (query || '').toLowerCase();

  if (
    q.includes('pp 20') ||
    q.includes('pp20') ||
    q.includes('umkm') ||
    q.includes('0,5') ||
    q.includes('0.5') ||
    q.includes('pecah usaha') ||
    q.includes('kreator') ||
    q.includes('influencer') ||
    q.includes('youtuber')
  ) {
    return `📌 *Ketentuan PPh Final UMKM 0,5% (PP No. 20 Tahun 2026)*

1. *Subjek Pajak yang Berhak:*
   • Wajib Pajak Orang Pribadi (fasilitas bebas pajak s.d. omzet Rp 500 Juta/tahun).
   • Perseroan Perorangan (PT 1 Orang).
   • Koperasi.
   _(Catatan: CV, Firma, dan PT Reguler baru tidak berhak tarif 0,5% dan langsung memakai tarif umum PPh Badan)_.

2. *Pekerjaan Bebas & Kreator Konten Dikecualikan:*
   • Influencer, YouTuber, selebgram, dokter, notaris, akuntan, dan pengacara wajib memakai tarif umum (NPPN/Pembukuan).

3. *Aturan Anti-Pecah Usaha:*
   • Omzet suami-istri maupun Orang Pribadi dengan PT Perorangan miliknya digabung untuk batas Rp 4,8 Miliar/tahun.

💡 Ketik *1B* jika ingin panduan kode billing PPh Final UMKM.`;
  }

  if (
    q.includes('sanksi') ||
    q.includes('denda') ||
    q.includes('kep-239') ||
    q.includes('kep 239') ||
    q.includes('pemutihan')
  ) {
    return `📌 *Program Penghapusan Sanksi Pajak 100% (KEP-239/PJ/2026)*

• *8 Okt s.d. 31 Des 2026:* Penghapusan sanksi denda *100% (Rp 0)* atas pelunasan pokok kurang bayar SPT Tahunan (s.d. 2025) & SPT Masa (s.d. Sept 2026).
• *Jan – Mar 2027:* Pengurangan denda *50%*.
• *Apr – Jun 2027:* Pengurangan denda *25%*.

Semua layanan konsultasi KPP Pratama Rengat *GRATIS (Rp 0)*.`;
  }

  if (q.includes('pmk 71') || q.includes('utang pajak') || q.includes('pokok utang')) {
    return `📌 *Aturan Pembayaran Utang Pajak (PMK 71/2026)*

Mulai 2 Oktober 2026, setoran pembayaran utang pajak diprioritaskan untuk melunasi *POKOK UTANG PAJAK* terlebih dahulu agar beban denda tidak terus bertambah.

Ketik *6* jika memerlukan bantuan petugas untuk pengecekan tagihan.`;
  }

  if (q.includes('alamat') || q.includes('lokasi') || q.includes('jam') || q.includes('buka') || q.includes('loket')) {
    return `🏛️ *Informasi Kantor KPP Pratama Rengat*

• *Alamat:* Jl. Bupati Tulus No.9, Kampung Besar Kota, Kec. Rengat, Kab. Indragiri Hulu, Riau 29319.
• *Wilayah Kerja:* Kab. Indragiri Hulu, Indragiri Hilir, dan Kuantan Singingi.
• *Jam Loket TPT:* Senin s.d. Jumat, pukul 08.00 – 16.00 WIB.
• *Biaya Layanan:* Seluruh layanan *GRATIS (Rp 0)*.`;
  }

  return `Terima kasih telah menghubungi *KPP Pratama Rengat* 👋\n\n` + WA_MENU_GREETING;
}

/**
 * Mengambil API key Gemini yang valid dari environment
 */
function getGeminiApiKey() {
  const rawKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '';
  return typeof rawKey === 'string' ? rawKey.trim().replace(/^["']|["']$/g, '') : '';
}

/**
 * Memanggil Google Gemini AI secara gratis via REST API untuk membalas chat WhatsApp
 */
export async function askGeminiWhatsApp(question, history = [], isMultiMessage = false) {
  const cleanQuestion = (question || '').trim().slice(0, 1500);
  if (!cleanQuestion) {
    return { text: WA_MENU_GREETING, model: 'menu-greeting' };
  }

  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    return { text: getWhatsAppTaxFallback(cleanQuestion), model: 'local-fallback' };
  }

  const contents = [];
  if (Array.isArray(history) && history.length > 0) {
    for (const item of history.slice(-6)) {
      if (!item || !item.text) continue;
      contents.push({
        role: item.role === 'model' ? 'model' : 'user',
        parts: [{ text: item.text.slice(0, 800) }],
      });
    }
  }

  const promptText = isMultiMessage
    ? `Wajib Pajak mengirim beberapa chat berurutan:\n${cleanQuestion}\n\nJawab seluruh pertanyaan tersebut dalam SATU balasan WhatsApp yang ramah, terstruktur, dan ringkas.`
    : cleanQuestion;

  contents.push({
    role: 'user',
    parts: [{ text: promptText }],
  });

  for (const modelName of CANDIDATE_MODELS) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: SYSTEM_INSTRUCTION }],
          },
          contents,
          generationConfig: {
            temperature: 0.65,
            maxOutputTokens: 900,
          },
        }),
        signal: AbortSignal.timeout(15000),
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        if (response.status === 400 && (errBody.includes('API_KEY_INVALID') || errBody.includes('API key not valid'))) {
          console.warn('⚠️ GEMINI_API_KEY tidak valid, beralih ke fallback lokal.');
          break;
        }
        continue;
      }

      const data = await response.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
      if (rawText.trim()) {
        return {
          text: formatForWhatsApp(rawText),
          model: modelName,
        };
      }
    } catch {
      continue;
    }
  }

  return {
    text: getWhatsAppTaxFallback(cleanQuestion),
    model: 'local-fallback',
  };
}
