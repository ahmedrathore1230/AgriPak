import { createClient, isAuthError } from '@supabase/supabase-js';
import axios from 'axios';
import { apiBaseUrl } from '../api/client';

export const authConfigured = Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY);
const client = authConfigured ? createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, {
  auth: { flowType: 'pkce', detectSessionInUrl: false, persistSession: true, autoRefreshToken: true },
}) : null;

export function getAuth() {
  if (!client) throw new Error('Supabase Auth is not configured for this frontend.');
  return client.auth;
}

export const accountApi = axios.create({ baseURL: apiBaseUrl, timeout: 12000 });
accountApi.interceptors.request.use(async config => {
  const base = new URL(apiBaseUrl + '/', location.origin);
  const destination = new URL(accountApi.getUri(config), location.origin);
  if (destination.origin !== base.origin || !destination.pathname.startsWith(base.pathname)) {
    throw new Error('Invalid API destination.');
  }
  const { data, error } = await getAuth().getSession();
  if (error || !data.session) throw new Error('Sign in to continue.');
  config.headers.Authorization = 'Bearer ' + data.session.access_token;
  return config;
});

export function messageFor(error: unknown) {
  if (isAuthError(error)) {
    if (error.status === 429 || error.code === 'over_email_send_rate_limit') {
      return 'Too many requests. Wait before requesting another email or trying again.';
    }
    if (error.code === 'email_address_not_authorized') {
      return 'AgriPak’s email provider cannot send to this address. Contact the project administrator.';
    }
    if (error.code === 'email_not_confirmed') return 'Confirm your email before signing in.';
    if (error.code === 'otp_expired') return 'This email link has expired or was already used. Request a fresh link.';
  }
  if (axios.isAxiosError(error)) {
    if (error.response?.status === 401) return 'Your session has expired. Please sign in again.';
    if (error.response?.status === 403) return 'This account does not have access.';
    if (error.response?.status === 400) return 'Check the form and try again.';
    return 'The AgriPak API is unavailable. Please try again.';
  }
  return error instanceof Error ? error.message : 'The request could not be completed.';
}

export async function logout() {
  sessionStorage.removeItem('agripak-recovery-user');
  const { error } = await getAuth().signOut({ scope: 'local' });
  if (error) throw error;
}
