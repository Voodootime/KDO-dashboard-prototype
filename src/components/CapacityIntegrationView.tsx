import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeftRight,
  BedDouble,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flame,
  Layers,
  LayoutGrid,
} from 'lucide-react';
import { useLogDashboard } from '../context/LogDashboardContext';
import { DEPARTMENTS, DOCTORS } from '../data/referenceData';
import {
  computeWeeklyBedForecast,
  findReserveCandidates,
} from '../engine/analyticsEngine';
import { DailyCapacityCell } from '../types/log';
import {
  formatDayMonthRu,
  formatShortDateRu,
  formatWeekdayShortRu,
} from '../utils/formatters';
import {
  READINESS_LABEL,
  READINESS_TEXT_CLASS,
  getCapacityCellDescriptor,
} from '../utils/statusStyles';
import { InfoTooltip } from './InfoTooltip';

const DEPT_COLORS: Record<string, string> = {
  'Хирургическое отделение №1': '#0E7E74',
  'Травматолого-ортопедическое': '#2F6FED',
  'Урологическое отделение': '#B7791F',
  'Гинекологическое отделение': '#B04A98',
  'Сосудистая хирургия': '#6D5BD0',
};

export const CapacityIntegrationView: React.FC = () => {
  const {
    facilityCases,
    facilityFilter,
    capacityDates,
    capacityCells,
    departmentFilter,
    doctorFilter,
    setDoctorFilter,
    simNowIso,
    metrics,
    swapSlotWithReserve,
    setMode,
    setSelectedCaseId,
  } = useLogDashboard();

  const [selectedCellKey, setSelectedCellKey] = useState<string | null>(() => {
    const risky = capacityCells.find((c) => c.orSlotsCritical > 0 || c.orSlotsAtRisk > 0);
    const first = risky ?? capacityCells[0];
    return first ? `${first.department}__${first.date}` : null;
  });

  const [highlightedDept, setHighlightedDept] = useState<string | null>(null);
  const [matrixViewMode, setMatrixViewMode] = useState<'detail' | 'heatmap'>('detail');

  const doctorDept = useMemo(
    () =>
      doctorFilter !== 'all'
        ? DOCTORS.find((d) => d.id === doctorFilter)?.department ?? null
        : null,
    [doctorFilter]
  );

  const activeDepts = useMemo(
    () =>
      departmentFilter !== 'all'
        ? DEPARTMENTS.filter((d) => d.department === departmentFilter)
        : doctorDept
        ? DEPARTMENTS.filter((d) => d.department === doctorDept)
        : DEPARTMENTS,
    [departmentFilter, doctorDept]
  );

  const weeklyBedForecast = useMemo(
    () => computeWeeklyBedForecast(facilityCases, simNowIso, departmentFilter, doctorFilter),
    [facilityCases, simNowIso, departmentFilter, doctorFilter]
  );

  const cellMap = useMemo(() => {
    const m = new Map<string, DailyCapacityCell>();
    for (const c of capacityCells) {
      m.set(`${c.department}__${c.date}`, c);
    }
    return m;
  }, [capacityCells]);

  const selectedCell: DailyCapacityCell | null = useMemo(() => {
    if (selectedCellKey && cellMap.has(selectedCellKey)) {
      return cellMap.get(selectedCellKey)!;
    }
    return capacityCells[0] ?? null;
  }, [selectedCellKey, cellMap, capacityCells]);

  const effectiveSelectedCellKey = selectedCell
    ? `${selectedCell.department}__${selectedCell.date}`
    : null;

  const reserveCandidates = useMemo(() => {
    if (!selectedCell) return [];
    return findReserveCandidates(
      facilityCases,
      selectedCell.department,
      undefined,
      facilityFilter === 'all' ? undefined : facilityFilter
    );
  }, [facilityCases, selectedCell, facilityFilter]);

  const totalFreeSlots = capacityCells.reduce((s, c) => s + c.freeOrSlots, 0);
  const totalRiskySlots = capacityCells.reduce(
    (s, c) => s + c.orSlotsAtRisk + c.orSlotsCritical,
    0
  );
  const totalBedsPlanned = capacityCells.reduce((s, c) => s + c.bedsPlanned, 0);
  const totalBedsTotal = capacityCells.reduce((s, c) => s + c.bedsTotal, 0);
  const bedUtilizationPct =
    totalBedsTotal > 0 ? Math.round((totalBedsPlanned / totalBedsTotal) * 100) : 0;

  const readyReserveCount = facilityCases.filter(
    (c) =>
      (departmentFilter === 'all' || c.hosp_plan_department === departmentFilter) &&
      (doctorFilter === 'all' || c.doctor_emp_id === doctorFilter) &&
      c.readiness.level === 'unscheduled' &&
      c.clinicalStatus !== 'declined_other' &&
      c.readiness.completedCount >= Math.max(1, c.readiness.totalCount - 3)
  ).length;

  const maxWeeklyBd = Math.max(
    1,
    ...(weeklyBedForecast.map((w) => Math.max(w.totalBedDays, w.capacity85) * 1.12))
  );

  const deptStatusMap = useMemo(() => {
    const map = new Map<string, { overloadDays: number; riskyDays: number; criticalDays: number }>();
    for (const d of activeDepts) {
      let overloadDays = 0;
      let riskyDays = 0;
      let criticalDays = 0;
      for (const date of capacityDates) {
        const cell = cellMap.get(`${d.department}__${date}`);
        if (cell) {
          if (cell.cases.length > cell.orSlotsTotal || cell.bedsPlanned > cell.bedsTotal) {
            overloadDays++;
          }
          if (cell.orSlotsCritical > 0) {
            criticalDays++;
          } else if (cell.orSlotsAtRisk > 0) {
            riskyDays++;
          }
        }
      }
      map.set(d.department, { overloadDays, riskyDays, criticalDays });
    }
    return map;
  }, [activeDepts, capacityDates, cellMap]);

  return (
    <div className="space-y-5">
      {/* KPI Row */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div
          className={`bg-white dark:bg-slate-900 border rounded-xl p-4 transition-all ${
            metrics.orUtilizationPct > 100
              ? 'border-rose-400 dark:border-rose-700/80 bg-rose-50/40 dark:bg-rose-950/20 shadow-[0_0_12px_rgba(244,63,94,0.12)]'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Занятость оперблоков (10 дн.)</span>
            <InfoTooltip text="Доля занятых мест в операционных по всем отделениям на ближайшие 10 дней." />
          </div>
          <div className="mt-2.5 flex items-baseline justify-between">
            <span
              className={`text-2xl font-bold font-mono tabular-nums tracking-tight ${
                metrics.orUtilizationPct > 100
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {metrics.orUtilizationPct}%
            </span>
            <span
              className={`text-xs font-mono tabular-nums ${
                totalFreeSlots === 0
                  ? 'text-rose-600 dark:text-rose-400 font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {totalFreeSlots === 0 ? 'нет свободных' : `свободно ${totalFreeSlots}`}
            </span>
          </div>
        </div>

        <div
          className={`bg-white dark:bg-slate-900 border rounded-xl p-4 transition-all ${
            totalRiskySlots > 0
              ? 'border-red-300 dark:border-red-800/80 bg-red-50/30 dark:bg-red-950/20 shadow-[0_0_12px_rgba(239,68,68,0.12)]'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Операции под угрозой</span>
            <InfoTooltip text="Операции в ближайшие 10 дней, к которым пациенты не успевают сдать анализы." />
          </div>
          <div className="mt-2.5 flex items-baseline justify-between">
            <span className="text-2xl font-bold font-mono tabular-nums tracking-tight text-red-700 dark:text-red-400">
              {totalRiskySlots}
            </span>
            <span className="text-xs font-mono tabular-nums text-amber-700 dark:text-amber-400 font-medium">
              {metrics.orRiskSharePct}% брони
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Готовый резерв</span>
            <InfoTooltip text="Обследованные пациенты без даты госпитализации. Ими можно заменить отменяемые операции." />
          </div>
          <div className="mt-2.5 flex items-baseline justify-between">
            <span className="text-2xl font-bold font-mono tabular-nums tracking-tight text-emerald-700 dark:text-emerald-400">
              {readyReserveCount}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              для быстрой замены
            </span>
          </div>
        </div>

        <div
          className={`bg-white dark:bg-slate-900 border rounded-xl p-4 transition-all ${
            bedUtilizationPct > 100
              ? 'border-rose-400 dark:border-rose-700/80 bg-rose-50/40 dark:bg-rose-950/20 shadow-[0_0_14px_rgba(244,63,94,0.16)] ring-1 ring-rose-400/40'
              : bedUtilizationPct > 85
              ? 'border-amber-300 dark:border-amber-800/80 bg-amber-50/30 dark:bg-amber-950/15'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Загрузка коек (10 дн.)</span>
            <InfoTooltip text="Расчетная занятость коечного фонда по датам hosp_plan_dt и leave_plan_dt на ближайшие 10 дней." />
          </div>
          <div className="mt-2.5 flex items-baseline justify-between">
            <span
              className={`text-2xl font-bold font-mono tabular-nums tracking-tight ${
                bedUtilizationPct > 100
                  ? 'text-rose-700 dark:text-rose-400'
                  : bedUtilizationPct > 85
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {bedUtilizationPct}%
            </span>
            <span
              className={`text-xs font-mono tabular-nums inline-flex items-center gap-1 ${
                bedUtilizationPct > 100
                  ? 'text-rose-700 dark:text-rose-400 font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <BedDouble className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {totalBedsPlanned}/{totalBedsTotal} к-д
              </span>
            </span>
          </div>
        </div>
      </section>

      {/* Editorial 6-Week Stacked Bed-Days Forecast */}
      <section
        aria-label="Прогноз койко-дней"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Прогноз занятости коек (6 недель)
            </h2>
            <InfoTooltip
              text={`Плановые койко-дни по неделям. Пунктирная линия показывает норму загрузки 85% (${weeklyBedForecast[0]?.capacity85 ?? 0} к-д в неделю). Нажмите на отделение для выделения.`}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {activeDepts.map((d) => {
              const isIso = highlightedDept === d.department;
              return (
                <button
                  key={d.department}
                  type="button"
                  onClick={() =>
                    setHighlightedDept(isIso ? null : d.department)
                  }
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded transition-opacity ${
                    highlightedDept && !isIso
                      ? 'opacity-40'
                      : 'opacity-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-xs inline-block"
                    style={{ backgroundColor: DEPT_COLORS[d.department] ?? '#0E7E74' }}
                  />
                  <span className="text-slate-600 dark:text-slate-300">
                    {d.department.replace(' отделение', '')}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <svg viewBox="0 0 840 226" className="w-full min-w-[580px] h-auto block">
            <defs>
              <pattern
                id="bed-overload-stripes"
                width="8"
                height="8"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <line x1="0" y1="0" x2="0" y2="8" stroke="#EF4444" strokeWidth="3" opacity="0.5" />
              </pattern>
              <linearGradient id="overload-cap-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#E11D48" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#E11D48" stopOpacity="0.04" />
              </linearGradient>
            </defs>

            {(() => {
              const y0 = 182;
              const H = 142;
              const Y = (v: number) => y0 - (v / maxWeeklyBd) * H;
              const capVal = weeklyBedForecast[0]?.capacity85 ?? 0;
              const capY = Y(capVal);

              return (
                <>
                  {[0, 0.5, 1].map((f) => {
                    const v = Math.round(maxWeeklyBd * f);
                    const gy = Y(v);
                    return (
                      <g key={f}>
                        <line
                          x1="44"
                          y1={gy}
                          x2="800"
                          y2={gy}
                          className="stroke-slate-100 dark:stroke-slate-800"
                        />
                        <text
                          x="36"
                          y={gy + 4}
                          textAnchor="end"
                          className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
                        >
                          {v}
                        </text>
                      </g>
                    );
                  })}

                  {/* Over-capacity background warning zone */}
                  <rect
                    x="44"
                    y={Y(maxWeeklyBd)}
                    width="756"
                    height={Math.max(0, capY - Y(maxWeeklyBd))}
                    fill="url(#overload-cap-grad)"
                  />
                  <rect
                    x="44"
                    y={Y(maxWeeklyBd)}
                    width="756"
                    height={Math.max(0, capY - Y(maxWeeklyBd))}
                    fill="url(#bed-overload-stripes)"
                    opacity="0.18"
                  />

                  {weeklyBedForecast.map((w, idx) => {
                    const x = 68 + idx * 120;
                    const barW = 72;
                    let acc = 0;
                    const loadPct = capVal > 0 ? Math.round((w.totalBedDays / capVal) * 100) : 0;
                    const over = w.totalBedDays > capVal;

                    return (
                      <g key={w.weekStart}>
                        {activeDepts.map((d) => {
                          const bd = w.byDept[d.department]?.bedDays ?? 0;
                          if (!bd) return null;
                          const h = Math.max(1, (bd / maxWeeklyBd) * H);
                          const y = Y(acc + bd);
                          acc += bd;
                          const muted =
                            highlightedDept !== null && highlightedDept !== d.department;
                          return (
                            <rect
                              key={d.department}
                              x={x}
                              y={y + 0.5}
                              width={barW}
                              height={Math.max(1, h - 1)}
                              rx={1.5}
                              fill={DEPT_COLORS[d.department] ?? '#0E7E74'}
                              opacity={muted ? 0.2 : 0.88}
                            />
                          );
                        })}

                        {/* Overload danger hatch overlay on excess bed-days */}
                        {over && (
                          <rect
                            x={x}
                            y={Y(w.totalBedDays)}
                            width={barW}
                            height={Math.max(2, capY - Y(w.totalBedDays))}
                            fill="url(#bed-overload-stripes)"
                            stroke="#E11D48"
                            strokeWidth="1.2"
                            rx="1.5"
                          />
                        )}

                        {/* Top label / warning badge */}
                        {over ? (
                          <g>
                            <rect
                              x={x + barW / 2 - 46}
                              y={Y(w.totalBedDays) - 26}
                              width="92"
                              height="18"
                              rx="4"
                              className="fill-rose-600 dark:fill-rose-500 shadow-xs"
                            />
                            <text
                              x={x + barW / 2}
                              y={Y(w.totalBedDays) - 13}
                              textAnchor="middle"
                              className="fill-white font-mono text-[9.5px] font-bold"
                            >
                              ⚠️ +{w.totalBedDays - capVal} к-д ({loadPct}%)
                            </text>
                          </g>
                        ) : (
                          <text
                            x={x + barW / 2}
                            y={Y(w.totalBedDays) - 7}
                            textAnchor="middle"
                            className="font-mono text-[11px] font-bold fill-slate-800 dark:fill-slate-200"
                          >
                            {w.totalBedDays}{' '}
                            <tspan className="text-[9.5px] font-medium opacity-75">
                              ({loadPct}%)
                            </tspan>
                          </text>
                        )}

                        <text
                          x={x + barW / 2}
                          y={y0 + 18}
                          textAnchor="middle"
                          className="fill-slate-500 dark:fill-slate-400 font-mono text-[10.5px]"
                        >
                          {formatDayMonthRu(w.weekStart)}
                        </text>
                      </g>
                    );
                  })}

                  {/* 85% capacity norm line */}
                  <line
                    x1="44"
                    y1={capY}
                    x2="800"
                    y2={capY}
                    className="stroke-amber-500 dark:stroke-amber-400"
                    strokeWidth="1.6"
                    strokeDasharray="6 4"
                  />
                  <rect
                    x="688"
                    y={capY - 12}
                    width="112"
                    height="22"
                    rx="5"
                    className="fill-amber-50 dark:fill-slate-900 stroke-amber-400 dark:stroke-amber-500/80 shadow-xs"
                  />
                  <text
                    x="744"
                    y={capY + 3.5}
                    textAnchor="middle"
                    className="fill-amber-900 dark:fill-amber-200 font-mono text-[10px] font-bold"
                  >
                    Норма 85% · {capVal} к-д
                  </text>
                </>
              );
            })()}
          </svg>
        </div>
      </section>

      {/* 10-Day Matrix Table */}
      <section
        aria-label="Матрица оперблоков и коек"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Расписание операционных и коек (10 дн.)
            </h2>
            <InfoTooltip text="В ячейке указаны занятые места в операционной и занятые койки. Нажмите на день для просмотра списка пациентов и быстрой замены." />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* View Mode Toggle: Details vs Heatmap */}
            <div
              role="group"
              aria-label="Вид отображения матрицы"
              className="inline-flex p-0.5 bg-slate-100 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800"
            >
              <button
                type="button"
                onClick={() => setMatrixViewMode('detail')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                  matrixViewMode === 'detail'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Шкалы (детально)</span>
              </button>
              <button
                type="button"
                onClick={() => setMatrixViewMode('heatmap')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                  matrixViewMode === 'heatmap'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Тепловая карта</span>
              </button>
            </div>

            {/* Clear Legend */}
            <div className="hidden lg:flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-rose-600 border border-rose-700 dark:border-rose-400" />
                <span>Перегруз (&gt;100%)</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-red-500" />
                <span>Срыв срока</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-500" />
                <span>Малый запас</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600" />
                <span>В норме</span>
              </span>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-5 font-medium min-w-[220px]">Отделение</th>
                {capacityDates.map((d) => (
                  <th
                    key={d}
                    className="py-2.5 px-2 font-medium text-center font-mono tabular-nums min-w-[88px]"
                  >
                    <div>{formatDayMonthRu(d)}</div>
                    <div className="text-[10px] font-sans font-normal text-slate-400">
                      {formatWeekdayShortRu(d)}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {activeDepts.map((dept) => {
                const st = deptStatusMap.get(dept.department);

                return (
                  <tr key={dept.department}>
                    <td className="py-3 px-5 align-top">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {dept.department}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 text-[11px]">
                        {dept.orBlockName}
                      </div>
                      <div className="mt-1.5">
                        {st && st.overloadDays > 0 ? (
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900/60 px-1.5 py-0.5 rounded">
                            <AlertOctagon className="w-3 h-3 text-rose-600 dark:text-rose-400" />
                            <span>Перегруз ({st.overloadDays} дн.)</span>
                          </span>
                        ) : st && st.criticalDays > 0 ? (
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900/60 px-1.5 py-0.5 rounded">
                            <AlertTriangle className="w-3 h-3 text-red-600 dark:text-red-400" />
                            <span>Срыв ({st.criticalDays} дн.)</span>
                          </span>
                        ) : st && st.riskyDays > 0 ? (
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-900/60 px-1.5 py-0.5 rounded">
                            <Clock className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                            <span>Малый запас ({st.riskyDays} дн.)</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                            <span>В графике</span>
                          </span>
                        )}
                      </div>
                    </td>

                    {capacityDates.map((date) => {
                      const key = `${dept.department}__${date}`;
                      const cell = cellMap.get(key);
                      if (!cell) return <td key={key} />;

                      const used = cell.cases.length;
                      const isSelected = effectiveSelectedCellKey === key;
                      const desc = getCapacityCellDescriptor(
                        used,
                        cell.orSlotsTotal,
                        cell.bedsPlanned,
                        cell.bedsTotal,
                        cell.orSlotsCritical,
                        cell.orSlotsAtRisk
                      );

                      if (matrixViewMode === 'heatmap') {
                        return (
                          <td key={key} className="p-1 align-middle">
                            <button
                              type="button"
                              onClick={() => setSelectedCellKey(key)}
                              className={`w-full rounded-lg p-2 text-center transition-all flex flex-col justify-center items-center ${
                                isSelected
                                  ? 'ring-2 ring-teal-500 ring-offset-1 dark:ring-offset-slate-900 shadow-md'
                                  : 'hover:opacity-90'
                              } ${
                                desc.state === 'overload'
                                  ? 'bg-rose-600 dark:bg-rose-700 text-white font-bold animate-subtle-breath'
                                  : desc.state === 'critical'
                                  ? 'bg-red-500 dark:bg-red-600 text-white font-semibold'
                                  : desc.state === 'at_risk'
                                  ? 'bg-amber-400 dark:bg-amber-500 text-amber-950 font-semibold'
                                  : desc.state === 'high_load'
                                  ? 'bg-amber-100 dark:bg-amber-900/60 text-amber-950 dark:text-amber-200 font-medium'
                                  : desc.state === 'free'
                                  ? 'bg-slate-100 dark:bg-slate-800/50 text-slate-400 dark:text-slate-500'
                                  : 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-950 dark:text-emerald-200 font-medium'
                              }`}
                              style={{ minHeight: '74px' }}
                            >
                              <div className="font-mono text-xs font-bold tabular-nums">
                                ОП {used}/{cell.orSlotsTotal}
                              </div>
                              <div className="font-mono text-[10px] tabular-nums opacity-85">
                                {cell.bedsPlanned}/{cell.bedsTotal} к.
                              </div>
                              <div className="text-[9.5px] font-semibold mt-0.5 truncate max-w-full">
                                {desc.state === 'overload'
                                  ? '⚠️ ПЕРЕГРУЗ'
                                  : desc.state === 'critical'
                                  ? `! ${cell.orSlotsCritical} срыв`
                                  : desc.state === 'at_risk'
                                  ? `! ${cell.orSlotsAtRisk} риск`
                                  : desc.state === 'free'
                                  ? 'Свободно'
                                  : '✓ Норма'}
                              </div>
                            </button>
                          </td>
                        );
                      }

                      // Detailed Gauge Mode
                      return (
                        <td key={key} className="p-1 align-middle">
                          <button
                            type="button"
                            onClick={() => setSelectedCellKey(key)}
                            className={`w-full rounded-xl border text-left transition-all relative overflow-hidden flex flex-col justify-between ${
                              desc.borderClass
                            } ${desc.bgClass} ${desc.glowClass} ${
                              isSelected
                                ? 'ring-2 ring-teal-600 dark:ring-teal-400 shadow-md'
                                : 'hover:scale-[1.02] hover:shadow-xs'
                            }`}
                            style={{ minHeight: '94px' }}
                          >
                            {/* Top 3px accent line */}
                            <div className={`h-1 w-full ${desc.topAccentClass}`} />

                            <div className="p-2 space-y-1.5 flex-1 flex flex-col justify-between">
                              {/* Numbers Row */}
                              <div className="flex items-center justify-between gap-1">
                                <div className="flex items-baseline gap-1">
                                  <span className="text-[9.5px] uppercase font-semibold text-slate-400 dark:text-slate-500">
                                    ОП
                                  </span>
                                  <span
                                    className={`font-mono text-xs font-bold tabular-nums ${
                                      desc.isOverload
                                        ? 'text-rose-700 dark:text-rose-300'
                                        : 'text-slate-900 dark:text-slate-100'
                                    }`}
                                  >
                                    {used}/{cell.orSlotsTotal}
                                  </span>
                                </div>
                                <div className="flex items-baseline gap-1">
                                  <BedDouble
                                    className="w-3 h-3 text-slate-400 dark:text-slate-500"
                                    aria-hidden="true"
                                  />
                                  <span
                                    className={`font-mono text-[10.5px] tabular-nums font-semibold ${
                                      cell.bedsPlanned > cell.bedsTotal
                                        ? 'text-rose-700 dark:text-rose-300 font-bold'
                                        : 'text-slate-700 dark:text-slate-300'
                                    }`}
                                  >
                                    {cell.bedsPlanned}/{cell.bedsTotal}
                                  </span>
                                </div>
                              </div>

                              {/* Dual micro-gauges: OR slots track + Bed occupancy bar */}
                              <div className="space-y-1">
                                {/* OR slot blocks */}
                                <div className="flex items-center gap-0.5 h-1.5 w-full bg-slate-200/80 dark:bg-slate-800 rounded-xs overflow-hidden">
                                  {Array.from({
                                    length: Math.max(cell.orSlotsTotal, used),
                                  }).map((_, slotIdx) => {
                                    const isSlotFilled = slotIdx < used;
                                    const isSlotExcess = slotIdx >= cell.orSlotsTotal;
                                    return (
                                      <div
                                        key={slotIdx}
                                        className={`h-full flex-1 rounded-xs transition-colors ${
                                          isSlotExcess
                                            ? 'bg-rose-600 dark:bg-rose-500 animate-pulse'
                                            : isSlotFilled
                                            ? desc.orBarColor === '#E11D48'
                                              ? 'bg-rose-600 dark:bg-rose-500'
                                              : desc.orBarColor === '#DC2626'
                                              ? 'bg-red-600 dark:bg-red-500'
                                              : desc.orBarColor === '#D97706'
                                              ? 'bg-amber-500 dark:bg-amber-400'
                                              : 'bg-emerald-600 dark:bg-emerald-500'
                                            : 'bg-transparent'
                                        }`}
                                      />
                                    );
                                  })}
                                </div>

                                {/* Bed occupancy bar with 85% norm tick */}
                                <div className="relative h-1 w-full bg-slate-200/80 dark:bg-slate-800 rounded-xs overflow-hidden">
                                  <div
                                    className={`h-full rounded-xs transition-all ${
                                      cell.bedsPlanned > cell.bedsTotal
                                        ? 'bg-rose-600 dark:bg-rose-500'
                                        : cell.bedsPlanned / Math.max(1, cell.bedsTotal) >= 0.85
                                        ? 'bg-amber-500 dark:bg-amber-400'
                                        : 'bg-teal-600 dark:bg-teal-500'
                                    }`}
                                    style={{
                                      width: `${Math.min(
                                        100,
                                        Math.round(
                                          (cell.bedsPlanned / Math.max(1, cell.bedsTotal)) * 100
                                        )
                                      )}%`,
                                    }}
                                  />
                                  <div
                                    className="absolute top-0 bottom-0 w-0.5 bg-slate-400 dark:bg-slate-500 opacity-60 pointer-events-none"
                                    style={{ left: '85%' }}
                                  />
                                </div>
                              </div>

                              {/* Status / Alert Micro Badge */}
                              <div className="pt-0.5">
                                {desc.state === 'overload' ? (
                                  <span className="inline-flex items-center gap-1 w-full justify-center px-1 py-0.5 text-[9px] font-bold rounded bg-rose-100 dark:bg-rose-950 text-rose-900 dark:text-rose-200 border border-rose-300 dark:border-rose-800">
                                    <AlertOctagon className="w-2.5 h-2.5 text-rose-600 dark:text-rose-400 shrink-0" />
                                    <span className="truncate">{desc.shortLabel}</span>
                                  </span>
                                ) : desc.state === 'critical' ? (
                                  <span className="inline-flex items-center gap-1 w-full justify-center px-1 py-0.5 text-[9px] font-bold rounded bg-red-100 dark:bg-red-950 text-red-900 dark:text-red-200 border border-red-300 dark:border-red-800">
                                    <AlertTriangle className="w-2.5 h-2.5 text-red-600 dark:text-red-400 shrink-0" />
                                    <span className="truncate">{desc.shortLabel}</span>
                                  </span>
                                ) : desc.state === 'at_risk' ? (
                                  <span className="inline-flex items-center gap-1 w-full justify-center px-1 py-0.5 text-[9px] font-medium rounded bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-800">
                                    <Clock className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400 shrink-0" />
                                    <span className="truncate">{desc.shortLabel}</span>
                                  </span>
                                ) : desc.state === 'high_load' ? (
                                  <span className="text-[9px] text-amber-700 dark:text-amber-300 font-medium block text-center truncate">
                                    План 85–100%
                                  </span>
                                ) : desc.state === 'free' ? (
                                  <span className="text-[9px] text-slate-400 dark:text-slate-500 block text-center truncate">
                                    Свободно
                                  </span>
                                ) : (
                                  <span className="text-[9px] text-emerald-700 dark:text-emerald-400 font-medium block text-center truncate">
                                    ✓ В норме
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Cell Inspector + Reserve Swap */}
      {selectedCell && (
        <section
          aria-label="Выбранный день и резерв"
          className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start"
        >
          <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {selectedCell.department} · {formatShortDateRu(selectedCell.date)}
                </h3>
                <InfoTooltip
                  text={`${selectedCell.orBlockName}. Места в ОП: ${selectedCell.cases.length}/${selectedCell.orSlotsTotal}. Койки: ${selectedCell.bedsPlanned}/${selectedCell.bedsTotal}.`}
                />
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                ОП {selectedCell.cases.length}/{selectedCell.orSlotsTotal}
              </span>
            </div>

            {/* Overload / Risk Context Banner */}
            {(selectedCell.cases.length > selectedCell.orSlotsTotal ||
              selectedCell.bedsPlanned > selectedCell.bedsTotal ||
              selectedCell.orSlotsCritical > 0 ||
              selectedCell.orSlotsAtRisk > 0) && (
              <div className="px-5 py-2.5 bg-rose-50/80 dark:bg-rose-950/40 border-b border-rose-200 dark:border-rose-900/60 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <AlertOctagon className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span className="text-rose-950 dark:text-rose-200 font-medium">
                    {selectedCell.cases.length > selectedCell.orSlotsTotal
                      ? `Перегрузка операционной: назначено ${selectedCell.cases.length} при плане ${selectedCell.orSlotsTotal} мест.`
                      : selectedCell.bedsPlanned > selectedCell.bedsTotal
                      ? `Коечный дефицит: требуется ${selectedCell.bedsPlanned} коек при фонде ${selectedCell.bedsTotal}.`
                      : selectedCell.orSlotsCritical > 0
                      ? `Срыв срока обследования: у ${selectedCell.orSlotsCritical} пациентов просрочены или не готовы обязательные анализы.`
                      : `Малый запас времени: у ${selectedCell.orSlotsAtRisk} пациентов запас 0-1 день.`}
                  </span>
                </div>
                {reserveCandidates.length > 0 && (
                  <span className="text-[11px] font-semibold text-rose-800 dark:text-rose-300">
                    Доступно {reserveCandidates.length} кандидатов из листа ожидания
                  </span>
                )}
              </div>
            )}

            {selectedCell.cases.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Все места в операционной свободны ({selectedCell.orSlotsTotal})
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {selectedCell.cases.map((c) => {
                  const isRisky =
                    c.readiness.level === 'critical' || c.readiness.level === 'at_risk';
                  const topCandidate = reserveCandidates[0];

                  return (
                    <div
                      key={c.ehr_case_id}
                      className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-xs text-slate-900 dark:text-slate-100">
                            {c.patientName}
                          </span>
                          <span className="text-xs font-mono text-slate-400">
                            {c.orSlotCode ?? 'ОП'} · {c.hosp_plan_diag ?? '—'}
                          </span>
                        </div>
                        <div
                          className={`inline-flex items-center gap-1 text-xs font-medium ${READINESS_TEXT_CLASS[c.readiness.level]}`}
                        >
                          {isRisky ? (
                            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>
                            {READINESS_LABEL[c.readiness.level]} ({c.readiness.completedCount}/
                            {c.readiness.totalCount})
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {isRisky && topCandidate && (
                          <button
                            type="button"
                            onClick={() =>
                              swapSlotWithReserve(
                                c.ehr_case_id,
                                topCandidate.ehr_case_id,
                                selectedCell.date
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-amber-600 hover:bg-amber-700 text-white rounded-lg transition-colors whitespace-nowrap"
                          >
                            <ArrowLeftRight className="w-3 h-3" aria-hidden="true" />
                            <span>Заменить: {topCandidate.patientName}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (doctorFilter !== 'all' && c.doctor_emp_id !== doctorFilter) {
                              setDoctorFilter('all');
                            }
                            setSelectedCaseId(c.ehr_case_id);
                            setMode('physician');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
                        >
                          <span>Анализы</span>
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Reserve Pool */}
          <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Готовый резерв ({reserveCandidates.length})
              </h3>
              <InfoTooltip text="Обследованные пациенты этого отделения без назначенной даты. Они готовы занять освободившееся место." />
            </div>
            {reserveCandidates.length === 0 ? (
              <div className="p-5 text-xs text-slate-500 dark:text-slate-400">
                Резерв пуст
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {reserveCandidates.map((cand) => (
                  <div
                    key={cand.ehr_case_id}
                    className="px-5 py-3 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {cand.patientName}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-mono">{cand.hosp_plan_diag ?? '—'}</span> ·{' '}
                        {cand.pay_type ?? '—'} · {cand.readiness.completedCount}/
                        {cand.readiness.totalCount}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (doctorFilter !== 'all' && cand.doctor_emp_id !== doctorFilter) {
                          setDoctorFilter('all');
                        }
                        setSelectedCaseId(cand.ehr_case_id);
                        setMode('physician');
                      }}
                      className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0"
                    >
                      Назначить
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
