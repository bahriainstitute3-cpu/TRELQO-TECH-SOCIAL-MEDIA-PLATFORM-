'use client';
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import { supabaseUrl, supabaseKey } from '../../../lib/supabase';
import './business.css';
import { LocationButton } from './LocationButton';
import { Overview } from './Overview';
import { Listings } from './Listings';
import { Requests } from './Requests';

const db = createClient(supabaseUrl || 'http://localhost', supabaseKey || 'missing');
const all = ['seller', 'provider', 'employer'];
const steps = [
  [['full_name', 'Full name'], ['business_name', 'Shop or business name'], ['business_type', 'Business type (individual or company)'], ['phone', 'Phone number'], ['alternate_phone', 'Alternate phone (optional)'], ['business_email', 'Business email (optional)'], ['whatsapp', 'WhatsApp (optional)'], ['category', 'Business category'], ['sells', 'What do you sell or offer?']],
  [['description', 'Business description'], ['website', 'Website (optional)'], ['country', 'Country'], ['state', 'State or province'], ['city', 'City'], ['address', 'Business address (optional)'], ['operating_area', 'Operating area (optional)'], ['experience', 'Years in business (optional)']],
];
type Row = Record<string, any>;

export default function BusinessDashboard() {
  const [uid, setUid] = useState<string | null>();
  const [acc, setAcc] = useState<Row | null>(null);
  const [data, setData] = useState<Row>({});
  const [started, setStarted] = useState(false);
  const [step, setStep] = useState(0);
  const [chosen, setTab] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data: auth } = await db.auth.getUser();
    const id = auth.user?.id ?? null;
    if (!id) return setUid(null);
    const { data: row, error } = await db.from('business_accounts').select('*').eq('user_id', id).maybeSingle();
    if (error) setMsg(error.message);
    setAcc(row); setData(row?.data ?? {}); 
    setUid(id);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function save(submit: boolean) {
    setBusy(true);
    const { error } = await db.rpc('save_business_application', { p_data: data, p_activities: all, p_submit: submit });
    setMsg(error ? error.message : submit ? 'Application submitted.' : 'Draft saved.');
    if (!error) await load();
    setBusy(false);
  }
  if (uid === undefined) return <main className="biz"><p>Loading…</p></main>;
  if (uid === null) return <main className="biz"><h1>Sign in first</h1><a href="/">Go to TRELQO sign in</a></main>;
  const status = acc?.status ?? 'draft';
  const tabs = [['overview', 'Dashboard'], ['products', 'Products'], ['services_catalog', 'Services'], ['jobs', 'Jobs'], ['orders', 'Orders'], ['bookings', 'Bookings'], ['applicants', 'Applicants']];
  const tab = chosen || 'overview';
  const editable = ['draft', 'rejected', 'info_requested'].includes(status);

  return <main className="biz">
    <a href="/">Back to TRELQO</a>
    <h1>{status === 'approved' ? data.business_name : 'Business'}</h1>
    {msg && <p role="status" className="note">{msg}</p>}
    {!editable && status !== 'approved' && <section>
      <h2>Status: {status.replace('_', ' ')}</h2>
      <p>{status === 'suspended' ? acc?.note : 'Your business account application has been submitted successfully. Our team is reviewing your information. You will receive a notification once a decision has been made.'}</p>
    </section>}
    {editable && !acc && !started && <section>
      <h2>Become a Seller</h2>
      <p>Register your business. After admin approval you can add products, services and jobs.</p>
      <button className="main" onClick={() => setStarted(true)}>Become a Seller</button>
    </section>}
    {editable && (acc || started) && <section>
      {acc?.note && <p className="note">Reviewer’s note: {acc.note}</p>}
      <p>Step {step + 1} of 3</p>
      {step === 1 && <LocationButton onPlace={p => setData(v => ({ ...v, ...p }))} />}
      <div className="grid">{step < 2 ? steps[step].map(([key, label]) => <label key={key}>{label}{key === 'description'
        ? <textarea maxLength={2000} value={data[key] ?? ''} onChange={e => setData({ ...data, [key]: e.target.value })} />
        : <input maxLength={200} value={data[key] ?? ''} onChange={e => setData({ ...data, [key]: e.target.value })} />}</label>)
        : <dl>{steps.flat().map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{data[key] || 'Not provided'}</dd></div>)}</dl>}</div>
      <div className="row">
        {step > 0 && <button onClick={() => setStep(step - 1)}>Previous</button>}
        <button disabled={busy} onClick={() => save(false)}>Save draft</button>
        {step < 2 ? <button className="main" onClick={() => setStep(step + 1)}>Next</button> : <button className="main" disabled={busy} onClick={() => save(true)}>Submit application</button>}
      </div>
    </section>}
    {status === 'approved' && <>
      <div className="shell"><nav className="side">{tabs.map(([key, label]) => <button key={key} className={tab === key ? 'main' : ''} onClick={() => { setTab(key); setMsg(''); }}>{label}</button>)}</nav><div>
      {tab === 'overview' ? <Overview db={db} uid={uid} open={setTab} />
        : ['products', 'services_catalog', 'jobs'].includes(tab)
        ? <Listings key={tab} db={db} table={tab} uid={uid} notify={setMsg} />
        : <Requests key={tab} db={db} kind={tab as 'orders'} uid={uid} notify={setMsg} />}
      </div></div>
    </>}
  </main>;
}
