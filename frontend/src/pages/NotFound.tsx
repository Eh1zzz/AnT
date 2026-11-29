import { Link } from 'react-router-dom';

export default function NotFound() {
  return (
    <main className="min-h-screen pt-[60px] flex flex-col items-center justify-center gap-6 px-6 text-center">
      <p className="tag">404</p>
      <h1 className="heading-lg">Page not found</h1>
      <Link to="/shop" className="btn-ghost">Back to the shop</Link>
    </main>
  );
}
