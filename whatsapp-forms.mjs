// Project folder mein chalayein: node whatsapp-forms.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const component = String.raw`'use client';

import { useState } from 'react';
import { AppForm, FormInput, FormTextarea } from './FormControls';
import { whatsappChatUrl } from '../lib/whatsapp';
import './WhatsAppForm.css';

type Props = {
  kind: 'service' | 'product' | 'job';
  phone: string;
  title: string;
  onNotify: (msg: string) => void;
};

export function WhatsAppForm({ kind, phone, title, onNotify }: Props) {
  const [location, setLocation] = useState('');
  const [locating, setLocating] = useState(false);

  if (!phone) return <p className="muted small">No WhatsApp number has been added yet.</p>;

  function addLocation() {
    if (!navigator.geolocation) { onNotify('Location is not supported in this browser.'); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => { setLocation('https://maps.google.com/?q=' + coords.latitude + ',' + coords.longitude); setLocating(false); },
      () => { onNotify('Could not get your location. Allow location permission and try again.'); setLocating(false); },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  return (
    <AppForm className="stack wa-form" onSubmit={event => {
      event.preventDefault();
      const fd = new FormData(event.currentTarget);
      const value = (key: string) => String(fd.get(key) ?? '').trim();
      const message = [
        (kind === 'job' ? 'Job application: ' : kind === 'product' ? 'Product: ' : 'Service: ') + title,
        'Name: ' + value('name'),
        'Contact: ' + value('contact'),
        value('email') ? 'Email: ' + value('email') : '',
        (kind === 'job' ? 'Experience: ' : 'Details: ') + value('details'),
        location ? 'My location: ' + location : '',
      ].filter(Boolean).join('\n');
      const url = whatsappChatUrl(phone, message);
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
      else onNotify('The WhatsApp number is not valid.');
    }}>
      <h3>{kind === 'job' ? 'Apply on WhatsApp' : 'Send your request'}</h3>
      <label className="field-label">Name<FormInput name="name" required minLength={2} maxLength={80} /></label>
      <label className="field-label">Contact number<FormInput name="contact" type="tel" required minLength={7} maxLength={20} /></label>
      {kind !== 'product' && <label className="field-label">Email<FormInput name="email" type="email" required maxLength={120} /></label>}
      <label className="field-label">{kind === 'job' ? 'Your experience and skills' : kind === 'product' ? 'Message' : 'What work do you need?'}<FormTextarea name="details" required rows={4} maxLength={1000} /></label>
      {kind === 'product' && <>
        <button type="button" className="button button-outline self-start" disabled={locating} onClick={addLocation}>{locating ? 'Getting location…' : location ? 'Location added ✓' : 'Add my live location'}</button>
        {location && <button type="button" className="text-button self-start" onClick={() => setLocation('')}>Remove location</button>}
      </>}
      <button className="button self-start">Send on WhatsApp</button>
    </AppForm>
  );
}
`;

const css = `.modal-backdrop .detail-modal { box-sizing: border-box; max-height: 90dvh; overflow-y: auto; overflow-wrap: anywhere; }
.modal-backdrop .detail-modal *, .wa-form * { box-sizing: border-box; min-width: 0; }
.wa-form .field-label { display: flex; flex-direction: column; gap: 6px; }
.wa-form :is(input, textarea) { width: 100%; }

@media (max-width: 640px) {
  .modal-backdrop { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: flex-end; padding: 0; }
  .modal-backdrop .detail-modal { width: 100%; max-width: 100%; max-height: 92dvh; margin: 0; }
  .modal-backdrop :is(.form-grid-2, .detail-grid) { display: grid; grid-template-columns: minmax(0, 1fr); }
  .modal-backdrop .row { flex-wrap: wrap; }
  .modal-backdrop :is(input, select, textarea) { font-size: 16px; max-width: 100%; }
  .wa-form .button { width: 100%; min-height: 44px; }
}
`;

const outputs = [];

function edit(path, work) {
  const original = readFileSync(path, 'utf8');
  if (original.includes("from './WhatsAppForm'")) { console.log('Pehle se updated: ' + path); return; }
  let code = original.replace(/\r\n/g, '\n');
  const fail = what => { throw new Error(path + ' mein match nahi hua: ' + what); };
  const api = {
    swap(from, to) {
      if (!code.includes(from)) fail(from);
      code = code.replace(from, () => to);
    },
    // start se end tak badalta hai; keepEnd true ho to end wali line rehti hai
    block(start, end, to, keepEnd = false) {
      const a = code.indexOf(start);
      const b = a < 0 ? -1 : code.indexOf(end, a);
      if (b < 0) fail(start);
      code = code.slice(0, a) + to + code.slice(keepEnd ? b : b + end.length);
    },
    has: text => code.includes(text),
    all(from, to) { code = code.split(from).join(to); },
  };
  work(api);
  const importLine = /import \{[^}]*\} from '\.\/FormControls';/;
  if (!importLine.test(code)) fail('FormControls import');
  code = code.replace(importLine, m => m + "\nimport { WhatsAppForm } from './WhatsAppForm';");
  code = code.replace("import { WhatsAppEnquiry } from './WhatsAppEnquiry';\n", '');
  outputs.push({ path, original, code });
}

edit('components/ServicesSection.tsx', f => {
  const start = f.has('{selectedService.whatsapp_phone ? <AppForm')
    ? '{selectedService.whatsapp_phone ? <AppForm'
    : '<AppForm className="stack" onSubmit={e => void submitBooking(e)}>';
  f.block(start, 'WhatsApp contact for this service yet.</p>}',
    '<WhatsAppForm key={selectedService.id} kind="service" phone={selectedService.whatsapp_phone} title={selectedService.title} onNotify={onNotify} />');
});

edit('components/MarketplaceSection.tsx', f => {
  // Kharab characters (Ã—, â€¦ waghera) theek karein
  const broken = { 'Ã—': '×', 'â€¦': '…', 'â€™': '’', 'Â·': '·', 'â™¥': '♥', 'â™¡': '♡', 'âˆ’': '−', 'ï¼‹': '＋', 'â–¦': '▦', 'â–¤': '▤', 'â˜…': '★', 'â˜†': '☆' };
  for (const [bad, good] of Object.entries(broken)) f.all(bad, good);
  f.block('{selectedProduct.owner !== userId && <div className="card stack">', '{!!offers.length && <div', '', true);
  f.block('{selectedProduct.whatsapp_phone && <WhatsAppEnquiry', 'WhatsApp contact for this product yet.</p>}',
    '<WhatsAppForm key={selectedProduct.id} kind="product" phone={selectedProduct.whatsapp_phone} title={selectedProduct.name} onNotify={onNotify} />');
});

edit('components/JobsSection.tsx', f => {
  // Job table mein phone column nahi, is liye number "application instructions" mein save hota hai
  f.block('<AppForm className="modal card detail-modal stack" onSubmit={e => void submitApplication(e)}', '</AppForm>',
    `<section className="modal card detail-modal stack" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
            <div className="row"><h2 className="grow">{applyJob.title}</h2><button type="button" className="icon-button" onClick={() => setApplyJob(null)}>×</button></div>
            <WhatsAppForm key={applyJob.id} kind="job" phone={applyJob.application_instructions?.match(/WhatsApp:[ \\t]*([+\\d][\\d \\t()-]{8,})/i)?.[1]?.trim() ?? ''} title={applyJob.title + ' (' + applyJob.company_name + ')'} onNotify={onNotify} />
          </section>`);
  f.swap("application_instructions: String(fd.get('application_instructions') ?? '').trim(),",
    "application_instructions: [String(fd.get('application_instructions') ?? '').trim(), 'WhatsApp: ' + String(fd.get('job_whatsapp') ?? '').trim()].filter(Boolean).join('\\n'),");
  f.block('<label className="field-label">Application instructions<FormTextarea', '</label>',
    `<label className="field-label">WhatsApp number for applications<FormInput name="job_whatsapp" type="tel" required minLength={10} maxLength={20} placeholder="+92 300 1234567" defaultValue={editingJob?.application_instructions?.match(/WhatsApp:[ \\t]*([+\\d][\\d \\t()-]{8,})/i)?.[1]?.trim() ?? ''} /></label>
            <label className="field-label">Application instructions<FormTextarea name="application_instructions" rows={2} defaultValue={editingJob?.application_instructions?.replace(/\\n?WhatsApp:.*$/im, '') ?? ''} /></label>`);
});

// Sab match hone ke baad hi files likhi jati hain
for (const { path, original, code } of outputs) {
  writeFileSync(path + '.wa.bak', original);
  writeFileSync(path, code);
  console.log('Updated: ' + path);
}
writeFileSync('components/WhatsAppForm.tsx', component);
writeFileSync('components/WhatsAppForm.css', css);
