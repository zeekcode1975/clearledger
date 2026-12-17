-- ClearLedger Ledger Chat — Inline Message Editing migration (Supabase / Postgres)
-- Adds nullable edited_at timestamp column to public.chat_messages (idempotent).
ALTER TABLE public.chat_messages
  ADD COLUMN IF NOT EXISTS edited_at timestamptz DEFAULT NULL;
