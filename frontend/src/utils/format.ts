/** ₦ formatting shared by the storefront. Accepts numbers or numeric strings (MySQL DECIMAL can arrive as text). */
export const formatNaira = (n: number | string): string =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(Number(n));
