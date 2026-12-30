'use client';

import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { StoredAvatar } from './StoredAvatar';

type Row = { user_id:string; username:string; display_name:string; avatar_url:string|null; verification_badge:string|null; follower_count:number; following_count:number; post_count:number; reel_count:number; rank:number; registration_number:number };
const badgeName: Record<string,string> = { golden:'Golden Founder', blue:'Blue Verified', black:'Black Verified', silver:'Silver Verified', white:'White Verified', red:'Red Verified' };

export function GlobalLeaderboard({db,onProfile,onFollow,following,currentUserId}:{db:SupabaseClient;onProfile:(id:string)=>void;onFollow:(id:string)=>void;following:Set<string>;currentUserId:string}) {
  const [tab,setTab]=useState<'followers'|'verified'>('followers'); const [rows,setRows]=useState<Row[]>([]); const [query,setQuery]=useState(''); const [limit,setLimit]=useState(100); const [busy,setBusy]=useState(false); const [error,setError]=useState('');
  useEffect(()=>{let alive=true;setBusy(true);void db.rpc('get_global_leaderboard',{mode:tab,row_limit:limit,row_offset:0}).then(({data,error:rpcError})=>{if(!alive)return;setRows((data??[]) as Row[]);setError(rpcError?.message??'');setBusy(false);});return()=>{alive=false;};},[db,tab,limit]);
  const visible=useMemo(()=>rows.filter(r=>`${r.username} ${r.display_name}`.toLowerCase().includes(query.toLowerCase())),[rows,query]);
  return <section className="leaderboard-page">
    <header className="card leaderboard-head"><p className="eyebrow">Qlipzagram COMMUNITY</p><h1>Global leaderboard</h1><p className="muted">Live rankings from active accounts and real follower relationships.</p><div className="row"><button className={`button ${tab==='followers'?'':'button-outline'}`} onClick={()=>setTab('followers')}>Followers</button><button className={`button ${tab==='verified'?'':'button-outline'}`} onClick={()=>setTab('verified')}>Verified rankings</button></div></header>
    <div className="card leaderboard-tools"><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search creators" aria-label="Search creators"/><select value={limit} onChange={e=>setLimit(Number(e.target.value))} aria-label="Number of rankings"><option value={10}>Top 10</option><option value={50}>Top 50</option><option value={100}>Top 100</option></select></div>
    {error&&<p role="alert" className="status-message">Leaderboard unavailable: {error}. Apply migration 017 in Supabase first.</p>}
    {busy&&!rows.length&&<div className="card"><p className="muted">Loading live rankings…</p></div>}
    {visible.slice(0,3).length>0&&<div className="leaderboard-podium">{visible.slice(0,3).map((r,i)=><button className={`card leaderboard-podium-card podium-${i+1}`} key={r.user_id} onClick={()=>onProfile(r.user_id)}><span className="podium-rank">#{r.rank}</span><span className="leaderboard-avatar">{r.avatar_url?<StoredAvatar db={db} src={r.avatar_url} name={r.display_name}/>:r.display_name.slice(0,1).toUpperCase()}</span><strong>{r.display_name}</strong><small>@{r.username}</small><b>{Number(r.follower_count).toLocaleString()} followers</b></button>)}</div>}
    <div className="card leaderboard-list">{visible.map(r=><article className="leaderboard-row" key={r.user_id}>
      <button type="button" className="leaderboard-person" aria-label={`View ${r.display_name}'s profile`} onClick={()=>onProfile(r.user_id)}><b className="leaderboard-number">#{r.rank}</b><span className="leaderboard-avatar">{r.avatar_url?<StoredAvatar db={db} src={r.avatar_url} name={r.display_name}/>:r.display_name.slice(0,1).toUpperCase()}</span><span className="leaderboard-copy"><strong>{r.display_name} {r.verification_badge&&<span className={`verified-badge verified-${r.verification_badge}`} title={badgeName[r.verification_badge]??'Verified'}>✓</span>}</strong><small>@{r.username} · {tab==='verified'?(badgeName[r.verification_badge??'']??'Verified'):`${Number(r.follower_count).toLocaleString()} followers`}</small><small className="muted">{r.post_count} posts · {r.reel_count} reels</small></span></button>
      {r.user_id!==currentUserId&&<button className="button button-small" onClick={()=>onFollow(r.user_id)}>{following.has(r.user_id)?'Following':'Follow'}</button>}
    </article>)}{!busy&&!visible.length&&<p className="muted center-copy">No matching creators.</p>}</div>
  </section>;
}
