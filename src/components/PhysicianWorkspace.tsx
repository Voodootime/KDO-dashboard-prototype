import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  BedDouble,
  CalendarCheck,
  CalendarClock,
  CheckCheck,
  CheckCircle2,
  Clock,
  PauseCircle,
  PhoneOff,
  Search,
  Stethoscope,
  UserCheck,
  UserX,
  X,
  XCircle,
} from 'lucide-react';
import { useLogDashboard } from '../context/LogDashboardContext';
import { addDaysIso } from '../engine/readinessEngine';
import {
  CheckItemStatus,
  ClinicalOrganizerStatus,
  PatientCase,
  ReadinessLevel,
} from '../types/log';
import {
  formatDayMonthRu,
  formatShortDateRu,
  formatWeekdayShortRu,
} from '../utils/formatters';
import {
  CLINICAL_STATUS_LABEL,
  CLINICAL_STATUS_TEXT_CLASS,
  READINESS_BAR_CLASS,
  READINESS_LABEL,
  READINESS_TEXT_CLASS,
} from '../utils/statusStyles';
import { InfoTooltip } from './InfoTooltip';
import { PatientEventTimeline } from './PatientEventTimeline';

type WorkdayBucket =
  | 'intake'
  | 'urgent'
  | 'preparing'
  | 'waitlist'
  | 'archive'
  | 'all';
type DecisionTab = 'schedule' | 'waitlist' | 'outcome';

const CATEGORY_LABEL: Record<string, string> = {
  lab: 'Анализы',
  instrumental: 'Диагностика',
  consult: 'Консультации',
  anesthesia: 'Анестезиолог',
};

const WAITLIST_PRESETS = [
  'Требуется дообследование',
  'Коррекция давления или сахара',
  'Временный отвод после инфекции',
  'Ожидание решения пациента',
];

const OUTCOME_PRESETS = [
  'Операция платно в другой клинике',
  'Госпитализация в другую больницу по ОМС',
  'Отказ пациента от операции',
  'Противопоказания к операции',
];

function ReadinessIcon({ level }: { level: ReadinessLevel }) {
  switch (level) {
    case 'ready':
    case 'admitted':
      return <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'on_track':
      return <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'at_risk':
      return <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'critical':
      return <AlertOctagon className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'cancelled':
      return <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />;
    default:
      return <CalendarClock className="w-4 h-4 shrink-0" aria-hidden="true" />;
  }
}

function ClinicalStatusIcon({ status }: { status: ClinicalOrganizerStatus }) {
  switch (status) {
    case 'new_intake':
      return <Stethoscope className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
    case 'preparing':
      return <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
    case 'ready_confirmed':
    case 'admitted':
      return <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
    case 'needs_stabilization':
      return <PauseCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
    case 'missing_contact':
      return <PhoneOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
    case 'declined_other':
      return <UserX className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
  }
}

function getJourneyStepIndex(c: PatientCase): number {
  if (c.clinicalStatus === 'admitted' || c.latestEvent === 'Создано обращение в ПО') return 4;
  if (c.clinicalStatus === 'ready_confirmed' || c.readiness.level === 'ready') return 3;
  if (c.hosp_plan_dt && (c.clinicalStatus === 'preparing' || c.readiness.level !== 'unscheduled')) {
    return 2;
  }
  return 1;
}

export const PhysicianWorkspace: React.FC = () => {
  const {
    filteredCases: scopedCases,
    capacityCells,
    selectedCaseId,
    setSelectedCaseId,
    simNowIso,
    updateChecklistStatus,
    markAllChecklistReady,
    applyClinicalDecision,
  } = useLogDashboard();

  const [bucket, setBucket] = useState<WorkdayBucket>('intake');
  const [searchQuery, setSearchQuery] = useState('');
  const [decisionTab, setDecisionTab] = useState<DecisionTab>('schedule');
  const [pickedDate, setPickedDate] = useState<string>('');
  const [waitlistReason, setWaitlistReason] = useState<string>(WAITLIST_PRESETS[0]);
  const [outcomeReason, setOutcomeReason] = useState<string>(OUTCOME_PRESETS[0]);
  const [freeOrOnMissing, setFreeOrOnMissing] = useState<boolean>(true);
  const [customNote, setCustomNote] = useState<string>('');

  const recentArchiveCutoff = useMemo(() => addDaysIso(simNowIso, -30), [simNowIso]);

  const bucketCounts = useMemo(() => {
    const intake = scopedCases.filter((c) => c.clinicalStatus === 'new_intake').length;
    const urgent = scopedCases.filter(
      (c) =>
        c.clinicalStatus === 'missing_contact' ||
        ((c.clinicalStatus === 'preparing' || c.clinicalStatus === 'ready_confirmed') &&
          (c.readiness.level === 'critical' ||
            c.readiness.level === 'at_risk' ||
            (c.readiness.daysUntilPlan !== null && c.readiness.daysUntilPlan <= 3)))
    ).length;
    const preparing = scopedCases.filter(
      (c) => c.clinicalStatus === 'preparing' || c.clinicalStatus === 'ready_confirmed'
    ).length;
    const waitlist = scopedCases.filter(
      (c) => c.clinicalStatus === 'needs_stabilization'
    ).length;
    const isArchiveItem = (c: PatientCase) =>
      c.clinicalStatus === 'declined_other' ||
      c.clinicalStatus === 'admitted' ||
      c.clinicalStatus === 'missing_contact';
    const isRecentOrSelected = (c: PatientCase) =>
      c.latestEventDate.slice(0, 10) >= recentArchiveCutoff ||
      c.ehr_case_id === selectedCaseId;

    const archive = scopedCases.filter(
      (c) => isArchiveItem(c) && isRecentOrSelected(c)
    ).length;
    const all = scopedCases.filter(
      (c) => !isArchiveItem(c) || isRecentOrSelected(c)
    ).length;
    return { intake, urgent, preparing, waitlist, archive, all };
  }, [scopedCases, recentArchiveCutoff, selectedCaseId]);

  const filteredQueue = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedCases
      .filter((c) => {
        const isArchiveItem =
          c.clinicalStatus === 'declined_other' ||
          c.clinicalStatus === 'admitted' ||
          c.clinicalStatus === 'missing_contact';
        const isRecentOrSelected =
          c.latestEventDate.slice(0, 10) >= recentArchiveCutoff ||
          c.ehr_case_id === selectedCaseId;

        if (bucket === 'intake' && c.clinicalStatus !== 'new_intake') return false;
        if (bucket === 'urgent') {
          const isUrgent =
            c.clinicalStatus === 'missing_contact' ||
            ((c.clinicalStatus === 'preparing' || c.clinicalStatus === 'ready_confirmed') &&
              (c.readiness.level === 'critical' ||
                c.readiness.level === 'at_risk' ||
                (c.readiness.daysUntilPlan !== null && c.readiness.daysUntilPlan <= 3)));
          if (!isUrgent) return false;
        }
        if (
          bucket === 'preparing' &&
          c.clinicalStatus !== 'preparing' &&
          c.clinicalStatus !== 'ready_confirmed'
        ) {
          return false;
        }
        if (bucket === 'waitlist' && c.clinicalStatus !== 'needs_stabilization') {
          return false;
        }
        if (bucket === 'archive' && (!isArchiveItem || (!q && !isRecentOrSelected))) {
          return false;
        }
        if (bucket === 'all' && !q && isArchiveItem && !isRecentOrSelected) {
          return false;
        }

        if (q) {
          const hay = [
            c.patientName,
            c.ehr_case_id,
            String(c.emias_id ?? ''),
            c.hosp_plan_diag ?? '',
            c.diagName,
            c.referOrgName,
            c.queue_num ?? '',
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const da = a.readiness.daysUntilPlan ?? 999;
        const db = b.readiness.daysUntilPlan ?? 999;
        return da - db;
      });
  }, [scopedCases, bucket, searchQuery, recentArchiveCutoff, selectedCaseId]);

  const prevSyncedIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!selectedCaseId || selectedCaseId === prevSyncedIdRef.current) return;
    prevSyncedIdRef.current = selectedCaseId;
    const target = scopedCases.find((c) => c.ehr_case_id === selectedCaseId);
    if (!target) return;

    const targetBucket: WorkdayBucket =
      target.clinicalStatus === 'new_intake'
        ? 'intake'
        : target.clinicalStatus === 'needs_stabilization'
        ? 'waitlist'
        : target.clinicalStatus === 'preparing' || target.clinicalStatus === 'ready_confirmed'
        ? 'preparing'
        : 'archive';

    if (bucket !== 'all' && bucket !== targetBucket) {
      const inUrgent =
        bucket === 'urgent' &&
        (target.clinicalStatus === 'missing_contact' ||
          ((target.clinicalStatus === 'preparing' || target.clinicalStatus === 'ready_confirmed') &&
            (target.readiness.level === 'critical' ||
              target.readiness.level === 'at_risk' ||
              (target.readiness.daysUntilPlan !== null && target.readiness.daysUntilPlan <= 3))));
      if (!inUrgent) {
        setBucket(targetBucket);
      }
    }
    setSearchQuery('');
  }, [selectedCaseId, scopedCases, bucket]);

  const activeCase: PatientCase | null = useMemo(() => {
    if (selectedCaseId) {
      const found = filteredQueue.find((c) => c.ehr_case_id === selectedCaseId);
      if (found) return found;
      const inScoped = scopedCases.find((c) => c.ehr_case_id === selectedCaseId);
      if (inScoped) return inScoped;
    }
    return filteredQueue[0] ?? null;
  }, [filteredQueue, scopedCases, selectedCaseId]);

  const activeDeptSlots = useMemo(() => {
    if (!activeCase?.hosp_plan_department) return [];
    return capacityCells.filter(
      (cell) => cell.department === activeCase.hosp_plan_department
    );
  }, [capacityCells, activeCase]);

  const defaultSuggestedDate = useMemo(() => {
    if (!activeCase) return addDaysIso(simNowIso, 4);
    const estReady = activeCase.readiness.estimatedReadyDate ?? simNowIso.slice(0, 10);
    const openSlot = activeDeptSlots.find(
      (slot) => slot.freeOrSlots > 0 && slot.date >= estReady
    );
    if (openSlot) return openSlot.date;
    return addDaysIso(estReady, 1);
  }, [activeCase, activeDeptSlots, simNowIso]);

  const effectiveTargetDate = pickedDate || defaultSuggestedDate;
  const journeyStep = activeCase ? getJourneyStepIndex(activeCase) : 1;

  return (
    <div className="space-y-5">
      {/* Top Flow Buckets & Doctor Filter */}
      <section
        aria-label="Потоки приема"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Прием хирурга КДО
            </h1>
            <InfoTooltip text="Выберите поток пациентов, оцените готовность обследований, назначьте дату по свободным операционным или переведите в лист ожидания." />
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {scopedCases.length} пациентов в выборке
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {(
            [
              {
                key: 'intake' as WorkdayBucket,
                title: 'Прием',
                hint: 'Новые направления из поликлиник. Нужно решение врача и дата.',
                count: bucketCounts.intake,
                accent: 'text-sky-700 dark:text-sky-400',
              },
              {
                key: 'urgent' as WorkdayBucket,
                title: 'Срочные',
                hint: 'До операции не больше 3 дней, анализы не готовы или нет связи.',
                count: bucketCounts.urgent,
                accent: 'text-red-700 dark:text-red-400',
              },
              {
                key: 'preparing' as WorkdayBucket,
                title: 'Готовятся',
                hint: 'Дата назначена. Пациент сдает обследования.',
                count: bucketCounts.preparing,
                accent: 'text-teal-700 dark:text-teal-400',
              },
              {
                key: 'waitlist' as WorkdayBucket,
                title: 'Лист ожидания',
                hint: 'Ожидают назначения даты после дообследования или коррекции состояния.',
                count: bucketCounts.waitlist,
                accent: 'text-amber-700 dark:text-amber-400',
              },
              {
                key: 'archive' as WorkdayBucket,
                title: 'Архив',
                hint: 'Переданы в приемное отделение или направления закрыты.',
                count: bucketCounts.archive,
                accent: 'text-slate-500 dark:text-slate-400',
              },
              {
                key: 'all' as WorkdayBucket,
                title: 'Все',
                hint: 'Полный список по выбранному отделению и врачу.',
                count: bucketCounts.all,
                accent: 'text-slate-900 dark:text-slate-100',
              },
            ] as const
          ).map((item) => {
            const active = bucket === item.key;
            return (
              <button
                key={item.key}
                type="button"
                title={item.hint}
                onClick={() => {
                  setBucket(item.key);
                  setPickedDate('');
                  setCustomNote('');
                }}
                className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border text-left transition-colors whitespace-nowrap ${
                  active
                    ? 'border-teal-600 bg-teal-50/80 dark:bg-teal-950/35 dark:border-teal-500'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 hover:bg-slate-100/80 dark:hover:bg-slate-800/40'
                }`}
              >
                <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                  {item.title}
                </span>
                <span className={`text-base font-bold tabular-nums shrink-0 ${item.accent}`}>
                  {item.count}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Queue */}
        <section
          aria-label="Список пациентов"
          className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
        >
          <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                Пациенты ({filteredQueue.length})
              </h2>
              <InfoTooltip text="Список отсортирован по ближайшей дате госпитализации." />
            </div>

            <div className="relative flex items-center">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ФИО, ЕМИАС, МКБ-10"
                className="w-full pl-8 pr-8 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Очистить поиск"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-[760px] overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
            {filteredQueue.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Пациенты не найдены
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setBucket('all');
                  }}
                  className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
                >
                  Показать всех
                </button>
              </div>
            ) : (
              filteredQueue.map((c) => {
                const isSelected = activeCase?.ehr_case_id === c.ehr_case_id;
                return (
                  <button
                    key={c.ehr_case_id}
                    type="button"
                    onClick={() => {
                      setSelectedCaseId(c.ehr_case_id);
                      setPickedDate('');
                      setCustomNote('');
                    }}
                    className={`w-full text-left px-4 py-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-600 ${
                      isSelected
                        ? 'bg-teal-50/75 dark:bg-teal-950/35'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {c.patientName}
                          </span>
                          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                            {[
                              c.age !== null ? `${c.age}` : '',
                              c.sex === '1' ? 'М' : c.sex === '2' ? 'Ж' : '',
                            ]
                              .filter(Boolean)
                              .join(' ')}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                          <span className="font-semibold text-slate-700 dark:text-slate-300">
                            {c.hosp_plan_diag ?? '—'}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span>{c.referOrgName}</span>
                        </p>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {c.hosp_plan_dt ? formatDayMonthRu(c.hosp_plan_dt) : '—'}
                        </div>
                        {c.readiness.level === 'critical' ? (
                          <div className="text-[10px] font-semibold text-red-700 dark:text-red-400">
                            Срыв срока
                          </div>
                        ) : c.readiness.level === 'at_risk' ? (
                          <div className="text-[10px] font-medium text-amber-700 dark:text-amber-400">
                            Запас 0–1 дн.
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {c.orSlotCode ??
                              (c.clinicalStatus === 'needs_stabilization'
                                ? 'Лист ожидания'
                                : 'Без ОП')}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
                      <span
                        className={`inline-flex items-center gap-1 font-medium min-w-0 truncate ${CLINICAL_STATUS_TEXT_CLASS[c.clinicalStatus]}`}
                      >
                        <ClinicalStatusIcon status={c.clinicalStatus} />
                        <span className="truncate">{CLINICAL_STATUS_LABEL[c.clinicalStatus]}</span>
                      </span>
                      <span
                        className={`tabular-nums text-xs font-semibold shrink-0 ${
                          c.readiness.level === 'critical'
                            ? 'text-red-700 dark:text-red-400'
                            : c.readiness.level === 'at_risk'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {c.readiness.completedCount}/{c.readiness.totalCount}
                      </span>
                    </div>

                    <div className="mt-1.5 h-1 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-200 ${READINESS_BAR_CLASS[c.readiness.level]}`}
                        style={{ width: `${c.readiness.completionPct}%` }}
                      />
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right Workspace */}
        <section
          aria-label="Карточка пациента"
          className="lg:col-span-8 space-y-5"
        >
          {!activeCase ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Выберите пациента слева
              </p>
            </div>
          ) : (
            <>
              {/* 1. Patient Summary & Readiness */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <div className="grid grid-cols-4 gap-2 pb-1">
                  {[
                    'Прием КДО',
                    'Дата операции',
                    'Обследования',
                    'Приемное',
                  ].map((label, idx) => {
                    const stepNum = idx + 1;
                    const done = stepNum < journeyStep;
                    const current = stepNum === journeyStep;
                    return (
                      <div key={label} className="space-y-1">
                        <div
                          className={`h-1 rounded-full transition-colors ${
                            current
                              ? 'bg-teal-600 dark:bg-teal-400'
                              : done
                              ? 'bg-emerald-500 dark:bg-emerald-600'
                              : 'bg-slate-200 dark:bg-slate-800'
                          }`}
                        />
                        <div
                          className={`text-[11px] truncate ${
                            current
                              ? 'font-semibold text-teal-800 dark:text-teal-300'
                              : done
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {label}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-5">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${CLINICAL_STATUS_TEXT_CLASS[activeCase.clinicalStatus]}`}
                      >
                        <ClinicalStatusIcon status={activeCase.clinicalStatus} />
                        <span>{CLINICAL_STATUS_LABEL[activeCase.clinicalStatus]}</span>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{activeCase.emias_id ?? '—'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{activeCase.queue_num ?? '—'}</span>
                    </div>

                    <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                      {activeCase.patientName}{' '}
                      {(activeCase.age !== null || activeCase.sex) && (
                        <span className="text-sm font-normal text-slate-500 dark:text-slate-400">
                          {[
                            activeCase.age !== null ? `${activeCase.age} л.` : '',
                            activeCase.sex === '1'
                              ? 'М'
                              : activeCase.sex === '2'
                              ? 'Ж'
                              : '',
                          ]
                            .filter(Boolean)
                            .join(', ')}
                        </span>
                      )}
                    </h2>

                    <p className="text-sm text-slate-800 dark:text-slate-200">
                      <span className="font-semibold">{activeCase.hosp_plan_diag ?? '—'}</span>
                      <span aria-hidden="true"> — </span>
                      <span>{activeCase.diagName}</span>
                    </p>

                    <div className="pt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span>{activeCase.referOrgName}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {activeCase.pay_type ?? '—'}
                        {activeCase.vmp === 'Да' && activeCase.vmp_num
                          ? ` (${activeCase.vmp_num})`
                          : ''}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{activeCase.hosp_plan_department ?? '—'}</span>
                    </div>

                    {activeCase.clinicalReason && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 pt-0.5">
                        {activeCase.clinicalReason}
                      </p>
                    )}
                  </div>

                  {/* Compact Readiness Box */}
                  <div className="xl:w-72 shrink-0 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2.5">
                    <div
                      className={`flex items-center gap-1.5 text-xs font-semibold ${READINESS_TEXT_CLASS[activeCase.readiness.level]}`}
                    >
                      <ReadinessIcon level={activeCase.readiness.level} />
                      <span>{READINESS_LABEL[activeCase.readiness.level]}</span>
                    </div>

                    <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                      <div>
                        <dt className="text-slate-500 dark:text-slate-400">План</dt>
                        <dd className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {activeCase.hosp_plan_dt
                            ? `${formatDayMonthRu(activeCase.hosp_plan_dt)} · ${activeCase.orSlotCode ?? 'ОП'}`
                            : '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500 dark:text-slate-400">Готовность</dt>
                        <dd className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {activeCase.readiness.estimatedReadyDate
                            ? formatDayMonthRu(activeCase.readiness.estimatedReadyDate)
                            : '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500 dark:text-slate-400">До даты</dt>
                        <dd className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {activeCase.readiness.daysUntilPlan !== null
                            ? `${activeCase.readiness.daysUntilPlan} дн.`
                            : '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500 dark:text-slate-400">Запас</dt>
                        <dd
                          className={`font-semibold tabular-nums ${READINESS_TEXT_CLASS[activeCase.readiness.level]}`}
                        >
                          {activeCase.readiness.marginDays !== null
                            ? `${activeCase.readiness.marginDays > 0 ? '+' : ''}${activeCase.readiness.marginDays} дн.`
                            : `${activeCase.readiness.requiredDays} дн.`}
                        </dd>
                      </div>
                    </dl>
                  </div>
                </div>
              </div>

              {/* 2. Decision Desk */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Решение врача
                    </h3>
                    <InfoTooltip text="Назначьте дату по свободным операционным и койкам, переведите пациента в лист ожидания или закройте направление. Запись сразу попадает в ЛОГ." />
                  </div>

                  <div className="inline-flex p-0.5 bg-slate-100 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setDecisionTab('schedule')}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        decisionTab === 'schedule'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      Назначить дату
                    </button>
                    <button
                      type="button"
                      onClick={() => setDecisionTab('waitlist')}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        decisionTab === 'waitlist'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      Лист ожидания
                    </button>
                    <button
                      type="button"
                      onClick={() => setDecisionTab('outcome')}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        decisionTab === 'outcome'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      Статус и исход
                    </button>
                  </div>
                </div>

                <div className="p-5 space-y-4">
                  {decisionTab === 'schedule' && (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {activeDeptSlots[0]?.orBlockName ?? 'Оперблок'}
                        </span>
                        <span className="tabular-nums">
                          Готовность обследований: {formatShortDateRu(activeCase.readiness.estimatedReadyDate)}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                        {activeDeptSlots.map((slot) => {
                          const isPicked = effectiveTargetDate === slot.date;
                          const freeBeds = Math.max(0, slot.bedsTotal - slot.bedsPlanned);
                          const readyByDate =
                            !activeCase.readiness.estimatedReadyDate ||
                            slot.date >= activeCase.readiness.estimatedReadyDate;
                          const isFull = slot.freeOrSlots === 0;

                          return (
                            <button
                              key={slot.date}
                              type="button"
                              onClick={() => setPickedDate(slot.date)}
                              className={`text-left p-2.5 rounded-lg border transition-colors ${
                                isPicked
                                  ? 'border-teal-600 bg-teal-50/80 dark:bg-teal-950/45 dark:border-teal-400 ring-1 ring-teal-600'
                                  : isFull
                                  ? 'border-red-200 dark:border-red-900/60 bg-red-50/40 dark:bg-red-950/20'
                                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                              }`}
                            >
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-bold tabular-nums text-slate-900 dark:text-slate-100">
                                  {formatDayMonthRu(slot.date)}
                                </span>
                                <span className="text-slate-400">
                                  {formatWeekdayShortRu(slot.date)}
                                </span>
                              </div>
                              <div className="mt-1 text-[11px] tabular-nums">
                                <span
                                  className={
                                    isFull
                                      ? 'text-red-700 dark:text-red-400 font-semibold'
                                      : 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                  }
                                >
                                  ОП {slot.freeOrSlots}/{slot.orSlotsTotal}
                                </span>
                                <span className="text-slate-400 mx-1">·</span>
                                <span className="text-slate-500 dark:text-slate-400 inline-flex items-center gap-0.5">
                                  <BedDouble className="w-3 h-3" aria-hidden="true" />
                                  {freeBeds}
                                </span>
                              </div>
                              <div
                                className={`mt-0.5 text-[10px] font-medium ${
                                  readyByDate
                                    ? 'text-teal-700 dark:text-teal-400'
                                    : 'text-amber-700 dark:text-amber-400'
                                }`}
                              >
                                {readyByDate ? 'Успевает' : 'Не успевает'}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
                        <div className="md:col-span-3">
                          <input
                            id="kdo-date-input"
                            aria-label="Плановая дата"
                            type="date"
                            value={effectiveTargetDate}
                            onChange={(e) => setPickedDate(e.target.value)}
                            className="w-full px-3 py-2 text-xs tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                          />
                        </div>
                        <div className="md:col-span-5">
                          <input
                            id="kdo-schedule-note"
                            aria-label="Примечание"
                            type="text"
                            value={customNote}
                            onChange={(e) => setCustomNote(e.target.value)}
                            placeholder="Примечание"
                            className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                          />
                        </div>
                        <div className="md:col-span-4">
                          <button
                            type="button"
                            disabled={!effectiveTargetDate || activeCase.clinicalStatus === 'admitted'}
                            onClick={() => {
                              applyClinicalDecision(activeCase.ehr_case_id, {
                                action: 'approve_and_schedule',
                                targetDate: effectiveTargetDate,
                                reason:
                                  customNote ||
                                  `Назначена операция на ${formatShortDateRu(effectiveTargetDate)}`,
                              });
                              setPickedDate('');
                              setCustomNote('');
                            }}
                            className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg transition-colors whitespace-nowrap"
                          >
                            <CalendarCheck className="w-4 h-4" aria-hidden="true" />
                            <span>Назначить {formatDayMonthRu(effectiveTargetDate)}</span>
                          </button>
                        </div>
                      </div>
                    </>
                  )}

                  {decisionTab === 'waitlist' && (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                        <span>Причина перевода в лист ожидания</span>
                        <InfoTooltip text="Плановая дата и место в оперблоке снимаются. Пациент остается в листе ожидания до готовности." />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {WAITLIST_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setWaitlistReason(preset)}
                            className={`text-left px-3 py-2 rounded-lg border text-xs transition-colors ${
                              waitlistReason === preset
                                ? 'border-amber-600 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 font-medium'
                                : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <input
                          type="text"
                          value={customNote}
                          onChange={(e) => setCustomNote(e.target.value)}
                          placeholder="Примечание"
                          className="flex-1 min-w-[200px] px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                        />
                        <button
                          type="button"
                          disabled={
                            activeCase.clinicalStatus === 'admitted' ||
                            activeCase.clinicalStatus === 'declined_other'
                          }
                          onClick={() => {
                            applyClinicalDecision(activeCase.ehr_case_id, {
                              action: 'hold_stabilization',
                              reason: customNote || waitlistReason,
                            });
                            setPickedDate('');
                            setCustomNote('');
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-600 hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg transition-colors whitespace-nowrap"
                        >
                          <PauseCircle className="w-4 h-4" aria-hidden="true" />
                          <span>
                            {activeCase.clinicalStatus === 'needs_stabilization'
                              ? 'Обновить причину'
                              : 'В лист ожидания'}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}

                  {decisionTab === 'outcome' && (
                    <div className="space-y-3.5">
                      <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                        <button
                          type="button"
                          disabled={
                            !activeCase.hosp_plan_dt ||
                            activeCase.clinicalStatus === 'ready_confirmed' ||
                            activeCase.clinicalStatus === 'admitted' ||
                            activeCase.clinicalStatus === 'declined_other'
                          }
                          onClick={() =>
                            applyClinicalDecision(activeCase.ehr_case_id, {
                              action: 'mark_confirmed',
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg transition-colors whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Подтвердил явку</span>
                        </button>

                        <button
                          type="button"
                          disabled={
                            activeCase.clinicalStatus === 'admitted' ||
                            activeCase.clinicalStatus === 'declined_other'
                          }
                          onClick={() =>
                            applyClinicalDecision(activeCase.ehr_case_id, {
                              action: 'send_to_po',
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-teal-700 hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg transition-colors whitespace-nowrap"
                        >
                          <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Передать в ПО</span>
                        </button>

                        <button
                          type="button"
                          disabled={
                            activeCase.clinicalStatus === 'admitted' ||
                            activeCase.clinicalStatus === 'declined_other' ||
                            activeCase.clinicalStatus === 'missing_contact'
                          }
                          onClick={() =>
                            applyClinicalDecision(activeCase.ehr_case_id, {
                              action: 'mark_missing',
                              freeOrSlot: freeOrOnMissing,
                              reason: customNote || 'Не отвечает на звонки',
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
                        >
                          <PhoneOff className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Нет связи</span>
                        </button>

                        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer ml-auto">
                          <input
                            type="checkbox"
                            checked={freeOrOnMissing}
                            onChange={(e) => setFreeOrOnMissing(e.target.checked)}
                            className="rounded border-slate-300 text-teal-700"
                          />
                          <span>Освободить место в ОП</span>
                        </label>
                      </div>

                      <div className="space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {OUTCOME_PRESETS.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setOutcomeReason(preset)}
                              className={`text-left px-3 py-2 rounded-lg border text-xs transition-colors ${
                                outcomeReason === preset
                                  ? 'border-red-600 bg-red-50/70 dark:bg-red-950/30 text-red-900 dark:text-red-200 font-medium'
                                  : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                              }`}
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                        <div className="flex flex-wrap items-center gap-2.5 pt-1">
                          <input
                            type="text"
                            value={customNote}
                            onChange={(e) => setCustomNote(e.target.value)}
                            placeholder="Уточнение причины"
                            className="flex-1 min-w-[200px] px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                          />
                          <button
                            type="button"
                            disabled={
                              activeCase.clinicalStatus === 'admitted' ||
                              activeCase.clinicalStatus === 'declined_other'
                            }
                            onClick={() => {
                              applyClinicalDecision(activeCase.ehr_case_id, {
                                action: 'mark_declined',
                                reason: customNote || outcomeReason,
                              });
                              setPickedDate('');
                              setCustomNote('');
                            }}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
                          >
                            <UserX className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Закрыть направление</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* 3. Pre-Op Checklist */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Обследования
                    </h3>
                    <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {activeCase.readiness.completedCount}/{activeCase.readiness.totalCount}
                    </span>
                    <InfoTooltip text={`Готово ${activeCase.readiness.completionPct}%. Срок на оставшиеся обследования: ${activeCase.readiness.requiredDays} дн. Годность проверяется к дате операции.`} />
                  </div>
                  <button
                    type="button"
                    disabled={
                      activeCase.readiness.completedCount === activeCase.readiness.totalCount &&
                      activeCase.readiness.expiringBeforePlan.length === 0
                    }
                    onClick={() => markAllChecklistReady(activeCase.ehr_case_id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Отметить все готовым</span>
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/50">
                        <th className="py-2 px-5 font-medium">Название</th>
                        <th className="py-2 px-3 font-medium text-right">Годен до</th>
                        <th className="py-2 px-5 font-medium text-right">Статус</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                      {activeCase.checklist.map((item) => {
                        const simToday = simNowIso.slice(0, 10);
                        const isExpiredByDate =
                          item.status === 'expired' ||
                          (item.status === 'done' &&
                            Boolean(item.expiresAt && item.expiresAt < simToday));
                        const expiresBeforePlan =
                          item.status === 'done' &&
                          activeCase.readiness.expiringBeforePlan.includes(item.title);
                        return (
                          <tr
                            key={item.id}
                            className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                          >
                            <td className="py-2.5 px-5">
                              <div className="flex items-center gap-2 text-xs">
                                <span className="font-medium text-slate-900 dark:text-slate-100">
                                  {item.title}
                                </span>
                                <span className="text-[11px] text-slate-400 dark:text-slate-500 hidden sm:inline">
                                  {CATEGORY_LABEL[item.category]} · {item.turnaroundDays} дн.
                                </span>
                                {(expiresBeforePlan || isExpiredByDate) && (
                                  <InfoTooltip
                                    label="Срок годности"
                                    text={
                                      isExpiredByDate
                                        ? 'Срок действия результата истек. Нужна повторная сдача.'
                                        : 'Срок действия результата закончится раньше даты операции. Нужна повторная сдача.'
                                    }
                                  />
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-xs tabular-nums text-right whitespace-nowrap">
                              {item.expiresAt ? (
                                <span
                                  className={
                                    expiresBeforePlan || isExpiredByDate
                                      ? 'text-red-700 dark:text-red-400 font-semibold'
                                      : 'text-slate-700 dark:text-slate-300'
                                  }
                                >
                                  {formatShortDateRu(item.expiresAt)}
                                </span>
                              ) : (
                                <span className="text-slate-400 dark:text-slate-600">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-5 text-right">
                              <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-950 rounded-md">
                                {(
                                  [
                                    ['not_started', 'Нет'],
                                    ['in_progress', 'В работе'],
                                    ['done', 'Готово'],
                                    ['expired', 'Истек'],
                                  ] as Array<[CheckItemStatus, string]>
                                ).map(([st, label]) => {
                                  const active = item.status === st;
                                  let activeClass =
                                    'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs';
                                  if (active && st === 'done') {
                                    activeClass = 'bg-emerald-600 text-white';
                                  } else if (active && st === 'in_progress') {
                                    activeClass = 'bg-amber-600 text-white';
                                  } else if (active && st === 'expired') {
                                    activeClass = 'bg-red-600 text-white';
                                  }

                                  return (
                                    <button
                                      key={st}
                                      type="button"
                                      onClick={() =>
                                        updateChecklistStatus(activeCase.ehr_case_id, item.id, st)
                                      }
                                      className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                                        active
                                          ? activeClass
                                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                                      }`}
                                    >
                                      {label}
                                    </button>
                                  );
                                })}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 4. Compact Scrollable Event Timeline */}
              <PatientEventTimeline patientCase={activeCase} />
            </>
          )}
        </section>
      </div>
    </div>
  );
};
