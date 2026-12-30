import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405, headers: corsHeaders });

  const authorization = request.headers.get('Authorization');
  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const resendKey = Deno.env.get('RESEND_API_KEY');
  const fromEmail = Deno.env.get('SUPPORT_FROM_EMAIL');
  if (!authorization || !url || !anonKey || !serviceKey) return Response.json({ error: 'Support delivery is not configured.' }, { status: 503, headers: corsHeaders });
  if (!resendKey || !fromEmail) return Response.json({ error: 'Support email delivery is not configured yet. Your ticket was saved and can be retried later.' }, { status: 503, headers: corsHeaders });

  const authClient = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: authData, error: authError } = await authClient.auth.getUser();
  if (authError || !authData.user) return Response.json({ error: 'Sign in to send a support request.' }, { status: 401, headers: corsHeaders });

  let ticketId = '';
  try {
    const body = await request.json();
    ticketId = String(body.ticketId ?? '');
  } catch {
    return Response.json({ error: 'A valid ticket ID is required.' }, { status: 400, headers: corsHeaders });
  }
  if (!ticketId) return Response.json({ error: 'A valid ticket ID is required.' }, { status: 400, headers: corsHeaders });

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: ticket, error: ticketError } = await admin.from('support_tickets').select('*').eq('id', ticketId).eq('user_id', authData.user.id).maybeSingle();
  if (ticketError || !ticket) return Response.json({ error: 'Ticket not found for this account.' }, { status: 404, headers: corsHeaders });
  const { data: profile } = await admin.from('profiles').select('name').eq('id', authData.user.id).maybeSingle();
  const name = profile?.name || authData.user.user_metadata?.name || 'Qlipzagram member';
  const email = authData.user.email || '';
  const submittedAt = new Date(ticket.created_at).toISOString();
  const text = [
    `Support ticket #${ticket.ticket_number}`,
    `Name: ${name}`,
    `Registered email: ${email || 'Unavailable'}`,
    `Category: ${ticket.category}`,
    `Subject: ${ticket.subject}`,
    `Submitted at: ${submittedAt}`,
    '',
    ticket.description,
  ].join('\n');

  let response: Response;
  try {
    response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: fromEmail,
        to: ['trelqotechcontact@gmail.com'],
        reply_to: email || undefined,
        subject: `[Qlipzagram Support #${ticket.ticket_number}] ${ticket.subject}`,
        text,
      }),
    });
  } catch {
    await admin.from('support_tickets').update({ email_delivery_status: 'failed', email_last_attempt_at: new Date().toISOString(), email_delivery_error: 'Email provider request failed.' }).eq('id', ticket.id);
    return Response.json({ error: 'Your ticket was saved, but the support email provider could not be reached. You can retry it from this page.' }, { status: 502, headers: corsHeaders });
  }
  await response.text();
  if (!response.ok) {
    const safeError = `Email provider returned ${response.status}.`;
    await admin.from('support_tickets').update({ email_delivery_status: 'failed', email_last_attempt_at: new Date().toISOString(), email_delivery_error: safeError }).eq('id', ticket.id);
    return Response.json({ error: 'Your ticket was saved, but the support email could not be delivered. You can retry it from this page.' }, { status: 502, headers: corsHeaders });
  }

  await admin.from('support_tickets').update({ email_delivery_status: 'sent', email_last_attempt_at: new Date().toISOString(), email_delivery_error: '' }).eq('id', ticket.id);
  return Response.json({ delivered: true, ticketNumber: ticket.ticket_number }, { headers: corsHeaders });
});
