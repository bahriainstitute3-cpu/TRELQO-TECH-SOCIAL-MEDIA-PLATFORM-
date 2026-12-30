'use client';

import { AppForm, FormInput, FormSelect, FormTextarea } from './FormControls';

import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type AuthSessionRow = { session_id: string; created_at: string; last_active_at: string; device: string; ip_address: string | null; is_current: boolean };
type ExportRequest = { id: string; format: string; status: string; requested_at: string; expires_at: string | null; failure_code: string | null };
type SensitiveAction = 'deactivate' | 'delete' | 'cancelDeletion';

export function AccountSecurityCenter({ db, userId, email, accountStatus }: { db: SupabaseClient; userId: string; email: string; accountStatus: string }) {
  const [factors, setFactors] = useState<{ id: string; factor_type: string; status: string; friendly_name?: string }[]>([]);
  const [sessions, setSessions] = useState<AuthSessionRow[]>([]);
  const [exports, setExports] = useState<ExportRequest[]>([]);
  const [enrollment, setEnrollment] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [downloadLinks, setDownloadLinks] = useState<Record<string, string>>({});
  const [sensitiveAction, setSensitiveAction] = useState<SensitiveAction | null>(null);
  const [reauthToken, setReauthToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setError('');
    const [factorResult, sessionResult, exportResult] = await Promise.all([
      db.auth.mfa.listFactors(),
      db.rpc('get_my_auth_sessions'),
      db.from('data_export_requests').select('id,format,status,requested_at,expires_at,failure_code').eq('profile_id', userId).order('requested_at', { ascending: false }).limit(10),
    ]);
    if (factorResult.error) setError(factorResult.error.message);
    else setFactors((factorResult.data.all ?? []).map(factor => ({ id: factor.id, factor_type: factor.factor_type, status: factor.status, friendly_name: factor.friendly_name })));
    if (sessionResult.error && !error) setError(sessionResult.error.message);
    else setSessions((sessionResult.data ?? []) as AuthSessionRow[]);
    if (exportResult.error && !error) setError(exportResult.error.message);
    else setExports((exportResult.data ?? []) as ExportRequest[]);
  }, [db, userId]);

  useEffect(() => { void load(); }, [load]);

  const logSecurityChange = async (enabled: boolean) => {
    const { error: logError } = await db.rpc('record_my_mfa_change', { p_enabled: enabled });
    if (logError) setNotice(`Security setting changed, but its activity notice could not be saved: ${logError.message}`);
    else setNotice(enabled ? 'Two-step verification is enabled. Qlipzagram recorded this security change.' : 'Two-step verification is disabled. Qlipzagram recorded this security change.');
  };

  const startEnrollment = async () => {
    setBusy(true); setError(''); setNotice('');
    const { data, error: enrollError } = await db.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Qlipzagram authenticator' });
    if (enrollError) setError(enrollError.message);
    else if (data?.totp) setEnrollment({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    setBusy(false);
  };

  const verifyEnrollment = async () => {
    if (!enrollment || code.trim().length < 6) return;
    setBusy(true); setError('');
    const { error: verifyError } = await db.auth.mfa.challengeAndVerify({ factorId: enrollment.id, code: code.trim() });
    if (verifyError) setError(verifyError.message);
    else {
      setEnrollment(null); setCode('');
      await logSecurityChange(true);
      await load();
    }
    setBusy(false);
  };

  const verifyForDisable = async () => {
    const factor = factors.find(item => item.factor_type === 'totp' && item.status === 'verified');
    if (!factor || code.trim().length < 6) return;
    setBusy(true); setError('');
    const { error: verifyError } = await db.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() });
    if (verifyError) setError(verifyError.message);
    else {
      const { error: removeError } = await db.auth.mfa.unenroll({ factorId: factor.id });
      if (removeError) setError(removeError.message);
      else { setCode(''); await logSecurityChange(false); await load(); }
    }
    setBusy(false);
  };

  const manageRecoveryCodes = async (regenerate = false) => {
    setBusy(true); setError(''); setNotice('');
    const result = regenerate ? await db.auth.mfa.recoveryCodes.regenerate() : await db.auth.mfa.recoveryCodes.generate({ friendlyName: 'Qlipzagram backup codes' });
    if (result.error) setError(`Recovery codes are not available: ${result.error.message}`);
    else if (result.data) setRecoveryCodes(result.data.codes);
    setBusy(false);
  };

  const revokeSession = async (sessionId: string) => {
    setBusy(true); setError(''); setNotice('');
    const { error: revokeError } = await db.rpc('revoke_my_auth_session', { target_session_id: sessionId });
    if (revokeError) setError(revokeError.message);
    else { setNotice('That session has been revoked.'); await load(); }
    setBusy(false);
  };

  const revokeOthers = async () => {
    setBusy(true); setError(''); setNotice('');
    const { data, error: revokeError } = await db.rpc('revoke_other_auth_sessions');
    if (revokeError) setError(revokeError.message);
    else { setNotice(`${Number(data ?? 0)} other session(s) revoked.`); await load(); }
    setBusy(false);
  };

  const createExport = async () => {
    setBusy(true); setError(''); setNotice('');
    const { data, error: requestError } = await db.rpc('request_my_data_export', { requested_format: 'json' });
    if (requestError || !data) { setError(requestError?.message ?? 'The export request could not be created.'); setBusy(false); return; }
    const { data: result, error: processError } = await db.functions.invoke('process-account-export', { body: { requestId: data, action: 'create' } });
    if (processError) setError(`Export request saved, but processing is not available yet: ${processError.message}`);
    else if (result?.signedUrl) setDownloadLinks(current => ({ ...current, [data]: result.signedUrl }));
    setNotice(processError ? '' : 'Your private account export is ready to download.');
    await load(); setBusy(false);
  };

  const downloadExport = async (requestId: string) => {
    setBusy(true); setError('');
    const { data, error: downloadError } = await db.functions.invoke('process-account-export', { body: { requestId, action: 'download' } });
    if (downloadError) setError(downloadError.message);
    else if (data?.signedUrl) setDownloadLinks(current => ({ ...current, [requestId]: data.signedUrl }));
    setBusy(false);
  };

  const beginSensitiveAction = async (action: SensitiveAction) => {
    if (!email) { setError('An email address is required for account ownership verification.'); return; }
    setBusy(true); setError(''); setNotice('');
    const { error: reauthError } = await db.auth.reauthenticate();
    if (reauthError) setError(reauthError.message);
    else { setSensitiveAction(action); setReauthToken(''); setNotice(`Enter the verification code sent to ${email}.`); }
    setBusy(false);
  };

  const confirmSensitiveAction = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!sensitiveAction || !reauthToken.trim()) return;
    setBusy(true); setError('');
    const { error: verifyError } = await db.auth.verifyOtp({ email, token: reauthToken.trim(), type: 'reauthentication' });
    if (verifyError) { setError(verifyError.message); setBusy(false); return; }
    const action = sensitiveAction;
    const { data, error: actionError } = action === 'deactivate'
      ? await db.rpc('deactivate_my_account', { reason: 'Requested in account security settings' })
      : action === 'delete'
        ? await db.rpc('request_my_account_deletion', { reason: 'Requested in account security settings' })
        : await db.rpc('cancel_my_account_deletion');
    if (actionError) setError(actionError.message);
    else {
      setSensitiveAction(null);
      setNotice(action === 'deactivate' ? 'Your account is deactivated. You can reactivate it after signing in again.' : action === 'delete' ? `Account deletion is scheduled. Request reference: ${String(data)}. You can cancel within the 30-day waiting period.` : 'Account deletion cancelled.');
      if (action === 'deactivate') await db.auth.signOut();
    }
    setBusy(false);
  };

  const reactivateAccount = async () => {
    setBusy(true); setError('');
    const { error: reactivateError } = await db.rpc('reactivate_my_account');
    if (reactivateError) setError(reactivateError.message); else setNotice('Your account is active again. Refresh to update security details.');
    setBusy(false);
  };

  const activeTotp = factors.find(item => item.factor_type === 'totp' && item.status === 'verified');
  const recoveryFactor = factors.find(item => item.factor_type === 'recovery_code' && item.status === 'verified');

  return <section className="account-security-center stack">
    <header className="profile-section-heading"><div><p className="eyebrow">ACCOUNT PROTECTION</p><h2>Security and account management</h2><p className="muted small">Authenticator secrets and recovery codes are managed by Supabase Auth. Qlipzagram does not store them.</p></div><button type="button" className="button button-outline button-small" disabled={busy} onClick={() => void load()}>Refresh</button></header>
    {error && <p className="status-message" role="alert">{error}</p>}{notice && <p className="status-message" role="status">{notice}</p>}

    <section className="card security-section"><div><h3>Two-step verification</h3><p className="muted small">Use an authenticator app code after your password. Protected database actions require the verified second factor.</p></div>
      {activeTotp ? <><p className="security-state">Authenticator app is enabled{activeTotp.friendly_name ? ` · ${activeTotp.friendly_name}` : ''}.</p>{recoveryFactor ? <p className="muted small">Backup codes are configured. Generate replacements to invalidate the old set.</p> : <p className="muted small">Create one-time backup codes and store them somewhere private.</p>}
        <div className="row"><button type="button" className="button button-outline" disabled={busy} onClick={() => void manageRecoveryCodes(Boolean(recoveryFactor))}>{busy ? 'Working…' : recoveryFactor ? 'Replace recovery codes' : 'Create recovery codes'}</button><button type="button" className="button button-outline danger" disabled={busy} onClick={() => setNotice('Enter an authenticator code to verify before disabling two-step verification.')}>Disable 2FA</button></div>
        {notice.startsWith('Enter an authenticator code') && <div className="row"><FormInput aria-label="Authenticator code to disable 2FA" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={event => setCode(event.target.value)} placeholder="6-digit code"/><button type="button" className="button" disabled={busy || code.trim().length < 6} onClick={() => void verifyForDisable()}>Verify and disable</button></div>}
      </> : enrollment ? <div className="mfa-enrollment"><p>Scan this QR code in your authenticator app, then enter its current code.</p><img src={enrollment.qr} alt="Authenticator enrollment QR code"/><p className="muted small">Manual setup key: <code>{enrollment.secret}</code></p><div className="row"><FormInput aria-label="Authenticator verification code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={event => setCode(event.target.value)} placeholder="6-digit code"/><button type="button" className="button" disabled={busy || code.trim().length < 6} onClick={() => void verifyEnrollment()}>{busy ? 'Verifying…' : 'Verify and enable'}</button></div></div> : <button type="button" className="button" disabled={busy} onClick={() => void startEnrollment()}>{busy ? 'Preparing…' : 'Set up authenticator app'}</button>}
      {!!recoveryCodes.length && <div className="recovery-code-panel"><strong>Save these one-time codes now. They will not be shown again.</strong><div>{recoveryCodes.map(item => <code key={item}>{item}</code>)}</div><button type="button" className="text-button" onClick={() => { void navigator.clipboard?.writeText(recoveryCodes.join('\n')); setNotice('Recovery codes copied. Keep them somewhere private.'); }}>Copy codes</button><button type="button" className="text-button" onClick={() => setRecoveryCodes([])}>I saved these codes</button></div>}
    </section>

    <section className="card security-section"><div className="profile-section-heading"><div><h3>Login sessions</h3><p className="muted small">Sessions are read from Supabase Auth. Revoked sessions are denied by database authorization checks.</p></div><button type="button" className="button button-outline button-small" disabled={busy} onClick={() => void revokeOthers()}>Log out other devices</button></div>
      {!sessions.length && <p className="muted small">No session list is available. Complete any required two-step verification and refresh.</p>}
      {sessions.map(item => <div className="auth-session-row" key={item.session_id}><div className="grow"><strong>{item.is_current ? 'This device' : item.device || 'Device'}</strong><small className="muted">Last active {new Date(item.last_active_at).toLocaleString()}{item.ip_address ? ` · IP ${item.ip_address}` : ''}</small></div>{item.is_current ? <span className="security-state">Current</span> : <button type="button" className="button button-outline button-small" disabled={busy} onClick={() => void revokeSession(item.session_id)}>Log out</button>}</div>)}
    </section>

    <section className="card security-section"><div className="profile-section-heading"><div><h3>Download your data</h3><p className="muted small">Create a private JSON export of your profile, posts, reels, stories and account activity. Download links expire after 24 hours.</p></div><button type="button" className="button" disabled={busy} onClick={() => void createExport()}>{busy ? 'Preparing…' : 'Request account export'}</button></div>
      {exports.map(item => <div className="auth-session-row" key={item.id}><div className="grow"><strong>Export · {item.status}</strong><small className="muted">Requested {new Date(item.requested_at).toLocaleString()}{item.failure_code ? ` · ${item.failure_code}` : ''}</small></div>{item.status === 'ready' && <>{downloadLinks[item.id] ? <a className="button button-outline button-small" href={downloadLinks[item.id]} target="_blank" rel="noreferrer" download>Download JSON</a> : <button type="button" className="button button-outline button-small" disabled={busy} onClick={() => void downloadExport(item.id)}>Create download link</button>}</>}</div>)}
    </section>

    <section className="card security-section"><div><h3>Account status and deletion</h3><p className="muted small">Sensitive actions require an email verification code. Deletion has a 30-day cancellation window.</p></div><div className="row">{accountStatus === 'deactivated' && <button type="button" className="button" disabled={busy} onClick={() => void reactivateAccount()}>Reactivate account</button>}{accountStatus === 'active' && <><button type="button" className="button button-outline" disabled={busy} onClick={() => void beginSensitiveAction('deactivate')}>Deactivate account</button><button type="button" className="button button-outline danger" disabled={busy} onClick={() => void beginSensitiveAction('delete')}>Schedule permanent deletion</button></>}{accountStatus === 'pending_deletion' && <button type="button" className="button button-outline" disabled={busy} onClick={() => void beginSensitiveAction('cancelDeletion')}>Cancel pending deletion</button>}</div></section>
    {sensitiveAction && <div className="modal-backdrop" role="presentation"><AppForm className="modal-card stack" role="dialog" aria-modal="true" aria-labelledby="security-reauth-title" onSubmit={event => void confirmSensitiveAction(event)}><p className="eyebrow">OWNERSHIP CHECK</p><h2 id="security-reauth-title">Confirm this account change</h2><p className="muted small">Enter the verification code sent to {email}. {sensitiveAction === 'delete' ? 'Your account will remain recoverable for 30 days.' : 'You will be signed out after deactivation.'}</p><label className="field-label">Email verification code<FormInput autoComplete="one-time-code" inputMode="numeric" value={reauthToken} onChange={event => setReauthToken(event.target.value)} required/></label>{error && <p className="status-message" role="alert">{error}</p>}<div className="row end"><button type="button" className="button button-outline" disabled={busy} onClick={() => setSensitiveAction(null)}>Cancel</button><button className="button" disabled={busy}>{busy ? 'Verifying…' : 'Confirm and continue'}</button></div></AppForm></div>}
  </section>;
}
