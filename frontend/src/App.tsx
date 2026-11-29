import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { Navbar }      from './components/common/Navbar';
import { CartDrawer }  from './components/shop/CartDrawer';
import { RequireAuth } from './components/common/RequireAuth';
import Home              from './pages/Home';
import Shop              from './pages/Shop';
import ProductDetail     from './pages/ProductDetail';
import Checkout          from './pages/Checkout';
import OrderConfirmation from './pages/OrderConfirmation';
import Auth              from './pages/Auth';
import Orders            from './pages/Orders';
import NotFound          from './pages/NotFound';

export default function App() {
  return (
    <BrowserRouter>
      <Navbar />
      <CartDrawer />
      <Routes>
        <Route path="/"                    element={<Home />} />
        <Route path="/shop"                element={<Shop />} />
        <Route path="/product/:slug"       element={<ProductDetail />} />
        <Route path="/login"               element={<Auth mode="login" />} />
        <Route path="/register"            element={<Auth mode="register" />} />
        <Route path="/checkout"            element={<RequireAuth><Checkout /></RequireAuth>} />
        <Route path="/orders"              element={<RequireAuth><Orders /></RequireAuth>} />
        <Route path="/order-confirmation"  element={<RequireAuth><OrderConfirmation /></RequireAuth>} />
        <Route path="*"                    element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  );
}
