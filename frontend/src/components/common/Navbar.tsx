import { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ShoppingBag, X, Menu } from 'lucide-react';
import { useCart }  from '../../context/CartContext';
import { useAuth }  from '../../context/AuthContext';
import { CATEGORIES } from '../../constants/categories';

// Rendered from the shared category list so the nav, footer and shop filters can never disagree again.
const LINKS = [
  { to: '/shop', label: 'Shop', category: '' },
  ...CATEGORIES.map((c) => ({ to: `/shop?category=${c.id}`, label: c.label, category: c.id as string })),
];

export function Navbar() {
  const { totalItems, setIsOpen } = useCart();
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();

  // NavLink only compares the path, which made every /shop?… link look active at once.
  const currentCategory = searchParams.get('category') ?? '';
  const preorderOnly = searchParams.get('preorder') === 'true';
  const isActive = (category: string) => pathname === '/shop' && !preorderOnly && currentCategory === category;

  const signOut = () => { logout(); setMobileOpen(false); navigate('/'); };

  return (
    <>
      <header className="fixed top-0 left-0 right-0 z-30 h-[60px] bg-black border-b border-white/10">
        <div className="flex items-center justify-between h-full px-5 md:px-10">
          {/* Logo */}
          <Link to="/" className="font-mono text-md tracking-[0.3em] font-bold">
            AnT
          </Link>

          {/* Desktop nav (hamburger below lg: eight categories don't fit at tablet widths) */}
          <nav className="hidden lg:flex items-center gap-6" aria-label="Main">
            {LINKS.map((l) => (
              <Link key={l.to} to={l.to}
                aria-current={isActive(l.category) ? 'page' : undefined}
                className={`tag transition-colors ${isActive(l.category) ? 'text-white' : 'hover:text-white/70'}`}>
                {l.label}
              </Link>
            ))}
          </nav>

          {/* Right actions */}
          <div className="flex items-center gap-4">
            {user ? (
              <>
                <Link to="/orders" className="hidden lg:inline tag hover:text-white transition-colors">Orders</Link>
                <button onClick={signOut} className="hidden lg:inline tag hover:text-white transition-colors">Sign out</button>
              </>
            ) : (
              <Link to="/login" className="hidden lg:inline tag hover:text-white transition-colors">Sign in</Link>
            )}
            <button
              onClick={() => setIsOpen(true)}
              className="relative p-1 hover:opacity-70 transition-opacity"
              aria-label="Open cart"
            >
              <ShoppingBag size={18} strokeWidth={1.5} />
              {totalItems > 0 && (
                <span className="absolute -top-1.5 -right-1.5 bg-white text-black text-[9px] font-mono w-4 h-4 rounded-full flex items-center justify-center">
                  {totalItems}
                </span>
              )}
            </button>
            {/* Mobile hamburger */}
            <button
              className="lg:hidden p-1"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileOpen}
            >
              {mobileOpen ? <X size={18} strokeWidth={1.5} /> : <Menu size={18} strokeWidth={1.5} />}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile menu */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            className="fixed inset-0 z-20 bg-black pt-[60px] flex flex-col px-6 overflow-y-auto"
            initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <nav className="flex flex-col gap-0 mt-6 border-t border-white/10" aria-label="Mobile">
              {LINKS.map((l) => (
                <button key={l.to}
                  onClick={() => { navigate(l.to); setMobileOpen(false); }}
                  className="text-left heading-lg py-5 border-b border-white/10 hover:text-white/60 transition-colors"
                >
                  {l.label}
                </button>
              ))}
              {user ? (
                <>
                  <button onClick={() => { navigate('/orders'); setMobileOpen(false); }}
                    className="text-left heading-lg py-5 border-b border-white/10 hover:text-white/60 transition-colors">Orders</button>
                  <button onClick={signOut}
                    className="text-left heading-lg py-5 border-b border-white/10 hover:text-white/60 transition-colors">Sign out</button>
                </>
              ) : (
                <button onClick={() => { navigate('/login'); setMobileOpen(false); }}
                  className="text-left heading-lg py-5 border-b border-white/10 hover:text-white/60 transition-colors">Sign in</button>
              )}
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
