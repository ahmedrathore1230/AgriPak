import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router';
import { authConfigured, getAuth } from './supabase';

interface SessionState { session: Session | null; loading: boolean; callbackError: boolean }
const Context = createContext<SessionState>({ session: null, loading: true, callbackError: false });
export const useSession = () => useContext(Context);

async function finishEmailLink() {
  if (!['/verify-email', '/reset-password'].includes(location.pathname)) return false;
  const query = new URLSearchParams(location.search);
  const hash = new URLSearchParams(location.hash.slice(1));
  const code = query.get('code');
  const tokenHash = query.get('token_hash');
  if (!code && !tokenHash && !query.has('error') && !query.has('error_code')
      && !hash.has('error') && !hash.has('error_code') && !hash.has('access_token')) return false;
  history.replaceState(history.state, '', location.pathname);
  sessionStorage.removeItem('agripak-recovery-user');
  const type = location.pathname === '/reset-password' ? 'recovery' : 'email';
  if (!code && (!tokenHash || query.get('type') !== type)) return true;
  const flowId = query.get('sb_flow_id');
  const { data, error } = code ? await getAuth().exchangeCodeForSession(code, flowId ? { flowId } : undefined)
    : await getAuth().verifyOtp({ token_hash: tokenHash!, type });
  if (error || !data.session) return true;
  if (location.pathname === '/reset-password') sessionStorage.setItem('agripak-recovery-user', data.session.user.id);
  return false;
}

// A PKCE code is single-use, including during React Strict Mode remounts.
const callbackLocation = { pathname: location.pathname, key: history.state?.key ?? 'default' };
const emailLink = finishEmailLink().catch(() => true);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { pathname, key } = useLocation();
  const [state, setState] = useState<SessionState>({ session: null, loading: true, callbackError: false });
  useEffect(() => {
    if (!authConfigured) { setState({ session: null, loading: false, callbackError: false }); return; }
    let active = true;
    const { data } = getAuth().onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') sessionStorage.removeItem('agripak-recovery-user');
      if (active) setState(previous => ({ ...previous, session }));
    });
    void emailLink.then(async callbackError => {
      const { data: { session } } = await getAuth().getSession();
      if (active) setState({ session, loading: false, callbackError });
    }).catch(() => { if (active) setState({ session: null, loading: false, callbackError: true }); });
    return () => { active = false; data.subscription.unsubscribe(); };
  }, []);
  const callbackError = state.callbackError && pathname === callbackLocation.pathname && key === callbackLocation.key;
  return <Context.Provider value={{ ...state, callbackError }}>{children}</Context.Provider>;
}
