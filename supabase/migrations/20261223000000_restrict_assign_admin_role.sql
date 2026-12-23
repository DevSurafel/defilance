-- Security fix: assign_admin_role is SECURITY DEFINER and, like every new
-- function in Postgres, was executable by PUBLIC. Any visitor (via the
-- /assign-admin page or a direct RPC call with the anon key) could make any
-- account an admin. Restrict it to the service role / SQL editor.
REVOKE EXECUTE ON FUNCTION public.assign_admin_role(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.assign_admin_role(text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.assign_admin_role(text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.assign_admin_role(text) TO service_role;

-- To make someone an admin, run this in the Supabase SQL editor:
--   SELECT public.assign_admin_role('person@example.com');
