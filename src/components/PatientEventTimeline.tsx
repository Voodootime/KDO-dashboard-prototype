import React, { useMemo, useState } from 'react';
import {
  CalendarCheck,
  CalendarClock,
  CalendarX2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  RotateCcw,
  UserPlus,
  UserX,
  XCircle,
} from 'lucide-react';
import { DOCTORS, EVENT_MEANINGS } from '../data/referenceData';
import { LogEvent, LogEventType, PatientCase } from '../types/log';
import {
  formatDateTimeRu,
  formatDayMonthRu,
  formatShortDateRu,
  formatTimeRu,
  pluralizeRu,
} from '../utils/formatters';
import { InfoTooltip } from './InfoTooltip';

type TimelineSortOrder = 'desc' | 'asc';

interface EnrichedTimelineItem {
  key: string;
  event: LogEvent;
  chronoIndex: number;
  deltaLabel: string;
  planSummary: string | null;
  actorLabel: string | null;
  retroNote: string | null;
}

const DOCTOR_NAME_MAP = new Map(DOCTORS.map((d) => [d.id, d.name]));

const OPERATOR_LABELS: Record<string, string> = {
  REG_7710: 'Регистратура 7710',
  REG_7742: 'Регистратура 7742',
  KDO_ADMIN_04: 'Администратор КДО',
};

function resolveActor(empId: string | null): string | null {
  if (!empId) return null;
  return DOCTOR_NAME_MAP.get(empId) ?? OPERATOR_LABELS[empId] ?? empId;
}

function formatDurationBetween(prevIso: string, currIso: string): string {
  const prevMs = Date.parse(prevIso);
  const currMs = Date.parse(currIso);
  if (Number.isNaN(prevMs) || Number.isNaN(currMs)) return '—';
  const diffMin = Math.max(0, Math.round((currMs - prevMs) / 60000));
  if (diffMin < 1) return '< 1 мин';
  if (diffMin < 60) return `+${diffMin} мин`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return `+${diffHours} ч`;
  const diffDays = Math.round(diffHours / 24);
  return `+${diffDays} дн.`;
}

function getEventNodeVisual(type: LogEventType): {
  icon: React.ReactNode;
  nodeClass: string;
  titleClass: string;
} {
  switch (type) {
    case 'Добавлен в ЛОГ':
      return {
        icon: <UserPlus className="w-3 h-3" aria-hidden="true" />,
        nodeClass:
          'bg-sky-50 dark:bg-sky-950/60 border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-300',
        titleClass: 'text-slate-900 dark:text-slate-100',
      };
    case 'Запланирован в ЛОГ':
      return {
        icon: <CalendarCheck className="w-3 h-3" aria-hidden="true" />,
        nodeClass:
          'bg-teal-50 dark:bg-teal-950/60 border-teal-300 dark:border-teal-700 text-teal-700 dark:text-teal-300',
        titleClass: 'text-teal-900 dark:text-teal-200',
      };
    case 'Внесены изменения':
      return {
        icon: <CalendarClock className="w-3 h-3" aria-hidden="true" />,
        nodeClass:
          'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300',
        titleClass: 'text-slate-900 dark:text-slate-100',
      };
    case 'Создано обращение в ПО':
      return {
        icon: <CheckCircle2 className="w-3 h-3" aria-hidden="true" />,
        nodeClass:
          'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300',
        titleClass: 'text-emerald-900 dark:text-emerald-200',
      };
    case 'Вернулся в ПО':
      return {
        icon: <RotateCcw className="w-3 h-3" aria-hidden="true" />,
        nodeClass:
          'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300',
        titleClass: 'text-amber-900 dark:text-amber-200',
      };
    case 'Отмена запланированной госпитализации':
      return {
        icon: <XCircle className="w-3 h-3" aria-hidden="true" />,
        nodeClass:
          'bg-red-50 dark:bg-red-950/60 border-red-300 dark:border-red-700 text-red-700 dark:text-red-300',
        titleClass: 'text-red-800 dark:text-red-300',
      };
    case 'Удаление плановой даты':
      return {
        icon: <CalendarX2 className="w-3 h-3" aria-hidden="true" />,
        nodeClass:
          'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300',
        titleClass: 'text-amber-900 dark:text-amber-200',
      };
    case 'Удален из ЛОГ':
      return {
        icon: <UserX className="w-3 h-3" aria-hidden="true" />,
        nodeClass:
          'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300',
        titleClass: 'text-slate-700 dark:text-slate-300',
      };
  }
}

export const PatientEventTimeline: React.FC<{ patientCase: PatientCase }> = ({
  patientCase,
}) => {
  const [sortOrder, setSortOrder] = useState<TimelineSortOrder>('desc');
  const [isExpandedHeight, setIsExpandedHeight] = useState<boolean>(false);
  const [expandedEventKey, setExpandedEventKey] = useState<string | null>(null);

  const enrichedChrono = useMemo<EnrichedTimelineItem[]>(() => {
    const sorted = [...patientCase.events].sort((a, b) => {
      const cmpDate = a.event_date.localeCompare(b.event_date);
      if (cmpDate !== 0) return cmpDate;
      return a.row_ts.localeCompare(b.row_ts);
    });

    return sorted.map((ev, idx) => {
      const prev = idx > 0 ? sorted[idx - 1] : null;
      const deltaLabel = prev
        ? formatDurationBetween(prev.event_date, ev.event_date)
        : 'Старт';

      const prevPlan = prev?.hosp_plan_dt?.slice(0, 10) ?? null;
      const currPlan = ev.hosp_plan_dt?.slice(0, 10) ?? null;
      let planSummary: string | null = null;

      if (ev.event === 'Удаление плановой даты' && prevPlan) {
        planSummary = `Снята дата ${formatDayMonthRu(prevPlan)}`;
      } else if (prevPlan && currPlan && prevPlan !== currPlan) {
        planSummary = `Дата ${formatDayMonthRu(prevPlan)} → ${formatDayMonthRu(currPlan)}`;
      } else if (!prevPlan && currPlan) {
        planSummary = `План ${formatShortDateRu(currPlan)}`;
      } else if (currPlan && ev.event === 'Запланирован в ЛОГ') {
        planSummary = `План ${formatShortDateRu(currPlan)}`;
      }

      const evDay = ev.event_date.slice(0, 10);
      const rowDay = ev.row_ts.slice(0, 10);
      const retroNote =
        rowDay > evDay ? `запись в ЛОГ ${formatDayMonthRu(rowDay)}` : null;

      return {
        key: `${patientCase.ehr_case_id}-${ev.event_date}-${ev.row_ts}-${idx}`,
        event: ev,
        chronoIndex: idx + 1,
        deltaLabel,
        planSummary,
        actorLabel: resolveActor(ev.emp_id_changed),
        retroNote,
      };
    });
  }, [patientCase.events]);

  const displayedItems = useMemo(() => {
    return sortOrder === 'desc' ? [...enrichedChrono].reverse() : enrichedChrono;
  }, [enrichedChrono, sortOrder]);

  const totalDurationLabel = useMemo(() => {
    if (enrichedChrono.length < 2) return null;
    const first = enrichedChrono[0].event.event_date;
    const last = enrichedChrono[enrichedChrono.length - 1].event.event_date;
    const ms = Date.parse(last) - Date.parse(first);
    if (Number.isNaN(ms) || ms <= 0) return null;
    const days = Math.floor(ms / 86400000);
    return days >= 1 ? `${days} дн. в пути` : '< 1 дн. в пути';
  }, [enrichedChrono]);

  const activeYear = patientCase.latestEventDate.slice(0, 4);

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
      {/* Header */}
      <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              История пациента
            </h3>
            <InfoTooltip text="Хронологическая лента событий из журнала ЛОГ по данному случаю. Нажмите на событие, чтобы посмотреть детали записи." />
          </div>
          <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>
              {enrichedChrono.length}{' '}
              {pluralizeRu(enrichedChrono.length, 'событие', 'события', 'событий')}
            </span>
            {totalDurationLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span>{totalDurationLabel}</span>
              </>
            )}
            {patientCase.rescheduleCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {patientCase.rescheduleCount}{' '}
                  {pluralizeRu(patientCase.rescheduleCount, 'перенос', 'переноса', 'переносов')}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="Порядок событий"
            className="inline-flex p-0.5 bg-slate-100 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800"
          >
            <button
              type="button"
              onClick={() => setSortOrder('desc')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                sortOrder === 'desc'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Сначала новые
            </button>
            <button
              type="button"
              onClick={() => setSortOrder('asc')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                sortOrder === 'asc'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Сначала ранние
            </button>
          </div>

          {enrichedChrono.length > 3 && (
            <button
              type="button"
              onClick={() => setIsExpandedHeight((v) => !v)}
              title={
                isExpandedHeight
                  ? 'Вернуть компактную прокрутку'
                  : 'Раскрыть всю высоту ленты'
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {isExpandedHeight ? (
                <>
                  <Minimize2 className="w-3 h-3" aria-hidden="true" />
                  <span className="hidden sm:inline">Компактно</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3 h-3" aria-hidden="true" />
                  <span className="hidden sm:inline">Развернуть</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Timeline Viewport */}
      {displayedItems.length === 0 ? (
        <div className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400 text-center">
          События по пациенту отсутствуют
        </div>
      ) : (
        <div
          className={`px-5 py-4 ${
            isExpandedHeight ? '' : 'max-h-[268px] overflow-y-auto'
          }`}
        >
          <ol className="space-y-0">
            {displayedItems.map((item, idx) => {
              const { event: ev, deltaLabel, planSummary, actorLabel, retroNote } = item;
              const isFirstRow = idx === 0;
              const isLastRow = idx === displayedItems.length - 1;
              const isOpen = expandedEventKey === item.key;
              const visual = getEventNodeVisual(ev.event);
              const evYear = ev.event_date.slice(0, 4);
              const dateLabel =
                evYear === activeYear
                  ? formatDayMonthRu(ev.event_date)
                  : formatShortDateRu(ev.event_date);

              return (
                <li key={item.key} className="flex items-stretch gap-3">
                  {/* Left Timestamp & Elapsed Interval */}
                  <div className="w-16 sm:w-20 shrink-0 pt-0.5 text-right tabular-nums">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 leading-tight">
                      {dateLabel}
                    </div>
                    <div className="text-[11px] text-slate-400 dark:text-slate-500 leading-tight mt-0.5">
                      {formatTimeRu(ev.event_date)}
                      <span aria-hidden="true"> · </span>
                      <span>{deltaLabel}</span>
                    </div>
                  </div>

                  {/* Center Vertical Rail & Node Marker */}
                  <div className="relative flex flex-col items-center w-6 shrink-0">
                    <div
                      className={`w-px flex-none h-1.5 ${
                        isFirstRow
                          ? 'bg-transparent'
                          : 'bg-slate-200 dark:bg-slate-800'
                      }`}
                    />
                    <div
                      className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 z-10 ${visual.nodeClass}`}
                    >
                      {visual.icon}
                    </div>
                    <div
                      className={`w-px flex-1 min-h-[14px] ${
                        isLastRow
                          ? 'bg-transparent'
                          : 'bg-slate-200 dark:bg-slate-800'
                      }`}
                    />
                  </div>

                  {/* Right Content */}
                  <div className={`flex-1 min-w-0 ${isLastRow ? 'pb-0.5' : 'pb-4'}`}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() =>
                        setExpandedEventKey((prev) =>
                          prev === item.key ? null : item.key
                        )
                      }
                      className="w-full text-left group rounded-lg px-2.5 py-1.5 -mx-2.5 -mt-1 hover:bg-slate-50 dark:hover:bg-slate-800/45 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                            <span className={`font-semibold ${visual.titleClass}`}>
                              {ev.event}
                            </span>
                            {planSummary && (
                              <span className="text-slate-600 dark:text-slate-300 tabular-nums">
                                · {planSummary}
                              </span>
                            )}
                            {ev.ward_name && (
                              <span className="text-slate-500 dark:text-slate-400">
                                · {ev.ward_name}
                              </span>
                            )}
                            {retroNote && (
                              <span className="text-amber-700 dark:text-amber-400 tabular-nums">
                                · {retroNote}
                              </span>
                            )}
                          </div>

                          {ev.description && (
                            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 leading-snug">
                              {ev.description}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0 pt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                          {actorLabel && (
                            <span className="hidden md:inline max-w-[130px] truncate">
                              {actorLabel}
                            </span>
                          )}
                          {isOpen ? (
                            <ChevronUp
                              className="w-3.5 h-3.5 text-slate-400"
                              aria-hidden="true"
                            />
                          ) : (
                            <ChevronDown
                              className="w-3.5 h-3.5 text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity"
                              aria-hidden="true"
                            />
                          )}
                        </div>
                      </div>
                    </button>

                    {isOpen && (
                      <div className="mt-1.5 px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] space-y-2">
                        <p className="text-slate-500 dark:text-slate-400">
                          {EVENT_MEANINGS[ev.event]}
                        </p>
                        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1.5 tabular-nums">
                          <div>
                            <dt className="text-slate-400 dark:text-slate-500">
                              Сотрудник
                            </dt>
                            <dd className="font-medium text-slate-800 dark:text-slate-200 truncate">
                              {actorLabel ?? '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-400 dark:text-slate-500">
                              Записано (row_ts)
                            </dt>
                            <dd className="font-medium text-slate-800 dark:text-slate-200">
                              {formatDateTimeRu(ev.row_ts)}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-400 dark:text-slate-500">
                              План госпитализации
                            </dt>
                            <dd className="font-medium text-slate-800 dark:text-slate-200">
                              {ev.hosp_plan_dt
                                ? formatShortDateRu(ev.hosp_plan_dt)
                                : '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-400 dark:text-slate-500">
                              Отделение
                            </dt>
                            <dd className="font-medium text-slate-800 dark:text-slate-200 truncate">
                              {ev.hosp_plan_department ?? '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-400 dark:text-slate-500">
                              Диагноз / оплата
                            </dt>
                            <dd className="font-medium text-slate-800 dark:text-slate-200 truncate">
                              {ev.hosp_plan_diag ?? '—'} · {ev.pay_type ?? '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-400 dark:text-slate-500">
                              Очередь / палата
                            </dt>
                            <dd className="font-medium text-slate-800 dark:text-slate-200 truncate">
                              {ev.queue_num ?? '—'}
                              {ev.ward_name ? ` · ${ev.ward_name}` : ''}
                            </dd>
                          </div>
                        </dl>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {/* Subtle Footer Case Identifier */}
      <div className="px-5 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex items-center justify-between text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
        <span>Случай: {patientCase.ehr_case_id}</span>
        <span>
          {patientCase.emias_id ? `ЕМИАС ${patientCase.emias_id}` : 'ЕМИАС —'}
        </span>
      </div>
    </div>
  );
};
