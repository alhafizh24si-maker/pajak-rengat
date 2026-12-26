import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import './admin.css';
import {
  FiTrendingUp,
  FiBookOpen,
  FiDownload,
  FiMessageSquare,
  FiCheckCircle,
  FiTarget,
  FiSearch,
  FiEdit2,
  FiCopy,
  FiLogOut,
  FiArrowLeft,
  FiBell,
  FiUserCheck,
  FiCheck,
  FiTrash2,
  FiRefreshCw,
  FiDatabase,
  FiAlertTriangle,
  FiZap,
  FiSend,
} from 'react-icons/fi';
import { BsWhatsapp } from 'react-icons/bs';
import { RiGovernmentLine } from 'react-icons/ri';
import { isSupabaseConfigured, supabaseUrl } from '../../lib/supabase';
import { templateCategories } from '../../data/templates';
import {
  getDashboardStats,
  getTemplates,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  resetAllTemplates,
  toggleFavorite as toggleTemplateFavorite,
  subscribeToNewChats,
  subscribeToNewMessages,
  subscribeToTemplates,
  subscribeToStatusChat,
  updateStatusChatMode,
  deleteStatusChatRow,
  normalizeWaSender,
  unsubscribe,
} from '../../services/chatService';

const tabs = [
  { id: 'overview', label: 'Dashboard Kinerja', Icon: FiTrendingUp },
  { id: 'templates', label: 'Template Jawaban', Icon: FiBookOpen },
];

function formatDate(value) {
  if (!value) return '-';
  return new Date(value).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' });
}

const COUNSELING_TOPIC_MAP = {
  spt: 'Adakan Kelas Pajak Pelaporan SPT (Coretax/e-Filing) & sosialisasi penghapusan sanksi 100% KEP-239/PJ/2026.',
  efin: 'Buat materi singkat aktivasi/lupa EFIN online tanpa datang ke loket & bagikan via grup WA Wajib Pajak.',
  npwp: 'Sosialisasi pemadanan NIK-NPWP 16 digit, pendaftaran mandiri Coretax, dan solusi titik Maps Seksi Pengawasan.',
  'e-billing': 'Bimtek pembuatan Kode Billing mandiri (PHTB jual beli tanah & PPh Final UMKM 0,5% sesuai PP 20/2026).',
  konsultasi: 'Fokuskan materi tanya jawab terkait regulasi baru 2026 (PP 20/2026 UMKM & PMK 71/2026 utang pajak).',
  'konsultasi ai': 'Evaluasi pertanyaan bebas terbanyak di chatbot AI untuk dijadikan konten edukasi ringan di Instagram/WA.',
  layanan: 'Publikasikan info prosedur SKB (maks. 3 hari kerja) serta jam pelayanan TPT KPP Pratama Rengat.',
  keamanan: 'Perkuat edukasi anti-penipuan file APK mengatasnamakan DJP dan tegaskan seluruh layanan gratis (Rp 0).',
};

function getCounselingRecommendation(categoryName) {
  const key = String(categoryName || '').toLowerCase().trim();
  return (
    COUNSELING_TOPIC_MAP[key] ||
    'Sampaikan edukasi umum hak & kewajiban perpajakan serta pemanfaatan portal resmi Coretax DJP.'
  );
}

function personalizeTemplateText(rawText, recipientName) {
  const base = (rawText || '').replace(/\*\*/g, '\n').trim();
  const cleanName = (recipientName || '').trim();
  if (!cleanName) return base;

  let replaced = base
    .replace(/\{\{\s*nama\s*\}\}/gi, cleanName)
    .replace(/Yth\.\s*Wajib Pajak,?/i, `Yth. Bapak/Ibu ${cleanName},`)
    .replace(/Halo\s*Bapak\/Ibu\s*,/i, `Halo Bapak/Ibu ${cleanName},`);

  if (replaced === base && !/Yth\.|Halo/i.test(base.slice(0, 25))) {
    replaced = `Yth. Bapak/Ibu ${cleanName},\n\n${base}`;
  }
  return replaced;
}

function toWhatsAppFormat(text) {
  return String(text || '')
    .replace(/\*\*(.+?)\*\*/g, '*$1*')
    .replace(/^#{1,6}\s+(.+)$/gm, '*$1*')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeWaPhone(rawPhone) {
  let digits = String(rawPhone || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) digits = '62' + digits.slice(1);
  return digits;
}

class TabErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, errorInfo) {
    console.error('Tab render error:', error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="ad-error-boundary p-8 text-center bg-white rounded-xl border border-red-200 shadow-sm max-w-xl mx-auto my-8">
          <div className="text-3xl mb-3">⚠️</div>
          <h3 className="text-lg font-bold text-gray-800 mb-2">Terjadi kendala pada tab ini</h3>
          <p className="text-sm text-gray-500 mb-4">{this.state.error?.message || 'Gagal memuat komponen.'}</p>
          <button
            className="ad-primary-btn"
            onClick={() => this.setState({ hasError: false, error: null })}
          >
            Muat Ulang Tab
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// ── Tab 1: Dashboard Kinerja (Murni dari Supabase) ──
function OverviewTab({ period, setPeriod, stats, onStatusChatChanged }) {
  const [copiedPlan, setCopiedPlan] = useState(false);
  const [statusSearch, setStatusSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [updatingSender, setUpdatingSender] = useState(null);
  const [newSenderInput, setNewSenderInput] = useState('');
  const [newModeInput, setNewModeInput] = useState('human');
  const [isAddingSender, setIsAddingSender] = useState(false);

  const waDevices = stats?.waDevices || [];
  const filteredWaDevices = waDevices.filter((dev) => {
    const mode = String(dev.status || 'bot').toLowerCase() === 'human' ? 'human' : 'bot';
    const matchMode = statusFilter === 'all' || mode === statusFilter;
    const matchQuery = !statusSearch.trim() || String(dev.sender || '').includes(statusSearch.trim());
    return matchMode && matchQuery;
  });

  const handleChangeDeviceMode = async (sender, nextStatus) => {
    setUpdatingSender(sender);
    try {
      const { error } = await updateStatusChatMode(sender, nextStatus);
      if (error) throw error;
      if (onStatusChatChanged) await onStatusChatChanged();
    } catch (err) {
      alert('Gagal mengubah status chat di Supabase: ' + (err?.message || err));
    } finally {
      setUpdatingSender(null);
    }
  };

  const handleAddOrUpdateSender = async (e) => {
    e.preventDefault();
    const clean = normalizeWaSender(newSenderInput);
    if (!clean || clean.length < 8) {
      alert('Masukkan nomor WhatsApp yang valid (contoh: 082288336848 atau 6282288336848).');
      return;
    }
    setIsAddingSender(true);
    try {
      const { error } = await updateStatusChatMode(clean, newModeInput);
      if (error) throw error;
      setNewSenderInput('');
      if (onStatusChatChanged) await onStatusChatChanged();
    } catch (err) {
      alert('Gagal menyimpan nomor ke status_chat: ' + (err?.message || err));
    } finally {
      setIsAddingSender(false);
    }
  };

  const handleDeleteSender = async (sender) => {
    if (!window.confirm(`Hapus nomor +${sender} dari tabel status_chat?`)) return;
    setUpdatingSender(sender);
    try {
      const { error } = await deleteStatusChatRow(sender);
      if (error) throw error;
      if (onStatusChatChanged) await onStatusChatChanged();
    } catch (err) {
      alert('Gagal menghapus nomor dari status_chat: ' + (err?.message || err));
    } finally {
      setUpdatingSender(null);
    }
  };

  const dailyTrend = stats?.dailyTrend || [
    { label: 'Sen', count: 0, pct: 4 },
    { label: 'Sel', count: 0, pct: 4 },
    { label: 'Rab', count: 0, pct: 4 },
    { label: 'Kam', count: 0, pct: 4 },
    { label: 'Jum', count: 0, pct: 4 },
    { label: 'Sab', count: 0, pct: 4 },
    { label: 'Min', count: 0, pct: 4 },
  ];

  const categories = stats?.categoryDistribution || [];
  const totalCatCount = categories.reduce((sum, c) => sum + c.value, 0) || 1;
  const catColors = ['blue', 'yellow', 'green', 'gray'];

  const counselingTopics = categories.slice(0, 3).map((cat, idx) => ({
    rank: idx + 1,
    category: cat.name,
    count: cat.value,
    pct: Math.round((cat.value / totalCatCount) * 100),
    recommendation: getCounselingRecommendation(cat.name),
  }));

  const handleCopyCounselingPlan = async () => {
    if (counselingTopics.length === 0) return;
    const periodLabel = period === 'all' ? 'Semua Waktu' : `${period} Hari Terakhir`;
    const summaryText = [
      `*Rekomendasi Tema Penyuluhan KPP Pratama Rengat* (${periodLabel})`,
      '',
      ...counselingTopics.map(
        (item) =>
          `${item.rank}. *${item.category}* (${item.count} sesi · ${item.pct}%)\n   Saran: ${item.recommendation}`
      ),
    ].join('\n');
    await navigator.clipboard?.writeText(summaryText);
    setCopiedPlan(true);
    window.setTimeout(() => setCopiedPlan(false), 1800);
  };

  const handleExport = () => {
    try {
      const nowStr = new Date().toLocaleString('id-ID');
      const dateFile = new Date().toISOString().slice(0, 10);

      const rows = [];
      rows.push(['LAPORAN KINERJA LAYANAN CHATBOT & INDEKS KEPUASAN MASYARAKAT (IKM)']);
      rows.push(['KANTOR PELAYANAN PAJAK (KPP) PRATAMA RENGAT']);
      rows.push(['Tanggal Cetak', nowStr]);
      rows.push(['Periode Analisis', period === 'all' ? 'Semua Waktu' : `${period} Hari Terakhir`]);
      rows.push([]);

      rows.push(['=== 1. RINGKASAN INDIKATOR KINERJA UTAMA (KPI) ===']);
      rows.push(['Indikator', 'Nilai', 'Keterangan']);
      rows.push(['Total Sesi Chat', stats?.kpi?.totalSessions?.value ?? 0, 'Data Supabase chat_sessions']);
      rows.push(['Sesi Selesai (Resolved)', stats?.kpi?.resolvedSessions?.value ?? 0, 'Diselesaikan Mandiri/Petugas']);
      rows.push(['Match Rate (Kecocokan)', `${stats?.kpi?.matchRate?.value ?? 0}%`, 'Tingkat Kecocokan Jawaban']);
      rows.push([
        'Rata-rata Waktu Respons',
        stats?.kpi?.avgResponseTime?.value
          ? `${(stats.kpi.avgResponseTime.value / 1000).toFixed(1)}s`
          : '0s',
        'Kecepatan Respons Pertama',
      ]);
      rows.push(['Total Template Aktif', stats?.totalTemplates ?? 0, 'Tersimpan di Supabase templates']);
      rows.push([]);

      rows.push(['=== 2. INDEKS KEPUASAN MASYARAKAT (IKM / CSAT) ===']);
      rows.push(['Skor Rata-rata IKM', `${stats?.kpi?.csat?.score || '0.0'} / 5.0`]);
      rows.push(['Persentase Kepuasan', `${stats?.kpi?.csat?.percentage ?? 0}%`]);
      rows.push(['Kategori Mutu Pelayanan', stats?.kpi?.csat?.grade || 'Belum Ada Data']);
      rows.push(['Total Responden Survei', stats?.kpi?.csat?.total ?? 0]);
      rows.push([]);

      rows.push(['=== 3. REKOMENDASI TEMA PENYULUHAN ===']);
      rows.push(['Prioritas', 'Topik Terbanyak', 'Jumlah', 'Rekomendasi Materi']);
      counselingTopics.forEach((item) => {
        rows.push([`Prioritas ${item.rank}`, item.category, `${item.count} (${item.pct}%)`, `"${item.recommendation}"`]);
      });
      rows.push([]);

      rows.push(['=== 4. ULASAN & MASUKAN WAJIB PAJAK TERBARU ===']);
      rows.push(['Nama / ID Sesi', 'Rating', 'Kanal', 'Ulasan & Tag', 'Tanggal']);
      (stats?.recentFeedbacks || []).forEach((fb) => {
        rows.push([
          fb.wpName || fb.sessionId || 'Wajib Pajak',
          `${fb.rating || 0} Bintang`,
          fb.channel === 'whatsapp' ? 'WhatsApp' : 'Website',
          `"${(fb.feedback || '-').replace(/"/g, '""')}"`,
          fb.date ? formatDate(fb.date) : '-',
        ]);
      });

      const csvContent = '\uFEFF' + rows.map((e) => e.join(';')).join('\r\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', `Laporan_KPI_IKM_KPP_Pratama_Rengat_${dateFile}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Export error:', err);
      alert('Terjadi kesalahan saat mengunduh laporan: ' + err.message);
    }
  };

  const totalSessionsVal = stats?.kpi?.totalSessions?.value ?? 0;
  const resolvedVal = stats?.kpi?.resolvedSessions?.value ?? 0;
  const matchRateVal = stats?.kpi?.matchRate?.value ?? 0;
  const avgRespVal = stats?.kpi?.avgResponseTime?.value
    ? `${(stats.kpi.avgResponseTime.value / 1000).toFixed(1)}s`
    : '0s';
  const csatScore = stats?.kpi?.csat?.score ?? '0.0';
  const csatTotal = stats?.kpi?.csat?.total ?? 0;
  const csatPct = stats?.kpi?.csat?.percentage ?? 0;
  const csatGrade = stats?.kpi?.csat?.grade ?? 'Belum Ada Data';

  return (
    <div className="ad-overview-tab max-w-7xl mx-auto">
      <div className="ad-overview-head flex justify-between items-end mb-6">
        <div>
          <h2 className="ad-overview-title text-2xl font-extrabold text-[#0A2540]">Ringkasan Kinerja</h2>
          <p className="ad-overview-subtitle text-sm text-gray-500 mt-1">
            Statistik real-time layanan chatbot & template jawaban yang tersimpan di Supabase.
          </p>
        </div>
        <div className="flex gap-4 items-center">
          <button onClick={handleExport} className="ad-export-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <FiDownload size={14} /> Unduh Laporan
          </button>
          <label className="ad-period flex items-center gap-2 text-sm font-semibold text-gray-600">
            <span>Periode:</span>
            <select
              value={period}
              onChange={(event) => setPeriod(event.target.value)}
              className="ad-period-select px-3 py-1.5 border rounded-lg bg-white outline-none focus:border-blue-500"
            >
              <option value="7">7 Hari Terakhir</option>
              <option value="30">30 Hari Terakhir</option>
              <option value="90">90 Hari Terakhir</option>
              <option value="all">Semua Waktu</option>
            </select>
          </label>
        </div>
      </div>

      <div className="ad-kpi-grid">
        {[
          [FiMessageSquare, totalSessionsVal, 'Sesi Chat', 'Data real-time Supabase'],
          [FiCheckCircle, resolvedVal, 'Sesi Selesai', `${totalSessionsVal ? Math.round((resolvedVal / totalSessionsVal) * 100) : 0}% rasio selesai`],
          [FiTarget, `${matchRateVal}%`, 'Match Rate', `${stats?.totalTemplates ?? 0} template aktif`],
          ['⚡', avgRespVal, 'Respons Pertama', 'Rata-rata waktu balas'],
          ['⭐', `${csatScore} / 5.0`, 'Indeks Kepuasan (IKM)', csatTotal > 0 ? `${csatGrade} · ${csatPct}%` : 'Belum ada responden'],
        ].map(([KpiIcon, value, label, subtext]) => (
          <div className="ad-kpi" key={label}>
            <span className="ad-kpi-icon" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              {typeof KpiIcon === 'string' ? KpiIcon : <KpiIcon size={18} />}
            </span>
            <strong>{value}</strong>
            <span>{label}</span>
            <small className={csatTotal > 0 && label.includes('IKM') ? 'good' : ''}>{subtext}</small>
          </div>
        ))}
      </div>

      <div className="ad-chart-grid">
        <div className="ad-panel ad-trend-panel">
          <div className="ad-panel-title">
            <strong>Tren sesi harian</strong>
            <span>7 hari terakhir (Supabase)</span>
          </div>
          <div className="ad-bars">
            {dailyTrend.map((day, index) => (
              <div className="ad-bar-col" key={day.dateKey || index}>
                <div className="ad-bar" style={{ height: `${day.pct}%` }} title={`${day.count} sesi`} />
                <small>{day.label}</small>
              </div>
            ))}
          </div>
        </div>

        <div className="ad-panel">
          <div className="ad-panel-title">
            <strong>Kategori pertanyaan</strong>
            <span>Distribusi Supabase</span>
          </div>
          {categories.length > 0 ? (
            <div className="ad-donut">
              <div className="ad-donut-ring">
                <strong>{matchRateVal}%</strong>
                <small>match</small>
              </div>
              <ul>
                {categories.slice(0, 4).map((cat, idx) => (
                  <li key={cat.name}>
                    <i className={catColors[idx % catColors.length]} />
                    {cat.name} <b>{Math.round((cat.value / totalCatCount) * 100)}%</b>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-gray-400">
              Belum ada data percakapan pada periode ini.
            </div>
          )}
        </div>
      </div>

      <div className="ad-panel ad-table-panel mb-6">
        <div className="ad-panel-title">
          <strong>Top template digunakan</strong>
          <span>{stats?.totalTemplates ?? 0} template aktif di Supabase</span>
        </div>
        <div className="ad-table">
          {stats?.topTemplates?.length ? (
            stats.topTemplates.map((template) => (
              <div key={template.id}>
                <span>{template.category}</span>
                <strong>{template.title}</strong>
                <b>{template.usageCount || 0}x</b>
              </div>
            ))
          ) : (
            <div className="py-5 text-center text-xs text-gray-400">
              Belum ada template di database Supabase. Tambahkan melalui menu <b>Template Jawaban</b>.
            </div>
          )}
        </div>
      </div>

      {/* PANEL REKOMENDASI TEMA PENYULUHAN (Untuk Petugas Penyuluh) */}
      <div className="ad-panel ad-table-panel mb-6">
        <div className="ad-panel-title">
          <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <FiZap size={15} color="#0056B3" /> Rekomendasi Tema Penyuluhan
          </strong>
          {counselingTopics.length > 0 ? (
            <button
              type="button"
              onClick={handleCopyCounselingPlan}
              className="ad-ghost-btn"
              style={{ padding: '4px 10px', fontSize: '11.5px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
            >
              <FiCopy size={12} /> {copiedPlan ? 'Ringkasan Tersalin!' : 'Salin Ringkasan'}
            </button>
          ) : (
            <span>Berdasarkan topik pertanyaan terbanyak</span>
          )}
        </div>
        <div className="ad-table">
          {counselingTopics.length > 0 ? (
            counselingTopics.map((item) => (
              <div key={item.category}>
                <span>Prioritas {item.rank} · {item.pct}%</span>
                <strong>{item.category} — {item.recommendation}</strong>
                <b>{item.count} sesi</b>
              </div>
            ))
          ) : (
            <div className="py-5 text-center text-xs text-gray-400">
              Belum ada data topik percakapan untuk menyusun rekomendasi penyuluhan.
            </div>
          )}
        </div>
      </div>

      {/* PANEL TABEL STATUS CHAT EDITABLE (Kontrol Bot AI <-> Human Mode di Supabase status_chat) */}
      <div className="ad-panel ad-table-panel mb-6">
        <div className="ad-panel-title" style={{ flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
              <BsWhatsapp size={15} color="#16A34A" /> Kontrol Mode Chatbot (Bot AI ↔ Human Mode)
            </strong>
            <span style={{ display: 'block', marginTop: '2px' }}>
              Kelola tabel <code>status_chat</code> Supabase secara langsung — ubah pengirim ke mode petugas manual atau kembalikan ke AI.
            </span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <input
              type="text"
              value={statusSearch}
              onChange={(e) => setStatusSearch(e.target.value)}
              placeholder="Cari nomor WA..."
              className="px-2.5 py-1.5 text-xs border border-gray-300 rounded-lg bg-white outline-none focus:border-blue-500"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-gray-300 rounded-lg bg-white outline-none focus:border-blue-500"
            >
              <option value="all">Semua ({waDevices.length})</option>
              <option value="bot">Mode Bot AI</option>
              <option value="human">Human Mode</option>
            </select>
          </div>
        </div>

        {/* Form Mini Tambah / Atur Nomor WhatsApp */}
        <form
          onSubmit={handleAddOrUpdateSender}
          className="flex flex-wrap items-center gap-2 p-3 mb-4 rounded-xl bg-slate-50 border border-slate-200"
        >
          <input
            type="text"
            value={newSenderInput}
            onChange={(e) => setNewSenderInput(e.target.value)}
            placeholder="Tambah / atur nomor WA (cth: 082288336848)"
            className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-blue-500"
          />
          <select
            value={newModeInput}
            onChange={(e) => setNewModeInput(e.target.value)}
            className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-semibold"
          >
            <option value="human">👤 Human Mode (Petugas)</option>
            <option value="bot">🤖 Mode Bot (AI)</option>
          </select>
          <button
            type="submit"
            disabled={isAddingSender}
            className="ad-primary-btn"
            style={{ padding: '7px 14px', fontSize: '12px' }}
          >
            {isAddingSender ? 'Menyimpan...' : '+ Simpan Status'}
          </button>
        </form>

        {/* Tabel Status Chat Editable */}
        <div className="overflow-x-auto">
          {filteredWaDevices.length > 0 ? (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <th className="py-2.5 px-3">Nomor Pengirim (sender)</th>
                  <th className="py-2.5 px-3">Status Aktif</th>
                  <th className="py-2.5 px-3">Edit Mode Langsung</th>
                  <th className="py-2.5 px-3">Terakhir Diperbarui</th>
                  <th className="py-2.5 px-3 text-right">Aksi Cepat</th>
                </tr>
              </thead>
              <tbody>
                {filteredWaDevices.map((dev) => {
                  const isHuman = String(dev.status || 'bot').toLowerCase() === 'human';
                  const isBusy = updatingSender === dev.sender;
                  return (
                    <tr key={dev.sender} className="border-b border-slate-100 hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-3 font-bold text-[#0A2540]">
                        <span className="inline-flex items-center gap-1.5">
                          <BsWhatsapp size={13} color="#16A34A" />
                          +{dev.sender}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-bold text-[11px] ${
                            isHuman
                              ? 'bg-amber-100 text-amber-800 border border-amber-300'
                              : 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                          }`}
                        >
                          {isHuman ? '👤 Human Mode' : '🤖 Mode Bot (AI)'}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <select
                          value={isHuman ? 'human' : 'bot'}
                          disabled={isBusy}
                          onChange={(e) => handleChangeDeviceMode(dev.sender, e.target.value)}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-semibold text-xs outline-none focus:border-blue-500 cursor-pointer"
                        >
                          <option value="bot">bot (Asisten AI)</option>
                          <option value="human">human (Petugas)</option>
                        </select>
                      </td>
                      <td className="py-3 px-3 text-slate-500">
                        {dev.updated_at ? formatDate(dev.updated_at) : '-'}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleChangeDeviceMode(dev.sender, isHuman ? 'bot' : 'human')}
                            className="px-3 py-1.5 rounded-lg font-bold text-[11px] transition-all cursor-pointer border"
                            style={{
                              backgroundColor: isHuman ? '#EFF6FF' : '#FFFBEB',
                              color: isHuman ? '#1D4ED8' : '#B45309',
                              borderColor: isHuman ? '#93C5FD' : '#FCD34D',
                            }}
                          >
                            {isBusy
                              ? 'Menyimpan...'
                              : isHuman
                                ? '🤖 Kembalikan ke Bot'
                                : '👤 Ubah ke Human Mode'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDeleteSender(dev.sender)}
                            title="Hapus baris dari status_chat"
                            className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                          >
                            <FiTrash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div className="py-5 text-center text-xs text-gray-400">
              {waDevices.length === 0
                ? 'Belum ada nomor WhatsApp tercatat di tabel status_chat.'
                : 'Nomor atau filter mode tidak ditemukan.'}
            </div>
          )}
        </div>
      </div>

      {/* PANEL INDEKS KEPUASAN MASYARAKAT (IKM / CSAT) */}
      <div className="ad-ikm-panel">
        <div className="ad-ikm-header">
          <div className="ad-ikm-title-area">
            <div className="ad-ikm-badge-title">
              <span className="ad-ikm-emblem" style={{ display: 'inline-flex', alignItems: 'center' }}>
                <RiGovernmentLine size={24} color="#0056B3" />
              </span>
              <h3 className="ad-ikm-title">Indeks Kepuasan Masyarakat (IKM)</h3>
              <span className="ad-ikm-score-tag">★ {csatScore} / 5.0</span>
            </div>
            <p className="ad-ikm-subtitle">
              Data survei penilaian layanan publik KPP Pratama Rengat dari tabel chat_sessions Supabase.
            </p>
          </div>
          <div className="ad-ikm-header-metrics">
            <div className="ad-ikm-metric-pill">
              <span>Mutu Pelayanan</span>
              <strong className="mutu">{csatGrade}</strong>
            </div>
            <div className="ad-ikm-metric-divider" />
            <div className="ad-ikm-metric-pill">
              <span>Tingkat Kepuasan</span>
              <strong className="persen">{csatPct}%</strong>
            </div>
          </div>
        </div>

        <div className="ad-ikm-grid">
          <div className="ad-ikm-hero-card">
            <div className="ad-ikm-big-number">{csatScore}</div>
            <div className="ad-ikm-stars-row">
              {[1, 2, 3, 4, 5].map((s) => (
                <span
                  key={s}
                  style={{
                    color: s <= Math.round(Number(csatScore)) ? '#FFC700' : '#E2E8F0',
                  }}
                >
                  ★
                </span>
              ))}
            </div>
            <div className="ad-ikm-hero-label">Skala Penilaian 1.0 s.d 5.0</div>
            <div className="ad-ikm-respondent-chip">Total {csatTotal} Wajib Pajak Menilai</div>
          </div>

          <div className="ad-ikm-bars-card">
            <div className="ad-ikm-sub-title">
              <span>Distribusi Rating Bintang</span>
              <small style={{ color: 'var(--ad-text-light)', fontSize: '11px', fontWeight: 'normal' }}>1 - 5 Bintang</small>
            </div>
            <div>
              {[5, 4, 3, 2, 1].map((star) => {
                const breakdown = stats?.csatBreakdown || { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
                const count = breakdown[star] || 0;
                const total = Object.values(breakdown).reduce((a, b) => a + b, 0);
                const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                return (
                  <div key={star} className="ad-ikm-bar-row">
                    <div className="ad-ikm-bar-label">
                      {star} <span>★</span>
                    </div>
                    <div className="ad-ikm-bar-track">
                      <div className={`ad-ikm-bar-fill star-${star}`} style={{ width: `${pct}%` }} />
                    </div>
                    <div className="ad-ikm-bar-pct">{pct}%</div>
                    <div className="ad-ikm-bar-count">({count})</div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="ad-ikm-feed-card">
            <div className="ad-ikm-sub-title">
              <span>Ulasan Terbaru Wajib Pajak</span>
              <span style={{ color: 'var(--ad-green)', fontSize: '11px', fontWeight: '700' }}>● Live Supabase</span>
            </div>
            <div className="ad-ikm-feed-list">
              {stats?.recentFeedbacks?.length ? (
                stats.recentFeedbacks.map((fb, idx) => (
                  <div key={fb.sessionId || idx} className="ad-ikm-feed-item">
                    <div className="ad-ikm-feed-top">
                      <span className="ad-ikm-feed-user">{fb.wpName}</span>
                      <span className="ad-ikm-feed-stars">{'★'.repeat(fb.rating)}</span>
                    </div>
                    <p className="ad-ikm-feed-text">"{fb.feedback}"</p>
                  </div>
                ))
              ) : (
                <div className="py-6 text-center text-xs text-gray-400">
                  Belum ada ulasan survei IKM dari Wajib Pajak.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Tab 2: Template Jawaban (Murni Terhubung ke Supabase + Reset + Tambah/Edit/Hapus) ──
function TemplatesTab({ onTemplatesChanged, isSupabaseReady }) {
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Semua');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [copied, setCopied] = useState(false);
  const [copiedWa, setCopiedWa] = useState(false);
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [editingTemplate, setEditingTemplate] = useState(null);
  const [isAddingNew, setIsAddingNew] = useState(false);
  const [newTemplateForm, setNewTemplateForm] = useState({
    title: '',
    category: 'SPT',
    priority: 'P2',
    tags: '',
    template: '',
  });

  const loadTemplates = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    const result = await getTemplates();
    if (result?.error) {
      setLoadError(result.error.message || 'Gagal memuat template dari Supabase.');
    } else {
      const list = result?.templates || [];
      setTemplates(list);
      setSelectedId((prev) => (prev && list.some((t) => t.id === prev) ? prev : list[0]?.id || null));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadTemplates();
    const channel = subscribeToTemplates(() => {
      loadTemplates();
    });
    return () => {
      unsubscribe(channel);
    };
  }, [loadTemplates]);

  const categories = useMemo(() => {
    const dynamicCats = templates.map((t) => t.category).filter(Boolean);
    return Array.from(new Set([...templateCategories, ...dynamicCats]));
  }, [templates]);

  const filtered = useMemo(() => {
    return templates.filter((template) => {
      if (!template) return false;
      const tagsString = Array.isArray(template.tags) ? template.tags.join(' ') : String(template.tags || '');
      const haystack = `${template.title || ''} ${template.category || ''} ${template.template || ''} ${tagsString}`.toLowerCase();
      const matchesSearch = haystack.includes(String(query || '').toLowerCase());
      const matchesCategory = category === 'Semua' || template.category === category;
      const matchesFavorite = !favoritesOnly || Boolean(template.isFavorite);
      return matchesSearch && matchesCategory && matchesFavorite;
    });
  }, [category, favoritesOnly, query, templates]);

  const selected = filtered.find((template) => template.id === selectedId) || filtered[0] || null;

  const handleToggleFavorite = async (tpl) => {
    if (!tpl) return;
    try {
      const nextFav = !tpl.isFavorite;
      const { error } = await toggleTemplateFavorite(tpl.id, nextFav);
      if (error) throw error;
      setTemplates((prev) => prev.map((t) => (t.id === tpl.id ? { ...t, isFavorite: nextFav } : t)));
    } catch (err) {
      alert('Gagal mengubah status favorit di Supabase: ' + (err.message || err));
    }
  };

  const copyTemplate = async () => {
    if (!selected) return;
    const formatted = personalizeTemplateText(selected.template, recipientName);
    await navigator.clipboard?.writeText(formatted);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const copyWhatsAppTemplate = async () => {
    if (!selected) return;
    const personalized = personalizeTemplateText(selected.template, recipientName);
    const waText = toWhatsAppFormat(personalized);
    await navigator.clipboard?.writeText(waText);
    setCopiedWa(true);
    window.setTimeout(() => setCopiedWa(false), 1800);
  };

  const sendViaWhatsApp = () => {
    if (!selected) return;
    const personalized = personalizeTemplateText(selected.template, recipientName);
    const waText = toWhatsAppFormat(personalized);
    const cleanPhone = normalizeWaPhone(recipientPhone);
    const url = cleanPhone
      ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(waText)}`
      : `https://wa.me/?text=${encodeURIComponent(waText)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleSaveEdit = async () => {
    if (!editingTemplate) return;
    if (!editingTemplate.title?.trim() || !editingTemplate.template?.trim()) {
      alert('Judul dan isi jawaban tidak boleh kosong.');
      return;
    }

    setIsSaving(true);
    try {
      const tagsArray = Array.isArray(editingTemplate.tags)
        ? editingTemplate.tags
        : String(editingTemplate.tags || '')
          .split(',')
          .map((t) => t.trim().replace(/^#/, ''))
          .filter(Boolean);

      const { data, error } = await updateTemplate(editingTemplate.id, {
        title: editingTemplate.title.trim(),
        category: editingTemplate.category,
        priority: editingTemplate.priority,
        tags: tagsArray,
        template: editingTemplate.template.trim(),
      });
      if (error) throw error;

      const updatedItem = data || { ...editingTemplate, tags: tagsArray };
      setTemplates((prev) => prev.map((t) => (t.id === editingTemplate.id ? updatedItem : t)));
      setEditingTemplate(null);
      if (onTemplatesChanged) onTemplatesChanged();
    } catch (err) {
      console.error('Failed to update template:', err);
      setIsSaving(false);
      alert('Gagal menyimpan perubahan ke Supabase: ' + (err.message || err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveNew = async () => {
    if (!newTemplateForm.title.trim()) {
      alert('Mohon masukkan judul template.');
      return;
    }
    if (!newTemplateForm.template.trim()) {
      alert('Mohon masukkan isi jawaban template.');
      return;
    }

    setIsSaving(true);
    try {
      const tagsArray = newTemplateForm.tags
        .split(',')
        .map((t) => t.trim().replace(/^#/, ''))
        .filter(Boolean);

      const payload = {
        title: newTemplateForm.title.trim(),
        category: newTemplateForm.category || 'Umum',
        content: newTemplateForm.template.trim(),
        keywords: tagsArray,
        priority: newTemplateForm.priority || 'P3',
        isFavorite: false,
      };

      const { data, error } = await createTemplate(payload);
      if (error) throw error;

      if (data) {
        setTemplates((prev) => [data, ...prev]);
        setSelectedId(data.id);
      }
      setIsAddingNew(false);
      setNewTemplateForm({ title: '', category: 'SPT', priority: 'P2', tags: '', template: '' });
      if (onTemplatesChanged) onTemplatesChanged();
      setIsSaving(false);
      alert('✓ Template berhasil disimpan ke database Supabase!');
    } catch (err) {
      console.error('Failed to create template:', err);
      setIsSaving(false);
      alert('Gagal menyimpan template ke Supabase: ' + (err.message || err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteTemplate = async (tpl) => {
    if (!tpl) return;
    if (!window.confirm(`Hapus template "${tpl.title}" dari database Supabase?`)) return;

    setIsSaving(true);
    try {
      const { error } = await deleteTemplate(tpl.id);
      if (error) throw error;
      const nextList = templates.filter((t) => t.id !== tpl.id);
      setTemplates(nextList);
      setSelectedId(nextList[0]?.id || null);
      if (onTemplatesChanged) onTemplatesChanged();
    } catch (err) {
      setIsSaving(false);
      alert('Gagal menghapus template di Supabase: ' + (err.message || err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetTemplates = async () => {
    if (
      !window.confirm(
        'Yakin ingin MENGOSONGKAN (menghapus semua) template di database Supabase?\n\nPerhatian: Semua template yang tersimpan akan terhapus permanen.'
      )
    ) {
      return;
    }

    setIsSaving(true);
    try {
      const { error } = await resetAllTemplates();
      if (error) throw error;
      setTemplates([]);
      setSelectedId(null);
      setEditingTemplate(null);
      if (onTemplatesChanged) onTemplatesChanged();
      setIsSaving(false);
      alert('✓ Seluruh template berhasil dikosongkan di Supabase.');
    } catch (err) {
      setIsSaving(false);
      alert('Gagal mengosongkan template di Supabase: ' + (err.message || err));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="ad-templates-tab max-w-7xl mx-auto h-full flex flex-col">
      {loadError && (
        <div className="mb-3 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <FiAlertTriangle size={15} />
            <span>Koneksi tabel <b>templates</b> Supabase bermasalah: {loadError}</span>
          </span>
          <button onClick={loadTemplates} className="underline font-bold cursor-pointer">
            Coba Muat Ulang
          </button>
        </div>
      )}

      <div className="ad-template-toolbar">
        <label className="ad-search">
          <span className="ad-search-icon absolute left-3 text-gray-400 flex items-center h-full">
            <FiSearch size={14} />
          </span>
          <input
            className="pl-8"
            placeholder="Cari template atau keyword..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <select value={category} onChange={(event) => setCategory(event.target.value)}>
          {categories.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <button
          className={`ad-filter-btn ${favoritesOnly ? 'active' : ''}`}
          onClick={() => setFavoritesOnly((value) => !value)}
        >
          ★ Favorit
        </button>
        <button
          className="ad-ghost-btn"
          onClick={loadTemplates}
          disabled={loading}
          title="Muat ulang data dari Supabase"
          style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
        >
          <FiRefreshCw size={13} /> Sync
        </button>
        <button
          className="ad-ghost-btn"
          onClick={handleResetTemplates}
          disabled={isSaving || !isSupabaseReady || templates.length === 0}
          title="Hapus & kosongkan seluruh daftar template di Supabase"
          style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', color: '#DC2626', borderColor: '#FECACA' }}
        >
          <FiTrash2 size={13} /> Kosongkan Semua
        </button>
        <button
          className="ad-primary-btn"
          onClick={() => {
            setIsAddingNew(true);
            setEditingTemplate(null);
          }}
        >
          ＋ Tambah Template
        </button>
      </div>

      <div className="ad-template-layout flex-1 overflow-hidden pb-4">
        <div className="ad-template-list overflow-y-auto h-full pr-2">
          {loading ? (
            <div className="p-8 text-center text-gray-400 text-sm">Memuat template dari Supabase...</div>
          ) : (
            <>
              {filtered.map((template) => (
                <button
                  className={`ad-template-item ${selected?.id === template.id ? 'selected' : ''}`}
                  key={template.id}
                  onClick={() => {
                    setSelectedId(template.id);
                    setIsAddingNew(false);
                    setEditingTemplate(null);
                  }}
                >
                  <span>
                    <b>
                      {template.isFavorite ? '★' : '☆'} {template.category || 'Umum'}
                    </b>
                    <em className={`ad-priority-badge priority-${String(template.priority || '').toLowerCase().trim()}`}>
                      {template.priority || 'P3'}
                    </em>
                  </span>
                  <strong>{template.title || 'Tanpa Judul'}</strong>
                  <small>{template.usageCount || 0} penggunaan · Supabase</small>
                </button>
              ))}
              {filtered.length === 0 && (
                <div className="ad-empty-state p-8 text-center text-gray-400 text-sm">
                  {templates.length === 0
                    ? 'Database template masih kosong (sudah direset). Klik "＋ Tambah Template" untuk membuat template baru.'
                    : 'Template tidak cocok dengan kata kunci pencarian.'}
                </div>
              )}
            </>
          )}
        </div>

        {isAddingNew && (
          <div className="ad-template-preview h-full overflow-y-auto p-6 bg-white rounded-xl flex flex-col gap-4 border border-blue-100 shadow-sm">
            <div className="flex justify-between items-center pb-2 border-b">
              <div>
                <h3 className="text-lg font-bold text-[#0A2540]">Tambah Template Jawaban Baru</h3>
                <p className="text-xs text-gray-500">Data akan langsung disimpan ke tabel public.templates di Supabase.</p>
              </div>
              <span className="text-xs bg-blue-50 text-blue-700 px-2.5 py-1 rounded font-semibold border border-blue-200">
                Simpan ke Supabase
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-gray-700">Kategori Layanan</span>
                <select
                  className="p-2 text-sm border border-gray-300 rounded-lg bg-white"
                  value={newTemplateForm.category}
                  onChange={(e) => setNewTemplateForm({ ...newTemplateForm, category: e.target.value })}
                >
                  {['SPT', 'e-Billing', 'NPWP', 'EFIN', 'Layanan', 'Keamanan', 'Konsultasi', 'Umum'].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-gray-700">Tingkat Prioritas</span>
                <select
                  className="p-2 text-sm border border-gray-300 rounded-lg bg-white"
                  value={newTemplateForm.priority}
                  onChange={(e) => setNewTemplateForm({ ...newTemplateForm, priority: e.target.value })}
                >
                  <option value="P1">P1 (Urgen / Prioritas Utama)</option>
                  <option value="P2">P2 (Standar / Sering Ditanyakan)</option>
                  <option value="P3">P3 (Informasi Umum)</option>
                </select>
              </label>
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-gray-700">Judul Template</span>
              <input
                type="text"
                className="p-2.5 text-sm border border-gray-300 rounded-lg focus:border-blue-500 outline-none"
                placeholder="Contoh: Panduan Lupa EFIN Wajib Pajak..."
                value={newTemplateForm.title}
                onChange={(e) => setNewTemplateForm({ ...newTemplateForm, title: e.target.value })}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-gray-700">Tags / Kata Kunci (pisahkan koma)</span>
              <input
                type="text"
                className="p-2 text-sm border border-gray-300 rounded-lg focus:border-blue-500 outline-none"
                placeholder="misal: efin, lupa, coretax, reset"
                value={newTemplateForm.tags}
                onChange={(e) => setNewTemplateForm({ ...newTemplateForm, tags: e.target.value })}
              />
            </label>
            <label className="flex flex-col gap-1 flex-1">
              <span className="text-xs font-semibold text-gray-700">Isi Jawaban Resmi</span>
              <textarea
                className="p-3 border border-gray-300 rounded-lg font-mono text-xs min-h-[220px] flex-1 focus:border-blue-500 outline-none leading-relaxed"
                placeholder="Tuliskan format jawaban lengkap dengan poin atau langkah-langkah..."
                value={newTemplateForm.template}
                onChange={(e) => setNewTemplateForm({ ...newTemplateForm, template: e.target.value })}
              />
            </label>
            <div className="flex gap-3 mt-auto pt-4 border-t border-gray-100">
              <button
                className="ad-primary-btn"
                onClick={handleSaveNew}
                disabled={isSaving}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <FiCheck size={14} /> {isSaving ? 'Menyimpan...' : 'Simpan ke Supabase'}
              </button>
              <button className="ad-ghost-btn" onClick={() => setIsAddingNew(false)} disabled={isSaving}>
                Batal
              </button>
            </div>
          </div>
        )}

        {selected && !editingTemplate && !isAddingNew && (
          <div className="ad-template-preview h-full overflow-y-auto">
            <div className="ad-preview-head">
              <div>
                <span>
                  {selected.id} · {selected.priority || 'P3'} · {selected.category || 'Umum'}
                </span>
                <h3>{selected.title}</h3>
              </div>
              <button
                className={`ad-star-btn ${selected.isFavorite ? 'active' : ''}`}
                onClick={() => handleToggleFavorite(selected)}
                aria-label="Toggle favorit"
                title={selected.isFavorite ? 'Hapus dari favorit' : 'Tandai favorit'}
              >
                ★
              </button>
            </div>
            <div className="ad-tags">
              {(Array.isArray(selected.tags) ? selected.tags : []).map((tag) => (
                <span key={tag}>#{tag}</span>
              ))}
            </div>

            {/* Alat Bantu Penyuluh: Sapaan Personal & Kirim WhatsApp */}
            <div className="grid grid-cols-2 gap-2.5 p-3 mb-3 rounded-xl bg-slate-50 border border-slate-200">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-bold text-slate-600">Nama Wajib Pajak (Opsional)</span>
                <input
                  type="text"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="cth: Bapak Budi"
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-blue-500"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-bold text-slate-600">No. WhatsApp Tujuan (Opsional)</span>
                <input
                  type="text"
                  value={recipientPhone}
                  onChange={(e) => setRecipientPhone(e.target.value)}
                  placeholder="cth: 081234567890"
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-green-500"
                />
              </label>
            </div>

            <pre style={{ whiteSpace: 'pre-wrap' }}>{personalizeTemplateText(selected.template, recipientName)}</pre>
            <div className="ad-preview-actions mt-auto pt-4 border-t border-gray-100 flex flex-wrap gap-2">
              <button className="ad-primary-btn" onClick={copyTemplate}>
                <FiCopy size={13} /> {copied ? 'Tersalin' : 'Copy Jawaban'}
              </button>
              <button
                className="ad-ghost-btn"
                onClick={copyWhatsAppTemplate}
                style={{ color: '#047857', borderColor: '#A7F3D0', backgroundColor: '#ECFDF5' }}
                title="Salin dengan format *tebal* siap tempel di WhatsApp"
              >
                <BsWhatsapp size={13} /> {copiedWa ? 'Format WA Tersalin!' : 'Copy Format WA'}
              </button>
              <button
                className="ad-ghost-btn"
                onClick={sendViaWhatsApp}
                style={{ color: '#FFFFFF', backgroundColor: '#16A34A', borderColor: '#16A34A' }}
                title="Buka WhatsApp dengan isi template ini"
              >
                <FiSend size={13} /> Kirim ke WA
              </button>
              <button
                className="ad-ghost-btn"
                onClick={() =>
                  setEditingTemplate({
                    ...selected,
                    tagsText: Array.isArray(selected.tags) ? selected.tags.join(', ') : '',
                    template: (selected.template || '').replace(/\*\*/g, '\n'),
                  })
                }
              >
                <FiEdit2 size={13} /> Edit
              </button>
              <button
                className="ad-ghost-btn"
                onClick={() => handleDeleteTemplate(selected)}
                disabled={isSaving}
                style={{ color: '#DC2626', borderColor: '#FECACA' }}
              >
                <FiTrash2 size={13} /> Hapus
              </button>
              <span>{selected.usageCount || 0} kali digunakan</span>
            </div>
          </div>
        )}

        {!selected && !editingTemplate && !isAddingNew && !loading && (
          <div className="ad-template-preview h-full flex flex-col items-center justify-center text-center p-8 text-gray-400">
            <FiBookOpen size={36} className="mb-3 text-gray-300" />
            <strong className="text-gray-600 text-base mb-1">Belum Ada Template Terpilih</strong>
            <p className="text-xs max-w-sm mb-4">
              Daftar template saat ini kosong atau belum dipilih. Klik tombol di bawah untuk menambah template pertama Anda ke Supabase.
            </p>
            <button
              className="ad-primary-btn"
              onClick={() => {
                setIsAddingNew(true);
                setEditingTemplate(null);
              }}
            >
              ＋ Tambah Template Pertama
            </button>
          </div>
        )}

        {editingTemplate && !isAddingNew && (
          <div className="ad-template-preview h-full overflow-y-auto p-6 bg-white rounded-xl flex flex-col gap-4">
            <h3 className="text-lg font-semibold">Edit Template Jawaban</h3>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-gray-700">Kategori</span>
                <select
                  className="p-2 text-sm border border-gray-300 rounded-lg bg-white"
                  value={editingTemplate.category || 'Umum'}
                  onChange={(e) => setEditingTemplate({ ...editingTemplate, category: e.target.value })}
                >
                  {['SPT', 'e-Billing', 'NPWP', 'EFIN', 'Layanan', 'Keamanan', 'Konsultasi', 'Umum'].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-gray-700">Prioritas</span>
                <select
                  className="p-2 text-sm border border-gray-300 rounded-lg bg-white"
                  value={editingTemplate.priority || 'P3'}
                  onChange={(e) => setEditingTemplate({ ...editingTemplate, priority: e.target.value })}
                >
                  <option value="P1">P1</option>
                  <option value="P2">P2</option>
                  <option value="P3">P3</option>
                </select>
              </label>
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium text-gray-700">Judul Template</span>
              <input
                type="text"
                className="p-2 border border-gray-300 rounded-lg"
                value={editingTemplate.title}
                onChange={(e) => setEditingTemplate({ ...editingTemplate, title: e.target.value })}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium text-gray-700">Tags / Kata Kunci (pisahkan koma)</span>
              <input
                type="text"
                className="p-2 border border-gray-300 rounded-lg"
                value={editingTemplate.tagsText ?? ''}
                onChange={(e) =>
                  setEditingTemplate({
                    ...editingTemplate,
                    tagsText: e.target.value,
                    tags: e.target.value
                      .split(',')
                      .map((t) => t.trim().replace(/^#/, ''))
                      .filter(Boolean),
                  })
                }
              />
            </label>
            <label className="flex flex-col gap-1 flex-1">
              <span className="text-sm font-medium text-gray-700">Isi Jawaban</span>
              <textarea
                className="p-3 border border-gray-300 rounded-lg font-mono text-sm min-h-[220px]"
                value={editingTemplate.template}
                onChange={(e) => setEditingTemplate({ ...editingTemplate, template: e.target.value })}
              />
            </label>
            <div className="flex gap-3 mt-auto pt-4 border-t border-gray-100">
              <button className="ad-primary-btn" onClick={handleSaveEdit} disabled={isSaving}>
                {isSaving ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
              <button className="ad-ghost-btn" onClick={() => setEditingTemplate(null)} disabled={isSaving}>
                Batal
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Main Dashboard Component ──
export default function AdminDashboard({ onBack }) {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState('overview');
  const [period, setPeriod] = useState('all');
  const [stats, setStats] = useState(null);
  const [dbError, setDbError] = useState('');
  const [notifications, setNotifications] = useState([]);

  const handleSignOut = async () => {
    if (window.confirm('Apakah Anda yakin ingin keluar dari panel admin?')) {
      await signOut();
      navigate('/login');
    }
  };

  const handleGoBack = () => {
    if (onBack) {
      onBack();
    } else {
      navigate('/');
    }
  };

  const fetchDashboard = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setStats(null);
      setDbError('URL & Anon Key Supabase baru belum diisi di file .env.local.');
      return;
    }

    try {
      const data = await getDashboardStats(period);
      setStats(data);
      setDbError('');
    } catch (error) {
      console.error('Supabase dashboard error:', error);
      setDbError(error?.message || 'Gagal menghubungkan ke Supabase.');
    }
  }, [period]);

  useEffect(() => {
    fetchDashboard();

    const sessionChannel = subscribeToNewChats(() => {
      fetchDashboard();
      setNotifications((prev) => [
        { id: Date.now(), text: 'Sesi percakapan baru tercatat di Supabase.', time: 'Baru saja', type: 'info' },
        ...prev.slice(0, 14),
      ]);
    });

    const messageChannel = subscribeToNewMessages(() => {
      fetchDashboard();
    });

    const templateChannel = subscribeToTemplates(() => {
      fetchDashboard();
    });

    const statusChatChannel = subscribeToStatusChat(() => {
      fetchDashboard();
    });

    return () => {
      unsubscribe(sessionChannel);
      unsubscribe(messageChannel);
      unsubscribe(templateChannel);
      unsubscribe(statusChatChannel);
    };
  }, [fetchDashboard]);

  const isConnected = isSupabaseConfigured && !dbError && Boolean(stats);

  return (
    <div className="ad-dashboard-root flex h-screen w-full bg-[#F4F7FA] font-sans overflow-hidden">
      {/* SIDEBAR KIRI (2 MENU: Dashboard Kinerja & Template Jawaban) */}
      <aside className="ad-sidebar w-[280px] bg-gradient-to-b from-[#0A2540] to-[#173459] flex flex-col shadow-2xl z-20 text-white shrink-0">
        <div className="ad-sidebar-header p-6 border-b border-white/10">
          <div className="ad-brand-row flex items-center gap-3 mb-1">
            <div className="ad-logo-badge w-8 h-8 bg-[#FFC700] rounded-lg flex items-center justify-center font-bold text-[#0A2540] shadow-lg">
              DJP
            </div>
            <div className="ad-brand-text">
              <span className="ad-brand-tag text-[#FFC700] text-[10px] font-bold uppercase tracking-[2px] block leading-none">
                Internal Tool
              </span>
              <h1 className="ad-brand-title text-xl font-extrabold tracking-tight mt-1 leading-none">
                Pusat Kontrol
              </h1>
            </div>
          </div>
          <p className="ad-brand-subtitle text-xs text-blue-200 mt-3 opacity-80">KPP Pratama Rengat</p>
        </div>

        <nav className="ad-sidebar-nav flex-1 px-4 py-6 space-y-2 overflow-y-auto">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`ad-nav-item w-full flex items-center gap-3 px-4 py-3 rounded-xl text-[13px] font-semibold transition-all ${activeTab === tab.id
                ? 'active bg-white/10 text-white shadow-inner border-l-4 border-[#FFC700]'
                : 'text-blue-200 hover:bg-white/5 hover:text-white border-l-4 border-transparent'
                }`}
            >
              <span className="ad-nav-icon text-lg flex items-center justify-center">
                <tab.Icon size={18} />
              </span>
              <span className="ad-nav-label">{tab.label}</span>
            </button>
          ))}
        </nav>

        <div className="ad-sidebar-footer p-5 border-t border-white/10 bg-black/10">
          <div className="ad-officer-info text-[11px] text-blue-300 mb-3 px-1">
            <div className="ad-officer-label flex items-center gap-1.5">
              <span className="ad-officer-dot"></span>
              <span>Petugas Aktif:</span>
            </div>
            <strong className="ad-officer-email text-white block truncate text-[13px] mt-0.5">
              {user?.user_metadata?.full_name || user?.email || 'Admin DJP'}
            </strong>
          </div>
          <button
            onClick={handleSignOut}
            className="ad-logout-btn w-full flex items-center justify-center gap-2 bg-red-500/10 text-red-300 border border-red-500/30 py-2.5 rounded-lg text-sm font-bold hover:bg-red-500 hover:text-white transition-all"
          >
            <FiLogOut size={15} /> Keluar Sistem
          </button>
        </div>
      </aside>

      {/* AREA KONTEN UTAMA */}
      <div className="ad-main-wrapper flex-1 flex flex-col min-w-0 bg-[#F8FAFC]">
        <header className="ad-header bg-white h-[72px] border-b border-gray-200 px-8 flex justify-between items-center shadow-sm shrink-0 z-10">
          <div className="ad-header-left flex items-center gap-5">
            <button
              onClick={handleGoBack}
              className="ad-back-btn flex items-center gap-2 text-gray-500 hover:text-gray-800 text-sm font-bold transition-colors bg-gray-50 hover:bg-gray-100 px-3 py-1.5 rounded-lg border"
            >
              <FiArrowLeft size={14} /> Portal Publik
            </button>
            <div className="ad-header-divider h-6 w-px bg-gray-300"></div>
            <h2 className="ad-header-title text-xl font-extrabold text-[#0A2540] flex items-center gap-2">
              {(() => {
                const CurIcon = tabs.find((t) => t.id === activeTab)?.Icon || FiTrendingUp;
                return (
                  <span className="ad-tab-icon flex items-center">
                    <CurIcon size={20} />
                  </span>
                );
              })()}
              <span>{tabs.find((t) => t.id === activeTab)?.label}</span>
            </h2>
          </div>

          <div className="ad-header-actions flex items-center gap-4">
            <div className="ad-notif-wrapper">
              <button className="ad-notif-bell flex items-center justify-center">
                <FiBell size={18} />
                {notifications.length > 0 && <span className="ad-notif-badge"></span>}
              </button>
              <div className="ad-notif-dropdown">
                <div className="ad-notif-header">Notifikasi Supabase</div>
                <div className="ad-notif-list">
                  {notifications.length === 0 ? (
                    <div className="p-4 text-center text-xs text-gray-400">Belum ada aktivitas baru</div>
                  ) : (
                    notifications.map((n) => (
                      <div key={n.id} className="ad-notif-item">
                        <span className="ad-notif-icon flex items-center">
                          <FiCheckCircle size={15} color="#0056B3" />
                        </span>
                        <div className="ad-notif-content">
                          <strong>{n.text}</strong>
                          <span className="ad-notif-time">{n.time}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {user?.user_metadata?.role === 'tamu' && (
              <span
                style={{
                  backgroundColor: '#FEF3C7',
                  border: '1px solid #FDE68A',
                  color: '#92400E',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  padding: '4px 10px',
                  borderRadius: '8px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <FiUserCheck size={13} /> Mode Tamu (Preview)
              </span>
            )}
            <div className="ad-header-status flex items-center gap-4 bg-gray-50 px-4 py-1.5 rounded-full border border-gray-100">
              <div className="ad-live-pill flex items-center gap-2 text-sm font-medium">
                <span className="ad-live-dot relative flex h-2.5 w-2.5">
                  {isConnected && (
                    <span className="ad-dot-ping animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
                  )}
                  <span
                    className={`ad-dot-solid relative inline-flex rounded-full h-2.5 w-2.5 ${isConnected ? 'bg-green-500' : 'bg-red-400'
                      }`}
                  ></span>
                </span>
                <span className={isConnected ? 'text-green-700' : 'text-red-600'}>
                  {isConnected ? 'Supabase Terhubung' : 'Supabase Belum Terhubung'}
                </span>
              </div>
              <span className="ad-status-sep text-gray-300">|</span>
              <span className="ad-update-time text-gray-500 text-xs font-medium">
                Update: {new Date().toLocaleTimeString('id-ID')}
              </span>
            </div>
          </div>
        </header>

        <main className="ad-content-main flex-1 overflow-x-hidden overflow-y-auto p-8 relative">
          {!isConnected && (
            <div className="max-w-7xl mx-auto mb-6 px-5 py-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center justify-between gap-4 shadow-sm">
              <div className="flex items-center gap-3">
                <FiDatabase size={18} className="text-amber-600 shrink-0" />
                <div>
                  <strong className="block text-sm">Koneksi Supabase Belum Aktif</strong>
                  <span>
                    {dbError || 'Silakan isi VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY di .env.local lalu jalankan skrip SUPABASE_REBUILD.sql.'}
                    {supabaseUrl ? ` (Target: ${supabaseUrl})` : ''}
                  </span>
                </div>
              </div>
              <button
                onClick={fetchDashboard}
                className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-bold hover:bg-amber-700 shrink-0 cursor-pointer"
              >
                Cek Ulang
              </button>
            </div>
          )}

          <TabErrorBoundary key={activeTab}>
            {activeTab === 'overview' && (
              <OverviewTab period={period} setPeriod={setPeriod} stats={stats} onStatusChatChanged={fetchDashboard} />
            )}
            {activeTab === 'templates' && (
              <TemplatesTab onTemplatesChanged={fetchDashboard} isSupabaseReady={isSupabaseConfigured} />
            )}
          </TabErrorBoundary>
        </main>
      </div>
    </div>
  );
}
