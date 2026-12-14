import React, { useMemo, useState } from 'react';
import { ArrowRight, CalendarRange, TrendingDown, TrendingUp } from 'lucide-react';
import { useLogDashboard } from '../context/LogDashboardContext';
import { DEPARTMENTS, DOCTORS } from '../data/referenceData';
import {
  computeDynamicsAnalysis,
  resolvePeriodRange,
} from '../engine/analyticsEngine';
import {
  DynamicsBucketPoint,
  MonthlySeasonalityPoint,
  PeriodPreset,
  TimeGranularity,
} from '../types/log';
import { formatRub, formatShortDateRu } from '../utils/formatters';
import { InfoTooltip } from './InfoTooltip';

type ChartMetricMode = 'flows' | 'rates' | 'waits';
type SeasonalitySubView = 'profile' | 'heatmap';

const PERIOD_PRESETS: Array<{ value: PeriodPreset; label: string }> = [
  { value: '30d', label: '30 дн.' },
  { value: '90d', label: '90 дн.' },
  { value: '180d', label: '6 мес.' },
  { value: '12m', label: '12 мес.' },
  { value: 'custom', label: 'Свой' },
];

function DeltaBadge({
  deltaAbs,
  deltaPct,
  suffix = '',
  invertGood = false,
  useAbsOnly = false,
}: {
  deltaAbs: number;
  deltaPct: number | null;
  suffix?: string;
  invertGood?: boolean;
  useAbsOnly?: boolean;
}) {
  if (deltaAbs === 0) {
    return (
      <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500">
        0{suffix}
      </span>
    );
  }
  const isPositive = deltaAbs > 0;
  const isGood = invertGood ? !isPositive : isPositive;
  const colorClass = isGood
    ? 'text-emerald-700 dark:text-emerald-400'
    : 'text-red-700 dark:text-red-400';

  const display = useAbsOnly || deltaPct === null
    ? `${isPositive ? '+' : ''}${deltaAbs}${suffix}`
    : `${isPositive ? '+' : ''}${deltaPct}%`;

  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-mono tabular-nums font-medium ${colorClass}`}>
      {isPositive ? (
        <TrendingUp className="w-3 h-3 shrink-0" aria-hidden="true" />
      ) : (
        <TrendingDown className="w-3 h-3 shrink-0" aria-hidden="true" />
      )}
      <span>{display}</span>
    </span>
  );
}

function buildPolylinePath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

function buildAreaPath(
  points: Array<{ x: number; y: number }>,
  baseY: number
): string {
  if (points.length === 0) return '';
  const line = buildPolylinePath(points);
  const last = points[points.length - 1];
  const first = points[0];
  return `${line} L${last.x.toFixed(1)},${baseY.toFixed(1)} L${first.x.toFixed(1)},${baseY.toFixed(1)} Z`;
}

export const ExecutiveDynamicsView: React.FC = () => {
  const {
    facilityCases,
    filteredCases,
    filteredEvents,
    departmentFilter,
    setDepartmentFilter,
    doctorFilter,
    setDoctorFilter,
    periodPreset,
    setPeriodPreset,
    customDateRange,
    setCustomDateRange,
    timeGranularity,
    setTimeGranularity,
    simNowIso,
    setMode,
    setSelectedCaseId,
  } = useLogDashboard();

  const [chartMode, setChartMode] = useState<ChartMetricMode>('flows');
  const [seasonView, setSeasonView] = useState<SeasonalitySubView>('profile');
  const [hoveredBucketIdx, setHoveredBucketIdx] = useState<number | null>(null);
  const [pinnedBucketKey, setPinnedBucketKey] = useState<string | null>(null);
  const [hoveredSeasonIdx, setHoveredSeasonIdx] = useState<number | null>(null);
  const [hoveredHeatCell, setHoveredHeatCell] = useState<{
    dept: string;
    month: MonthlySeasonalityPoint;
  } | null>(null);
  const [breakdownOverride, setBreakdownOverride] = useState<'auto' | 'department' | 'doctor'>('auto');

  const selectedDoctor = useMemo(
    () => (doctorFilter !== 'all' ? DOCTORS.find((d) => d.id === doctorFilter) ?? null : null),
    [doctorFilter]
  );

  const activeRange = useMemo(
    () => resolvePeriodRange(periodPreset, simNowIso, customDateRange),
    [periodPreset, simNowIso, customDateRange]
  );

  const analysis = useMemo(
    () =>
      computeDynamicsAnalysis(
        facilityCases,
        filteredCases,
        filteredEvents,
        activeRange,
        timeGranularity,
        simNowIso,
        departmentFilter,
        doctorFilter,
        breakdownOverride === 'auto' ? undefined : breakdownOverride
      ),
    [
      facilityCases,
      filteredCases,
      filteredEvents,
      activeRange,
      timeGranularity,
      simNowIso,
      departmentFilter,
      doctorFilter,
      breakdownOverride,
    ]
  );

  const activeBucket: DynamicsBucketPoint | null = useMemo(() => {
    if (hoveredBucketIdx !== null && analysis.series[hoveredBucketIdx]) {
      return analysis.series[hoveredBucketIdx];
    }
    if (pinnedBucketKey) {
      const found = analysis.series.find((b) => b.key === pinnedBucketKey);
      if (found) return found;
    }
    return analysis.series[analysis.series.length - 1] ?? null;
  }, [analysis.series, hoveredBucketIdx, pinnedBucketKey]);

  const activeSeasonMonth: MonthlySeasonalityPoint | null = useMemo(() => {
    if (hoveredSeasonIdx !== null && analysis.seasonality[hoveredSeasonIdx]) {
      return analysis.seasonality[hoveredSeasonIdx];
    }
    return analysis.peakMonth ?? analysis.seasonality[0] ?? null;
  }, [analysis.seasonality, analysis.peakMonth, hoveredSeasonIdx]);

  const avgMonthlyFlow = useMemo(() => {
    const total = analysis.seasonality.reduce((s, m) => s + m.incoming, 0);
    return Math.round(total / 12);
  }, [analysis.seasonality]);

  const maxWeekdayVal = useMemo(() => {
    return Math.max(
      1,
      ...analysis.weekdays.map((w) => Math.max(w.incoming, w.admitted, w.cancellations))
    );
  }, [analysis.weekdays]);

  // SVG chart scaling
  const chartW = 920;
  const chartH = 272;
  const padL = 42;
  const padR = 42;
  const padT = 22;
  const padB = 34;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;
  const baseY = padT + plotH;

  const seriesCount = Math.max(1, analysis.series.length);
  const slotW = plotW / seriesCount;
  const labelStride = seriesCount > 18 ? Math.ceil(seriesCount / 12) : seriesCount > 12 ? 2 : 1;

  const maxFlowVal = useMemo(() => {
    const m = Math.max(
      1,
      ...analysis.series.map((p) => Math.max(p.incoming, p.admitted, p.cancelled))
    );
    return Math.ceil(m * 1.15);
  }, [analysis.series]);

  const maxWaitVal = useMemo(() => {
    const m = Math.max(35, ...analysis.series.map((p) => p.medianWaitDays));
    return Math.ceil(m * 1.12);
  }, [analysis.series]);

  const maxSeasonIndex = useMemo(() => {
    const m = Math.max(130, ...analysis.seasonality.map((s) => s.seasonalIndexPct));
    return Math.ceil(m / 10) * 10;
  }, [analysis.seasonality]);

  return (
    <div className="space-y-5">
      {/* Scope & Period Control Bar */}
      <section
        aria-label="Период и масштаб"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Scope Breadcrumbs */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                setDepartmentFilter('all');
                setDoctorFilter('all');
              }}
              className={`px-2.5 py-1 rounded-lg font-medium transition-colors whitespace-nowrap shrink-0 ${
                departmentFilter === 'all' && doctorFilter === 'all'
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              Вся больница
            </button>

            {departmentFilter !== 'all' && (
              <>
                <span className="text-slate-400">/</span>
                <button
                  type="button"
                  onClick={() => setDoctorFilter('all')}
                  className={`px-2.5 py-1 rounded-lg font-medium transition-colors whitespace-nowrap shrink-0 ${
                    doctorFilter === 'all'
                      ? 'bg-teal-700 text-white dark:bg-teal-600'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {departmentFilter}
                </button>
              </>
            )}

            {selectedDoctor && (
              <>
                <span className="text-slate-400">/</span>
                <span className="font-semibold text-teal-800 dark:text-teal-300 whitespace-nowrap shrink-0">
                  {selectedDoctor.name} ({selectedDoctor.spec})
                </span>
              </>
            )}

            <span className="hidden sm:inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-mono tabular-nums pl-1">
              <CalendarRange className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {formatShortDateRu(analysis.range.from)} — {formatShortDateRu(analysis.range.to)}
              </span>
              <span className="text-slate-400">({analysis.periodDays} дн.)</span>
            </span>

            {selectedDoctor && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCaseId(null);
                  setMode('physician');
                }}
                className="inline-flex items-center gap-1 font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0"
              >
                <span>Открыть прием</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Period & Granularity Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Выбор периода"
              className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              {PERIOD_PRESETS.map((p) => {
                const active = periodPreset === p.value;
                return (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => {
                      setPeriodPreset(p.value);
                      setPinnedBucketKey(null);
                    }}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            <div
              role="group"
              aria-label="Шаг графика"
              className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              {(
                [
                  { value: 'week' as TimeGranularity, label: 'Недели' },
                  { value: 'month' as TimeGranularity, label: 'Месяцы' },
                ] as const
              ).map((g) => (
                <button
                  key={g.value}
                  type="button"
                  onClick={() => {
                    setTimeGranularity(g.value);
                    setPinnedBucketKey(null);
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    timeGranularity === g.value
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>

            <InfoTooltip text="Выберите интервал анализа и детализацию по неделям или месяцам. Дельты считаются к равному по длительности предыдущему периоду." />
          </div>
        </div>

        {periodPreset === 'custom' && (
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-3 text-xs">
            <span className="text-slate-500 dark:text-slate-400 font-medium">
              Границы периода:
            </span>
            <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span>с</span>
              <input
                type="date"
                aria-label="Дата начала периода"
                value={customDateRange.from}
                max={simNowIso.slice(0, 10)}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setCustomDateRange({ ...customDateRange, from: e.target.value });
                  setPinnedBucketKey(null);
                }}
                className="px-2.5 py-1 text-xs font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span>по</span>
              <input
                type="date"
                aria-label="Дата окончания периода"
                value={customDateRange.to}
                max={simNowIso.slice(0, 10)}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setCustomDateRange({ ...customDateRange, to: e.target.value });
                  setPinnedBucketKey(null);
                }}
                className="px-2.5 py-1 text-xs font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </label>
            {customDateRange.from > customDateRange.to && (
              <span className="text-amber-700 dark:text-amber-400 font-medium">
                Дата начала позже окончания — границы выровнены на графике
              </span>
            )}
            <span className="text-slate-400 dark:text-slate-500 font-mono tabular-nums">
              {analysis.hasPrevData
                ? `Сравнение с ${formatShortDateRu(analysis.prevRange.from)} — ${formatShortDateRu(analysis.prevRange.to)}`
                : analysis.earliestDataDate
                ? `Нет более ранних данных для сравнения (журнал с ${formatShortDateRu(analysis.earliestDataDate)})`
                : 'Нет данных для сравнения'}
            </span>
          </div>
        )}
      </section>

      {/* 4 Period Summary KPI Cards */}
      <section
        aria-label="Итоги за выбранный период"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Поступило в ЛОГ</span>
            <InfoTooltip
              text={`Новые направления за выбранный период. В предыдущем аналогичном окне (${formatShortDateRu(analysis.prevRange.from)}–${formatShortDateRu(analysis.prevRange.to)}): ${analysis.summary.incoming.prevValue}.`}
            />
          </div>
          <div className="mt-2.5 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
              {analysis.summary.incoming.value}
            </span>
            {analysis.hasPrevData ? (
              <div className="flex items-baseline gap-2">
                <DeltaBadge
                  deltaAbs={analysis.summary.incoming.deltaAbs}
                  deltaPct={analysis.summary.incoming.deltaPct}
                />
                <span className="text-xs font-mono tabular-nums text-slate-400">
                  пред. {analysis.summary.incoming.prevValue}
                </span>
              </div>
            ) : (
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {analysis.earliestDataDate ? `с ${formatShortDateRu(analysis.earliestDataDate)}` : 'за период'}
              </span>
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Госпитализировано в ПО</span>
            <InfoTooltip
              text={`Оформлено в приемном отделении за период: ${analysis.summary.admitted.value} (конверсия ${analysis.summary.conversionPct.value}%). Переносов дат: ${analysis.summary.reschedules.value}.`}
            />
          </div>
          <div className="mt-2.5 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums tracking-tight text-teal-700 dark:text-teal-400">
              {analysis.summary.admitted.value}
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                доля {analysis.summary.conversionPct.value}%
              </span>
              {analysis.hasPrevData && (
                <DeltaBadge
                  deltaAbs={analysis.summary.admitted.deltaAbs}
                  deltaPct={analysis.summary.admitted.deltaPct}
                />
              )}
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Медиана ожидания</span>
            <InfoTooltip
              text={
                analysis.hasPrevData
                  ? `Срок от внесения в ЛОГ до плановой даты госпитализации. Предыдущий период: ${analysis.summary.medianWaitDays.prevValue} дн. Норма: не более 30 дней.`
                  : 'Срок от внесения в ЛОГ до плановой даты госпитализации. Норма: не более 30 дней.'
              }
            />
          </div>
          <div className="mt-2.5 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
              {analysis.summary.medianWaitDays.value} дн.
            </span>
            {analysis.hasPrevData ? (
              <div className="flex items-baseline gap-2">
                <DeltaBadge
                  deltaAbs={analysis.summary.medianWaitDays.deltaAbs}
                  deltaPct={analysis.summary.medianWaitDays.deltaPct}
                  suffix=" дн."
                  invertGood
                  useAbsOnly
                />
                <span className="text-xs font-mono tabular-nums text-slate-400">
                  пред. {analysis.summary.medianWaitDays.prevValue}
                </span>
              </div>
            ) : (
              <span className="text-xs font-mono tabular-nums text-slate-400">
                норма ≤ 30 дн.
              </span>
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Потери от отмен &lt;48ч</span>
            <InfoTooltip
              text={`Поздние отмены (<48 ч): ${analysis.summary.lateCancellations.value} сл. Доля всех отмен и удалений за период: ${analysis.summary.cancelPct.value}%.`}
            />
          </div>
          <div className="mt-2.5 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
              {formatRub(analysis.summary.lossRub.value)}
            </span>
            <div className="flex items-baseline gap-2">
              {analysis.hasPrevData && (
                <DeltaBadge
                  deltaAbs={analysis.summary.lossRub.deltaAbs}
                  deltaPct={analysis.summary.lossRub.deltaPct}
                  invertGood
                />
              )}
              <span className="text-xs font-mono tabular-nums text-slate-400">
                отмен {analysis.summary.cancelPct.value}%
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Main Interactive Time-Series Chart */}
      <section
        aria-label="Динамика потоков по времени"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Динамика за выбранный период
            </h2>
            <InfoTooltip text="Наведите курсор на столбец для просмотра цифр за интервал или нажмите, чтобы закрепить период в строке ниже." />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="Режим графика"
              className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              {(
                [
                  { value: 'flows' as ChartMetricMode, label: 'Потоки и ПО' },
                  { value: 'rates' as ChartMetricMode, label: 'Конверсия и отмены' },
                  { value: 'waits' as ChartMetricMode, label: 'Сроки ожидания' },
                ] as const
              ).map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setChartMode(m.value)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    chartMode === m.value
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Legend & Active Readout */}
        <div className="px-5 pt-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4 text-slate-600 dark:text-slate-300">
            {chartMode === 'flows' && (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-slate-400 dark:bg-slate-500" />
                  <span>Поступило</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-teal-700 dark:bg-teal-500" />
                  <span>В приемное отделение</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-red-600 dark:bg-red-500" />
                  <span>Отмены</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-0.5 bg-sky-600 dark:bg-sky-400" />
                  <span>Доля в ПО %</span>
                </span>
              </>
            )}
            {chartMode === 'rates' && (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-0.5 bg-teal-700 dark:bg-teal-400" />
                  <span>Конверсия в ПО (%)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-0.5 bg-red-600 dark:bg-red-400" />
                  <span>Отмены и удаления (%)</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-slate-400">
                  <span className="w-3.5 border-t border-dashed border-emerald-600" />
                  <span>Целевой уровень 75%</span>
                </span>
              </>
            )}
            {chartMode === 'waits' && (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-teal-700 dark:bg-teal-500" />
                  <span>Медиана ожидания (дн.)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-0.5 bg-amber-600 dark:bg-amber-400" />
                  <span>Доля &gt;30 дн. (%)</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
                  <span className="w-3.5 border-t border-dashed border-amber-600" />
                  <span>Норма 30 дн.</span>
                </span>
              </>
            )}
          </div>

          {activeBucket && (
            <div className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
              <span className="font-semibold">{activeBucket.rangeLabel}</span>
              <span className="text-slate-400 mx-1.5">·</span>
              <span>Вход {activeBucket.incoming}</span>
              <span className="text-slate-400 mx-1.5">·</span>
              <span className="text-teal-700 dark:text-teal-400">ПО {activeBucket.admitted}</span>
              <span className="text-slate-400 mx-1.5">·</span>
              <span className="text-red-700 dark:text-red-400">Отмены {activeBucket.cancelled}</span>
              <span className="text-slate-400 mx-1.5">·</span>
              <span>{activeBucket.medianWaitDays} дн.</span>
            </div>
          )}
        </div>

        {/* Chart Canvas */}
        <div className="p-5 pt-2 w-full overflow-x-auto">
          {analysis.series.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              За выбранный интервал нет данных
            </div>
          ) : (
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="w-full min-w-[660px] h-auto block"
              role="img"
              aria-label="График динамики показателей ЛОГ"
            >
              {/* Horizontal Gridlines */}
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const y = baseY - frac * plotH;
                const leftVal =
                  chartMode === 'flows'
                    ? Math.round(maxFlowVal * frac)
                    : chartMode === 'rates'
                    ? `${Math.round(100 * frac)}%`
                    : `${Math.round(maxWaitVal * frac)}`;
                const rightVal =
                  chartMode === 'flows' || chartMode === 'waits'
                    ? `${Math.round(100 * frac)}%`
                    : '';
                return (
                  <g key={frac}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={chartW - padR}
                      y2={y}
                      className="stroke-slate-200/80 dark:stroke-slate-800"
                      strokeDasharray={frac === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={padL - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
                    >
                      {leftVal}
                    </text>
                    {rightVal && (
                      <text
                        x={chartW - padR + 8}
                        y={y + 3.5}
                        textAnchor="start"
                        className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
                      >
                        {rightVal}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Benchmark Lines */}
              {chartMode === 'rates' && (
                <line
                  x1={padL}
                  y1={baseY - 0.75 * plotH}
                  x2={chartW - padR}
                  y2={baseY - 0.75 * plotH}
                  stroke="#059669"
                  strokeWidth="1.2"
                  strokeDasharray="4 4"
                  opacity={0.7}
                />
              )}
              {chartMode === 'waits' && (
                <line
                  x1={padL}
                  y1={baseY - (30 / maxWaitVal) * plotH}
                  x2={chartW - padR}
                  y2={baseY - (30 / maxWaitVal) * plotH}
                  stroke="#D97706"
                  strokeWidth="1.3"
                  strokeDasharray="4 4"
                  opacity={0.85}
                />
              )}

              {/* Hover Column Backdrop + Interactive Hit Zones */}
              {analysis.series.map((pt, idx) => {
                const x0 = padL + idx * slotW;
                const cx = x0 + slotW / 2;
                const isHover = hoveredBucketIdx === idx;
                const isPinned = pinnedBucketKey === pt.key;
                return (
                  <g key={`col-${pt.key}`}>
                    {(isHover || isPinned) && (
                      <rect
                        x={x0 + 2}
                        y={padT}
                        width={Math.max(6, slotW - 4)}
                        height={plotH}
                        rx={4}
                        className={
                          isPinned
                            ? 'fill-teal-50/70 dark:fill-teal-950/40'
                            : 'fill-slate-100/70 dark:fill-slate-800/40'
                        }
                      />
                    )}
                  </g>
                );
              })}

              {/* Mode-Specific Bars */}
              {chartMode === 'flows' &&
                analysis.series.map((pt, idx) => {
                  const x0 = padL + idx * slotW;
                  const barGroupW = Math.min(44, Math.max(12, slotW * 0.72));
                  const singleW = Math.max(3, (barGroupW - 4) / 3);
                  const startX = x0 + (slotW - barGroupW) / 2;

                  const hIn = pt.incoming === 0 ? 0 : Math.max(3, (pt.incoming / maxFlowVal) * plotH);
                  const hAd = pt.admitted === 0 ? 0 : Math.max(3, (pt.admitted / maxFlowVal) * plotH);
                  const hCn = pt.cancelled === 0 ? 0 : Math.max(3, (pt.cancelled / maxFlowVal) * plotH);
                  const dimmed = hoveredBucketIdx !== null && hoveredBucketIdx !== idx;

                  return (
                    <g key={`flow-bars-${pt.key}`} opacity={dimmed ? 0.45 : 1}>
                      {hIn > 0 && (
                        <rect
                          x={startX}
                          y={baseY - hIn}
                          width={singleW}
                          height={hIn}
                          rx={2}
                          className="fill-slate-400 dark:fill-slate-500"
                        />
                      )}
                      {hAd > 0 && (
                        <rect
                          x={startX + singleW + 2}
                          y={baseY - hAd}
                          width={singleW}
                          height={hAd}
                          rx={2}
                          fill="#0F766E"
                        />
                      )}
                      {hCn > 0 && (
                        <rect
                          x={startX + (singleW + 2) * 2}
                          y={baseY - hCn}
                          width={singleW}
                          height={hCn}
                          rx={2}
                          fill="#DC2626"
                          opacity={0.85}
                        />
                      )}
                    </g>
                  );
                })}

              {chartMode === 'waits' &&
                analysis.series.map((pt, idx) => {
                  const x0 = padL + idx * slotW;
                  const bw = Math.min(28, Math.max(8, slotW * 0.52));
                  const bx = x0 + (slotW - bw) / 2;
                  const bh = pt.medianWaitDays === 0 ? 0 : Math.max(3, (pt.medianWaitDays / maxWaitVal) * plotH);
                  const over = pt.medianWaitDays > 30;
                  const dimmed = hoveredBucketIdx !== null && hoveredBucketIdx !== idx;
                  return (
                    <g key={`wait-bar-${pt.key}`} opacity={dimmed ? 0.45 : 1}>
                      {bh > 0 && (
                        <rect
                          x={bx}
                          y={baseY - bh}
                          width={bw}
                          height={bh}
                          rx={3}
                          fill={over ? '#DC2626' : '#0F766E'}
                          opacity={0.85}
                        />
                      )}
                    </g>
                  );
                })}

              {/* Polylines / Area Overlays */}
              {chartMode === 'flows' && (() => {
                const pts = analysis.series.map((pt, idx) => ({
                  x: padL + idx * slotW + slotW / 2,
                  y: baseY - (pt.conversionPct / 100) * plotH,
                }));
                const d = buildPolylinePath(pts);
                return (
                  <g>
                    <path
                      d={d}
                      fill="none"
                      stroke="#0284C7"
                      strokeWidth="2"
                      strokeLinejoin="round"
                    />
                    {pts.map((p, idx) => (
                      <circle
                        key={`fp-${idx}`}
                        cx={p.x}
                        cy={p.y}
                        r={hoveredBucketIdx === idx ? 4.5 : 3}
                        fill="#0284C7"
                        className="stroke-white dark:stroke-slate-900"
                        strokeWidth="1.5"
                      />
                    ))}
                  </g>
                );
              })()}

              {chartMode === 'rates' && (() => {
                const convPts = analysis.series.map((pt, idx) => ({
                  x: padL + idx * slotW + slotW / 2,
                  y: baseY - (pt.conversionPct / 100) * plotH,
                }));
                const cancelPts = analysis.series.map((pt, idx) => ({
                  x: padL + idx * slotW + slotW / 2,
                  y: baseY - (pt.cancelPct / 100) * plotH,
                }));
                return (
                  <g>
                    <path
                      d={buildAreaPath(convPts, baseY)}
                      fill="#0F766E"
                      opacity={0.1}
                    />
                    <path
                      d={buildPolylinePath(convPts)}
                      fill="none"
                      stroke="#0F766E"
                      strokeWidth="2.2"
                      strokeLinejoin="round"
                    />
                    <path
                      d={buildPolylinePath(cancelPts)}
                      fill="none"
                      stroke="#DC2626"
                      strokeWidth="2"
                      strokeLinejoin="round"
                    />
                    {convPts.map((p, idx) => (
                      <circle
                        key={`cp-${idx}`}
                        cx={p.x}
                        cy={p.y}
                        r={hoveredBucketIdx === idx ? 4.5 : 3}
                        fill="#0F766E"
                        className="stroke-white dark:stroke-slate-900"
                        strokeWidth="1.5"
                      />
                    ))}
                    {cancelPts.map((p, idx) => (
                      <circle
                        key={`xp-${idx}`}
                        cx={p.x}
                        cy={p.y}
                        r={hoveredBucketIdx === idx ? 4.5 : 3}
                        fill="#DC2626"
                        className="stroke-white dark:stroke-slate-900"
                        strokeWidth="1.5"
                      />
                    ))}
                  </g>
                );
              })()}

              {chartMode === 'waits' && (() => {
                const overPts = analysis.series.map((pt, idx) => ({
                  x: padL + idx * slotW + slotW / 2,
                  y: baseY - (pt.over30Pct / 100) * plotH,
                }));
                return (
                  <g>
                    <path
                      d={buildPolylinePath(overPts)}
                      fill="none"
                      stroke="#D97706"
                      strokeWidth="2"
                      strokeLinejoin="round"
                    />
                    {overPts.map((p, idx) => (
                      <circle
                        key={`wp-${idx}`}
                        cx={p.x}
                        cy={p.y}
                        r={hoveredBucketIdx === idx ? 4.5 : 3}
                        fill="#D97706"
                        className="stroke-white dark:stroke-slate-900"
                        strokeWidth="1.5"
                      />
                    ))}
                  </g>
                );
              })()}

              {/* X-Axis Labels + Transparent Hit Targets */}
              {analysis.series.map((pt, idx) => {
                const x0 = padL + idx * slotW;
                const cx = x0 + slotW / 2;
                const showLabel = idx % labelStride === 0 || idx === analysis.series.length - 1;
                return (
                  <g
                    key={`hit-${pt.key}`}
                    role="button"
                    tabIndex={0}
                    aria-label={`${pt.rangeLabel}: поступило ${pt.incoming}, в ПО ${pt.admitted}`}
                    onMouseEnter={() => setHoveredBucketIdx(idx)}
                    onMouseLeave={() => setHoveredBucketIdx(null)}
                    onClick={() =>
                      setPinnedBucketKey((prev) => (prev === pt.key ? null : pt.key))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setPinnedBucketKey((prev) => (prev === pt.key ? null : pt.key));
                      }
                    }}
                    className="cursor-pointer focus:outline-none"
                  >
                    {showLabel && (
                      <text
                        x={cx}
                        y={chartH - 10}
                        textAnchor="middle"
                        className={`font-mono text-[10px] ${
                          hoveredBucketIdx === idx || pinnedBucketKey === pt.key
                            ? 'fill-slate-900 dark:fill-slate-100 font-semibold'
                            : 'fill-slate-500 dark:fill-slate-400'
                        }`}
                      >
                        {pt.label}
                      </text>
                    )}
                    <rect
                      x={x0}
                      y={padT}
                      width={slotW}
                      height={plotH + 22}
                      fill="transparent"
                    />
                  </g>
                );
              })}
            </svg>
          )}
        </div>

        {/* Pinned / Active Bucket Detail Bar */}
        {activeBucket && (
          <div className="border-t border-slate-200 dark:border-slate-800 px-5 py-3 bg-slate-50/70 dark:bg-slate-950/50 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div>
              <div className="text-slate-500 dark:text-slate-400">Интервал</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {activeBucket.rangeLabel}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Поступило / План</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {activeBucket.incoming} / {activeBucket.scheduled}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Госпитализировано</div>
              <div className="font-semibold text-teal-700 dark:text-teal-400 font-mono tabular-nums">
                {activeBucket.admitted} ({activeBucket.conversionPct}%)
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Отмены / Переносы</div>
              <div className="font-semibold text-red-700 dark:text-red-400 font-mono tabular-nums">
                {activeBucket.cancelled} / {activeBucket.rescheduled}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Медиана / &gt;30 дн.</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {activeBucket.medianWaitDays} дн. ({activeBucket.over30Pct}%)
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Потери &lt;48ч</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {formatRub(activeBucket.lossRub)}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Seasonality & Weekday Rhythm */}
      <section
        aria-label="Сезонность и недельный ритм"
        className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start"
      >
        {/* Left: 12-Month Seasonality */}
        <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Сезонность за 12 месяцев
              </h2>
              <InfoTooltip text="Индекс сезонности сравнивает поток каждого месяца со среднегодовым уровнем (100%). Позволяет заранее готовить оперблоки к весенним и осенним пикам." />
            </div>

            <div
              role="group"
              aria-label="Вид сезонности"
              className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              <button
                type="button"
                onClick={() => setSeasonView('profile')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  seasonView === 'profile'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Индекс по месяцам
              </button>
              <button
                type="button"
                onClick={() => setSeasonView('heatmap')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  seasonView === 'heatmap'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Матрица отделений
              </button>
            </div>
          </div>

          <div className="px-5 pt-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-4 text-slate-600 dark:text-slate-300 font-mono tabular-nums">
              {analysis.peakMonth && (
                <span>
                  Пик:{' '}
                  <strong className="text-amber-700 dark:text-amber-400">
                    {analysis.peakMonth.monthFull} ({analysis.peakMonth.seasonalIndexPct}%)
                  </strong>
                </span>
              )}
              {analysis.troughMonth && (
                <span>
                  Спад:{' '}
                  <strong className="text-slate-700 dark:text-slate-300">
                    {analysis.troughMonth.monthFull} ({analysis.troughMonth.seasonalIndexPct}%)
                  </strong>
                </span>
              )}
              <span className="text-slate-500 dark:text-slate-400">
                Среднее: {avgMonthlyFlow} / мес.
              </span>
            </div>

            {seasonView === 'profile' && activeSeasonMonth && (
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                {activeSeasonMonth.monthFull}: вход {activeSeasonMonth.incoming} · ПО{' '}
                {activeSeasonMonth.admitted} · отмены {activeSeasonMonth.cancelPct}% ·{' '}
                {activeSeasonMonth.medianWaitDays} дн.
              </span>
            )}
            {seasonView === 'heatmap' && hoveredHeatCell && (
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                {hoveredHeatCell.dept} · {hoveredHeatCell.month.monthFull}: вход{' '}
                {hoveredHeatCell.month.byDept[hoveredHeatCell.dept]?.incoming ?? 0} · ПО{' '}
                {hoveredHeatCell.month.byDept[hoveredHeatCell.dept]?.admitted ?? 0}
              </span>
            )}
          </div>

          {seasonView === 'profile' ? (
            <div className="p-5 pt-3 w-full overflow-x-auto">
              <svg
                viewBox="0 0 760 220"
                className="w-full min-w-[540px] h-auto block"
                role="img"
                aria-label="Сезонный индекс по 12 месяцам"
              >
                {(() => {
                  const sPadL = 44;
                  const sPadR = 54;
                  const sPadT = 20;
                  const sPadB = 30;
                  const sPlotW = 760 - sPadL - sPadR;
                  const sPlotH = 220 - sPadT - sPadB;
                  const sBaseY = sPadT + sPlotH;
                  const colW = sPlotW / 12;
                  const barW = Math.min(34, colW * 0.62);
                  const baselineY = sBaseY - (100 / maxSeasonIndex) * sPlotH;

                  return (
                    <>
                      {[0, 50, 100, maxSeasonIndex].map((val) => {
                        const y = sBaseY - (val / maxSeasonIndex) * sPlotH;
                        return (
                          <g key={`sy-${val}`}>
                            <line
                              x1={sPadL}
                              y1={y}
                              x2={760 - sPadR}
                              y2={y}
                              stroke={val === 100 ? '#0F766E' : undefined}
                              className={
                                val === 100 ? undefined : 'stroke-slate-200/80 dark:stroke-slate-800'
                              }
                              strokeDasharray={val === 100 ? '4 3' : val === 0 ? undefined : '3 3'}
                              opacity={val === 100 ? 0.75 : 1}
                            />
                            <text
                              x={sPadL - 6}
                              y={y + 3.5}
                              textAnchor="end"
                              className={`font-mono text-[10px] ${
                                val === 100
                                  ? 'fill-teal-700 dark:fill-teal-400 font-semibold'
                                  : 'fill-slate-400 dark:fill-slate-500'
                              }`}
                            >
                              {val}%
                            </text>
                          </g>
                        );
                      })}

                      {analysis.seasonality.map((m, idx) => {
                        const x0 = sPadL + idx * colW;
                        const bx = x0 + (colW - barW) / 2;
                        const bh =
                          m.incoming === 0
                            ? 0
                            : Math.max(4, (m.seasonalIndexPct / maxSeasonIndex) * sPlotH);
                        const by = sBaseY - bh;
                        const isHover = hoveredSeasonIdx === idx;
                        const isPeak = m.seasonalIndexPct >= 112;
                        const isTrough = m.seasonalIndexPct <= 84;
                        const fill = isPeak
                          ? '#D97706'
                          : isTrough
                          ? '#64748B'
                          : '#0F766E';

                        return (
                          <g
                            key={m.monthIndex}
                            onMouseEnter={() => setHoveredSeasonIdx(idx)}
                            onMouseLeave={() => setHoveredSeasonIdx(null)}
                            className="cursor-pointer"
                          >
                            {bh > 0 && (
                              <rect
                                x={bx}
                                y={by}
                                width={barW}
                                height={bh}
                                rx={4}
                                fill={fill}
                                opacity={
                                  hoveredSeasonIdx === null || isHover ? 0.88 : 0.35
                                }
                              />
                            )}
                            <text
                              x={x0 + colW / 2}
                              y={m.incoming === 0 ? sBaseY - 7 : by - 5}
                              textAnchor="middle"
                              className={`font-mono text-[10px] font-semibold ${
                                m.incoming === 0
                                  ? 'fill-slate-400 dark:fill-slate-600'
                                  : 'fill-slate-700 dark:fill-slate-200'
                              }`}
                            >
                              {m.incoming === 0 ? '—' : `${m.seasonalIndexPct}%`}
                            </text>
                            <text
                              x={x0 + colW / 2}
                              y={206}
                              textAnchor="middle"
                              className={`font-mono text-[10.5px] ${
                                isHover
                                  ? 'fill-slate-900 dark:fill-slate-100 font-semibold'
                                  : 'fill-slate-500 dark:fill-slate-400'
                              }`}
                            >
                              {m.monthShort}
                            </text>
                            <rect
                              x={x0}
                              y={sPadT}
                              width={colW}
                              height={sPlotH + sPadB}
                              fill="transparent"
                            />
                          </g>
                        );
                      })}

                      {/* Clean right-margin 100% baseline tag with zero bar collision */}
                      <text
                        x={760 - sPadR + 6}
                        y={baselineY + 3.5}
                        textAnchor="start"
                        className="fill-teal-700 dark:fill-teal-400 font-mono text-[9.5px] font-semibold"
                      >
                        норма
                      </text>
                    </>
                  );
                })()}
              </svg>
            </div>
          ) : (
            <div className="p-5 pt-3 overflow-x-auto">
              <table className="w-full text-xs border-collapse min-w-[600px]">
                <thead>
                  <tr className="text-[11px] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <th className="py-2 pr-3 text-left font-medium">Отделение</th>
                    {analysis.seasonality.map((m) => (
                      <th key={m.monthIndex} className="py-2 px-1 text-center font-mono font-medium">
                        {m.monthShort}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {DEPARTMENTS.filter((d) => {
                    if (departmentFilter !== 'all') return d.department === departmentFilter;
                    if (selectedDoctor) return d.department === selectedDoctor.department;
                    return true;
                  }).map((dept) => {
                    const deptMax = Math.max(
                      1,
                      ...analysis.seasonality.map(
                        (m) => m.byDept[dept.department]?.incoming ?? 0
                      )
                    );
                    const isSelected = departmentFilter === dept.department;
                    return (
                      <tr
                        key={dept.department}
                        tabIndex={0}
                        aria-selected={isSelected}
                        onClick={() =>
                          setDepartmentFilter(isSelected ? 'all' : dept.department)
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setDepartmentFilter(isSelected ? 'all' : dept.department);
                          }
                        }}
                        className={`cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-600 ${
                          isSelected
                            ? 'bg-teal-50/75 dark:bg-teal-950/35'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/30'
                        }`}
                      >
                        <td className="py-2 pr-3 font-medium text-slate-800 dark:text-slate-200 truncate max-w-[180px]">
                          <span className={isSelected ? 'text-teal-700 dark:text-teal-300 font-semibold' : ''}>
                            {dept.department}
                          </span>
                        </td>
                        {analysis.seasonality.map((m) => {
                          const val = m.byDept[dept.department]?.incoming ?? 0;
                          const ratio = val / deptMax;
                          const shadeClass =
                            val === 0
                              ? 'bg-slate-50 dark:bg-slate-950 text-slate-300 dark:text-slate-700'
                              : ratio >= 0.85
                              ? 'bg-teal-700 text-white dark:bg-teal-600'
                              : ratio >= 0.65
                              ? 'bg-teal-500/30 text-teal-950 dark:bg-teal-500/35 dark:text-teal-100'
                              : ratio >= 0.45
                              ? 'bg-teal-500/15 text-slate-800 dark:bg-teal-500/20 dark:text-slate-200'
                              : 'bg-slate-100 dark:bg-slate-800/70 text-slate-600 dark:text-slate-400';

                          return (
                            <td key={m.monthIndex} className="p-1 text-center">
                              <div
                                onMouseEnter={() =>
                                  setHoveredHeatCell({ dept: dept.department, month: m })
                                }
                                onMouseLeave={() => setHoveredHeatCell(null)}
                                className={`py-1.5 rounded-sm font-mono tabular-nums text-[11px] font-medium ${shadeClass}`}
                              >
                                {val}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right: Day-of-Week Rhythm */}
        <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Ритм по дням недели
              </h2>
              <InfoTooltip text="Распределение новых направлений, госпитализаций в ПО и отмен по дням недели за выбранный период." />
            </div>
            <div className="flex items-center gap-2.5 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-slate-500" />
                Вход
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-teal-600" />
                ПО
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-red-600" />
                Отмены
              </span>
            </div>
          </div>

          <div className="space-y-3">
            {analysis.weekdays.map((wd) => {
              const inW = wd.incoming > 0 ? Math.max(4, (wd.incoming / maxWeekdayVal) * 100) : 0;
              const adW = wd.admitted > 0 ? Math.max(4, (wd.admitted / maxWeekdayVal) * 100) : 0;
              const cnW =
                wd.cancellations > 0 ? Math.max(4, (wd.cancellations / maxWeekdayVal) * 100) : 0;
              const isWeekend = wd.dayIndex >= 5;

              return (
                <div key={wd.dayIndex} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span
                      className={`font-medium ${
                        isWeekend
                          ? 'text-slate-400 dark:text-slate-500'
                          : 'text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {wd.dayShort}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="text-slate-800 dark:text-slate-200">{wd.incoming}</span>
                      <span className="mx-1 text-slate-400">/</span>
                      <span className="text-teal-700 dark:text-teal-400">{wd.admitted}</span>
                      <span className="mx-1 text-slate-400">/</span>
                      <span className="text-red-700 dark:text-red-400">{wd.cancellations}</span>
                    </span>
                  </div>
                  <div className="space-y-1">
                    <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-slate-500 dark:bg-slate-400 rounded-full transition-all"
                        style={{ width: `${inW}%` }}
                      />
                    </div>
                    <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-teal-600 dark:bg-teal-500 rounded-full transition-all"
                        style={{ width: `${adW}%` }}
                      />
                    </div>
                    {cnW > 0 && (
                      <div className="h-1 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-red-600 dark:bg-red-500 rounded-full transition-all"
                          style={{ width: `${cnW}%` }}
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Period Breakdown Table (Departments or Doctors) */}
      <section
        aria-label="Сравнение подразделений за период"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {analysis.breakdownKind === 'department'
                ? 'Отделения за выбранный период'
                : 'Врачи-хирурги за выбранный период'}
            </h2>
            <InfoTooltip text="Показатели за выбранный период и изменение потока по сравнению с предыдущим равным окном. Нажмите на строку для отбора." />
          </div>

          <div
            role="group"
            aria-label="Уровень детализации таблицы"
            className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            <button
              type="button"
              onClick={() => setBreakdownOverride('department')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                analysis.breakdownKind === 'department'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              По отделениям
            </button>
            <button
              type="button"
              onClick={() => setBreakdownOverride('doctor')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                analysis.breakdownKind === 'doctor'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              По врачам
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
                <th className="py-2.5 px-4 text-left font-medium">
                  {analysis.breakdownKind === 'department' ? 'Отделение' : 'Врач'}
                </th>
                <th className="py-2.5 px-3 text-right font-medium">Поступило</th>
                <th className="py-2.5 px-3 text-right font-medium">К пред.</th>
                <th className="py-2.5 px-3 text-right font-medium">В ПО</th>
                <th className="py-2.5 px-3 text-right font-medium">Конверсия</th>
                <th className="py-2.5 px-3 text-right font-medium">Отмены</th>
                <th className="py-2.5 px-3 text-right font-medium">Медиана</th>
                <th className="py-2.5 px-4 text-right font-medium">Потери &lt;48ч</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {analysis.breakdown.map((row) => {
                const isSelected =
                  analysis.breakdownKind === 'department'
                    ? departmentFilter === row.id
                    : doctorFilter === row.id;
                const diffIn = row.incoming - row.prevIncoming;
                const diffInPct =
                  row.prevIncoming > 0
                    ? Math.round((diffIn / row.prevIncoming) * 100)
                    : null;

                return (
                  <tr
                    key={row.id}
                    tabIndex={0}
                    aria-selected={isSelected}
                    onClick={() => {
                      if (analysis.breakdownKind === 'department') {
                        setDepartmentFilter(isSelected ? 'all' : row.id);
                      } else {
                        setDoctorFilter(isSelected ? 'all' : row.id);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        if (analysis.breakdownKind === 'department') {
                          setDepartmentFilter(isSelected ? 'all' : row.id);
                        } else {
                          setDoctorFilter(isSelected ? 'all' : row.id);
                        }
                      }
                    }}
                    className={`cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-600 ${
                      isSelected
                        ? 'bg-teal-50/80 dark:bg-teal-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {row.name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {row.subLabel}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {row.incoming}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {!analysis.hasPrevData ? (
                        <span className="text-slate-400">—</span>
                      ) : diffIn === 0 ? (
                        <span className="text-slate-400">0</span>
                      ) : (
                        <span
                          className={
                            diffIn > 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-700 dark:text-red-400'
                          }
                        >
                          {diffIn > 0 ? '+' : ''}
                          {diffInPct !== null ? `${diffInPct}%` : diffIn}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-teal-700 dark:text-teal-400">
                      {row.admitted}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {row.conversionPct}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-700 dark:text-red-400">
                      {row.cancelPct}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {row.medianWaitDays} дн.
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatRub(row.lossRub)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
