import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Database,
  Download,
  GitBranch,
  Layers,
  Link2,
  Search,
  Table2,
  Upload,
} from 'lucide-react';
import { useLogDashboard } from '../context/LogDashboardContext';
import {
  DataBlockId,
  JOIN_KEYS_14,
  VARIABLE_RELATIONS,
  VariableRelationSpec,
} from '../data/datamartRelations';
import { ALL_LOG_EVENTS } from '../data/referenceData';
import { LogEvent, LogEventType } from '../types/log';
import { formatDateTimeRu, formatShortDateRu } from '../utils/formatters';
import { InfoTooltip } from './InfoTooltip';

type InspectorTab = 'variables' | 'joins' | 'events';
type FieldFilterMode = 'all' | 'notnull' | 'nullable';

const BLOCK_ORDER: DataBlockId[] = [
  'Каркас',
  'Пациент',
  'Направление',
  'План',
  'Деньги',
];

const BLOCK_META: Record<
  DataBlockId,
  { title: string; color: string }
> = {
  Каркас: { title: 'Каркас ЛОГ', color: '#0F172A' },
  Пациент: { title: 'Пациент', color: '#2F6FED' },
  Направление: { title: 'Направление', color: '#B7791F' },
  План: { title: 'План госпит.', color: '#0E7E74' },
  Деньги: { title: 'Финансы · ВМП', color: '#6D5BD0' },
};

const RELATION_TYPE_LABEL: Record<
  'formula' | 'join' | 'sequence' | 'validation',
  string
> = {
  formula: 'Формула',
  join: 'Связка',
  sequence: 'Цепочка',
  validation: 'Контроль',
};

export const DataMartInspectorView: React.FC = () => {
  const {
    filteredEvents: scopedEvents,
    metrics,
    exportEventsCsv,
    exportSnapshotJson,
    importSnapshotJson,
  } = useLogDashboard();

  const [activeTab, setActiveTab] = useState<InspectorTab>('variables');
  const [selectedField, setSelectedField] = useState<string>('hosp_plan_dt');
  const [hoveredField, setHoveredField] = useState<string | null>(null);
  const [fieldSearch, setFieldSearch] = useState('');
  const [fieldFilterMode, setFieldFilterMode] = useState<FieldFilterMode>('all');
  const [blockFilter, setBlockFilter] = useState<'all' | DataBlockId>('all');

  const [joinDirectionFilter, setJoinDirectionFilter] = useState<
    'all' | 'external' | 'internal'
  >('all');

  const [eventFilter, setEventFilter] = useState<'all' | LogEventType>('all');
  const [eventSearch, setEventSearch] = useState('');
  const [selectedEventIdx, setSelectedEventIdx] = useState<number>(0);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const inspectedFieldName = hoveredField ?? selectedField;

  const relationMap = useMemo(() => {
    const m = new Map<string, VariableRelationSpec>();
    for (const r of VARIABLE_RELATIONS) m.set(r.field, r);
    return m;
  }, []);

  const liveFieldStats = useMemo(() => {
    const total = Math.max(1, scopedEvents.length);
    const statsMap = new Map<
      string,
      { fillPct: number; filledCount: number; uniqueCount: number; samples: string[] }
    >();

    for (const spec of VARIABLE_RELATIONS) {
      let filledCount = 0;
      const uniques = new Set<string>();
      for (const ev of scopedEvents) {
        const raw = ev[spec.field as keyof LogEvent];
        if (raw !== null && raw !== undefined && raw !== '') {
          filledCount += 1;
          uniques.add(String(raw));
        }
      }
      statsMap.set(spec.field, {
        fillPct: Math.round((filledCount / total) * 100),
        filledCount,
        uniqueCount: uniques.size,
        samples: Array.from(uniques).slice(0, 4),
      });
    }
    return statsMap;
  }, [scopedEvents]);

  const activeSpec =
    relationMap.get(inspectedFieldName) ?? VARIABLE_RELATIONS[0];
  const activeLiveStat = liveFieldStats.get(activeSpec.field);

  const highlightedConnections = useMemo(() => {
    const relatedFields = new Set<string>([activeSpec.field]);
    const relatedBlocks = new Set<DataBlockId>([activeSpec.block]);

    for (const rel of activeSpec.interactsWith) {
      relatedFields.add(rel.targetField);
      const targetSpec = relationMap.get(rel.targetField);
      if (targetSpec) relatedBlocks.add(targetSpec.block);
    }

    const reverseInteractions: Array<{
      sourceField: string;
      relationType: 'formula' | 'join' | 'sequence' | 'validation';
      formulaOrRule: string;
      resultMeaning: string;
    }> = [];

    for (const spec of VARIABLE_RELATIONS) {
      if (spec.field === activeSpec.field) continue;
      for (const rel of spec.interactsWith) {
        if (rel.targetField === activeSpec.field) {
          relatedFields.add(spec.field);
          relatedBlocks.add(spec.block);
          reverseInteractions.push({
            sourceField: spec.field,
            relationType: rel.relationType,
            formulaOrRule: rel.formulaOrRule,
            resultMeaning: rel.resultMeaning,
          });
        }
      }
    }

    const extJoinedText = activeSpec.externalJoins.join(' ').toLowerCase();
    const extBeds =
      extJoinedText.includes('коек') ||
      extJoinedText.includes('оперблок') ||
      extJoinedText.includes('коечн');
    const extErp =
      extJoinedText.includes('ерп') ||
      extJoinedText.includes('ерзл') ||
      extJoinedText.includes('people');
    const extRefs =
      extJoinedText.includes('справочник') ||
      extJoinedText.includes('мкб') ||
      extJoinedText.includes('сотрудник') ||
      extJoinedText.includes('мо');
    const extVmp =
      extJoinedText.includes('вмп') || extJoinedText.includes('тариф');

    return {
      relatedFields,
      relatedBlocks,
      reverseInteractions,
      extFlags: { extBeds, extErp, extRefs, extVmp },
    };
  }, [activeSpec, relationMap]);

  const filteredVariables = useMemo(() => {
    const q = fieldSearch.trim().toLowerCase();
    return VARIABLE_RELATIONS.filter((spec) => {
      if (blockFilter !== 'all' && spec.block !== blockFilter) return false;
      if (fieldFilterMode === 'notnull' && spec.nullable) return false;
      if (fieldFilterMode === 'nullable' && !spec.nullable) return false;
      if (q) {
        const hay = [
          spec.field,
          spec.fact,
          spec.catalogType,
          spec.domainRole,
          ...spec.interactsWith.map((i) => i.targetField + ' ' + i.resultMeaning),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [fieldSearch, fieldFilterMode, blockFilter]);

  const filteredJoins = useMemo(() => {
    if (joinDirectionFilter === 'all') return JOIN_KEYS_14;
    return JOIN_KEYS_14.filter((j) => j.direction === joinDirectionFilter);
  }, [joinDirectionFilter]);

  const filteredEvents = useMemo(() => {
    const q = eventSearch.trim().toLowerCase();
    return [...scopedEvents]
      .filter((ev) => {
        if (eventFilter !== 'all' && ev.event !== eventFilter) return false;
        if (q) {
          const hay = [
            ev.ehr_case_id ?? '',
            String(ev.emias_id ?? ''),
            ev.hosp_plan_diag ?? '',
            ev.hosp_plan_department ?? '',
            ev.description ?? '',
            ev.queue_num ?? '',
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.event_date > a.event_date ? 1 : -1))
      .slice(0, 80);
  }, [scopedEvents, eventFilter, eventSearch]);

  const effectiveEventIdx =
    selectedEventIdx < filteredEvents.length ? selectedEventIdx : 0;

  const inspectedRawEvent = filteredEvents[effectiveEventIdx] ?? null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const res = importSnapshotJson(text);
      if (!res.ok) setImportError(res.error ?? 'Ошибка импорта');
      else setImportError(null);
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  return (
    <div className="space-y-5">
      {/* Compact Header & Sub-tabs */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Database
              className="w-4 h-4 text-teal-700 dark:text-teal-400"
              aria-hidden="true"
            />
            <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Структура таблицы ЛОГ
            </h1>
            <InfoTooltip
              text={`30 полей в 5 группах и 14 связей с другими системами. В выборке ${scopedEvents.length} строк. Необязательные поля заполнены на ${metrics.nullableFieldCoveragePct}%, правки задним числом составляют ${metrics.retroEditSharePct}%.`}
            />
            {importError && (
              <span className="text-xs text-red-700 dark:text-red-400 font-medium">
                {importError}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 rounded-lg transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Загрузить JSON</span>
            </button>
            <button
              type="button"
              onClick={exportSnapshotJson}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Сохранить JSON</span>
            </button>
            <button
              type="button"
              onClick={exportEventsCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Скачать CSV</span>
            </button>
          </div>
        </div>

        <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap gap-1 p-0.5 bg-slate-100 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('variables')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === 'variables'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <GitBranch className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Поля (30)</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('joins')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === 'joins'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Связи таблиц (14)</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('events')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === 'events'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Журнал ({scopedEvents.length})</span>
            </button>
          </div>

          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span className="font-semibold text-teal-700 dark:text-teal-400">
              {activeSpec.field}
            </span>{' '}
            · связей {activeSpec.interactsWith.length + highlightedConnections.reverseInteractions.length}
          </div>
        </div>
      </section>

      {activeTab === 'variables' && (
        <>
          {/* Editorial Architectural ER & Data Lineage Map */}
          <section
            aria-label="Схема связей витрины"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Схема связей поля: {activeSpec.field}
                </h2>
                <InfoTooltip text="Нажмите или наведите на поле на схеме или в списке ниже, чтобы подсветить связанные сущности. Нажатие на заголовок группы отбирает поля." />
              </div>
              <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-teal-600 inline-block" />
                  <span>Внутренняя связь</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-violet-600 inline-block" />
                  <span>Внешняя таблица</span>
                </span>
              </div>
            </div>

            <div className="w-full overflow-x-auto">
              <svg viewBox="0 0 1180 356" className="w-full min-w-[800px] h-auto block">
                <defs>
                  <pattern
                    id="dmDotGrid"
                    width="18"
                    height="18"
                    patternUnits="userSpaceOnUse"
                  >
                    <circle
                      cx="1.5"
                      cy="1.5"
                      r="0.8"
                      className="fill-slate-300/75 dark:fill-slate-700/60"
                    />
                  </pattern>
                  <marker
                    id="dmArrActive"
                    viewBox="0 0 8 8"
                    refX="7"
                    refY="4"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto"
                  >
                    <path d="M0,1 L7,4 L0,7 Z" fill="#0F766E" />
                  </marker>
                  <marker
                    id="dmArrExt"
                    viewBox="0 0 8 8"
                    refX="7"
                    refY="4"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto"
                  >
                    <path d="M0,1 L7,4 L0,7 Z" fill="#6D5BD0" />
                  </marker>
                  <marker
                    id="dmArrMuted"
                    viewBox="0 0 8 8"
                    refX="7"
                    refY="4"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto"
                  >
                    <path d="M0,1 L7,4 L0,7 Z" className="fill-slate-300 dark:fill-slate-700" />
                  </marker>
                </defs>

                {/* Subtle architectural dot backdrop */}
                <rect x="0" y="0" width="1180" height="356" rx="8" fill="url(#dmDotGrid)" />

                {/* Column Header Labels */}
                <text
                  x="24"
                  y="16"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px] font-semibold"
                >
                  Пациент и направление
                </text>
                <text
                  x="386"
                  y="16"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px] font-semibold"
                >
                  Основа журнала ЛОГ
                </text>
                <text
                  x="764"
                  y="16"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px] font-semibold"
                >
                  План и оплата
                </text>
                <text
                  x="1044"
                  y="16"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px] font-semibold"
                >
                  Внешние системы
                </text>

                {(() => {
                  const hasP = highlightedConnections.relatedBlocks.has('Пациент');
                  const hasR = highlightedConnections.relatedBlocks.has('Направление');
                  const hasPl = highlightedConnections.relatedBlocks.has('План');
                  const hasM = highlightedConnections.relatedBlocks.has('Деньги');
                  const { extBeds, extErp, extRefs, extVmp } = highlightedConnections.extFlags;

                  const edges = [
                    {
                      d: 'M256,88 C320,88 328,152 386,152',
                      active: hasP,
                      lx: 321,
                      ly: 112,
                      label: 'emias_id',
                      ext: false,
                    },
                    {
                      d: 'M256,256 C320,256 328,184 386,184',
                      active: hasR,
                      lx: 321,
                      ly: 226,
                      label: 'refer_id',
                      ext: false,
                    },
                    {
                      d: 'M656,152 C706,152 714,88 764,88',
                      active: hasPl,
                      lx: 710,
                      ly: 112,
                      label: 'ehr_case_id',
                      ext: false,
                    },
                    {
                      d: 'M656,184 C706,184 714,256 764,256',
                      active: hasM,
                      lx: 710,
                      ly: 226,
                      label: 'pay_type',
                      ext: false,
                    },
                    {
                      d: 'M884,146 L884,198',
                      active: hasPl && hasM,
                      lx: 884,
                      ly: 174,
                      label: 'vmp_dt',
                      ext: false,
                    },
                    {
                      d: 'M1004,84 L1044,84',
                      active: extBeds,
                      lx: 0,
                      ly: 0,
                      label: '',
                      ext: true,
                    },
                    {
                      d: 'M1004,256 L1044,256',
                      active: extVmp,
                      lx: 0,
                      ly: 0,
                      label: '',
                      ext: true,
                    },
                    {
                      d: 'M521,232 L521,278',
                      active: extRefs || extErp,
                      lx: 0,
                      ly: 0,
                      label: '',
                      ext: true,
                    },
                  ];

                  return (
                    <>
                      {edges.map((e, i) => (
                        <g key={i}>
                          <path
                            d={e.d}
                            fill="none"
                            stroke={
                              e.active
                                ? e.ext
                                  ? '#6D5BD0'
                                  : '#0F766E'
                                : '#CBD5E1'
                            }
                            strokeWidth={e.active ? 2 : 1.1}
                            strokeDasharray={e.ext ? '4 3' : undefined}
                            opacity={e.active ? 0.95 : 0.45}
                            markerEnd={
                              e.active
                                ? e.ext
                                  ? 'url(#dmArrExt)'
                                  : 'url(#dmArrActive)'
                                : 'url(#dmArrMuted)'
                            }
                          />
                          {e.label && e.active && (
                            <g>
                              <rect
                                x={e.lx - 30}
                                y={e.ly - 9}
                                width={60}
                                height={16}
                                rx={3}
                                className="fill-white dark:fill-slate-900 stroke-teal-700/30 dark:stroke-teal-400/30"
                              />
                              <text
                                x={e.lx}
                                y={e.ly + 2.5}
                                textAnchor="middle"
                                className="fill-teal-800 dark:fill-teal-300 font-mono text-[9px] font-semibold"
                              >
                                {e.label}
                              </text>
                            </g>
                          )}
                        </g>
                      ))}
                    </>
                  );
                })()}

                {/* 5 Internal Entity Nodes with Clickable Fields */}
                {(
                  [
                    {
                      block: 'Пациент' as DataBlockId,
                      x: 24,
                      y: 30,
                      w: 232,
                      h: 116,
                      fields: ['emias_id', 'patient_id', 'erz_number', 'birth', 'sex'],
                    },
                    {
                      block: 'Направление' as DataBlockId,
                      x: 24,
                      y: 198,
                      w: 232,
                      h: 100,
                      fields: ['refer_company_med_id', 'refer_vrach_spec_name', 'refer_cause'],
                    },
                    {
                      block: 'Каркас' as DataBlockId,
                      x: 386,
                      y: 102,
                      w: 270,
                      h: 130,
                      fields: ['ehr_case_id', 'event', 'event_date', 'row_ts', 'facility_id', 'emp_id_changed'],
                    },
                    {
                      block: 'План' as DataBlockId,
                      x: 764,
                      y: 30,
                      w: 240,
                      h: 116,
                      fields: ['hosp_plan_dt', 'leave_plan_dt', 'hosp_plan_department', 'hosp_plan_bed_profile', 'hosp_plan_diag'],
                    },
                    {
                      block: 'Деньги' as DataBlockId,
                      x: 764,
                      y: 198,
                      w: 240,
                      h: 104,
                      fields: ['pay_type', 'vmp', 'vmp_num', 'vmp_ticket_dt'],
                    },
                  ] as const
                ).map((node) => {
                  const isOwnBlock = activeSpec.block === node.block;
                  const isRelatedBlock = highlightedConnections.relatedBlocks.has(node.block);
                  const isFiltered = blockFilter === node.block;
                  const isMuted = !isOwnBlock && !isRelatedBlock;

                  return (
                    <g
                      key={node.block}
                      opacity={isMuted ? 0.55 : 1}
                      className="transition-opacity"
                    >
                      <rect
                        x={node.x}
                        y={node.y}
                        width={node.w}
                        height={node.h}
                        rx={8}
                        className={
                          isOwnBlock
                            ? 'fill-white dark:fill-slate-950 stroke-teal-700 dark:stroke-teal-400'
                            : isRelatedBlock
                            ? 'fill-white dark:fill-slate-950 stroke-teal-600/50 dark:stroke-teal-500/50'
                            : 'fill-white dark:fill-slate-950 stroke-slate-200 dark:stroke-slate-800'
                        }
                        strokeWidth={isOwnBlock ? 1.8 : 1}
                      />
                      {/* Top color bar */}
                      <rect
                        x={node.x}
                        y={node.y}
                        width={node.w}
                        height={24}
                        rx={8}
                        className="fill-slate-50 dark:fill-slate-900"
                      />
                      <line
                        x1={node.x}
                        y1={node.y + 24}
                        x2={node.x + node.w}
                        y2={node.y + 24}
                        className="stroke-slate-200 dark:stroke-slate-800"
                      />
                      <g
                        role="button"
                        tabIndex={0}
                        aria-label={`Фильтр по блоку ${BLOCK_META[node.block].title}`}
                        onClick={() => setBlockFilter(isFiltered ? 'all' : node.block)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setBlockFilter(isFiltered ? 'all' : node.block);
                          }
                        }}
                        className="cursor-pointer focus:outline-none"
                      >
                        <circle
                          cx={node.x + 12}
                          cy={node.y + 12}
                          r={3.5}
                          fill={BLOCK_META[node.block].color}
                        />
                        <text
                          x={node.x + 22}
                          y={node.y + 16}
                          className="fill-slate-900 dark:fill-slate-100 text-[11px] font-bold"
                        >
                          {BLOCK_META[node.block].title}
                        </text>
                        <text
                          x={node.x + node.w - 10}
                          y={node.y + 16}
                          textAnchor="end"
                          className="fill-slate-400 dark:fill-slate-500 font-mono text-[9.5px]"
                        >
                          {VARIABLE_RELATIONS.filter((v) => v.block === node.block).length}
                        </text>
                      </g>

                      {node.fields.map((fName, i) => {
                        const isFSelected = activeSpec.field === fName;
                        const isFLinked = highlightedConnections.relatedFields.has(fName);
                        const rowY = node.y + 40 + i * 15;
                        return (
                          <g
                            key={fName}
                            role="button"
                            tabIndex={0}
                            aria-label={`Выбрать поле ${fName}`}
                            onClick={() => setSelectedField(fName)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedField(fName);
                              }
                            }}
                            onMouseEnter={() => setHoveredField(fName)}
                            onMouseLeave={() => setHoveredField(null)}
                            className="cursor-pointer focus:outline-none"
                          >
                            {isFSelected && (
                              <rect
                                x={node.x + 6}
                                y={rowY - 10}
                                width={node.w - 12}
                                height={14}
                                rx={3}
                                className="fill-teal-50 dark:fill-teal-950/60"
                              />
                            )}
                            <text
                              x={node.x + 12}
                              y={rowY}
                              className={`font-mono text-[10.5px] ${
                                isFSelected
                                  ? 'fill-teal-700 dark:fill-teal-300 font-bold'
                                  : isFLinked
                                  ? 'fill-slate-900 dark:fill-slate-100 font-semibold'
                                  : 'fill-slate-500 dark:fill-slate-400'
                              }`}
                            >
                              {isFSelected ? '▸ ' : isFLinked ? '↔ ' : '· '}
                              {fName}
                            </text>
                          </g>
                        );
                      })}
                    </g>
                  );
                })}

                {/* External Data Marts */}
                {[
                  {
                    x: 1044,
                    y: 38,
                    w: 118,
                    h: 92,
                    title: 'Оперблоки',
                    sub: 'таблица коек',
                    active: highlightedConnections.extFlags.extBeds,
                  },
                  {
                    x: 1044,
                    y: 206,
                    w: 118,
                    h: 92,
                    title: 'Талоны ВМП',
                    sub: 'и тарифы',
                    active: highlightedConnections.extFlags.extVmp,
                  },
                  {
                    x: 400,
                    y: 278,
                    w: 242,
                    h: 54,
                    title: 'Справочники МО, МКБ, Врачи',
                    sub: 'ЕМИАС, ЕРП, ЕРЗЛ',
                    active:
                      highlightedConnections.extFlags.extRefs ||
                      highlightedConnections.extFlags.extErp,
                  },
                ].map((ext) => (
                  <g key={ext.title} opacity={ext.active ? 1 : 0.55}>
                    <rect
                      x={ext.x}
                      y={ext.y}
                      width={ext.w}
                      height={ext.h}
                      rx={8}
                      strokeDasharray="4 3"
                      className={
                        ext.active
                          ? 'fill-violet-50 dark:fill-violet-950/40 stroke-violet-600 dark:stroke-violet-400'
                          : 'fill-white dark:fill-slate-950 stroke-slate-300 dark:stroke-slate-700'
                      }
                      strokeWidth={ext.active ? 1.6 : 1}
                    />
                    <text
                      x={ext.x + 10}
                      y={ext.y + 22}
                      className={
                        ext.active
                          ? 'fill-violet-800 dark:fill-violet-300 text-[10.5px] font-bold'
                          : 'fill-slate-700 dark:fill-slate-300 text-[10.5px] font-semibold'
                      }
                    >
                      {ext.title}
                    </text>
                    <text
                      x={ext.x + 10}
                      y={ext.y + 39}
                      className="fill-slate-500 dark:fill-slate-400 text-[9.5px]"
                    >
                      {ext.sub}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
          </section>

          {/* Explorer */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* Left Variables */}
            <section
              aria-label="Список переменных"
              className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
            >
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Поля таблицы ({filteredVariables.length}/30)
                  </h3>
                  <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-950 rounded-lg">
                    {(
                      [
                        ['all', 'Все'],
                        ['notnull', 'Обязательные'],
                        ['nullable', 'Дополнительные'],
                      ] as Array<[FieldFilterMode, string]>
                    ).map(([m, lbl]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setFieldFilterMode(m)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          fieldFilterMode === m
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search
                      className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={fieldSearch}
                      onChange={(e) => setFieldSearch(e.target.value)}
                      placeholder="Поиск поля"
                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <select
                    aria-label="Блок"
                    value={blockFilter}
                    onChange={(e) => setBlockFilter(e.target.value as 'all' | DataBlockId)}
                    className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                  >
                    <option value="all">Все блоки</option>
                    {BLOCK_ORDER.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="max-h-[600px] overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
                {filteredVariables.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    Поля не найдены
                  </div>
                ) : (
                  filteredVariables.map((spec) => {
                  const st = liveFieldStats.get(spec.field);
                  const isSelected = selectedField === spec.field;
                  const isRelated =
                    spec.field !== activeSpec.field &&
                    highlightedConnections.relatedFields.has(spec.field);

                  return (
                    <button
                      key={spec.field}
                      type="button"
                      onClick={() => setSelectedField(spec.field)}
                      onMouseEnter={() => setHoveredField(spec.field)}
                      onMouseLeave={() => setHoveredField(null)}
                      className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-4 transition-colors ${
                        isSelected
                          ? 'bg-teal-50/75 dark:bg-teal-950/40'
                          : isRelated
                          ? 'bg-slate-50 dark:bg-slate-800/40'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="w-2 h-2 rounded-xs shrink-0"
                            style={{ backgroundColor: BLOCK_META[spec.block].color }}
                          />
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {spec.field}
                          </span>
                          {!spec.nullable && (
                            <span className="text-[11px] font-bold text-teal-700 dark:text-teal-400">
                              Ø
                            </span>
                          )}
                          {isRelated && (
                            <span className="text-[11px] font-medium text-teal-700 dark:text-teal-400">
                              ↔ {activeSpec.field}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {spec.block} · {spec.catalogType}
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <div className="w-14 h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-teal-600 dark:bg-teal-500"
                            style={{ width: `${st?.fillPct ?? 0}%` }}
                          />
                        </div>
                        <span className="text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-300 w-9 text-right">
                          {st?.fillPct ?? 0}%
                        </span>
                      </div>
                    </button>
                  );
                })
                )}
              </div>
            </section>

            {/* Right Passport */}
            <aside
              aria-label="Инспектор переменной"
              className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
            >
              <div className="space-y-1.5 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>{activeSpec.block}</span>
                  <span>{activeSpec.nullable ? 'Необязательное' : 'Обязательное'}</span>
                </div>
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    {activeSpec.field}
                  </h3>
                  <InfoTooltip text={`${activeSpec.fact}. ${activeSpec.domainRole}`} />
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  {activeSpec.catalogType} · {activeSpec.fact}
                </div>
              </div>

              {activeLiveStat && (
                <div className="space-y-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                  <div className="grid grid-cols-3 gap-2.5 text-xs">
                    <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5">
                      <div className="text-slate-500 dark:text-slate-400">Заполнено</div>
                      <div className="mt-0.5 text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {activeLiveStat.fillPct}%
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5">
                      <div className="text-slate-500 dark:text-slate-400">Строк</div>
                      <div className="mt-0.5 text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {activeLiveStat.filledCount}
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5">
                      <div className="text-slate-500 dark:text-slate-400">Разных</div>
                      <div className="mt-0.5 text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {activeLiveStat.uniqueCount}
                      </div>
                    </div>
                  </div>
                  {activeLiveStat.samples.length > 0 && (
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {activeLiveStat.samples.join(' · ')}
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <ArrowLeftRight className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" aria-hidden="true" />
                  <span>Связи и расчеты</span>
                </div>

                <div className="space-y-2">
                  {activeSpec.interactsWith.map((rel) => (
                    <div
                      key={`${rel.targetField}-${rel.formulaOrRule}`}
                      className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (relationMap.has(rel.targetField)) {
                              setSelectedField(rel.targetField);
                            }
                          }}
                          className="text-xs font-bold text-teal-700 dark:text-teal-400 hover:underline"
                        >
                          {activeSpec.field} ↔ {rel.targetField}
                        </button>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] text-slate-400">
                            {RELATION_TYPE_LABEL[rel.relationType]}
                          </span>
                          <InfoTooltip text={rel.resultMeaning} />
                        </div>
                      </div>
                      <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                        {rel.formulaOrRule}
                      </div>
                    </div>
                  ))}

                  {highlightedConnections.reverseInteractions.map((rev) => (
                    <div
                      key={`${rev.sourceField}-${rev.formulaOrRule}`}
                      className="p-2.5 rounded-lg bg-slate-50/60 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedField(rev.sourceField)}
                          className="text-xs font-semibold text-slate-900 dark:text-slate-100 hover:text-teal-700 dark:hover:text-teal-400 hover:underline"
                        >
                          ← {rev.sourceField}
                        </button>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] text-slate-400">
                            {RELATION_TYPE_LABEL[rev.relationType]}
                          </span>
                          <InfoTooltip text={rev.resultMeaning} />
                        </div>
                      </div>
                      <div className="text-xs text-slate-700 dark:text-slate-300">
                        {rev.formulaOrRule}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-1 text-xs">
                <div>
                  <span className="text-slate-400">Внешние таблицы: </span>
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    {activeSpec.externalJoins.length > 0
                      ? activeSpec.externalJoins.join(' · ')
                      : 'Только таблица ЛОГ'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">Разделы экрана: </span>
                  <span className="font-medium text-teal-700 dark:text-teal-400">
                    {activeSpec.dashboardConsumers.join(' · ')}
                  </span>
                </div>
              </div>
            </aside>
          </div>
        </>
      )}

      {activeTab === 'joins' && (
        <section
          aria-label="Связи таблиц"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                14 связей таблицы ЛОГ
              </h2>
              <InfoTooltip text="Соединения журнала ЛОГ с таблицами коек, операционных, регистрами пациентов и справочниками." />
            </div>

            <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-950 rounded-lg">
              {(
                [
                  ['all', 'Все'],
                  ['external', 'Внешние'],
                  ['internal', 'Внутренние'],
                ] as const
              ).map(([dir, lbl]) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => setJoinDirectionFilter(dir)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    joinDirectionFilter === dir
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/50">
                  <th className="py-2.5 px-5 font-medium">Поле связи</th>
                  <th className="py-2.5 px-3 font-medium">Тип</th>
                  <th className="py-2.5 px-3 font-medium">Целевая таблица</th>
                  <th className="py-2.5 px-3 font-medium">Что дает</th>
                  <th className="py-2.5 px-5 font-medium">Где используется</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {filteredJoins.map((j) => {
                  const primaryField = j.keyFields.split(',')[0].split(' ')[0].trim();
                  const canInspect = relationMap.has(primaryField);
                  return (
                    <tr
                      key={j.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-5 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {canInspect ? (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedField(primaryField);
                              setActiveTab('variables');
                            }}
                            className="text-teal-700 dark:text-teal-400 hover:underline text-left"
                          >
                            {j.keyFields}
                          </button>
                        ) : (
                          j.keyFields
                        )}
                      </td>
                      <td className="py-3 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {j.localType}
                      </td>
                      <td className="py-3 px-3 font-medium text-slate-800 dark:text-slate-200">
                        <span className="inline-flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                          <span>{j.targetSystem}</span>
                        </span>
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-400">
                        {j.whatItGives}
                      </td>
                      <td className="py-3 px-5 text-slate-600 dark:text-slate-400">
                        {j.affectedMetrics}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'events' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <section className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Журнал событий ({filteredEvents.length}/{scopedEvents.length})
                </h3>
                <InfoTooltip text="Выберите строку слева, чтобы увидеть значения всех 30 полей справа." />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={eventSearch}
                    onChange={(e) => {
                      setEventSearch(e.target.value);
                      setSelectedEventIdx(0);
                    }}
                    placeholder="UUID, ЕМИАС, МКБ-10"
                    className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                  />
                </div>
                <select
                  value={eventFilter}
                  onChange={(e) => {
                    setEventFilter(e.target.value as 'all' | LogEventType);
                    setSelectedEventIdx(0);
                  }}
                  className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                >
                  <option value="all">Все события</option>
                  {ALL_LOG_EVENTS.map((ev) => (
                    <option key={ev} value={ev}>
                      {ev}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="max-h-[620px] overflow-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/50">
                    <th className="py-2 px-4 font-medium">event_date</th>
                    <th className="py-2 px-3 font-medium">event</th>
                    <th className="py-2 px-3 font-medium">emias_id</th>
                    <th className="py-2 px-3 font-medium">diag</th>
                    <th className="py-2 px-4 font-medium">hosp_plan_dt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {filteredEvents.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="py-8 px-4 text-center text-xs text-slate-500 dark:text-slate-400"
                      >
                        Нет событий по фильтру
                      </td>
                    </tr>
                  ) : (
                    filteredEvents.map((ev, i) => {
                      const isSel = effectiveEventIdx === i;
                      const isBrokenKey = !ev.ehr_case_id || ev.emias_id === null;
                      return (
                        <tr
                          key={`${ev.ehr_case_id ?? 'null'}-${ev.event_date}-${i}`}
                          tabIndex={0}
                          aria-selected={isSel}
                          onClick={() => setSelectedEventIdx(i)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedEventIdx(i);
                            }
                          }}
                          className={`cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-600 ${
                            isSel
                              ? 'bg-teal-50/75 dark:bg-teal-950/40'
                              : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="py-2 px-4 tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {formatDateTimeRu(ev.event_date)}
                          </td>
                          <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            <span>{ev.event}</span>
                            {isBrokenKey && (
                              <span
                                title="Строка без ключа ehr_case_id или emias_id"
                                className="ml-1.5 font-mono text-[10px] text-amber-700 dark:text-amber-400"
                              >
                                (без ключа)
                              </span>
                            )}
                          </td>
                          <td
                            className={`py-2 px-3 tabular-nums whitespace-nowrap ${
                              ev.emias_id === null
                                ? 'text-amber-700 dark:text-amber-400 font-mono'
                                : 'text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {ev.emias_id ?? 'null'}
                          </td>
                          <td className="py-2 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {ev.hosp_plan_diag ?? 'null'}
                          </td>
                          <td className="py-2 px-4 tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {ev.hosp_plan_dt ? formatShortDateRu(ev.hosp_plan_dt) : 'null'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <aside className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <div className="pb-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Все поля события (30)
              </h3>
              <InfoTooltip text="Нажмите на имя поля, чтобы открыть схему его связей." />
            </div>

            {inspectedRawEvent ? (
              <div className="max-h-[580px] overflow-y-auto space-y-3.5 pr-1">
                {BLOCK_ORDER.map((block) => {
                  const fields = VARIABLE_RELATIONS.filter((v) => v.block === block);
                  return (
                    <div key={block} className="space-y-1">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 pb-1 border-b border-slate-200 dark:border-slate-800">
                        {BLOCK_META[block].title}
                      </div>
                      {fields.map((f) => {
                        const raw = inspectedRawEvent[f.field as keyof LogEvent];
                        const isNull = raw === null || raw === undefined || raw === '';
                        return (
                          <div
                            key={f.field}
                            className="flex items-start justify-between gap-3 py-0.5 text-xs"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedField(f.field);
                                setActiveTab('variables');
                              }}
                              className="font-medium text-teal-700 dark:text-teal-400 hover:underline text-left shrink-0"
                            >
                              {f.field}
                            </button>
                            <span
                              className={`text-right break-all tabular-nums ${
                                isNull
                                  ? 'text-slate-400 dark:text-slate-600 italic'
                                  : 'text-slate-900 dark:text-slate-100 font-medium'
                              }`}
                            >
                              {isNull ? 'null' : String(raw)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Нет событий
              </p>
            )}
          </aside>
        </div>
      )}
    </div>
  );
};
