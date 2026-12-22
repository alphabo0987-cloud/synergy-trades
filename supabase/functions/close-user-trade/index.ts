import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface TradeRow {
  id: string;
  user_id: string;
  symbol: string;
  market_data_id: string | null;
  status: string;
}

interface CoinMarketRow {
  id: string;
  symbol: string;
  current_price: number;
  last_updated: string;
}

interface ExchangeRateResponse {
  rates?: Record<string, number>;
  time_last_update_unix?: number;
}

const MAX_QUOTE_AGE_MS = 2 * 60 * 1000;
const MAX_FUTURE_QUOTE_MS = 15 * 1000;
const MAX_FX_QUOTE_AGE_MS = 24 * 60 * 60 * 1000;
const FX_PAIRS: Record<string, [string, string]> = {
  AUDCAD: ['AUD', 'CAD'],
  AUDCHF: ['AUD', 'CHF'],
  AUDJPY: ['AUD', 'JPY'],
  AUDNZD: ['AUD', 'NZD'],
  AUDUSD: ['AUD', 'USD'],
  CADCHF: ['CAD', 'CHF'],
  CADJPY: ['CAD', 'JPY'],
  CHFJPY: ['CHF', 'JPY'],
  EURAUD: ['EUR', 'AUD'],
  EURCAD: ['EUR', 'CAD'],
  EURCHF: ['EUR', 'CHF'],
  EURGBP: ['EUR', 'GBP'],
  EURJPY: ['EUR', 'JPY'],
  EURNZD: ['EUR', 'NZD'],
  EURUSD: ['EUR', 'USD'],
  GBPAUD: ['GBP', 'AUD'],
  GBPCAD: ['GBP', 'CAD'],
  GBPCHF: ['GBP', 'CHF'],
  GBPJPY: ['GBP', 'JPY'],
  GBPUSD: ['GBP', 'USD'],
  NZDCAD: ['NZD', 'CAD'],
  NZDCHF: ['NZD', 'CHF'],
  NZDJPY: ['NZD', 'JPY'],
  NZDUSD: ['NZD', 'USD'],
  USDCAD: ['USD', 'CAD'],
  USDCHF: ['USD', 'CHF'],
  USDJPY: ['USD', 'JPY'],
  USDZAR: ['USD', 'ZAR'],
  ZARJPY: ['ZAR', 'JPY'],
};
const LEGACY_CRYPTO_IDS: Record<string, string> = {
  BTC: 'bitcoin',
  BTCUSD: 'bitcoin',
  BTCUSDT: 'bitcoin',
  ETH: 'ethereum',
  ETHUSD: 'ethereum',
  ETHUSDT: 'ethereum',
  SOL: 'solana',
  SOLUSD: 'solana',
  SOLUSDT: 'solana',
  DOGE: 'dogecoin',
  DOGEUSD: 'dogecoin',
  DOGEUSDT: 'dogecoin',
  ADA: 'cardano',
  ADAUSD: 'cardano',
  ADAUSDT: 'cardano',
  XRP: 'ripple',
  XRPUSD: 'ripple',
  XRPUSDT: 'ripple',
  BNB: 'binancecoin',
  BNBUSD: 'binancecoin',
  BNBUSDT: 'binancecoin',
  NIGHT: 'midnight-3',
  NIGHTUSD: 'midnight-3',
  NIGHTUSDT: 'midnight-3',
  USDT: 'tether',
  USDTUSD: 'tether',
};

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });

const coinIdForTrade = (trade: TradeRow) => {
  const storedId = trade.market_data_id?.trim().toLowerCase();
  if (storedId && /^[a-z0-9-]{1,128}$/.test(storedId)) return storedId;
  return LEGACY_CRYPTO_IDS[trade.symbol.trim().toUpperCase()] || null;
};

const expectedCoinSymbol = (symbol: string) => {
  const normalized = symbol.trim().toUpperCase();
  if (normalized.length > 4 && normalized.endsWith('USDT')) return normalized.slice(0, -4);
  if (normalized.length > 3 && normalized.endsWith('USD')) return normalized.slice(0, -3);
  return normalized;
};

const fetchQuote = async (coinId: string): Promise<CoinMarketRow | null> => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const params = new URLSearchParams({ vs_currency: 'usd', ids: coinId });
    const response = await fetch(`https://api.coingecko.com/api/v3/coins/markets?${params}`, {
      headers: { accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`CoinGecko returned HTTP ${response.status}.`);
    const body: unknown = await response.json();
    if (!Array.isArray(body)) throw new Error('CoinGecko returned invalid market data.');
    return (body as CoinMarketRow[]).find((row) => row.id === coinId) || null;
  } finally {
    clearTimeout(timeout);
  }
};

const fetchJson = async (url: string): Promise<unknown> => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, {
      headers: { accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Market provider returned HTTP ${response.status}.`);
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
};

const isRatesRecord = (value: unknown): value is Record<string, number> =>
  typeof value === 'object'
  && value !== null
  && !Array.isArray(value)
  && Object.values(value).every((rate) => Number.isFinite(Number(rate)) && Number(rate) > 0);

const fetchForexQuote = async (
  symbol: string,
  base: string,
  quote: string,
): Promise<{ price: number; observedAt: number }> => {
  let rates: Record<string, number> | null = null;
  let observedAt = Number.NaN;
  let primaryError: unknown;

  try {
    const result = await fetchJson('https://open.er-api.com/v6/latest/USD') as ExchangeRateResponse;
    if (!isRatesRecord(result?.rates)
        || !Number.isFinite(Number(result.time_last_update_unix))) {
      throw new Error('ExchangeRate-API returned invalid market data.');
    }
    rates = result.rates;
    observedAt = Number(result.time_last_update_unix) * 1000;
  } catch (error) {
    primaryError = error;
  }

  if (!rates) {
    try {
      const result = await fetchJson('https://api.frankfurter.dev/v2/rates?base=USD');
      if (!Array.isArray(result)) throw new Error('Frankfurter returned invalid market data.');
      rates = { USD: 1 };
      for (const row of result) {
        if (typeof row?.quote === 'string' && Number.isFinite(Number(row.rate)) && Number(row.rate) > 0) {
          rates[row.quote.toUpperCase()] = Number(row.rate);
        }
      }
      const latestDate = result.reduce<string | null>((latest, row) => {
        if (typeof row?.date !== 'string' || !Number.isFinite(Date.parse(row.date))) return latest;
        return latest === null || row.date > latest ? row.date : latest;
      }, null);
      observedAt = latestDate ? Date.parse(`${latestDate}T00:00:00Z`) : Number.NaN;
    } catch (error) {
      const fallbackMessage = error instanceof Error ? error.message : String(error);
      const primaryMessage = primaryError instanceof Error ? primaryError.message : String(primaryError);
      throw new Error(`No FX quote source is available (${primaryMessage}; ${fallbackMessage}).`);
    }
  }

  const baseRate = base === 'USD' ? 1 : Number(rates[base]);
  const quoteRate = quote === 'USD' ? 1 : Number(rates[quote]);
  const price = quoteRate / baseRate;
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(observedAt)) {
    throw new Error(`No valid FX quote is available for ${symbol}.`);
  }
  return { price, observedAt };
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    console.error('Trade closing is missing Supabase server configuration.');
    return json({ error: 'Trade closing is temporarily unavailable.' }, 500);
  }

  const authorization = req.headers.get('authorization') || '';
  const bearerMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (!bearerMatch) return json({ error: 'Unauthorized' }, 401);

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    const { data: userResult, error: authError } = await supabase.auth.getUser(bearerMatch[1]);
    if (authError || !userResult.user) return json({ error: 'Unauthorized' }, 401);

    let payload: { trade_id?: unknown };
    try {
      payload = await req.json();
    } catch {
      return json({ error: 'Invalid JSON payload' }, 400);
    }

    if (typeof payload.trade_id !== 'string'
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.trade_id)) {
      return json({ error: 'A valid trade ID is required' }, 400);
    }

    const { data: tradeData, error: tradeError } = await supabase
      .from('user_trades')
      .select('id,user_id,symbol,market_data_id,status')
      .eq('id', payload.trade_id)
      .eq('user_id', userResult.user.id)
      .maybeSingle();
    if (tradeError) throw new Error(`Could not load the requested trade: ${tradeError.message}`);
    if (!tradeData) return json({ error: 'Trade not found' }, 404);

    const trade = tradeData as TradeRow;
    if (trade.status !== 'open') {
      return json({ success: true, already_closed: true, payout: 0 });
    }

    const fxPair = FX_PAIRS[trade.symbol.trim().toUpperCase()];
    let price: number;
    if (fxPair) {
      const [base, quoteCurrency] = fxPair;
      const quote = await fetchForexQuote(trade.symbol, base, quoteCurrency);
      const quoteAge = Date.now() - quote.observedAt;
      if (quoteAge > MAX_FX_QUOTE_AGE_MS || quoteAge < -MAX_FUTURE_QUOTE_MS) {
        return json({ error: 'A fresh FX quote is not available; the trade was not closed' }, 503);
      }
      price = quote.price;
    } else {
      const coinId = coinIdForTrade(trade);
      if (!coinId) return json({ error: 'A trusted price source is not available for this trade' }, 422);

      const quote = await fetchQuote(coinId);
      const observedAt = Date.parse(quote?.last_updated || '');
      const quoteAge = Date.now() - observedAt;
      if (!quote
          || typeof quote.symbol !== 'string'
          || quote.symbol.trim().toUpperCase() !== expectedCoinSymbol(trade.symbol)
          || !Number.isFinite(Number(quote.current_price))
          || Number(quote.current_price) <= 0
          || !Number.isFinite(observedAt)
          || quoteAge > MAX_QUOTE_AGE_MS
          || quoteAge < -MAX_FUTURE_QUOTE_MS) {
        return json({ error: 'A fresh, matching market quote is not available; the trade was not closed' }, 503);
      }
      price = Number(quote.current_price);
    }

    const { data: settlement, error: settlementError } = await supabase.rpc('close_user_trade', {
      p_trade_id: trade.id,
      p_exit_price: price,
      p_user_id: userResult.user.id,
    });
    if (settlementError) throw new Error(`Could not close the trade: ${settlementError.message}`);

    return json(settlement);
  } catch (error) {
    console.error('Customer trade closing failed:', error);
    return json({
      error: error instanceof Error ? error.message : 'Customer trade closing failed.',
    }, 500);
  }
});
