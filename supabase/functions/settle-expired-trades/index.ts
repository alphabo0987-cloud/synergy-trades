import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface TradeRow {
  id: string;
  symbol: string;
  market_data_id: string | null;
  entry_price: number | string | null;
  duration_minutes: number | null;
  opened_at: string;
}

interface CoinMarketRow {
  id: string;
  current_price: number;
  last_updated: string;
}

const MAX_QUOTE_AGE_MS = 2 * 60 * 1000;
const MAX_FUTURE_QUOTE_MS = 15 * 1000;
const OPEN_TRADE_PAGE_SIZE = 500;
const MAX_OPEN_TRADE_SCAN = 5000;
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

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const coinIdForTrade = (trade: TradeRow) => {
  const storedId = trade.market_data_id?.trim().toLowerCase();
  if (storedId && /^[a-z0-9-]{1,128}$/.test(storedId)) return storedId;
  return LEGACY_CRYPTO_IDS[trade.symbol.trim().toUpperCase()] || null;
};

const fetchJson = async (url: string): Promise<CoinMarketRow[]> => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, {
      headers: { accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`CoinGecko returned HTTP ${response.status}.`);
    const body: unknown = await response.json();
    if (!Array.isArray(body)) throw new Error('CoinGecko returned invalid market data.');
    return body as CoinMarketRow[];
  } finally {
    clearTimeout(timeout);
  }
};

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    console.error('Trade settlement is missing Supabase server configuration.');
    return json({ error: 'Trade settlement is temporarily unavailable.' }, 500);
  }
  if (req.headers.get('authorization') !== `Bearer ${serviceRoleKey}`) {
    return json({ error: 'Unauthorized' }, 401);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    const openTrades: TradeRow[] = [];
    for (let offset = 0; offset < MAX_OPEN_TRADE_SCAN; offset += OPEN_TRADE_PAGE_SIZE) {
      const { data, error } = await supabase
        .from('user_trades')
        .select('id,symbol,market_data_id,entry_price,duration_minutes,opened_at')
        .eq('status', 'open')
        .eq('mode', 'timed')
        .order('opened_at', { ascending: true })
        .range(offset, offset + OPEN_TRADE_PAGE_SIZE - 1);
      if (error) throw new Error(`Could not load open timed trades: ${error.message}`);
      const page = (data || []) as TradeRow[];
      openTrades.push(...page);
      if (page.length < OPEN_TRADE_PAGE_SIZE) break;
    }

    const now = Date.now();
    const dueTrades = openTrades.filter((trade) => {
      const duration = Number(trade.duration_minutes);
      const openedAt = Date.parse(trade.opened_at);
      return Number.isFinite(duration) && duration > 0
        && Number.isFinite(openedAt)
        && openedAt + duration * 60_000 <= now;
    });

    const tradesWithCoins = dueTrades
      .map((trade) => ({ trade, coinId: coinIdForTrade(trade) }))
      .filter((entry): entry is { trade: TradeRow; coinId: string } => entry.coinId !== null);
    const uniqueCoinIds = [...new Set(tradesWithCoins.map(({ coinId }) => coinId))];
    const quotes = new Map<string, CoinMarketRow>();
    if (uniqueCoinIds.length) {
      const ids = uniqueCoinIds.slice(0, 100);
      const params = new URLSearchParams({ vs_currency: 'usd', ids: ids.join(',') });
      const rows = await fetchJson(`https://api.coingecko.com/api/v3/coins/markets?${params}`);
      for (const row of rows) {
        if (typeof row.id === 'string') quotes.set(row.id, row);
      }
    }

    let closed = 0;
    let waitingForFreshQuote = 0;
    const unsupported = dueTrades.length - tradesWithCoins.length;
    let failed = 0;
    let alreadyClosed = 0;

    for (const { trade, coinId } of tradesWithCoins) {
      const quote = quotes.get(coinId);
      const price = Number(quote?.current_price);
      const observedAt = Date.parse(quote?.last_updated || '');
      const quoteAge = now - observedAt;
      if (!Number.isFinite(price) || price <= 0
          || !Number.isFinite(observedAt)
          || quoteAge > MAX_QUOTE_AGE_MS
          || quoteAge < -MAX_FUTURE_QUOTE_MS) {
        waitingForFreshQuote += 1;
        continue;
      }

      const { data: settlement, error: settlementError } = await supabase.rpc('settle_expired_user_trade', {
        p_trade_id: trade.id,
        p_exit_price: price,
        p_quote_observed_at: new Date(observedAt).toISOString(),
      });
      if (settlementError) {
        failed += 1;
        console.error(`Could not settle expired trade ${trade.id}:`, settlementError.message);
      } else if (settlement?.already_closed) {
        alreadyClosed += 1;
      } else {
        closed += 1;
      }
    }

    const result = {
      success: failed === 0,
      due: dueTrades.length,
      closed,
      already_closed: alreadyClosed,
      waiting_for_fresh_quote: waitingForFreshQuote,
      unsupported,
      failed,
    };
    return json(result, failed === 0 ? 200 : 500);
  } catch (error) {
    console.error('Expired trade settlement failed:', error);
    return json({
      error: error instanceof Error ? error.message : 'Expired trade settlement failed.',
    }, 500);
  }
});
