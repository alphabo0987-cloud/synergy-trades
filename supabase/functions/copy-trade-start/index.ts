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

const COPY_ALLOCATION_AMOUNT = 50;
const COPY_MINIMUM_WALLET_BALANCE = 200;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const authorization = req.headers.get('authorization') || '';
  const token = /^Bearer\s+(.+)$/i.exec(authorization)?.[1];
  if (!token) return json({ error: 'Authentication required.' }, 401);

  let payload: Record<string, unknown>;
  try {
    const body: unknown = await req.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return json({ error: 'Invalid request body.' }, 400);
    }
    payload = body as Record<string, unknown>;
  } catch {
    return json({ error: 'Invalid JSON request body.' }, 400);
  }

  const traderId = typeof payload.p_trader_id === 'string' ? payload.p_trader_id : '';
  const amount = COPY_ALLOCATION_AMOUNT;
  const currency = typeof payload.p_currency === 'string' ? payload.p_currency.toUpperCase() : '';
  const stopLoss = null;
  const idempotencyKey = typeof payload.p_idempotency_key === 'string' ? payload.p_idempotency_key : '';

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(traderId)) {
    return json({ error: 'Select a valid trader.' }, 400);
  }
  if (!['USD', 'USDT'].includes(currency)) return json({ error: 'Copy trading supports only USD and USDT allocations.' }, 400);
  if (!idempotencyKey || idempotencyKey.length > 200) return json({ error: 'A valid idempotency key is required.' }, 400);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    console.error('Copy trading start is missing Supabase server configuration.');
    return json({ error: 'Copy trading is temporarily unavailable.' }, 500);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    const { data: userResult, error: authError } = await supabase.auth.getUser(token);
    const user = userResult.user;
    if (authError || !user) return json({ error: 'Your session is invalid. Please sign in again.' }, 401);

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('account_status')
      .eq('id', user.id)
      .maybeSingle();
    if (profileError) throw new Error(`Could not verify account access: ${profileError.message}`);
    if (!profile || String(profile.account_status || '').toLowerCase() === 'suspended') {
      return json({ error: 'This account is suspended and cannot perform account operations.' }, 403);
    }
    const { data: activeSuspension, error: suspensionError } = await supabase
      .from('account_suspension_history')
      .select('id')
      .eq('user_id', user.id)
      .is('reactivated_at', null)
      .limit(1)
      .maybeSingle();
    if (suspensionError) throw new Error(`Could not verify account suspension: ${suspensionError.message}`);
    if (activeSuspension) {
      return json({ error: 'This account is suspended and cannot perform account operations.' }, 403);
    }

    const { data: wallets, error: walletsError } = await supabase
      .from('wallets')
      .select('id, currency_code')
      .eq('user_id', user.id);
    if (walletsError) throw new Error(`Could not verify account wallets: ${walletsError.message}`);

    const selectedWallet = (wallets || []).find((wallet) =>
      String(wallet.currency_code || '').toUpperCase() === currency
    );
    if (!selectedWallet) return json({ error: `No ${currency} wallet is linked to this account.` }, 400);

    const { data: walletBalance, error: balancesError } = await supabase
      .from('wallet_balances')
      .select('balance')
      .eq('wallet_id', selectedWallet.id)
      .eq('user_id', user.id)
      .maybeSingle();
    if (balancesError) throw new Error(`Could not verify wallet balance: ${balancesError.message}`);

    const selectedBalance = Number(walletBalance?.balance ?? 0);
    if (!Number.isFinite(selectedBalance) || selectedBalance < COPY_MINIMUM_WALLET_BALANCE) {
      return json({ error: `Keep at least 200 ${currency} in that wallet to copy a trader.` }, 400);
    }

    const { data, error } = await supabase.rpc('start_copy_trading_verified', {
      p_user_id: user.id,
      p_trader_id: traderId,
      p_amount: amount,
      p_currency: currency,
      p_stop_loss_pct: stopLoss,
      p_idempotency_key: idempotencyKey,
      p_usd_rates: {},
    });
    if (error) return json({ error: error.message }, 400);
    return json(data);
  } catch (error) {
    console.error('Could not start copy trading:', error);
    return json({ error: error instanceof Error ? error.message : 'Could not verify account balance.' }, 500);
  }
});
