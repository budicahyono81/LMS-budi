import {
  FileText,
  FolderOpen,
  Gamepad2,
  Globe,
  HelpCircle,
  Palette,
  PlaySquare,
  Presentation,
  Video,
} from 'lucide-react';
import { detectLinkSource } from '../utils/lmsLogic';
import type { LinkSourceType } from '../types/lms';

const SOURCE_STYLE: Record<LinkSourceType, { color: string; Icon: typeof Globe }> = {
  youtube: { color: 'text-red-700', Icon: PlaySquare },
  gdrive: { color: 'text-teal-700', Icon: FolderOpen },
  gdocs: { color: 'text-blue-700', Icon: FileText },
  gslides: { color: 'text-amber-700', Icon: Presentation },
  gforms: { color: 'text-indigo-700', Icon: HelpCircle },
  gmeet: { color: 'text-emerald-700', Icon: Video },
  zoom: { color: 'text-sky-700', Icon: Video },
  canva: { color: 'text-cyan-700', Icon: Palette },
  quizizz: { color: 'text-fuchsia-700', Icon: Gamepad2 },
  wordwall: { color: 'text-orange-700', Icon: Gamepad2 },
  general: { color: 'text-slate-600', Icon: Globe },
};

interface LinkBadgeProps {
  url: string;
  showHost?: boolean;
  className?: string;
}

export function LinkBadge({ url, showHost = false, className = '' }: LinkBadgeProps) {
  const info = detectLinkSource(url);
  const { color, Icon } = SOURCE_STYLE[info.type];

  if (!url) {
    return (
      <span className={`inline-flex items-center gap-1.5 text-xs text-slate-400 ${className}`}>
        <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Belum ada tautan</span>
      </span>
    );
  }

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${color} ${className}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{info.label}</span>
      {showHost && info.hostname && (
        <span className="font-mono text-[11px] font-normal text-slate-400">
          · {info.hostname}
        </span>
      )}
    </span>
  );
}
