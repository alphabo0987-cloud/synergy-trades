// Supabase Edge Function: copy-trade-webhook
// Receives live trade open/close events from an exchange/broker webhook and mirrors
// proportional positions across all active copy_subscriptions for the master trader.
//
// Required env vars:
//   SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY
//   COPY_TRADE_WEBHOOK_SECRET

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface WebhookPayload {
  event: 'open' | 'close';
  trader_slug: string;
  external_trade_id: string;
  symbol: string;
  side: 'buy' | 'sell';
  price: number;
  allocation_ratio?: number; // fraction of subscriber equity per trade (default 0.25)
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  const expectedSecret = Deno.env.get('COPY_TRADE_WEBHOOK_SECRET');
  const providedSecret = req.headers.get('x-webhook-secret');
  if (!expectedSecret || providedSecret !== expectedSecret) {
    return json({ error: 'Unauthorized' }, 401);
  }

  let payload: WebhookPayload;
  try {
    payload = await req.json();
  } catch {
    return json({ error: 'Invalid JSON payload' }, 400);
  }

  const { event, trader_slug, external_trade_id, symbol, side, price } = payload;
  const allocationRatio = Math.min(Math.max(Number(payload.allocation_ratio ?? 0.25), 0.01), 1);

  if (!event || !trader_slug || !external_trade_id || !symbol || !side || !Number.isFinite(Number(price)) || Number(price) <= 0) {
    return json({ error: 'Missing or invalid trade fields' }, 400);
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  const { data: trader, error: traderErr } = await supabase
    .from('traders')
    .select('*')
    .eq('slug', trader_slug)
    .eq('active', true)
    .single();

  if (traderErr || !trader) {
    return json({ error: 'Active trader not found' }, 404);
  }

  if (event === 'open') {
    const { data: masterTrade, error: masterErr } = await supabase
      .from('master_trades')
      .upsert(
        {
          trader_id: trader.id,
          external_trade_id,
          symbol: symbol.toUpperCase(),
          side,
          entry_price: price,
          status: 'open',
        },
        { onConflict: 'trader_id,external_trade_id', ignoreDuplicates: true }
      )
      .select()
      .single();

    if (masterErr || !masterTrade) {
      return json({ error: masterErr?.message || 'Could not record master trade' }, 400);
    }

    const { data: subs, error: subsErr } = await supabase
      .from('copy_subscriptions')
      .select('id, user_id, current_equity')
      .eq('trader_id', trader.id)
      .eq('status', 'active')
      .gt('current_equity', 0);

    if (subsErr) {
      return json({ error: subsErr.message }, 500);
    }

    const subscriberIds = [...new Set((subs || []).map((sub) => sub.user_id))];
    const blockedSubscriberIds = new Set<string>();
    for (let offset = 0; offset < subscriberIds.length; offset += 100) {
      const batch = subscriberIds.slice(offset, offset + 100);
      const [{ data: profiles, error: profilesError }, { data: suspensions, error: suspensionsError }] = await Promise.all([
        supabase.from('profiles').select('id,account_status').in('id', batch),
        supabase.from('account_suspension_history').select('user_id').in('user_id', batch).is('reactivated_at', null),
      ]);
      if (profilesError || suspensionsError) {
        batch.forEach((userId) => blockedSubscriberIds.add(userId));
        console.error('Could not verify copy-trading subscriber status; affected subscribers were skipped.');
        continue;
      }
      const verifiedProfiles = new Set((profiles || []).map((profile) => profile.id));
      const suspendedSubscriberIds = new Set((suspensions || []).map((suspension) => suspension.user_id));
      for (const profile of profiles || []) {
        if (String(profile.account_status || '').toLowerCase() === 'suspended') {
          suspendedSubscriberIds.add(profile.id);
        }
      }
      for (const userId of batch) {
        if (!verifiedProfiles.has(userId) || suspendedSubscriberIds.has(userId)) {
          blockedSubscriberIds.add(userId);
        }
      }
      if (batch.some((userId) => !verifiedProfiles.has(userId))) {
        console.warn('Copy-trade opening skipped for subscriber accounts without a verifiable profile.');
      }
    }

    const rows = (subs || []).map((sub) => ({
      master_trade_id: masterTrade.id,
      subscription_id: sub.id,
      user_id: sub.user_id,
      trader_id: trader.id,
      symbol: symbol.toUpperCase(),
      side,
      entry_price: price,
      amount: Number((Number(sub.current_equity) * allocationRatio).toFixed(8)),
      status: 'open',
    })).filter((r) => r.amount > 0 && !blockedSubscriberIds.has(r.user_id));

    if (rows.length > 0) {
      const { error: insertErr } = await supabase.from('copied_trades').insert(rows);
      if (insertErr) {
        return json({ error: insertErr.message }, 500);
      }
    }

    return json({ success: true, event: 'open', mirrored_count: rows.length });
  }

  if (event === 'close') {
    const { data: masterTrade, error: masterErr } = await supabase
      .from('master_trades')
      .select('*')
      .eq('trader_id', trader.id)
      .eq('external_trade_id', external_trade_id)
      .single();

    if (masterErr || !masterTrade) {
      return json({ error: 'Master trade not found' }, 404);
    }

    if (masterTrade.status === 'closed') {
      return json({ success: true, already_closed: true });
    }

    const closedAt = new Date().toISOString();
    const { error: masterCloseErr } = await supabase
      .from('master_trades')
      .update({ status: 'closed', exit_price: price, closed_at: closedAt })
      .eq('id', masterTrade.id);
    if (masterCloseErr) {
      return json({ error: masterCloseErr.message }, 500);
    }

    const { data: openTrades, error: openErr } = await supabase
      .from('copied_trades')
      .select('id, subscription_id, amount, entry_price, side')
      .eq('master_trade_id', masterTrade.id)
      .eq('status', 'open');

    if (openErr) {
      return json({ error: openErr.message }, 500);
    }

    const exitPrice = Number(price);
    for (const ct of openTrades || []) {
      const entryPrice = Number(ct.entry_price);
      const pctMove = ct.side === 'buy'
        ? (exitPrice - entryPrice) / entryPrice
        : (entryPrice - exitPrice) / entryPrice;
      const pnl = Number((Number(ct.amount) * pctMove).toFixed(8));

      const { error: ctErr } = await supabase
        .from('copied_trades')
        .update({ status: 'closed', exit_price: exitPrice, pnl, closed_at: closedAt })
        .eq('id', ct.id);
      if (ctErr) {
        return json({ error: ctErr.message }, 500);
      }

      const { data: sub, error: subErr } = await supabase
        .from('copy_subscriptions')
        .select('id, user_id, wallet_id, allocated_amount, current_equity, stop_loss_pct, status')
        .eq('id', ct.subscription_id)
        .single();
      if (subErr) {
        return json({ error: subErr.message }, 500);
      }

      if (sub && sub.status === 'active') {
        const nextEquity = Math.max(Number((Number(sub.current_equity) + pnl).toFixed(8)), 0);
        const slPct = Number(sub.stop_loss_pct);
        const slFloor = Number.isFinite(slPct) && slPct > 0
          ? Number(sub.allocated_amount) * (1 - slPct / 100)
          : -1;

        if (slFloor >= 0 && nextEquity <= slFloor) {
          const { error: stopErr } = await supabase
            .from('copy_subscriptions')
            .update({ current_equity: nextEquity, status: 'stopped', stopped_at: closedAt })
            .eq('id', sub.id);
          if (stopErr) return json({ error: stopErr.message }, 500);

          if (nextEquity > 0) {
            const { error: txErr } = await supabase.from('wallet_transactions').insert({
              wallet_id: sub.wallet_id,
              transaction_type: 'copy_settlement',
              direction: 'credit',
              amount: nextEquity,
              description: `Stop-loss settlement from ${trader.name}`,
              created_by: sub.user_id,
            });
            if (txErr) return json({ error: txErr.message }, 500);
          }
        } else {
          const { error: eqErr } = await supabase
            .from('copy_subscriptions')
            .update({ current_equity: nextEquity })
            .eq('id', sub.id);
          if (eqErr) return json({ error: eqErr.message }, 500);
        }
      }
    }

    const masterEntry = Number(masterTrade.entry_price);
    const isWin = masterTrade.side === 'buy' ? exitPrice > masterEntry : exitPrice < masterEntry;
    const totalTrades = Number(trader.trades_count || 0) + 1;
    const winsCount = Number(trader.wins_count || 0) + (isWin ? 1 : 0);
    const lossesCount = Number(trader.losses_count || 0) + (isWin ? 0 : 1);
    const winRate = Number(((winsCount / totalTrades) * 100).toFixed(2));

    const { error: trErr } = await supabase
      .from('traders')
      .update({
        trades_count: totalTrades,
        wins_count: winsCount,
        losses_count: lossesCount,
        win_rate: winRate,
      })
      .eq('id', trader.id);
    if (trErr) {
      return json({ error: trErr.message }, 500);
    }

    return json({ success: true, event: 'close', closed_count: (openTrades || []).length });
  }

  return json({ error: 'Unsupported event type' }, 400);
});
