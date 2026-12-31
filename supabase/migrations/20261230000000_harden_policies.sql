-- Harden row level security and stop copying emails into public profiles.
-- Apply in the Supabase SQL editor (or `supabase db push`). Safe to re-run.

-- 1. Helper: is the given user an admin? SECURITY DEFINER so policies can
--    call it without recursing through user_settings RLS.
CREATE OR REPLACE FUNCTION public.is_admin(uid UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT is_admin FROM public.user_settings WHERE user_id = uid),
    false
  );
$$;

REVOKE ALL ON FUNCTION public.is_admin(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin(UUID) TO authenticated;

-- 2. user_settings: users may only change their own private-message toggle.
--    Admin and room-limit columns can only be changed by admins (room limit)
--    or from the dashboard / service role (admin flag).
CREATE OR REPLACE FUNCTION public.protect_user_settings()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.is_admin IS DISTINCT FROM OLD.is_admin THEN
      RAISE EXCEPTION 'Not allowed to change this setting';
    END IF;
    IF NEW.max_rooms_allowed IS DISTINCT FROM OLD.max_rooms_allowed
       AND NOT public.is_admin(auth.uid()) THEN
      RAISE EXCEPTION 'Not allowed to change this setting';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_user_settings ON public.user_settings;
CREATE TRIGGER protect_user_settings
  BEFORE UPDATE ON public.user_settings
  FOR EACH ROW EXECUTE PROCEDURE public.protect_user_settings();

DROP POLICY IF EXISTS "Users update own settings" ON public.user_settings;
CREATE POLICY "Users update own settings" ON public.user_settings
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Admins update any settings" ON public.user_settings;
CREATE POLICY "Admins update any settings" ON public.user_settings
  FOR UPDATE TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- 3. profiles: users may only update their own row, and can't move it.
DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
CREATE POLICY "Users update own profile" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 4. rooms: enforce the per-user room limit in the database too.
DROP POLICY IF EXISTS "Users create rooms" ON public.rooms;
CREATE POLICY "Users create rooms" ON public.rooms
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = created_by AND
    (SELECT count(*) FROM public.rooms r WHERE r.created_by = auth.uid()) <
      COALESCE(
        (SELECT max_rooms_allowed FROM public.user_settings WHERE user_id = auth.uid()),
        3
      )
  );

-- 5. messages: only post into rooms you are allowed to see.
DROP POLICY IF EXISTS "Users insert messages" ON public.messages;
CREATE POLICY "Users insert messages" ON public.messages
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id AND
    EXISTS (SELECT 1 FROM public.rooms WHERE id = messages.room_id AND is_private = false)
  );

-- 6. Email addresses live in auth.users; don't copy them into the public
--    profiles table, which every signed-in user can read.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
BEGIN
  INSERT INTO public.profiles (id, username, display_name, avatar_url)
  VALUES (
    new.id,
    -- Fallback for username if metadata is missing
    COALESCE(new.raw_user_meta_data->>'username', 'user_' || substr(new.id::text, 1, 8)),
    COALESCE(new.raw_user_meta_data->>'full_name', 'New User'),
    new.raw_user_meta_data->>'avatar_url'
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_settings (user_id)
  VALUES (new.id)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

UPDATE public.profiles SET email = NULL WHERE email IS NOT NULL;
