import React from 'react';
import {
  LayoutDashboard,
  Calendar,
  Video,
  CloudSun,
  StickyNote,
  ListChecks,
  Check,
  Star,
  Utensils,
  BookOpen,
  Image,
  House,
  Baby,
  Moon,
  Settings
} from 'lucide-react';
import type { TabId } from '../types';

interface SidebarProps {
  activeTab: TabId;
  hiddenTabs: TabId[];
  householdName?: string;
  onSelectTab: (tab: TabId) => void;
  onEnterSleep: () => void;
  homeTab?: TabId;
  babyMonitorAvailable?: boolean;
  babyMonitorOnline?: boolean;
  babyMonitorOpen?: boolean;
  onToggleBabyMonitor?: () => void;
}

const NAV_ITEMS: { id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'today', label: 'Today', icon: LayoutDashboard },
  { id: 'calendar', label: 'Calendar', icon: Calendar },
  { id: 'home', label: 'Home', icon: House },
  { id: 'cameras', label: 'Cameras', icon: Video },
  { id: 'weather', label: 'Weather', icon: CloudSun },
  { id: 'notes', label: 'Notes', icon: StickyNote },
  { id: 'tasks', label: 'Tasks', icon: Check },
  { id: 'lists', label: 'Lists', icon: ListChecks },
  { id: 'rewards', label: 'Rewards', icon: Star },
  { id: 'meals', label: 'Meals', icon: Utensils },
  { id: 'recipes', label: 'Recipes', icon: BookOpen },
  { id: 'photos', label: 'Photos', icon: Image }
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  hiddenTabs,
  householdName = 'Daylight',
  onSelectTab,
  onEnterSleep,
  homeTab = 'calendar',
  babyMonitorAvailable = false,
  babyMonitorOnline = false,
  babyMonitorOpen = false,
  onToggleBabyMonitor
}) => {
  const monogram = (householdName.trim()[0] || 'Y').toUpperCase();
  const visibleItems = NAV_ITEMS.filter((item) => item.id === 'calendar' || !hiddenTabs.includes(item.id));
  return (
    <aside
      className="pwa-sidebar-safe w-[74px] shrink-0 flex flex-col items-center select-none border-r transition-colors duration-300"
      style={{
        backgroundColor: 'var(--sidebar-bg)',
        borderColor: 'var(--sidebar-border)'
      }}
    >
      {/* Household Editorial Monogram */}
      <button
        onClick={() => onSelectTab(homeTab)}
        title={householdName}
        className="mb-3 w-11 h-10 flex items-center justify-center rounded-xl hover:bg-black/5 transition-colors cursor-pointer"
      >
        <span
          className="font-editorial text-[26px] leading-none font-normal"
          style={{ color: 'var(--sidebar-monogram)' }}
        >
          {monogram}
        </span>
      </button>

      {/* Main Navigation */}
      <nav className="flex-1 flex flex-col items-center gap-1 w-full px-1.5 overflow-y-auto">
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelectTab(item.id)}
              className={`w-full py-2.5 px-1 rounded-xl flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                active ? 'shadow-[0_2px_8px_rgba(15,23,42,0.08)] font-semibold' : 'font-medium opacity-75 hover:opacity-100'
              }`}
              style={{
                backgroundColor: active ? 'var(--sidebar-active)' : 'transparent',
                color: active ? 'var(--ink-primary)' : 'var(--ink-secondary)'
              }}
            >
              <Icon className={`w-[18px] h-[18px] ${active ? 'stroke-[2.2]' : 'stroke-[1.75]'}`} />
              <span className="text-[10px] leading-none tracking-[0.01em]">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Bottom Controls: Baby Monitor, Sleep (Screensaver) & Settings */}
      <div
        className="flex flex-col items-center gap-1 w-full px-1.5 pt-2 border-t"
        style={{ borderColor: 'var(--sidebar-border)' }}
      >
        {babyMonitorAvailable && onToggleBabyMonitor && (
          <button
            onClick={onToggleBabyMonitor}
            title={babyMonitorOnline ? 'Baby Monitor (Camera Online)' : 'Open Baby Monitor'}
            className={`relative w-full py-2.5 px-1 rounded-xl flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
              babyMonitorOpen
                ? 'shadow-[0_2px_8px_rgba(13,148,136,0.22)] font-semibold'
                : 'font-medium opacity-85 hover:opacity-100'
            }`}
            style={{
              backgroundColor: babyMonitorOpen ? 'rgba(13, 148, 136, 0.16)' : 'transparent',
              color: babyMonitorOpen || babyMonitorOnline ? '#0d9488' : 'var(--ink-secondary)'
            }}
          >
            {babyMonitorOnline && (
              <span className="absolute top-1.5 right-2.5 w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            )}
            <Baby className="w-[18px] h-[18px] stroke-[1.9]" />
            <span className="text-[10px] leading-none">Monitor</span>
          </button>
        )}

        <button
          onClick={onEnterSleep}
          title="Enter Art Screensaver / Sleep Mode"
          className="w-full py-2.5 px-1 rounded-xl flex flex-col items-center justify-center gap-1 font-medium opacity-75 hover:opacity-100 transition-all cursor-pointer"
          style={{ color: 'var(--ink-secondary)' }}
        >
          <Moon className="w-[18px] h-[18px] stroke-[1.75]" />
          <span className="text-[10px] leading-none">Sleep</span>
        </button>

        <button
          onClick={() => onSelectTab('settings')}
          className={`w-full py-2.5 px-1 rounded-xl flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
            activeTab === 'settings'
              ? 'shadow-[0_2px_8px_rgba(15,23,42,0.08)] font-semibold'
              : 'font-medium opacity-75 hover:opacity-100'
          }`}
          style={{
            backgroundColor: activeTab === 'settings' ? 'var(--sidebar-active)' : 'transparent',
            color: activeTab === 'settings' ? 'var(--ink-primary)' : 'var(--ink-secondary)'
          }}
        >
          <Settings
            className={`w-[18px] h-[18px] ${
              activeTab === 'settings' ? 'stroke-[2.2]' : 'stroke-[1.75]'
            }`}
          />
          <span className="text-[10px] leading-none">Settings</span>
        </button>
      </div>
    </aside>
  );
};
