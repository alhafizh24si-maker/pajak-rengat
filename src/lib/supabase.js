import { createClient } from '@supabase/supabase-js';

export const supabaseUrl = (
  import.meta.env.VITE_SUPABASE_URL || 'https://bwgiqpxahfivahqqhrdu.supabase.co'
).trim();
export const supabaseAnonKey = (
  import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_e9K-CTHbVw-9bKuecOL5_g_HBOAB4XS'
).trim();

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    supabaseUrl.startsWith('http') &&
    !supabaseUrl.includes('YOUR_')
);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    })
  : null;
