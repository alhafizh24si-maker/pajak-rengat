import { createClient } from '@supabase/supabase-js';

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

  const email = String(body?.email || '').trim().toLowerCase();
  const password = String(body?.password || '').trim();
  const fullName = String(body?.full_name || body?.nama || email.split('@')[0] || 'Petugas DJP').trim();
  const nip = String(body?.nip || '-').trim();
  const role = String(body?.role || 'petugas').trim();

  if (!email || !email.includes('@')) {
    return res.status(400).json({ error: 'Format email/Gmail tidak valid.' });
  }
  if (!password || password.length < 6) {
    return res.status(400).json({ error: 'Kata sandi minimal 6 karakter.' });
  }

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(501).json({
      error: 'Server registrasi langsung belum dikonfigurasi.',
      fallbackToClient: true,
    });
  }

  try {
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // 1. Buat akun di auth.users dengan email_confirm: true (bebas email rate limit & langsung bisa login)
    const { data: createdData, error: createErr } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        role,
        nip,
      },
    });

    if (createErr) {
      const msg = String(createErr.message || '');
      if (msg.toLowerCase().includes('already') || createErr.status === 422) {
        return res.status(409).json({
          error: 'Email ini sudah terdaftar. Silakan langsung gunakan menu Masuk.',
        });
      }
      return res.status(400).json({
        error: msg || 'Gagal mendaftarkan akun ke Supabase Auth.',
      });
    }

    const createdUser = createdData?.user;
    if (!createdUser?.id) {
      return res.status(500).json({ error: 'User berhasil dibuat namun ID tidak dikembalikan.' });
    }

    // 2. Pastikan data masuk ke public.users_role
    const { error: roleErr } = await supabaseAdmin.from('users_role').upsert(
      {
        id: createdUser.id,
        role,
        nama: fullName,
        nip,
      },
      { onConflict: 'id' }
    );
    if (roleErr) {
      console.warn('[api/register] users_role upsert notice:', roleErr.message);
    }

    // 3. Sinkronkan ke public.staff_members jika belum ada
    const { data: existingStaff } = await supabaseAdmin
      .from('staff_members')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    if (!existingStaff) {
      const { error: staffErr } = await supabaseAdmin.from('staff_members').insert({
        id: createdUser.id,
        email,
        name: fullName,
        nip,
        role: role === 'admin' ? 'admin' : 'staff',
        is_active: true,
      });
      if (staffErr) {
        console.warn('[api/register] staff_members insert notice:', staffErr.message);
      }
    }

    return res.status(200).json({
      success: true,
      user: {
        id: createdUser.id,
        email: createdUser.email,
        user_metadata: createdUser.user_metadata,
      },
    });
  } catch (err) {
    console.error('[api/register] Exception:', err);
    return res.status(500).json({
      error: err?.message || 'Terjadi kendala pada server registrasi.',
    });
  }
}
