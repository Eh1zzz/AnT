import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

/** Wrap a route's element to require a signed-in user; sends guests to /login and back again afterwards. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen pt-[60px] flex items-center justify-center" role="status" aria-label="Checking your session">
        <Loader2 size={22} className="animate-spin text-white/30" />
      </div>
    );
  }
  if (!user) {
    const back = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?redirect=${back}`} replace />;
  }
  return <>{children}</>;
}
