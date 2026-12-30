'use client';
import { RewardsAnalytics } from './RewardsAnalytics';

import { AppForm, FormInput, FormSelect, FormTextarea } from './FormControls';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { StoredAvatar } from './StoredAvatar';

type Overview = { users: number; coins_in_circulation: number; coins_earned: number; coins_spent: number; available_rewards: number; features_unlocked: number; total_purchases: number; active_entitlements: number; daily_activity: number; weekly_activity: number; monthly_activity: number; posts_published: number; reels_published: number; coins_from_posts: number; coins_from_reels: number; other_coins_earned: number; diamond_purchases: number };
type UserRow = { user_id: string; username: string; display_name: string; email: string; avatar_url: string | null; balance: number; cached_balance: number; correct_balance: number; difference: number; total_earned: number; total_spent: number; coins_from_posts: number; coins_from_reels: number; other_coins_earned: number; total_posts: number; total_reels: number; achievement_count: number; feature_count: number; created_at: string };
type Reward = { item_key: string; name: string; description: string; price: number; enabled: boolean; feature_key: string; category_key: string; icon_url: string | null; featured: boolean; available_from: string | null; available_until: string | null; max_supply: number | null; per_user_limit: number; duration_days: number | null };
type Category = { category_key: string; name: string; description: string; active: boolean };
type Transaction = { id: string; user_id: string; amount: number; reason: string; entry_type: string; content_type: 'post' | 'reel' | null; content_id: string | null; created_at: string };
type Purchase = { id: string; user_id: string; item_key: string; purchase_price: number; purchased_at: string; expires_at: string | null };
type Audit = { id: number; admin_id: string; action: string; target: string; details: Record<string, unknown>; created_at: string };
type AchievementDef = { key: string; title: string; description: string; activity: string; target_count: number; coin_reward: number; xp_reward: number; active: boolean };
type AchievementUnlock = { user_id: string; achievement_key: string; unlocked_at: string };
type MissionClaim = { user_id: string; mission_id: string; claimed_at: string };
type MissionDef = { id: string; key: string; title: string; description: string; cadence: string; activity: string; target_count: number; coin_reward: number; xp_reward: number; active: boolean };

type Owned = { user_id: string; item_key: string; purchase_price: number; purchased_at: string; expires_at: string | null; is_active: boolean };
const EMPTY_OVERVIEW: Overview = { users: 0, coins_in_circulation: 0, coins_earned: 0, coins_spent: 0, available_rewards: 0, features_unlocked: 0, total_purchases: 0, active_entitlements: 0, daily_activity: 0, weekly_activity: 0, monthly_activity: 0, posts_published: 0, reels_published: 0, coins_from_posts: 0, coins_from_reels: 0, other_coins_earned: 0, diamond_purchases: 0 };
const EMPTY_REWARD = { item_key: '', name: '', description: '', price: '200', feature_key: '', enabled: false, category_key: 'profile', icon_url: '', featured: false, available_from: '', available_until: '', max_supply: '', per_user_limit: '1', duration_days: '' };

export function RewardsAdminPanel({ db }: { db: SupabaseClient }) {
  const [overview, setOverview] = useState<Overview>(EMPTY_OVERVIEW);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [topUsers, setTopUsers] = useState<UserRow[]>([]);
  const [catalog, setCatalog] = useState<Reward[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [achievements, setAchievements] = useState<AchievementDef[]>([]);
  const [unlocks, setUnlocks] = useState<AchievementUnlock[]>([]);
  const [missionClaims, setMissionClaims] = useState<MissionClaim[]>([]);
  const [missions, setMissions] = useState<MissionDef[]>([]);
  const [search, setSearch] = useState('');
  const [owned, setOwned] = useState<Owned[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [sort, setSort] = useState('balance_desc');
  const [shown, setShown] = useState(5);
  const [page, setPage] = useState(0);
  const [selectedUser, setSelectedUser] = useState<UserRow | null>(null);
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
  const [rewardDraft, setRewardDraft] = useState(EMPTY_REWARD);
  const [editingKey, setEditingKey] = useState('');
  const [categoryDraft, setCategoryDraft] = useState({ category_key: '', name: '', description: '' });
  const [achievementDraft, setAchievementDraft] = useState({ key: '', title: '', description: '', activity: 'post', target_count: '1', coin_reward: '0', xp_reward: '0', active: true });
  const [missionDraft, setMissionDraft] = useState({ key: '', title: '', description: '', cadence: 'daily', activity: 'post', target_count: '1', coin_reward: '1', xp_reward: '5', active: true });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    const [summary, userRows, topRows, rewards, cats, tx, purchaseRows, events, achievementRows, unlockRows, claimRows, missionRows] = await Promise.all([
      db.rpc('admin_rewards_overview'),
      db.rpc('admin_rewards_ledger_users', { search_text: search.trim(), sort_key: sort, page_size: 50, page_offset: page * 50 }),
      db.rpc('admin_rewards_ledger_users', { search_text: '', sort_key: 'balance_desc', page_size: 10, page_offset: 0 }),
      db.from('reward_catalog').select('item_key,name,description,price,enabled,feature_key,category_key,icon_url,featured,available_from,available_until,max_supply,per_user_limit,duration_days').order('created_at', { ascending: false }),
      db.from('reward_categories').select('category_key,name,description,active').order('name'),
      db.from('coin_transactions').select('id,user_id,amount,reason,entry_type,content_type,content_id,created_at').order('created_at', { ascending: false }).limit(60),
      db.from('reward_purchase_history').select('id,user_id,item_key,purchase_price,purchased_at,expires_at').order('purchased_at', { ascending: false }).limit(60),
      db.from('reward_admin_audit').select('id,admin_id,action,target,details,created_at').order('created_at', { ascending: false }).limit(60),
      db.from('reward_achievements').select('key,title,description,activity,target_count,coin_reward,xp_reward,active').order('title'),
      db.from('user_reward_achievements').select('user_id,achievement_key,unlocked_at').order('unlocked_at', { ascending: false }).limit(30),
      db.from('reward_mission_claims').select('user_id,mission_id,claimed_at').order('claimed_at', { ascending: false }).limit(30),
      db.from('reward_missions').select('id,key,title,description,cadence,activity,target_count,coin_reward,xp_reward,active').order('created_at', { ascending: false }),
    ]);
    const failure = summary.error ?? userRows.error ?? topRows.error ?? rewards.error ?? cats.error ?? tx.error ?? purchaseRows.error ?? events.error ?? achievementRows.error ?? unlockRows.error ?? claimRows.error ?? missionRows.error;
    const summaryRow = summary.data as Partial<Overview> | null;
    const summaryKeys = Object.keys(EMPTY_OVERVIEW) as (keyof Overview)[];
    if (failure) setError(failure.message);
    else if (!summaryRow || summaryKeys.some(key => summaryRow[key] === null || summaryRow[key] === undefined || !Number.isFinite(Number(summaryRow[key])))) {
      setError('Rewards overview is missing ledger totals. Apply the latest rewards ledger migration.');
    } else if ([...(userRows.data ?? []), ...(topRows.data ?? [])].some(row => row.coins_from_posts === null || row.coins_from_posts === undefined || row.coins_from_reels === null || row.coins_from_reels === undefined || row.other_coins_earned === null || row.other_coins_earned === undefined)) {
      setError('Admin wallet breakdown is missing. Apply the latest rewards ledger migration.');
    }
    else {
      setOverview(summaryRow as Overview);
      setUsers((userRows.data ?? []) as UserRow[]);
      setTopUsers((topRows.data ?? []) as UserRow[]);
      setCatalog((rewards.data ?? []) as Reward[]);
      setCategories((cats.data ?? []) as Category[]);
      setTransactions((tx.data ?? []) as Transaction[]);
      setPurchases((purchaseRows.data ?? []) as Purchase[]);
      setAudit((events.data ?? []) as Audit[]);
      setAchievements((achievementRows.data ?? []) as AchievementDef[]);
      setUnlocks((unlockRows.data ?? []) as AchievementUnlock[]);
      setMissionClaims((claimRows.data ?? []) as MissionClaim[]);
      setMissions((missionRows.data ?? []) as MissionDef[]);
      const { data: ownedRows, error: ownedError } = await db.from('reward_inventory').select('user_id,item_key,purchase_price,purchased_at,expires_at,is_active').order('purchased_at', { ascending: false }).limit(200);
      if (ownedError) setMessage(`Member rewards could not load: ${ownedError.message}`);
      setOwned((ownedRows ?? []) as Owned[]);
      const ids = [...new Set([...(ownedRows ?? []), ...(tx.data ?? []), ...(purchaseRows.data ?? []), ...(unlockRows.data ?? []), ...(claimRows.data ?? [])].map(row => String(row.user_id))
        .concat((events.data ?? []).map(row => String(row.admin_id))))];
      if (ids.length) {
        const { data: people } = await db.from('profiles').select('id,name,username').in('id', ids);
        setNames(Object.fromEntries((people ?? []).map(person => [String(person.id), `${person.name} (@${person.username})`])));
      }
    }
    setLoading(false);
  }, [db, page, search, sort]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const channel = db.channel('rewards-admin-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'coin_wallets' }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'coin_transactions' }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reward_inventory' }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reward_purchase_history' }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reward_catalog' }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reward_categories' }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_reward_achievements' }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reward_mission_claims' }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reward_admin_audit' }, () => void load())
      .subscribe();
    return () => { void db.removeChannel(channel); };
  }, [db, load]);

  async function setMemberReward(row: Owned) {
    setBusy(true); setMessage('');
    const { error: toggleError } = await db.rpc('admin_set_user_reward_active', { target_user: row.user_id, item: row.item_key, active_now: !row.is_active });
    setBusy(false);
    setMessage(toggleError ? `Reward could not be updated: ${toggleError.message}` : `Reward ${row.is_active ? 'turned off' : 'turned on'} for ${names[row.user_id] ?? 'member'}.`);
    if (!toggleError) await load();
  }

  async function openUser(user: UserRow) {
    setSelectedUser(user); setDetail(null);
    const { data, error: detailError } = await db.rpc('admin_reward_user_detail', { target_user: user.user_id });
    if (detailError) setMessage(`User details could not load: ${detailError.message}`);
    else setDetail(data as Record<string, unknown>);
  }

  async function saveReward(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage('');
    const { error: saveError } = await db.rpc('admin_save_reward_full', {
      item: rewardDraft.item_key.trim(), reward_name: rewardDraft.name, reward_description: rewardDraft.description,
      reward_price: Number(rewardDraft.price), reward_feature: rewardDraft.feature_key.trim(), is_enabled: rewardDraft.enabled,
      reward_category: rewardDraft.category_key, reward_icon: rewardDraft.icon_url, is_featured: rewardDraft.featured,
      reward_from: rewardDraft.available_from ? new Date(rewardDraft.available_from).toISOString() : null,
      reward_until: rewardDraft.available_until ? new Date(rewardDraft.available_until).toISOString() : null,
      reward_max_supply: rewardDraft.max_supply ? Number(rewardDraft.max_supply) : null,
      reward_user_limit: Number(rewardDraft.per_user_limit), reward_duration_days: rewardDraft.duration_days ? Number(rewardDraft.duration_days) : null,
    });
    setBusy(false); setMessage(saveError ? `Reward save failed: ${saveError.message}` : 'Reward saved to the live catalog.');
    if (!saveError) { setRewardDraft(EMPTY_REWARD); setEditingKey(''); await load(); }
  }

  async function uploadRewardImage(file: File) {
    const itemKey = (editingKey || rewardDraft.item_key).trim();
    if (!itemKey) { setMessage('Enter the reward item key before uploading its image.'); return; }
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) { setMessage('Choose a JPG, PNG, WebP, or GIF reward image.'); return; }
    if (file.size > 10 * 1024 * 1024) { setMessage('Reward images must be 10 MB or smaller.'); return; }
    const extension = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'webp';
    const path = `rewards/${itemKey}/${crypto.randomUUID()}.${extension}`;
    setBusy(true); setMessage('Uploading reward image…');
    const { error: uploadError } = await db.storage.from('trelqo-catalog').upload(path, file, { cacheControl: '3600', upsert: false, contentType: file.type });
    setBusy(false);
    if (uploadError) { setMessage(`Reward image upload failed: ${uploadError.message}`); return; }
    const { data } = db.storage.from('trelqo-catalog').getPublicUrl(path);
    setRewardDraft(value => ({ ...value, icon_url: data.publicUrl }));
    setMessage('Reward image uploaded. Save the reward to publish it in the Store.');
  }

  async function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { error: saveError } = await db.rpc('admin_save_reward_category', { category: categoryDraft.category_key.trim(), category_name: categoryDraft.name, category_description: categoryDraft.description, is_active: true });
    setMessage(saveError ? `Category save failed: ${saveError.message}` : 'Category saved.');
    if (!saveError) { setCategoryDraft({ category_key: '', name: '', description: '' }); await load(); }
  }

  async function archiveReward(item: string) {
    if (!window.confirm(`Archive ${item}? Existing ownership and transaction history will remain.`)) return;
    const { error: archiveError } = await db.rpc('admin_archive_reward', { item });
    setMessage(archiveError ? `Archive failed: ${archiveError.message}` : 'Reward archived. Existing purchases remain recorded.');
    if (!archiveError) await load();
  }

  async function saveAchievement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { error: achievementError } = await db.rpc('admin_save_achievement', { achievement_key: achievementDraft.key.trim(), achievement_title: achievementDraft.title, achievement_description: achievementDraft.description, activity_key: achievementDraft.activity, target_count: Number(achievementDraft.target_count), coin_amount: 0, xp_amount: Number(achievementDraft.xp_reward), is_active: achievementDraft.active });
    setMessage(achievementError ? `Achievement save failed: ${achievementError.message}` : 'Achievement saved. Matching real activity will unlock it automatically.');
    if (!achievementError) { setAchievementDraft({ key: '', title: '', description: '', activity: 'post', target_count: '1', coin_reward: '0', xp_reward: '0', active: true }); await load(); }
  }

  async function removeConfig(kind: 'mission' | 'achievement' | 'category', key: string) {
    if (!window.confirm('Delete ' + key + '?')) return;
    const { data, error: failed } = await db.rpc('admin_delete_reward_config', { kind, config_key: key });
    setMessage(failed ? 'Delete failed: ' + failed.message : data === 'deleted' ? key + ' deleted.' : key + ' has history, so it was disabled instead.');
    if (!failed) await load();
  }
  async function saveMission(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { error: missionError } = await db.rpc('admin_save_mission', { mission_key: missionDraft.key.trim(), mission_title: missionDraft.title, mission_description: missionDraft.description, mission_cadence: missionDraft.cadence, mission_activity: missionDraft.activity, mission_target: Number(missionDraft.target_count), coin_amount: 0, xp_amount: Number(missionDraft.xp_reward), is_active: missionDraft.active });
    setMessage(missionError ? `Mission save failed: ${missionError.message}` : 'Mission saved.');
    if (!missionError) { setMissionDraft({ key: '', title: '', description: '', cadence: 'daily', activity: 'post', target_count: '1', coin_reward: '1', xp_reward: '5', active: true }); await load(); }
  }

  if (loading) return <section className="card"><p>Loading rewards management…</p></section>;
  return <section className="stack rewards-admin" onClickCapture={event => {
    const button = (event.target as HTMLElement).closest('button');
    if (button?.textContent !== 'Edit') return;
    const form = button.closest('section')?.querySelector('form');
    window.setTimeout(() => form?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
  }}><RewardsAnalytics db={db} />
    <header className="profile-section-heading"><div><p className="eyebrow">REWARDS MANAGEMENT</p><h2>Coin economy and store</h2><p className="muted small">Live database records. Every wallet change stays in the transaction ledger.</p></div><button type="button" className="button button-outline button-small" onClick={() => void load()}>Refresh</button></header>
    {error && <p className="status-message" role="alert">Rewards administration could not load: {error}</p>}{message && <p className="status-message" role="status">{message}</p>}
    {!error && <div className="kpi-grid">{[['Active users',overview.users],['Coins in circulation',overview.coins_in_circulation],['Lifetime coins earned',overview.coins_earned],['Coins spent',overview.coins_spent],['Posts published',overview.posts_published],['Reels published',overview.reels_published],['Coins earned from posts',overview.coins_from_posts],['Coins earned from reels',overview.coins_from_reels],['Other coin rewards',overview.other_coins_earned],['Diamond purchases',overview.diamond_purchases],['Available rewards',overview.available_rewards],['Features unlocked',overview.features_unlocked],['Total purchases',overview.total_purchases],['Active entitlements',overview.active_entitlements],['Daily coin activity',overview.daily_activity],['Weekly coin activity',overview.weekly_activity],['Monthly coin activity',overview.monthly_activity]].map(([label,value]) => <article className="kpi-card" key={String(label)}><span>{label}</span><strong>{Number(value).toLocaleString()}</strong></article>)}</div>}
    <section className="card table-wrap"><h3>Live top coin holders · ledger balance</h3><table className="data-table"><thead><tr><th>Rank</th><th>User</th><th>Available</th><th>Earned</th><th>Spent</th><th>Posts</th><th>Post coins</th><th>Reels</th><th>Reel coins</th><th>Other earned</th></tr></thead><tbody>{topUsers.map((user,index) => <tr key={`top:${user.user_id}`}><td>#{index+1}</td><td>@{user.username} · {user.display_name}</td><td>{Number(user.balance).toLocaleString()}</td><td>{Number(user.total_earned).toLocaleString()}</td><td>{Number(user.total_spent).toLocaleString()}</td><td>{Number(user.total_posts).toLocaleString()}</td><td>{Number(user.coins_from_posts).toLocaleString()}</td><td>{Number(user.total_reels).toLocaleString()}</td><td>{Number(user.coins_from_reels).toLocaleString()}</td><td>{Number(user.other_coins_earned).toLocaleString()}</td></tr>)}</tbody></table></section>

    <section className="card table-wrap"><h3>Read-only wallet reconciliation</h3><p className="muted small">Current is the existing wallet cache. Correct balance applies the 5-coin publication rule and other ledger entries. Difference is not applied automatically.</p><table className="data-table"><thead><tr><th>User</th><th>Current cache</th><th>Live ledger</th><th>Correct rule balance</th><th>Difference</th><th>Earned</th><th>Spent</th><th>Posts</th><th>Post coins</th><th>Reels</th><th>Reel coins</th><th>Other earned</th></tr></thead><tbody>{users.map(user => <tr key={`reconcile:${user.user_id}`}><td>@{user.username} · {user.display_name}</td><td>{Number(user.cached_balance).toLocaleString()}</td><td>{Number(user.balance).toLocaleString()}</td><td>{Number(user.correct_balance).toLocaleString()}</td><td>{Number(user.difference).toLocaleString()}</td><td>{Number(user.total_earned).toLocaleString()}</td><td>{Number(user.total_spent).toLocaleString()}</td><td>{Number(user.total_posts).toLocaleString()}</td><td>{Number(user.coins_from_posts).toLocaleString()}</td><td>{Number(user.total_reels).toLocaleString()}</td><td>{Number(user.coins_from_reels).toLocaleString()}</td><td>{Number(user.other_coins_earned).toLocaleString()}</td></tr>)}</tbody></table>{!users.length && <p className="muted">No users match this search.</p>}<div className="row end"><button type="button" className="button button-outline button-small" disabled={page===0} onClick={() => setPage(value => value-1)}>Previous</button><span className="muted small">Page {page+1}</span><button type="button" className="button button-outline button-small" disabled={users.length<50} onClick={() => setPage(value => value+1)}>Next</button></div></section>

    <section className="card stack"><h3>User coin management</h3><div className="rewards-admin-toolbar"><FormInput aria-label="Search reward users" placeholder="Search name, username or email" value={search} onChange={event => { setPage(0); setSearch(event.target.value); }}/><FormSelect aria-label="Sort reward users" value={sort} onChange={event => { setPage(0); setSort(event.target.value); }}><option value="balance_desc">Most coins</option><option value="balance_asc">Fewest coins</option><option value="earned_desc">Most earned</option><option value="recent">Newest accounts</option></FormSelect></div><div className="table-wrap"><table className="data-table"><thead><tr><th>User</th><th>Email</th><th>Balance</th><th>Earned</th><th>Spent</th><th>Achievements</th><th>Features</th><th>Joined</th></tr></thead><tbody>{users.slice(0, shown).map(user => <tr key={user.user_id} onClick={() => void openUser(user)} style={{ cursor: 'pointer' }}><td><span className="row"><StoredAvatar db={db} src={user.avatar_url} name={user.display_name}/><span><strong>{user.display_name}</strong><small className="muted">@{user.username}</small></span></span></td><td>{user.email}</td><td>{Number(user.balance).toLocaleString()}</td><td>{Number(user.total_earned).toLocaleString()}</td><td>{Number(user.total_spent).toLocaleString()}</td><td>{Number(user.achievement_count)}</td><td>{Number(user.feature_count)}</td><td>{new Date(user.created_at).toLocaleDateString()}</td></tr>)}</tbody></table>{users.length > shown && <button type="button" className="button button-outline button-small" onClick={() => setShown(n => n + 5)}>More</button>}{!users.length && <p className="muted">No users match this search.</p>}</div><div className="row end"><button type="button" className="button button-outline button-small" disabled={page===0} onClick={() => setPage(value => value-1)}>Previous</button><span className="muted small">Page {page+1}</span><button type="button" className="button button-outline button-small" disabled={users.length<50} onClick={() => setPage(value => value+1)}>Next</button></div></section>


    <section className="card stack"><div className="profile-section-heading"><div><h3>Reward catalog</h3><p className="muted small">Changes appear in the user Store immediately through Supabase Realtime.</p></div></div><AppForm className="rewards-admin-form-grid" onSubmit={event => void saveReward(event)}><label className="field-label">Item key<FormInput value={rewardDraft.item_key} onChange={event => setRewardDraft(value => ({ ...value, item_key: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') }))} minLength={3} maxLength={64} required disabled={Boolean(editingKey)}/></label><label className="field-label">Reward name<FormInput value={rewardDraft.name} onChange={event => setRewardDraft(value => ({ ...value, name: event.target.value }))} maxLength={100} required/></label><label className="field-label span-all">Description<FormTextarea value={rewardDraft.description} onChange={event => setRewardDraft(value => ({ ...value, description: event.target.value }))} rows={2}/></label><label className="field-label">Feature key<FormInput value={rewardDraft.feature_key} onChange={event => setRewardDraft(value => ({ ...value, feature_key: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') }))} required/></label><label className="field-label">Category<FormSelect value={rewardDraft.category_key} onChange={event => setRewardDraft(value => ({ ...value, category_key: event.target.value }))}>{categories.filter(item => item.active).map(item => <option key={item.category_key} value={item.category_key}>{item.name}</option>)}</FormSelect></label><label className="field-label">Coin price<FormInput type="number" min="1" value={rewardDraft.price} onChange={event => setRewardDraft(value => ({ ...value, price: event.target.value }))} required/></label><label className="field-label">Image URL<FormInput type="url" value={rewardDraft.icon_url} onChange={event => setRewardDraft(value => ({ ...value, icon_url: event.target.value }))} placeholder="https://…"/></label><label className="field-label">Upload feature image<FormInput type="file" accept="image/jpeg,image/png,image/webp,image/gif" disabled={busy} onChange={event => { const file = event.currentTarget.files?.[0]; if (file) void uploadRewardImage(file); event.currentTarget.value = ''; }}/></label><label className="field-label">Maximum supply<FormInput type="number" min="1" value={rewardDraft.max_supply} onChange={event => setRewardDraft(value => ({ ...value, max_supply: event.target.value }))} placeholder="Unlimited"/></label><label className="field-label">Per-user purchase limit<FormInput type="number" min="1" value={rewardDraft.per_user_limit} onChange={event => setRewardDraft(value => ({ ...value, per_user_limit: event.target.value }))} required/></label><label className="field-label">Duration in days<FormInput type="number" min="1" value={rewardDraft.duration_days} onChange={event => setRewardDraft(value => ({ ...value, duration_days: event.target.value }))} placeholder="Permanent"/></label><label className="field-label">Available from<FormInput type="datetime-local" value={rewardDraft.available_from} onChange={event => setRewardDraft(value => ({ ...value, available_from: event.target.value }))}/></label><label className="field-label">Available until<FormInput type="datetime-local" value={rewardDraft.available_until} onChange={event => setRewardDraft(value => ({ ...value, available_until: event.target.value }))}/></label><label className="field-label"><span>Featured</span><FormInput type="checkbox" checked={rewardDraft.featured} onChange={event => setRewardDraft(value => ({ ...value, featured: event.target.checked }))}/></label><label className="field-label"><span>Enabled for new purchases</span><FormInput type="checkbox" checked={rewardDraft.enabled} onChange={event => setRewardDraft(value => ({ ...value, enabled: event.target.checked }))}/></label><div className="row span-all"><button className="button" disabled={busy}>{busy ? 'Saving…' : editingKey ? 'Save reward' : 'Create reward'}</button>{editingKey && <button type="button" className="button button-outline" onClick={() => { setEditingKey(''); setRewardDraft(EMPTY_REWARD); }}>Cancel edit</button>}</div></AppForm><div className="table-wrap"><table className="data-table"><thead><tr><th>Reward</th><th>Category</th><th>Feature</th><th>Price</th><th>Availability</th><th>Actions</th></tr></thead><tbody>{catalog.map(item => <tr key={item.item_key}><td><strong>{item.name}</strong><small className="muted">{item.item_key}</small></td><td>{categories.find(cat => cat.category_key===item.category_key)?.name ?? item.category_key}</td><td>{item.feature_key}</td><td>{item.price}</td><td>{item.enabled ? 'Enabled' : 'Disabled'}{item.duration_days ? ` · ${item.duration_days} days` : ' · permanent'}</td><td><div className="row"><button type="button" className="button button-outline button-small" onClick={() => { setEditingKey(item.item_key); setRewardDraft({ item_key: item.item_key,name:item.name,description:item.description,price:String(item.price),feature_key:item.feature_key,enabled:item.enabled,category_key:item.category_key,icon_url:item.icon_url??'',featured:item.featured,available_from:item.available_from?new Date(item.available_from).toISOString().slice(0,16):'',available_until:item.available_until?new Date(item.available_until).toISOString().slice(0,16):'',max_supply:item.max_supply===null?'':String(item.max_supply),per_user_limit:String(item.per_user_limit),duration_days:item.duration_days===null?'':String(item.duration_days) }); }}>Edit</button><button type="button" className="button button-outline button-small danger" onClick={() => void archiveReward(item.item_key)}>Archive</button></div></td></tr>)}</tbody></table></div></section>

    <section className="card stack"><h3>Reward categories</h3><AppForm className="rewards-admin-toolbar" onSubmit={event => void saveCategory(event)}><FormInput aria-label="Category key" placeholder="category_key" value={categoryDraft.category_key} onChange={event => setCategoryDraft(value => ({ ...value, category_key: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') }))} required/><FormInput aria-label="Category name" placeholder="Category name" value={categoryDraft.name} onChange={event => setCategoryDraft(value => ({ ...value, name: event.target.value }))} required/><FormInput aria-label="Category description" placeholder="Description" value={categoryDraft.description} onChange={event => setCategoryDraft(value => ({ ...value, description: event.target.value }))}/><button className="button">Add or update category</button></AppForm><div className="preference-chips">{categories.map(item => <span className="preference-chip" key={item.category_key}>{item.name} · {item.active ? 'Active' : 'Inactive'} <button type="button" className="button button-outline button-small" onClick={() => setCategoryDraft({ category_key: item.category_key, name: item.name, description: item.description ?? '' })}>Edit</button><button type="button" className="button button-outline button-small" onClick={() => void removeConfig('category', item.category_key)}>Delete</button></span>)}</div></section>

    <section className="card stack"><h3>Achievements</h3><AppForm className="rewards-admin-form-grid" onSubmit={event => void saveAchievement(event)}><label className="field-label">Achievement key<FormInput value={achievementDraft.key} onChange={event => setAchievementDraft(value => ({ ...value, key: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') }))} required/></label><label className="field-label">Title<FormInput value={achievementDraft.title} onChange={event => setAchievementDraft(value => ({ ...value, title: event.target.value }))} required/></label><label className="field-label span-all">Description<FormInput value={achievementDraft.description} onChange={event => setAchievementDraft(value => ({ ...value, description: event.target.value }))}/></label><label className="field-label">Real activity<FormSelect value={achievementDraft.activity} onChange={event => setAchievementDraft(value => ({ ...value, activity: event.target.value }))}><option value="post">Posts</option><option value="reel">Reels</option><option value="comment">Comments</option><option value="follower">Followers</option><option value="like">Likes received</option><option value="streak">Streak days</option></FormSelect></label><label className="field-label">Target count<FormInput type="number" min="1" value={achievementDraft.target_count} onChange={event => setAchievementDraft(value => ({ ...value, target_count: event.target.value }))}/></label><label className="field-label">Coin reward<FormInput type="number" min="0" value={achievementDraft.coin_reward} onChange={event => setAchievementDraft(value => ({ ...value, coin_reward: event.target.value }))}/></label><label className="field-label">XP reward<FormInput type="number" min="0" value={achievementDraft.xp_reward} onChange={event => setAchievementDraft(value => ({ ...value, xp_reward: event.target.value }))}/></label><label className="field-label"><span>Active</span><FormInput type="checkbox" checked={achievementDraft.active} onChange={event => setAchievementDraft(value => ({ ...value, active: event.target.checked }))}/></label><div className="span-all"><button className="button">Save achievement</button></div></AppForm><div className="table-wrap"><table className="data-table"><thead><tr><th>Achievement</th><th>Condition</th><th>Reward</th><th>Status</th><th/></tr></thead><tbody>{achievements.map(item => <tr key={item.key}><td><strong>{item.title}</strong><small className="muted">{item.key}</small></td><td>{item.target_count} {item.activity}</td><td>{item.coin_reward} coins · {item.xp_reward} XP</td><td>{item.active?'Active':'Inactive'}</td><td><button type="button" className="button button-outline button-small" onClick={() => setAchievementDraft({key:item.key,title:item.title,description:item.description,activity:item.activity,target_count:String(item.target_count),coin_reward:String(item.coin_reward),xp_reward:String(item.xp_reward),active:item.active})}>Edit</button><button type="button" className="button button-outline button-small" onClick={() => void removeConfig('achievement', item.key)}>Delete</button></td></tr>)}</tbody></table></div></section>

    <section className="card stack"><h3>Missions and challenges</h3><AppForm className="rewards-admin-form-grid" onSubmit={event => void saveMission(event)}><label className="field-label">Mission key<FormInput value={missionDraft.key} onChange={event => setMissionDraft(value => ({ ...value, key: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') }))} required/></label><label className="field-label">Title<FormInput value={missionDraft.title} onChange={event => setMissionDraft(value => ({ ...value, title: event.target.value }))} required/></label><label className="field-label span-all">Description<FormInput value={missionDraft.description} onChange={event => setMissionDraft(value => ({ ...value, description: event.target.value }))}/></label><label className="field-label">Cadence<FormSelect value={missionDraft.cadence} onChange={event => setMissionDraft(value => ({ ...value, cadence: event.target.value }))}><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="special">Special</option></FormSelect></label><label className="field-label">Real activity<FormSelect value={missionDraft.activity} onChange={event => setMissionDraft(value => ({ ...value, activity: event.target.value }))}><option value="post">Posts</option><option value="comment">Comments</option></FormSelect></label><label className="field-label">Target count<FormInput type="number" min="1" value={missionDraft.target_count} onChange={event => setMissionDraft(value => ({ ...value, target_count: event.target.value }))}/></label><label className="field-label">Coin reward<FormInput type="number" min="0" value={missionDraft.coin_reward} onChange={event => setMissionDraft(value => ({ ...value, coin_reward: event.target.value }))}/></label><label className="field-label">XP reward<FormInput type="number" min="0" value={missionDraft.xp_reward} onChange={event => setMissionDraft(value => ({ ...value, xp_reward: event.target.value }))}/></label><label className="field-label"><span>Active</span><FormInput type="checkbox" checked={missionDraft.active} onChange={event => setMissionDraft(value => ({ ...value, active: event.target.checked }))}/></label><div className="span-all"><button className="button">Save mission</button></div></AppForm><div className="table-wrap"><table className="data-table"><thead><tr><th>Mission</th><th>Cadence</th><th>Condition</th><th>Reward</th><th>Status</th></tr></thead><tbody>{missions.map(item=><tr key={item.id}><td><strong>{item.title}</strong><small className="muted">{item.key}</small></td><td>{item.cadence}</td><td>{item.target_count} {item.activity}</td><td>{item.coin_reward} coins · {item.xp_reward} XP</td><td>{item.active?'Active':'Inactive'}</td><td><button type="button" className="button button-outline button-small" onClick={() => setMissionDraft({ key: item.key, title: item.title, description: item.description, cadence: item.cadence, activity: item.activity, target_count: String(item.target_count), coin_reward: String(item.coin_reward), xp_reward: String(item.xp_reward), active: item.active })}>Edit</button><button type="button" className="button button-outline button-small" onClick={() => void removeConfig('mission', item.key)}>Delete</button></td></tr>)}</tbody></table></div></section>

    <section className="card table-wrap"><h3>Member rewards · live</h3><p className="muted small">Latest 200 owned rewards. Turning one off hides it from that member&apos;s profile.</p><table className="data-table"><thead><tr><th>Member</th><th>Reward</th><th>Coins</th><th>Bought</th><th>Status</th><th>Action</th></tr></thead><tbody>{owned.map(row => { const expired = Boolean(row.expires_at && new Date(row.expires_at).getTime() <= Date.now()); return <tr key={`${row.user_id}:${row.item_key}`}><td>{names[row.user_id] ?? row.user_id}</td><td>{catalog.find(reward => reward.item_key === row.item_key)?.name ?? row.item_key}</td><td>{Number(row.purchase_price).toLocaleString()}</td><td>{new Date(row.purchased_at).toLocaleDateString()}</td><td>{expired ? 'Expired' : row.is_active ? 'Active' : 'Off'}</td><td><button type="button" className="button button-outline button-small" disabled={busy || expired} onClick={() => void setMemberReward(row)}>{row.is_active ? 'Turn off' : 'Turn on'}</button></td></tr>; })}</tbody></table>{!owned.length && <p className="muted">No member owns a reward yet.</p>}</section>

    <section className="card table-wrap"><h3>Recent feature unlocks</h3><table className="data-table"><thead><tr><th>When</th><th>User</th><th>Feature</th><th>Coins spent</th><th>Status</th></tr></thead><tbody>{purchases.map(item => <tr key={item.id}><td>{new Date(item.purchased_at).toLocaleString()}</td><td>{names[item.user_id] ?? item.user_id}</td><td>{catalog.find(reward => reward.item_key === item.item_key)?.name ?? item.item_key}{item.item_key === 'diamond_verified' ? ' · Diamond purchase' : ''}</td><td>{Number(item.purchase_price).toLocaleString()}</td><td>{item.expires_at && new Date(item.expires_at).getTime() <= Date.now() ? 'Expired' : item.expires_at ? `Until ${new Date(item.expires_at).toLocaleDateString()}` : 'Permanent'}</td></tr>)}</tbody></table>{!purchases.length && <p className="muted">No feature unlocks have been recorded.</p>}</section>

    <section className="card table-wrap"><h3>Live coin and admin activity</h3><table className="data-table"><thead><tr><th>When</th><th>User / admin</th><th>Action</th><th>Details</th></tr></thead><tbody>{transactions.slice(0,30).map(item => <tr key={`tx:${item.id}`}><td>{new Date(item.created_at).toLocaleString()}</td><td>{names[item.user_id] ?? item.user_id}</td><td>{item.amount>0?'Coins earned':'Coins spent'}</td><td>{item.reason} | {item.entry_type}{item.content_id ? ` ? ${item.content_type}: ${item.content_id}` : ''} | {item.amount>0?'+':''}{item.amount}</td></tr>)}{unlocks.map(item => <tr key={`unlock:${item.user_id}:${item.achievement_key}`}><td>{new Date(item.unlocked_at).toLocaleString()}</td><td>{names[item.user_id] ?? item.user_id}</td><td>Achievement completed</td><td>{achievements.find(def=>def.key===item.achievement_key)?.title??item.achievement_key}</td></tr>)}{missionClaims.map(item => <tr key={`claim:${item.user_id}:${item.mission_id}:${item.claimed_at}`}><td>{new Date(item.claimed_at).toLocaleString()}</td><td>{names[item.user_id] ?? item.user_id}</td><td>Mission completed</td><td>{item.mission_id}</td></tr>)}{audit.slice(0,30).map(item => <tr key={`audit:${item.id}`}><td>{new Date(item.created_at).toLocaleString()}</td><td>{names[item.admin_id] ?? item.admin_id}</td><td>{item.action}</td><td>{item.target} · {JSON.stringify(item.details)}</td></tr>)}</tbody></table>{!transactions.length&&!audit.length&&!unlocks.length&&!missionClaims.length&&<p className="muted">No rewards activity recorded.</p>}</section>

    {selectedUser && <div className="modal-backdrop" role="presentation" onMouseDown={event => { if(event.target===event.currentTarget){setSelectedUser(null);setDetail(null);}}}><section className="modal-card stack" role="dialog" aria-modal="true" aria-labelledby="reward-user-detail-title"><div className="row"><div className="grow"><p className="eyebrow">USER WALLET</p><h3 id="reward-user-detail-title">{selectedUser.display_name} · @{selectedUser.username}</h3><p className="muted small">{selectedUser.email} · {selectedUser.user_id}</p></div><button type="button" className="icon-button" aria-label="Close" onClick={() => {setSelectedUser(null);setDetail(null);}}>×</button></div>{detail ? <pre className="admin-json-detail">{JSON.stringify(detail,null,2)}</pre> : <p className="muted">Loading wallet, transactions, achievements and features…</p>}</section></div>}
  </section>;
}
