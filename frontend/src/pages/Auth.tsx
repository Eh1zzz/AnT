import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { safeRedirect } from '../utils/redirect';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Auth({ mode }: { mode: 'login' | 'register' }) {
  const isRegister = mode === 'register';
  const { user, loading: checking, login, register } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const redirect = safeRedirect(params.get('redirect'));
  const redirectQs = params.get('redirect') ? `?redirect=${encodeURIComponent(redirect)}` : '';

  const [form, setForm] = useState({ first_name: '', last_name: '', email: '', phone_number: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!checking && user) return <Navigate to={redirect} replace />;

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setError('');
  };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const email = form.email.trim();
    if (isRegister && (!form.first_name.trim() || !form.last_name.trim())) return setError('Please enter your first and last name.');
    if (!EMAIL_RE.test(email)) return setError('Enter a valid email address.');
    if (isRegister && form.password.length < 8) return setError('Password must be at least 8 characters.');
    if (!isRegister && !form.password) return setError('Enter your password.');

    setBusy(true);
    try {
      if (isRegister) {
        await register({
          first_name: form.first_name.trim(), last_name: form.last_name.trim(), email,
          password: form.password, phone_number: form.phone_number.trim() || undefined,
        });
      } else {
        await login(email, form.password);
      }
      navigate(redirect, { replace: true });
    } catch (err) {
      setError(typeof err === 'string' ? err : 'Something went wrong. Please try again.');
      setBusy(false);
    }
  }

  const field = (id: keyof typeof form, label: string, opts: { type?: string; autoComplete: string; placeholder?: string; inputMode?: 'tel' | 'email' | 'text' }) => (
    <div>
      <label htmlFor={id} className="block font-mono text-[10px] tracking-widest uppercase text-white/50 mb-2">{label}</label>
      <input
        id={id} name={id} value={form[id]} onChange={set(id)} className="input-ant"
        type={opts.type ?? 'text'} autoComplete={opts.autoComplete} placeholder={opts.placeholder} inputMode={opts.inputMode}
      />
    </div>
  );

  return (
    <main className="pt-[60px] min-h-screen">
      <div className="border-b border-white/10 px-5 md:px-10 py-8">
        <p className="tag mb-2">{isRegister ? 'Create account' : 'Welcome back'}</p>
        <h1 className="heading-lg">{isRegister ? 'Join' : 'Sign in'}</h1>
      </div>

      <form onSubmit={onSubmit} className="max-w-md px-5 md:px-10 py-10 space-y-6" noValidate>
        {isRegister && (
          <div className="grid grid-cols-2 gap-6">
            {field('first_name', 'First name', { autoComplete: 'given-name' })}
            {field('last_name', 'Last name', { autoComplete: 'family-name' })}
          </div>
        )}
        {field('email', 'Email', { type: 'email', autoComplete: 'email', inputMode: 'email', placeholder: 'you@example.com' })}
        {isRegister && field('phone_number', 'Phone (optional)', { type: 'tel', autoComplete: 'tel', inputMode: 'tel', placeholder: '08012345678' })}
        {field('password', 'Password', { type: 'password', autoComplete: isRegister ? 'new-password' : 'current-password', placeholder: isRegister ? 'At least 8 characters' : undefined })}

        {error && (
          <p role="alert" className="font-mono text-[11px] text-red-400 border border-red-400/20 px-4 py-2">{error}</p>
        )}

        <button type="submit" disabled={busy} className="btn-solid w-full flex items-center justify-center gap-2 disabled:opacity-50">
          {busy ? <><Loader2 size={14} className="animate-spin" /> Please wait…</> : isRegister ? 'Create account' : 'Sign in'}
        </button>

        <p className="font-mono text-[11px] text-white/50">
          {isRegister ? 'Already have an account? ' : 'New here? '}
          <Link to={`${isRegister ? '/login' : '/register'}${redirectQs}`} className="text-white underline underline-offset-4">
            {isRegister ? 'Sign in' : 'Create an account'}
          </Link>
        </p>
      </form>
    </main>
  );
}
