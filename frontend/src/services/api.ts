import axios from 'axios';
import type { ApiResponse, AuthResponse, Product, Order, User, ShippingAddress } from '../types';

const BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';
if (import.meta.env.PROD && !import.meta.env.VITE_API_URL) {
  // A production build without VITE_API_URL would silently talk to localhost.
  console.error('VITE_API_URL is not set: this build will try to reach http://localhost:4000/api');
}

// ── Session token ─────────────────────────────────────────────────
// NOTE: localStorage is readable by any script on the page. Moving to an HttpOnly cookie is the next step
// (see the security review, finding S12).
const TOKEN_KEY = 'ant_token';
export const tokenStore = {
  get:   () => localStorage.getItem(TOKEN_KEY),
  set:   (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};
/** Fired when the server says our saved token is no longer valid, so the UI can sign the user out. */
export const UNAUTHORIZED_EVENT = 'ant:unauthorized';

const client = axios.create({ baseURL: BASE, headers: { 'Content-Type': 'application/json' } });

client.interceptors.request.use((config) => {
  const token = tokenStore.get();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

client.interceptors.response.use(
  (r) => r,
  (err) => {
    // Only treat a 401 as "session expired" if we actually had a token (a wrong password is also a 401).
    if (err.response?.status === 401 && tokenStore.get()) {
      tokenStore.clear();
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }
    return Promise.reject(err.response?.data?.message ?? 'Network error');
  },
);

// ── Auth ──────────────────────────────────────────────────────────
export interface RegisterInput {
  first_name: string; last_name: string; email: string; password: string; phone_number?: string;
}
export const authApi = {
  register: (d: RegisterInput) => client.post<AuthResponse>('/auth/register', d).then((r) => r.data),
  login:    (email: string, password: string) => client.post<AuthResponse>('/auth/login', { email, password }).then((r) => r.data),
  me:       () => client.get<{ user: User }>('/auth/me').then((r) => r.data),
};

// ── Products ──────────────────────────────────────────────────────
export const productApi = {
  list: (category?: string) =>
    client.get<ApiResponse<Product[]>>('/products', { params: category ? { category } : {} }).then((r) => r.data.data ?? []),
  getBySlug: (slug: string) =>
    client.get<ApiResponse<Product>>(`/products/${encodeURIComponent(slug)}`).then((r) => r.data.data!),
};

// ── Orders ────────────────────────────────────────────────────────
export const orderApi = {
  initiate: (d: { shipping: ShippingAddress; items: { variant_id: number; quantity: number }[] }) =>
    client
      .post<{ success: boolean; data: { order_id: number; reference: string; total_amount: number; authorization_url: string } }>('/orders/initiate', d)
      .then((r) => r.data.data!),
  myOrders: () => client.get<ApiResponse<Order[]>>('/orders').then((r) => r.data.data ?? []),
  verify:   (reference: string) =>
    client.get<ApiResponse<Order>>(`/orders/verify/${encodeURIComponent(reference)}`).then((r) => r.data.data!),
};
