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

const COINGECKO_IDS: Record<string, string> = {
  BTC: 'bitcoin',
  XBT: 'bitcoin',
  ETH: 'ethereum',
  XRP: 'ripple',
  BNB: 'binancecoin',
  SOL: 'solana',
  ADA: 'cardano',
  DOGE: 'dogecoin',
  USDC: 'usd-coin',
  USDT: 'tether',
  TRX: 'tron',
  BCH: 'bitcoin-cash',
  XMR: 'monero',
  LTC: 'litecoin',
  XLM: 'stellar',
  LINK: 'chainlink',
  AVAX: 'avalanche-2',
  SHIB: 'shiba-inu',
  DOT: 'polkadot',
  UNI: 'uniswap',
  DAI: 'dai',
  WBTC: 'wrapped-bitcoin',
  ETC: 'ethereum-classic',
  NEAR: 'near',
  ATOM: 'cosmos',
};

async function getUsdRates(currencies: string[]): Promise<Record<string, number>> {
  const rates: Record<string, number> = { USD: 1 };
  const uniqueCurrencies = [...new Set(currencies.map((currency) => currency.toUpperCase()))]
    .filter((currency) => currency !== 'USD');
  const cryptoCurrencies = uniqueCurrencies.filter((currency) => COINGECKO_IDS[currency]);
  const fiatCurrencies = uniqueCurrencies.filter((currency) => currency !== 'USDT' && !COINGECKO_IDS[currency]);

  const requests: Promise<void>[] = [];
  if (fiatCurrencies.length > 0) {
    requests.push((async () => {
      const url = new URL('https://api.frankfurter.dev/v2/rates');
      url.searchParams.set('base', 'USD');
      url.searchParams.set('quotes', fiatCurrencies.join(','));
      const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error('Fiat currency rates are temporarily unavailable.');
      const data = await response.json() as Array<{ quote?: string; rate?: number }>;
      if (!Array.isArray(data)) throw new Error('Fiat currency rates were returned in an invalid format.');
      for (const item of data) {
        const quote = String(item.quote || '').toUpperCase();
        const usdToQuote = Number(item.rate);
        if (fiatCurrencies.includes(quote) && Number.isFinite(usdToQuote) && usdToQuote > 0) {
          rates[quote] = 1 / usdToQuote;
        }
      }
    })());
  }

  const cryptoIds = cryptoCurrencies.map((currency) => COINGECKO_IDS[currency]);
  if (uniqueCurrencies.includes('USDT')) cryptoIds.push(COINGECKO_IDS.USDT);
  if (cryptoIds.length > 0) {
    requests.push((async () => {
      const ids = [...new Set(cryptoIds)].map((id) => `coingecko:${id}`).join(',');
      const response = await fetch(`https://coins.llama.fi/prices/current/${ids}`, {
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error('Crypto market prices are temporarily unavailable.');
      const data = await response.json() as { coins?: Record<string, { price?: number }> };
      for (const currency of uniqueCurrencies.filter((code) => COINGECKO_IDS[code])) {
        const id = `coingecko:${COINGECKO_IDS[currency]}`;
        const price = Number(data.coins?.[id]?.price);
        if (Number.isFinite(price) && price > 0) rates[currency] = price;
      }
      if (uniqueCurrencies.includes('USDT')) {
        const price = Number(data.coins?.[`coingecko:${COINGECKO_IDS.USDT}`]?.price);
        if (Number.isFinite(price) && price > 0) rates.USDT = price;
      }
    })());
  }

  await Promise.all(requests);
  for (const currency of uniqueCurrencies) {
    if (!Number.isFinite(rates[currency]) || rates[currency] <= 0) {
      throw new Error(`A USD conversion rate is unavailable for ${currency}. Copy trading cannot be started until the balance can be verified.`);
    }
  }
  return rates;
}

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
  const amount = Number(payload.p_amount);
  const currency = typeof payload.p_currency === 'string' ? payload.p_currency.toUpperCase() : '';
  const stopLoss = payload.p_stop_loss_pct === null || payload.p_stop_loss_pct === undefined
    ? null
    : Number(payload.p_stop_loss_pct);
  const idempotencyKey = typeof payload.p_idempotency_key === 'string' ? payload.p_idempotency_key : '';

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(traderId)) {
    return json({ error: 'Select a valid trader.' }, 400);
  }
  if (!Number.isFinite(amount) || amount <= 0) return json({ error: 'Enter a valid allocation amount.' }, 400);
  if (!['USD', 'USDT'].includes(currency)) return json({ error: 'Copy trading supports only USD and USDT allocations.' }, 400);
  if (stopLoss !== null && (!Number.isFinite(stopLoss) || stopLoss <= 0 || stopLoss > 100)) {
    return json({ error: 'Stop loss must be between 0 and 100 percent.' }, 400);
  }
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

    const { data: wallets, error: walletsError } = await supabase
      .from('wallets')
      .select('id, currency_code')
      .eq('user_id', user.id);
    if (walletsError) throw new Error(`Could not verify account wallets: ${walletsError.message}`);

    const walletIds = (wallets || []).map((wallet) => wallet.id);
    const { data: balances, error: balancesError } = walletIds.length
      ? await supabase
        .from('wallet_balances')
        .select('wallet_id, available_balance, balance, total_balance')
        .in('wallet_id', walletIds)
      : { data: [], error: null };
    if (balancesError) throw new Error(`Could not verify wallet balances: ${balancesError.message}`);

    const balancesByWallet = new Map((balances || []).map((row) => [String(row.wallet_id), row]));
    const currencies = new Set<string>();
    for (const wallet of wallets || []) {
      const row = balancesByWallet.get(String(wallet.id));
      const balance = Number(row?.available_balance ?? row?.balance ?? row?.total_balance ?? 0);
      if (!Number.isFinite(balance) || balance < 0) {
        throw new Error(`The available balance for ${wallet.currency_code} could not be verified.`);
      }
      if (balance > 0) currencies.add(String(wallet.currency_code || '').toUpperCase());
    }

    const usdRates = await getUsdRates([...currencies]);
    const { data, error } = await supabase.rpc('start_copy_trading_verified', {
      p_user_id: user.id,
      p_trader_id: traderId,
      p_amount: amount,
      p_currency: currency,
      p_stop_loss_pct: stopLoss,
      p_idempotency_key: idempotencyKey,
      p_usd_rates: usdRates,
    });
    if (error) return json({ error: error.message }, 400);
    return json(data);
  } catch (error) {
    console.error('Could not start copy trading:', error);
    return json({ error: error instanceof Error ? error.message : 'Could not verify account balance.' }, 500);
  }
});
