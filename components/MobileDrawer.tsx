'use client';
import { useEffect, type ReactNode } from 'react';
import { Icon } from './Icon';

type Props = {
  name: string; username: string; avatar: ReactNode; badge: ReactNode;
  unreadNotifications: number; unreadMessages: number;
  onNavigate: (path: string) => void; onLogout: () => void; onClose: () => void;
  adminTile?: { path: string; label: string } | null;
};

const TILES = [
  ['/notifications', 'Notifications', 'bell'], ['/messages', 'Inbox', 'message'], ['/saved', 'Saved', 'bookmark'],
  ['/marketplace', 'Marketplace', 'shopping-bag'], ['/jobs', 'Jobs', 'briefcase'], ['/analytics', 'Creator analytics', 'megaphone'],
  ['/verified', 'Verification', 'shield'], ['/settings', 'Settings', 'settings'], ['/support', 'Help & support', 'life-buoy'],
] as const;

export function MobileDrawer({ name, username, avatar, badge, unreadNotifications, unreadMessages, onNavigate, onLogout, onClose, adminTile }: Props) {
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = previous; window.removeEventListener('keydown', onKey); };
  }, [onClose]);

  // Navigate first so the back-button handler does not undo the new route.
  const go = (path: string) => { onNavigate(path); onClose(); };
  const count = (path: string) => path === '/notifications' ? unreadNotifications : path === '/messages' ? unreadMessages : 0;

  return <div className="mobile-drawer" role="dialog" aria-modal="true" aria-label="Menu">
    <button type="button" className="mobile-drawer-scrim" aria-label="Close menu" onClick={onClose} />
    <div className="mobile-drawer-panel">
      <button type="button" className="mobile-drawer-close" aria-label="Close menu" onClick={onClose}><Icon name="close" /></button>
      <div className="mobile-drawer-profile">
        {avatar}
        <div><strong>{name} {badge}</strong>{username && <small>@{username}</small>}
          <button type="button" onClick={() => go('/profile')}>View Profile</button></div>
      </div>
      {TILES.map(([path, label, icon]) => <button type="button" className="mobile-drawer-tile" key={path} onClick={() => go(path)}>
        <Icon name={icon} /><span>{label}</span>{count(path) > 0 && <b>{count(path)}</b>}<i aria-hidden="true">›</i>
      </button>)}
      {adminTile && <button type="button" className="mobile-drawer-tile" onClick={() => go(adminTile.path)}>
        <Icon name="shield" /><span>{adminTile.label}</span><i aria-hidden="true">›</i>
      </button>}
      <button type="button" className="mobile-drawer-tile" onClick={() => { if (window.confirm('Log out of this account?')) { onClose(); onLogout(); } }}>
        <Icon name="close" /><span>Log out</span><i aria-hidden="true">›</i>
      </button>
      <button type="button" className="mobile-drawer-tile mobile-drawer-earn" onClick={() => go('/rewards')}>
        <Icon name="gift" /><span>Earn Coins<small>Complete tasks &amp; invite friends</small></span><i aria-hidden="true">›</i>
      </button>
    </div>
  </div>;
}
