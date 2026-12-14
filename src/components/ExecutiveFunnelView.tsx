import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ExternalLink,
  Moon,
} from 'lucide-react';
import { useLogDashboard } from '../context/LogDashboardContext';
import { DOCTORS } from '../data/referenceData';
import {
  computeDepartmentComparison,
  computeDoctorComparison,
  computePayVmpReferralStats,
  computePlanAccuracy,
  computeSleepers,
  computeWaitDistribution,
} from '../engine/analyticsEngine';
import { LogEventType } from '../types/log';
import {
  formatDateTimeRu,
  formatRub,
  formatShortDateRu,
} from '../utils/formatters';
import { READINESS_LABEL, READINESS_TEXT_CLASS } from '../utils/statusStyles';
import { InfoTooltip } from './InfoTooltip';

const PAY_COLORS: Record<string, string> = {
  ОМС: '#2F6FED',
  ВМП: '#6D5BD0',
  ДМС: '#0E7E74',
  Платно: '#B7791F',
};

export const ExecutiveFunnelView: React.FC = () => {
  const {
    facilityCases,
    filteredCases: scopedCases,
    filteredEvents,
    funnelStats,
    metrics,
    departmentFilter,
    setDepartmentFilter,
    doctorFilter,
    setDoctorFilter,
    simNowIso,
    setMode,
    setSelectedCaseId,
  } = useLogDashboard();

  const [selectedStage, setSelectedStage] = useState<LogEventType>('Запланирован в ЛОГ');
  const [hoveredStage, setHoveredStage] = useState<LogEventType | null>(null);
  const [hoveredBinIdx, setHoveredBinIdx] = useState<number | null>(null);

  const selectedDoctor = useMemo(
    () => (doctorFilter !== 'all' ? DOCTORS.find((d) => d.id === doctorFilter) ?? null : null),
    [doctorFilter]
  );

  const waitHist = useMemo(() => computeWaitDistribution(scopedCases), [scopedCases]);
  const deptComparison = useMemo(
    () => computeDepartmentComparison(facilityCases, simNowIso),
    [facilityCases, simNowIso]
  );
  const doctorComparison = useMemo(
    () => computeDoctorComparison(facilityCases, departmentFilter),
    [facilityCases, departmentFilter]
  );
  const planAccuracy = useMemo(() => computePlanAccuracy(scopedCases), [scopedCases]);
  const sleepers = useMemo(
    () => computeSleepers(scopedCases, simNowIso),
    [scopedCases, simNowIso]
  );
  const payVmpRef = useMemo(
    () => computePayVmpReferralStats(scopedCases),
    [scopedCases]
  );

  const stageCases = useMemo(() => {
    return scopedCases
      .filter((c) => c.events.some((e) => e.event === selectedStage))
      .sort((a, b) => (b.latestEventDate > a.latestEventDate ? 1 : -1))
      .slice(0, 15);
  }, [scopedCases, selectedStage]);

  const recentEvents = useMemo(
    () =>
      [...filteredEvents]
        .sort((a, b) => b.event_date.localeCompare(a.event_date))
        .slice(0, 14),
    [filteredEvents]
  );

  const readinessTotal = Math.max(1, metrics.scheduledCases);

  const funnelCounts = useMemo(() => {
    const added = scopedCases.length;
    const planned = scopedCases.filter((c) =>
      c.events.some((e) => e.event === 'Запланирован в ЛОГ')
    ).length;
    const po = scopedCases.filter((c) =>
      c.events.some((e) => e.event === 'Создано обращение в ПО')
    ).length;
    const sleepCount = sleepers.length;
    const cancelCount = scopedCases.filter(
      (c) => c.latestEvent === 'Отмена запланированной госпитализации'
    ).length;
    const retCount = scopedCases.filter((c) => c.latestEvent === 'Вернулся в ПО').length;
    const delCount = scopedCases.filter(
      (c) => c.latestEvent === 'Удален из ЛОГ'
    ).length;
    const inProgressCount = metrics.scheduledCases;
    return {
      added,
      planned,
      po,
      sleepCount,
      cancelCount,
      retCount,
      delCount,
      inProgressCount,
    };
  }, [scopedCases, sleepers.length, metrics.scheduledCases]);

  const maxHistBin = Math.max(1, ...waitHist.bins.map((b) => b.count));
  const accR = 60;
  const accC = 2 * Math.PI * accR;
  const accDash = (accC * planAccuracy.onTimePct) / 100;

  const focusStage = hoveredStage ?? selectedStage;

  return (
    <div className="space-y-5">
      {/* Executive Scope Header */}
      <section
        aria-label="Масштаб обзора"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => {
              setDepartmentFilter('all');
              setDoctorFilter('all');
            }}
            className={`px-2.5 py-1 rounded-lg font-medium transition-colors whitespace-nowrap ${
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
                className={`px-2.5 py-1 rounded-lg font-medium transition-colors whitespace-nowrap ${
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
              <span className="font-semibold text-teal-800 dark:text-teal-300 whitespace-nowrap">
                {selectedDoctor.name} ({selectedDoctor.spec})
              </span>
            </>
          )}

          <InfoTooltip text="По умолчанию показана сводка по всей больнице и всем врачам. Выберите отделение или конкретного хирурга в таблицах ниже либо в верхней панели." />
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Случаев: {metrics.totalCases} · Врачей:{' '}
            {doctorFilter !== 'all' ? 1 : doctorComparison.length}
          </span>
          {selectedDoctor && (
            <button
              type="button"
              onClick={() => {
                setSelectedCaseId(null);
                setMode('physician');
              }}
              className="inline-flex items-center gap-1 font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
            >
              <span>Открыть прием врача</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </section>

      {/* Executive KPI Strip */}
      <section
        aria-label="Ключевые показатели КДО"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Активная очередь</span>
            <InfoTooltip
              text={`Всего случаев: ${metrics.totalCases}. С датой: ${metrics.scheduledCases}. Без даты: ${metrics.unscheduledCount}.`}
            />
          </div>
          <div className="mt-2.5 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
              {metrics.activeQueueCases}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              с датой {metrics.scheduledCases} · без {metrics.unscheduledCount}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Угроза переноса</span>
            <InfoTooltip
              text={`Нарушение срока (не успевают сдать анализы): ${metrics.criticalCount}. Запас не больше 1 дня: ${metrics.atRiskCount}.`}
            />
          </div>
          <div className="mt-2.5 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums tracking-tight text-red-700 dark:text-red-400">
              {metrics.atRiskCount + metrics.criticalCount}
            </span>
            <span className="text-xs font-mono tabular-nums text-amber-700 dark:text-amber-400">
              {Math.round(
                ((metrics.atRiskCount + metrics.criticalCount) / readinessTotal) * 100
              )}
              % плана
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Средний срок ожидания</span>
            <InfoTooltip
              text={`Половина пациентов ждет не дольше ${waitHist.median} дн., 90% укладываются в ${waitHist.p90} дн. Дольше нормы 30 дней ждут ${waitHist.over30Pct}%. Поступили в ПО: ${metrics.conversionToAdmissionPct}%.`}
            />
          </div>
          <div className="mt-2.5 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
              {waitHist.median} дн.
            </span>
            <span className="text-xs font-mono tabular-nums text-teal-700 dark:text-teal-400">
              в ПО {metrics.conversionToAdmissionPct}%
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Потери от поздних отмен</span>
            <InfoTooltip
              text={`Потерянный доход при отменах менее чем за 48 часов (${metrics.lateCancellations48h} сл.) и простое ${metrics.wastedBedDays} койко-дней.`}
            />
          </div>
          <div className="mt-2.5 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
              {formatRub(metrics.estimatedFinancialLossRub)}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              &lt;48ч: {metrics.lateCancellations48h}
            </span>
          </div>
        </div>
      </section>

      {/* Editorial Swimlane Funnel + Live Event Stream */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <section
          aria-label="Воронка ЛОГ"
          className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Воронка госпитализации
              </h2>
              <InfoTooltip text="Движение пациентов в листе ожидания до приемного отделения и ветви выбытия. Нажмите на блок, чтобы открыть список случаев." />
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {filteredEvents.length} событий · задним числом {metrics.retroEditSharePct}%
            </div>
          </div>

          <div className="p-5 pb-3 w-full overflow-x-auto">
            <svg
              viewBox="0 0 880 288"
              className="w-full min-w-[660px] h-auto block"
              role="img"
              aria-label="Схема потоков воронки ЛОГ"
            >
              <defs>
                <pattern
                  id="funnelDotGrid"
                  width="18"
                  height="18"
                  patternUnits="userSpaceOnUse"
                >
                  <circle
                    cx="1.5"
                    cy="1.5"
                    r="0.8"
                    className="fill-slate-300/70 dark:fill-slate-700/60"
                  />
                </pattern>
                <linearGradient id="kdoFlowGrad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#0E7E74" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#0E7E74" stopOpacity="0.09" />
                </linearGradient>
                <marker
                  id="fnArrowTeal"
                  viewBox="0 0 8 8"
                  refX="7"
                  refY="4"
                  markerWidth="5"
                  markerHeight="5"
                  orient="auto"
                >
                  <path d="M0,1 L7,4 L0,7 Z" fill="#0E7E74" />
                </marker>
              </defs>

              {/* Subtle architectural dot backdrop */}
              <rect x="0" y="0" width="880" height="288" rx="8" fill="url(#funnelDotGrid)" />

              {/* Swimlane divider & labels */}
              <line
                x1="14"
                y1="158"
                x2="866"
                y2="158"
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeDasharray="4 4"
              />
              <text
                x="16"
                y="18"
                className="fill-slate-500 dark:fill-slate-400 text-[10px] font-semibold"
              >
                Основной путь пациента
              </text>
              <text
                x="16"
                y="176"
                className="fill-slate-500 dark:fill-slate-400 text-[10px] font-semibold"
              >
                Ожидание, отмены и возвраты
              </text>

              {(() => {
                const a = Math.max(1, funnelCounts.added);
                const vals = [
                  funnelCounts.added,
                  funnelCounts.planned,
                  funnelCounts.po,
                ];
                const xs = [16, 316, 616];
                const boxW = 246;
                const cy = 84;
                const maxH = 74;

                const mainNodes = [
                  {
                    x: xs[0],
                    title: 'Вход в ЛОГ',
                    val: funnelCounts.added,
                    pct: 100,
                    stage: 'Добавлен в ЛОГ' as LogEventType,
                    accent: '#0F172A',
                  },
                  {
                    x: xs[1],
                    title: 'Назначена дата',
                    val: funnelCounts.planned,
                    pct: Math.round((funnelCounts.planned / a) * 100),
                    stage: 'Запланирован в ЛОГ' as LogEventType,
                    accent: '#0E7E74',
                  },
                  {
                    x: xs[2],
                    title: 'Приемное отделение',
                    val: funnelCounts.po,
                    pct: Math.round((funnelCounts.po / a) * 100),
                    stage: 'Создано обращение в ПО' as LogEventType,
                    accent: '#059669',
                  },
                ];

                const branches = [
                  {
                    x: 98,
                    srcX: xs[0] + 82,
                    label: 'Без даты',
                    val: funnelCounts.sleepCount,
                    pct: Math.round((funnelCounts.sleepCount / a) * 100),
                    stage: 'Добавлен в ЛОГ' as LogEventType,
                    stroke: '#6D5BD0',
                    textClass: 'fill-violet-700 dark:fill-violet-400',
                  },
                  {
                    x: 270,
                    srcX: xs[1] + 54,
                    label: 'На подготовке',
                    val: funnelCounts.inProgressCount,
                    pct: Math.round((funnelCounts.inProgressCount / a) * 100),
                    stage: 'Запланирован в ЛОГ' as LogEventType,
                    stroke: '#0E7E74',
                    textClass: 'fill-teal-700 dark:fill-teal-400',
                  },
                  {
                    x: 442,
                    srcX: xs[1] + 126,
                    label: 'Отмена даты',
                    val: funnelCounts.cancelCount,
                    pct: Math.round((funnelCounts.cancelCount / a) * 100),
                    stage: 'Отмена запланированной госпитализации' as LogEventType,
                    stroke: '#C2413B',
                    textClass: 'fill-red-700 dark:fill-red-400',
                  },
                  {
                    x: 614,
                    srcX: xs[2] + 68,
                    label: 'Возврат из ПО',
                    val: funnelCounts.retCount,
                    pct: Math.round((funnelCounts.retCount / a) * 100),
                    stage: 'Вернулся в ПО' as LogEventType,
                    stroke: '#B7791F',
                    textClass: 'fill-amber-700 dark:fill-amber-400',
                  },
                  {
                    x: 786,
                    srcX: xs[0] + 195,
                    label: 'Удален из ЛОГ',
                    val: funnelCounts.delCount,
                    pct: Math.round((funnelCounts.delCount / a) * 100),
                    stage: 'Удален из ЛОГ' as LogEventType,
                    stroke: '#64748B',
                    textClass: 'fill-slate-700 dark:fill-slate-300',
                  },
                ];

                return (
                  <>
                    {/* Proportional Flow Ribbons */}
                    {[0, 1].map((i) => {
                      const h1 = Math.max(8, (maxH * vals[i]) / a);
                      const h2 = Math.max(8, (maxH * vals[i + 1]) / a);
                      const x1 = xs[i] + boxW;
                      const x2 = xs[i + 1];
                      const mid = (x1 + x2) / 2;
                      const d = `M${x1},${cy - h1 / 2} C${mid},${cy - h1 / 2} ${mid},${cy - h2 / 2} ${x2},${cy - h2 / 2} L${x2},${cy + h2 / 2} C${mid},${cy + h2 / 2} ${mid},${cy + h1 / 2} ${x1},${cy + h1 / 2} Z`;
                      const conv = vals[i] ? Math.round((vals[i + 1] / vals[i]) * 100) : 0;
                      return (
                        <g key={i}>
                          <path d={d} fill="url(#kdoFlowGrad)" />
                          <line
                            x1={x1}
                            y1={cy}
                            x2={x2 - 4}
                            y2={cy}
                            stroke="#0E7E74"
                            strokeWidth="1.2"
                            strokeOpacity="0.45"
                            markerEnd="url(#fnArrowTeal)"
                          />
                          <rect
                            x={mid - 20}
                            y={cy - 11}
                            width={40}
                            height={22}
                            rx={4}
                            className="fill-white dark:fill-slate-900 stroke-teal-700/30 dark:stroke-teal-400/30"
                          />
                          <text
                            x={mid}
                            y={cy + 4}
                            textAnchor="middle"
                            className="fill-teal-800 dark:fill-teal-300 font-mono text-[11px] font-bold"
                          >
                            {conv}%
                          </text>
                        </g>
                      );
                    })}

                    {/* Drop-off curved connectors */}
                    {branches.map((branch) => {
                      const isDimmed =
                        hoveredStage !== null && focusStage !== branch.stage;
                      const d = `M${branch.srcX},136 C${branch.srcX},166 ${branch.x},166 ${branch.x},196`;
                      return (
                        <path
                          key={`edge-${branch.label}`}
                          d={d}
                          fill="none"
                          stroke={branch.stroke}
                          strokeWidth={focusStage === branch.stage ? 1.8 : 1.1}
                          strokeDasharray="3 3"
                          opacity={isDimmed ? 0.2 : 0.65}
                        />
                      );
                    })}

                    {/* Primary Nodes */}
                    {mainNodes.map((node) => {
                      const isSelected = selectedStage === node.stage;
                      const isDimmed =
                        hoveredStage !== null && focusStage !== node.stage;
                      return (
                        <g
                          key={node.stage}
                          role="button"
                          tabIndex={0}
                          aria-label={`Этап ${node.title}: ${node.val} случаев`}
                          onClick={() => setSelectedStage(node.stage)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedStage(node.stage);
                            }
                          }}
                          onMouseEnter={() => setHoveredStage(node.stage)}
                          onMouseLeave={() => setHoveredStage(null)}
                          className="cursor-pointer transition-opacity focus:outline-none"
                          opacity={isDimmed ? 0.45 : 1}
                        >
                          <rect
                            x={node.x}
                            y={32}
                            width={boxW}
                            height={104}
                            rx={8}
                            className={
                              isSelected
                                ? 'fill-white dark:fill-slate-950 stroke-teal-700 dark:stroke-teal-400'
                                : 'fill-white dark:fill-slate-950 stroke-slate-200 dark:stroke-slate-800'
                            }
                            strokeWidth={isSelected ? 2 : 1}
                          />
                          {/* Crisp 2px top structural accent bar */}
                          <rect
                            x={node.x + 12}
                            y={32}
                            width={36}
                            height={2.5}
                            rx={1}
                            fill={node.accent}
                          />
                          <text
                            x={node.x + 14}
                            y={54}
                            className="fill-slate-500 dark:fill-slate-400 text-[10px] font-semibold tracking-wider"
                          >
                            {node.title}
                          </text>
                          <text
                            x={node.x + 14}
                            y={92}
                            className="fill-slate-900 dark:fill-slate-100 font-mono text-[28px] font-bold"
                          >
                            {node.val}
                          </text>
                          <text
                            x={node.x + boxW - 14}
                            y={92}
                            textAnchor="end"
                            className="fill-slate-500 dark:fill-slate-400 font-mono text-[13px] font-semibold"
                          >
                            {node.pct}%
                          </text>
                          {/* Subtle inline progress bar */}
                          <rect
                            x={node.x + 14}
                            y={112}
                            width={boxW - 28}
                            height={4}
                            rx={2}
                            className="fill-slate-100 dark:fill-slate-800"
                          />
                          <rect
                            x={node.x + 14}
                            y={112}
                            width={Math.max(4, ((boxW - 28) * node.pct) / 100)}
                            height={4}
                            rx={2}
                            fill={node.accent}
                            opacity={0.85}
                          />
                        </g>
                      );
                    })}

                    {/* Branch Outcome Nodes */}
                    {branches.map((branch) => {
                      const isActive = selectedStage === branch.stage;
                      const isDimmed =
                        hoveredStage !== null && focusStage !== branch.stage;
                      return (
                        <g
                          key={branch.label}
                          role="button"
                          tabIndex={0}
                          aria-label={`Ветвь ${branch.label}: ${branch.val} случаев`}
                          onClick={() => setSelectedStage(branch.stage)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedStage(branch.stage);
                            }
                          }}
                          onMouseEnter={() => setHoveredStage(branch.stage)}
                          onMouseLeave={() => setHoveredStage(null)}
                          className="cursor-pointer transition-opacity focus:outline-none"
                          opacity={isDimmed ? 0.45 : 1}
                        >
                          <rect
                            x={branch.x - 76}
                            y={196}
                            width={152}
                            height={68}
                            rx={8}
                            className={
                              isActive
                                ? 'fill-white dark:fill-slate-950 stroke-teal-700 dark:stroke-teal-400'
                                : 'fill-white dark:fill-slate-950 stroke-slate-200 dark:stroke-slate-800'
                            }
                            strokeWidth={isActive ? 1.8 : 1}
                          />
                          <text
                            x={branch.x}
                            y={216}
                            textAnchor="middle"
                            className="fill-slate-500 dark:fill-slate-400 text-[10.5px] font-medium"
                          >
                            {branch.label}
                          </text>
                          <text
                            x={branch.x}
                            y={246}
                            textAnchor="middle"
                            className={`${branch.textClass} font-mono text-[18px] font-bold`}
                          >
                            {branch.val}{' '}
                            <tspan className="fill-slate-400 dark:fill-slate-500 text-[11px] font-normal">
                              ({branch.pct}%)
                            </tspan>
                          </text>
                        </g>
                      );
                    })}
                  </>
                );
              })()}
            </svg>
          </div>

          {/* Unified Hairline 8-Event Selector (No nested card boxes) */}
          <div className="border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 divide-x divide-y divide-slate-200 dark:divide-slate-800">
            {funnelStats.map((st) => {
              const active = selectedStage === st.event;
              return (
                <button
                  key={st.event}
                  type="button"
                  onClick={() => setSelectedStage(st.event)}
                  onMouseEnter={() => setHoveredStage(st.event)}
                  onMouseLeave={() => setHoveredStage(null)}
                  className={`text-left px-4 py-2.5 text-xs transition-colors ${
                    active
                      ? 'bg-teal-50/80 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                    {st.label}
                  </div>
                  <div className="font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                    {st.caseCount} сл. · {st.sharePct}%
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Live Stream */}
        <aside
          aria-label="События ЛОГ"
          className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
        >
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Журнал событий
              </h3>
              <InfoTooltip text="Последние записи из потока событий и решения врачей на приеме." />
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              {recentEvents.length}
            </span>
          </div>
          <div className="max-h-[456px] overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
            {recentEvents.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Нет событий в выборке
              </div>
            ) : (
              recentEvents.map((ev, idx) => (
                <div
                  key={`${ev.ehr_case_id}-${ev.event_date}-${idx}`}
                  className="px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {ev.event}
                    </span>
                    <span className="font-mono tabular-nums text-slate-400 shrink-0">
                      {formatDateTimeRu(ev.event_date)}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="truncate">
                      <span className="font-mono text-slate-700 dark:text-slate-300">
                        {ev.hosp_plan_diag ?? '—'}
                      </span>{' '}
                      · {ev.hosp_plan_department ?? '—'}
                    </span>
                    {ev.ehr_case_id && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCaseId(ev.ehr_case_id);
                          setMode('physician');
                        }}
                        className="inline-flex items-center gap-0.5 text-teal-700 dark:text-teal-400 hover:underline shrink-0"
                      >
                        <span>Прием</span>
                        <ArrowRight className="w-3 h-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </aside>
      </div>

      {/* Editorial Wait Histogram, Shared-Axis Department Boxplots & Plan Accuracy */}
      <section
        aria-label="Сроки и точность"
        className="grid grid-cols-1 lg:grid-cols-12 gap-5"
      >
        {/* Wait Time Histogram with Normative vs Over-Norm Zones */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Срок ожидания (дн.)
              </h3>
              <InfoTooltip
                text={`Распределение дней ожидания до плановой госпитализации. Половина пациентов ждет до ${waitHist.median} дн., 90% до ${waitHist.p90} дн. Дольше нормы 30 дней: ${waitHist.over30Pct}%.`}
              />
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {hoveredBinIdx !== null
                ? `${waitHist.bins[hoveredBinIdx].label} дн.: ${waitHist.bins[hoveredBinIdx].count} сл.`
                : `Норма ≤ 30 дн. (${100 - waitHist.over30Pct}%)`}
            </span>
          </div>

          <div className="mt-4">
            <svg viewBox="0 0 460 194" className="w-full h-auto block">
              {/* Normative Zone vs Breach Zone backdrop */}
              <rect
                x="14"
                y="18"
                width="254"
                height="136"
                rx="4"
                className="fill-slate-50/90 dark:fill-slate-950/60"
              />
              <rect
                x="268"
                y="18"
                width="178"
                height="136"
                rx="4"
                className="fill-red-50/50 dark:fill-red-950/20"
              />

              {/* Horizontal hairlines */}
              {[0, 0.5, 1].map((f) => {
                const y = 154 - f * 116;
                return (
                  <line
                    key={f}
                    x1="14"
                    y1={y}
                    x2="446"
                    y2={y}
                    className="stroke-slate-200/70 dark:stroke-slate-800/80"
                  />
                );
              })}

              {/* 30-day SLA dashed line */}
              <line
                x1="268"
                y1="14"
                x2="268"
                y2="154"
                stroke="#D97706"
                strokeWidth="1.4"
                strokeDasharray="4 3"
              />
              <text
                x="264"
                y="12"
                textAnchor="end"
                className="fill-amber-700 dark:fill-amber-400 font-mono text-[9.5px] font-semibold"
              >
                Норма 30 дн.
              </text>

              {waitHist.bins.map((bin, idx) => {
                const barH = bin.count === 0 ? 0 : Math.max(4, (bin.count / maxHistBin) * 114);
                const x = 22 + idx * 60;
                const y = 154 - barH;
                const isHover = hoveredBinIdx === idx;
                return (
                  <g
                    key={bin.label}
                    onMouseEnter={() => setHoveredBinIdx(idx)}
                    onMouseLeave={() => setHoveredBinIdx(null)}
                    className="cursor-pointer"
                  >
                    {barH > 0 && (
                      <rect
                        x={x}
                        y={y}
                        width={42}
                        height={barH}
                        rx={3}
                        fill={bin.overNorm ? '#DC2626' : '#0F766E'}
                        opacity={
                          hoveredBinIdx === null || isHover
                            ? bin.overNorm
                              ? 0.85
                              : 0.88
                            : 0.35
                        }
                      />
                    )}
                    <text
                      x={x + 21}
                      y={y - 6}
                      textAnchor="middle"
                      className="fill-slate-800 dark:fill-slate-200 font-mono text-[11px] font-semibold"
                    >
                      {bin.count}
                    </text>
                    <text
                      x={x + 21}
                      y={174}
                      textAnchor="middle"
                      className="fill-slate-500 dark:fill-slate-400 font-mono text-[10.5px]"
                    >
                      {bin.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Shared-Axis Department Box Plots with 30-day SLA marker */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Ожидание по отделениям
              </h3>
              <InfoTooltip text="Разброс сроков ожидания по каждому отделению относительно нормы 30 дней. Нажмите на отделение для отбора данных." />
            </div>
            <span className="text-[11px] font-mono tabular-nums text-amber-700 dark:text-amber-400">
              │ 30 дн.
            </span>
          </div>

          <div className="mt-4 relative space-y-2.5">
            {/* Shared 30-day SLA reference line */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-5 w-px border-l border-dashed border-amber-600/60 dark:border-amber-400/50 z-10"
              style={{ left: `${(30 / 45) * 100}%` }}
            />

            {deptComparison.map((row) => {
              const maxScale = 45;
              const toPct = (v: number) => Math.min(100, Math.max(0, (v / maxScale) * 100));
              const isSelected = departmentFilter === row.department;

              return (
                <button
                  key={row.department}
                  type="button"
                  onClick={() =>
                    setDepartmentFilter(isSelected ? 'all' : row.department)
                  }
                  className={`w-full text-left px-2 py-1.5 rounded-lg transition-colors ${
                    isSelected
                      ? 'bg-teal-50/80 dark:bg-teal-950/40'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium text-slate-900 dark:text-slate-100 truncate pr-2">
                      {row.department}
                    </span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                      {row.median} / p90 {row.p90}
                    </span>
                  </div>
                  <div className="relative h-2.5 bg-slate-100 dark:bg-slate-800 rounded-sm">
                    <div
                      className="absolute top-1/2 -translate-y-1/2 h-0.5 bg-teal-700/60 dark:bg-teal-400/60"
                      style={{
                        left: `${toPct(row.q1)}%`,
                        width: `${Math.max(2, toPct(row.p90) - toPct(row.q1))}%`,
                      }}
                    />
                    <div
                      className="absolute top-0.5 bottom-0.5 rounded-xs bg-teal-600/35 dark:bg-teal-400/35 border border-teal-700 dark:border-teal-400"
                      style={{
                        left: `${toPct(row.q1)}%`,
                        width: `${Math.max(3, toPct(row.q3) - toPct(row.q1))}%`,
                      }}
                    />
                    <div
                      className="absolute -top-0.5 -bottom-0.5 w-0.5 bg-slate-900 dark:bg-white"
                      style={{ left: `${toPct(row.median)}%` }}
                    />
                  </div>
                </button>
              );
            })}

            {/* Axis labels */}
            <div className="flex justify-between text-[10px] font-mono tabular-nums text-slate-400 pt-0.5 px-2">
              <span>0</span>
              <span>15</span>
              <span className="text-amber-700 dark:text-amber-400 font-semibold">30</span>
              <span>45 дн.</span>
            </div>
          </div>
        </div>

        {/* Precision Accuracy Gauge */}
        <div className="lg:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Соблюдение первой даты
            </h3>
            <InfoTooltip text="Доля госпитализаций, которые прошли в пределах 1 дня от первоначально назначенной даты." />
          </div>

          <div className="my-3 flex justify-center">
            <svg viewBox="0 0 160 160" className="w-32 h-32">
              {/* Outer subtle precision ticks */}
              {Array.from({ length: 12 }).map((_, idx) => {
                const ang = (idx * 30 * Math.PI) / 180;
                const x1 = 80 + Math.cos(ang) * 72;
                const y1 = 80 + Math.sin(ang) * 72;
                const x2 = 80 + Math.cos(ang) * 76;
                const y2 = 80 + Math.sin(ang) * 76;
                return (
                  <line
                    key={idx}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    className="stroke-slate-300 dark:stroke-slate-700"
                    strokeWidth="1.2"
                  />
                );
              })}
              <circle
                cx="80"
                cy="80"
                r={accR}
                fill="none"
                className="stroke-slate-100 dark:stroke-slate-800"
                strokeWidth="12"
              />
              <circle
                cx="80"
                cy="80"
                r={accR}
                fill="none"
                stroke="#0F766E"
                strokeWidth="12"
                strokeLinecap="round"
                transform="rotate(-90 80 80)"
                strokeDasharray={`${accDash} ${accC}`}
              />
              <text
                x="80"
                y="84"
                textAnchor="middle"
                className="fill-slate-900 dark:fill-slate-100 font-mono text-[24px] font-bold"
              >
                {planAccuracy.onTimePct}%
              </text>
            </svg>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
            <div>
              <div className="text-slate-500 dark:text-slate-400">Переносы</div>
              <div className="font-mono font-semibold text-sm text-slate-900 dark:text-slate-100 tabular-nums">
                {planAccuracy.avgReschedules}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Средний сдвиг</div>
              <div className="font-mono font-semibold text-sm text-amber-700 dark:text-amber-400 tabular-nums">
                {planAccuracy.avgDriftDays > 0 ? `+${planAccuracy.avgDriftDays}` : planAccuracy.avgDriftDays} дн.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Sleepers + Money/VMP + Referral Sources */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Moon className="w-4 h-4 text-violet-600 dark:text-violet-400" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Без плановой даты ({sleepers.length})
              </h3>
              <InfoTooltip text="Пациенты, которые дольше всех ждут в листе ожидания без назначенной даты." />
            </div>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {sleepers.length === 0 ? (
              <div className="p-5 text-xs text-slate-500 dark:text-slate-400">
                Нет пациентов без даты
              </div>
            ) : (
              sleepers.slice(0, 5).map(({ caseData, waitingDays }) => (
                <div
                  key={caseData.ehr_case_id}
                  className="px-5 py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {caseData.patientName}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      <span className="font-mono">{caseData.hosp_plan_diag ?? '—'}</span> ·{' '}
                      {caseData.hosp_plan_department ?? '—'} · {caseData.readiness.completedCount}/
                      {caseData.readiness.totalCount}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono text-xs font-bold tabular-nums text-violet-700 dark:text-violet-400">
                      {waitingDays} дн.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCaseId(caseData.ehr_case_id);
                        setMode('physician');
                      }}
                      className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
                    >
                      Назначить
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Money & VMP */}
        <div className="lg:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3.5">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Оплата и квоты ВМП
            </h3>
            <InfoTooltip text="Доли источников оплаты (pay_type) и срок от выдачи талона ВМП до госпитализации." />
          </div>

          <div className="space-y-2">
            {payVmpRef.payMix.map((p) => (
              <div key={p.type} className="space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    {p.type}
                  </span>
                  <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    {p.count} ({p.sharePct}%)
                  </span>
                </div>
                <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${p.sharePct}%`,
                      backgroundColor: PAY_COLORS[p.type] ?? '#64748B',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-1 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Выполнено ВМП</span>
              <span className="font-mono font-semibold tabular-nums text-violet-700 dark:text-violet-400">
                {payVmpRef.vmpCompleted}/{payVmpRef.vmpTotal} ({metrics.vmpQuotaFulfillmentPct}%)
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">От талона до койки</span>
              <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {payVmpRef.vmpMedianTicketDays} дн.
              </span>
            </div>
          </div>
        </div>

        {/* Referral Sources */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3.5">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Направившие поликлиники
            </h3>
            <InfoTooltip text="Число направлений и доля дошедших до госпитализации пациентов по каждой поликлинике." />
          </div>

          <div className="space-y-2.5">
            {payVmpRef.referrals.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Нет направлений в выборке
              </p>
            ) : (
              payVmpRef.referrals.map((ref) => {
                const maxRef = Math.max(1, payVmpRef.referrals[0]?.total ?? 1);
                return (
                  <div key={ref.orgId} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {ref.orgName}
                      </span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                        {ref.total} · {ref.conversionPct}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-sky-600 dark:bg-sky-500 rounded-full"
                        style={{ width: `${(ref.total / maxRef) * 100}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </section>

      {/* Department Comparison Table */}
      <section
        aria-label="Сравнение отделений"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Показатели отделений
            </h3>
            <InfoTooltip text="Нажмите на строку отделения, чтобы отобрать данные на графиках выше и список врачей ниже." />
          </div>
          {departmentFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setDepartmentFilter('all')}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
            >
              Все отделения
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/50">
                <th className="py-2.5 px-5 font-medium">Отделение</th>
                <th className="py-2.5 px-3 font-medium text-right">В очереди</th>
                <th className="py-2.5 px-3 font-medium text-right">Без даты</th>
                <th className="py-2.5 px-3 font-medium text-right">Средний срок</th>
                <th className="py-2.5 px-3 font-medium text-right">В ПО</th>
                <th className="py-2.5 px-3 font-medium text-right">Отмены</th>
                <th className="py-2.5 px-5 font-medium text-right">Загрузка 10 дн.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {deptComparison.map((row) => {
                const isActive = departmentFilter === row.department;
                return (
                  <tr
                    key={row.department}
                    tabIndex={0}
                    aria-selected={isActive}
                    onClick={() =>
                      setDepartmentFilter(isActive ? 'all' : row.department)
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setDepartmentFilter(isActive ? 'all' : row.department);
                      }
                    }}
                    className={`cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-600 ${
                      isActive
                        ? 'bg-teal-50/70 dark:bg-teal-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-2.5 px-5">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {row.department}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400">
                        {row.beds} коек · {row.orSlots} ОП/дн.
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {row.activeQueue}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-violet-700 dark:text-violet-400">
                      {row.sleepers}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {row.median} дн.
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-teal-700 dark:text-teal-400">
                      {row.conversionPct}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {row.cancelPct > 12 ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/50 px-1.5 py-0.5 rounded border border-red-200 dark:border-red-900/50">
                          {row.cancelPct}%
                        </span>
                      ) : (
                        <span className="text-slate-700 dark:text-slate-300">{row.cancelPct}%</span>
                      )}
                    </td>
                    <td className="py-2.5 px-5 text-right font-mono tabular-nums">
                      {row.load10dPct > 100 ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800">
                          <span>{row.load10dPct}%</span>
                          <span className="text-[10px] font-sans font-semibold">перегруз</span>
                        </span>
                      ) : row.load10dPct >= 85 ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800">
                          <span>{row.load10dPct}%</span>
                        </span>
                      ) : (
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {row.load10dPct}%
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Surgeons Performance Table */}
      <section
        aria-label="Работа врачей-хирургов"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Работа врачей на приеме ({doctorComparison.length})
            </h3>
            <InfoTooltip text="Нажмите на строку врача, чтобы увидеть всю воронку и показатели только по его пациентам. Нажмите «Прием», чтобы открыть его очередь." />
          </div>
          {doctorFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setDoctorFilter('all')}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
            >
              Все врачи
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/50">
                <th className="py-2.5 px-5 font-medium">Врач и отделение</th>
                <th className="py-2.5 px-3 font-medium text-right">Всего</th>
                <th className="py-2.5 px-3 font-medium text-right">Прием</th>
                <th className="py-2.5 px-3 font-medium text-right">Готовятся</th>
                <th className="py-2.5 px-3 font-medium text-right">Лист ожидания</th>
                <th className="py-2.5 px-3 font-medium text-right">Срок</th>
                <th className="py-2.5 px-3 font-medium text-right">В ПО</th>
                <th className="py-2.5 px-3 font-medium text-right">Отмены</th>
                <th className="py-2.5 px-5 font-medium text-right" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {doctorComparison.map((doc) => {
                const isActive = doctorFilter === doc.doctorId;
                return (
                  <tr
                    key={doc.doctorId}
                    tabIndex={0}
                    aria-selected={isActive}
                    onClick={() =>
                      setDoctorFilter(isActive ? 'all' : doc.doctorId)
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setDoctorFilter(isActive ? 'all' : doc.doctorId);
                      }
                    }}
                    className={`cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-600 ${
                      isActive
                        ? 'bg-teal-50/70 dark:bg-teal-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-2.5 px-5">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {doc.doctorName}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400">
                        {doc.spec} · {doc.department}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {doc.totalCases}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-sky-700 dark:text-sky-400">
                      {doc.newIntake}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      <span>{doc.preparing}</span>
                      {doc.riskCount > 0 && (
                        <span className="ml-1 text-red-700 dark:text-red-400">
                          ({doc.riskCount} риск)
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                      {doc.waitlistCount}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {doc.medianWaitDays} дн.
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-teal-700 dark:text-teal-400">
                      {doc.admittedCount} ({doc.conversionPct}%)
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-700 dark:text-red-400">
                      {doc.cancelPct}%
                    </td>
                    <td className="py-2.5 px-5 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDoctorFilter(doc.doctorId);
                          setSelectedCaseId(null);
                          setMode('physician');
                        }}
                        className="inline-flex items-center gap-1 font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
                      >
                        <span>Прием</span>
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Stage Drill-down */}
      <section
        aria-label="Случаи этапа"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Случаи на этапе «{selectedStage}» ({stageCases.length})
            </h3>
            <InfoTooltip text="Последние 15 пациентов на выбранном этапе. Нажмите «Открыть», чтобы перейти в карточку приема." />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/50">
                <th className="py-2 px-5 font-medium">Пациент</th>
                <th className="py-2 px-3 font-medium">Отделение / МКБ</th>
                <th className="py-2 px-3 font-medium">Оплата</th>
                <th className="py-2 px-3 font-medium text-right">План</th>
                <th className="py-2 px-3 font-medium text-right">Обследования</th>
                <th className="py-2 px-3 font-medium">Готовность</th>
                <th className="py-2 px-5 font-medium text-right" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {stageCases.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-6 px-5 text-center text-xs text-slate-500 dark:text-slate-400"
                  >
                    Нет пациентов на этом этапе
                  </td>
                </tr>
              ) : (
                stageCases.map((c) => (
                  <tr
                    key={c.ehr_case_id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2.5 px-5">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {c.patientName}
                      </div>
                      <div className="font-mono text-slate-400 tabular-nums">
                        {c.emias_id ?? '—'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {c.hosp_plan_department ?? '—'}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400">
                        <span className="font-mono">{c.hosp_plan_diag ?? '—'}</span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {c.pay_type ?? '—'}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {c.hosp_plan_dt ? formatShortDateRu(c.hosp_plan_dt) : '—'}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {c.readiness.completedCount}/{c.readiness.totalCount}
                    </td>
                    <td
                      className={`py-2.5 px-3 font-medium whitespace-nowrap ${READINESS_TEXT_CLASS[c.readiness.level]}`}
                    >
                      {READINESS_LABEL[c.readiness.level]}
                    </td>
                    <td className="py-2.5 px-5 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCaseId(c.ehr_case_id);
                          setMode('physician');
                        }}
                        className="inline-flex items-center gap-1 font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
                      >
                        <span>Открыть</span>
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
