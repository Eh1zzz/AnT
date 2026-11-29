import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { orderApi } from '../services/api';
import { formatNaira } from '../utils/format';
import type { Order } from '../types';

function statusLabel(o: Order): { text: string; tone: string } {
  if (o.payment_status === 'paid' && o.order_status === 'cancelled') return { text: 'Paid — needs attention', tone: 'text-amber-400' };
  if (o.payment_status === 'paid') return { text: o.order_status, tone: 'text-white' };
  if (o.payment_status === 'failed' || o.order_status === 'cancelled') return { text: 'Cancelled', tone: 'text-white/50' };
  return { text: 'Awaiting payment', tone: 'text-white/50' };
}

export default function Orders() {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setOrders(null); setError('');
    orderApi.myOrders()
      .then((o) => { if (!cancelled) setOrders(o); })
      .catch((e) => { if (!cancelled) setError(typeof e === 'string' ? e : 'Could not load your orders.'); });
    return () => { cancelled = true; };
  }, [attempt]);

  return (
    <main className="pt-[60px] min-h-screen">
      <div className="border-b border-white/10 px-5 md:px-10 py-8">
        <p className="tag mb-2">Account</p>
        <h1 className="heading-lg">Your orders</h1>
      </div>

      <div className="max-w-3xl px-5 md:px-10 py-10">
        {error ? (
          <div className="space-y-4">
            <p role="alert" className="font-mono text-[11px] text-red-400 border border-red-400/20 px-4 py-2">{error}</p>
            <button className="btn-ghost" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
          </div>
        ) : orders === null ? (
          <div className="space-y-px" aria-busy="true">
            {[0, 1, 2].map((i) => <div key={i} className="h-24 bg-zinc-950 animate-pulse border border-white/10" />)}
          </div>
        ) : orders.length === 0 ? (
          <div className="space-y-4">
            <p className="font-mono text-xs tracking-widest uppercase text-white/50">No orders yet</p>
            <Link to="/shop" className="btn-ghost inline-block">Browse the shop</Link>
          </div>
        ) : (
          <ul className="divide-y divide-white/10 border border-white/10">
            {orders.map((o) => {
              const s = statusLabel(o);
              return (
                <li key={o.id} className="p-5 space-y-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-mono text-xs">{o.payment_reference}</span>
                    <span className={`font-mono text-[11px] uppercase tracking-wider ${s.tone}`}>{s.text}</span>
                  </div>
                  <ul className="space-y-1">
                    {o.items?.map((it) => (
                      <li key={it.id} className="flex justify-between font-mono text-[11px] text-white/60">
                        <span>{it.product_name} — {it.size} / {it.color}</span>
                        <span>×{it.quantity}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="flex justify-between items-center pt-1">
                    <span className="font-mono text-[10px] text-white/50">{new Date(o.created_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                    <span className="font-mono text-sm font-bold">{formatNaira(o.total_amount)}</span>
                  </div>
                  {o.payment_status === 'unpaid' && o.order_status === 'pending' && (
                    <Link to={`/order-confirmation?ref=${encodeURIComponent(o.payment_reference ?? '')}`} className="font-mono text-[11px] underline underline-offset-4 text-white/70 hover:text-white">
                      Check payment status
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </main>
  );
}
