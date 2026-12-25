'use client';

import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpRight, Bell, Bookmark, Briefcase, Building2,
  CalendarDays, Camera, Check, Clapperboard, Gift, Heart, Home, LifeBuoy, Link2, Megaphone,
  Menu, MessageCircle, Moon, MoreHorizontal, Play, Plus, Repeat2, Search, Send, Settings, Share,
  ShieldCheck, ShoppingBag, Sun, Trophy, UserRound, UsersRound, Volume1, Volume2,
  VolumeX, X, type LucideIcon,
} from 'lucide-react';

export type IconName =
  | 'home' | 'search' | 'clapperboard' | 'shopping-bag' | 'briefcase' | 'bell'
  | 'message' | 'bookmark' | 'user' | 'users' | 'calendar' | 'building'
  | 'megaphone' | 'settings' | 'shield' | 'life-buoy' | 'trophy' | 'gift' | 'plus'
  | 'menu' | 'close' | 'heart' | 'send' | 'more' | 'play' | 'camera'
  | 'check' | 'arrow-up-right' | 'arrow-up' | 'arrow-left' | 'arrow-right' | 'arrow-down'
  | 'link' | 'share' | 'repeat' | 'sun' | 'moon' | 'volume' | 'volume-low' | 'volume-x';

const icons: Record<IconName, LucideIcon> = {
  home: Home,
  search: Search,
  clapperboard: Clapperboard,
  'shopping-bag': ShoppingBag,
  briefcase: Briefcase,
  bell: Bell,
  message: MessageCircle,
  bookmark: Bookmark,
  user: UserRound,
  users: UsersRound,
  calendar: CalendarDays,
  building: Building2,
  megaphone: Megaphone,
  settings: Settings,
  shield: ShieldCheck,
  'life-buoy': LifeBuoy,
  trophy: Trophy,
  gift: Gift,
  plus: Plus,
  menu: Menu,
  close: X,
  heart: Heart,
  send: Send,
  more: MoreHorizontal,
  play: Play,
  camera: Camera,
  check: Check,
  'arrow-up-right': ArrowUpRight,
  'arrow-up': ArrowUp,
  'arrow-left': ArrowLeft,
  'arrow-right': ArrowRight,
  'arrow-down': ArrowDown,
  link: Link2,
  share: Share,
  repeat: Repeat2,
  sun: Sun,
  moon: Moon,
  volume: Volume2,
  'volume-low': Volume1,
  'volume-x': VolumeX,
};

export function Icon({ name, size = 21, strokeWidth = 1.9, className }: {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  className?: string;
}) {
  const Component = icons[name];
  return <Component size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" focusable="false" />;
}
