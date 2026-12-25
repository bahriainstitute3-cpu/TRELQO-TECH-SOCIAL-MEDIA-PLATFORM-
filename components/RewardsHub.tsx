'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type WalletSummary = { balance: number; total_earned: number; total_spent: number; earned_today: number; earned_week: number; earned_month: number; total_posts: number; total_reels: number; coins_from_posts: number; coins_from_reels: number; other_coins_earned: number };
type Tx = { id: string; amount: number; reason: string; created_at: string; reference_key?: string | null; entry_type: string; content_type: 'post' | 'reel' | null; content_id: string | null };
type CatalogReward = { item_key: string; name: string; description: string; price: number; enabled: boolean; category_key: string; icon_url: string | null; featured: boolean; available_from: string | null; available_until: string | null; max_supply: number | null; per_user_limit: number; duration_days: number | null; feature_key: string };
type OwnedReward = { item_key: string; purchased_at: string; purchase_price: number; is_active: boolean; expires_at: string | null };
type Mission = { id: string; title: string; description: string; cadence: string; target_count: number; coin_reward: number; xp_reward: number; progress: number; claimed: boolean };
type Achievement = { key: string; title: string; description: string; activity: string; target_count: number; coin_reward: number; xp_reward: number; unlocked: boolean; unlocked_at: string | null };
type RankRow = { user_id: string; username: string; display_name: string; balance: number; total_earned: number; feature_count: number; achievement_count: number; rank: number };
type Category = { category_key: string; name: string; description: string };

const EMPTY_WALLET: WalletSummary = { balance: 0, total_earned: 0, total_spent: 0, earned_today: 0, earned_week: 0, earned_month: 0, total_posts: 0, total_reels: 0, coins_from_posts: 0, coins_from_reels: 0, other_coins_earned: 0 };
const CATEGORY_ORDER = ['starter', 'profile', 'social', 'creator', 'ai', 'marketplace', 'messaging', 'premium', 'exclusive', 'diamond'];

function normalizeWalletSummary(payload: unknown): WalletSummary {
  let value = payload;
  if (Array.isArray(value)) value = value[0];
  if (!value || typeof value !== 'object') throw new Error('Wallet summary returned no data. Apply the latest rewards ledger migration.');
  const row = value as Record<string, unknown>;
  const nested = row.get_my_reward_wallet_summary ?? row.data;
  const source = nested && typeof nested === 'object' ? nested as Record<string, unknown> : row;
  const number = (key: keyof WalletSummary) => {
    if (!(key in source) || source[key] === null || source[key] === undefined) {
      throw new Error(`Wallet summary is missing “${key}”. Apply the latest rewards ledger migration.`);
    }
    const parsed = Number(source[key]);
    if (!Number.isFinite(parsed)) throw new Error(`Wallet summary returned an invalid “${key}” value.`);
    return parsed;
  };
  const result = {
    balance: number('balance'), total_earned: number('total_earned'), total_spent: number('total_spent'),
    earned_today: number('earned_today'), earned_week: number('earned_week'), earned_month: number('earned_month'),
    total_posts: number('total_posts'), total_reels: number('total_reels'),
    coins_from_posts: number('coins_from_posts'), coins_from_reels: number('coins_from_reels'),
    other_coins_earned: number('other_coins_earned'),
  };
  if (result.total_earned !== result.coins_from_posts + result.coins_from_reels + result.other_coins_earned) {
    throw new Error('Wallet ledger totals do not reconcile. Refresh after applying the latest rewards ledger migration.');
  }
  return result;
}

export function RewardsHub({ db, userId }: { db: SupabaseClient; userId: string }) {
  const [wallet, setWallet] = useState<WalletSummary>(EMPTY_WALLET);
  const [transactions, setTransactions] = useState<Tx[]>([]);
  const [owned, setOwned] = useState<OwnedReward[]>([]);
  const [catalog, setCatalog] = useState<CatalogReward[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [tab, setTab] = useState<'overview' | 'missions' | 'leaderboard' | 'store' | 'wallet' | 'transactions' | 'progress' | 'referrals' | 'achievements' | 'features'>('store');
  const [category, setCategory] = useState('all');
  const [actionMessage, setActionMessage] = useState('');
  const [missions, setMissions] = useState<Mission[]>([]);
  const [achievements, setAchievements] = useState<Achievement[]>([]);
  const [xp, setXp] = useState(0);
  const [rankings, setRankings] = useState<RankRow[]>([]);
  const [referralCode, setReferralCode] = useState('');
  const [referralInput, setReferralInput] = useState('');
  const [streak, setStreak] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyItem, setBusyItem] = useState('');
  const [confirmReward, setConfirmReward] = useState<CatalogReward | null>(null);
  const [purchaseRequestId, setPurchaseRequestId] = useState('');

  const loadLeaderboard = useCallback(async () => {
    const { data, error: leaderboardError } = await db.rpc('get_reward_balance_leaderboard', { page_size: 50, page_offset: 0 });
    if (!leaderboardError) setRankings((data ?? []) as RankRow[]);
  }, [db]);

  const load = useCallback(async () => {
    setError('');
    const [summary, tx, inventory, items, cats, center, referral] = await Promise.all([
      db.rpc('get_my_reward_wallet_summary'),
      db.from('coin_transactions').select('id,amount,reason,reference_key,entry_type,content_type,content_id,created_at').eq('user_id', userId).order('created_at', { ascending: false }),
      db.from('reward_inventory').select('item_key,purchased_at,purchase_price,is_active,expires_at').eq('user_id', userId).order('purchased_at', { ascending: false }),
      db.from('reward_catalog').select('item_key,name,description,price,enabled,category_key,icon_url,featured,available_from,available_until,max_supply,per_user_limit,duration_days,feature_key').eq('enabled', true).is('archived_at', null).order('featured', { ascending: false }).order('price'),
      db.from('reward_categories').select('category_key,name,description').eq('active', true).order('name'),
      db.rpc('get_my_reward_center'),
      db.rpc('ensure_my_referral_code'),
    ]);
    const failure = summary.error ?? tx.error ?? inventory.error ?? items.error ?? cats.error ?? center.error ?? referral.error;
    if (failure) setError(failure.message);
    else try {
      setWallet(normalizeWalletSummary(summary.data));
      setTransactions((tx.data ?? []) as Tx[]);
      setOwned((inventory.data ?? []) as OwnedReward[]);
      setCatalog((items.data ?? []) as CatalogReward[]);
      setCategories([...(cats.data ?? []) as Category[]].sort((a, b) => CATEGORY_ORDER.indexOf(a.category_key) - CATEGORY_ORDER.indexOf(b.category_key)));
      const result = center.data as { missions?: Mission[]; achievements?: Achievement[]; progress?: { xp?: number; streak_days?: number } } | null;
      setMissions(result?.missions ?? []);
      setAchievements(result?.achievements ?? []);
      setXp(Number(result?.progress?.xp ?? 0));
      setStreak(Number(result?.progress?.streak_days ?? 0));
      setReferralCode(String(referral.data ?? ''));
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Wallet summary is invalid.');
    }
    setLoading(false);
    void loadLeaderboard();
  }, [db, userId, loadLeaderboard]);

  const visibleCatalog = useMemo(() => {
    const rows = category === 'all' ? catalog : catalog.filter(item => item.category_key === category);
    return [...rows.filter(item => item.feature_key !== 'diamond_verified'), ...rows.filter(item => item.feature_key === 'diamond_verified')];
  }, [catalog, category]);
  const ownedKeys = useMemo(() => new Set(owned.map(item => item.item_key)), [owned]);

  async function purchase(reward: CatalogReward, requestId: string) {
    setBusyItem(reward.item_key); setActionMessage('');
    const { error: purchaseError } = await db.rpc('purchase_reward', { item: reward.item_key, request_id: requestId });
    setBusyItem('');
    if (purchaseError) {
      const shortfall = Math.max(0, reward.price - wallet.balance);
      const exactShortfall = purchaseError.message.match(/you need (\d+) more coins/i)?.[1];
      setActionMessage(/not enough coins/i.test(purchaseError.message) ? `You need ${Number(exactShortfall ?? shortfall).toLocaleString()} more coins to unlock ${reward.name}.` : `Purchase failed: ${purchaseError.message}`);
    } else { setConfirmReward(null); setPurchaseRequestId(''); setActionMessage(`Congratulations! ${reward.name} has been unlocked.`); await load(); }
  }

  async function toggleFeature(item: OwnedReward) {
    setBusyItem(item.item_key); setActionMessage('');
    const { error: toggleError } = await db.rpc('set_reward_feature_active', { item: item.item_key, active_now: !item.is_active });
    setBusyItem('');
    if (toggleError) setActionMessage(`Feature could not be updated: ${toggleError.message}`);
    else { setActionMessage(`${item.item_key.replace(/_/g, ' ')} ${item.is_active ? 'deactivated' : 'activated'}.`); await load(); }
  }

  async function claimMission(mission: Mission) {
    setBusyItem(mission.id); setActionMessage('');
    const { error: claimError } = await db.rpc('claim_reward_mission', { target_mission: mission.id });
    setBusyItem('');
    if (claimError) setActionMessage(`Mission claim failed: ${claimError.message}`);
    else { setActionMessage(`Mission completed. ${mission.coin_reward} coins and ${mission.xp_reward} XP awarded.`); await load(); }
  }

  async function applyReferral() {
    const { data, error: referralError } = await db.rpc('apply_reward_referral', { code: referralInput });
    setActionMessage(referralError ? `Referral could not be applied: ${referralError.message}` : data === true ? 'Referral linked. Your inviter received 10 coins.' : 'Referral was linked, but the 10 coin payout was not confirmed. Apply migration 066_referral_invite_coin_reward.sql.');
    if (!referralError) setReferralInput('');
  }

  async function copyReferralCode() {
    if (!referralCode) return;
    try {
      await navigator.clipboard.writeText(referralCode);
      setActionMessage('Referral code copied. Share it with a friend for 10 coins when they apply it.');
    } catch {
      setActionMessage('Could not copy the referral code. Select and copy it to share with a friend.');
    }
  }

  async function claimStreak() {
    const { data, error: streakError } = await db.rpc('claim_daily_reward_streak');
    if (streakError) setActionMessage(`Streak claim failed: ${streakError.message}`);
    else { const result = data as { coins?: number } | null; setActionMessage(`Daily streak claimed: ${result?.coins ?? 0} coins.`); await load(); }
  }

  useEffect(() => {
    void load();
    const channel = db.channel(`rewards-wallet:${userId}`)
      .on('broadcast', { event: 'wallet_updated' }, () => void loadLeaderboard())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'coin_wallets', filter: `user_id=eq.${userId}` }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'coin_transactions', filter: `user_id=eq.${userId}` }, () => {
        // The database ledger owns the balance; realtime only triggers a refetch.
        void load();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reward_inventory', filter: `user_id=eq.${userId}` }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_feature_entitlements', filter: `user_id=eq.${userId}` }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reward_catalog' }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reward_categories' }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_reward_achievements', filter: `user_id=eq.${userId}` }, () => void load())
      .subscribe();
    return () => { void db.removeChannel(channel); };
  }, [db, userId, load, loadLeaderboard]);

  if (loading) return <section className="card"><p>Loading Rewards Hub…</p></section>;
  return <section className="stack rewards-hub">
    <header className="profile-section-heading"><div><p className="eyebrow">TRELQO REWARDS</p><h2>Rewards Hub</h2><p className="muted">Your real coin wallet, store, missions and unlocked features.</p></div><button type="button" className="button button-outline button-small" onClick={() => void load()}>Refresh</button></header>
    {error && <p className="status-message" role="alert">Rewards data could not load: {error}</p>}
    {!error && <>
      <div className="rewards-wallet-banner"><div><span>Available wallet balance</span><strong>{wallet.balance.toLocaleString()} <small>coins</small></strong></div><div><span>Total coins earned · ledger</span><strong>{wallet.total_earned.toLocaleString()} <small>coins</small></strong></div><div><span>Coins earned from posts</span><strong>{wallet.coins_from_posts.toLocaleString()} <small>coins</small></strong></div><div><span>Coins earned from reels</span><strong>{wallet.coins_from_reels.toLocaleString()} <small>coins</small></strong></div><div><span>Other coin rewards</span><strong>{wallet.other_coins_earned.toLocaleString()} <small>coins</small></strong></div><div><span>Total coins spent</span><strong>{wallet.total_spent.toLocaleString()} <small>coins</small></strong></div><div><span>Total posts published</span><strong>{wallet.total_posts.toLocaleString()}</strong></div><div><span>Total reels published</span><strong>{wallet.total_reels.toLocaleString()}</strong></div></div>
      <p className="rewards-ledger-note">Publication earnings use the transaction ledger: {wallet.total_posts} posts × 5 = {wallet.total_posts * 5} coins; {wallet.total_reels} reels × 5 = {wallet.total_reels * 5} coins. Other coin rewards remain part of total earned.</p>
      <section className="rewards-earning-guide" aria-labelledby="rewards-earning-title">
        <header className="rewards-earning-heading"><div><p className="eyebrow">YOUR WALLET, EXPLAINED</p><h3 id="rewards-earning-title">How to earn coins</h3><p className="muted small">Share something new and your reward is added to your wallet automatically.</p></div><span className="rewards-earning-mark" aria-hidden="true">✦</span></header>
        <div className="rewards-earning-grid">
          <article className="rewards-earning-card"><span className="rewards-earning-icon" aria-hidden="true">✎</span><div><h4>Publish a post</h4><p className="muted small">Earn <strong>+5 coins</strong> when your post is successfully published.</p></div><strong className="rewards-earning-value">+5</strong></article>
          <article className="rewards-earning-card"><span className="rewards-earning-icon" aria-hidden="true">▻</span><div><h4>Publish a reel</h4><p className="muted small">Earn <strong>+5 coins</strong> when your reel is successfully published.</p></div><strong className="rewards-earning-value">+5</strong></article>
          <article className="rewards-earning-card"><span className="rewards-earning-icon" aria-hidden="true">♧</span><div><h4>Invite a friend</h4><p className="muted small">Earn <strong>+10 coins</strong> when they apply your referral code. Up to 10 rewarded invites each month.</p></div><strong className="rewards-earning-value">+10</strong></article>
        </div>
        <div className="rewards-earning-tip"><strong>Good to know</strong><span>Each published post or reel can earn once. Editing it won’t add another reward. Deleting rewarded content records a −5 coin reversal. Each invited account can apply one referral code.</span></div>
      </section>
      <nav className="admin-tabs rewards-tabs" aria-label="Rewards Hub">{(['overview','missions','leaderboard','store','wallet','transactions','features','progress','referrals','achievements'] as const).map(key => <button type="button" className={tab === key ? 'active' : ''} key={key} onClick={() => setTab(key)}>{key === 'features' ? 'My Rewards' : key === 'wallet' ? 'Coin Wallet' : key[0].toUpperCase() + key.slice(1)}</button>)}</nav>
      {actionMessage && <p className="status-message" role="status">{actionMessage}</p>}
      {(tab === 'overview' || tab === 'wallet' || tab === 'progress') && <div className="kpi-grid"><article className="kpi-card"><span>Available coins</span><strong>{wallet.balance.toLocaleString()}</strong></article><article className="kpi-card"><span>Earned today</span><strong>{wallet.earned_today.toLocaleString()}</strong></article><article className="kpi-card"><span>Earned this week</span><strong>{wallet.earned_week.toLocaleString()}</strong></article><article className="kpi-card"><span>Earned this month</span><strong>{wallet.earned_month.toLocaleString()}</strong></article></div>}
      {tab === 'missions' && <div className="card stack"><h3>Daily and weekly missions</h3>{missions.length ? missions.map(mission => <article className="row rewards-list-row" key={mission.id}><div className="grow"><strong>{mission.title}</strong><p className="muted small">{mission.description} · {mission.cadence} · {mission.progress}/{mission.target_count} · {mission.coin_reward} coins · {mission.xp_reward} XP</p><progress max={mission.target_count} value={Math.min(mission.progress, mission.target_count)}/></div><button type="button" className="button button-small" disabled={busyItem === mission.id || mission.claimed || mission.progress < mission.target_count} onClick={() => void claimMission(mission)}>{mission.claimed ? 'Claimed' : busyItem === mission.id ? 'Claiming…' : 'Claim'}</button></article>) : <p className="muted">No active missions are configured yet.</p>}</div>}
      {tab === 'progress' && <div className="card stack"><h3>Your progression</h3><p>{xp.toLocaleString()} XP · Level {Math.floor(xp / 100) + 1} · {xp % 100}/100 XP to next level</p><progress max={100} value={xp % 100}/><p>Current daily streak: {streak} days</p><button type="button" className="button self-start" onClick={() => void claimStreak()}>Claim today’s streak reward</button></div>}
      {tab === 'leaderboard' && <div className="card table-wrap"><h3>Live top coin holders · current balance</h3><table className="data-table"><thead><tr><th>Rank</th><th>Member</th><th>Available coins</th><th>Lifetime earned</th><th>Features</th><th>Achievements</th></tr></thead><tbody>{rankings.map(row => <tr key={row.user_id}><td>#{row.rank}</td><td>{row.display_name} <span className="muted">@{row.username}</span></td><td>{Number(row.balance).toLocaleString()}</td><td>{Number(row.total_earned).toLocaleString()}</td><td>{Number(row.feature_count)}</td><td>{Number(row.achievement_count)}</td></tr>)}</tbody></table>{!rankings.length && <p className="muted">No wallet records yet.</p>}</div>}
      {tab === 'store' && <div className="card stack"><header className="profile-section-heading"><div><p className="eyebrow">TRELQO REWARDS STORE</p><h3>Earn Coins. Unlock Features. Experience More.</h3><p className="muted small">Current balance: {wallet.balance.toLocaleString()} coins</p></div></header><div className="rewards-category-tabs"><button type="button" className={category === 'all' ? 'active' : ''} onClick={() => setCategory('all')}>All rewards</button>{categories.map(item => <button type="button" className={category === item.category_key ? 'active' : ''} key={item.category_key} onClick={() => setCategory(item.category_key)}>{item.name}</button>)}</div>{visibleCatalog.length ? <div className="rewards-store-grid">{visibleCatalog.map(reward => { const isOwned = ownedKeys.has(reward.item_key); const shortfall = Math.max(0, reward.price - wallet.balance); const rewardUnavailable = Boolean((reward.available_from && new Date(reward.available_from).getTime() > Date.now()) || (reward.available_until && new Date(reward.available_until).getTime() <= Date.now())); const diamond = reward.feature_key === 'diamond_verified'; return <article className={`rewards-store-card ${reward.featured ? 'featured' : ''} ${diamond ? 'rewards-diamond-card' : ''}`} key={reward.item_key}>{reward.icon_url ? <img className="rewards-store-image" src={reward.icon_url} alt="" loading="lazy"/> : <div className="rewards-store-image rewards-store-placeholder" aria-hidden="true">✦</div>}<div className="stack rewards-store-content"><div><p className="eyebrow">{categories.find(c => c.category_key === reward.category_key)?.name ?? reward.category_key}{reward.featured ? ' · FEATURED' : ''}</p><h4>{reward.name}</h4><p className="muted small">{reward.description}</p>{diamond && <p className="rewards-diamond-note">A premium collectible platform badge. It does not represent identity verification.</p>}</div>{diamond && <p className="rewards-diamond-balance">Your balance <strong>{wallet.balance.toLocaleString()} coins</strong></p>}<div className="row rewards-store-buy"><strong>{reward.price.toLocaleString()} coins</strong><button type="button" className="button button-small" disabled={isOwned || rewardUnavailable || busyItem === reward.item_key || shortfall > 0} onClick={() => { setPurchaseRequestId(crypto.randomUUID()); setConfirmReward(reward); }}>{isOwned ? 'Owned' : busyItem === reward.item_key ? 'Unlocking…' : shortfall ? `Need ${shortfall.toLocaleString()} more` : 'Unlock'}</button></div>{shortfall > 0 && <p className="muted tiny">You need {shortfall.toLocaleString()} more coins to unlock this feature.</p>}{reward.duration_days ? <p className="muted tiny">Valid for {reward.duration_days} days after purchase.</p> : null}</div></article>; })}</div> : <p className="muted">No available rewards in this category.</p>}</div>}
      {tab === 'features' && <div className="card stack"><h3>My Features</h3>{owned.length ? <div className="rewards-owned-list">{owned.map(item => { const reward = catalog.find(entry => entry.item_key === item.item_key); const expired = Boolean(item.expires_at && new Date(item.expires_at).getTime() <= Date.now()); return <article className="row rewards-list-row" key={item.item_key}><div className="grow"><strong>{reward?.name ?? item.item_key.replace(/_/g, ' ')}</strong><p className="muted small">Purchased {new Date(item.purchased_at).toLocaleDateString()} · {item.purchase_price.toLocaleString()} coins · {reward?.duration_days ? 'Temporary' : 'Permanent'}{item.expires_at ? ` · Expires ${new Date(item.expires_at).toLocaleDateString()}` : ''}</p><p className="muted tiny">Feature: {reward?.feature_key ?? item.item_key} · </p></div><span className={`reward-status-pill ${expired ? 'expired' : item.is_active ? 'active' : ''}`}>{expired ? 'Expired' : item.is_active ? 'Active' : 'Inactive'}</span>{!expired && <button type="button" className="button button-outline button-small" disabled={busyItem === item.item_key} onClick={() => void toggleFeature(item)}>{busyItem === item.item_key ? 'Saving…' : item.is_active ? 'Deactivate' : 'Activate'}</button>}</article>; })}</div> : <p className="muted">You haven’t unlocked any features yet.</p>}</div>}
      {tab === 'referrals' && <div className="card stack"><h3>Your referral code</h3><p className="muted">Share this code with a friend. You earn 10 coins when they apply it, up to 10 rewarded invites each month.</p><strong className="reward-referral-code">{referralCode || 'Unavailable'}</strong><button type="button" className="button button-outline self-start" disabled={!referralCode} onClick={() => void copyReferralCode()}>Copy invite code</button><label className="field-label">Apply a referral code<input value={referralInput} onChange={event => setReferralInput(event.target.value)} maxLength={32}/></label><button type="button" className="button self-start" disabled={!referralInput.trim()} onClick={() => void applyReferral()}>Apply code</button></div>}
      {tab === 'achievements' && <div className="card stack"><h3>Achievements</h3>{achievements.length ? <div className="rewards-owned-list">{achievements.map(item => <article className="row rewards-list-row" key={item.key}><div className="grow"><strong>{item.title}</strong><p className="muted small">{item.description} · {item.activity} target {item.target_count} · {item.coin_reward} coins · {item.xp_reward} XP</p>{item.unlocked_at && <span className="muted tiny">Unlocked {new Date(item.unlocked_at).toLocaleDateString()}</span>}</div><span className={`reward-status-pill ${item.unlocked ? 'active' : ''}`}>{item.unlocked ? 'Completed' : 'In progress'}</span></article>)}</div> : <p className="muted">No active achievements are configured yet.</p>}</div>}
      {(tab === 'overview' || tab === 'transactions') && <div className="card table-wrap"><h3>All ledger transactions</h3><table className="data-table"><thead><tr><th>Transaction ID</th><th>Type</th><th>Source</th><th>Source content ID</th><th>Coins</th><th>Date</th></tr></thead><tbody>{transactions.map(row => <tr key={row.id}><td className="muted tiny">{row.id}</td><td>{row.entry_type}</td><td>{row.reason}</td><td className="muted tiny">{row.content_id ? `${row.content_type}:${row.content_id}` : 'unlinked'}</td><td>{row.amount > 0 ? '+' : ''}{row.amount.toLocaleString()}</td><td>{new Date(row.created_at).toLocaleString()}</td></tr>)}</tbody></table>{!transactions.length && <p className="muted">No transactions recorded.</p>}</div>}
    </>}
    {confirmReward && <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) { setConfirmReward(null); setPurchaseRequestId(''); } }}><section className="modal-card stack" role="dialog" aria-modal="true" aria-labelledby="reward-confirm-title"><p className="eyebrow">CONFIRM UNLOCK</p><h3 id="reward-confirm-title">Unlock {confirmReward.name}?</h3><p className="muted">This will deduct {confirmReward.price.toLocaleString()} coins from your wallet. Your balance after purchase will be {(wallet.balance - confirmReward.price).toLocaleString()} coins.</p><div className="row end"><button type="button" className="button button-outline" onClick={() => { setConfirmReward(null); setPurchaseRequestId(''); }}>Cancel</button><button type="button" className="button" disabled={Boolean(busyItem)} onClick={() => void purchase(confirmReward,purchaseRequestId)}>{busyItem ? 'Unlocking…' : 'Confirm unlock'}</button></div></section></div>}
  </section>;
}
