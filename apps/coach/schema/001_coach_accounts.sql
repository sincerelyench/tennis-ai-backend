-- Coach 后台专用账号（与学员 users 表隔离）
-- 涨球乐 · ZQ-191
-- 禁止在未获燕青书面同意前对生产库 tennis_ai 执行本文件。

BEGIN;

CREATE TABLE IF NOT EXISTS coach_accounts (
  id              BIGSERIAL PRIMARY KEY,
  username        TEXT NOT NULL UNIQUE,
  password_hash   TEXT NOT NULL,
  display_name    TEXT NOT NULL,
  coach_id        TEXT NOT NULL,
  -- 内部 coachId（注册时系统分配，非目录自选）
  role            TEXT NOT NULL DEFAULT 'coach'
                    CHECK (role IN ('coach', 'admin')),
  cert_status     TEXT NOT NULL DEFAULT 'pending'
                    CHECK (cert_status IN ('pending', 'certified', 'rejected')),
  city            TEXT NOT NULL DEFAULT '',
  area            TEXT NOT NULL DEFAULT '',
  nearest_court   TEXT NOT NULL DEFAULT '',
  bio             TEXT NOT NULL DEFAULT '',
  certificates_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  review_note     TEXT NOT NULL DEFAULT '',
  reviewed_at     TIMESTAMPTZ,
  reviewed_by     TEXT NOT NULL DEFAULT '',
  specialty       TEXT NOT NULL DEFAULT '',
  achievements    TEXT NOT NULL DEFAULT '',
  style_tagline   TEXT NOT NULL DEFAULT '',
  typical_reply_window TEXT NOT NULL DEFAULT '',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS coach_accounts_coach_id_idx ON coach_accounts (coach_id);
CREATE INDEX IF NOT EXISTS coach_accounts_cert_status_idx ON coach_accounts (cert_status);

CREATE TABLE IF NOT EXISTS coach_sessions (
  token           TEXT PRIMARY KEY,
  coach_account_id BIGINT NOT NULL REFERENCES coach_accounts (id) ON DELETE CASCADE,
  expires_at      TIMESTAMPTZ NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS coach_sessions_account_idx ON coach_sessions (coach_account_id);

CREATE TABLE IF NOT EXISTS coach_practice_invites (
  id              BIGSERIAL PRIMARY KEY,
  coach_account_id BIGINT NOT NULL REFERENCES coach_accounts (id) ON DELETE CASCADE,
  coach_id        TEXT NOT NULL,
  student_key     TEXT NOT NULL,
  student_label   TEXT,
  note            TEXT,
  fee_cents       INTEGER,
  fee_currency    TEXT DEFAULT 'CNY',
  fee_set_by      TEXT CHECK (fee_set_by IS NULL OR fee_set_by IN ('student')),
  status          TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS coach_practice_invites_coach_idx
  ON coach_practice_invites (coach_id, created_at DESC);

CREATE TABLE IF NOT EXISTS coach_feedback (
  id              BIGSERIAL PRIMARY KEY,
  coach_id        TEXT NOT NULL,
  student_key     TEXT,
  message_id      TEXT,
  rating          SMALLINT CHECK (rating IS NULL OR (rating >= 1 AND rating <= 5)),
  satisfactory    BOOLEAN,
  note            TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS coach_feedback_coach_idx ON coach_feedback (coach_id);

COMMIT;
