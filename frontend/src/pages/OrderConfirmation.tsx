import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { CheckCircle, Loader2, XCircle } from 'lucide-react';
import { orderApi } from '../services/api';
import { useCart } from '../context/CartContext';
import { formatNaira } from '../utils/format';
import type { Order } from '../types';

const POLL_MS = 2500;
const MAX_POLLS = 12;          // ≈ 30 s of waiting for the bank / Paystack to confirm
const MAX_ERRORS = 3;
const WHATSAPP = import.meta.env.VITE_WHATSAPP as string | undefined;   // no placeholder number: hide the button if unset

export default function OrderConfirmation() {
  const [params]  = useSearchParams();
  const reference = params.get('ref') ?? params.get('reference') ?? params.get('trxref') ?? '';
  const { clearCart } = useCart();

  const [order,   setOrder]   = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState('');
  const [gaveUp,  setGaveUp]  = useState(false);

  useEffect(() => {
    if (!reference) { setError('No order reference found.'); setLoading(false); return; }
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let polls = 0;
    let errors = 0;

    const tick = async () => {
      try {
        const o = await orderApi.verify(reference);   // the server reconciles with Paystack when the order is still unpaid
        if (stopped) return;
        setOrder(o); setLoading(false); setError('');
        if (o.payment_status === 'unpaid') {
          if (++polls >= MAX_POLLS) setGaveUp(true);
          else timer = setTimeout(tick, POLL_MS);     // keep polling until it flips to paid (the old code stopped after one success)
        }
      } catch (err) {
        if (stopped) return;
        if (++errors < MAX_ERRORS) timer = setTimeout(tick, 2000);
        else { setError(typeof err === 'string' ? err : 'Could not verify your order.'); setLoading(false); }
      }
    };
    void tick();
    return () => { stopped = true; if (timer) clearTimeout(timer); };
  }, [reference]);

  // Empty the cart only once the payment is actually confirmed
  useEffect(() => { if (order?.payment_status === 'paid') clearCart(); }, [order?.payment_status, clearCart]);

  if (loading) return (
    <div className="min-h-screen pt-[60px] flex items-center justify-center" role="status" aria-label="Checking your payment">
      <Loader2 size={24} className="animate-spin text-white/30" />
    </div>
  );

  if (error || !order) return (
    <div className="min-h-screen pt-[60px] flex flex-col items-center justify-center gap-6 px-6 text-center">
      <XCircle size={40} strokeWidth={1} className="text-red-400" />
      <p className="font-mono text-xs text-white/50 tracking-widest uppercase">{error || 'Order not found'}</p>
      <Link to="/orders" className="btn-ghost">View my orders</Link>
    </div>
  );

  const isPaid   = order.payment_status === 'paid';
  const isFailed = order.payment_status === 'failed';

  return (
    <main className="min-h-screen pt-[60px]">
      <motion.div
        className="max-w-lg mx-auto px-5 py-16"
        initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
      >
        {/* Status icon */}
        <div className="mb-10 flex flex-col items-start gap-4">
          {isPaid
            ? <CheckCircle size={36} strokeWidth={1.2} className="text-white" />
            : isFailed
            ? <XCircle size={36} strokeWidth={1.2} className="text-red-400" />
            : <Loader2 size={36} strokeWidth={1.2} className={`text-white/40 ${gaveUp ? '' : 'animate-spin'}`} />
          }
          <div>
            <p className="tag mb-2">{isPaid ? 'Payment Confirmed' : isFailed ? 'Payment Not Completed' : 'Payment Processing'}</p>
            <h1 className="heading-xl">
              {isPaid ? <>Order<br />Confirmed.</> : isFailed ? <>Not<br />Completed.</> : <>Hold<br />Tight.</>}
            </h1>
          </div>
        </div>

        {/* Order summary */}
        <div className="border border-white/10 divide-y divide-white/10 mb-8">
          <div className="p-5 flex justify-between">
            <span className="font-mono text-[10px] text-white/50 tracking-widest uppercase">Order Ref</span>
            <span className="font-mono text-xs">{order.payment_reference}</span>
          </div>
          <div className="p-5 flex justify-between">
            <span className="font-mono text-[10px] text-white/50 tracking-widest uppercase">Status</span>
            <span className={`font-mono text-xs uppercase tracking-wider ${isPaid ? 'text-white' : 'text-white/50'}`}>
              {order.order_status}
            </span>
          </div>
          <div className="p-5 flex justify-between">
            <span className="font-mono text-[10px] text-white/50 tracking-widest uppercase">{isPaid ? 'Total Paid' : 'Order Total'}</span>
            <span className="font-mono text-sm font-bold">{formatNaira(order.total_amount)}</span>
          </div>
          {order.items?.map((item) => (
            <div key={item.id} className="p-5 flex justify-between text-white/60">
              <span className="font-mono text-xs">{item.product_name} — {item.size} / {item.color}</span>
              <span className="font-mono text-xs">×{item.quantity}</span>
            </div>
          ))}
        </div>

        <p className="font-mono text-[11px] text-white/50 leading-relaxed mb-8 border-l-2 border-white/20 pl-4">
          {isPaid
            ? 'Your order is now in the production queue. In-stock items ship within 5–7 days; pre-order items within 3–4 weeks. Keep your order reference — you can follow this order any time under Orders.'
            : isFailed
            ? 'This order was cancelled and the items were released. If you were charged, contact us with your order reference and we will sort it out.'
            : gaveUp
            ? 'Your bank has not confirmed the payment yet. If you were debited, your order will update automatically — check Orders again in a few minutes, or contact us with your reference.'
            : 'We\u2019re waiting for payment confirmation. This usually takes under a minute. You can leave this page open.'}
        </p>

        <div className="flex gap-3">
          <Link to="/orders" className="btn-ghost flex-1 text-center">My Orders</Link>
          {WHATSAPP ? (
            <a
              href={`https://wa.me/${WHATSAPP}?text=${encodeURIComponent('Hi, I\u2019d like to check on my order: ' + order.payment_reference)}`}
              target="_blank" rel="noreferrer"
              className="btn-solid flex-1 text-center"
            >
              Ask on WhatsApp
            </a>
          ) : (
            <Link to="/shop" className="btn-solid flex-1 text-center">Continue Shopping</Link>
          )}
        </div>
      </motion.div>
    </main>
  );
}
