import { useState } from 'react';
import type { FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { useSession } from '../auth/session';
import { getAuth, logout, messageFor } from '../auth/supabase';

type Mode = 'login' | 'register' | 'forgot' | 'reset';
const headings = { login: 'Welcome back', register: 'Create your account', forgot: 'Reset your password', reset: 'Choose a new password' };
const actions = { login: 'Sign in', register: 'Create account', forgot: 'Send reset link', reset: 'Save new password' };

export function AccountForm({ mode }: { mode: Mode }) {
  const { session, loading, callbackError } = useSession();
  const navigate = useNavigate();
  const returnTo: unknown = useLocation().state?.returnTo;
  const destination = typeof returnTo === 'string' && /^\/(dashboard(?:\/|\?|$)|profile(?:\?|$))/.test(returnTo) ? returnTo : '/dashboard';
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  if (loading) return <p role="status">Restoring session…</p>;
  if (session && (mode === 'login' || mode === 'register')) return <Navigate to={destination} replace />;
  if (mode === 'reset' && (callbackError || !session || sessionStorage.getItem('agripak-recovery-user') !== session.user.id)) {
    return <><h1>Request a new reset link</h1><p>This link is unavailable. Open a fresh link in the browser where you requested it.</p><Link to="/forgot-password">Request reset link</Link></>;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email') ?? '').trim();
    const password = String(data.get('password') ?? '');
    setError(''); setNotice(''); setBusy(true);
    try {
      if (mode === 'register') {
        const fullName = String(data.get('name') ?? '').trim();
        if (!fullName) throw new Error('Enter your full name.');
        const result = await getAuth().signUp({ email, password, options: {
          data: { full_name: fullName }, emailRedirectTo: location.origin + '/verify-email',
        } });
        if (result.error) throw result.error;
        navigate(result.data.session ? '/dashboard' : '/verify-email', { replace: true });
      } else if (mode === 'login') {
        const { error } = await getAuth().signInWithPassword({ email, password });
        if (error) throw error;
        navigate(destination, { replace: true });
      } else if (mode === 'forgot') {
        const { error } = await getAuth().resetPasswordForEmail(email, { redirectTo: location.origin + '/reset-password' });
        if (error) throw error;
        setNotice('If this email has an account, a reset link is on its way. Open it in this browser.');
      } else {
        if (password !== data.get('confirm')) throw new Error('The passwords must match.');
        const { error } = await getAuth().updateUser({ password });
        if (error) throw error;
        await logout();
        navigate('/login?reset=done', { replace: true });
      }
    } catch (err) { setError(messageFor(err)); }
    finally { setBusy(false); }
  }

  return <>
    <h1>{headings[mode]}</h1>
    {mode === 'login' && new URLSearchParams(location.search).get('reset') === 'done' && <p role="status">Password updated. Sign in with your new password.</p>}
    <form onSubmit={submit}>
      {mode === 'register' && <label>Full name<input name="name" autoComplete="name" required maxLength={100} /></label>}
      {mode !== 'reset' && <label>Email address<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>}
      {mode !== 'forgot' && <div><label htmlFor="account-password">{mode === 'reset' ? 'New password' : 'Password'}</label>
        <div className="password-field"><input id="account-password" name="password" type={visible ? 'text' : 'password'}
          minLength={mode === 'login' ? 1 : 8} required autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
          <button type="button" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18}/> : <Eye size={18}/>}</button></div></div>}
      {mode === 'reset' && <label>Confirm new password<input name="confirm" type={visible ? 'text' : 'password'} autoComplete="new-password" required minLength={8}/></label>}
      {mode === 'login' && <Link to="/forgot-password">Forgot password?</Link>}
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <button className="primary" disabled={busy}>{busy ? 'Please wait…' : actions[mode]}</button>
    </form>
    {mode === 'login' ? <p>New to AgriPak? <Link to="/register">Create an account</Link></p> : <Link to="/login">Back to sign in</Link>}
  </>;
}

export function VerifyEmail() {
  const { session, loading, callbackError } = useSession();
  if (loading) return <p role="status">Checking verification…</p>;
  if (callbackError) return <><h1>Verification link unavailable</h1><p>The link may have expired, already been used, or opened at a different address. If you already verified your email, sign in. Otherwise, request a new link and open it in this browser at the same AgriPak address.</p><Link to="/login">Sign in</Link><Link to="/resend-verification">Request another email</Link></>;
  if (session) return <><h1>Email verified</h1><Link to="/dashboard">Open dashboard</Link></>;
  return <><h1>Check your email</h1><p>If a confirmation email was sent, open the link in this browser at the same AgriPak address. You can sign in if your email is already verified.</p><Link to="/login">Continue to sign in</Link><Link to="/resend-verification">Request another email</Link></>;
}

export function ResendVerification() {
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get('email')).trim();
    setMessage('');
    setError('');
    setBusy(true);
    try {
      const { error } = await getAuth().resend({ type: 'signup', email, options: { emailRedirectTo: location.origin + '/verify-email' } });
      if (error) throw error;
      setMessage('If the address is eligible and still needs confirmation, check your inbox for a link. Already verified? Sign in instead.');
    } catch (err) { setError(messageFor(err)); }
    finally { setBusy(false); }
  }
  return <><h1>Verify your email</h1><form onSubmit={submit}><label>Email address<input type="email" name="email" required autoComplete="email"/></label>
    <button className="primary" disabled={busy}>{busy ? 'Please wait…' : 'Send confirmation email'}</button></form>
    {message && <p role="status">{message}</p>}{error && <p className="error" role="alert">{error}</p>}<Link to="/login">Sign in</Link></>;
}
