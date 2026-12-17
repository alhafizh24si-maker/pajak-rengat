-- ==============================================================================
-- SUPABASE_REBUILD.sql
-- Skrip Reset & Setup Database Terpadu KPP Pratama Rengat
-- Fitur: chat_sessions, chat_messages, templates (kosong/reset), notifications,
--        users_role, View Analitik, RLS Policies lengkap, dan Realtime.
--
-- Cara Pakai:
-- 1. Buka Supabase Dashboard Project BARU Anda -> SQL Editor -> New Query
-- 2. Copy-paste seluruh skrip ini lalu klik "Run"
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ==============================================================================
-- 1. TABEL CHAT_SESSIONS (Sesi Web & WhatsApp n8n/Fonnte)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.chat_sessions (
    session_id TEXT PRIMARY KEY,
    channel TEXT DEFAULT 'whatsapp',
    status TEXT DEFAULT 'active',
    wp_name TEXT DEFAULT NULL,
    primary_category TEXT DEFAULT 'Lainnya',
    message_count INTEGER DEFAULT 0,
    matched_count INTEGER DEFAULT 0,
    unmatched_count INTEGER DEFAULT 0,
    first_response_ms INTEGER DEFAULT NULL,
    resolution_time_ms INTEGER DEFAULT NULL,
    csat_rating NUMERIC DEFAULT NULL,
    feedback TEXT DEFAULT NULL,
    rated_at TIMESTAMPTZ DEFAULT NULL,
    started_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()),
    ended_at TIMESTAMPTZ DEFAULT NULL
);

ALTER TABLE public.chat_sessions ADD COLUMN IF NOT EXISTS channel TEXT DEFAULT 'whatsapp';
ALTER TABLE public.chat_sessions ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'active';
ALTER TABLE public.chat_sessions ADD COLUMN IF NOT EXISTS wp_name TEXT DEFAULT NULL;
ALTER TABLE public.chat_sessions ADD COLUMN IF NOT EXISTS primary_category TEXT DEFAULT 'Lainnya';
ALTER TABLE public.chat_sessions ADD COLUMN IF NOT EXISTS message_count INTEGER DEFAULT 0;
ALTER TABLE public.chat_sessions ADD COLUMN IF NOT EXISTS matched_count INTEGER DEFAULT 0;
ALTER TABLE public.chat_sessions ADD COLUMN IF NOT EXISTS unmatched_count INTEGER DEFAULT 0;
ALTER TABLE public.chat_sessions ADD COLUMN IF NOT EXISTS first_response_ms INTEGER DEFAULT NULL;
ALTER TABLE public.chat_sessions ADD COLUMN IF NOT EXISTS resolution_time_ms INTEGER DEFAULT NULL;
ALTER TABLE public.chat_sessions ADD COLUMN IF NOT EXISTS csat_rating NUMERIC DEFAULT NULL;
ALTER TABLE public.chat_sessions ADD COLUMN IF NOT EXISTS feedback TEXT DEFAULT NULL;
ALTER TABLE public.chat_sessions ADD COLUMN IF NOT EXISTS rated_at TIMESTAMPTZ DEFAULT NULL;
ALTER TABLE public.chat_sessions ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW());
ALTER TABLE public.chat_sessions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW());
ALTER TABLE public.chat_sessions ADD COLUMN IF NOT EXISTS ended_at TIMESTAMPTZ DEFAULT NULL;

ALTER TABLE public.chat_sessions DROP CONSTRAINT IF EXISTS chat_sessions_channel_check;
ALTER TABLE public.chat_sessions ADD CONSTRAINT chat_sessions_channel_check
    CHECK (channel IN ('web', 'whatsapp', 'web_widget'));

ALTER TABLE public.chat_sessions DROP CONSTRAINT IF EXISTS chat_sessions_status_check;
ALTER TABLE public.chat_sessions ADD CONSTRAINT chat_sessions_status_check
    CHECK (status IN ('active', 'escalated', 'resolved', 'unmatched'));

ALTER TABLE public.chat_sessions DROP CONSTRAINT IF EXISTS chat_sessions_csat_rating_check;
ALTER TABLE public.chat_sessions ADD CONSTRAINT chat_sessions_csat_rating_check
    CHECK (csat_rating IS NULL OR (csat_rating >= 1 AND csat_rating <= 5));

CREATE INDEX IF NOT EXISTS idx_chat_sessions_status ON public.chat_sessions(status);
CREATE INDEX IF NOT EXISTS idx_chat_sessions_channel ON public.chat_sessions(channel);
CREATE INDEX IF NOT EXISTS idx_chat_sessions_started_at ON public.chat_sessions(started_at DESC);

-- ==============================================================================
-- 2. TABEL CHAT_MESSAGES (Riwayat Pesan User & Bot)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.chat_messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    session_id TEXT NOT NULL REFERENCES public.chat_sessions(session_id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    text TEXT,
    content TEXT,
    category TEXT DEFAULT NULL,
    priority TEXT DEFAULT NULL,
    confidence_score NUMERIC DEFAULT NULL,
    message_status TEXT DEFAULT 'received',
    is_template_used BOOLEAN DEFAULT FALSE,
    template_id TEXT DEFAULT NULL,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW())
);

ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS role TEXT;
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS text TEXT;
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS content TEXT;
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS category TEXT DEFAULT NULL;
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS priority TEXT DEFAULT NULL;
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS confidence_score NUMERIC DEFAULT NULL;
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS message_status TEXT DEFAULT 'received';
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS is_template_used BOOLEAN DEFAULT FALSE;
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS template_id TEXT DEFAULT NULL;
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW());

ALTER TABLE public.chat_messages DROP CONSTRAINT IF EXISTS chat_messages_role_check;
ALTER TABLE public.chat_messages ADD CONSTRAINT chat_messages_role_check
    CHECK (role IN ('user', 'bot', 'admin', 'system'));

CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON public.chat_messages(session_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_chat_messages_created_at ON public.chat_messages(created_at DESC);

-- ==============================================================================
-- 3. TABEL TEMPLATES (Direset Kosong — Admin Tambah/Edit/Hapus via Dashboard)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.templates (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    category TEXT NOT NULL DEFAULT 'Umum',
    title TEXT NOT NULL,
    priority INTEGER NOT NULL DEFAULT 5,
    keywords TEXT[] DEFAULT '{}',
    content TEXT NOT NULL,
    use_count INTEGER DEFAULT 0,
    is_favorite BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW())
);

ALTER TABLE public.templates ADD COLUMN IF NOT EXISTS priority INTEGER DEFAULT 5;
ALTER TABLE public.templates ADD COLUMN IF NOT EXISTS keywords TEXT[] DEFAULT '{}';
ALTER TABLE public.templates ADD COLUMN IF NOT EXISTS use_count INTEGER DEFAULT 0;
ALTER TABLE public.templates ADD COLUMN IF NOT EXISTS is_favorite BOOLEAN DEFAULT FALSE;
ALTER TABLE public.templates ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;
ALTER TABLE public.templates ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW());
ALTER TABLE public.templates ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW());

-- Reset seluruh data template lama agar mulai bersih dari 0
DELETE FROM public.templates;

-- ==============================================================================
-- 4. TABEL NOTIFICATIONS & USERS_ROLE (Autentikasi Admin)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    event_type TEXT DEFAULT 'info',
    session_id TEXT DEFAULT NULL,
    title TEXT DEFAULT '',
    message TEXT DEFAULT '',
    channels TEXT[] DEFAULT ARRAY['push'],
    is_read BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW())
);

CREATE TABLE IF NOT EXISTS public.users_role (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'petugas',
    nama TEXT,
    nip TEXT,
    password TEXT,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW())
);

ALTER TABLE public.users_role ADD COLUMN IF NOT EXISTS password TEXT;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.users_role (id, role, nama, nip)
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'role', 'petugas'),
        COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
        COALESCE(NEW.raw_user_meta_data->>'nip', '-')
    )
    ON CONFLICT (id) DO UPDATE
    SET
        role = EXCLUDED.role,
        nama = EXCLUDED.nama,
        nip = EXCLUDED.nip;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ==============================================================================
-- 5. VIEW ANALITIK HARIAN
-- ==============================================================================
DROP VIEW IF EXISTS public.chat_metrics_daily CASCADE;
CREATE VIEW public.chat_metrics_daily AS
SELECT
    DATE(cs.started_at) AS metric_date,
    COALESCE(cs.primary_category, 'Lainnya') AS category,
    COUNT(DISTINCT cs.session_id) AS total_chats,
    COUNT(DISTINCT CASE WHEN cs.status = 'resolved' THEN cs.session_id END) AS resolved_chats,
    COALESCE(AVG(cs.first_response_ms) / 1000.0, 0) AS avg_first_response_seconds,
    COALESCE(AVG(cs.resolution_time_ms) / 1000.0, 0) AS avg_resolution_seconds,
    COALESCE(AVG(cs.csat_rating), 0) AS avg_csat,
    COALESCE(SUM(CASE WHEN cm.is_template_used THEN 1 ELSE 0 END), 0) AS template_usage_count,
    COUNT(DISTINCT CASE WHEN cs.csat_rating IS NOT NULL THEN cs.session_id END) AS total_surveys
FROM public.chat_sessions cs
LEFT JOIN public.chat_messages cm ON cm.session_id = cs.session_id
GROUP BY DATE(cs.started_at), COALESCE(cs.primary_category, 'Lainnya');

-- ==============================================================================
-- 6. ROW LEVEL SECURITY (RLS) — Penuh untuk Anon & Authenticated
-- ==============================================================================
ALTER TABLE public.chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users_role ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read chat_sessions" ON public.chat_sessions;
DROP POLICY IF EXISTS "Allow public insert chat_sessions" ON public.chat_sessions;
DROP POLICY IF EXISTS "Allow public update chat_sessions" ON public.chat_sessions;
DROP POLICY IF EXISTS "Allow all read chat_sessions" ON public.chat_sessions;
DROP POLICY IF EXISTS "Allow all insert chat_sessions" ON public.chat_sessions;
DROP POLICY IF EXISTS "Allow all update chat_sessions" ON public.chat_sessions;
DROP POLICY IF EXISTS "Allow full access chat_sessions" ON public.chat_sessions;
CREATE POLICY "Allow full access chat_sessions"
    ON public.chat_sessions FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public read chat_messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Allow public insert chat_messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Allow public update chat_messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Allow full access chat_messages" ON public.chat_messages;
CREATE POLICY "Allow full access chat_messages"
    ON public.chat_messages FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public read templates" ON public.templates;
DROP POLICY IF EXISTS "Allow admin manage templates" ON public.templates;
DROP POLICY IF EXISTS "Allow full access templates" ON public.templates;
CREATE POLICY "Allow full access templates"
    ON public.templates FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow full access notifications" ON public.notifications;
CREATE POLICY "Allow full access notifications"
    ON public.notifications FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow read users_role" ON public.users_role;
DROP POLICY IF EXISTS "Allow insert/update users_role" ON public.users_role;
DROP POLICY IF EXISTS "Allow full access users_role" ON public.users_role;
CREATE POLICY "Allow full access users_role"
    ON public.users_role FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- ==============================================================================
-- 7. AKTIFKAN SUPABASE REALTIME
-- ==============================================================================
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND tablename = 'chat_sessions'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_sessions;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND tablename = 'chat_messages'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_messages;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND tablename = 'templates'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.templates;
    END IF;
END $$;

NOTIFY pgrst, 'reload schema';
