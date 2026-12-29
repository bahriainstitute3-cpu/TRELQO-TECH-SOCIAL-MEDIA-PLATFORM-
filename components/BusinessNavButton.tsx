'use client';
import { Icon } from './Icon';

export function BusinessNavButton({ active, onOpen }: { active: boolean; onOpen: () => void }) {
  return <button type="button" className={`nav-link ${active ? 'nav-active' : ''}`} title="Business" aria-label="Business" aria-current={active ? 'page' : undefined} onClick={onOpen}>
    <span className="nav-icon"><Icon name="briefcase" /></span><span className="nav-label">Business</span>
  </button>;
}
