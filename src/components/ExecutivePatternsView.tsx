import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  Database,
  ExternalLink,
  GitBranch,
  Layers,
  Link2,
  Route,
  ShieldAlert,
  ShieldCheck,
  Users,
  Zap,
} from 'lucide-react';
import { useLogDashboard } from '../context/LogDashboardContext';
import { DOCTORS } from '../data/referenceData';
import { computeExecutivePatternsAnalysis } from '../engine/analyticsEngine';
import {
  IntegrityClusterId,
  PatternCategory,
  RouteLinkFlow,
} from '../types/log';
import { formatRub, formatShortDateRu } from '../utils/formatters';
import { InfoTooltip } from './InfoTooltip';

type RouteFilterMode = 'all' | 'problem';
type PatientLinkFilter = 'all' | 'cross_dept' | 'repeat_year';
type OrSwapFilter = 'all' | 'swappable';

const PLAYBOOK_GUIDES: Record<
  PatternCategory,
  {
    title: string;
    result: string;
    actionLabel: string;
  }
> = {
  or_swaps: {
    title: 'Спасти слот ОП',
    result: 'Быстрая замена исключает простой операционной и сохраняет до 280 000 ₽ выручки отделения.',
    actionLabel: 'Заменить в ОП за 1 клик',
  },
  patient_links: {
    title: 'Цепочки пациента',
    result: 'Своевременная отмена параллельной брони в смежное отделение освобождает койку для очередников на 4–7 дней раньше.',
    actionLabel: 'Снять дубль брони',
  },
  routes: {
    title: 'Узкие места поликлиник',
    result: 'Разбор поликлиник с частым непрофилем (>20%) снижает долю отказов в приёмном отделении.',
    actionLabel: 'Фокус потока на схеме',
  },
  integrity: {
    title: 'Проверить витрину',
    result: 'Устранение пропусков в направлениях и талонах ВМП гарантирует 100% оплату страховой компании.',
    actionLabel: 'Исправить в витрине',
  },
};

function isHotspotFlow(f: RouteLinkFlow): boolean {
  return (f.nonProfileCount > 0 && f.nonProfilePct >= 20) || (f.total >= 2 && f.cancelPct >= 20);
}

export const ExecutivePatternsView: React.FC = () => {
  const {
    facilityCases,
    filteredCases,
    filteredEvents,
    departmentFilter,
    setDepartmentFilter,
    doctorFilter,
    simNowIso,
    setMode,
    setExecutiveTab,
    setSelectedCaseId,
    swapSlotWithReserve,
  } = useLogDashboard();

  const [activeCategory, setActiveCategory] = useState<PatternCategory>('or_swaps');
  const [routeMode, setRouteMode] = useState<RouteFilterMode>('all');
  const [selectedClinicId, setSelectedClinicId] = useState<string | null>(null);
  const [selectedDeptName, setSelectedDeptName] = useState<string | null>(null);
  const [selectedFlowId, setSelectedFlowId] = useState<string | null>(null);
  const [hoveredFlowId, setHoveredFlowId] = useState<string | null>(null);

  const [patientFilter, setPatientFilter] = useState<PatientLinkFilter>('all');
  const [orSwapFilter, setOrSwapFilter] = useState<OrSwapFilter>('all');
  const [selectedClusterId, setSelectedClusterId] = useState<IntegrityClusterId>('vmp_no_ticket');

  const analysis = useMemo(
    () =>
      computeExecutivePatternsAnalysis(
        facilityCases,
        filteredCases,
        filteredEvents,
        simNowIso,
        departmentFilter,
        doctorFilter
      ),
    [facilityCases, filteredCases, filteredEvents, simNowIso, departmentFilter, doctorFilter]
  );

  const caseById = useMemo(() => {
    const m = new Map(facilityCases.map((c) => [c.ehr_case_id, c]));
    return m;
  }, [facilityCases]);

  const selectedDoctorName = useMemo(() => {
    if (doctorFilter === 'all') return null;
    const d = DOCTORS.find((doc) => doc.id === doctorFilter);
    return d ? `${d.name} (${d.spec})` : doctorFilter;
  }, [doctorFilter]);

  const clearRouteSelection = () => {
    setSelectedClinicId(null);
    setSelectedDeptName(null);
    setSelectedFlowId(null);
  };

  // Build SVG Sankey layout geometry
  const sankeyGeometry = useMemo(() => {
    const svgWidth = 960;
    const svgHeight = 356;
    const topPad = 28;
    const bottomPad = 14;
    const usableH = svgHeight - topPad - bottomPad;

    const clinics = analysis.clinicNodes;
    const depts = analysis.departmentNodes;
    const totalCases = Math.max(
      1,
      clinics.reduce((s, c) => s + c.total, 0)
    );

    const layoutColumn = <T extends { total: number }>(
      items: T[],
      gap: number,
      minH = 22
    ) => {
      const n = items.length;
      if (n === 0) return [];
      const totalGaps = Math.max(0, (n - 1) * gap);
      const avail = Math.max(40, usableH - totalGaps);
      const rawHeights = items.map((it) => Math.max(minH, (it.total / totalCases) * avail));
      const sumRaw = rawHeights.reduce((a, b) => a + b, 0);
      const scale = sumRaw > avail ? avail / sumRaw : 1;

      let yCursor = topPad;
      return items.map((item, idx) => {
        const h = Math.max(16, rawHeights[idx] * scale);
        const y = yCursor;
        yCursor += h + gap;
        return { item, y, h };
      });
    };

    const clinicLayouts = layoutColumn(clinics, 10, 22);
    const deptLayouts = layoutColumn(depts, 12, 24);
    const outcomeItems = [
      {
        key: 'admitted' as const,
        label: 'Оформлен в ПО',
        total: analysis.outcomes.admitted,
        color: '#059669',
      },
      {
        key: 'active' as const,
        label: 'В работе / План',
        total: analysis.outcomes.active,
        color: '#0E7E74',
      },
      {
        key: 'cancelled' as const,
        label: 'Отмена / Возврат',
        total: analysis.outcomes.cancelled,
        color: '#DC2626',
      },
    ].filter((o) => o.total > 0);
    const outcomeLayouts = layoutColumn(outcomeItems, 16, 28);

    const clinicPosMap = new Map(
      clinicLayouts.map((cl) => [
        cl.item.id,
        { y: cl.y, h: cl.h, cursor: cl.y, total: cl.item.total },
      ])
    );
    const deptLeftCursor = new Map(
      deptLayouts.map((dl) => [
        dl.item.name,
        { y: dl.y, h: dl.h, cursor: dl.y, total: dl.item.total },
      ])
    );
    const deptRightCursor = new Map(
      deptLayouts.map((dl) => [
        dl.item.name,
        { y: dl.y, h: dl.h, cursor: dl.y, total: dl.item.total },
      ])
    );
    const outcomePosMap = new Map(
      outcomeLayouts.map((ol) => [
        ol.item.key,
        { y: ol.y, h: ol.h, cursor: ol.y, total: ol.item.total },
      ])
    );

    // Order flows cleanly by clinic order then dept order
    const clinicOrder = new Map(clinics.map((c, i) => [c.id, i]));
    const deptOrder = new Map(depts.map((d, i) => [d.name, i]));
    const sortedFlows = [...analysis.routeFlows].sort((a, b) => {
      const ca = clinicOrder.get(a.referOrgId) ?? 99;
      const cb = clinicOrder.get(b.referOrgId) ?? 99;
      if (ca !== cb) return ca - cb;
      return (deptOrder.get(a.department) ?? 99) - (deptOrder.get(b.department) ?? 99);
    });

    const leftX = 216;
    const midLeftX = 380;
    const midRightX = 580;
    const rightX = 744;

    const ribbonsLeftMid = sortedFlows
      .map((flow) => {
        const cPos = clinicPosMap.get(flow.referOrgId);
        const dPos = deptLeftCursor.get(flow.department);
        if (!cPos || !dPos) return null;
        const h1 = Math.max(2.5, (flow.total / Math.max(1, cPos.total)) * cPos.h);
        const h2 = Math.max(2.5, (flow.total / Math.max(1, dPos.total)) * dPos.h);
        const y1Top = cPos.cursor;
        const y2Top = dPos.cursor;
        cPos.cursor += h1;
        dPos.cursor += h2;

        const c1x = leftX + (midLeftX - leftX) * 0.45;
        const c2x = leftX + (midLeftX - leftX) * 0.55;
        const path = [
          `M${leftX},${y1Top.toFixed(1)}`,
          `C${c1x.toFixed(1)},${y1Top.toFixed(1)} ${c2x.toFixed(1)},${y2Top.toFixed(1)} ${midLeftX},${y2Top.toFixed(1)}`,
          `L${midLeftX},${(y2Top + h2).toFixed(1)}`,
          `C${c2x.toFixed(1)},${(y2Top + h2).toFixed(1)} ${c1x.toFixed(1)},${(y1Top + h1).toFixed(1)} ${leftX},${(y1Top + h1).toFixed(1)}`,
          'Z',
        ].join(' ');

        return { flow, path, isHot: isHotspotFlow(flow) };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const ribbonsMidRight: Array<{
      id: string;
      department: string;
      outcomeKey: 'admitted' | 'active' | 'cancelled';
      count: number;
      path: string;
      color: string;
    }> = [];

    for (const dl of deptLayouts) {
      const dPos = deptRightCursor.get(dl.item.name);
      if (!dPos) continue;
      const parts: Array<{ key: 'admitted' | 'active' | 'cancelled'; count: number; color: string }> = [
        { key: 'admitted', count: dl.item.admittedCount, color: '#059669' },
        { key: 'active', count: dl.item.activeCount, color: '#0E7E74' },
        { key: 'cancelled', count: dl.item.cancelledCount, color: '#DC2626' },
      ];
      for (const p of parts) {
        if (p.count <= 0) continue;
        const oPos = outcomePosMap.get(p.key);
        if (!oPos) continue;
        const h1 = Math.max(2, (p.count / Math.max(1, dPos.total)) * dPos.h);
        const h2 = Math.max(2, (p.count / Math.max(1, oPos.total)) * oPos.h);
        const y1Top = dPos.cursor;
        const y2Top = oPos.cursor;
        dPos.cursor += h1;
        oPos.cursor += h2;

        const c1x = midRightX + (rightX - midRightX) * 0.45;
        const c2x = midRightX + (rightX - midRightX) * 0.55;
        const path = [
          `M${midRightX},${y1Top.toFixed(1)}`,
          `C${c1x.toFixed(1)},${y1Top.toFixed(1)} ${c2x.toFixed(1)},${y2Top.toFixed(1)} ${rightX},${y2Top.toFixed(1)}`,
          `L${rightX},${(y2Top + h2).toFixed(1)}`,
          `C${c2x.toFixed(1)},${(y2Top + h2).toFixed(1)} ${c1x.toFixed(1)},${(y1Top + h1).toFixed(1)} ${midRightX},${(y1Top + h1).toFixed(1)}`,
          'Z',
        ].join(' ');

        ribbonsMidRight.push({
          id: `${dl.item.name}__${p.key}`,
          department: dl.item.name,
          outcomeKey: p.key,
          count: p.count,
          path,
          color: p.color,
        });
      }
    }

    return {
      svgWidth,
      svgHeight,
      clinicLayouts,
      deptLayouts,
      outcomeLayouts,
      ribbonsLeftMid,
      ribbonsMidRight,
    };
  }, [analysis]);

  const activeInspectionFlows = useMemo(() => {
    let list = analysis.routeFlows;
    if (selectedFlowId) {
      list = list.filter((f) => f.id === selectedFlowId);
    } else {
      if (selectedClinicId) {
        list = list.filter((f) => f.referOrgId === selectedClinicId);
      }
      if (selectedDeptName) {
        list = list.filter((f) => f.department === selectedDeptName);
      }
    }
    if (routeMode === 'problem') {
      const hot = list.filter(isHotspotFlow);
      if (hot.length > 0) return hot;
    }
    return list;
  }, [analysis.routeFlows, selectedFlowId, selectedClinicId, selectedDeptName, routeMode]);

  const drilldownSummary = useMemo(() => {
    const rows = activeInspectionFlows;
    const total = rows.reduce((s, r) => s + r.total, 0);
    const admitted = rows.reduce((s, r) => s + r.admitted, 0);
    const active = rows.reduce((s, r) => s + r.active, 0);
    const cancelled = rows.reduce((s, r) => s + r.cancelled, 0);
    const nonProfile = rows.reduce((s, r) => s + r.nonProfileCount, 0);
    const lateCancel = rows.reduce((s, r) => s + r.lateCancelCount, 0);
    const sampleIds = Array.from(new Set(rows.flatMap((r) => r.sampleCaseIds))).slice(0, 6);
    const title = selectedFlowId
      ? `${rows[0]?.referOrgName ?? 'Поликлиника'} → ${rows[0]?.department ?? 'Отделение'}`
      : selectedClinicId
      ? `${rows[0]?.referOrgName ?? selectedClinicId} → все отделения`
      : selectedDeptName
      ? `Все направители → ${selectedDeptName}`
      : routeMode === 'problem'
      ? 'Проблемные связки маршрутов (непрофиль ≥20% или отмены ≥20%)'
      : 'Все маршруты «Поликлиника → Отделение»';

    return {
      title,
      total,
      admitted,
      active,
      cancelled,
      nonProfile,
      lateCancel,
      sampleIds,
    };
  }, [activeInspectionFlows, selectedFlowId, selectedClinicId, selectedDeptName, routeMode]);

  const visibleOrPairs = useMemo(() => {
    if (orSwapFilter === 'swappable') {
      return analysis.orPairs.filter((p) => p.reserveCaseId !== null);
    }
    return analysis.orPairs;
  }, [analysis.orPairs, orSwapFilter]);

  const visiblePatientLinks = useMemo(() => {
    if (patientFilter === 'all') return analysis.patientLinks;
    if (patientFilter === 'cross_dept') {
      return analysis.patientLinks.filter(
        (p) => p.kind === 'cross_dept' || p.kind === 'same_dept'
      );
    }
    return analysis.patientLinks.filter((p) => p.kind === patientFilter);
  }, [analysis.patientLinks, patientFilter]);

  const visibleRouteRows = useMemo(() => {
    const base =
      routeMode === 'problem'
        ? analysis.routeFlows.filter(isHotspotFlow)
        : analysis.routeFlows;
    return [...base].sort((a, b) => {
      const aHot = a.nonProfileCount + a.lateCancelCount * 2;
      const bHot = b.nonProfileCount + b.lateCancelCount * 2;
      if (routeMode === 'problem' && bHot !== aHot) return bHot - aHot;
      return b.total - a.total;
    });
  }, [analysis.routeFlows, routeMode]);

  const activeCluster = useMemo(
    () =>
      analysis.integrityClusters.find((c) => c.id === selectedClusterId) ??
      analysis.integrityClusters[0],
    [analysis.integrityClusters, selectedClusterId]
  );

  const openCaseInPhysician = (caseId: string) => {
    setSelectedCaseId(caseId);
    setMode('physician');
  };

  const activeGuide = PLAYBOOK_GUIDES[activeCategory];

  const isFlowHighlighted = (flow: RouteLinkFlow) => {
    const hasFilter = selectedFlowId || selectedClinicId || selectedDeptName;
    if (hoveredFlowId) return flow.id === hoveredFlowId;
    if (hasFilter) {
      if (selectedFlowId) return flow.id === selectedFlowId;
      if (selectedClinicId && flow.referOrgId !== selectedClinicId) return false;
      if (selectedDeptName && flow.department !== selectedDeptName) return false;
      return true;
    }
    if (routeMode === 'problem') return isHotspotFlow(flow);
    return true;
  };

  return (
    <div className="space-y-4">
      {/* Header & Scope */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5">
            <h1 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Сигналы, паттерны и связки ЛОГ
            </h1>
            <InfoTooltip
              label="Как работать со связками"
              text="Каждый виджет строит перекрестные связки из реальных записей ЛОГ: от рисковых операций и дублей emias_id до сбойных маршрутов поликлиник и пропусков ключевых полей."
            />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Срез: {departmentFilter === 'all' ? 'вся больница' : departmentFilter}
            {selectedDoctorName ? ` · ${selectedDoctorName}` : ''} · проанализировано{' '}
            <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">
              {analysis.activeScopedCount}
            </span>{' '}
            случаев и{' '}
            <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">
              {filteredEvents.length}
            </span>{' '}
            событий
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <GitBranch className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" aria-hidden="true" />
          <span>Нажмите на карточку сигнала или узел схемы для разбора связки</span>
        </div>
      </div>

      {/* 4 Real Executive Signal KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setActiveCategory('or_swaps')}
          className={`text-left rounded-xl border p-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 ${
            activeCategory === 'or_swaps'
              ? 'bg-teal-50/70 dark:bg-teal-950/30 border-teal-600 dark:border-teal-500'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Риск ОП ↔ Резерв
            </span>
            <ArrowRightLeft className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {analysis.summary.swappablePairCount}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              из {analysis.summary.orRiskCount} рисков (10 дн.)
            </span>
          </div>
          <p className="mt-1 text-xs text-teal-700 dark:text-teal-400 font-mono tabular-nums">
            Потенциал защиты: {formatRub(analysis.summary.protectedLossRub)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveCategory('patient_links')}
          className={`text-left rounded-xl border p-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 ${
            activeCategory === 'patient_links'
              ? 'bg-teal-50/70 dark:bg-teal-950/30 border-teal-600 dark:border-teal-500'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Пересечения пациентов
            </span>
            <Users className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" aria-hidden="true" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {analysis.summary.patientCollisionCount}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              пациентов по ЕМИАС-ID
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
            В 2 МО: {analysis.summary.multiFacilityCount} · повторных: {analysis.summary.repeatPatientCount}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveCategory('routes')}
          className={`text-left rounded-xl border p-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 ${
            activeCategory === 'routes'
              ? 'bg-teal-50/70 dark:bg-teal-950/30 border-teal-600 dark:border-teal-500'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Сбои маршрутов
            </span>
            <Layers className="w-4 h-4 text-slate-600 dark:text-slate-400 shrink-0" aria-hidden="true" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {analysis.summary.routeHotspotCount}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              проблемных каналов
            </span>
          </div>
          <p className="mt-1 text-xs text-amber-700 dark:text-amber-400 font-mono tabular-nums">
            Непрофиль: {analysis.summary.nonProfileTotal} ({analysis.summary.nonProfilePct}%)
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveCategory('integrity')}
          className={`text-left rounded-xl border p-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 ${
            activeCategory === 'integrity'
              ? 'bg-teal-50/70 dark:bg-teal-950/30 border-teal-600 dark:border-teal-500'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Целостность связок
            </span>
            <AlertTriangle className="w-4 h-4 text-red-700 dark:text-red-400 shrink-0" aria-hidden="true" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {analysis.summary.integrityIssueCount}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              отклонений в полях
            </span>
          </div>
          <p className="mt-1 text-xs text-red-700 dark:text-red-400 font-mono tabular-nums">
            Без UUID/ЕМИАС: {analysis.summary.brokenStreamRows} строк
          </p>
        </button>
      </div>

      {/* Interactive SVG Route Link Map: Поликлиника -> Отделение -> Исход */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Карта связок маршрутизации: Поликлиника → Отделение → Исход
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Толщина ленты равна потоку пациентов. Нажмите на клинику, отделение или ленту для фильтрации.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Режим отображения маршрутов"
              className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              <button
                type="button"
                onClick={() => setRouteMode('all')}
                className={`px-2.5 py-1 text-xs rounded-md transition-colors whitespace-nowrap ${
                  routeMode === 'all'
                    ? 'bg-white dark:bg-slate-800 font-medium text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Все маршруты
              </button>
              <button
                type="button"
                onClick={() => setRouteMode('problem')}
                className={`px-2.5 py-1 text-xs rounded-md transition-colors whitespace-nowrap ${
                  routeMode === 'problem'
                    ? 'bg-white dark:bg-slate-800 font-medium text-amber-700 dark:text-amber-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Проблемные (непрофиль / отмены)
              </button>
            </div>

            {(selectedClinicId || selectedDeptName || selectedFlowId) && (
              <button
                type="button"
                onClick={clearRouteSelection}
                className="px-2.5 py-1 text-xs font-medium text-teal-700 dark:text-teal-400 border border-teal-200 dark:border-teal-800 rounded-lg hover:bg-teal-50 dark:hover:bg-teal-950/30 transition-colors whitespace-nowrap"
              >
                Сбросить выбор
              </button>
            )}
          </div>
        </div>

        {analysis.routeFlows.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            Нет данных маршрутизации в выбранном срезе.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <svg
              viewBox={`0 0 ${sankeyGeometry.svgWidth} ${sankeyGeometry.svgHeight}`}
              className="w-full min-w-[740px] h-[300px] select-none"
              role="img"
              aria-label="Диаграмма потоков от поликлиник к отделениям и исходам госпитализации"
            >
              {/* Column Labels */}
              <text x="16" y="16" className="fill-slate-500 dark:fill-slate-400 text-[11px] font-medium">
                Направители (refer_company_med_id)
              </text>
              <text x="380" y="16" className="fill-slate-500 dark:fill-slate-400 text-[11px] font-medium">
                Отделения стационара
              </text>
              <text x="744" y="16" className="fill-slate-500 dark:fill-slate-400 text-[11px] font-medium">
                Исход по ЛОГ
              </text>

              {/* Left -> Middle Ribbons */}
              {sankeyGeometry.ribbonsLeftMid.map(({ flow, path, isHot }) => {
                const active = isFlowHighlighted(flow);
                const isSelected = selectedFlowId === flow.id;
                const fill = isHot ? '#D97706' : '#0E7E74';
                const opacity = isSelected ? 0.85 : active ? (isHot ? 0.52 : 0.32) : 0.06;

                return (
                  <path
                    key={flow.id}
                    d={path}
                    fill={fill}
                    fillOpacity={opacity}
                    className="cursor-pointer transition-opacity focus:outline-none"
                    tabIndex={0}
                    role="button"
                    aria-label={`${flow.referOrgName} — ${flow.department}: ${flow.total} случаев, непрофиль ${flow.nonProfilePct}%, отмены ${flow.cancelPct}%`}
                    onMouseEnter={() => setHoveredFlowId(flow.id)}
                    onMouseLeave={() => setHoveredFlowId(null)}
                    onClick={() => {
                      setSelectedFlowId((cur) => (cur === flow.id ? null : flow.id));
                      setSelectedClinicId(null);
                      setSelectedDeptName(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedFlowId((cur) => (cur === flow.id ? null : flow.id));
                        setSelectedClinicId(null);
                        setSelectedDeptName(null);
                      }
                    }}
                  >
                    <title>
                      {`${flow.referOrgName} → ${flow.department}: ${flow.total} сл. (непрофиль ${flow.nonProfileCount}, отмены ${flow.cancelled})`}
                    </title>
                  </path>
                );
              })}

              {/* Middle -> Right Ribbons */}
              {sankeyGeometry.ribbonsMidRight.map((r) => {
                const dimmed =
                  (selectedDeptName && r.department !== selectedDeptName) ||
                  (selectedFlowId && !selectedFlowId.endsWith(`__${r.department}`));
                return (
                  <path
                    key={r.id}
                    d={r.path}
                    fill={r.color}
                    fillOpacity={dimmed ? 0.07 : 0.34}
                    className="transition-opacity"
                  >
                    <title>{`${r.department}: ${r.count} случаев`}</title>
                  </path>
                );
              })}

              {/* Left Nodes: Clinics */}
              {sankeyGeometry.clinicLayouts.map(({ item, y, h }) => {
                const isSel = selectedClinicId === item.id;
                const labelShort =
                  item.name.length > 21 ? `${item.name.slice(0, 20)}…` : item.name;
                return (
                  <g
                    key={item.id}
                    className="cursor-pointer focus:outline-none"
                    tabIndex={0}
                    role="button"
                    aria-label={`Клиника ${item.name}: ${item.total} направлений`}
                    onClick={() => {
                      setSelectedClinicId((cur) => (cur === item.id ? null : item.id));
                      setSelectedFlowId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedClinicId((cur) => (cur === item.id ? null : item.id));
                        setSelectedFlowId(null);
                      }
                    }}
                  >
                    <rect
                      x={16}
                      y={y}
                      width={200}
                      height={h}
                      rx={5}
                      className={
                        isSel
                          ? 'fill-teal-700 dark:fill-teal-600'
                          : 'fill-slate-100 dark:fill-slate-800 stroke-slate-300 dark:stroke-slate-700'
                      }
                      strokeWidth={1}
                    />
                    <text
                      x={24}
                      y={y + h / 2 + 4}
                      className={`text-[11px] font-medium ${
                        isSel ? 'fill-white' : 'fill-slate-800 dark:fill-slate-200'
                      }`}
                    >
                      {labelShort}
                    </text>
                    <text
                      x={208}
                      y={y + h / 2 + 4}
                      textAnchor="end"
                      className={`text-[11px] font-mono tabular-nums font-semibold ${
                        isSel ? 'fill-teal-100' : 'fill-slate-600 dark:fill-slate-300'
                      }`}
                    >
                      {item.total}
                    </text>
                  </g>
                );
              })}

              {/* Middle Nodes: Departments */}
              {sankeyGeometry.deptLayouts.map(({ item, y, h }) => {
                const isSel = selectedDeptName === item.name;
                const labelShort =
                  item.name.length > 22 ? `${item.name.slice(0, 21)}…` : item.name;
                return (
                  <g
                    key={item.name}
                    className="cursor-pointer focus:outline-none"
                    tabIndex={0}
                    role="button"
                    aria-label={`Отделение ${item.name}: ${item.total} случаев`}
                    onClick={() => {
                      setSelectedDeptName((cur) => (cur === item.name ? null : item.name));
                      setSelectedFlowId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedDeptName((cur) => (cur === item.name ? null : item.name));
                        setSelectedFlowId(null);
                      }
                    }}
                  >
                    <rect
                      x={380}
                      y={y}
                      width={200}
                      height={h}
                      rx={5}
                      className={
                        isSel
                          ? 'fill-teal-700 dark:fill-teal-600'
                          : 'fill-slate-100 dark:fill-slate-800 stroke-slate-300 dark:stroke-slate-700'
                      }
                      strokeWidth={1}
                    />
                    <text
                      x={388}
                      y={y + h / 2 + 4}
                      className={`text-[11px] font-medium ${
                        isSel ? 'fill-white' : 'fill-slate-800 dark:fill-slate-200'
                      }`}
                    >
                      {labelShort}
                    </text>
                    <text
                      x={572}
                      y={y + h / 2 + 4}
                      textAnchor="end"
                      className={`text-[11px] font-mono tabular-nums font-semibold ${
                        isSel ? 'fill-teal-100' : 'fill-slate-600 dark:fill-slate-300'
                      }`}
                    >
                      {item.total}
                    </text>
                  </g>
                );
              })}

              {/* Right Nodes: Outcomes */}
              {sankeyGeometry.outcomeLayouts.map(({ item, y, h }) => (
                <g key={item.key}>
                  <rect
                    x={744}
                    y={y}
                    width={200}
                    height={h}
                    rx={5}
                    fill={item.color}
                    fillOpacity={0.14}
                    stroke={item.color}
                    strokeOpacity={0.45}
                    strokeWidth={1}
                  />
                  <text
                    x={754}
                    y={y + h / 2 + 4}
                    className="fill-slate-800 dark:fill-slate-200 text-[11px] font-medium"
                  >
                    {item.label}
                  </text>
                  <text
                    x={934}
                    y={y + h / 2 + 4}
                    textAnchor="end"
                    className="fill-slate-700 dark:fill-slate-200 text-[11px] font-mono tabular-nums font-semibold"
                  >
                    {item.total}
                  </text>
                </g>
              ))}
            </svg>
          </div>
        )}

        {/* Selected Route Drilldown Strip */}
        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {drilldownSummary.title}
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
              <span>Всего: {drilldownSummary.total}</span>
              <span className="text-emerald-700 dark:text-emerald-400">
                В ПО: {drilldownSummary.admitted}
              </span>
              <span className="text-teal-700 dark:text-teal-400">
                Активно: {drilldownSummary.active}
              </span>
              <span className="text-red-700 dark:text-red-400">
                Отмены: {drilldownSummary.cancelled}
              </span>
              <span className="text-amber-700 dark:text-amber-400">
                Непрофиль: {drilldownSummary.nonProfile}
              </span>
              <span>Срыв &lt;48ч: {drilldownSummary.lateCancel}</span>
            </div>
          </div>

          {drilldownSummary.sampleIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 mr-1">
                Примеры карт:
              </span>
              {drilldownSummary.sampleIds.map((cid) => {
                const c = caseById.get(cid);
                if (!c) return null;
                return (
                  <button
                    key={cid}
                    type="button"
                    onClick={() => openCaseInPhysician(cid)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-teal-500 rounded-md text-slate-700 dark:text-slate-300 transition-colors whitespace-nowrap"
                  >
                    <span>{c.patientName}</span>
                    <ExternalLink className="w-3 h-3 text-slate-400" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Action Playbook Tabs + Result-Oriented Banner + Interactive Inspector */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div
            role="tablist"
            aria-label="Сценарии работы со связками"
            className="flex flex-wrap items-center gap-2"
          >
            {(
              [
                {
                  id: 'or_swaps' as PatternCategory,
                  label: `Спасти слот ОП (${analysis.summary.orRiskCount})`,
                  icon: Zap,
                },
                {
                  id: 'patient_links' as PatternCategory,
                  label: `Цепочки пациента (${analysis.summary.patientCollisionCount})`,
                  icon: Link2,
                },
                {
                  id: 'routes' as PatternCategory,
                  label: `Узкие места поликлиник (${analysis.routeFlows.length})`,
                  icon: Route,
                },
                {
                  id: 'integrity' as PatternCategory,
                  label: `Проверить витрину (${analysis.summary.integrityIssueCount})`,
                  icon: ShieldAlert,
                },
              ]
            ).map((tab) => {
              const Icon = tab.icon;
              const isSelected = activeCategory === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActiveCategory(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-all whitespace-nowrap ${
                    isSelected
                      ? 'bg-teal-700 dark:bg-teal-600 text-white border-teal-700 dark:border-teal-600 shadow-xs'
                      : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Compact Result-Oriented Banner */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/80 dark:border-teal-900/60 rounded-xl text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex items-center justify-center w-5 h-5 rounded-full bg-teal-600 text-white shrink-0 text-[11px] font-bold">
              🎯
            </span>
            <div className="text-slate-800 dark:text-slate-200 truncate">
              <span className="font-semibold text-teal-900 dark:text-teal-300 mr-1.5">
                {activeGuide.title}:
              </span>
              <span>{activeGuide.result}</span>
            </div>
          </div>
          <span className="text-[11px] font-medium text-teal-700 dark:text-teal-400 shrink-0 hidden sm:inline">
            Рекомендуемое действие:{' '}
            <span className="font-semibold text-teal-800 dark:text-teal-300">
              {activeGuide.actionLabel}
            </span>
          </span>
        </div>

        {/* Playbook 1: OR Risk <-> Reserve Pairs (Спасти слот ОП) */}
        {activeCategory === 'or_swaps' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Плановые операции ближайших 10 дней с угрозой срыва обследований и готовые кандидаты из листа ожидания.
              </div>
              <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setOrSwapFilter('all')}
                  className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
                    orSwapFilter === 'all'
                      ? 'bg-white dark:bg-slate-800 font-medium text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Все риски ({analysis.orPairs.length})
                </button>
                <button
                  type="button"
                  onClick={() => setOrSwapFilter('swappable')}
                  className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
                    orSwapFilter === 'swappable'
                      ? 'bg-white dark:bg-slate-800 font-medium text-teal-700 dark:text-teal-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  С готовым резервом ({analysis.summary.swappablePairCount})
                </button>
              </div>
            </div>

            {visibleOrPairs.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                На ближайшие 10 дней нет операций в зоне риска срыва по выбранному срезу.
              </div>
            ) : (
              <div className="space-y-3">
                {visibleOrPairs.map((pair) => (
                  <div
                    key={pair.pairId}
                    className={`rounded-xl p-4 border transition-all ${
                      pair.riskyLevel === 'critical'
                        ? 'border-red-300 dark:border-red-900/80 bg-red-50/30 dark:bg-red-950/20'
                        : 'border-amber-300 dark:border-amber-900/70 bg-amber-50/20 dark:bg-amber-950/15'
                    }`}
                  >
                    {/* Top strip of card: Date, Department, OR room, and Potential Loss Badge */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-200/80 dark:border-slate-800/80 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-mono font-semibold text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                          <Clock className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                          {formatShortDateRu(pair.planDate)}
                        </span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {pair.department}
                        </span>
                        <span className="text-slate-400 dark:text-slate-500">·</span>
                        <span className="text-slate-600 dark:text-slate-400 font-medium">
                          {pair.orBlockName}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-red-100/90 dark:bg-red-950/70 border border-red-300/80 dark:border-red-800/80 text-red-800 dark:text-red-300 font-medium font-mono text-[11px]">
                          <AlertTriangle className="w-3.5 h-3.5 text-red-600 dark:text-red-400" aria-hidden="true" />
                          <span>Потеря слота: <strong>{formatRub(pair.potentialLossRub)}</strong></span>
                        </span>
                      </div>
                    </div>

                    {/* Main pair comparison connector */}
                    <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr] items-stretch gap-3">
                      {/* Left: Risky scheduled patient */}
                      <div className="rounded-lg p-3 bg-white/90 dark:bg-slate-900/90 border border-red-200 dark:border-red-900/50 flex flex-col justify-between space-y-2.5 shadow-2xs">
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-red-700 dark:text-red-400 flex items-center gap-1">
                              <AlertOctagon className="w-3 h-3" aria-hidden="true" />
                              <span>Срыв операции (план)</span>
                            </span>
                            <span
                              className={`text-xs font-mono font-semibold px-2 py-0.5 rounded ${
                                pair.riskyLevel === 'critical'
                                  ? 'text-red-800 dark:text-red-200 bg-red-100 dark:bg-red-950/80 border border-red-200 dark:border-red-800'
                                  : 'text-amber-800 dark:text-amber-200 bg-amber-100 dark:bg-amber-950/80 border border-amber-200 dark:border-amber-800'
                              }`}
                            >
                              Готовность {pair.riskyReadinessPct}%
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => openCaseInPhysician(pair.riskyCaseId)}
                            className="text-left text-xs font-bold text-slate-900 dark:text-slate-100 hover:text-teal-700 dark:hover:text-teal-400 transition-colors"
                          >
                            {pair.riskyPatientName}
                          </button>

                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                            {pair.riskyQueueNum ?? '—'} · {pair.riskyDiag} · {pair.riskyPayType ?? 'ОМС'}
                          </div>
                        </div>

                        {/* Readiness issues */}
                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 text-[11px]">
                          {pair.riskyBlocking.length > 0 ? (
                            <div className="flex flex-wrap items-center gap-1 text-red-700 dark:text-red-400">
                              <span className="text-slate-500 dark:text-slate-400 font-normal">Не сдано:</span>
                              {pair.riskyBlocking.map((b, idx) => (
                                <span
                                  key={idx}
                                  className="px-1.5 py-0.5 rounded bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900/60 font-medium"
                                >
                                  {b}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-amber-700 dark:text-amber-400">
                              Требуется срочное подтверждение готовности к операции
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Middle: Visual Connector */}
                      <div className="hidden lg:flex flex-col items-center justify-center px-1 py-2 text-center">
                        <div className="flex items-center justify-center w-8 h-8 rounded-full bg-teal-100 dark:bg-teal-950/80 border border-teal-300 dark:border-teal-800 text-teal-700 dark:text-teal-300 shadow-2xs">
                          <ArrowRightLeft className="w-4 h-4" aria-hidden="true" />
                        </div>
                        <span className="text-[10px] font-semibold text-teal-800 dark:text-teal-300 mt-1 whitespace-nowrap">
                          {pair.reserveCaseId ? 'Совместимо' : 'Поиск'}
                        </span>
                        <span className="text-[9px] text-slate-400 dark:text-slate-500 whitespace-nowrap">
                          {pair.department}
                        </span>
                      </div>

                      {/* Right: Reserve candidate */}
                      <div
                        className={`rounded-lg p-3 flex flex-col justify-between space-y-2.5 shadow-2xs ${
                          pair.reserveCaseId
                            ? 'bg-white/90 dark:bg-slate-900/90 border border-emerald-300 dark:border-emerald-800/80'
                            : 'bg-slate-50/80 dark:bg-slate-950/60 border border-dashed border-slate-300 dark:border-slate-800'
                        }`}
                      >
                        {pair.reserveCaseId ? (
                          <>
                            <div>
                              <div className="flex items-center justify-between gap-2 mb-1.5">
                                <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                                  <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                  <span>Готовый резерв из ЛОГ</span>
                                </span>
                                <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded text-emerald-800 dark:text-emerald-200 bg-emerald-100 dark:bg-emerald-950/80 border border-emerald-200 dark:border-emerald-800">
                                  Готовность 100%
                                </span>
                              </div>

                              <button
                                type="button"
                                onClick={() => openCaseInPhysician(pair.reserveCaseId!)}
                                className="text-left text-xs font-bold text-slate-900 dark:text-slate-100 hover:text-teal-700 dark:hover:text-teal-400 transition-colors"
                              >
                                {pair.reservePatientName}
                              </button>

                              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                                {pair.reserveQueueNum ?? '—'} · {pair.reserveDiag ?? '—'}
                              </div>
                            </div>

                            <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[11px]">
                              <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                Все анализы и допуски в норме
                              </span>
                              <span className="font-mono text-slate-500 dark:text-slate-400">
                                В очереди: <strong>{pair.reserveWaitingDays ?? 0} дн.</strong>
                              </span>
                            </div>
                          </>
                        ) : (
                          <div className="h-full flex flex-col items-center justify-center text-center p-2 text-slate-500 dark:text-slate-400 space-y-1">
                            <span className="text-xs font-medium">Свободный резерв не найден</span>
                            <p className="text-[11px]">
                              В листе ожидания отделения пока нет пациентов со 100% готовностью обследований.
                            </p>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Bottom Action Footer */}
                    <div className="mt-3 pt-2.5 border-t border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openCaseInPhysician(pair.riskyCaseId)}
                          className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap inline-flex items-center gap-1.5 transition-colors"
                        >
                          <ExternalLink className="w-3 h-3 text-slate-400" aria-hidden="true" />
                          <span>Карта в риске</span>
                        </button>
                        {pair.reserveCaseId && (
                          <button
                            type="button"
                            onClick={() => openCaseInPhysician(pair.reserveCaseId!)}
                            className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap inline-flex items-center gap-1.5 transition-colors"
                          >
                            <ExternalLink className="w-3 h-3 text-slate-400" aria-hidden="true" />
                            <span>Карта резерва</span>
                          </button>
                        )}
                      </div>

                      {pair.reserveCaseId ? (
                        <button
                          type="button"
                          onClick={() =>
                            swapSlotWithReserve(
                              pair.riskyCaseId,
                              pair.reserveCaseId!,
                              pair.planDate
                            )
                          }
                          className="px-3.5 py-1.5 text-xs font-semibold bg-teal-600 hover:bg-teal-700 active:bg-teal-800 text-white rounded-lg transition-all shadow-xs inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Заменить в ОП за 1 клик</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setDepartmentFilter(pair.department)}
                          className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg whitespace-nowrap"
                        >
                          Открыть лист ожидания {pair.department}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Playbook 2: Patient Cross-Links (Цепочки пациента) */}
        {activeCategory === 'patient_links' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Связанные эпизоды госпитализаций пациента в нашем стационаре (по сквозному emias_id).
              </div>
              <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
                {(
                  [
                    { id: 'all', label: `Все (${analysis.patientLinks.length})` },
                    {
                      id: 'cross_dept',
                      label: `Параллельная бронь (${analysis.summary.multiFacilityCount})`,
                    },
                    {
                      id: 'repeat_year',
                      label: `Повторные 12 мес. (${analysis.summary.repeatPatientCount})`,
                    },
                  ] as Array<{ id: PatientLinkFilter; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPatientFilter(opt.id)}
                    className={`px-2.5 py-1 text-xs rounded-md transition-colors whitespace-nowrap ${
                      patientFilter === opt.id
                        ? 'bg-white dark:bg-slate-800 font-medium text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {visiblePatientLinks.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                В выбранном срезе нет пациентов со связанными случаями или параллельными бронями.
              </div>
            ) : (
              <div className="space-y-3">
                {visiblePatientLinks.map((chain) => (
                  <div
                    key={chain.emiasId}
                    className="border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 bg-white dark:bg-slate-900 shadow-2xs space-y-3"
                  >
                    {/* Header with status pill and counts */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800 text-xs">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          {chain.patientName}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">
                          ЕМИАС-ID: {chain.emiasId}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold ${
                            chain.kind === 'cross_dept'
                              ? 'text-red-800 dark:text-red-300 bg-red-100 dark:bg-red-950/70 border border-red-300 dark:border-red-800'
                              : chain.kind === 'same_dept'
                              ? 'text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-800'
                              : 'text-teal-800 dark:text-teal-300 bg-teal-100 dark:bg-teal-950/70 border border-teal-300 dark:border-teal-800'
                          }`}
                        >
                          {chain.kind === 'cross_dept' ? (
                            <>
                              <AlertOctagon className="w-3 h-3" aria-hidden="true" />
                              <span>Параллельная бронь в 2 отделения (риск простоя койки)</span>
                            </>
                          ) : chain.kind === 'same_dept' ? (
                            <>
                              <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                              <span>Технический дубль направления в отделение</span>
                            </>
                          ) : (
                            <>
                              <Clock className="w-3 h-3" aria-hidden="true" />
                              <span>Повторная госпитализация за 12 мес.</span>
                            </>
                          )}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 text-[11px]">
                        Случаев: <strong>{chain.totalCases}</strong> · активных:{' '}
                        <strong className={chain.activeCount > 1 ? 'text-red-600 dark:text-red-400' : ''}>
                          {chain.activeCount}
                        </strong>
                      </span>
                    </div>

                    {/* Step-by-step visual chain */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {chain.episodes.map((ep, epIdx) => (
                        <div
                          key={ep.ehrCaseId}
                          className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3 flex flex-col justify-between space-y-2"
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                                <span className="w-5 h-5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] flex items-center justify-center font-mono font-bold">
                                  #{epIdx + 1}
                                </span>
                                <span>{ep.facilityName}</span>
                              </span>
                              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                {ep.queueNum ?? '—'}
                              </span>
                            </div>

                            <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">
                              {ep.department} · {ep.diagCode} · {ep.payType ?? 'ОМС'} ·{' '}
                              {ep.isFirstHosp ?? 'первичная'}
                            </div>

                            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                              {ep.latestEvent}
                              {ep.hospPlanDt
                                ? ` · план ${formatShortDateRu(ep.hospPlanDt)}`
                                : ' · без даты'}
                            </div>
                          </div>

                          <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
                            <span className="text-[10px] text-slate-500 dark:text-slate-400">
                              {chain.hasDuplicateActiveRisk ? 'Пациент числится в двух очередях' : 'Эпизод сохранён в витрине'}
                            </span>
                            <button
                              type="button"
                              onClick={() => openCaseInPhysician(ep.ehrCaseId)}
                              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                                chain.hasDuplicateActiveRisk
                                  ? 'bg-red-600 hover:bg-red-700 text-white shadow-xs'
                                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-teal-600 text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              {chain.hasDuplicateActiveRisk ? 'Снять дубль брони' : 'В приёмное'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Playbook 3: Clinic Bottlenecks (Узкие места поликлиник) */}
        {activeCategory === 'routes' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Маршруты «Поликлиника → Отделение» с высокой долей отказов в приёмном отделении или непрофильных госпитализаций.
              </div>
              <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setRouteMode('all')}
                  className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
                    routeMode === 'all'
                      ? 'bg-white dark:bg-slate-800 font-medium text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Все каналы ({analysis.routeFlows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRouteMode('problem')}
                  className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
                    routeMode === 'problem'
                      ? 'bg-white dark:bg-slate-800 font-medium text-red-700 dark:text-red-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Узкие места ({analysis.routeFlows.filter(isHotspotFlow).length})
                </button>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              {visibleRouteRows.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Нет проблемных связок маршрутов по выбранным фильтрам.
                </div>
              ) : (
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-left text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      <th className="py-2.5 pl-3 pr-2">Поликлиника / канал</th>
                      <th className="py-2.5 px-2">Отделение</th>
                      <th className="py-2.5 px-2 text-right">Всего</th>
                      <th className="py-2.5 px-2 text-right">В ПО</th>
                      <th className="py-2.5 px-2 text-right">Отмены</th>
                      <th className="py-2.5 px-2 text-right">Непрофиль</th>
                      <th className="py-2.5 px-2 text-right">Срыв &lt;48ч</th>
                      <th className="py-2.5 px-2 text-right">Конверсия</th>
                      <th className="py-2.5 pr-3 pl-2 text-right">Действие</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {visibleRouteRows.map((row) => {
                      const isSelected = selectedFlowId === row.id;
                      const hot = isHotspotFlow(row);
                      return (
                        <tr
                          key={row.id}
                          className={
                            isSelected
                              ? 'bg-teal-50/70 dark:bg-teal-950/40'
                              : hot
                              ? 'bg-red-50/20 dark:bg-red-950/10 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }
                        >
                          <td className="py-2.5 pl-3 pr-2 font-medium text-slate-900 dark:text-slate-100">
                            {row.referOrgName}
                          </td>
                          <td className="py-2.5 px-2 text-slate-700 dark:text-slate-300">
                            {row.department}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 font-semibold">
                            {row.total}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-medium">
                            {row.admitted}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                            <span
                              className={`px-1.5 py-0.5 rounded ${
                                row.cancelPct >= 20
                                  ? 'bg-red-100 dark:bg-red-950/80 text-red-800 dark:text-red-300 font-semibold'
                                  : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {row.cancelled} ({row.cancelPct}%)
                            </span>
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                            <span
                              className={`px-1.5 py-0.5 rounded ${
                                row.nonProfilePct >= 20
                                  ? 'bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 font-semibold'
                                  : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {row.nonProfileCount} ({row.nonProfilePct}%)
                            </span>
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                            {row.lateCancelCount}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 font-medium">
                            {row.conversionPct}%
                          </td>
                          <td className="py-2.5 pr-3 pl-2 text-right">
                            <div className="inline-flex items-center gap-1.5 justify-end">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedFlowId((cur) => (cur === row.id ? null : row.id));
                                  setSelectedClinicId(null);
                                  setSelectedDeptName(null);
                                }}
                                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                                  isSelected
                                    ? 'bg-teal-700 text-white'
                                    : hot
                                    ? 'bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 hover:bg-red-100'
                                    : 'border border-slate-200 dark:border-slate-700 rounded hover:border-teal-600 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                {isSelected ? 'Снять' : hot ? 'Фокус на схеме' : 'На схеме'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setDepartmentFilter(row.department)}
                                className="px-2 py-1 text-[11px] border border-slate-200 dark:border-slate-700 rounded hover:border-teal-600 text-slate-600 dark:text-slate-400 whitespace-nowrap"
                              >
                                Срез
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* Playbook 4: Data Integrity (Проверить витрину) */}
        {activeCategory === 'integrity' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              {analysis.integrityClusters.map((cl) => {
                const isSel = activeCluster?.id === cl.id;
                return (
                  <button
                    key={cl.id}
                    type="button"
                    onClick={() => setSelectedClusterId(cl.id)}
                    className={`text-left p-3 rounded-xl border transition-all ${
                      isSel
                        ? 'bg-teal-50/80 dark:bg-teal-950/40 border-teal-600 dark:border-teal-500 shadow-xs ring-1 ring-teal-500/30'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      {cl.linkFields}
                    </div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100 mt-1 line-clamp-1">
                      {cl.title}
                    </div>
                    <div className="mt-2 flex items-baseline gap-1.5 font-mono tabular-nums">
                      <span
                        className={`text-lg font-bold ${
                          cl.count === 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : cl.severity === 'critical'
                            ? 'text-red-700 dark:text-red-400'
                            : cl.severity === 'warning'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {cl.count}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        инцидентов ({cl.sharePct}%)
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {activeCluster && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 bg-white dark:bg-slate-900 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <span>{activeCluster.title}</span>
                      <span className="font-mono text-slate-500 dark:text-slate-400 font-normal text-[11px]">
                        ({activeCluster.subtitle})
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                      {activeCluster.actionHint}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setExecutiveTab('datamart')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-teal-600 hover:bg-teal-700 text-white rounded-lg transition-colors whitespace-nowrap shadow-xs"
                  >
                    <Database className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Открыть в витрине данных</span>
                  </button>
                </div>

                {activeCluster.items.length === 0 ? (
                  <div className="py-6 text-center text-xs text-emerald-700 dark:text-emerald-400 flex items-center justify-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    <span className="font-medium">Отклонений в этом правиле не найдено. Все связки верифицированы.</span>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
                    {activeCluster.items.map((item) => (
                      <div
                        key={item.id}
                        className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {item.title}{' '}
                            <span className="text-slate-500 dark:text-slate-400 font-normal">
                              · {item.department} · {formatShortDateRu(item.eventDate)}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {item.detail}
                          </div>
                        </div>

                        {item.caseId ? (
                          <button
                            type="button"
                            onClick={() => openCaseInPhysician(item.caseId!)}
                            className="px-2.5 py-1 text-[11px] font-medium border border-slate-200 dark:border-slate-700 rounded-md hover:border-teal-600 text-slate-700 dark:text-slate-300 whitespace-nowrap"
                          >
                            Открыть карту
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setExecutiveTab('datamart')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border border-red-200 dark:border-red-900/60 rounded-md text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 whitespace-nowrap"
                          >
                            <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                            <span>Проверить в витрине</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
