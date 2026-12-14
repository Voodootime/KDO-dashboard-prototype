import { ClinicalOrganizerStatus, ReadinessLevel } from '../types/log';

export const CLINICAL_STATUS_LABEL: Record<ClinicalOrganizerStatus, string> = {
  new_intake: 'Первичный прием',
  preparing: 'Готовится к дате',
  ready_confirmed: 'Готов и подтвержден',
  needs_stabilization: 'Лист ожидания',
  missing_contact: 'Нет связи',
  declined_other: 'Отказ или другая МО',
  admitted: 'Передан в ПО',
};

export const CLINICAL_STATUS_TEXT_CLASS: Record<ClinicalOrganizerStatus, string> = {
  new_intake: 'text-sky-700 dark:text-sky-400',
  preparing: 'text-teal-700 dark:text-teal-400',
  ready_confirmed: 'text-emerald-700 dark:text-emerald-400',
  needs_stabilization: 'text-amber-700 dark:text-amber-400',
  missing_contact: 'text-red-700 dark:text-red-400',
  declined_other: 'text-slate-500 dark:text-slate-400',
  admitted: 'text-emerald-700 dark:text-emerald-400',
};

export const READINESS_LABEL: Record<ReadinessLevel, string> = {
  ready: 'Готов к госпитализации',
  on_track: 'По графику',
  at_risk: 'Запас 0–1 дн.',
  critical: 'Нарушение срока',
  unscheduled: 'Ожидает дату',
  admitted: 'Поступил в ПО',
  cancelled: 'Отменен',
};

export const READINESS_TEXT_CLASS: Record<ReadinessLevel, string> = {
  ready: 'text-emerald-700 dark:text-emerald-400',
  on_track: 'text-teal-700 dark:text-teal-400',
  at_risk: 'text-amber-700 dark:text-amber-400',
  critical: 'text-red-700 dark:text-red-400',
  unscheduled: 'text-slate-600 dark:text-slate-400',
  admitted: 'text-sky-700 dark:text-sky-400',
  cancelled: 'text-slate-500 dark:text-slate-500',
};

export const READINESS_BAR_CLASS: Record<ReadinessLevel, string> = {
  ready: 'bg-emerald-600 dark:bg-emerald-500',
  on_track: 'bg-teal-600 dark:bg-teal-500',
  at_risk: 'bg-amber-600 dark:bg-amber-500',
  critical: 'bg-red-600 dark:bg-red-500',
  unscheduled: 'bg-slate-400 dark:bg-slate-600',
  admitted: 'bg-sky-600 dark:bg-sky-500',
  cancelled: 'bg-slate-300 dark:bg-slate-700',
};

export type CapacityCellVisualState =
  | 'overload'
  | 'critical'
  | 'at_risk'
  | 'high_load'
  | 'normal'
  | 'free';

export interface CapacityVisualDescriptor {
  state: CapacityCellVisualState;
  label: string;
  shortLabel: string;
  borderClass: string;
  bgClass: string;
  textClass: string;
  topAccentClass: string;
  glowClass: string;
  orBarColor: string;
  bedBarColor: string;
  badgeBg: string;
  badgeText: string;
  badgeBorder: string;
  isOverload: boolean;
  hasRisk: boolean;
  effectClass?: string;
}

export function getCapacityCellDescriptor(
  orUsed: number,
  orTotal: number,
  bedsPlanned: number,
  bedsTotal: number,
  criticalCount: number,
  riskCount: number
): CapacityVisualDescriptor {
  const isOrOverload = orTotal > 0 && orUsed > orTotal;
  const isBedOverload = bedsTotal > 0 && bedsPlanned > bedsTotal;
  const isOverload = isOrOverload || isBedOverload;

  const isFree = orUsed === 0 && bedsPlanned === 0;
  const isCritical = criticalCount > 0;
  const isAtRisk = riskCount > 0;
  const orLoadPct = orTotal > 0 ? (orUsed / orTotal) * 100 : 0;
  const bedLoadPct = bedsTotal > 0 ? (bedsPlanned / bedsTotal) * 100 : 0;
  const isHighLoad = orLoadPct >= 85 || bedLoadPct >= 85;

  if (isOverload) {
    const overflowOr = Math.max(0, orUsed - orTotal);
    const overflowBeds = Math.max(0, bedsPlanned - bedsTotal);
    const detail =
      overflowOr > 0 && overflowBeds > 0
        ? `+${overflowOr} ОП / +${overflowBeds} к.`
        : overflowOr > 0
        ? `+${overflowOr} ОП`
        : `+${overflowBeds} к. дефицит`;

    return {
      state: 'overload',
      label: `Перегрузка (${detail})`,
      shortLabel: 'Перегруз',
      borderClass: 'border-rose-400 dark:border-rose-500/80',
      bgClass: 'bg-rose-50/80 dark:bg-rose-950/45 bg-hazard-stripes-light dark:bg-hazard-stripes-dark',
      textClass: 'text-rose-950 dark:text-rose-100',
      topAccentClass: 'bg-rose-600 dark:bg-rose-500',
      glowClass:
        'shadow-[0_0_12px_rgba(244,63,94,0.2)] dark:shadow-[0_0_16px_rgba(244,63,94,0.32)] ring-1 ring-rose-400/50 dark:ring-rose-500/60',
      orBarColor: '#E11D48',
      bedBarColor: '#E11D48',
      badgeBg: 'bg-rose-100 dark:bg-rose-950/90',
      badgeText: 'text-rose-900 dark:text-rose-200 font-bold',
      badgeBorder: 'border-rose-300 dark:border-rose-500/70',
      isOverload: true,
      hasRisk: true,
      effectClass: 'animate-subtle-breath',
    };
  }

  if (isCritical) {
    return {
      state: 'critical',
      label: `Срыв анализов (${criticalCount})`,
      shortLabel: `${criticalCount} срыв`,
      borderClass: 'border-red-400 dark:border-red-600/80',
      bgClass: 'bg-red-50/80 dark:bg-red-950/40',
      textClass: 'text-red-950 dark:text-red-100',
      topAccentClass: 'bg-red-600 dark:bg-red-400',
      glowClass:
        'shadow-[0_0_10px_rgba(239,68,68,0.16)] dark:shadow-[0_0_14px_rgba(239,68,68,0.28)]',
      orBarColor: '#DC2626',
      bedBarColor: bedLoadPct >= 85 ? '#D97706' : '#059669',
      badgeBg: 'bg-red-100 dark:bg-red-950/90',
      badgeText: 'text-red-900 dark:text-red-200 font-bold',
      badgeBorder: 'border-red-300 dark:border-red-600/70',
      isOverload: false,
      hasRisk: true,
    };
  }

  if (isAtRisk) {
    return {
      state: 'at_risk',
      label: `Малый запас (${riskCount})`,
      shortLabel: `${riskCount} риск`,
      borderClass: 'border-amber-300 dark:border-amber-600/70',
      bgClass: 'bg-amber-50/75 dark:bg-amber-950/35',
      textClass: 'text-amber-950 dark:text-amber-100',
      topAccentClass: 'bg-amber-500 dark:bg-amber-400',
      glowClass:
        'shadow-[0_0_8px_rgba(245,158,11,0.12)] dark:shadow-[0_0_12px_rgba(245,158,11,0.2)]',
      orBarColor: '#D97706',
      bedBarColor: bedLoadPct >= 85 ? '#D97706' : '#059669',
      badgeBg: 'bg-amber-100 dark:bg-amber-950/90',
      badgeText: 'text-amber-900 dark:text-amber-200 font-semibold',
      badgeBorder: 'border-amber-300 dark:border-amber-600/60',
      isOverload: false,
      hasRisk: true,
    };
  }

  if (isHighLoad) {
    return {
      state: 'high_load',
      label: 'Высокая загрузка (85–100%)',
      shortLabel: 'Плотный график',
      borderClass: 'border-amber-200 dark:border-amber-800/70',
      bgClass: 'bg-amber-50/40 dark:bg-amber-950/20',
      textClass: 'text-amber-900 dark:text-amber-200',
      topAccentClass: 'bg-amber-400 dark:bg-amber-500',
      glowClass: '',
      orBarColor: orLoadPct >= 85 ? '#D97706' : '#059669',
      bedBarColor: bedLoadPct >= 85 ? '#D97706' : '#059669',
      badgeBg: 'bg-amber-50 dark:bg-amber-950/60',
      badgeText: 'text-amber-800 dark:text-amber-300',
      badgeBorder: 'border-amber-200 dark:border-amber-800/60',
      isOverload: false,
      hasRisk: false,
    };
  }

  if (isFree) {
    return {
      state: 'free',
      label: 'Все места свободны',
      shortLabel: 'Свободно',
      borderClass:
        'border-dashed border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700',
      bgClass: 'bg-slate-50/50 dark:bg-slate-950/40',
      textClass: 'text-slate-500 dark:text-slate-400',
      topAccentClass: 'bg-slate-300 dark:bg-slate-700',
      glowClass: '',
      orBarColor: '#94A3B8',
      bedBarColor: '#94A3B8',
      badgeBg: 'bg-slate-100 dark:bg-slate-800',
      badgeText: 'text-slate-600 dark:text-slate-400',
      badgeBorder: 'border-slate-200 dark:border-slate-700',
      isOverload: false,
      hasRisk: false,
    };
  }

  return {
    state: 'normal',
    label: 'По графику (в норме)',
    shortLabel: 'В норме',
    borderClass:
      'border-slate-200 dark:border-slate-800 hover:border-teal-300 dark:hover:border-teal-700/80',
    bgClass: 'bg-white dark:bg-slate-900/90',
    textClass: 'text-slate-900 dark:text-slate-100',
    topAccentClass: 'bg-emerald-600 dark:bg-emerald-500',
    glowClass: '',
    orBarColor: '#059669',
    bedBarColor: '#059669',
    badgeBg: 'bg-emerald-50 dark:bg-emerald-950/50',
    badgeText: 'text-emerald-800 dark:text-emerald-300',
    badgeBorder: 'border-emerald-200 dark:border-emerald-800/60',
    isOverload: false,
    hasRisk: false,
  };
}
