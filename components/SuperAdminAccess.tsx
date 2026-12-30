'use client';
import { isAdmin as isAdminEmail } from '../lib/admins';
import { AppForm, FormInput, FormSelect, FormTextarea } from './FormControls';

import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Icon } from './Icon';

type SetupStatus = { authorized: boolean; is_setup: boolean; username: string | null };
type RpcResult = { ok?: boolean; message?: string; expires_at?: string };


export function SuperAdminAccess({ db, userId, email, onGranted, onReturn, onLogout, isAdmin = false }: {
  db: SupabaseClient;
  userId: string;
  email: string;
  onGranted: () => void;
  onReturn: () => void;
  onLogout?: () => void;
  isAdmin?: boolean;
}) {
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [mode, setMode] = useState<'login' | 'recover'>('login');
  const [existingAccount, setExistingAccount] = useState(false);
  const [username, setUsername] = useState(() => `admin_${email.split('@')[0].replace(/[^a-zA-Z0-9_.-]/g, '')}`.slice(0, 32));
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [accountPassword, setAccountPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const authorizedLocally = isAdminEmail(email.trim());
  const passwordChecks = useMemo(() => ({
    length: password.length >= 12,
    upper: /[A-Z]/.test(password),
    lower: /[a-z]/.test(password),
    number: /\d/.test(password),
    symbol: /[^A-Za-z0-9]/.test(password),
  }), [password]);
  const strongPassword = Object.values(passwordChecks).every(Boolean)
    && !['password123!', 'qwerty123456!', 'admin123456!'].includes(password.toLowerCase());
  const usernameValid = /^[a-zA-Z][a-zA-Z0-9_.-]{2,31}$/.test(username.trim());
  const isSetup = Boolean(status?.is_setup) || existingAccount;

  useEffect(() => {
    let active = true;
    void db.rpc('super_admin_setup_status').then(({ data, error: statusError }) => {
      if (!active) return;
      if (statusError) setError(`Admin setup status could not be checked: ${statusError.message}`);
      else {
        const nextStatus = data as SetupStatus;
        setStatus(nextStatus);
        if (nextStatus.username) setUsername(nextStatus.username);
      }
      setLoadingStatus(false);
    });
    return () => { active = false; };
  }, [db]);

  function showExistingLogin(message: string) {
    setExistingAccount(true);
    setMode('login');
    setPassword('');
    setConfirmPassword('');
    setError('');
    setNotice(message);
  }

  async function submitSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const diagnostic = (...args: unknown[]) => { if (process.env.NODE_ENV === 'development') console.info('[super-admin-setup]', ...args); };
    diagnostic('Form submission started', { userId, email, rpc: 'setup_super_admin' });
    if (!authorizedLocally) { setError('This account is not authorized for admin setup.'); return; }
    if (!usernameValid) { setError('Choose a valid username: 3–32 characters, starting with a letter.'); return; }
    if (!strongPassword) { setError('Meet all password requirements before creating the Super Admin account.'); return; }
    if (password !== confirmPassword) { setError('The passwords do not match.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      const { data, error: setupError, status: httpStatus } = await db.rpc('setup_super_admin', { p_username: username.trim(), p_password: password });
      diagnostic('RPC response', { data, errorCode: setupError?.code ?? null, errorMessage: setupError?.message ?? null, httpStatus });
      if (setupError?.code === '23505') {
        setError('This username is already taken by another admin account. Choose a different username and try again.');
        return;
      }
      if (setupError) throw new Error(`${setupError.message} (code ${setupError.code}, HTTP ${httpStatus})`);
      const result = data as RpcResult | null;
      if (!result?.ok) throw new Error(result?.message ?? 'Super Admin setup could not be completed.');
      const { data: adminAccess, error: accessError } = await db.rpc('is_admin');
      if (accessError || !adminAccess) throw new Error('The account was created, but the secure admin session could not be confirmed. Sign in again and retry.');
      setPassword('');
      setConfirmPassword('');
      setNotice('Super Admin account created. Opening the secure dashboard…');
      onGranted();
    } catch (cause) {
      setError(cause instanceof Error ? `Setup could not be completed: ${cause.message}` : 'Super Admin setup could not be completed. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!username.trim() || !password) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const { data, error: verifyError } = await db.rpc('verify_super_admin', { p_username: username.trim(), p_password: password });
      if (verifyError) throw new Error(`Admin login could not complete: ${verifyError.message}`);
      const result = data as RpcResult | null;
      if (!result?.ok) throw new Error(result?.message ?? 'These credentials could not be verified.');
      const { data: access, error: accessError } = await db.rpc('is_admin');
      if (accessError || !access) throw new Error('The secure admin session could not be opened. Sign in again and retry.');
      onGranted();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Admin login failed. Check your connection and try again.');
    } finally {
      setPassword('');
      setBusy(false);
    }
  }

  async function submitRecovery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!usernameValid || !strongPassword || password !== confirmPassword || !accountPassword) return;
    setBusy(true); setError(''); setNotice('');
    const reauthClient = db;
    try {
      const { data: authData, error: authError } = await reauthClient.auth.signInWithPassword({ email, password: accountPassword });
      if (authError || authData.user?.id !== userId) throw new Error('Your Qlipzagram account password could not be verified.');
      const { data, error: recoveryError } = await db.rpc('recover_super_admin_credentials', { p_username: username.trim(), p_password: password });
      if (recoveryError) throw new Error(recoveryError.message);
      const result = data as RpcResult | null;
      if (!result?.ok) throw new Error(result?.message ?? 'Recovery could not be completed.');
      setMode('login');
      setUsername('');
      setPassword('');
      setConfirmPassword('');
      setAccountPassword('');
      setNotice('Admin credentials were reset. Sign in with the new username and password.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Admin credential recovery failed.');
    } finally {
      // Keep the shared authenticated browser session intact.
      setBusy(false);
    }
  }

  async function sendAccountPasswordReset() {
    setBusy(true); setError(''); setNotice('');
    try {
      const { error: resetError } = await db.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/`,
      });
      if (resetError) throw resetError;
      setNotice(`If Supabase Auth can deliver mail for ${email}, a password reset link is on its way. Check Inbox, Spam, and Promotions.`);
    } catch (cause) {
      setError(cause instanceof Error ? `Reset email could not be requested: ${cause.message}` : 'Reset email could not be requested. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function logoutAdmin() {
    setBusy(true);
    const { error: logoutError } = await db.rpc('logout_super_admin');
    setBusy(false);
    if (logoutError) { setError(`Admin logout could not be confirmed: ${logoutError.message}`); return; }
    onLogout?.();
  }

  return <main className="super-admin-access-page">
    <section className="super-admin-access-card">
      <div className="super-admin-access-brand"><span className="super-admin-access-mark">T</span><span><strong>Qlipzagram</strong><small>SECURE ADMINISTRATION</small></span></div>
      {loadingStatus ? <div className="super-admin-access-loading" role="status"><span className="admin-access-spinner"/>Checking authorized account…</div> : !authorizedLocally || !status?.authorized ? <>
        <p className="eyebrow">RESTRICTED ACCESS</p><h1>Admin access unavailable</h1><p className="muted">This setup is available only to the verified authorized Qlipzagram account.</p><button type="button" className="button button-outline" onClick={onReturn}>Return to Qlipzagram</button>
      </> : <>
        <p className="eyebrow">{isSetup ? 'SUPER ADMIN' : 'ONE-TIME PROVISIONING'}</p>
        <h1>{isSetup ? mode === 'recover' ? 'Recover admin access' : 'Admin login' : 'Initial admin setup'}</h1>
        <p className="muted super-admin-access-intro">Signed in as <strong>{email}</strong>. {isSetup ? 'Verify your separate admin credentials to continue.' : 'Create the only Super Admin account for this verified identity.'}</p>
        {!isSetup ? <AppForm className="super-admin-access-form" onSubmit={event => void submitSetup(event)}>
          <label className="field-label">Admin username<FormInput autoComplete="username" value={username} maxLength={32} onChange={event => setUsername(event.target.value)} required placeholder="Choose a username"/><small>3–32 characters; start with a letter.</small></label>
          <label className="field-label">Admin password<div className="admin-password-field"><FormInput type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={password} maxLength={128} onChange={event => setPassword(event.target.value)} required placeholder="Create a strong password"/><button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(value => !value)}>{showPassword ? 'Hide' : 'Show'}</button></div></label>
          <div className="admin-password-checks" aria-label="Password requirements">{[['length', '12 or more characters'], ['upper', 'An uppercase letter'], ['lower', 'A lowercase letter'], ['number', 'A number'], ['symbol', 'A symbol']].map(([key, label]) => <span className={passwordChecks[key as keyof typeof passwordChecks] ? 'passed' : ''} key={key}><Icon name={passwordChecks[key as keyof typeof passwordChecks] ? 'check' : 'close'} size={14}/>{label}</span>)}</div>
          <label className="field-label">Confirm admin password<FormInput type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={confirmPassword} maxLength={128} onChange={event => setConfirmPassword(event.target.value)} required placeholder="Enter it again"/></label>
          {confirmPassword && password !== confirmPassword && <p className="admin-access-inline-error">Passwords do not match.</p>}
          <p className="muted tiny">The password is sent directly to the database security function for bcrypt hashing. Qlipzagram does not save or display it in plaintext.</p>
          {error && <p className="status-message" role="alert">{error}</p>}
          <button type="submit" className="button super-admin-primary" disabled={busy || !usernameValid || !strongPassword || password !== confirmPassword}>{busy ? 'Securing account…' : 'Create Super Admin'}</button>
          <button type="button" className="text-button super-admin-recovery-link" disabled={busy} onClick={() => showExistingLogin('')}>Already have an admin account? Log in</button>
        </AppForm> : mode === 'login' ? <AppForm className="super-admin-access-form" onSubmit={event => void submitLogin(event)}>
          <label className="field-label">Admin username<FormInput autoComplete="username" value={username} onChange={event => setUsername(event.target.value)} required/></label>
          <label className="field-label">Admin password<div className="admin-password-field"><FormInput type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required/><button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(value => !value)}>{showPassword ? 'Hide' : 'Show'}</button></div></label>
          {error && <p className="status-message" role="alert">{error}</p>}{notice && <p className="status-message" role="status">{notice}</p>}
          <button type="submit" className="button super-admin-primary" disabled={busy || !username.trim() || !password}>{busy ? 'Verifying…' : 'Secure admin login'}</button>
          <button type="button" className="text-button super-admin-recovery-link" onClick={() => { setMode('recover'); setError(''); setNotice(''); setPassword(''); }}>Forgot admin password?</button>
        </AppForm> : <AppForm className="super-admin-access-form" onSubmit={event => void submitRecovery(event)}>
          <p className="muted small">Forgot your Qlipzagram account password too? Send a reset link, update that password, then return here to create replacement admin credentials. Recovery expires other Super Admin sessions.</p>
          <button type="button" className="button button-outline" disabled={busy} onClick={() => void sendAccountPasswordReset()}>{busy ? 'Please wait…' : 'Email me a Qlipzagram password reset link'}</button>
          {notice && <p className="status-message" role="status">{notice}</p>}
          <label className="field-label">Qlipzagram account password<FormInput type="password" autoComplete="current-password" value={accountPassword} onChange={event => setAccountPassword(event.target.value)} required/></label>
          <label className="field-label">New admin username<FormInput autoComplete="username" value={username} maxLength={32} onChange={event => setUsername(event.target.value)} required/></label>
          <label className="field-label">New admin password<FormInput type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={password} maxLength={128} onChange={event => setPassword(event.target.value)} required/></label>
          <label className="field-label">Confirm new admin password<FormInput type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={confirmPassword} maxLength={128} onChange={event => setConfirmPassword(event.target.value)} required/></label>
          <div className="admin-password-checks" aria-label="Password requirements">{[['length', '12 or more characters'], ['upper', 'An uppercase letter'], ['lower', 'A lowercase letter'], ['number', 'A number'], ['symbol', 'A symbol']].map(([key, label]) => <span className={passwordChecks[key as keyof typeof passwordChecks] ? 'passed' : ''} key={key}><Icon name={passwordChecks[key as keyof typeof passwordChecks] ? 'check' : 'close'} size={14}/>{label}</span>)}</div>
          {error && <p className="status-message" role="alert">{error}</p>}
          <button className="button super-admin-primary" disabled={busy || !accountPassword || !usernameValid || !strongPassword || password !== confirmPassword}>{busy ? 'Recovering…' : 'Reset admin credentials'}</button>
          <button type="button" className="text-button super-admin-recovery-link" onClick={() => { setMode('login'); setError(''); setPassword(''); setConfirmPassword(''); setAccountPassword(''); }}>Back to admin login</button>
        </AppForm>}
        <div className="super-admin-access-footer"><button type="button" className="text-button" onClick={onReturn}>Back to Qlipzagram</button>{isAdmin && <button type="button" className="text-button danger" disabled={busy} onClick={() => void logoutAdmin()}>Admin logout</button>}</div>
      </>}
    </section>
  </main>;
}