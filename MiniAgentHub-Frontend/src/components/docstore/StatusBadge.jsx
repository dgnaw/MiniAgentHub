import React from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, AlertTriangle, Loader2, CircleDot, XCircle, Layers } from 'lucide-react';

const STATUS_MAP = {
  UPSERTED: {
    labelKey: 'docstore.statusUpserted',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20',
    icon: CheckCircle2
  },
  UPSERTING: {
    labelKey: 'docstore.statusUpserting',
    cls: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/10 dark:text-blue-400 dark:border-blue-500/20',
    icon: Loader2,
    spin: true
  },
  SYNC: {
    labelKey: 'docstore.statusSync',
    cls: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-500/10 dark:text-cyan-400 dark:border-cyan-500/20',
    icon: Layers
  },
  STALE: {
    labelKey: 'docstore.statusStale',
    cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20',
    icon: AlertTriangle
  },
  EMPTY: {
    labelKey: 'docstore.statusEmpty',
    cls: 'bg-gray-100 text-gray-600 border-gray-200 dark:bg-white/5 dark:text-gray-400 dark:border-white/10',
    icon: CircleDot
  },
  FAILED: {
    labelKey: 'docstore.statusFailed',
    cls: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/10 dark:text-red-400 dark:border-red-500/20',
    icon: XCircle
  }
};

const StatusBadge = ({ status = 'EMPTY' }) => {
  const { t } = useTranslation();
  const cfg = STATUS_MAP[status] || STATUS_MAP.EMPTY;
  const Icon = cfg.icon;
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${cfg.cls}`}>
      <Icon size={12} className={cfg.spin ? 'animate-spin' : ''} />
      {t(cfg.labelKey)}
    </span>
  );
};

export default StatusBadge;
