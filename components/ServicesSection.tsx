'use client';

import { AppForm, FormInput, FormSelect, FormTextarea } from './FormControls';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  SERVICE_CATEGORIES,
  ServiceBookingRecord,
  ServiceCatalogRecord,
  safeHttpUrl,
} from '../lib/types';
import { COUNTRIES, DEFAULT_COUNTRY } from '../lib/countries';
import { matchesExactCatalogLocation } from '../lib/catalog-location';
import { catalogSaveErrorMessage, removeCatalogMedia, uploadCatalogMedia } from '../lib/catalog-media';
import { responsiveImageSizes, responsiveImageSrcSet } from '../lib/media-variants';
import { LocationGate } from './LocationGate';
import { WhatsAppEnquiry } from './WhatsAppEnquiry';
import { whatsappChatUrl } from '../lib/whatsapp';

type Props = {
  db: SupabaseClient;
  userId: string;
  isAdmin: boolean;
  userCity: string;
  userCountry: string;
  cityDetecting: boolean;
  onDetectCity: () => void;
  onCityChange: (city: string) => void;
  onCountryChange: (country: string) => void;
  savedServiceIds: Set<string>;
  onToggleSaveService: (serviceId: string) => Promise<void>;
  onOpenConversation: (conversationId: string, status: 'accepted' | 'pending') => void;
  onNotify: (msg: string) => void;
  initialSearch?: string;
  initialServiceId?: string;
};

export function ServicesSection({
  db,
  userId,
  isAdmin,
  userCity,
  userCountry,
  cityDetecting,
  onDetectCity,
  onCityChange,
  onCountryChange,
  savedServiceIds,
  onToggleSaveService,
  onOpenConversation,
  onNotify,
  initialSearch = '',
  initialServiceId = '',
}: Props) {
  const [tab, setTab] = useState<'browse' | 'bookings'>('browse');
  const [services, setServices] = useState<ServiceCatalogRecord[]>([]);
  const [bookings, setBookings] = useState<ServiceBookingRecord[]>([]);
  const [quotes, setQuotes] = useState<Record<string, any>[]>([]);
  const [serviceReviews, setServiceReviews] = useState<Record<string, any>[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'price_asc' | 'price_desc'>('newest');
  const [selectedService, setSelectedService] = useState<ServiceCatalogRecord | null>(null);
  const [serviceFormOpen, setServiceFormOpen] = useState(false);
  const [editingService, setEditingService] = useState<ServiceCatalogRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [bookingFollowup, setBookingFollowup] = useState<{ ownerId: string; ownerName: string; ownerUsername: string; phone: string; title: string; date: string; time: string; customerName: string; customerPhone: string; city: string; notes: string; dmSent: boolean } | null>(null);
  const [sendingBookingDm, setSendingBookingDm] = useState(false);

  useEffect(() => {
    if (initialSearch) setSearch(initialSearch);
  }, [initialSearch]);

  async function loadAll() {
    setLoading(true);
    const [sRes, bRes, qRes] = await Promise.all([
      db.from('services_catalog').select('*').order('created_at', { ascending: false }),
      db.from('service_bookings').select('*').order('created_at', { ascending: false }),
      db.from('service_quotes').select('*').order('created_at', { ascending: false }),
    ]);
    if (sRes.error) onNotify(`Services load failed: ${sRes.error.message}`);
    const svcList = (sRes.data ?? []) as ServiceCatalogRecord[];
    setServices(svcList);
    if (initialServiceId) {
      const target = svcList.find(item => item.id === initialServiceId);
      if (target) { setSelectedService(target); void loadServiceReviews(target.id); }
    }
    if (bRes.error) onNotify(`Bookings load failed: ${bRes.error.message}`);
    else {
      const map = new Map(svcList.map(s => [s.id, s]));
      setBookings(((bRes.data ?? []) as ServiceBookingRecord[]).filter(b => b.user_id === userId || map.get(b.service_id)?.owner === userId || isAdmin)
        .map(b => ({ ...b, service_title: map.get(b.service_id)?.title ?? 'Service' })));
    }
    if (qRes.error) onNotify(`Quote requests load failed: ${qRes.error.message}`);
    setQuotes((qRes.data ?? []) as Record<string, any>[]);
    setLoading(false);
  }

  useEffect(() => {
    void loadAll();
  }, [userId, initialServiceId]);

  async function loadServiceReviews(serviceId: string) {
    const { data, error } = await db.from('service_reviews').select('*').eq('service_id', serviceId).order('created_at', { ascending: false });
    if (error) { onNotify(`Reviews load failed: ${error.message}`); setServiceReviews([]); }
    else setServiceReviews((data ?? []) as Record<string, any>[]);
  }

  async function submitServiceReview(event: FormEvent<HTMLFormElement>, bookingId: string) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    const { error } = await db.rpc('submit_service_review', { target_booking: bookingId, stars: Number(fd.get('rating')), review_body: String(fd.get('review_text') ?? '').trim() });
    if (error) onNotify(error.message);
    else { onNotify('Review submitted.'); if (selectedService) await loadServiceReviews(selectedService.id); await loadAll(); }
  }

  async function submitBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedService) return;
    setSubmitting(true);
    const service = selectedService;
    const fd = new FormData(event.currentTarget);
    const booking = {
      booking_date: String(fd.get('booking_date') ?? '').trim(),
      booking_time: String(fd.get('booking_time') ?? '').trim(),
      customer_name: String(fd.get('customer_name') ?? '').trim(),
      customer_phone: String(fd.get('customer_phone') ?? '').trim(),
      customer_city: String(fd.get('customer_city') ?? '').trim(),
      notes: String(fd.get('notes') ?? '').trim(),
    };
    const { error } = await db.rpc('request_service_booking', {
      target_service: service.id, requested_date: booking.booking_date, requested_time: booking.booking_time,
      customer_name: booking.customer_name, customer_phone: booking.customer_phone,
      customer_city: booking.customer_city, notes: booking.notes,
    });
    setSubmitting(false);
    if (error) onNotify(`Booking failed: ${error.message}`);
    else {
      const { data: provider } = await db.from('profiles').select('name,username').eq('id', service.owner).maybeSingle();
      setBookingFollowup({
        ownerId: service.owner,
        ownerName: provider?.name ?? 'Provider',
        ownerUsername: provider?.username ?? '',
        phone: service.whatsapp_phone,
        title: service.title,
        date: booking.booking_date,
        time: booking.booking_time,
        customerName: booking.customer_name,
        customerPhone: booking.customer_phone,
        city: booking.customer_city,
        notes: booking.notes,
        dmSent: false,
      });
      onNotify('Booking submitted. Choose TRELQO DM or WhatsApp to contact the provider.');
      setSelectedService(null);
      setTab('bookings');
      await loadAll();
    }
  }

  async function sendBookingToProviderByDm() {
    if (!bookingFollowup || bookingFollowup.ownerId === userId || sendingBookingDm) return;
    setSendingBookingDm(true);
    const summary = [
      `TRELQO service booking request`,
      `Service: ${bookingFollowup.title}`,
      `Preferred time: ${bookingFollowup.date} at ${bookingFollowup.time}`,
      `Customer: ${bookingFollowup.customerName}`,
      `Phone: ${bookingFollowup.customerPhone}`,
      `Location: ${bookingFollowup.city}`,
      bookingFollowup.notes ? `Details: ${bookingFollowup.notes}` : '',
      'Please confirm this booking request.',
    ].filter(Boolean).join('\n');
    try {
      const { data: conversationId, error: startError } = await db.rpc('start_conversation', { other_user: bookingFollowup.ownerId, about_listing: null });
      if (startError) throw startError;
      if (typeof conversationId !== 'string' || !conversationId) throw new Error('Could not open a TRELQO conversation with this provider.');
      const { error: messageError } = await db.from('messages').insert({ conversation_id: conversationId, sender: userId, content: summary, message_type: 'text' });
      if (messageError) throw messageError;
      const { data: member } = await db.from('conversation_members').select('status').eq('conversation_id', conversationId).eq('user_id', userId).maybeSingle();
      setBookingFollowup(current => current ? { ...current, dmSent: true } : current);
      onNotify('Booking summary sent in TRELQO Messages.');
      onOpenConversation(conversationId, member?.status === 'pending' ? 'pending' : 'accepted');
    } catch (error) {
      onNotify(error instanceof Error ? `Could not send booking DM: ${error.message}` : 'Could not send booking DM. Try WhatsApp instead.');
    } finally {
      setSendingBookingDm(false);
    }
  }

  async function cancelBooking(bookingId: string) {
    if (!window.confirm('Cancel this booking?')) return;
    const { error } = await db.rpc('cancel_own_booking', { target_booking: bookingId });
    if (error) onNotify(error.message);
    else {
      onNotify('Booking cancelled.');
      await loadAll();
    }
  }

  async function saveService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!userId) return;
    setSubmitting(true);
    const uploadedPaths: string[] = [];
    try {
      const formEl = event.currentTarget;
      const fd = new FormData(formEl);
      const imageInput = formEl.querySelector<HTMLInputElement>('input[name="service_images"]');
      const imageUpload = await uploadCatalogMedia(db, imageInput?.files ?? [], 'services', userId);
      uploadedPaths.push(...imageUpload.paths);
      const uploadedImages = imageUpload.urls;
      const manualImages = String(fd.get('images_text') ?? '').split(/\r?\n/).map(s => safeHttpUrl(s)).filter((u): u is string => Boolean(u));
      const payload = {
        owner: userId,
        title: String(fd.get('title') ?? '').trim(),
        description: String(fd.get('description') ?? '').trim(),
        category: String(fd.get('category') ?? 'Other'),
        images: [...manualImages, ...uploadedImages].length ? [...manualImages, ...uploadedImages] : (editingService?.images ?? []),
        video_url: safeHttpUrl(String(fd.get('video_url') ?? '')) ?? editingService?.video_url ?? null,
        price: Number(fd.get('price') ?? 0),
        pricing_type: String(fd.get('pricing_type') ?? 'fixed'),
        duration_minutes: Math.max(15, Number(fd.get('duration_minutes') ?? 60)),
        available_dates: String(fd.get('available_dates') ?? '').split(',').map(s => s.trim()).filter(Boolean),
        available_times: String(fd.get('available_times') ?? '').split(',').map(s => s.trim()).filter(Boolean),
        location: String(fd.get('location') ?? '').trim(),
        city: String(fd.get('city') ?? userCity).trim(),
        country: String(fd.get('country') ?? userCountry).trim(),
        whatsapp_phone: String(fd.get('whatsapp_phone') ?? '').trim(),
        delivery_method: String(fd.get('delivery_method') ?? 'onsite'),
        requirements: String(fd.get('requirements') ?? '').trim(),
        terms: String(fd.get('terms') ?? '').trim(),
        availability_status: String(fd.get('availability_status') ?? 'available'),
        updated_at: new Date().toISOString(),
      };
      const { error } = editingService
        ? await db.from('services_catalog').update(payload).eq('id', editingService.id)
        : await db.from('services_catalog').insert(payload);
      if (error) throw error;
      onNotify(editingService ? 'Service updated.' : 'Service published.');
      setServiceFormOpen(false);
      setEditingService(null);
      await loadAll();
    } catch (error) {
      await removeCatalogMedia(db, uploadedPaths);
      onNotify(catalogSaveErrorMessage(error, 'Failed to save service.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function deleteService(service: ServiceCatalogRecord) {
    if ((service.owner !== userId && !isAdmin) || !window.confirm(`Delete service "${service.title}"?`)) return;
    const { error } = isAdmin && service.owner !== userId
      ? await db.rpc('admin_delete_content', { target_type: 'service', target_id: service.id, reason: 'Deleted from Services' })
      : await db.from('services_catalog').delete().eq('id', service.id).eq('owner', userId);
    if (error) onNotify(error.message);
    else {
      onNotify('Service deleted.');
      setSelectedService(null);
      await loadAll();
    }
  }

  async function updateBooking(id: string, status: string, date?: string, time?: string) {
    const { error } = await db.rpc('provider_update_service_booking', {
      target_booking: id, next_status: status, suggested_date: date ?? null, suggested_time: time ?? null, provider_note: '',
    });
    if (error) onNotify(error.message);
    else { onNotify(`Booking ${status}.`); await loadAll(); }
  }

  async function requestQuote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedService) return;
    const form = event.currentTarget;
    const requirements = String(new FormData(form).get('quote_requirements') ?? '').trim();
    const { error } = await db.rpc('request_service_quote', { target_service: selectedService.id, quote_requirements: requirements });
    if (error) onNotify(`Quote request failed: ${error.message}`);
    else { onNotify('Quote request sent to the provider.'); form.reset(); }
  }

  async function messageProvider(service: ServiceCatalogRecord) {
    const { data: conversationId, error } = await db.rpc('start_conversation', { other_user: service.owner, about_listing: null });
    if (error || typeof conversationId !== 'string') { onNotify(error?.message ?? 'Could not open the provider conversation.'); return; }
    const { error: sendError } = await db.from('messages').insert({ conversation_id: conversationId, sender: userId, content: `Hello, I am interested in your service “${service.title}”.`, message_type: 'text' });
    if (sendError) { onNotify(sendError.message); return; }
    const { data: member } = await db.from('conversation_members').select('status').eq('conversation_id', conversationId).eq('user_id', userId).maybeSingle();
    onOpenConversation(conversationId, member?.status === 'pending' ? 'pending' : 'accepted');
  }

  async function reportService(service: ServiceCatalogRecord) {
    const reason = window.prompt('Why are you reporting this service?');
    if (!reason?.trim()) return;
    const { error } = await db.from('reports').insert({ reporter_id: userId, target_type: 'service', target_id: service.id, reported_user_id: service.owner, reason: reason.trim().slice(0, 500) });
    onNotify(error ? `Report failed: ${error.message}` : 'Service report sent to TRELQO moderation.');
  }

  const filteredServices = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = services.filter(s => {
      if (s.availability_status !== 'available') return false;
      if (!userCity || (s.delivery_method !== 'remote' && !matchesExactCatalogLocation(s, userCity, userCountry))) return false;
      if (category && s.category !== category) return false;
      if (maxPrice && s.price > Number(maxPrice)) return false;
      if (q && !`${s.title} ${s.description} ${s.category} ${s.city}`.toLowerCase().includes(q)) return false;
      return true;
    });
    if (sortBy === 'price_asc') list = [...list].sort((a, b) => a.price - b.price);
    else if (sortBy === 'price_desc') list = [...list].sort((a, b) => b.price - a.price);
    return list;
  }, [services, search, category, maxPrice, sortBy, userCity, userCountry]);

  return (
    <section className="stack services-section">
      <div className="location-bar">
        <span>📍 <strong>{userCity ? `Showing services for ${userCity}` : 'Set your location to begin'}</strong></span>
        <FormSelect aria-label="Your country" value={userCountry || DEFAULT_COUNTRY} onChange={e => onCountryChange(e.target.value)}>
          {COUNTRIES.map(country => <option key={country.code} value={country.name}>{country.name}</option>)}
        </FormSelect>
        <FormInput aria-label="Your city" value={userCity} onChange={e => onCityChange(e.target.value)} placeholder="City or locality" maxLength={80} />
        <button type="button" className="button button-outline button-small" title="Allow location in your browser prompt. If blocked, change this site's Location permission to Allow in browser settings." disabled={cityDetecting} onClick={onDetectCity}>
          {cityDetecting ? 'Detecting…' : 'Use my location'}
        </button>
        <span className="grow" />
        <div className="row">
          <button type="button" className={`button button-small ${tab === 'browse' ? '' : 'button-outline'}`} onClick={() => setTab('browse')}>Services</button>
          <button type="button" className={`button button-small ${tab === 'bookings' ? '' : 'button-outline'}`} onClick={() => setTab('bookings')}>My Bookings ({bookings.length})</button>
          {userId && (
            <button type="button" className="button button-small" onClick={() => { setEditingService(null); setServiceFormOpen(true); }}>＋ Add service</button>
          )}
        </div>
      </div>

      {bookingFollowup && <section className="card stack order-followup" aria-live="polite">
        <div className="row"><div className="grow"><span className="eyebrow">BOOKING REQUEST SUBMITTED</span><h2>{bookingFollowup.title}</h2></div><button type="button" className="text-button" onClick={() => setBookingFollowup(null)}>Dismiss</button></div>
        <p className="muted small">Choose how to send the booking details to {bookingFollowup.ownerUsername ? `@${bookingFollowup.ownerUsername}` : bookingFollowup.ownerName}.</p>
        <div className="row">
          {bookingFollowup.ownerId === userId
            ? <span className="muted small">This is your service</span>
            : <button type="button" className="button button-small" disabled={sendingBookingDm || bookingFollowup.dmSent} onClick={() => void sendBookingToProviderByDm()}>{bookingFollowup.dmSent ? 'Sent in TRELQO DM' : sendingBookingDm ? 'Sending…' : 'Send in TRELQO DM'}</button>}
          {(() => {
            const message = [
              'TRELQO service booking request',
              `Service: ${bookingFollowup.title}`,
              `Preferred time: ${bookingFollowup.date} at ${bookingFollowup.time}`,
              `Customer: ${bookingFollowup.customerName}`,
              `Phone: ${bookingFollowup.customerPhone}`,
              `Location: ${bookingFollowup.city}`,
              bookingFollowup.notes ? `Details: ${bookingFollowup.notes}` : '',
              'Please confirm this booking request.',
            ].filter(Boolean).join('\n');
            const url = whatsappChatUrl(bookingFollowup.phone, message);
            return url ? <a className="button button-outline button-small" href={url} target="_blank" rel="noopener noreferrer">WhatsApp</a> : <span className="muted tiny">Provider has not added a WhatsApp number</span>;
          })()}
        </div>
        <p className="muted tiny">WhatsApp opens a prefilled message; tap Send in WhatsApp to deliver it.</p>
      </section>}

      {tab === 'browse' ? (
        <>
          {!userCity ? <LocationGate city={userCity} country={userCountry} detecting={cityDetecting} onCityChange={onCityChange} onCountryChange={onCountryChange} onDetect={onDetectCity} kind="services" /> : <>
          <div className="filter-bar">
            <FormInput value={search} onChange={e => setSearch(e.target.value)} placeholder="Search services…" />
            <FormSelect value={category} onChange={e => setCategory(e.target.value)}>
              <option value="">All categories</option>
              {SERVICE_CATEGORIES.map(c => <option key={c}>{c}</option>)}
            </FormSelect>
            <FormInput type="number" min="0" value={maxPrice} onChange={e => setMaxPrice(e.target.value)} placeholder="Max price (Rs)" aria-label="Maximum service price" />
            <FormSelect value={sortBy} onChange={e => setSortBy(e.target.value as typeof sortBy)} aria-label="Sort services">
              <option value="newest">Newest</option><option value="price_asc">Price: Low to High</option><option value="price_desc">Price: High to Low</option>
            </FormSelect>
          </div>
          {loading ? <p className="muted">Loading services…</p> : !filteredServices.length ? (
            <div className="card empty-state"><span className="empty-icon">✳</span><h2>No available services in {userCity}, {userCountry}</h2><p className="muted">No active local or remote services match your search in this city right now.</p></div>
          ) : (
            <div className="catalog-grid">
              {filteredServices.map(svc => {
                const saved = savedServiceIds.has(svc.id);
                return (
                  <article className="card service-card" key={svc.id}>
                    <div className="catalog-media" role="button" tabIndex={0} onClick={() => { setSelectedService(svc); void loadServiceReviews(svc.id); }}>
                      {svc.images[0] ? <img src={svc.images[0]} srcSet={responsiveImageSrcSet(svc.images[0])} sizes={responsiveImageSizes()} alt={svc.title} loading="lazy" decoding="async" /> : <span>{svc.category}</span>}
                      <span className="catalog-badge city-badge">{svc.delivery_method}</span>
                    </div>
                    <div className="catalog-body">
                      <span className="eyebrow">{svc.category}</span>
                      <h3>{svc.title}</h3>
                      <div className="price-row">
                        <span className="price-now">Rs {Number(svc.price).toLocaleString()}</span>
                        <span className="muted small">/ {svc.pricing_type} · {svc.duration_minutes}m</span>
                      </div>
                      <span className="muted small">{svc.city} · <span className={`status-badge ${svc.availability_status === 'available' ? 'active' : 'closed'}`}>{svc.availability_status}</span></span>
                      <div className="catalog-actions">
                        <button type="button" className="button button-small grow" onClick={() => { setSelectedService(svc); void loadServiceReviews(svc.id); }}>Book service</button>
                        <button type="button" className={`icon-button ${saved ? 'active' : ''}`} onClick={() => void onToggleSaveService(svc.id)}>{saved ? '♥' : '♡'}</button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          </>}
        </>
      ) : (
        <div className="stack">
          {!bookings.length ? <div className="card empty-state"><span className="empty-icon">▤</span><h2>No bookings yet</h2><p className="muted">Book a service or wait for a request to track it here.</p></div> : bookings.map(b => (
            <article className="card stack" key={b.id}>
              <div className="row">
                <div className="grow"><span className="eyebrow">{b.booking_date} · {b.booking_time}</span><h3>{b.service_title}</h3></div>
                <span className={`status-badge ${b.status}`}>{b.status}</span>
              </div>
              {b.admin_note && <p className="muted small">Admin note: {b.admin_note}</p>}
              {services.find(service => service.id === b.service_id)?.owner === userId && <div className="row">
                {b.status === 'pending' && <><button type="button" className="button button-small" onClick={() => void updateBooking(b.id, 'accepted')}>Accept</button><button type="button" className="button button-outline button-small" onClick={() => void updateBooking(b.id, 'rejected')}>Reject</button><button type="button" className="button button-outline button-small" onClick={() => { const date = window.prompt('Suggest a date (YYYY-MM-DD)', b.booking_date); const time = window.prompt('Suggest a time', b.booking_time); if (date && time) void updateBooking(b.id, 'rescheduled', date, time); }}>Suggest another time</button></>}
                {['accepted','rescheduled'].includes(b.status) && <button type="button" className="button button-small" onClick={() => void updateBooking(b.id, 'completed')}>Mark completed</button>}
              </div>}
              {['pending', 'accepted', 'rescheduled'].includes(b.status) && (
                b.user_id === userId && <button type="button" className="text-button danger self-start" onClick={() => void cancelBooking(b.id)}>Cancel booking</button>
              )}
              {b.user_id === userId && b.status === 'completed' && !serviceReviews.some(review => review.booking_id === b.id) && <AppForm className="row" onSubmit={event => void submitServiceReview(event, b.id)}>
                <label className="field-label">Rate service<FormSelect name="rating" defaultValue="5">{[5,4,3,2,1].map(rating => <option key={rating} value={rating}>{rating} / 5</option>)}</FormSelect></label>
                <FormInput name="review_text" className="grow" maxLength={1000} placeholder="Share your experience" />
                <button className="button button-small">Submit review</button>
              </AppForm>}
            </article>
          ))}
          {!!quotes.length && <section className="stack"><h2>Quote requests</h2>{quotes.map(quote => <article className="card stack" key={quote.id}>
            <div className="row"><strong className="grow">{services.find(service => service.id === quote.service_id)?.title ?? 'Service'}</strong><span className={`status-badge ${quote.status}`}>{quote.status}</span></div>
            <p>{quote.requirements}</p>
            {quote.provider_id === userId && quote.status === 'pending' && <button type="button" className="button button-small self-start" onClick={() => { const amount = window.prompt('Quote amount in Rs'); if (amount !== null && Number(amount) >= 0) void db.rpc('respond_service_quote', { target_quote: quote.id, next_status: 'quoted', quoted_price: Number(amount), response: '' }).then(({ error }) => { if (error) onNotify(error.message); else { onNotify('Quote sent.'); void loadAll(); } }); }}>Send quote</button>}
            {quote.customer_id === userId && quote.status === 'quoted' && <div className="row"><strong>Rs {Number(quote.proposed_price).toLocaleString()}</strong><button type="button" className="button button-small" onClick={() => void db.rpc('respond_service_quote', { target_quote: quote.id, next_status: 'accepted', quoted_price: null, response: '' }).then(({ error }) => { if (error) onNotify(error.message); else { onNotify('Quote accepted.'); void loadAll(); } })}>Accept</button><button type="button" className="button button-outline button-small" onClick={() => void db.rpc('respond_service_quote', { target_quote: quote.id, next_status: 'rejected', quoted_price: null, response: '' }).then(({ error }) => { if (error) onNotify(error.message); else { onNotify('Quote rejected.'); void loadAll(); } })}>Decline</button></div>}
          </article>)}</section>}
        </div>
      )}

      {selectedService && (
        <div className="modal-backdrop" role="presentation" onClick={() => setSelectedService(null)}>
          <section className="modal card detail-modal stack" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
            <div className="row">
              <div className="grow"><span className="eyebrow">{selectedService.category}</span><h2>{selectedService.title}</h2></div>
              {(selectedService.owner === userId || isAdmin) && (
                <>
                  <button type="button" className="button button-outline button-small" onClick={() => { setEditingService(selectedService); setSelectedService(null); setServiceFormOpen(true); }}>Edit</button>
                  <button type="button" className="text-button danger" onClick={() => void deleteService(selectedService)}>Delete</button>
                </>
              )}
              <button type="button" className="icon-button" onClick={() => setSelectedService(null)}>×</button>
            </div>
            <p>{selectedService.description}</p>
            <div className="spec-table">
              <div className="spec-row"><span>Price</span><strong>Rs {Number(selectedService.price).toLocaleString()} ({selectedService.pricing_type})</strong></div>
              <div className="spec-row"><span>Duration</span><strong>{selectedService.duration_minutes} mins</strong></div>
              <div className="spec-row"><span>Method</span><strong>{selectedService.delivery_method}</strong></div>
              <div className="spec-row"><span>Location</span><strong>{selectedService.location ? `${selectedService.location}, ` : ''}{selectedService.city}, {selectedService.country}</strong></div>
              {selectedService.requirements && <div className="spec-row"><span>Requirements</span><strong>{selectedService.requirements}</strong></div>}
              {selectedService.terms && <div className="spec-row"><span>Terms</span><strong>{selectedService.terms}</strong></div>}
            </div>
            <div className="row"><button type="button" className="button button-outline" disabled={selectedService.owner === userId} onClick={() => void messageProvider(selectedService)}>Message provider</button><button type="button" className="text-button danger" disabled={selectedService.owner === userId} onClick={() => void reportService(selectedService)}>Report service</button></div>
            <section className="stack"><h3>Customer reviews ({serviceReviews.length})</h3>
              {!serviceReviews.length ? <p className="muted small">No completed booking reviews yet.</p> : serviceReviews.map(review => <article className="comment" key={review.id}>
                <strong>{'★'.repeat(Number(review.rating))}</strong><p>{review.review_text || 'Rated this service.'}</p>
                {review.provider_reply && <p className="muted small">Provider reply: {review.provider_reply}</p>}
                {selectedService.owner === userId && !review.provider_reply && <button type="button" className="text-button self-start" onClick={() => { const reply = window.prompt('Reply to this review'); if (reply?.trim()) void db.rpc('reply_service_review', { target_review: review.id, reply_body: reply.trim() }).then(({ error }) => { if (error) onNotify(error.message); else { onNotify('Reply posted.'); void loadServiceReviews(selectedService.id); } }); }}>Reply</button>}
              </article>)}</section>
            <AppForm className="stack" onSubmit={e => void submitBooking(e)}>
              <h3>Book this service</h3>
              <div className="form-grid-2">
                <label className="field-label">Preferred date
                  {selectedService.available_dates.length
                    ? <FormSelect name="booking_date" required>{selectedService.available_dates.map(d => <option key={d}>{d}</option>)}</FormSelect>
                    : <FormInput name="booking_date" type="date" required />}
                </label>
                <label className="field-label">Time slot
                  {selectedService.available_times.length
                    ? <FormSelect name="booking_time" required>{selectedService.available_times.map(t => <option key={t}>{t}</option>)}</FormSelect>
                    : <FormInput name="booking_time" type="time" required />}
                </label>
                <label className="field-label">Your name<FormInput name="customer_name" required minLength={2} /></label>
                <label className="field-label">Phone number<FormInput name="customer_phone" required minLength={7} /></label>
              </div>
              <label className="field-label">City and country<FormInput name="customer_city" value={`${userCity}, ${userCountry}`} readOnly /></label>
              <label className="field-label">Additional details<FormTextarea name="notes" rows={2} maxLength={1000} /></label>
              <button className="button self-start" disabled={submitting || selectedService.availability_status !== 'available'}>
                {selectedService.availability_status !== 'available' ? 'Currently unavailable' : submitting ? 'Submitting…' : 'Submit booking request'}
              </button>
            </AppForm>
            {selectedService.owner !== userId && <AppForm className="stack card" onSubmit={e => void requestQuote(e)}>
              <h3>Request a quote</h3>
              <label className="field-label">Describe what you need<FormTextarea name="quote_requirements" required minLength={1} maxLength={3000} rows={3} /></label>
              <button className="button self-start">Send quote request</button>
            </AppForm>}
            {selectedService.whatsapp_phone && <WhatsAppEnquiry
              phone={selectedService.whatsapp_phone}
              title={selectedService.title}
              city={`${selectedService.city}, ${selectedService.country}`}
              price={`Rs ${Number(selectedService.price).toLocaleString()} (${selectedService.pricing_type})`}
            />}
            {!selectedService.whatsapp_phone && <p className="muted small">The provider has not added a WhatsApp contact for this service yet.</p>}
          </section>
        </div>
      )}

      {serviceFormOpen && userId && (
        <div className="modal-backdrop" role="presentation" onClick={() => setServiceFormOpen(false)}>
          <AppForm className="modal card detail-modal stack" onSubmit={e => void saveService(e)} onClick={e => e.stopPropagation()}>
            <div className="row"><h2>{editingService ? 'Edit service' : 'Publish service'}</h2><button type="button" className="icon-button" onClick={() => setServiceFormOpen(false)}>×</button></div>
            <div className="form-grid-2">
              <label className="field-label">Service title<FormInput name="title" required defaultValue={editingService?.title ?? ''} /></label>
              <label className="field-label">Category<FormSelect name="category" defaultValue={editingService?.category ?? SERVICE_CATEGORIES[0]}>{SERVICE_CATEGORIES.map(c => <option key={c}>{c}</option>)}</FormSelect></label>
              <label className="field-label">Price (Rs)<FormInput name="price" type="number" min="0" required defaultValue={editingService?.price ?? ''} /></label>
              <label className="field-label">Pricing type<FormSelect name="pricing_type" defaultValue={editingService?.pricing_type ?? 'fixed'}><option value="fixed">Fixed</option><option value="hourly">Hourly</option><option value="daily">Daily</option><option value="custom">Custom</option></FormSelect></label>
              <label className="field-label">Duration (minutes)<FormInput name="duration_minutes" type="number" min="15" defaultValue={editingService?.duration_minutes ?? 60} /></label>
              <label className="field-label">Delivery method<FormSelect name="delivery_method" defaultValue={editingService?.delivery_method ?? 'onsite'}><option value="onsite">Onsite</option><option value="remote">Remote</option><option value="both">Both</option></FormSelect></label>
              <label className="field-label">Country<FormSelect name="country" defaultValue={editingService?.country ?? userCountry}>{COUNTRIES.map(country => <option key={country.code} value={country.name}>{country.name}</option>)}</FormSelect></label>
              <label className="field-label">Status<FormSelect name="availability_status" defaultValue={editingService?.availability_status ?? 'available'}><option value="available">Available</option><option value="busy">Busy</option><option value="unavailable">Unavailable</option></FormSelect></label>
            </div>
            <label className="field-label">City or locality<FormInput name="city" required maxLength={80} defaultValue={editingService?.city ?? userCity} placeholder="City or locality" /></label>
            <label className="field-label">Location<FormInput name="location" defaultValue={editingService?.location ?? ''} /></label>
            <label className="field-label">Provider WhatsApp number<FormInput name="whatsapp_phone" type="tel" required minLength={10} maxLength={20} defaultValue={editingService?.whatsapp_phone ?? ''} placeholder="+92 300 1234567" /><small className="muted">Customers can open a WhatsApp chat with this number.</small></label>
            <label className="field-label">Description<FormTextarea name="description" required rows={3} defaultValue={editingService?.description ?? ''} /></label>
            <div className="form-grid-2">
              <label className="field-label">Available dates (comma-separated)<FormInput name="available_dates" defaultValue={editingService?.available_dates.join(', ') ?? ''} placeholder="2026-12-25, 2026-12-26" /></label>
              <label className="field-label">Available times (comma-separated)<FormInput name="available_times" defaultValue={editingService?.available_times.join(', ') ?? ''} placeholder="10:00 AM, 02:00 PM" /></label>
            </div>
            <label className="field-label">Requirements<FormTextarea name="requirements" rows={2} defaultValue={editingService?.requirements ?? ''} /></label>
            <label className="field-label">Terms & conditions<FormTextarea name="terms" rows={2} defaultValue={editingService?.terms ?? ''} /></label>
            <label className="field-label">Upload images<FormInput type="file" name="service_images" accept="image/*" multiple /></label>
            <label className="field-label">Or image URLs (one per line)<FormTextarea name="images_text" rows={2} defaultValue={editingService?.images.join('\n') ?? ''} /></label>
            <label className="field-label">Video URL (optional)<FormInput name="video_url" defaultValue={editingService?.video_url ?? ''} /></label>
            <div className="row end">
              <button type="button" className="button button-outline" onClick={() => setServiceFormOpen(false)}>Cancel</button>
              <button className="button" disabled={submitting}>{submitting ? 'Saving…' : 'Save service'}</button>
            </div>
          </AppForm>
        </div>
      )}
    </section>
  );
}
