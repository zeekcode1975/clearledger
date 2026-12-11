-- ClearLedger Focus Timer sessions.
-- Auth is ClearLedger's own cl_session cookie, so there are no auth.uid() policies:
-- the server filters every query by the user id from that cookie.
-- RLS stays ON with no policies and browser roles get no grants, so the public anon key
-- cannot read this table; only the server's service-role key (which bypasses RLS) can.
CREATE TABLE IF NOT EXISTS public.timer_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id bigint NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  label text,
  mode text NOT NULL CHECK (mode IN ('timer', 'stopwatch')),
  planned_duration_seconds int CHECK (planned_duration_seconds IS NULL OR planned_duration_seconds > 0),
  actual_duration_seconds int NOT NULL DEFAULT 0 CHECK (actual_duration_seconds >= 0),
  -- Stopwatch splits, in whole seconds (e.g. [300, 620]).
  laps jsonb NOT NULL DEFAULT '[]'::jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  -- Set while a running session is ticking; NULL while it is paused or finished.
  resumed_at timestamptz,
  ended_at timestamptz,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT timer_sessions_valid_end CHECK (ended_at IS NULL OR ended_at >= started_at)
);

REVOKE ALL ON public.timer_sessions FROM anon, authenticated;
GRANT ALL ON public.timer_sessions TO service_role;
ALTER TABLE public.timer_sessions ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS timer_sessions_user_started_idx ON public.timer_sessions (user_id, started_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS timer_sessions_one_running_per_user ON public.timer_sessions (user_id)
  WHERE status = 'running';

CREATE OR REPLACE FUNCTION public.set_timer_session_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS timer_sessions_updated_at ON public.timer_sessions;
CREATE TRIGGER timer_sessions_updated_at BEFORE UPDATE ON public.timer_sessions
  FOR EACH ROW EXECUTE FUNCTION public.set_timer_session_updated_at();
