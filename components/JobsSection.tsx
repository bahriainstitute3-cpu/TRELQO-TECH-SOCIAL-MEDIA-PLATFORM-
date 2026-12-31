'use client';

import { BodyPortal } from './BodyPortal';
import { AppForm, FormInput, FormSelect, FormTextarea } from './FormControls';


import { FormEvent, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  JOB_CATEGORIES,
  JobApplicationRecord,
  JobRecord,
  PAKISTAN_CITIES,
  safeHttpUrl,
} from '../lib/types';
import { sanitizeFileName } from '../lib/supabase';
import './jobs-forms.css';

type Props = {
  db: SupabaseClient;
  userId: string;
  userEmail: string;
  isAdmin: boolean;
  initialJobId: string;
  onInitialJobOpened: () => void;
  savedJobIds: Set<string>;
  onToggleSaveJob: (jobId: string) => Promise<void>;
  onNotify: (msg: string) => void;
};

export function JobsSection({
  db,
  userId,
  userEmail,
  isAdmin,
  initialJobId,
  onInitialJobOpened,
  savedJobIds,
  onToggleSaveJob,
  onNotify,
}: Props) {
  const [tab, setTab] = useState<'browse' | 'applications'>('browse');
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [applications, setApplications] = useState<JobApplicationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [workMode, setWorkMode] = useState('');
  const [selectedJob, setSelectedJob] = useState<JobRecord | null>(null);
  const [applyJob, setApplyJob] = useState<JobRecord | null>(null);
  const [jobFormOpen, setJobFormOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<JobRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function loadAll() {
    setLoading(true);
    const [jRes, aRes] = await Promise.all([
      db.from('jobs').select('*').eq('review_status', 'approved').order('created_at', { ascending: false }),
      db.from('job_applications').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
    ]);
    if (jRes.error) onNotify(`Jobs load failed: ${jRes.error.message}`);
    const list = (jRes.data ?? []) as JobRecord[];
    setJobs(list);
    if (aRes.error) onNotify(`Applications load failed: ${aRes.error.message}`);
    else {
      const map = new Map(list.map(j => [j.id, j.title]));
      setApplications(((aRes.data ?? []) as JobApplicationRecord[]).map(a => ({ ...a, job_title: map.get(a.job_id) ?? 'Job' })));
    }
    setLoading(false);
  }

  const overlayOpen = Boolean(selectedJob || applyJob || jobFormOpen);
  useEffect(() => {
    if (!overlayOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setSelectedJob(null); setApplyJob(null); setJobFormOpen(false); setEditingJob(null);
    };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = previous; window.removeEventListener('keydown', onKey); };
  }, [overlayOpen]);

  useEffect(() => {
    void loadAll();
  }, [userId]);

  useEffect(() => {
    if (!initialJobId) return;
    const job = jobs.find(item => item.id === initialJobId);
    if (!job) return;
    setTab('browse');
    setSelectedJob(job);
    onInitialJobOpened();
  }, [initialJobId, jobs, onInitialJobOpened]);

  async function submitApplication(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!applyJob) return;
    setSubmitting(true);
    const fd = new FormData(event.currentTarget);
    const portfolio = safeHttpUrl(String(fd.get('portfolio_url') ?? ''));
    const linkedin = safeHttpUrl(String(fd.get('linkedin_url') ?? ''));
    const github = safeHttpUrl(String(fd.get('github_url') ?? ''));
    const { error } = await db.from('job_applications').insert({
      job_id: applyJob.id,
      user_id: userId,
      full_name: String(fd.get('full_name') ?? '').trim(),
      email: String(fd.get('email') ?? '').trim(),
      phone: String(fd.get('phone') ?? '').trim(),
      city: String(fd.get('city') ?? '').trim(),
      education: String(fd.get('education') ?? '').trim(),
      current_position: String(fd.get('current_position') ?? '').trim(),
      experience: String(fd.get('experience') ?? '').trim(),
      skills: String(fd.get('skills') ?? '').trim(),
      portfolio_url: portfolio ?? '',
      linkedin_url: linkedin ?? '',
      github_url: github ?? '',
      additional_info: String(fd.get('additional_info') ?? '').trim(),
      consent_given: fd.get('consent_given') === 'on',
      status: 'submitted',
    });
    setSubmitting(false);
    if (error) onNotify(error.message.includes('duplicate') ? 'You have already applied to this job.' : error.message);
    else {
      onNotify('Application submitted successfully!');
      setApplyJob(null);
      setTab('applications');
      await loadAll();
    }
  }

  async function saveJob(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isAdmin && editingJob) return;
    const range = new FormData(event.currentTarget);
    if (range.get('salary_max') && Number(range.get('salary_max')) < Number(range.get('salary_min') || 0)) {
      onNotify('Salary max cannot be lower than salary min.');
      return;
    }
    setSubmitting(true);
    try {
      const formEl = event.currentTarget;
      const fd = new FormData(formEl);
      const logoInput = formEl.querySelector<HTMLInputElement>('input[name="logo_file"]');
      let logoUrl = safeHttpUrl(String(fd.get('company_logo') ?? '')) ?? editingJob?.company_logo ?? null;
      if (logoInput?.files?.[0] && logoInput.files[0].size > 0) {
        const f = logoInput.files[0];
        const path = `jobs/${crypto.randomUUID()}-${sanitizeFileName(f.name)}`;
        const { error } = await db.storage.from('trelqo-catalog').upload(path, f, { contentType: f.type, cacheControl: '31536000', upsert: false });
        if (error) throw error;
        logoUrl = db.storage.from('trelqo-catalog').getPublicUrl(path).data.publicUrl;
      }
      const salMin = String(fd.get('salary_min') ?? '').trim();
      const salMax = String(fd.get('salary_max') ?? '').trim();
      const payload = {
        owner: userId,
        title: String(fd.get('title') ?? '').trim(),
        company_name: String(fd.get('company_name') ?? '').trim(),
        company_logo: logoUrl,
        description: String(fd.get('description') ?? '').trim(),
        category: String(fd.get('category') ?? 'Technology'),
        employment_type: String(fd.get('employment_type') ?? 'full_time'),
        experience_level: String(fd.get('experience_level') ?? '').trim(),
        required_skills: String(fd.get('required_skills') ?? '').split(',').map(s => s.trim()).filter(Boolean),
        education_level: String(fd.get('education_level') ?? '').trim(),
        salary_min: salMin ? Number(salMin) : null,
        salary_max: salMax ? Number(salMax) : null,
        salary_currency: String(fd.get('salary_currency') ?? 'PKR'),
        location: String(fd.get('location') ?? '').trim(),
        city: String(fd.get('city') ?? 'Remote').trim(),
        work_mode: String(fd.get('work_mode') ?? 'remote'),
        application_deadline: String(fd.get('application_deadline') ?? '').trim(),
        vacancies: Math.max(1, Number(fd.get('vacancies') ?? 1)),
        responsibilities: String(fd.get('responsibilities') ?? '').trim(),
        qualifications: String(fd.get('qualifications') ?? '').trim(),
        benefits: String(fd.get('benefits') ?? '').trim(),
        application_instructions: [String(fd.get('application_instructions') ?? '').trim(), 'WhatsApp: ' + String(fd.get('job_whatsapp') ?? '').trim()].filter(Boolean).join('\n'),
        status: isAdmin ? String(fd.get('status') ?? 'open') : 'open',
        contact_email: String(fd.get('contact_email') ?? '').trim(),
        updated_at: new Date().toISOString(),
      };
      const { error } = editingJob
        ? await db.from('jobs').update(payload).eq('id', editingJob.id)
        : await db.from('jobs').insert(payload);
      if (error) throw error;
      onNotify(editingJob ? 'Job updated.' : 'Job sent to admin. It goes live after approval.');
      setJobFormOpen(false);
      setEditingJob(null);
      await loadAll();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to save job.');
    } finally {
      setSubmitting(false);
    }
  }

  async function deleteJob(job: JobRecord) {
    if (!(isAdmin || job.owner === userId) || !window.confirm(`Delete job "${job.title}"?`)) return;
    const { error } = isAdmin
      ? await db.rpc('admin_delete_content', { target_type: 'job', target_id: job.id, reason: 'Deleted from Jobs' })
      : await db.from('jobs').delete().eq('id', job.id).eq('owner', userId);
    if (error) onNotify(error.message);
    else {
      onNotify('Job deleted.');
      setSelectedJob(null);
      await loadAll();
    }
  }

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobs.filter(j => {
      if (category && j.category !== category) return false;
      if (workMode && j.work_mode !== workMode) return false;
      if (q && !`${j.title} ${j.company_name} ${j.description} ${j.city} ${j.required_skills.join(' ')}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [jobs, search, category, workMode]);

  return (
    <section className="stack">
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button type="button" className={`button button-small ${tab === 'browse' ? '' : 'button-outline'}`} onClick={() => setTab('browse')}>Open Jobs</button>
        <button type="button" className={`button button-small ${tab === 'applications' ? '' : 'button-outline'}`} onClick={() => setTab('applications')}>My Applications ({applications.length})</button>
        <span className="grow" />
        <BodyPortal><button type="button" className="listing-fab" onClick={() => { setEditingJob(null); setJobFormOpen(true); }}><i aria-hidden="true">＋</i><span>Post a job</span></button></BodyPortal>
      </div>

      {tab === 'browse' ? (
        <>
          <div className="filter-bar">
            <FormInput value={search} onChange={e => setSearch(e.target.value)} placeholder="Search roles, skills, companies…" />
            <FormSelect value={category} onChange={e => setCategory(e.target.value)}>
              <option value="">All categories</option>
              {JOB_CATEGORIES.map(c => <option key={c}>{c}</option>)}
            </FormSelect>
            <FormSelect value={workMode} onChange={e => setWorkMode(e.target.value)}>
              <option value="">Any mode</option>
              <option value="remote">Remote</option>
              <option value="onsite">Onsite</option>
              <option value="hybrid">Hybrid</option>
            </FormSelect>
          </div>
          {loading ? <p className="muted">Loading jobs…</p> : !filteredJobs.length ? (
            <div className="card empty-state"><span className="empty-icon">▣</span><h2>No jobs available</h2><p className="muted">Official Qlipzagram TECH career openings will appear here.</p></div>
          ) : (
            <div className="listing-grid">
              {filteredJobs.map(job => {
                const applied = applications.some(a => a.job_id === job.id);
                const saved = savedJobIds.has(job.id);
                return (
                  <article className="card job-card" key={job.id}>
                    <div className="job-head">
                      {job.company_logo ? <img className="company-logo" src={job.company_logo} alt={job.company_name} loading="lazy" decoding="async" /> : <span className="company-logo">{job.company_name.slice(0, 2).toUpperCase()}</span>}
                      <div className="grow">
                        <span className="eyebrow">{job.category} · {job.work_mode}</span>
                        <h3>{job.title}</h3>
                        <span className="muted small">{job.company_name} · {job.city}</span>
                      </div>
                      <span className={`status-badge ${job.status === 'open' ? 'active' : 'closed'}`}>{job.status}</span>
                    </div>
                    <p className="listing-description">{job.description}</p>
                    <div className="chip-row">
                      <span className="tag">{job.employment_type.replace('_', ' ')}</span>
                      {job.salary_min !== null && <span className="tag">{job.salary_currency} {Number(job.salary_min).toLocaleString()}{job.salary_max ? `–${Number(job.salary_max).toLocaleString()}` : '+'}</span>}
                      {job.required_skills.slice(0, 3).map(s => <span className="tag" key={s}>{s}</span>)}
                    </div>
                    <div className="catalog-actions">
                      <button type="button" className="button button-small" disabled={applied || job.status !== 'open' || job.owner === userId} onClick={() => setApplyJob(job)}>
                        {job.owner === userId ? 'Your job' : applied ? 'Applied' : 'Apply now'}
                      </button>
                      <button type="button" className="button button-outline button-small" onClick={() => setSelectedJob(job)}>Details</button>
                      <button type="button" className={`icon-button ${saved ? 'active' : ''}`} onClick={() => void onToggleSaveJob(job.id)}>{saved ? '♥' : '♡'}</button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <div className="stack">
          {!applications.length ? <div className="card empty-state"><span className="empty-icon">▣</span><h2>No applications yet</h2><p className="muted">Track your submitted job applications here.</p></div> : applications.map(app => (
            <article className="card stack" key={app.id}>
              <div className="row">
                <div className="grow"><span className="eyebrow">{app.city}</span><h3>{app.job_title}</h3></div>
                <span className={`status-badge ${app.status}`}>{app.status.replace('_', ' ')}</span>
              </div>
              {app.portfolio_url && <a href={safeHttpUrl(app.portfolio_url) ?? undefined} target="_blank" rel="noreferrer">Portfolio ↗</a>}
              {app.admin_note && <p className="muted small">Note: {app.admin_note}</p>}
            </article>
          ))}
        </div>
      )}

      {selectedJob && (
        <BodyPortal><div className="jf-backdrop" role="presentation" onClick={() => setSelectedJob(null)}>
          <section className="jf-sheet jf-detail" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
            <div className="row">
              <div className="grow"><span className="eyebrow">{selectedJob.company_name} · {selectedJob.work_mode}</span><h2>{selectedJob.title}</h2></div>
              {(isAdmin || selectedJob.owner === userId) && (
                <>
                  <button type="button" className="button button-outline button-small" onClick={() => { setEditingJob(selectedJob); setSelectedJob(null); setJobFormOpen(true); }}>Edit</button>
                  <button type="button" className="text-button danger" onClick={() => void deleteJob(selectedJob)}>Delete</button>
                </>
              )}
              <button type="button" className="icon-button" onClick={() => setSelectedJob(null)}>×</button>
            </div>
            <p>{selectedJob.description}</p>
            <div className="spec-table">
              <div className="spec-row"><span>Employment</span><strong>{selectedJob.employment_type.replace('_', ' ')}</strong></div>
              <div className="spec-row"><span>Location</span><strong>{selectedJob.city} ({selectedJob.work_mode})</strong></div>
              <div className="spec-row"><span>Vacancies</span><strong>{selectedJob.vacancies}</strong></div>
              {selectedJob.experience_level && <div className="spec-row"><span>Experience</span><strong>{selectedJob.experience_level}</strong></div>}
              {selectedJob.education_level && <div className="spec-row"><span>Education</span><strong>{selectedJob.education_level}</strong></div>}
              {selectedJob.application_deadline && <div className="spec-row"><span>Deadline</span><strong>{selectedJob.application_deadline}</strong></div>}
            </div>
            {selectedJob.responsibilities && <div><h3>Responsibilities</h3><p className="post-content">{selectedJob.responsibilities}</p></div>}
            {selectedJob.qualifications && <div><h3>Qualifications</h3><p className="post-content">{selectedJob.qualifications}</p></div>}
            {selectedJob.benefits && <div><h3>Benefits</h3><p className="post-content">{selectedJob.benefits}</p></div>}
            <button type="button" className="button self-start" disabled={applications.some(a => a.job_id === selectedJob.id) || selectedJob.status !== 'open' || selectedJob.owner === userId} onClick={() => { setApplyJob(selectedJob); setSelectedJob(null); }}>
              {selectedJob.owner === userId ? 'Your job' : 'Apply now'}
            </button>
          </section>
        </div></BodyPortal>
      )}

      {applyJob && (
        <BodyPortal><div className="jf-backdrop" role="presentation">
          <section className="jf-sheet" role="dialog" aria-modal="true" aria-label={`Apply for ${applyJob.title}`}>
            <header className="jf-head">
              <div><h2>Apply for {applyJob.title}</h2><p>{applyJob.company_name}, {applyJob.city}</p></div>
              <button type="button" className="icon-button" aria-label="Close" onClick={() => setApplyJob(null)}>×</button>
            </header>
            <form key={applyJob.id} className="jf-form" onSubmit={submitApplication}>
              <div className="jf-body">
                <label className="field-label">Full name<FormInput name="full_name" autoComplete="name" required minLength={2} maxLength={120} /></label>
                <label className="field-label">Email<FormInput name="email" type="email" autoComplete="email" defaultValue={userEmail} required maxLength={200} /></label>
                <label className="field-label">Phone number<FormInput name="phone" type="tel" autoComplete="tel" required minLength={7} maxLength={30} /></label>
                <label className="field-label">City<FormInput name="city" maxLength={80} /></label>
                <label className="field-label">Education<FormInput name="education" maxLength={200} /></label>
                <label className="field-label">Current position<FormInput name="current_position" maxLength={200} /></label>
                <label className="field-label jf-wide">Experience<FormTextarea name="experience" rows={3} maxLength={2000} /></label>
                <label className="field-label jf-wide">Skills<FormInput name="skills" maxLength={500} /></label>
                <label className="field-label">CV or portfolio link<FormInput name="portfolio_url" type="url" placeholder="https://" maxLength={500} /></label>
                <label className="field-label">LinkedIn link<FormInput name="linkedin_url" type="url" placeholder="https://" maxLength={500} /></label>
                <label className="field-label jf-wide">GitHub link<FormInput name="github_url" type="url" placeholder="https://" maxLength={500} /></label>
                <label className="field-label jf-wide">Anything else<FormTextarea name="additional_info" rows={3} maxLength={2000} /></label>
                <label className="jf-check jf-wide"><input type="checkbox" name="consent_given" required /><span>I agree to share these details with the employer.</span></label>
              </div>
              <footer className="jf-foot">
                <button type="button" className="button button-outline" onClick={() => setApplyJob(null)}>Cancel</button>
                <button type="submit" className="button" disabled={submitting}>{submitting ? 'Sending…' : 'Send application'}</button>
              </footer>
            </form>
          </section>
        </div></BodyPortal>
      )}

      {jobFormOpen && (
        <BodyPortal><div className="jf-backdrop" role="presentation">
          <section className="jf-sheet" role="dialog" aria-modal="true" aria-label="Job form">
            <header className="jf-head"><div><h2>{editingJob ? 'Edit job' : 'Publish job opening'}</h2></div><button type="button" className="icon-button" aria-label="Close" onClick={() => setJobFormOpen(false)}>×</button></header>
            <AppForm className="jf-form" onSubmit={e => void saveJob(e)}>
            <div className="jf-body">
              <label className="field-label">Job title<FormInput name="title" required defaultValue={editingJob?.title ?? ''} /></label>
              <label className="field-label">Company name<FormInput name="company_name" required defaultValue={editingJob?.company_name ?? (isAdmin ? 'Qlipzagram TECH' : '')} /></label>
              <label className="field-label">Category<FormSelect name="category" defaultValue={editingJob?.category ?? JOB_CATEGORIES[0]}>{JOB_CATEGORIES.map(c => <option key={c}>{c}</option>)}</FormSelect></label>
              <label className="field-label">Employment type<FormSelect name="employment_type" defaultValue={editingJob?.employment_type ?? 'full_time'}><option value="full_time">Full-time</option><option value="part_time">Part-time</option><option value="contract">Contract</option><option value="internship">Internship</option><option value="freelance">Freelance</option></FormSelect></label>
              <label className="field-label">Work mode<FormSelect name="work_mode" defaultValue={editingJob?.work_mode ?? 'remote'}><option value="remote">Remote</option><option value="onsite">Onsite</option><option value="hybrid">Hybrid</option></FormSelect></label>
              <label className="field-label">City<FormSelect name="city" defaultValue={editingJob?.city ?? 'Remote'}>{PAKISTAN_CITIES.map(c => <option key={c}>{c}</option>)}</FormSelect></label>
              <label className="field-label">Salary min<FormInput name="salary_min" type="number" min="0" defaultValue={editingJob?.salary_min ?? ''} /></label>
              <label className="field-label">Salary max<FormInput name="salary_max" type="number" min="0" defaultValue={editingJob?.salary_max ?? ''} /></label>
              <label className="field-label">Currency<FormInput name="salary_currency" defaultValue={editingJob?.salary_currency ?? 'PKR'} /></label>
              <label className="field-label">Vacancies<FormInput name="vacancies" type="number" min="1" defaultValue={editingJob?.vacancies ?? 1} /></label>
              <label className="field-label">Experience<FormInput name="experience_level" defaultValue={editingJob?.experience_level ?? ''} /></label>
              <label className="field-label">Education<FormInput name="education_level" defaultValue={editingJob?.education_level ?? ''} /></label>
              <label className="field-label">Deadline<FormInput name="application_deadline" type="date" defaultValue={editingJob?.application_deadline ?? ''} /></label>
              {isAdmin && <label className="field-label">Status<FormSelect name="status" defaultValue={editingJob?.status ?? 'open'}><option value="open">Open</option><option value="closed">Closed</option><option value="draft">Draft</option></FormSelect></label>}
            <label className="field-label jf-wide">Required skills (comma-separated)<FormInput name="required_skills" defaultValue={editingJob?.required_skills.join(', ') ?? ''} /></label>
            <label className="field-label jf-wide">Description<FormTextarea name="description" required rows={3} defaultValue={editingJob?.description ?? ''} /></label>
            <label className="field-label jf-wide">Responsibilities<FormTextarea name="responsibilities" rows={2} defaultValue={editingJob?.responsibilities ?? ''} /></label>
            <label className="field-label jf-wide">Qualifications<FormTextarea name="qualifications" rows={2} defaultValue={editingJob?.qualifications ?? ''} /></label>
            <label className="field-label jf-wide">Benefits<FormTextarea name="benefits" rows={2} defaultValue={editingJob?.benefits ?? ''} /></label>
            <label className="field-label">Contact email<FormInput name="contact_email" type="email" required maxLength={200} defaultValue={(editingJob as { contact_email?: string } | null)?.contact_email ?? ''} /></label>
            <label className="field-label">WhatsApp number for applications<FormInput name="job_whatsapp" type="tel" required minLength={10} maxLength={20} placeholder="+92 300 1234567" defaultValue={editingJob?.application_instructions?.match(/WhatsApp:[ \t]*([+\d][\d \t()-]{8,})/i)?.[1]?.trim() ?? ''} /></label>
            <label className="field-label jf-wide">Application instructions<FormTextarea name="application_instructions" rows={2} defaultValue={editingJob?.application_instructions?.replace(/\n?WhatsApp:.*$/im, '') ?? ''} /></label>
            {isAdmin && <label className="field-label">Company logo upload<FormInput type="file" name="logo_file" accept="image/*" /></label>}
            <label className="field-label">Or logo URL<FormInput name="company_logo" defaultValue={editingJob?.company_logo ?? ''} /></label>
            </div>
            <footer className="jf-foot">
              <button type="button" className="button button-outline" onClick={() => setJobFormOpen(false)}>Cancel</button>
              <button className="button" disabled={submitting}>{submitting ? 'Saving…' : 'Save job'}</button>
            </footer>
            </AppForm>
          </section>
        </div></BodyPortal>
      )}
    </section>
  );
}
