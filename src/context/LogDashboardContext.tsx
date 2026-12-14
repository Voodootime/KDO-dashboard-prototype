import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  generateNextLiveEvent,
  generateSyntheticDataset,
} from '../data/syntheticGenerator';
import {
  buildCasesFromEvents,
  computeCapacityMatrix,
  computeFunnelStats,
  computeLogMetricsSummary,
} from '../engine/analyticsEngine';
import {
  addDaysIso,
  evaluateCaseReadiness,
  SIMULATION_ANCHOR_ISO,
} from '../engine/readinessEngine';
import { ALL_LOG_EVENTS, DOCTORS, LOG_FIELD_CATALOG } from '../data/referenceData';
import {
  AppMode,
  CheckItemStatus,
  ClinicalDecisionMeta,
  ClinicalOrganizerStatus,
  DailyCapacityCell,
  DateRange,
  ExecutiveTab,
  FunnelStageStats,
  LogEvent,
  LogEventType,
  LogMetricsSummary,
  PatientCase,
  PeriodPreset,
  PreOpCheckItem,
  SimulationScenario,
  SimulationSpeed,
  TimeGranularity,
} from '../types/log';

const STORAGE_KEY = 'kdo_log_dashboard_v6';

interface PersistedState {
  events: LogEvent[];
  checklists: Record<string, PreOpCheckItem[]>;
  patientNames: Record<number, string>;
  clinicalOverrides: Record<string, ClinicalDecisionMeta>;
  simNowIso: string;
  seq: number;
  theme: 'light' | 'dark';
}

export interface ClinicalDecisionInput {
  action:
    | 'approve_and_schedule'
    | 'hold_stabilization'
    | 'mark_confirmed'
    | 'mark_missing'
    | 'mark_declined'
    | 'send_to_po';
  targetDate?: string;
  reason?: string;
  freeOrSlot?: boolean;
}

interface LogDashboardContextValue {
  mode: AppMode;
  setMode: (mode: AppMode) => void;
  executiveTab: ExecutiveTab;
  setExecutiveTab: (tab: ExecutiveTab) => void;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  scenario: SimulationScenario;
  setScenario: (scenario: SimulationScenario) => void;
  speed: SimulationSpeed;
  setSpeed: (speed: SimulationSpeed) => void;
  simNowIso: string;
  events: LogEvent[];
  filteredEvents: LogEvent[];
  cases: PatientCase[];
  facilityCases: PatientCase[];
  filteredCases: PatientCase[];
  funnelStats: FunnelStageStats[];
  capacityDates: string[];
  capacityCells: DailyCapacityCell[];
  metrics: LogMetricsSummary;
  departmentFilter: string;
  setDepartmentFilter: (dept: string) => void;
  doctorFilter: string;
  setDoctorFilter: (doctorId: string) => void;
  facilityFilter: number | 'all';
  setFacilityFilter: (f: number | 'all') => void;
  periodPreset: PeriodPreset;
  setPeriodPreset: (preset: PeriodPreset) => void;
  customDateRange: DateRange;
  setCustomDateRange: (range: DateRange) => void;
  timeGranularity: TimeGranularity;
  setTimeGranularity: (g: TimeGranularity) => void;
  selectedCaseId: string | null;
  setSelectedCaseId: (id: string | null) => void;
  toastMessage: string | null;
  clearToast: () => void;
  updateChecklistStatus: (caseId: string, itemId: string, status: CheckItemStatus) => void;
  markAllChecklistReady: (caseId: string) => void;
  applyClinicalDecision: (caseId: string, input: ClinicalDecisionInput) => void;
  swapSlotWithReserve: (riskyCaseId: string, reserveCaseId: string, targetDate: string) => void;
  injectLiveEvent: () => void;
  resetSimulation: () => void;
  exportEventsCsv: () => void;
  exportSnapshotJson: () => void;
  importSnapshotJson: (raw: string) => { ok: boolean; error?: string };
}

const LogDashboardContext = createContext<LogDashboardContextValue | null>(null);

function isValidObj(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function loadInitialState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      if (
        Array.isArray(parsed.events) &&
        parsed.events.length > 0 &&
        typeof parsed.simNowIso === 'string' &&
        !Number.isNaN(Date.parse(parsed.simNowIso))
      ) {
        return {
          events: parsed.events,
          checklists: isValidObj(parsed.checklists)
            ? (parsed.checklists as Record<string, PreOpCheckItem[]>)
            : {},
          patientNames: isValidObj(parsed.patientNames)
            ? (parsed.patientNames as Record<number, string>)
            : {},
          clinicalOverrides: isValidObj(parsed.clinicalOverrides)
            ? (parsed.clinicalOverrides as Record<string, ClinicalDecisionMeta>)
            : {},
          simNowIso: parsed.simNowIso,
          seq: typeof parsed.seq === 'number' && Number.isFinite(parsed.seq) ? parsed.seq : parsed.events.length + 1,
          theme: parsed.theme === 'dark' ? 'dark' : 'light',
        };
      }
    }
  } catch {
    // fallback to fresh dataset
  }
  const fresh = generateSyntheticDataset();
  return {
    events: fresh.events,
    checklists: fresh.checklists,
    patientNames: fresh.patientNames,
    clinicalOverrides: {},
    simNowIso: SIMULATION_ANCHOR_ISO,
    seq: 1,
    theme: 'light',
  };
}

function advanceSimClock(iso: string, minutes: number): string {
  const parsedMs = Date.parse(iso);
  const base = Number.isNaN(parsedMs) ? new Date(SIMULATION_ANCHOR_ISO) : new Date(parsedMs);
  base.setMinutes(base.getMinutes() + minutes);
  const pad = (n: number) => String(n).padStart(2, '0');
  // Keep +03:00 MSK formatting
  const mskMs = base.getTime() + 3 * 3600 * 1000;
  const m = new Date(mskMs);
  return `${m.getUTCFullYear()}-${pad(m.getUTCMonth() + 1)}-${pad(m.getUTCDate())}T${pad(m.getUTCHours())}:${pad(m.getUTCMinutes())}:${pad(m.getUTCSeconds())}+03:00`;
}

function nextWeekdayIso(dateStr: string, offsetDays: number): string {
  let candidate = addDaysIso(dateStr, offsetDays);
  const dt = new Date(`${candidate.slice(0, 10)}T12:00:00Z`);
  const wd = dt.getUTCDay();
  if (wd === 6) candidate = addDaysIso(candidate, 2);
  else if (wd === 0) candidate = addDaysIso(candidate, 1);
  return candidate;
}

export const LogDashboardProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [initial] = useState<PersistedState>(() => loadInitialState());
  const [events, setEvents] = useState<LogEvent[]>(initial.events);
  const [checklists, setChecklists] = useState<Record<string, PreOpCheckItem[]>>(initial.checklists);
  const [patientNames, setPatientNames] = useState<Record<number, string>>(initial.patientNames);
  const [clinicalOverrides, setClinicalOverrides] = useState<Record<string, ClinicalDecisionMeta>>(
    initial.clinicalOverrides ?? {}
  );
  const [simNowIso, setSimNowIso] = useState<string>(initial.simNowIso);
  const [seq, setSeq] = useState<number>(initial.seq);
  const [theme, setTheme] = useState<'light' | 'dark'>(initial.theme);

  const [mode, setMode] = useState<AppMode>('physician');
  const [executiveTab, setExecutiveTab] = useState<ExecutiveTab>('funnel');
  const [scenario, setScenario] = useState<SimulationScenario>('normal');
  const [speed, setSpeed] = useState<SimulationSpeed>(0);
  const [departmentFilter, setDepartmentFilterRaw] = useState<string>('all');
  const [doctorFilter, setDoctorFilter] = useState<string>('all');
  const [facilityFilter, setFacilityFilter] = useState<number | 'all'>('all');
  const [periodPreset, setPeriodPresetRaw] = useState<PeriodPreset>('12m');
  const [customDateRange, setCustomDateRange] = useState<DateRange>(() => ({
    from: addDaysIso(initial.simNowIso, -89),
    to: initial.simNowIso.slice(0, 10),
  }));
  const [timeGranularity, setTimeGranularity] = useState<TimeGranularity>('month');
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const setPeriodPreset = useCallback((preset: PeriodPreset) => {
    setPeriodPresetRaw(preset);
    if (preset === '30d' || preset === '90d') {
      setTimeGranularity('week');
    } else if (preset === '180d' || preset === '12m') {
      setTimeGranularity('month');
    }
  }, []);

  const setDepartmentFilter = useCallback(
    (dept: string) => {
      setDepartmentFilterRaw(dept);
      if (dept !== 'all' && doctorFilter !== 'all') {
        const doc = DOCTORS.find((d) => d.id === doctorFilter);
        if (doc && doc.department !== dept) {
          setDoctorFilter('all');
        }
      }
    },
    [doctorFilter]
  );

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  const clearToast = useCallback(() => {
    setToastMessage(null);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const t = setTimeout(() => setToastMessage(null), 3500);
    return () => clearTimeout(t);
  }, [toastMessage]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  useEffect(() => {
    try {
      const payload: PersistedState = {
        events,
        checklists,
        patientNames,
        clinicalOverrides,
        simNowIso,
        seq,
        theme,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore quota errors
    }
  }, [events, checklists, patientNames, clinicalOverrides, simNowIso, seq, theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const cases = useMemo(
    () => buildCasesFromEvents(events, checklists, patientNames, simNowIso, clinicalOverrides),
    [events, checklists, patientNames, simNowIso, clinicalOverrides]
  );

  const facilityCases = useMemo(
    () => (facilityFilter === 'all' ? cases : cases.filter((c) => c.facility_id === facilityFilter)),
    [cases, facilityFilter]
  );

  const filteredCases = useMemo(
    () =>
      facilityCases.filter((c) => {
        if (departmentFilter !== 'all' && c.hosp_plan_department !== departmentFilter) {
          return false;
        }
        if (doctorFilter !== 'all' && c.doctor_emp_id !== doctorFilter) {
          return false;
        }
        return true;
      }),
    [facilityCases, departmentFilter, doctorFilter]
  );

  const filteredEvents = useMemo(() => {
    let evs = events;
    if (facilityFilter !== 'all') {
      evs = evs.filter((e) => e.facility_id === facilityFilter);
    }
    if (departmentFilter === 'all' && doctorFilter === 'all') return evs;
    const ids = new Set(filteredCases.map((c) => c.ehr_case_id));
    return evs.filter((e) => e.ehr_case_id && ids.has(e.ehr_case_id));
  }, [events, filteredCases, facilityFilter, departmentFilter, doctorFilter]);

  const funnelStats = useMemo(
    () => computeFunnelStats(filteredCases, filteredEvents),
    [filteredCases, filteredEvents]
  );

  const { dates: capacityDates, cells: capacityCells } = useMemo(
    () => computeCapacityMatrix(filteredCases, simNowIso, 10, departmentFilter, doctorFilter),
    [filteredCases, simNowIso, departmentFilter, doctorFilter]
  );

  const metrics = useMemo(
    () => computeLogMetricsSummary(filteredCases, filteredEvents, capacityCells),
    [filteredCases, filteredEvents, capacityCells]
  );

  const injectLiveEvent = useCallback(() => {
    const nextIso = advanceSimClock(simNowIso, 12);
    const targetFacility = facilityFilter === 'all' ? undefined : facilityFilter;
    const produced = generateNextLiveEvent(facilityCases, scenario, nextIso, seq, targetFacility);
    setSimNowIso(nextIso);
    setSeq((s) => s + 1);
    setEvents((prev) => [...prev, produced.event]);
    if (produced.newPatientName) {
      setPatientNames((prev) => ({
        ...prev,
        [produced.newPatientName!.emiasId]: produced.newPatientName!.name,
      }));
    }
    if (produced.newChecklist) {
      setChecklists((prev) => ({
        ...prev,
        [produced.newChecklist!.caseId]: produced.newChecklist!.checklist,
      }));
    }
  }, [facilityCases, facilityFilter, scenario, simNowIso, seq]);

  const injectLiveEventRef = useRef(injectLiveEvent);
  injectLiveEventRef.current = injectLiveEvent;

  // Live timer effect (stable interval across event ticks)
  useEffect(() => {
    if (speed === 0) return;
    const intervalMs = speed === 1 ? 3200 : speed === 2 ? 1600 : 750;
    const id = setInterval(() => {
      injectLiveEventRef.current();
    }, intervalMs);
    return () => clearInterval(id);
  }, [speed]);

  const updateChecklistStatus = useCallback(
    (caseId: string, itemId: string, status: CheckItemStatus) => {
      const today = simNowIso.slice(0, 10);
      const sourceList =
        checklists[caseId] ??
        cases.find((c) => c.ehr_case_id === caseId)?.checklist ??
        [];
      if (sourceList.length === 0) return;

      const updated = sourceList.map((item) => {
        if (item.id !== itemId) return item;
        if (status === 'done') {
          return {
            ...item,
            status,
            completedAt: today,
            expiresAt: addDaysIso(today, item.validityDays),
          };
        }
        if (status === 'expired') {
          return {
            ...item,
            status,
            completedAt: addDaysIso(today, -(item.validityDays + 2)),
            expiresAt: addDaysIso(today, -2),
          };
        }
        return {
          ...item,
          status,
          completedAt: null,
          expiresAt: null,
        };
      });

      const allDone = updated.every(
        (i) => i.status === 'done' && (!i.expiresAt || i.expiresAt >= today)
      );

      setChecklists((prev) => ({ ...prev, [caseId]: updated }));
      setClinicalOverrides((ov) => {
        const cur = ov[caseId];
        if (!cur) return ov;
        if (cur.status === 'preparing' && allDone) {
          return {
            ...ov,
            [caseId]: { ...cur, status: 'ready_confirmed', updatedAt: simNowIso },
          };
        }
        if (cur.status === 'ready_confirmed' && !allDone) {
          return {
            ...ov,
            [caseId]: { ...cur, status: 'preparing', updatedAt: simNowIso },
          };
        }
        return ov;
      });
    },
    [checklists, cases, simNowIso]
  );

  const markAllChecklistReady = useCallback(
    (caseId: string) => {
      const today = simNowIso.slice(0, 10);
      const sourceList =
        checklists[caseId] ??
        cases.find((c) => c.ehr_case_id === caseId)?.checklist ??
        [];
      if (sourceList.length === 0) return;

      const updated = sourceList.map((item) => ({
        ...item,
        status: 'done' as CheckItemStatus,
        completedAt: today,
        expiresAt: addDaysIso(today, item.validityDays),
      }));

      setChecklists((prev) => ({ ...prev, [caseId]: updated }));
      setClinicalOverrides((ov) => {
        const cur = ov[caseId];
        if (!cur || cur.status !== 'preparing') return ov;
        return {
          ...ov,
          [caseId]: { ...cur, status: 'ready_confirmed', updatedAt: simNowIso },
        };
      });
      showToast('Все пункты подготовки отмечены выполненными');
    },
    [checklists, cases, simNowIso, showToast]
  );

  const applyClinicalDecision = useCallback(
    (caseId: string, input: ClinicalDecisionInput) => {
      const target = cases.find((c) => c.ehr_case_id === caseId);
      if (!target) return;
      const lastEv = target.events[target.events.length - 1];
      const nextIso = advanceSimClock(simNowIso, 2);
      setSimNowIso(nextIso);

      let nextStatus: ClinicalOrganizerStatus = target.clinicalStatus;
      let eventType: LogEventType = 'Внесены изменения';
      let hospPlanDt = lastEv.hosp_plan_dt;
      let leavePlanDt = lastEv.leave_plan_dt;
      let desc = input.reason ?? '';
      const stay = target.plannedStayDays ?? 4;

      if (input.action === 'approve_and_schedule') {
        const d = (input.targetDate ?? addDaysIso(simNowIso, 4)).slice(0, 10);
        hospPlanDt = `${d}T08:30:00+03:00`;
        leavePlanDt = `${addDaysIso(d, stay)}T12:00:00+03:00`;
        eventType =
          target.latestEvent === 'Добавлен в ЛОГ' ||
          target.latestEvent === 'Удаление плановой даты' ||
          target.latestEvent === 'Отмена запланированной госпитализации' ||
          target.latestEvent === 'Удален из ЛОГ'
            ? 'Запланирован в ЛОГ'
            : 'Внесены изменения';
        const nextReadiness = evaluateCaseReadiness(
          eventType,
          hospPlanDt,
          target.checklist,
          nextIso
        );
        nextStatus =
          nextReadiness.level === 'ready' ? 'ready_confirmed' : 'preparing';
        desc = desc || `Назначена операция на ${d}`;
      } else if (input.action === 'hold_stabilization') {
        nextStatus = 'needs_stabilization';
        if (hospPlanDt) {
          eventType = 'Удаление плановой даты';
          hospPlanDt = null;
          leavePlanDt = null;
        } else {
          eventType = 'Внесены изменения';
        }
        desc = desc || 'Переведен в лист ожидания';
      } else if (input.action === 'mark_confirmed') {
        nextStatus = 'ready_confirmed';
        eventType = 'Внесены изменения';
        desc = desc || 'Явка на госпитализацию подтверждена';
      } else if (input.action === 'mark_missing') {
        nextStatus = 'missing_contact';
        // Preserve hospPlanDt on Отмена запланированной госпитализации so <48h late cancellation metrics stay accurate
        if (input.freeOrSlot && hospPlanDt) {
          eventType = 'Отмена запланированной госпитализации';
        } else {
          eventType = 'Внесены изменения';
        }
        desc = desc || 'Пациент не отвечает на звонки';
      } else if (input.action === 'mark_declined') {
        nextStatus = 'declined_other';
        eventType = hospPlanDt ? 'Отмена запланированной госпитализации' : 'Удален из ЛОГ';
        desc = desc || 'Отказ или госпитализация в другую клинику';
      } else if (input.action === 'send_to_po') {
        nextStatus = 'admitted';
        eventType = 'Создано обращение в ПО';
        if (!hospPlanDt) {
          const todayOnly = simNowIso.slice(0, 10);
          hospPlanDt = `${todayOnly}T08:30:00+03:00`;
          leavePlanDt = `${addDaysIso(todayOnly, stay)}T12:00:00+03:00`;
        }
        desc = desc || 'Пациент подготовлен и передан в приемное отделение';
      }

      setClinicalOverrides((prev) => ({
        ...prev,
        [caseId]: { status: nextStatus, reason: desc, updatedAt: nextIso },
      }));

      const newEv: LogEvent = {
        ...lastEv,
        event: eventType,
        event_date: nextIso,
        row_ts: nextIso,
        hosp_plan_dt: hospPlanDt,
        leave_plan_dt: leavePlanDt,
        emp_id_changed: target.doctor_emp_id ?? 'EMP_4012',
        description: desc,
      };

      setEvents((prev) => [...prev, newEv]);
      showToast(`${target.patientName}: ${desc}`);
    },
    [cases, simNowIso, showToast]
  );

  const swapSlotWithReserve = useCallback(
    (riskyCaseId: string, reserveCaseId: string, targetDate: string) => {
      const risky = cases.find((c) => c.ehr_case_id === riskyCaseId);
      const reserve = cases.find((c) => c.ehr_case_id === reserveCaseId);
      if (!risky || !reserve) return;

      const nextIso = advanceSimClock(simNowIso, 3);
      setSimNowIso(nextIso);

      const riskyLast = risky.events[risky.events.length - 1];
      const reserveLast = reserve.events[reserve.events.length - 1];

      const shiftedDate = nextWeekdayIso(targetDate, 5);
      const riskyNewPlan = `${shiftedDate}T08:30:00+03:00`;
      const riskyNewLeave = `${addDaysIso(shiftedDate, risky.plannedStayDays ?? 4)}T12:00:00+03:00`;

      const reserveNewPlan = `${targetDate}T08:30:00+03:00`;
      const reserveNewLeave = `${addDaysIso(targetDate, reserve.plannedStayDays ?? 4)}T12:00:00+03:00`;

      const evRisky: LogEvent = {
        ...riskyLast,
        event: 'Внесены изменения',
        event_date: nextIso,
        row_ts: nextIso,
        hosp_plan_dt: riskyNewPlan,
        leave_plan_dt: riskyNewLeave,
        emp_id_changed: 'KDO_ADMIN_04',
        description: 'Дата перенесена для завершения обследований. Место освобождено.',
      };

      const evReserve: LogEvent = {
        ...reserveLast,
        event: 'Запланирован в ЛОГ',
        event_date: nextIso,
        row_ts: nextIso,
        hosp_plan_dt: reserveNewPlan,
        leave_plan_dt: reserveNewLeave,
        emp_id_changed: 'KDO_ADMIN_04',
        description: `Замена на ${targetDate} из резерва`,
      };

      setEvents((prev) => [...prev, evRisky, evReserve]);
      setClinicalOverrides((prev) => ({
        ...prev,
        [riskyCaseId]: {
          status: 'preparing',
          reason: 'Дата перенесена для завершения обследований',
          updatedAt: nextIso,
        },
        [reserveCaseId]: {
          status:
            reserve.readiness.completedCount === reserve.readiness.totalCount
              ? 'ready_confirmed'
              : 'preparing',
          reason: `Замена на ${targetDate} из резерва`,
          updatedAt: nextIso,
        },
      }));
      showToast(
        `Дата ${targetDate} передана пациенту ${reserve.patientName}. ${risky.patientName} перенесен на ${shiftedDate}.`
      );
    },
    [cases, simNowIso, showToast]
  );

  const resetSimulation = useCallback(() => {
    setSpeed(0);
    const fresh = generateSyntheticDataset(20261208);
    setEvents(fresh.events);
    setChecklists(fresh.checklists);
    setPatientNames(fresh.patientNames);
    setClinicalOverrides({});
    setSimNowIso(SIMULATION_ANCHOR_ISO);
    setSeq(1);
    setSelectedCaseId(null);
    showToast('Данные сброшены к начальному состоянию');
  }, [showToast]);

  const exportEventsCsv = useCallback(() => {
    const headers = LOG_FIELD_CATALOG.map((f) => f.name);
    const rows = [headers.join(';')];
    for (const ev of filteredEvents) {
      const cells = headers.map((h) => {
        const raw = ev[h as keyof LogEvent];
        const str = raw === null || raw === undefined ? '' : String(raw);
        return `"${str.replace(/"/g, '""')}"`;
      });
      rows.push(cells.join(';'));
    }
    const content = '\uFEFF' + rows.join('\r\n');
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `KDO_LOG_events_${simNowIso.slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 500);
    showToast(`Выгружено ${filteredEvents.length} строк в CSV`);
  }, [filteredEvents, simNowIso, showToast]);

  const exportSnapshotJson = useCallback(() => {
    const payload = {
      exportedAt: simNowIso,
      events,
      checklists,
      patientNames,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `KDO_LOG_snapshot_${simNowIso.slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 500);
    showToast('Данные сохранены в JSON');
  }, [events, checklists, patientNames, simNowIso, showToast]);

  const importSnapshotJson = useCallback(
    (raw: string): { ok: boolean; error?: string } => {
      try {
        const parsed = JSON.parse(raw);
        const importedRaw: unknown[] = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.events)
          ? parsed.events
          : [];
        if (importedRaw.length === 0) {
          return { ok: false, error: 'Не найден массив событий (events)' };
        }
        const allowedEvents = new Set<string>(ALL_LOG_EVENTS);
        const invalidRow = importedRaw.find((row) => {
          if (!isValidObj(row)) return true;
          return (
            typeof row.event !== 'string' ||
            !allowedEvents.has(row.event) ||
            typeof row.event_date !== 'string' ||
            Number.isNaN(Date.parse(row.event_date)) ||
            typeof row.facility_id !== 'number'
          );
        });
        if (invalidRow) {
          return {
            ok: false,
            error: 'Файл не соответствует структуре ЛОГ (facility_id, event, event_date)',
          };
        }

        const importedEvents = (importedRaw as LogEvent[]).map((ev) => ({
          ...ev,
          row_ts: ev.row_ts || ev.event_date,
        }));

        let latestEventDate = SIMULATION_ANCHOR_ISO;
        for (const ev of importedEvents) {
          if (ev.event_date > latestEventDate) latestEventDate = ev.event_date;
        }
        const nextSimNow =
          typeof parsed?.exportedAt === 'string' && !Number.isNaN(Date.parse(parsed.exportedAt))
            ? parsed.exportedAt
            : latestEventDate;

        setSpeed(0);
        setEvents(importedEvents);
        setClinicalOverrides({});
        setChecklists(
          isValidObj(parsed?.checklists)
            ? (parsed.checklists as Record<string, PreOpCheckItem[]>)
            : {}
        );
        setPatientNames(
          isValidObj(parsed?.patientNames)
            ? (parsed.patientNames as Record<number, string>)
            : {}
        );
        setSimNowIso(nextSimNow);
        setSeq(importedEvents.length + 1);
        setDepartmentFilterRaw('all');
        setDoctorFilter('all');
        setSelectedCaseId(null);
        showToast(`Загружено ${importedEvents.length} событий`);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Некорректный формат JSON' };
      }
    },
    [showToast]
  );

  return (
    <LogDashboardContext.Provider
      value={{
        mode,
        setMode,
        executiveTab,
        setExecutiveTab,
        theme,
        toggleTheme,
        scenario,
        setScenario,
        speed,
        setSpeed,
        simNowIso,
        events,
        filteredEvents,
        cases,
        facilityCases,
        filteredCases,
        funnelStats,
        capacityDates,
        capacityCells,
        metrics,
        departmentFilter,
        setDepartmentFilter,
        doctorFilter,
        setDoctorFilter,
        facilityFilter,
        setFacilityFilter,
        periodPreset,
        setPeriodPreset,
        customDateRange,
        setCustomDateRange,
        timeGranularity,
        setTimeGranularity,
        selectedCaseId,
        setSelectedCaseId,
        toastMessage,
        clearToast,
        updateChecklistStatus,
        markAllChecklistReady,
        applyClinicalDecision,
        swapSlotWithReserve,
        injectLiveEvent,
        resetSimulation,
        exportEventsCsv,
        exportSnapshotJson,
        importSnapshotJson,
      }}
    >
      {children}
    </LogDashboardContext.Provider>
  );
};

export function useLogDashboard(): LogDashboardContextValue {
  const ctx = useContext(LogDashboardContext);
  if (!ctx) throw new Error('useLogDashboard must be used within LogDashboardProvider');
  return ctx;
}
