-- ClearLedger — add stopwatch laps to existing timer sessions.
-- Run this once in the Supabase SQL editor for deployments created before laps
-- existed. New installs already get the column from timer_sessions.sql.
ALTER TABLE public.timer_sessions
  ADD COLUMN IF NOT EXISTS laps jsonb NOT NULL DEFAULT '[]'::jsonb;
