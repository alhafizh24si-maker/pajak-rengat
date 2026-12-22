import React, { createContext, useContext, useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';

const AuthContext = createContext({
  session: null,
  user: null,
  loading: true,
  signIn: async () => { },
  signUp: async () => { },
  signOut: async () => { },
  signInGuest: () => { },
});

export const AuthProvider = ({ children }) => {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Cek apakah ada sesi tamu tersimpan
    let savedGuestSession = null;
    try {
      const stored = localStorage.getItem('pajak_rengat_guest_session');
      if (stored) savedGuestSession = JSON.parse(stored);
    } catch (e) { }

    if (!supabase) {
      if (savedGuestSession) {
        setSession(savedGuestSession);
        setUser(savedGuestSession.user ?? null);
      }
      setLoading(false);
      return;
    }

    // 1. Ambil session saat inisialisasi awal
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) {
        setSession(session);
        setUser(session?.user ?? null);
      } else if (savedGuestSession) {
        setSession(savedGuestSession);
        setUser(savedGuestSession.user ?? null);
      } else {
        setSession(null);
        setUser(null);
      }
      setLoading(false);
    }).catch((err) => {
      console.error('[AuthContext] getSession error:', err);
      if (savedGuestSession) {
        setSession(savedGuestSession);
        setUser(savedGuestSession.user ?? null);
      }
      setLoading(false);
    });

    // 2. Berlangganan perubahan status auth secara real-time
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) {
        setSession(session);
        setUser(session?.user ?? null);
      }
      setLoading(false);
    });

    return () => {
      subscription?.unsubscribe();
    };
  }, []);

  const signIn = async (email, password) => {
    if (!supabase) throw new Error('Supabase client belum dikonfigurasi.');
    try {
      localStorage.removeItem('pajak_rengat_guest_session');
    } catch (e) { }
    const res = await supabase.auth.signInWithPassword({
      email: String(email || '').trim().toLowerCase(),
      password,
    });

    // Pastikan profil tercatat di public.users_role setelah login berhasil
    if (res.data?.user?.id && !res.error) {
      const u = res.data.user;
      supabase
        .from('users_role')
        .upsert(
          {
            id: u.id,
            role: u.user_metadata?.role || 'petugas',
            nama: u.user_metadata?.full_name || u.email?.split('@')[0] || 'Petugas',
            nip: u.user_metadata?.nip || '-',
          },
          { onConflict: 'id' }
        )
        .then(({ error: roleErr }) => {
          if (roleErr) console.warn('[AuthContext] users_role login sync:', roleErr.message);
        });
    }

    return res;
  };

  const signInGuest = () => {
    const guestUser = {
      id: 'guest_demo_user',
      email: 'tamu.petugas@pajak.go.id',
      user_metadata: {
        full_name: 'Tamu / Preview Petugas',
        role: 'tamu',
        nip: '19950819 202601 1 001'
      }
    };
    const guestSession = {
      user: guestUser,
      access_token: 'demo_guest_token_' + Date.now(),
    };
    setSession(guestSession);
    setUser(guestUser);
    try {
      localStorage.setItem('pajak_rengat_guest_session', JSON.stringify(guestSession));
    } catch (e) { }
    return { data: { session: guestSession, user: guestUser }, error: null };
  };

  const signUp = async (email, password, metadata = {}) => {
    if (!supabase) throw new Error('Supabase client belum dikonfigurasi.');
    try {
      localStorage.removeItem('pajak_rengat_guest_session');
    } catch (e) { }

    const cleanEmail = String(email || '').trim().toLowerCase();
    const fullName = String(metadata.full_name || metadata.nama || cleanEmail.split('@')[0] || 'Petugas').trim();
    const nip = String(metadata.nip || '-').trim();
    const role = String(metadata.role || 'petugas').trim();

    // 1. Prioritaskan endpoint server /api/register (email_confirm: true -> bebas rate limit email & langsung bisa login)
    try {
      const apiRes = await fetch('/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          password,
          full_name: fullName,
          nip,
          role,
        }),
      });

      const apiJson = await apiRes.json().catch(() => ({}));

      if (apiRes.ok && apiJson?.success) {
        // Langsung login menggunakan akun baru yang barusan dibuat
        const loginRes = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        return loginRes;
      }

      if (!apiJson?.fallbackToClient && apiRes.status !== 404 && apiRes.status !== 501) {
        return {
          data: { user: null, session: null },
          error: {
            message: apiJson?.error || 'Gagal mendaftarkan akun petugas.',
            status: apiRes.status,
          },
        };
      }
    } catch (apiErr) {
      console.warn('[AuthContext] /api/register tidak tersedia, lanjut fallback client signUp:', apiErr?.message);
    }

    // 2. Fallback Client SDK signUp jika endpoint server tidak tersedia
    const response = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        data: {
          ...metadata,
          full_name: fullName,
          nip,
          role,
        },
      },
    });

    if (response.data?.user?.id && !response.error) {
      try {
        const { error: roleErr } = await supabase.from('users_role').upsert({
          id: response.data.user.id,
          role,
          nama: fullName,
          nip,
        });
        if (roleErr) {
          console.warn('[AuthContext] Info sinkronisasi users_role:', roleErr.message);
        }
      } catch (err) {
        console.warn('[AuthContext] Info sinkronisasi users_role:', err);
      }
    }

    return response;
  };

  const signOut = async () => {
    try {
      localStorage.removeItem('pajak_rengat_guest_session');
    } catch (e) { }
    setSession(null);
    setUser(null);
    if (!supabase) return;
    try {
      await supabase.auth.signOut();
    } catch (e) { }
  };

  return (
    <AuthContext.Provider value={{ session, user, loading, signIn, signInGuest, signUp, signOut }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
