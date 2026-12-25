import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const response = (body: unknown, status = 200) => Response.json(body, { status, headers: corsHeaders });
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return response({ error: 'Method not allowed.' }, 405);
  const authorization = request.headers.get('Authorization');
  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!authorization || !url || !anonKey || !serviceKey) return response({ error: 'Account export is not configured.' }, 503);

  const authClient = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: authData, error: authError } = await authClient.auth.getUser();
  if (authError || !authData.user) return response({ error: 'Sign in to access account exports.' }, 401);

  let body: { requestId?: unknown; action?: unknown };
  try { body = await request.json(); } catch { return response({ error: 'A valid request body is required.' }, 400); }
  const requestId = String(body.requestId ?? '');
  const action = String(body.action ?? '');
  if (!uuidPattern.test(requestId) || !['create', 'download'].includes(action)) return response({ error: 'Invalid export request.' }, 400);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: exportRequest, error: requestError } = await admin.from('data_export_requests')
    .select('id,profile_id,format,status,storage_path,expires_at').eq('id', requestId).eq('profile_id', authData.user.id).maybeSingle();
  if (requestError || !exportRequest) return response({ error: 'Export request not found for this account.' }, 404);

  if (action === 'download') {
    if (exportRequest.status !== 'ready' || !exportRequest.storage_path || !exportRequest.expires_at || new Date(exportRequest.expires_at).getTime() <= Date.now()) {
      return response({ error: 'This export is not ready or its download link has expired.' }, 410);
    }
    const { data, error } = await admin.storage.from('account-exports').createSignedUrl(exportRequest.storage_path, 300, { download: 'trelqo-account-export.json' });
    if (error || !data?.signedUrl) return response({ error: 'A secure download link could not be created.' }, 500);
    return response({ signedUrl: data.signedUrl, expiresIn: 300 });
  }

  if (exportRequest.status === 'ready' && exportRequest.storage_path) {
    const { data, error } = await admin.storage.from('account-exports').createSignedUrl(exportRequest.storage_path, 300, { download: 'trelqo-account-export.json' });
    if (error || !data?.signedUrl) return response({ error: 'A secure download link could not be created.' }, 500);
    return response({ signedUrl: data.signedUrl, expiresIn: 300 });
  }
  if (exportRequest.status !== 'pending' || exportRequest.format !== 'json') return response({ error: 'This export request cannot be processed.' }, 409);
  await admin.from('data_export_requests').update({ status: 'processing', failure_code: null }).eq('id', requestId).eq('status', 'pending');

  try {
    const userId = authData.user.id;
    const ownRows = async (table: string, column: string) => {
      const { data, error } = await admin.from(table).select('*').eq(column, userId).limit(10000);
      if (error) throw new Error(`${table} export failed`);
      return data ?? [];
    };
    const [profileResult, posts, stories, likes, comments, reposts, saves, notifications, reports, messageReports, followers, following] = await Promise.all([
      admin.from('profiles').select('*').eq('id', userId).maybeSingle(),
      ownRows('posts', 'owner'), ownRows('stories', 'owner'), ownRows('post_likes', 'user_id'), ownRows('post_comments', 'owner'),
      ownRows('post_reposts', 'user_id'), ownRows('saved_items', 'user_id'), ownRows('notifications', 'user_id'),
      ownRows('reports', 'reporter_id'), ownRows('message_reports', 'reporter_id'),
      ownRows('follows', 'followed'), ownRows('follows', 'follower'),
    ]);
    if (profileResult.error || !profileResult.data) throw new Error('Profile export failed');
    const payload = {
      exported_at: new Date().toISOString(),
      account: profileResult.data,
      posts_and_reels: posts,
      stories: stories,
      interactions: { likes, comments, reposts, saved_items: saves },
      notifications,
      reports_submitted: reports,
      message_reports_submitted: messageReports,
      relationships: { followers, following },
      excluded_shared_data: ['Private messages and other users’ content are not included in this export.'],
    };
    const storagePath = `${userId}/${requestId}.json`;
    const bytes = new TextEncoder().encode(JSON.stringify(payload, null, 2));
    const { error: uploadError } = await admin.storage.from('account-exports').upload(storagePath, bytes, { contentType: 'application/json', upsert: true });
    if (uploadError) throw new Error('Private export storage failed');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const { error: updateError } = await admin.from('data_export_requests').update({ status: 'ready', storage_path: storagePath, completed_at: new Date().toISOString(), expires_at: expiresAt, failure_code: null }).eq('id', requestId).eq('profile_id', userId);
    if (updateError) throw new Error('Export status could not be saved');
    const { data, error } = await admin.storage.from('account-exports').createSignedUrl(storagePath, 300, { download: 'trelqo-account-export.json' });
    if (error || !data?.signedUrl) return response({ ready: true, error: 'Export is ready. Refresh Settings to create a secure download link.' });
    return response({ ready: true, signedUrl: data.signedUrl, expiresIn: 300 });
  } catch (error) {
    await admin.from('data_export_requests').update({ status: 'failed', failure_code: 'export_processing_failed' }).eq('id', requestId).eq('profile_id', authData.user.id);
    return response({ error: error instanceof Error ? error.message : 'Export processing failed.' }, 500);
  }
});
