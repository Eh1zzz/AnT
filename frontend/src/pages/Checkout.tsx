import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { motion }    from 'framer-motion';
import { Loader2 }   from 'lucide-react';
import { useCart }   from '../context/CartContext';
import { orderApi }  from '../services/api';
import { formatNaira } from '../utils/format';
import type { ShippingAddress } from '../types';

interface Field {
  label: string; id: keyof ShippingAddress; type?: string; placeholder?: string;
  autoComplete: string; inputMode?: 'tel' | 'text';
}
const FIELDS: Field[] = [
  { label: 'Full Name',      id: 'full_name', placeholder: 'Ada Obi',               autoComplete: 'name' },
  { label: 'Phone Number',   id: 'phone',     placeholder: '08012345678', type: 'tel', inputMode: 'tel', autoComplete: 'tel' },
  { label: 'Street Address', id: 'address',   placeholder: '14 Bode Thomas Street', autoComplete: 'street-address' },
  { label: 'City',           id: 'city',      placeholder: 'Lagos',                 autoComplete: 'address-level2' },
  { label: 'State',          id: 'state',     placeholder: 'Lagos',                 autoComplete: 'address-level1' },
];

export default function Checkout() {
  const { items, totalPrice } = useCart();
  const [form,    setForm]    = useState<Partial<ShippingAddress>>({});
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState('');

  // Declarative redirect (calling navigate() while rendering is a side effect React warns about)
  if (!items.length) return <Navigate to="/shop" replace />;

  function handleChange(id: keyof ShippingAddress, val: string) {
    setForm((prev) => ({ ...prev, [id]: val }));
    setError('');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (loading) return;

    const shipping = {} as ShippingAddress;
    for (const f of FIELDS) {
      const v = (form[f.id] ?? '').trim();
      if (!v) { setError(`${f.label} is required`); return; }
      shipping[f.id] = v;
    }

    setLoading(true); setError('');
    try {
      // The server prices the cart from the database and reserves the stock; we only send ids + quantities.
      const result = await orderApi.initiate({
        shipping,
        items: items.map((i) => ({ variant_id: i.variant.id, quantity: i.quantity })),
      });
      if (new URL(result.authorization_url).protocol !== 'https:') throw new Error('bad checkout url');
      // The cart is cleared on the confirmation page once payment is confirmed (not here), so an abandoned
      // payment doesn't lose it. Keep `loading` true: we're navigating away and must not double-submit.
      window.location.assign(result.authorization_url);
    } catch (err) {
      setError(typeof err === 'string' ? err : 'Could not start payment. Please try again.');
      setLoading(false);
    }
  }

  return (
    <main className="pt-[60px] min-h-screen">
      <div className="border-b border-white/10 px-5 md:px-10 py-8">
        <p className="tag mb-2">Checkout</p>
        <h1 className="heading-lg">Complete Order</h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_420px] border-b border-white/10">
        {/* Form */}
        <motion.form
          onSubmit={handleSubmit}
          className="px-5 md:px-10 py-10 border-b lg:border-b-0 lg:border-r border-white/10 space-y-8"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }}
        >
          <div>
            <p className="tag mb-6">01 — Shipping Details</p>
            <div className="space-y-6">
              {FIELDS.map((f) => (
                <div key={f.id}>
                  <label htmlFor={f.id} className="block font-mono text-[10px] tracking-widest uppercase text-white/50 mb-2">
                    {f.label}
                  </label>
                  <input
                    id={f.id} name={f.id}
                    type={f.type ?? 'text'}
                    inputMode={f.inputMode}
                    autoComplete={f.autoComplete}
                    placeholder={f.placeholder}
                    value={form[f.id] ?? ''}
                    onChange={(e) => handleChange(f.id, e.target.value)}
                    className="input-ant"
                    required
                  />
                </div>
              ))}
            </div>
          </div>

          {error && (
            <p role="alert" className="font-mono text-[11px] text-red-400 border border-red-400/20 px-4 py-2">
              {error}
            </p>
          )}

          <div>
            <p className="tag mb-4">02 — Payment</p>
            <div className="border border-white/10 p-4 font-mono text-xs text-white/50 space-y-1">
              <p>Secure payment via Paystack</p>
              <p>Accepts cards, bank transfer, USSD</p>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="btn-solid w-full flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {loading ? <><Loader2 size={14} className="animate-spin" /> Processing…</> : `Pay ${formatNaira(totalPrice)}`}
          </button>
        </motion.form>

        {/* Order summary */}
        <aside className="px-6 md:px-10 py-10">
          <p className="tag mb-6">Order Summary</p>
          <div className="space-y-0 divide-y divide-white/10 border-t border-white/10">
            {items.map((item) => (
              <div key={item.variant.id} className="flex gap-4 py-4">
                <div className="w-12 h-16 bg-zinc-900 shrink-0 overflow-hidden">
                  {item.product.image_url && (
                    <img src={item.product.image_url} alt={item.product.name} className="w-full h-full object-cover grayscale" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold truncate">{item.product.name}</p>
                  <p className="font-mono text-[10px] text-white/50 mt-0.5">{item.variant.size} / {item.variant.color}</p>
                  <p className="font-mono text-[10px] text-white/50">Qty: {item.quantity}</p>
                </div>
                <p className="font-mono text-xs font-bold shrink-0">{formatNaira(item.product.base_price * item.quantity)}</p>
              </div>
            ))}
          </div>
          <div className="border-t border-white/20 pt-4 mt-2 flex justify-between">
            <span className="font-mono text-xs text-white/50 tracking-widest uppercase">Total</span>
            <span className="font-mono text-sm font-bold">{formatNaira(totalPrice)}</span>
          </div>
          <p className="font-mono text-[10px] text-white/40 mt-4 leading-relaxed">
            The final total is calculated by our server at payment, from current prices.
            Pre-order items ship within 3–4 weeks of production completion. In-stock items ship in 5–7 business days within Nigeria.
          </p>
        </aside>
      </div>
    </main>
  );
}
