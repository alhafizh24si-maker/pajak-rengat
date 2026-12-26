import React, { useState, useEffect, useCallback, useRef } from 'react';
import ChatHeader from './ChatHeader';
import ChatMessageList from './ChatMessageList';
import OptionButtons from './OptionButtons';
import ChatInput from './ChatInput';
import SatisfactionSurveyModal from './SatisfactionSurveyModal';
import { supabase } from '../../lib/supabase';
import {
  logChatMessage,
  createChatSession,
  updateChatSession,
  getChatSession,
  generateSessionId,
  createNotification,
  subscribeToSessionMessages,
  subscribeToSessionStatus,
  submitSatisfactionSurvey,
  unsubscribe,
} from '../../services/chatService';
import {
  searchKnowledge,
  detectFollowUp,
  fallbackResponses,
  knowledgeBase,
  detectCategory,
  detectPriority,
} from '../../lib/knowledgeBase';
import { askGemini } from '../../lib/gemini';

const INITIAL_GREETING = {
  sender: 'BOT',
  text: `Selamat datang di layanan Chatbot KPP Pratama Rengat 👋

Silakan ketik **angka menu** atau **pilih tombol** di bawah ini:

1. Kode Billing PPh Tanah / UMKM
2. Pelaporan SPT Masa PPN (PKP)
3. Status & Pengambilan SKB
4. Update Email & Nomor HP
5. Kendala Coretax & Pendaftaran NPWP
6. Hubungi Petugas`,
  timestamp: Date.now(),
};

const CONTEXT_TIMEOUT_MS = 5 * 60 * 1000;
const WA_ADMIN_NUMBER = '628125000213'; // 💬 Nomor resmi WhatsApp Helpdesk KPP Pratama Rengat

const formatTime = (date) =>
  (date instanceof Date ? date : new Date(date)).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

const ChatBot = ({ onMinimize, onClose, onClearChat, onNewBotMessage }) => {
  const [messages, setMessages] = useState([]);
  const [options, setOptions] = useState([]);
  const [isTyping, setIsTyping] = useState(false);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [lastMenuId, setLastMenuId] = useState(null);
  const [pendingClicks, setPendingClicks] = useState([]);
  const [hasError, setHasError] = useState(false);
  const [sessionId, setSessionId] = useState(null);
  // Mode live chat dengan petugas (aktif setelah pilih opsi 6 di web)
  const [isHumanMode, setIsHumanMode] = useState(false);

  // 🌟 State Survei Kepuasan Layanan (IKM / CSAT Rating)
  const [showSurvey, setShowSurvey] = useState(false);
  const [hasRated, setHasRated] = useState(false);

  const [breadcrumb, setBreadcrumb] = useState([{ id: null, label: 'Beranda' }]);
  const [context, setContext] = useState({
    lastTopic: null,
    lastIntent: null,
    followUpCount: 0,
    lastInteraction: null,
  });
  const [noMatchCount, setNoMatchCount] = useState(0);
  const contextTimerRef = useRef(null);
  const sessionInitialized = useRef(false);

  // 🛡️ ANTI-SPAM & MESSAGE CONSOLIDATION ENGINE
  const messageQueueRef = useRef([]);
  const debounceTimerRef = useRef(null);
  const isGeneratingRef = useRef(false);

  // ⚡ HELPER: Audio Notifikasi
  const playNotificationSound = useCallback(() => {
    if (document.visibilityState !== 'visible') {
      try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = ctx.createOscillator();
        osc.frequency.value = 800;
        osc.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.1);
      } catch (e) {
        console.error('AudioContext not supported');
      }
    }
  }, []);

  // ⚡ HELPER: Pengarah ke WhatsApp
  const redirectToWhatsApp = useCallback((customMessage) => {
    const cleanPhone = WA_ADMIN_NUMBER.replace(/[^0-9]/g, '');
    const defaultText = `Halo Admin KPP Pratama Rengat, saya memerlukan bantuan petugas langsung untuk Sesi: ${sessionId || '-'}`;
    const messageText = customMessage || defaultText;
    const encodedText = encodeURIComponent(messageText);
    const waUrl = `https://wa.me/${cleanPhone}?text=${encodedText}`;

    // Membuka WhatsApp di tab baru
    window.open(waUrl, '_blank');
  }, [sessionId]);

  const mockOptions = {
    null: [
      { id: 1, label: '1. Billing PPh Tanah / UMKM', action: 'reply', reply_text: `**📌 Layanan Kode Billing Pajak**\n\nSilakan ketik kode menu pilihan Anda:\n\n* **1A** : PPh Tanah / Jual Beli (PHTB)\n* **1B** : PPh Final UMKM (0,5%)\n* **1C** : Kehilangan Bukti Bayar / Cetak BPN`, category: 'e-Billing', priority: 'P3' },
      { id: 2, label: '2. Lapor SPT PPN (PKP)', action: 'reply', reply_text: '**📌 Pelaporan SPT Masa PPN (PKP)**\n\nPelaporan SPT Masa PPN dilakukan secara elektronik setiap bulan melalui portal Coretax pada navigasi berikut:\n\n👉 **Surat Pemberitahuan** > **Konsep SPT** > **PPN**', category: 'SPT', priority: 'P2' },
      { id: 3, label: '3. Status & Pengambilan SKB', action: 'reply', reply_text: '**📌 Informasi Surat Keterangan Bebas (SKB)**\n\n* **Jangka Waktu:** Maksimal 3 hari kerja.\n* **Pengambilan Fisik:** Ke TPT KPP Pratama Rengat membawa BPS.\n* **Pengiriman Online:** Diproses via WhatsApp jika domisili jauh.', category: 'Layanan', priority: 'P3' },
      { id: 4, label: '4. Update Email & No HP', action: 'reply', reply_text: `**📌 Pengubahan Email & Nomor HP Terdaftar**\n\nSilakan lengkapi data berikut:\n\n1. Nomor NIK / NPWP:\n2. Nama Lengkap:\n3. Email Baru (Aktif):\n4. Nomor HP Baru (Aktif):\n\n⚠️ **Wajib Lampirkan:** Foto KTP fisik dan Foto Selfie memegang KTP.`, category: 'Profil', priority: 'P2' },
      { id: 5, label: '5. Kendala Maps Coretax', action: 'reply', reply_text: '**📌 Solusi Kendala Seksi Pengawasan Kosong (Coretax)**\n\n* Pastikan Anda telah mengklik dan menentukan **titik lokasi alamat** pada **Peta (Maps)** yang tersedia.\n* Seksi Pengawasan akan terisi otomatis setelah lokasi ditentukan.', category: 'NPWP', priority: 'P3' },
      { id: 6, label: '6. Hubungi Petugas', action: 'human', reply_text: '🎧 **Layanan Helpdesk KPP Pratama Rengat**\n\nMenghubungkan Anda ke petugas kami via WhatsApp...', category: 'Konsultasi', priority: 'P2' },
    ],
    1: [
      { id: '1a', label: '1A. PPh Tanah (PHTB)', action: 'reply', reply_text: `**📌 Permohonan Kode Billing PPh Tanah (PHTB)**\n\nSilakan salin dan lengkapi data berikut:\n\n* Nama Wajib Pajak:\n* NIK (tanpa tanda baca):\n* NOP (tanpa tanda baca):\n* Alamat Objek Pajak:\n* Masa Pembayaran:\n* Nominal PPh:\n\nPetugas kami akan segera memproses kode billing Anda.`, category: 'e-Billing', priority: 'P2' },
      { id: '1b', label: '1B. PPh Final UMKM', action: 'reply', reply_text: `**📌 Permohonan Kode Billing PPh Final UMKM**\n\nSilakan salin dan lengkapi data berikut:\n\n* Nama Wajib Pajak:\n* NPWP / NIK:\n* Masa / Bulan Pajak:\n* Nominal Omzet / PPh:\n\n💡 *Tips:* Kode billing juga bisa dibuat mandiri via Coretax.`, category: 'e-Billing', priority: 'P3' },
      { id: '1c', label: '1C. Cetak Ulang BPN', action: 'reply', reply_text: '**📌 Penanganan Bukti Bayar (BPN) Hilang**\n\n1. **Cetak Mandiri:** Unduh via portal Coretax menu **Riwayat Pembayaran**.\n2. **Bantuan Petugas:** Informasikan NIK/NPWP dan Tanggal Pembayaran kepada kami.', category: 'e-Billing', priority: 'P3' },
    ]
  };

  useEffect(() => {
    const initSession = async () => {
      if (sessionInitialized.current) return;
      sessionInitialized.current = true;

      // Tandai channel sebagai 'web'
      localStorage.setItem('kpp_rengat_channel', 'web');

      const savedSession = localStorage.getItem('kpp_rengat_session_id');

      if (savedSession) {
        if (localStorage.getItem(`kpp_rengat_rated_${savedSession}`)) {
          setHasRated(true);
        }
        const { data: existingSession } = await getChatSession(savedSession);
        if (existingSession && existingSession.csat_rating != null) {
          setHasRated(true);
        }
        if (existingSession && existingSession.status === 'active') {
          setSessionId(savedSession);
          return;
        }
        // Jika sesi sebelumnya escalated, periksa apakah sesi masih baru (< 2 jam)
        if (existingSession && existingSession.status === 'escalated') {
          const updatedAt = existingSession.updated_at ? new Date(existingSession.updated_at).getTime() : 0;
          const isFresh = Date.now() - updatedAt < 2 * 60 * 60 * 1000;
          if (isFresh) {
            setSessionId(savedSession);
            setIsHumanMode(true);
            return;
          }
        }
      }

      const newSessionId = generateSessionId();
      await createChatSession(newSessionId, {
        category: 'Lainnya',
        source: 'web',
      });
      setSessionId(newSessionId);
      localStorage.setItem('kpp_rengat_session_id', newSessionId);
    };

    initSession();
  }, []);

  // ⚡ REAL-TIME: Berlangganan pesan masuk dari Petugas KPP (Admin Dashboard)
  useEffect(() => {
    if (!sessionId) return;

    const channel = subscribeToSessionMessages(sessionId, (newMsg) => {
      if (!newMsg || newMsg.role !== 'admin') return;

      const incomingOfficerMsg = {
        sender: 'PETUGAS',
        text: newMsg.text,
        timestamp: new Date(newMsg.created_at || Date.now()).getTime(),
        timeString: formatTime(new Date(newMsg.created_at || Date.now())),
      };

      setMessages((prev) => {
        // Cegah duplikasi pesan
        const exists = prev.some(
          (m) => m.text === incomingOfficerMsg.text && Math.abs((m.timestamp || 0) - incomingOfficerMsg.timestamp) < 2000
        );
        if (exists) return prev;
        return [...prev, incomingOfficerMsg];
      });

      // ✅ Aktifkan mode human jika belum aktif (petugas sudah merespons)
      setIsHumanMode(true);

      playNotificationSound();
      if (document.visibilityState !== 'visible') {
        document.title = '📩 Balasan Petugas KPP Pratama Rengat';
      }
      if (onNewBotMessage) onNewBotMessage();
    });

    return () => {
      if (channel) unsubscribe(channel);
    };
  }, [sessionId, playNotificationSound, onNewBotMessage]);

  // ⚡ REAL-TIME: Berlangganan status sesi (otomatis munculkan Survei IKM saat Admin klik "✓ Selesai")
  useEffect(() => {
    if (!sessionId) return;

    const statusChannel = subscribeToSessionStatus(sessionId, (updatedSession) => {
      if (!updatedSession) return;
      if (updatedSession.status === 'resolved' && !hasRated) {
        setIsHumanMode(false);
        const resolvedNotice = {
          sender: 'BOT',
          text: '✅ Percakapan telah diselesaikan oleh Petugas KPP Pratama Rengat.\n\nMohon luangkan waktu sejenak untuk mengisi **Survei Kepuasan Layanan (IKM)** di bawah ini demi peningkatan kualitas layanan kami 🙏',
          timestamp: Date.now(),
          timeString: formatTime(new Date()),
        };
        setMessages((prev) => {
          const exists = prev.some((m) => m.text && m.text.includes('diselesaikan oleh Petugas'));
          if (exists) return prev;
          return [...prev, resolvedNotice];
        });
        setShowSurvey(true);
      }
    });

    return () => {
      if (statusChannel) unsubscribe(statusChannel);
    };
  }, [sessionId, hasRated]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        document.title = 'KPP Pratama Rengat - AI Assistant Demo';
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, []);

  const fetchOptions = async (parentId) => {
    setHasError(false);
    const fallbackList = mockOptions[parentId] || [];

    try {
      if (!supabase) {
        setOptions(fallbackList);
        return;
      }

      let query = supabase.from('bot_options').select('*').eq('is_active', true).order('sort_order');
      if (parentId === null) {
        query = query.is('parent_id', null);
      } else {
        query = query.eq('parent_id', parentId);
      }

      const { data, error } = await query;

      if (error || !data || data.length === 0) {
        setOptions(fallbackList);
      } else {
        setOptions(data);
      }
    } catch (err) {
      console.warn('Gagal memuat bot_options, memakai fallback:', err);
      setOptions(fallbackList);
    }
  };

  useEffect(() => {
    const savedData = localStorage.getItem('kpp_rengat_chat_history');
    if (savedData) {
      try {
        const parsed = JSON.parse(savedData);
        const { messages: savedMessages, lastMenuId: savedLastMenu, lastActive, breadcrumb: savedBreadcrumb } = parsed;
        if (Date.now() - lastActive < 24 * 60 * 60 * 1000) {
          setMessages(savedMessages);
          setLastMenuId(savedLastMenu);
          if (savedBreadcrumb) setBreadcrumb(savedBreadcrumb);
          fetchOptions(savedLastMenu);
          return;
        }
      } catch (e) {
        console.error('Failed to parse history');
      }
    }
    const msg = { ...INITIAL_GREETING, timeString: formatTime(new Date()) };
    setMessages([msg]);
    fetchOptions(null);
  }, []);

  useEffect(() => {
    if (messages.length > 0) {
      localStorage.setItem('kpp_rengat_chat_history', JSON.stringify({
        messages,
        lastMenuId,
        breadcrumb,
        lastActive: Date.now(),
      }));
    }
  }, [messages, lastMenuId, breadcrumb]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      if (pendingClicks.length > 0) {
        const clicks = [...pendingClicks];
        setPendingClicks([]);
        clicks.forEach(opt => handleOptionClick(opt, true));
      }
    };
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [pendingClicks]);

  const addBotMessage = async (text, metadata = {}) => {
    const msg = { 
      sender: 'BOT', 
      text, 
      timestamp: Date.now(), 
      timeString: formatTime(new Date()) 
    };
    setMessages(prev => [...prev, msg]);
    playNotificationSound();

    if (document.visibilityState !== 'visible') {
      document.title = '📩 Pesan Baru — KPP Pratama Rengat';
    }
    if (onNewBotMessage) onNewBotMessage();

    if (sessionId) {
      logChatMessage({
        sessionId,
        role: 'bot',
        text,
        category: metadata.category || context.lastTopic || 'Lainnya',
        priority: metadata.priority || 'P4',
        status: 'answered',
        isTemplateUsed: metadata.isTemplateUsed || false,
        templateId: metadata.templateId || null,
      }).catch(err => console.warn('Supabase log error (bot):', err));
    }
  };

  const scheduleContextReset = () => {
    if (contextTimerRef.current) clearTimeout(contextTimerRef.current);
    contextTimerRef.current = setTimeout(() => {
      setContext({ lastTopic: null, lastIntent: null, followUpCount: 0, lastInteraction: null });
    }, CONTEXT_TIMEOUT_MS);
  };

  // 🛡️ FUNGSI EKSEKUSI RESPON KONSOLIDASI (1 BALASAN MENYELURUH UNTUK MENGATASI SPAM)
  const processConsolidatedChat = async (consolidatedText, isMultiMessage = false) => {
    isGeneratingRef.current = true;
    setIsTyping(true);

    try {
      const lower = consolidatedText.toLowerCase().trim();

      // 1. Deteksi apakah ini sapaan murni (seperti hanya mengetik "halo", "hai", "selamat pagi" tanpa pertanyaan)
      const cleanGreetingCheck = lower.replace(/[^a-z0-9\s]/g, ' ').trim();
      const isPureGreeting = fallbackResponses.greetings.some(g => {
        return cleanGreetingCheck === g || cleanGreetingCheck === `${g} bot` || cleanGreetingCheck === `${g} min` || cleanGreetingCheck === `${g} admin`;
      });

      if (isPureGreeting) {
        await addBotMessage(fallbackResponses.greetingResponse, { 
          category: 'Konsultasi', 
          priority: 'P4' 
        });
        fetchOptions(null);
        return;
      }

      // 2. Deteksi lanjutan topik kontekstual (follow-up)
      const followUp = detectFollowUp(consolidatedText, context);
      if (followUp) {
        const kbItem = knowledgeBase.find(k => k.id === followUp.topic || k.topic === followUp.topic);
        if (kbItem) {
          await addBotMessage(`(Lanjutan topik: ${kbItem.topic})\n\n${kbItem.answer}`, {
            category: kbItem.category || 'Konsultasi',
            priority: kbItem.priority || 'P3',
          });
          setContext(prev => ({
            ...prev,
            followUpCount: prev.followUpCount + 1,
            lastInteraction: Date.now(),
          }));
          scheduleContextReset();
          return;
        }
      }

      // 3. Deteksi Navigasi Menu Pasti (angka menu 1 s.d. 6 atau sub-menu 1a, 1b, dst.)
      const isStrictMenu = /^[1-6][a-c]?$/i.test(lower) || ['menu', 'layanan', 'opsi', 'pilihan'].includes(lower);
      
      if (isStrictMenu) {
        const result = searchKnowledge(consolidatedText);
        if (result.type === 'KNOWLEDGE_MATCH') {
          await addBotMessage(result.answer, {
            category: result.category || 'Konsultasi',
            priority: result.priority || 'P3',
            isTemplateUsed: true,
          });

          if (lower === '1') {
            setLastMenuId(1);
            fetchOptions(1);
            setBreadcrumb(prev => [...prev, { id: 1, label: '1. Billing PPh Tanah / UMKM' }]);
          }

          setContext({
            lastTopic: result.matchedId,
            lastIntent: result.matchedTopic,
            followUpCount: 0,
            lastInteraction: Date.now(),
          });
          setNoMatchCount(0);
          scheduleContextReset();
          return;
        }
      }

      // 4. INTEGRASI UTAMA GEMINI AI DENGAN MULTI-MESSAGE CONSOLIDATION
      try {
        const promptForAi = isMultiMessage
          ? `Wajib Pajak mengirimkan beberapa pertanyaan/pesan secara berurutan:\n${consolidatedText}\n\nMohon jawab seluruh poin pertanyaan tersebut dalam SATU jawaban yang ramah, padat, terstruktur, dan solutif (jangan terpisah-pisah).`
          : consolidatedText;

        const aiResponse = await askGemini(promptForAi, messages);
        await addBotMessage(aiResponse, {
          category: 'Konsultasi AI',
          priority: 'P3',
        });
      } catch (err) {
        console.error('Error invoking Gemini:', err);
        const result = searchKnowledge(consolidatedText);
        if (result.type === 'KNOWLEDGE_MATCH') {
          await addBotMessage(result.answer, {
            category: result.category || 'Konsultasi',
            priority: 'P3',
            isTemplateUsed: true,
          });
        } else {
          await addBotMessage('Maaf, saat ini asisten AI sedang dialihkan ke sistem cadangan. Silakan hubungi petugas via WhatsApp (0812-5000-213) atau pilih menu 1 s.d. 6.', {
            category: 'Konsultasi AI',
            priority: 'P3',
          });
        }
      }
      
      fetchOptions(null);
      setBreadcrumb([{ id: null, label: 'Beranda' }]);
    } catch (err) {
      console.error('Error in chat response pipeline:', err);
    } finally {
      isGeneratingRef.current = false;
      setIsTyping(false);

      // Jika ada pesan baru yang masuk saat bot sedang memproses jawaban
      if (messageQueueRef.current.length > 0) {
        const nextBatch = [...messageQueueRef.current];
        messageQueueRef.current = [];
        const nextUnique = Array.from(new Set(nextBatch.map(s => s.trim()))).filter(Boolean);
        if (nextUnique.length > 0) {
          setTimeout(() => {
            processConsolidatedChat(nextUnique.join('\n'), nextUnique.length > 1);
          }, 400);
        }
      }
    }
  };

  const handleFreeText = async (text) => {
    if (!text || !text.trim()) return;

    if (isOffline) {
      // Periksa kecocokan di knowledge base lokal sebelum menolak offline
      const localResult = searchKnowledge(text);
      if (localResult && localResult.type === 'KNOWLEDGE_MATCH') {
        const userMsg = { 
          sender: 'USER', 
          text, 
          timestamp: Date.now(), 
          timeString: formatTime(new Date()) 
        };
        setMessages(prev => [...prev, userMsg]);
        await addBotMessage(localResult.answer, {
          category: localResult.category || 'Konsultasi',
          priority: 'P3',
          isTemplateUsed: true,
        });
        return;
      }
      addBotMessage('Koneksi internet terputus. Asisten AI memerlukan koneksi internet untuk menjawab pertanyaan bebas.');
      return;
    }

    if (navigator.vibrate) navigator.vibrate(50);

    // Tampilkan pesan pengguna di layar obrolan seketika
    const userMsg = { 
      sender: 'USER', 
      text, 
      timestamp: Date.now(), 
      timeString: formatTime(new Date()) 
    };
    setMessages(prev => [...prev, userMsg]);

    const detectedCategory = detectCategory(text);
    const detectedPriority = detectPriority(text, detectedCategory);

    // Logging asinkron non-blocking agar tidak menghentikan flow jika Supabase lambat/gagal
    if (sessionId) {
      logChatMessage({
        sessionId,
        role: 'user',
        text,
        category: detectedCategory,
        priority: detectedPriority,
        status: 'received',
      }).catch(err => console.warn('Supabase log error (user):', err));

      updateChatSession(sessionId, {
        primary_category: detectedCategory,
      }).catch(err => console.warn('Supabase update session error:', err));
    }

    // ⚡ CEK MODE HUMAN: Jika sedang antrean / live chat dengan petugas manusia
    if (isHumanMode) {
      setIsTyping(false);
      if (sessionId) {
        createNotification({
          eventType: 'human_message',
          sessionId,
          title: 'Pesan Baru Wajib Pajak (Live Chat)',
          message: text.slice(0, 100),
        }).catch(err => console.warn('Supabase notification error:', err));
      }
      setMessages(prev => {
        const last = prev[prev.length - 1];
        if (last && last.isHumanWaitNotice) return prev;
        return [
          ...prev,
          {
            sender: 'BOT',
            text: '📨 Pesan Anda telah diteruskan ke antrean Petugas Loket/Helpdesk KPP Pratama Rengat. Petugas kami akan segera membalas di sini.\n\n*(Ingin jawaban instan otomatis? Klik tombol **"🤖 Kembali ke AI"** di bagian atas)*',
            timestamp: Date.now(),
            timeString: formatTime(new Date()),
            isHumanWaitNotice: true,
          }
        ];
      });
      return;
    }

    // 🛡️ ANTI-SPAM & MESSAGE CONSOLIDATION ENGINE
    // Jika AI sedang sibuk merespons, tampung ke queue
    if (isGeneratingRef.current) {
      messageQueueRef.current.push(text);
      return;
    }

    // Tambahkan pesan ke antrian konsolidasi
    messageQueueRef.current.push(text);
    setIsTyping(true);

    // Batalkan timer jika ada pesan baru dalam rentang debounce (800ms)
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(async () => {
      const rawBatch = [...messageQueueRef.current];
      messageQueueRef.current = [];

      if (rawBatch.length === 0) {
        setIsTyping(false);
        return;
      }

      // Saring duplikasi jika pengguna mengirim kata yang sama berulang kali (spam)
      const uniqueBatch = Array.from(new Set(rawBatch.map(s => s.trim()))).filter(Boolean);

      if (uniqueBatch.length === 0) {
        setIsTyping(false);
        return;
      }

      const consolidatedText = uniqueBatch.length === 1
        ? uniqueBatch[0]
        : uniqueBatch.join('\n');

      await processConsolidatedChat(consolidatedText, uniqueBatch.length > 1);
    }, 800);
  };

  const handleOptionClick = async (opt, fromQueue = false) => {
    // Batalkan debounce antrian teks jika pengguna beralih menekan tombol opsi
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
      messageQueueRef.current = [];
    }
    if (isOffline && !fromQueue) {
      // Jika offline dan tidak ada balasan lokal, baru masukkan antrean
      if (!opt.reply_text && !opt.replyText) {
        setPendingClicks(prev => [...prev, opt]);
        return;
      }
    }

    if (navigator.vibrate) navigator.vibrate(50);

    const userMsg = { 
      sender: 'USER', 
      text: opt.label, 
      timestamp: Date.now(), 
      timeString: formatTime(new Date()) 
    };
    setMessages(prev => [...prev, userMsg]);
    setIsTyping(true);

    if (sessionId) {
      logChatMessage({
        sessionId,
        role: 'user',
        text: opt.label,
        category: opt.category || 'Lainnya',
        priority: opt.priority || 'P4',
        status: 'received',
      }).catch(err => console.warn('Supabase log error (option):', err));

      updateChatSession(sessionId, {
        primary_category: opt.category || 'Lainnya',
      }).catch(err => console.warn('Supabase update session error:', err));
    }

    setBreadcrumb(prev => [...prev, { id: opt.id, label: opt.label }]);
    setContext({ lastTopic: null, lastIntent: null, followUpCount: 0, lastInteraction: null });

    const delay = Math.floor(Math.random() * (1200 - 600 + 1) + 600);

    setTimeout(async () => {
      try {
        const botResponseText = opt.reply_text || opt.replyText || 'Ini adalah balasan dari KPP Pratama Rengat.';

        await addBotMessage(
          botResponseText,
          { category: opt.category, priority: opt.priority }
        );

        // ⚡ LOGIKA ESCALATION: Pisahkan channel Web vs WhatsApp
        if (opt.action === 'human' || opt.id === 6 || opt.label.toLowerCase().includes('hubungi petugas')) {
          if (sessionId) {
            updateChatSession(sessionId, { status: 'escalated' }).catch(err => console.warn('Escalation update error:', err));
          }

          // Cek channel sesi saat ini dari localStorage atau default 'web'
          const currentChannel = localStorage.getItem('kpp_rengat_channel') || 'web';

          if (currentChannel === 'whatsapp') {
            // Sesi WhatsApp: redirect ke WA (perilaku lama)
            setTimeout(() => {
              redirectToWhatsApp(`Halo Admin KPP Pratama Rengat, saya butuh bantuan langsung mengenai menu '${opt.label}' (Sesi ID: ${sessionId})`);
            }, 1200);
          } else {
            // ✅ Sesi Web: JANGAN redirect ke WA. Aktifkan mode live chat dengan petugas.
            setIsHumanMode(true);
            // Tambahkan pesan status menunggu petugas
            const waitMsg = {
              sender: 'BOT',
              text: `✅ Anda berhasil terhubung dengan antrian helpdesk petugas KPP Pratama Rengat.\n\nSilakan ketik pertanyaan atau keluhan Anda. Petugas kami akan membalas sebentar lagi pada jam kerja (Senin–Jumat, 08.00–16.00 WIB).\n\n🔔 Pesan balasan petugas akan muncul langsung di sini.`,
              timestamp: Date.now() + 100,
              timeString: formatTime(new Date()),
              isStatus: true,
            };
            setMessages(prev => [...prev, waitMsg]);
            setOptions([]);
          }
          return;
        }

        if (opt.id) {
          setLastMenuId(opt.id);
          fetchOptions(opt.id);
        }
      } catch (err) {
        console.error('Error handling option click:', err);
      } finally {
        setIsTyping(false);
      }
    }, delay);
  };

  const handleBack = () => {
    if (breadcrumb.length <= 1) return;
    const newBreadcrumb = breadcrumb.slice(0, -1);
    const target = newBreadcrumb[newBreadcrumb.length - 1];
    setBreadcrumb(newBreadcrumb);
    setLastMenuId(target.id);
    fetchOptions(target.id);
  };

  const jumpToBreadcrumb = (idx) => {
    const newBreadcrumb = breadcrumb.slice(0, idx + 1);
    const target = newBreadcrumb[newBreadcrumb.length - 1];
    setBreadcrumb(newBreadcrumb);
    setLastMenuId(target.id);
    fetchOptions(target.id);
  };

  const handleSurveySubmit = async (surveyData) => {
    const targetSessionId = surveyData.sessionId || sessionId || generateSessionId();
    if (!sessionId) {
      setSessionId(targetSessionId);
      localStorage.setItem('kpp_rengat_session_id', targetSessionId);
    }

    const result = await submitSatisfactionSurvey({
      sessionId: targetSessionId,
      wpName: surveyData.wpName,
      rating: surveyData.rating,
      feedback: surveyData.feedback,
      tags: surveyData.tags,
    });
    if (result?.error) {
      throw result.error;
    }

    setHasRated(true);
    localStorage.setItem(`kpp_rengat_rated_${targetSessionId}`, 'true');
    const thankMsg = {
      sender: 'BOT',
      text: `⭐ Terima kasih${surveyData.wpName ? `, ${surveyData.wpName},` : ''} atas penilaian ${surveyData.rating}/5 Bintang Anda! Masukan Anda sangat berarti bagi peningkatan mutu layanan KPP Pratama Rengat.`,
      timestamp: Date.now(),
      timeString: formatTime(new Date()),
    };
    setMessages((prev) => [...prev, thankMsg]);
  };

  const handleClearChat = async () => {
    // Jika ada riwayat percakapan dan belum pernah memberi rating, tawarkan survei IKM terlebih dahulu
    if (messages.length > 2 && !hasRated && !showSurvey) {
      setShowSurvey(true);
      return;
    }

    localStorage.removeItem('kpp_rengat_chat_history');
    localStorage.removeItem('kpp_rengat_session_id');

    if (sessionId) {
      await updateChatSession(sessionId, { 
        status: 'resolved',
        resolution_time_ms: Date.now() - new Date().getTime(),
      });
    }

    setHasRated(false);
    setShowSurvey(false);
    setIsHumanMode(false);

    const msg = { ...INITIAL_GREETING, timeString: formatTime(new Date()) };
    setMessages([msg]);
    setLastMenuId(null);
    setBreadcrumb([{ id: null, label: 'Beranda' }]);
    setContext({ lastTopic: null, lastIntent: null, followUpCount: 0, lastInteraction: null });
    setNoMatchCount(0);

    const newSessionId = generateSessionId();
    await createChatSession(newSessionId, { source: 'web_widget' });
    setSessionId(newSessionId);
    localStorage.setItem('kpp_rengat_session_id', newSessionId);

    fetchOptions(null);
    if (onClearChat) onClearChat();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%', backgroundColor: '#F8F9FA', position: 'relative' }}>
      <ChatHeader
        onMinimize={onMinimize}
        onClose={onClose}
        onClearChat={handleClearChat}
        onOpenSurvey={() => setShowSurvey(true)}
      />

      {/* Banner Status Mode Live Chat Petugas */}
      {isHumanMode && (
        <div style={{
          padding: '6px 14px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          backgroundColor: '#EFF6FF',
          borderBottom: '1px solid #BFDBFE',
          zIndex: 10,
        }}>
          <span style={{ fontSize: '11px', color: '#1E40AF', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#10B981', display: 'inline-block' }}></span>
            Antrean Petugas Aktif
          </span>
          <button
            onClick={() => {
              setIsHumanMode(false);
              fetchOptions(null);
              addBotMessage('Mode bantuan petugas diakhiri. Asisten AI KPP Pratama Rengat siap melayani pertanyaan Anda kembali.');
            }}
            style={{
              padding: '3px 8px',
              fontSize: '11px',
              borderRadius: '12px',
              backgroundColor: '#FFFFFF',
              border: '1px solid #93C5FD',
              color: '#1D4ED8',
              cursor: 'pointer',
              fontWeight: '600',
            }}
          >
            🤖 Kembali ke AI
          </button>
        </div>
      )}

      {/* Modal Popup Survei Kepuasan Layanan (IKM) */}
      <SatisfactionSurveyModal
        isOpen={showSurvey}
        sessionId={sessionId}
        onSubmit={handleSurveySubmit}
        onClose={() => setShowSurvey(false)}
      />

      <ChatMessageList
        messages={messages}
        isTyping={isTyping}
        isOffline={isOffline}
        hasError={hasError}
        onRetry={() => fetchOptions(lastMenuId)}
      />

      {breadcrumb.length > 1 && (
        <div style={{
          padding: '5px 16px',
          fontSize: '11px',
          color: '#64748B',
          borderTop: '1px solid #E2E8F0',
          display: 'flex',
          alignItems: 'center',
          gap: '2px',
          flexWrap: 'wrap',
          backgroundColor: '#FAFAFA',
        }}>
          {breadcrumb.map((crumb, idx) => (
            <span key={`${crumb.id ?? 'root'}-${idx}`} style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
              {idx > 0 && <span style={{ color: '#94A3B8', margin: '0 2px' }}>›</span>}
              <span
                onClick={() => idx < breadcrumb.length - 1 && jumpToBreadcrumb(idx)}
                style={{
                  cursor: idx < breadcrumb.length - 1 ? 'pointer' : 'default',
                  color: idx < breadcrumb.length - 1 ? '#0056B3' : '#64748B',
                  textDecoration: idx < breadcrumb.length - 1 ? 'underline' : 'none',
                  textUnderlineOffset: '2px',
                }}
              >
                {crumb.label}
              </span>
            </span>
          ))}
        </div>
      )}

      <div style={{ backgroundColor: '#F8F9FA' }}>
        {breadcrumb.length > 1 && (
          <button
            onClick={handleBack}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '5px 14px',
              margin: '8px 12px 0',
              background: 'transparent',
              border: '1px solid #E2E8F0',
              borderRadius: '16px',
              color: '#0056B3',
              fontSize: '12px',
              cursor: 'pointer',
              transition: 'background 0.15s',
            }}
            onMouseOver={e => e.currentTarget.style.background = 'rgba(0,86,179,0.06)'}
            onMouseOut={e => e.currentTarget.style.background = 'transparent'}
          >
            ← Kembali
          </button>
        )}
        <OptionButtons
          options={options}
          onOptionClick={handleOptionClick}
          disabled={isTyping || isOffline || hasError}
        />
      </div>

      <ChatInput
        onSend={handleFreeText}
        disabled={isTyping && !isHumanMode}
        isHumanMode={isHumanMode}
        placeholder={isHumanMode ? 'Ketik pesan Anda untuk petugas...' : undefined}
      />
    </div>
  );
};

export default ChatBot; 