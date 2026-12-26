import { createClient } from '@supabase/supabase-js';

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

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed. Gunakan POST.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ error: 'Format body JSON tidak valid.' });
    }
  }

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(501).json({
      error: 'Konfigurasi server templates belum tersedia.',
      fallbackToClient: true,
    });
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const action = String(body?.action || 'list').trim();

  try {
    if (action === 'list') {
      const { data, error } = await supabaseAdmin
        .from('templates')
        .select('*')
        .eq('is_active', true)
        .order('created_at', { ascending: false });

      if (error) return res.status(400).json({ error: error.message });
      return res.status(200).json({ data: data || [] });
    }

    if (action === 'create') {
      const title = String(body?.title || '').trim();
      const content = String(body?.content || body?.template || '').trim();
      if (!title || !content) {
        return res.status(400).json({ error: 'Judul dan isi template wajib diisi.' });
      }

      const id = body?.id || crypto.randomUUID();
      const now = new Date().toISOString();
      const keywords = Array.isArray(body?.keywords)
        ? body.keywords
        : Array.isArray(body?.tags)
          ? body.tags
          : [];

      const { data, error } = await supabaseAdmin
        .from('templates')
        .insert({
          id,
          title,
          category: String(body?.category || 'Umum').trim(),
          content,
          keywords,
          priority: priorityToInt(body?.priority || 'P3'),
          use_count: 0,
          is_favorite: Boolean(body?.isFavorite),
          is_active: true,
          created_at: now,
          updated_at: now,
        })
        .select()
        .single();

      if (error) return res.status(400).json({ error: error.message });
      return res.status(200).json({ data });
    }

    if (action === 'update') {
      const id = String(body?.id || '').trim();
      if (!id) return res.status(400).json({ error: 'ID template tidak valid.' });

      const payload = {
        updated_at: new Date().toISOString(),
      };
      if (body?.title !== undefined) payload.title = String(body.title).trim();
      if (body?.category !== undefined) payload.category = String(body.category).trim();
      if (body?.priority !== undefined) payload.priority = priorityToInt(body.priority);
      if (body?.tags !== undefined) payload.keywords = body.tags;
      if (body?.keywords !== undefined) payload.keywords = body.keywords;
      if (body?.template !== undefined) payload.content = String(body.template).trim();
      if (body?.content !== undefined) payload.content = String(body.content).trim();
      if (body?.isFavorite !== undefined) payload.is_favorite = Boolean(body.isFavorite);

      const { data, error } = await supabaseAdmin
        .from('templates')
        .update(payload)
        .eq('id', id)
        .select()
        .single();

      if (error) return res.status(400).json({ error: error.message });
      return res.status(200).json({ data });
    }

    if (action === 'toggleFavorite') {
      const id = String(body?.id || '').trim();
      if (!id) return res.status(400).json({ error: 'ID template tidak valid.' });

      const { data, error } = await supabaseAdmin
        .from('templates')
        .update({
          is_favorite: Boolean(body?.isFavorite),
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .select()
        .single();

      if (error) return res.status(400).json({ error: error.message });
      return res.status(200).json({ data });
    }

    if (action === 'delete') {
      const id = String(body?.id || '').trim();
      if (!id) return res.status(400).json({ error: 'ID template tidak valid.' });

      const { error } = await supabaseAdmin.from('templates').delete().eq('id', id);
      if (error) return res.status(400).json({ error: error.message });
      return res.status(200).json({ success: true });
    }

    if (action === 'reset') {
      const { error } = await supabaseAdmin.from('templates').delete().not('id', 'is', null);
      if (error) return res.status(400).json({ error: error.message });
      return res.status(200).json({ success: true });
    }

    return res.status(400).json({ error: `Action tidak dikenal: ${action}` });
  } catch (err) {
    console.error('[api/templates] Exception:', err);
    return res.status(500).json({ error: err?.message || 'Kesalahan server templates.' });
  }
}
