/**
 * Post-login redirect target taken from ?redirect=… — only same-site relative paths are allowed.
 * Blocks open redirects such as //evil.com, https://evil.com, /\evil.com and javascript: URLs.
 */
export function safeRedirect(value: string | null | undefined): string {
  return value && /^\/(?!\/)[^\\]*$/.test(value) && !/[\u0000-\u001F]/.test(value) ? value : '/';
}
