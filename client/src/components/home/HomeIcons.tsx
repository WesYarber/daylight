import React from 'react';
import {
  Droplets,
  Flame,
  Grid2x2,
  Home,
  Moon,
  Play,
  Power,
  Shield,
  Sparkles,
  Sun,
  Wind,
  Zap
} from 'lucide-react';
import type { RoutineIconKind } from './homeHelpers';
import { EvChargerSvg } from './EvChargerCard';

export interface HomeIconProps {
  iconKey: string;
  state?: string;
  active?: boolean;
  className?: string;
}

export interface IconCatalogEntry {
  key: string;
  label: string;
  category: 'Lighting' | 'Devices' | 'Climate & Security' | 'Scenes';
}

export const ICON_CATALOG: IconCatalogEntry[] = [
  { key: 'bulb', label: 'Bulb', category: 'Lighting' },
  { key: 'table_lamp', label: 'Table Lamp', category: 'Lighting' },
  { key: 'floor_lamp', label: 'Floor Lamp', category: 'Lighting' },
  { key: 'ceiling_light', label: 'Ceiling', category: 'Lighting' },
  { key: 'light_strip', label: 'Light Strip', category: 'Lighting' },
  { key: 'string_lights', label: 'String Lights', category: 'Lighting' },
  { key: 'grow_lamp', label: 'Grow Lamp', category: 'Lighting' },
  { key: 'tree', label: 'Tree Lights', category: 'Lighting' },
  { key: 'garage', label: 'Garage', category: 'Devices' },
  { key: 'ev_charger', label: 'EV Charger', category: 'Devices' },
  { key: 'vacuum', label: 'Robot Vac', category: 'Devices' },
  { key: 'plug', label: 'Smart Plug', category: 'Devices' },
  { key: 'tv', label: 'TV', category: 'Devices' },
  { key: 'speaker', label: 'HomePod', category: 'Devices' },
  { key: 'blinds', label: 'Blinds', category: 'Devices' },
  { key: 'fan', label: 'Fan', category: 'Climate & Security' },
  { key: 'thermostat', label: 'Thermostat', category: 'Climate & Security' },
  { key: 'lock', label: 'Door Lock', category: 'Climate & Security' },
  { key: 'shield', label: 'Security', category: 'Climate & Security' },
  { key: 'sparkles', label: 'Scene', category: 'Scenes' },
  { key: 'sun', label: 'Day / Bright', category: 'Scenes' },
  { key: 'moon', label: 'Night', category: 'Scenes' },
  { key: 'bolt', label: 'Action', category: 'Scenes' },
  { key: 'play', label: 'Script', category: 'Scenes' },
  { key: 'power', label: 'Switch', category: 'Devices' }
];

// ==================== BESPOKE APPLE HOME-INSPIRED SVGS ====================

const GarageDoorSvg: React.FC<{ state?: string; className?: string }> = ({ state, className }) => {
  const isOpen = state === 'open';
  const isMoving = state === 'opening' || state === 'closing';
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      {/* Roofline & outer frame */}
      <path
        d="M3 10.2L12 4l9 6.2V20a1 1 0 0 1-1 1h-2.5v-8.5a1 1 0 0 0-1-1h-9a1 1 0 0 0-1 1V21H4a1 1 0 0 1-1-1v-9.8Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Garage bay interior / door slats */}
      {isOpen ? (
        <>
          <line x1="7.5" y1="13.5" x2="16.5" y2="13.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          {/* Car silhouette inside open bay */}
          <path
            d="M9.2 18.8h5.6m-5.1 0 .6-2a1 1 0 0 1 .95-.7h1.5a1 1 0 0 1 .95.7l.6 2"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.85"
          />
          <circle cx="9.8" cy="19.5" r="0.8" fill="currentColor" />
          <circle cx="14.2" cy="19.5" r="0.8" fill="currentColor" />
        </>
      ) : isMoving ? (
        <>
          <line x1="7.5" y1="13.5" x2="16.5" y2="13.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          <line x1="7.5" y1="16" x2="16.5" y2="16" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          <path
            d={state === 'opening' ? 'M10.2 19.5L12 17.7l1.8 1.8' : 'M10.2 18l1.8 1.8 1.8-1.8'}
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      ) : (
        <>
          <line x1="7.5" y1="13.5" x2="16.5" y2="13.5" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
          <line x1="7.5" y1="16" x2="16.5" y2="16" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
          <line x1="7.5" y1="18.5" x2="16.5" y2="18.5" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
          <line x1="7.5" y1="21" x2="16.5" y2="21" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
};

export const RobotVacuumSvg: React.FC<{ state?: string; className?: string }> = ({
  state,
  className
}) => {
  const cleaning = state === 'cleaning';
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      {/* Main circular chassis */}
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8" />
      {/* Front bumper seam */}
      <path d="M5.5 8.5A7.6 7.6 0 0 1 18.5 8.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity="0.65" />
      {/* LiDAR turret dome */}
      <circle cx="12" cy="12.5" r="3.2" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="12" cy="12.5" r="1.1" fill="currentColor" />
      {/* Side power / status indicators */}
      <line x1="10.2" y1="6.4" x2="13.8" y2="6.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      {cleaning && (
        <circle
          cx="12"
          cy="12"
          r="6.2"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeDasharray="3 3"
          opacity="0.7"
        />
      )}
    </svg>
  );
};

const BulbSvg: React.FC<{ active?: boolean; className?: string }> = ({ active, className }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    {active && (
      <>
        <line x1="12" y1="1.8" x2="12" y2="3.3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        <line x1="4.4" y1="4.9" x2="5.5" y2="6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        <line x1="19.6" y1="4.9" x2="18.5" y2="6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        <line x1="2.2" y1="11" x2="3.7" y2="11" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        <line x1="20.3" y1="11" x2="21.8" y2="11" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      </>
    )}
    <path
      d="M8.5 14.7C7.2 13.7 6.5 12.2 6.5 10.6a5.5 5.5 0 1 1 11 0c0 1.6-.7 3.1-2 4.1-.6.5-1 1.2-1 2v.3h-5v-.3c0-.8-.4-1.5-1-2Z"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? '0.22' : '0'}
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinejoin="round"
    />
    <path d="M9.7 19.6h4.6M10.4 22h3.2" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
  </svg>
);

const TableLampSvg: React.FC<{ active?: boolean; className?: string }> = ({ active, className }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M7.5 4.5h9l2.4 7.5H5.1l2.4-7.5Z"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? '0.24' : '0'}
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinejoin="round"
    />
    <line x1="12" y1="12" x2="12" y2="19.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M8.5 20h7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <line x1="14.6" y1="12" x2="14.6" y2="14.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    {active && (
      <path d="M6.8 14.6 5.5 16.5M17.2 14.6l1.3 1.9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity="0.7" />
    )}
  </svg>
);

const FloorLampSvg: React.FC<{ active?: boolean; className?: string }> = ({ active, className }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M8.5 21h7M12 21V8.5a4 4 0 0 1 4-4h.5"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M14 7.5a3 3 0 0 1 6 0v1.3h-6V7.5Z"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? '0.28' : '0'}
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
    {active && (
      <path d="M15.5 11.2l-.7 1.6M18.5 11.2l.7 1.6M17 11.4v1.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    )}
  </svg>
);

const CeilingLightSvg: React.FC<{ active?: boolean; className?: string }> = ({ active, className }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <line x1="12" y1="3" x2="12" y2="7.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <path
      d="M5 14a7 7 0 0 1 14 0H5Z"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? '0.24' : '0'}
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinejoin="round"
    />
    <path d="M9.5 14a2.5 2.5 0 0 0 5 0" stroke="currentColor" strokeWidth="1.6" />
    {active && (
      <path d="M7.5 17.5l-1 1.7M12 18.2V20M16.5 17.5l1 1.7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    )}
  </svg>
);

const LightStripSvg: React.FC<{ active?: boolean; className?: string }> = ({ active, className }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect
      x="3"
      y="9"
      width="18"
      height="4.5"
      rx="2.25"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? '0.24' : '0'}
      stroke="currentColor"
      strokeWidth="1.75"
    />
    <circle cx="7" cy="11.25" r="0.9" fill="currentColor" />
    <circle cx="12" cy="11.25" r="0.9" fill="currentColor" />
    <circle cx="17" cy="11.25" r="0.9" fill="currentColor" />
    {active && (
      <path
        d="M6 16.5l-.8 1.8M12 16.8v2M18 16.5l.8 1.8M6 6.2l-.8-1.6M12 6V4.2M18 6.2l.8-1.6"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
        opacity="0.8"
      />
    )}
  </svg>
);

const StringLightsSvg: React.FC<{ active?: boolean; className?: string }> = ({ active, className }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M2.5 6.5c4.5 5 14.5 5 19 0" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    {[
      [6.2, 11.4],
      [10.1, 12.8],
      [13.9, 12.8],
      [17.8, 11.4]
    ].map(([cx, cy], idx) => (
      <g key={idx}>
        <line x1={cx} y1={cy - 2.3} x2={cx} y2={cy - 1.2} stroke="currentColor" strokeWidth="1.4" />
        <circle
          cx={cx}
          cy={cy + 0.6}
          r="1.9"
          fill={active ? 'currentColor' : 'none'}
          fillOpacity={active ? '0.32' : '0'}
          stroke="currentColor"
          strokeWidth="1.5"
        />
      </g>
    ))}
  </svg>
);

const GrowLampSvg: React.FC<{ active?: boolean; className?: string }> = ({ active, className }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    {/* Lamp bar above */}
    <path d="M6.5 4.5h11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    {active && (
      <path d="M8.5 7l-.7 1.4M12 7v1.7M15.5 7l.7 1.4" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" opacity="0.8" />
    )}
    {/* Plant sprout */}
    <path d="M12 20.5v-8" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    <path
      d="M12 15.5c-3.2 0-5-1.9-5-4.5 2.8 0 5 1.7 5 4.5Z"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? '0.24' : '0'}
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path
      d="M12 14.2c3 0 4.8-1.8 4.8-4.2-2.7 0-4.8 1.6-4.8 4.2Z"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? '0.24' : '0'}
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path d="M8.5 20.5h7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

const ChristmasTreeSvg: React.FC<{ active?: boolean; className?: string }> = ({ active, className }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 3.2l4.2 5.4h-2l3.3 4.8h-2.1l3.6 5.1H5l3.6-5.1H6.5l3.3-4.8h-2L12 3.2Z"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? '0.2' : '0'}
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinejoin="round"
    />
    <line x1="12" y1="18.5" x2="12" y2="21.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    {active && (
      <>
        <circle cx="10.5" cy="11.5" r="0.9" fill="currentColor" />
        <circle cx="13.8" cy="14.2" r="0.9" fill="currentColor" />
        <circle cx="9.6" cy="16" r="0.9" fill="currentColor" />
      </>
    )}
  </svg>
);

const SmartPlugSvg: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect x="4" y="4" width="16" height="16" rx="4.5" stroke="currentColor" strokeWidth="1.75" />
    <line x1="9.2" y1="9" x2="9.2" y2="12.4" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    <line x1="14.8" y1="9" x2="14.8" y2="12.4" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    <path d="M10.5 16.3a1.5 1.5 0 0 1 3 0v.5h-3v-.5Z" fill="currentColor" />
  </svg>
);

const HomePodSvg: React.FC<{ active?: boolean; className?: string }> = ({ active, className }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M5.5 10.5C5.5 7 8 5.2 12 5.2s6.5 1.8 6.5 5.3v3.8c0 3.2-2.4 5.2-6.5 5.2s-6.5-2-6.5-5.2v-3.8Z"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? '0.18' : '0'}
      stroke="currentColor"
      strokeWidth="1.75"
    />
    <ellipse cx="12" cy="7.8" rx="3.4" ry="1.2" stroke="currentColor" strokeWidth="1.4" />
    <line x1="8.5" y1="12.2" x2="15.5" y2="12.2" stroke="currentColor" strokeWidth="1.2" opacity="0.45" strokeLinecap="round" />
    <line x1="8.5" y1="15" x2="15.5" y2="15" stroke="currentColor" strokeWidth="1.2" opacity="0.45" strokeLinecap="round" />
  </svg>
);

const TvScreenSvg: React.FC<{ active?: boolean; className?: string }> = ({ active, className }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect
      x="2.8"
      y="5"
      width="18.4"
      height="11.8"
      rx="2.2"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? '0.2' : '0'}
      stroke="currentColor"
      strokeWidth="1.75"
    />
    <line x1="8.5" y1="19.5" x2="15.5" y2="19.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <line x1="12" y1="16.8" x2="12" y2="19.5" stroke="currentColor" strokeWidth="1.75" />
  </svg>
);

const BlindsSvg: React.FC<{ state?: string; className?: string }> = ({ state, className }) => {
  const isOpen = state === 'open';
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <line x1="3.5" y1="5" x2="20.5" y2="5" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
      <rect x="5" y="5" width="14" height={isOpen ? 4.5 : 13} rx="1" stroke="currentColor" strokeWidth="1.5" />
      {!isOpen && (
        <>
          <line x1="5" y1="9" x2="19" y2="9" stroke="currentColor" strokeWidth="1.4" />
          <line x1="5" y1="13" x2="19" y2="13" stroke="currentColor" strokeWidth="1.4" />
        </>
      )}
      <line x1="17" y1={isOpen ? 9.5 : 18} x2="17" y2="20.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="17" cy="20.8" r="1" fill="currentColor" />
    </svg>
  );
};

const DoorLockSvg: React.FC<{ state?: string; className?: string }> = ({ state, className }) => {
  const unlocked = state === 'unlocked' || state === 'unlocking';
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect
        x="5"
        y="10.5"
        width="14"
        height="10"
        rx="2.8"
        fill={!unlocked ? 'currentColor' : 'none'}
        fillOpacity={!unlocked ? '0.16' : '0'}
        stroke="currentColor"
        strokeWidth="1.8"
      />
      {unlocked ? (
        <path d="M8 10.5V7.5a4 4 0 0 1 7.6-1.7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      ) : (
        <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      )}
      <circle cx="12" cy="15.2" r="1.35" fill="currentColor" />
      <line x1="12" y1="16.2" x2="12" y2="18" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
};

const FanBladeSvg: React.FC<{ active?: boolean; className?: string }> = ({ active, className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    className={`${className || ''} ${active ? 'animate-spin' : ''}`}
    style={active ? { animationDuration: '2.8s' } : undefined}
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="2.2" stroke="currentColor" strokeWidth="1.7" />
    <path
      d="M12 9.8C12 6.5 14 4 16.2 4.5c1.6.4 1.8 2.4.3 4-.9 1-2.5 1.3-4.5 1.3Z"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path
      d="M14.2 12c3.3 0 5.8 2 5.3 4.2-.4 1.6-2.4 1.8-4 .3-1-.9-1.3-2.5-1.3-4.5Z"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path
      d="M12 14.2c0 3.3-2 5.8-4.2 5.3-1.6-.4-1.8-2.4-.3-4 .9-1 2.5-1.3 4.5-1.3Z"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path
      d="M9.8 12C6.5 12 4 10 4.5 7.8c.4-1.6 2.4-1.8 4-.3 1 .9 1.3 2.5 1.3 4.5Z"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
  </svg>
);

const WallThermostatSvg: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.75" />
    <path d="M7.5 16.5a6.4 6.4 0 1 1 9 0" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="12" cy="12" r="1.6" fill="currentColor" />
    <line x1="12" y1="12" x2="15.2" y2="8.8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
  </svg>
);

export const HomeDeviceIcon: React.FC<HomeIconProps> = ({
  iconKey,
  state,
  active,
  className = 'w-5 h-5'
}) => {
  switch (iconKey) {
    case 'garage':
      return <GarageDoorSvg state={state} className={className} />;
    case 'ev_charger':
      return <EvChargerSvg charging={state === 'charging'} connected={state === 'connected'} className={className} />;
    case 'vacuum':
      return <RobotVacuumSvg state={state} className={className} />;
    case 'bulb':
      return <BulbSvg active={active} className={className} />;
    case 'table_lamp':
      return <TableLampSvg active={active} className={className} />;
    case 'floor_lamp':
      return <FloorLampSvg active={active} className={className} />;
    case 'ceiling_light':
      return <CeilingLightSvg active={active} className={className} />;
    case 'light_strip':
      return <LightStripSvg active={active} className={className} />;
    case 'string_lights':
      return <StringLightsSvg active={active} className={className} />;
    case 'grow_lamp':
      return <GrowLampSvg active={active} className={className} />;
    case 'tree':
      return <ChristmasTreeSvg active={active} className={className} />;
    case 'plug':
      return <SmartPlugSvg className={className} />;
    case 'speaker':
      return <HomePodSvg active={active} className={className} />;
    case 'tv':
      return <TvScreenSvg active={active} className={className} />;
    case 'blinds':
      return <BlindsSvg state={state} className={className} />;
    case 'lock':
      return <DoorLockSvg state={state} className={className} />;
    case 'fan':
      return <FanBladeSvg active={active} className={className} />;
    case 'thermostat':
      return <WallThermostatSvg className={className} />;
    case 'shield':
      return <Shield className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    case 'sun':
      return <Sun className={className} />;
    case 'moon':
      return <Moon className={className} />;
    case 'bolt':
      return <Zap className={className} />;
    case 'play':
      return <Play className={className} />;
    default:
      return <Power className={className} />;
  }
};

export const RoutineBadgeIcon: React.FC<{ kind: RoutineIconKind; className?: string }> = ({
  kind,
  className = 'w-4 h-4'
}) => {
  switch (kind) {
    case 'vac_mop':
      return <Droplets className={className} />;
    case 'mop':
      return <Droplets className={className} />;
    case 'night':
      return <Moon className={className} />;
    case 'intensive':
      return <Flame className={className} />;
    case 'hard_surface':
      return <Grid2x2 className={className} />;
    case 'rooms':
      return <Home className={className} />;
    case 'full_vac':
    default:
      return <Wind className={className} />;
  }
};
