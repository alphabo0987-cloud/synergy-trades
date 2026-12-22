import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type UserAction = 'suspend' | 'reactivate' | 'delete';

const isUserAction = (value: string): value is UserAction =>
  value === 'suspend' || value === 'reactivate' || value === 'delete';

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

  const token = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') || '')?.[1];
  if (!token) return json({ error: 'Authentication required.' }, 401);

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return json({ error: 'Invalid JSON request body.' }, 400);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return json({ error: 'Invalid request body.' }, 400);
  }

  const request = payload as Record<string, unknown>;
  const userId = typeof request.user_id === 'string' ? request.user_id : '';
  const requestedAction = typeof request.action === 'string' ? request.action : '';
  const suspensionReason = typeof request.reason === 'string' ? request.reason : '';
  if (!UUID_PATTERN.test(userId)) return json({ error: 'Select a valid user.' }, 400);
  if (!isUserAction(requestedAction)) {
    return json({ error: 'Choose a valid account action.' }, 400);
  }
  const action = requestedAction;
  if (action === 'suspend' && (!suspensionReason.trim() || suspensionReason.length > 1000)) {
    return json({ error: 'A suspension reason of 1 to 1000 characters is required.' }, 400);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    console.error('Admin user management is missing Supabase server configuration.');
    return json({ error: 'User management is temporarily unavailable.' }, 500);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !authData.user) return json({ error: 'Your session is invalid. Sign in again.' }, 401);
    if (authData.user.id === userId) return json({ error: 'You cannot change your own admin account.' }, 403);

    const { data: adminRoles, error: adminRoleError } = await supabase
      .from('admin_roles')
      .select('role')
      .eq('user_id', authData.user.id)
      .eq('active', true)
      .in('role', ['admin', 'super_admin'])
      .limit(1);
    if (adminRoleError) throw new Error(`Could not verify administrator permissions: ${adminRoleError.message}`);
    if (!adminRoles?.length) return json({ error: 'Administrator permission required.' }, 403);

    const { data: target, error: targetError } = await supabase.auth.admin.getUserById(userId);
    if (targetError || !target.user) return json({ error: 'The selected user account was not found.' }, 404);

    const { data: protectedRoles, error: protectedRoleError } = await supabase
      .from('admin_roles')
      .select('role')
      .eq('user_id', userId)
      .eq('active', true)
      .in('role', ['admin', 'super_admin'])
      .limit(1);
    if (protectedRoleError) throw new Error(`Could not verify the selected account role: ${protectedRoleError.message}`);
    if (protectedRoles?.length) return json({ error: 'Administrator accounts cannot be changed from the customer user list.' }, 403);

    if (action === 'delete') {
      const { data, error: deleteError } = await supabase.rpc('admin_delete_customer_account', {
        p_admin_id: authData.user.id,
        p_user_id: userId,
      });
      if (deleteError) throw new Error(`Could not permanently delete the customer account: ${deleteError.message}`);
      if (data?.error) throw new Error(data.error);
      return json(data);
    }

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('account_status,status_before_suspension,suspended_at')
      .eq('id', userId)
      .maybeSingle();
    if (profileError) throw new Error(`Could not load the selected account profile: ${profileError.message}`);
    if (!profile) return json({ error: 'The selected user profile was not found.' }, 404);

    const nextProfile = action === 'suspend'
      ? {
        account_status: 'suspended',
        status_before_suspension: profile.account_status === 'suspended'
          ? profile.status_before_suspension
          : profile.account_status,
        suspended_at: profile.suspended_at || new Date().toISOString(),
      }
      : {
        account_status: profile.status_before_suspension || 'active',
        status_before_suspension: null,
        suspended_at: null,
      };
    const { error: profileUpdateError } = await supabase
      .from('profiles')
      .update(nextProfile)
      .eq('id', userId);
    if (profileUpdateError) throw new Error(`Could not update account status: ${profileUpdateError.message}`);

    const { error: authUpdateError } = await supabase.auth.admin.updateUserById(userId, {
      ban_duration: 'none',
    });
    if (authUpdateError) {
      const { error: rollbackError } = await supabase
        .from('profiles')
        .update({
          account_status: profile.account_status,
          status_before_suspension: profile.status_before_suspension,
          suspended_at: profile.suspended_at,
        })
        .eq('id', userId);
      if (rollbackError) console.error(`Could not roll back user ${userId} profile status after auth update failed:`, rollbackError.message);
      throw new Error(`Could not ${action} the authentication account: ${authUpdateError.message}`);
    }

    if (action === 'suspend') {
      const { error: historyInsertError } = await supabase
        .from('account_suspension_history')
        .insert({
          user_id: userId,
          reason: suspensionReason,
          suspended_at: nextProfile.suspended_at,
          suspended_by: authData.user.id,
        });
      if (historyInsertError) {
        const { error: profileRollbackError } = await supabase
          .from('profiles')
          .update({
            account_status: profile.account_status,
            status_before_suspension: profile.status_before_suspension,
            suspended_at: profile.suspended_at,
          })
          .eq('id', userId);
        if (profileRollbackError) console.error(`Could not roll back user ${userId} profile status after suspension history failed:`, profileRollbackError.message);
        throw new Error(`Could not save the suspension reason: ${historyInsertError.message}`);
      }
    } else {
      const { error: historyUpdateError } = await supabase
        .from('account_suspension_history')
        .update({ reactivated_at: new Date().toISOString() })
        .eq('user_id', userId)
        .is('reactivated_at', null);
      if (historyUpdateError) {
        const { error: profileRollbackError } = await supabase
          .from('profiles')
          .update({
            account_status: profile.account_status,
            status_before_suspension: profile.status_before_suspension,
            suspended_at: profile.suspended_at,
          })
          .eq('id', userId);
        if (profileRollbackError) console.error(`Could not roll back user ${userId} profile status after suspension history update failed:`, profileRollbackError.message);
        throw new Error(`Could not record account reactivation: ${historyUpdateError.message}`);
      }
    }

    return json({ success: true, action });
  } catch (error) {
    console.error('Admin user account action failed:', error);
    return json({
      error: error instanceof Error ? error.message : 'The account action failed.',
    }, 500);
  }
});
