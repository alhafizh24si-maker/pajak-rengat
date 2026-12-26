import { supabase } from '../lib/supabase';
import { templateCategories } from '../data/templates';

const unavailable = (message = 'Supabase belum dikonfigurasi. Isi VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY di .env.local') => ({
  data: null,
  error: new Error(message),
});

// ═══════════════════════════════════════════════════
// HELPER & UTILS
// ═══════════════════════════════════════════════════

export function generateSessionId() {
  return 'sess_' + Date.now() + '_' + Math.random().toString(36).substring(2, 9);
}

const validateText = (text) => {
  if (!text || typeof text !== 'string') {
    return { isValid: false, error: 'Text harus string non-empty' };
  }
  const trimmed = text.trim();
  if (!trimmed) {
    return { isValid: false, error: 'Text tidak boleh kosong atau hanya whitespace' };
  }
  if (trimmed.length > 5000) {
    return { isValid: false, error: 'Text terlalu panjang (max 5000 karakter)' };
  }
  return { isValid: true, sanitized: trimmed };
};

const validateSessionId = (sessionId) => {
  if (!sessionId || typeof sessionId !== 'string' || sessionId.trim() === '') {
    return { isValid: false, error: 'Session ID tidak valid' };
  }
  return { isValid: true };
};

const validateRole = (role) => {
  const validRoles = ['user', 'bot', 'admin', 'system'];
  if (!validRoles.includes(role)) {
    return { isValid: false, error: `Role harus salah satu: ${validRoles.join(', ')}` };
  }
  return { isValid: true };
};

const priorityToInt = (val) => {
  if (typeof val === 'number' && !Number.isNaN(val)) return val;
  const s = String(val || '').toUpperCase().trim();
  if (s === 'P1') return 10;
  if (s === 'P2') return 5;
  if (s === 'P3') return 3;
  if (s === 'P4') return 1;
  const parsed = Number.parseInt(s, 10);
  return Number.isNaN(parsed) ? 5 : parsed;
};

const intToPriorityLabel = (val) => {
  if (typeof val === 'string' && /^P[1-4]$/i.test(val.trim())) return val.trim().toUpperCase();
  const num = Number(val);
  if (Number.isNaN(num)) return 'P3';
  if (num >= 8) return 'P1';
  if (num >= 4) return 'P2';
  return 'P3';
};

const normalizeTemplate = (row) => ({
  id: row.id,
  category: row.category || 'Umum',
  title: row.title || '',
  priority: intToPriorityLabel(row.priority),
  priorityValue: typeof row.priority === 'number' ? row.priority : priorityToInt(row.priority),
  tags: Array.isArray(row.keywords) ? row.keywords : (Array.isArray(row.tags) ? row.tags : []),
  usageCount: Number(row.use_count ?? row.usage_count ?? row.usageCount ?? 0),
  template: row.content || row.template || '',
  isFavorite: Boolean(row.is_favorite ?? row.isFavorite),
});

// ═══════════════════════════════════════════════════
// SESSION MANAGEMENT (Disesuaikan dengan ChatBot.jsx)
// ═══════════════════════════════════════════════════

export async function createChatSession(sessionId, metadata = {}) {
  if (!supabase) return unavailable();
  try {
    const { data, error } = await supabase
      .from('chat_sessions')
      .insert([{
        session_id: sessionId,
        status: 'active',
        channel: metadata.source || 'web_widget',
        primary_category: metadata.category || 'Lainnya',
        message_count: 0,
        matched_count: 0,
        unmatched_count: 0,
        started_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }])
      .select()
      .single();

    return { data, error };
  } catch (err) {
    console.error('[createChatSession] Exception:', err);
    return { data: null, error: err };
  }
}

export async function getChatSession(sessionId) {
  if (!supabase) return unavailable();
  try {
    const { data, error } = await supabase
      .from('chat_sessions')
      .select('*')
      .eq('session_id', sessionId)
      .maybeSingle();

    return { data, error };
  } catch (err) {
    console.error('[getChatSession] Exception:', err);
    return { data: null, error: err };
  }
}

export async function updateChatSession(sessionId, updateData = {}) {
  if (!supabase || !sessionId) return unavailable();
  try {
    // Gunakan upsert dengan onConflict: 'session_id' (menggunakan HTTP POST)
    // untuk mencegah error CORS preflight "Method PATCH is not allowed"
    const { data, error } = await supabase
      .from('chat_sessions')
      .upsert({
        session_id: sessionId,
        ...updateData,
        updated_at: new Date().toISOString()
      }, { onConflict: 'session_id' });

    return { data, error };
  } catch (err) {
    console.warn('[updateChatSession] Handled:', err?.message || err);
    return { data: null, error: err };
  }
}

export async function ensureChatSession(sessionId, channel = 'web') {
  if (!supabase) return unavailable();
  return supabase.from('chat_sessions').upsert({
    session_id: sessionId,
    channel,
    status: 'active',
    started_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  }, { onConflict: 'session_id', ignoreDuplicates: true });
}

export async function endSession(sessionId, status = 'resolved') {
  if (!supabase || !sessionId) return unavailable();
  try {
    return await supabase.from('chat_sessions').upsert({
      session_id: sessionId,
      status,
      ended_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'session_id' });
  } catch (err) {
    console.warn('[endSession] Handled:', err?.message || err);
    return { data: null, error: err };
  }
}

// ═══════════════════════════════════════════════════
// MESSAGE LOGGING (Dengan Fitur Auto Increment Counter)
// ═══════════════════════════════════════════════════

export async function logChatMessage(arg1, roleArg, textArg, confidenceScoreArg = null, metadataArg = {}) {
  if (!supabase) return unavailable();

  // Flexible Parameters: Memungkinkan pemanggilan berjenis Objek (dari ChatBot.jsx) atau Posisional
  let sessionId, role, text, confidenceScore, metadata;

  if (typeof arg1 === 'object' && arg1 !== null) {
    sessionId = arg1.sessionId;
    role = arg1.role;
    text = arg1.text;
    confidenceScore = arg1.confidenceScore || null;
    metadata = {
      category: arg1.category,
      priority: arg1.priority,
      status: arg1.status,
      isTemplateUsed: arg1.isTemplateUsed,
      templateId: arg1.templateId,
    };
  } else {
    sessionId = arg1;
    role = roleArg;
    text = textArg;
    confidenceScore = confidenceScoreArg;
    metadata = metadataArg;
  }

  // ✅ VALIDASI 1: Session ID
  const sessionValidation = validateSessionId(sessionId);
  if (!sessionValidation.isValid) {
    console.warn(`[logChatMessage] ${sessionValidation.error}`, { sessionId });
    return { data: null, error: new Error(sessionValidation.error) };
  }

  // ✅ VALIDASI 2: Text Message
  const textValidation = validateText(text);
  if (!textValidation.isValid) {
    console.warn(`[logChatMessage] ${textValidation.error}`, { text: text?.substring(0, 50) });
    return { data: null, error: new Error(textValidation.error) };
  }

  // ✅ VALIDASI 3: Role
  const roleValidation = validateRole(role);
  if (!roleValidation.isValid) {
    console.warn(`[logChatMessage] ${roleValidation.error}`, { role });
    return { data: null, error: new Error(roleValidation.error) };
  }

  try {
    const templateId = metadata.templateId || null;
    const isUuid = (val) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val);
    const messageData = {
      session_id: sessionId,
      role,
      text: textValidation.sanitized,
      content: textValidation.sanitized,
      created_at: new Date().toISOString(),
      confidence_score: typeof confidenceScore === 'number' ? confidenceScore : null,
      category: metadata.category || null,
      priority: metadata.priority || null,
      message_status: metadata.status || 'received',
      is_template_used: Boolean(metadata.isTemplateUsed),
      // Hanya sertakan template_id jika merupakan format UUID valid (mencegah error Postgres: uuid = text)
      ...(isUuid(templateId) ? { template_id: templateId } : {}),
    };

    // 1. Simpan pesan baru ke tabel chat_messages
    const { data, error } = await supabase.from('chat_messages').insert(messageData);

    if (error) {
      console.error(`[logChatMessage] Database error:`, error);
      return { data: null, error };
    }

    // 2. ⚡ PERBAIKAN: Hitung & Update message_count di chat_sessions
    const { data: currentSession } = await supabase
      .from('chat_sessions')
      .select('message_count, matched_count, unmatched_count')
      .eq('session_id', sessionId)
      .maybeSingle();

    if (currentSession) {
      const isMatched = role === 'bot' && (metadata.isTemplateUsed || (confidenceScore && confidenceScore > 0));
      const isUnmatched = role === 'bot' && !isMatched;

      await supabase
        .from('chat_sessions')
        .update({
          message_count: (currentSession.message_count || 0) + 1,
          matched_count: isMatched ? (currentSession.matched_count || 0) + 1 : (currentSession.matched_count || 0),
          unmatched_count: isUnmatched ? (currentSession.unmatched_count || 0) + 1 : (currentSession.unmatched_count || 0),
          updated_at: new Date().toISOString()
        })
        .eq('session_id', sessionId);
    }

    return { data, error: null };
  } catch (exception) {
    console.error(`[logChatMessage] Exception:`, exception);
    return { data: null, error: exception };
  }
}

// ═══════════════════════════════════════════════════
// NOTIFICATIONS & ESCALATION
// ═══════════════════════════════════════════════════

export async function createNotification(notificationData = {}) {
  if (!supabase) return unavailable();
  try {
    const { data, error } = await supabase.from('notifications').insert([{
      event_type: notificationData.eventType || 'info',
      session_id: notificationData.sessionId || null,
      title: notificationData.title || '',
      message: notificationData.message || '',
      channels: notificationData.channels || ['push'],
      created_at: new Date().toISOString()
    }]);

    if (error) console.error('[createNotification] Database Error:', error);
    return { data, error };
  } catch (err) {
    console.error('[createNotification] Exception:', err);
    return { data: null, error: err };
  }
}

// ═══════════════════════════════════════════════════
// TEMPLATES, DASHBOARD & REALTIME
// ═══════════════════════════════════════════════════

export async function processMessage(sessionId, text, channel = 'web') {
  if (!supabase) throw new Error('Supabase belum dikonfigurasi');
  const { data, error } = await supabase.rpc('process_chat_message', { p_session_id: sessionId, p_message: text, p_channel: channel });
  if (error) throw error;
  const result = Array.isArray(data) ? data[0] : data;
  if (!result || result.error || !result.text?.trim()) {
    throw new Error(result?.error || 'RPC tidak mengembalikan jawaban');
  }
  return {
    ...result,
    text: result.text.trim(),
    category: result.category || null,
  };
}

async function callTemplatesApi(payload) {
  if (typeof fetch !== 'function') {
    return { fallback: true };
  }

  try {
    const response = await fetch('/api/templates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const contentType = response.headers.get('content-type') || '';
    const result = contentType.includes('application/json')
      ? await response.json().catch(() => ({}))
      : {};

    if (!response.ok) {
      if (
        result?.fallbackToClient ||
        response.status === 404 ||
        response.status === 501 ||
        !contentType.includes('application/json')
      ) {
        return { fallback: true };
      }
      return {
        fallback: false,
        error: new Error(result?.error || `Gagal memproses template (HTTP ${response.status})`),
      };
    }

    return { fallback: false, payload: result, error: null };
  } catch {
    return { fallback: true };
  }
}

export async function getTemplates({ search = '', category = 'Semua', favorite = false } = {}) {
  const apiRes = await callTemplatesApi({ action: 'list', search, category, favorite });
  if (!apiRes.fallback) {
    if (apiRes.error) {
      return { templates: [], error: apiRes.error };
    }
    const rows = (apiRes.payload?.templates || apiRes.payload?.data || []).map(normalizeTemplate);
    const q = String(search || '').trim().toLowerCase();
    const filtered = rows.filter((item) => {
      if (category && category !== 'Semua' && item.category !== category) return false;
      if (favorite && !item.isFavorite) return false;
      if (q) {
        const haystack = `${item.title} ${item.template} ${item.category}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
    return { templates: filtered, error: null };
  }

  if (!supabase) {
    return { templates: [], error: new Error('Supabase belum dikonfigurasi.') };
  }

  try {
    let query = supabase
      .from('templates')
      .select('*')
      .eq('is_active', true)
      .order('created_at', { ascending: false });

    if (search && search.trim()) {
      const q = search.trim();
      query = query.or(`title.ilike.%${q}%,content.ilike.%${q}%,category.ilike.%${q}%`);
    }
    if (category && category !== 'Semua') {
      query = query.eq('category', category);
    }
    if (favorite) {
      query = query.eq('is_favorite', true);
    }

    const { data, error } = await query;
    if (error) {
      return { templates: [], error };
    }
    return { templates: (data || []).map(normalizeTemplate), error: null };
  } catch (err) {
    return { templates: [], error: err };
  }
}

export async function updateTemplate(id, updates) {
  if (!id) return { data: null, error: new Error('ID template tidak valid') };

  const apiRes = await callTemplatesApi({ action: 'update', id, ...updates });
  if (!apiRes.fallback) {
    if (apiRes.error) {
      return { data: null, error: apiRes.error };
    }
    const row = apiRes.payload?.data || apiRes.payload?.template || null;
    return { data: row ? normalizeTemplate(row) : null, error: null };
  }

  if (!supabase) return unavailable();

  try {
    // Ambil row saat ini terlebih dahulu lalu gunakan upsert (HTTP POST) agar tidak memakai HTTP PATCH
    const { data: existing, error: fetchError } = await supabase
      .from('templates')
      .select('*')
      .eq('id', id)
      .single();

    if (fetchError || !existing) {
      return { data: null, error: fetchError || new Error('Template tidak ditemukan di Supabase.') };
    }

    const payload = {
      ...existing,
      id,
      updated_at: new Date().toISOString(),
    };
    if (updates.title !== undefined) payload.title = updates.title;
    if (updates.category !== undefined) payload.category = updates.category;
    if (updates.priority !== undefined) payload.priority = priorityToInt(updates.priority);
    if (updates.tags !== undefined) payload.keywords = updates.tags;
    if (updates.keywords !== undefined) payload.keywords = updates.keywords;
    if (updates.template !== undefined) payload.content = updates.template;
    if (updates.content !== undefined) payload.content = updates.content;
    if (updates.isFavorite !== undefined) payload.is_favorite = Boolean(updates.isFavorite);

    const { data, error } = await supabase
      .from('templates')
      .upsert(payload, { onConflict: 'id' })
      .select()
      .single();

    return { data: error || !data ? null : normalizeTemplate(data), error };
  } catch (err) {
    return { data: null, error: err };
  }
}

export async function getSessionMessages(sessionId) {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('chat_messages')
    .select('*')
    .eq('session_id', sessionId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function getAllCategories() {
  if (!supabase) return templateCategories;
  const { data, error } = await supabase.from('templates').select('category').eq('is_active', true);
  if (error || !data) return templateCategories;
  return ['Semua', ...new Set(data.map((row) => row.category).filter(Boolean))];
}

export async function createTemplate(template) {
  const title = (template.title || '').trim();
  const content = (template.content || template.template || '').trim();
  if (!title || !content) {
    return { data: null, error: new Error('Judul dan isi template wajib diisi.') };
  }

  // Gunakan UUID valid agar kompatibel baik dengan kolom id bertipe UUID maupun TEXT di Supabase
  const generatedId =
    template.id ||
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
      }));

  const keywords = Array.isArray(template.keywords)
    ? template.keywords
    : Array.isArray(template.tags)
      ? template.tags
      : [];

  const category = template.category || 'Umum';
  const priority = template.priority || 'P3';
  const isFavorite = Boolean(template.isFavorite);

  const apiRes = await callTemplatesApi({
    action: 'create',
    id: generatedId,
    title,
    category,
    content,
    keywords,
    priority,
    isFavorite,
  });
  if (!apiRes.fallback) {
    if (apiRes.error) {
      return { data: null, error: apiRes.error };
    }
    const row = apiRes.payload?.data || apiRes.payload?.template || null;
    return { data: row ? normalizeTemplate(row) : null, error: null };
  }

  if (!supabase) return unavailable();

  const now = new Date().toISOString();

  try {
    const { data, error } = await supabase
      .from('templates')
      .insert({
        id: generatedId,
        title,
        category,
        content,
        keywords,
        priority: priorityToInt(priority),
        use_count: 0,
        is_favorite: isFavorite,
        is_active: true,
        created_at: now,
        updated_at: now,
      })
      .select()
      .single();

    if (error) {
      return { data: null, error };
    }

    return { data: normalizeTemplate(data), error: null };
  } catch (err) {
    return { data: null, error: err };
  }
}

export async function deleteTemplate(id) {
  if (!id) return { data: null, error: new Error('ID template tidak valid') };

  const apiRes = await callTemplatesApi({ action: 'delete', id });
  if (!apiRes.fallback) {
    return { data: apiRes.payload?.data || null, error: apiRes.error || null };
  }

  if (!supabase) return unavailable();
  return supabase.from('templates').delete().eq('id', id);
}

export async function resetAllTemplates() {
  const apiRes = await callTemplatesApi({ action: 'reset' });
  if (!apiRes.fallback) {
    return { data: apiRes.payload?.data || null, error: apiRes.error || null };
  }

  if (!supabase) return unavailable();
  return supabase.from('templates').delete().not('id', 'is', null);
}

// ═══════════════════════════════════════════════════
// STATUS CHAT WHATSAPP (Kontrol Mode Bot <-> Human)
// ═══════════════════════════════════════════════════

export function normalizeWaSender(rawSender) {
  let digits = String(rawSender || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) {
    digits = '62' + digits.slice(1);
  }
  return digits;
}

export async function updateStatusChatMode(sender, status) {
  if (!supabase) return unavailable();
  const cleanSender = String(sender || '').trim();
  const cleanStatus = status === 'human' ? 'human' : 'bot';
  if (!cleanSender) return { data: null, error: new Error('Nomor sender tidak valid.') };

  const { data, error } = await supabase
    .from('status_chat')
    .upsert(
      {
        sender: cleanSender,
        status: cleanStatus,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'sender' }
    )
    .select()
    .single();

  return { data, error };
}

export async function deleteStatusChatRow(sender) {
  if (!supabase) return unavailable();
  const cleanSender = String(sender || '').trim();
  if (!cleanSender) return { data: null, error: new Error('Nomor sender tidak valid.') };
  return supabase.from('status_chat').delete().eq('sender', cleanSender);
}

export async function toggleFavorite(id, isFavorite) {
  if (!id) return { data: null, error: new Error('ID template tidak valid') };

  const apiRes = await callTemplatesApi({
    action: 'toggleFavorite',
    id,
    isFavorite: Boolean(isFavorite),
  });
  if (!apiRes.fallback) {
    if (apiRes.error) {
      return { data: null, error: apiRes.error };
    }
    const row = apiRes.payload?.data || apiRes.payload?.template || null;
    return { data: row ? normalizeTemplate(row) : null, error: null };
  }

  if (!supabase) return unavailable();

  try {
    const { data: existing, error: fetchError } = await supabase
      .from('templates')
      .select('*')
      .eq('id', id)
      .single();

    if (fetchError || !existing) {
      return { data: null, error: fetchError || new Error('Template tidak ditemukan di Supabase.') };
    }

    const { data, error } = await supabase
      .from('templates')
      .upsert(
        {
          ...existing,
          id,
          is_favorite: Boolean(isFavorite),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      )
      .select()
      .single();

    return { data: error || !data ? null : normalizeTemplate(data), error };
  } catch (err) {
    return { data: null, error: err };
  }
}

export async function submitSatisfactionSurvey({ sessionId, wpName = '', rating, feedback = '', tags = [] }) {
  if (!supabase) {
    return unavailable('Supabase belum aktif, survei tidak dapat disimpan ke database.');
  }
  try {
    const activeSessionId = sessionId || generateSessionId();
    const cleanWpName = String(wpName || '').trim() || null;
    const now = new Date().toISOString();
    const combinedFeedback = [
      Array.isArray(tags) && tags.length > 0 ? `[${tags.join(', ')}]` : '',
      feedback ? feedback.trim() : '',
    ]
      .filter(Boolean)
      .join(' ');

    const upsertPayload = {
      session_id: activeSessionId,
      csat_rating: rating,
      feedback: combinedFeedback || null,
      rated_at: now,
      updated_at: now,
    };
    if (cleanWpName) {
      upsertPayload.wp_name = cleanWpName;
    }

    const { data, error } = await supabase
      .from('chat_sessions')
      .upsert(upsertPayload, { onConflict: 'session_id' });

    if (error) {
      console.warn('[submitSatisfactionSurvey] Supabase upsert notice:', error?.message);
      return { data: null, error };
    }

    const respondentLabel = cleanWpName || 'Wajib Pajak';
    await supabase.from('chat_messages').insert([
      {
        session_id: activeSessionId,
        role: 'system',
        text: `⭐ ${respondentLabel} memberikan penilaian IKM: ${rating}/5 Bintang.${combinedFeedback ? ` Ulasan: "${combinedFeedback}"` : ''}`,
        content: `⭐ ${respondentLabel} memberikan penilaian IKM: ${rating}/5 Bintang.${combinedFeedback ? ` Ulasan: "${combinedFeedback}"` : ''}`,
        created_at: now,
        message_status: 'sent',
      },
    ]);

    return { data, error: null };
  } catch (err) {
    console.error('[submitSatisfactionSurvey] Exception:', err);
    return { data: null, error: err };
  }
}

export async function getDashboardStats(period = 30) {
  if (!supabase) throw new Error('Supabase belum dikonfigurasi');
  const isAll = String(period) === 'all';
  const since = isAll ? null : new Date(Date.now() - Number(period) * 86400000).toISOString();

  let sessionsQuery = supabase.from('chat_sessions').select('*').order('started_at', { ascending: false });
  if (since) sessionsQuery = sessionsQuery.gte('started_at', since);

  let botMsgQuery = supabase
    .from('chat_messages')
    .select('role, confidence_score, created_at, category, is_template_used')
    .eq('role', 'bot');
  if (since) botMsgQuery = botMsgQuery.gte('created_at', since);

  const [sessionsResult, botMsgResult, topTemplatesResult, countResult, statusChatResult] = await Promise.all([
    sessionsQuery,
    botMsgQuery,
    supabase.from('templates').select('*').eq('is_active', true).order('use_count', { ascending: false }).limit(5),
    supabase.from('templates').select('id', { count: 'exact', head: true }).eq('is_active', true),
    supabase.from('status_chat').select('*').order('updated_at', { ascending: false }).limit(20),
  ]);

  const firstError = [sessionsResult, botMsgResult, topTemplatesResult, countResult].find((r) => r.error)?.error;
  if (firstError) throw firstError;

  const waDevices = statusChatResult?.error ? [] : (statusChatResult?.data || []);

  const sessions = sessionsResult.data || [];
  const botMessages = botMsgResult.data || [];

  const totalUserMsg = sessions.reduce((sum, session) => sum + (session.message_count || 0), 0);
  const totalMatched = sessions.reduce((sum, session) => sum + (session.matched_count || 0), 0);
  const responseTimes = sessions.map((session) => session.first_response_ms).filter((v) => Number(v) > 0);

  // Distribusi kategori riil dari sesi & pesan bot
  const catMap = {};
  botMessages.forEach((event) => {
    if (event.category) catMap[event.category] = (catMap[event.category] || 0) + 1;
  });
  if (Object.keys(catMap).length === 0) {
    sessions.forEach((s) => {
      const cat = s.primary_category || 'Lainnya';
      catMap[cat] = (catMap[cat] || 0) + 1;
    });
  }

  // Distribusi kanal masuk (Website vs WhatsApp)
  const channelMap = {};
  sessions.forEach((session) => {
    const ch = session.channel || 'web';
    channelMap[ch] = (channelMap[ch] || 0) + 1;
  });

  // Tren 7 hari terakhir riil dari chat_sessions
  const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const dailyBuckets = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const isoDate = d.toISOString().slice(0, 10);
    dailyBuckets.push({
      dateKey: isoDate,
      label: dayNames[d.getDay()],
      count: 0,
    });
  }
  sessions.forEach((s) => {
    if (!s.started_at) return;
    const key = new Date(s.started_at).toISOString().slice(0, 10);
    const bucket = dailyBuckets.find((b) => b.dateKey === key);
    if (bucket) bucket.count += 1;
  });
  const maxDaily = Math.max(1, ...dailyBuckets.map((b) => b.count));
  const dailyTrend = dailyBuckets.map((b) => ({
    ...b,
    pct: b.count === 0 ? 4 : Math.max(12, Math.round((b.count / maxDaily) * 100)),
  }));

  // Perhitungan Indeks Kepuasan Masyarakat (IKM / CSAT Rating) murni dari Supabase
  const ratedSessions = sessions.filter((s) => s.csat_rating != null && Number(s.csat_rating) > 0);
  const totalRatings = ratedSessions.length;
  const sumRatings = ratedSessions.reduce((acc, s) => acc + Number(s.csat_rating), 0);
  const avgCsatNum = totalRatings > 0 ? sumRatings / totalRatings : 0;
  const avgCsat = totalRatings > 0 ? avgCsatNum.toFixed(1) : '0.0';

  const ratingDistribution = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  ratedSessions.forEach((s) => {
    const r = Math.min(5, Math.max(1, Math.round(Number(s.csat_rating))));
    ratingDistribution[r] = (ratingDistribution[r] || 0) + 1;
  });

  const recentFeedbacks = sessions
    .filter((s) => s.feedback && typeof s.feedback === 'string' && s.feedback.trim())
    .map((s) => ({
      sessionId: s.session_id,
      rating: Number(s.csat_rating) || 5,
      feedback: s.feedback,
      wpName: s.wp_name || 'Wajib Pajak',
      channel: s.channel || 'web',
      date: s.rated_at || s.updated_at || s.started_at,
    }))
    .slice(0, 10);

  const matchRateVal = totalUserMsg
    ? Math.min(100, Math.round((totalMatched / totalUserMsg) * 100))
    : 0;

  return {
    kpi: {
      totalSessions: { value: sessions.length, change: 0 },
      resolvedSessions: { value: sessions.filter((session) => session.status === 'resolved').length, change: 0 },
      matchRate: { value: matchRateVal, change: 0 },
      avgResponseTime: {
        value: responseTimes.length
          ? Math.round(responseTimes.reduce((sum, value) => sum + value, 0) / responseTimes.length)
          : 0,
        change: 0,
      },
      escalatedSessions: { value: sessions.filter((session) => session.status === 'escalated').length },
      csat: {
        score: avgCsat,
        total: totalRatings,
        percentage: totalRatings > 0 ? Math.min(100, Math.round((avgCsatNum / 5) * 100)) : 0,
        grade:
          totalRatings === 0
            ? 'Belum Ada Data'
            : avgCsatNum >= 4.5
              ? 'Sangat Baik (A)'
              : avgCsatNum >= 4.0
                ? 'Baik (B)'
                : 'Cukup (C)',
      },
    },
    dailyTrend,
    csatBreakdown: ratingDistribution,
    recentFeedbacks,
    categoryDistribution: Object.entries(catMap)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value),
    channelDistribution: Object.entries(channelMap).map(([name, value]) => ({
      name: name === 'web' || name === 'web_widget' ? 'Website' : name === 'whatsapp' ? 'WhatsApp' : name,
      value,
    })),
    sessions,
    waDevices,
    topTemplates: (topTemplatesResult.data || []).map(normalizeTemplate),
    totalTemplates: countResult.count || 0,
  };
}

let channelSeq = 0;
const uniqueChannel = (prefix) => `${prefix}:${Date.now()}:${++channelSeq}`;

export function subscribeToNewChats(callback) {
  if (!supabase) return null;
  return supabase
    .channel(uniqueChannel('public:chat_sessions'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_sessions' }, (payload) => callback(payload.new))
    .subscribe();
}

export function subscribeToNewMessages(callback) {
  if (!supabase) return null;
  return supabase
    .channel(uniqueChannel('public:chat_messages'))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, (payload) => callback(payload.new))
    .subscribe();
}

export function subscribeToTemplates(callback) {
  if (!supabase) return null;
  return supabase
    .channel(uniqueChannel('public:templates'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'templates' }, (payload) => callback(payload))
    .subscribe();
}

export function subscribeToStatusChat(callback) {
  if (!supabase) return null;
  return supabase
    .channel(uniqueChannel('public:status_chat'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'status_chat' }, (payload) => callback(payload))
    .subscribe();
}

export function subscribeToSessionMessages(sessionId, callback) {
  if (!supabase || !sessionId) return null;
  return supabase
    .channel(uniqueChannel(`session_msgs:${sessionId}`))
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'chat_messages',
        filter: `session_id=eq.${sessionId}`,
      },
      (payload) => callback(payload.new)
    )
    .subscribe();
}

export function subscribeToSessionStatus(sessionId, callback) {
  if (!supabase || !sessionId) return null;
  return supabase
    .channel(uniqueChannel(`session_status:${sessionId}`))
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'chat_sessions',
        filter: `session_id=eq.${sessionId}`,
      },
      (payload) => callback(payload.new)
    )
    .subscribe();
}

export function unsubscribe(channel) {
  if (supabase && channel) return supabase.removeChannel(channel);
  return Promise.resolve();
}