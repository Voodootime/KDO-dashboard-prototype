import {
  ALL_LOG_EVENTS,
  DEPARTMENTS,
  DIAGNOSES_BY_DEPT,
  DOCTORS,
  EVENT_MEANINGS,
  FACILITIES,
  LOG_FIELD_CATALOG,
  PAY_TYPES,
  REFER_ORGS,
} from '../data/referenceData';
import {
  addDaysIso,
  buildDefaultChecklist,
  daysBetween,
  evaluateCaseReadiness,
} from './readinessEngine';
import {
  ClinicalDecisionMeta,
  ClinicalOrganizerStatus,
  DailyCapacityCell,
  DateRange,
  DynamicsAnalysisResult,
  DynamicsBucketPoint,
  DynamicsMetricDelta,
  DynamicsScopeComparisonRow,
  ExecutivePatternsAnalysis,
  FunnelStageStats,
  IntegrityCluster,
  LogEvent,
  LogMetricsSummary,
  MonthlySeasonalityPoint,
  OrRiskReservePair,
  PatientCase,
  PatientLinkChain,
  PeriodPreset,
  PreOpCheckItem,
  RouteClinicNode,
  RouteDepartmentNode,
  RouteLinkFlow,
  TimeGranularity,
  WeekdayPatternPoint,
} from '../types/log';

const DIAG_LOOKUP = new Map<string, { name: string; avgStay: number; orRequired: boolean }>();
for (const list of Object.values(DIAGNOSES_BY_DEPT)) {
  for (const d of list) {
    DIAG_LOOKUP.set(d.code, { name: d.name, avgStay: d.avgStay, orRequired: d.orRequired });
  }
}

const DOCTOR_LOOKUP = new Map(DOCTORS.map((d) => [d.id, `${d.name} (${d.spec})`]));
const REFER_LOOKUP = new Map(REFER_ORGS.map((r) => [r.id, r.name]));
const PAY_TARIFF_LOOKUP = new Map(PAY_TYPES.map((p) => [p.type, p.avgTariffDayRub]));

function hashString(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

function overlapDays(startA: string, endA: string, startB: string, endB: string): number {
  const s = startA > startB ? startA : startB;
  const e = endA < endB ? endA : endB;
  if (s >= e) return 0;
  return Math.max(0, daysBetween(s, e));
}

function calculateAge(birth: string | null, refDate: string): number | null {
  if (!birth || !refDate || birth.length < 10 || refDate.length < 10) return null;
  const by = Number(birth.slice(0, 4));
  const bm = Number(birth.slice(5, 7));
  const bd = Number(birth.slice(8, 10));
  const ry = Number(refDate.slice(0, 4));
  const rm = Number(refDate.slice(5, 7));
  const rd = Number(refDate.slice(8, 10));
  if ([by, bm, bd, ry, rm, rd].some((n) => Number.isNaN(n))) return null;
  let age = ry - by;
  if (rm < bm || (rm === bm && rd < bd)) age -= 1;
  return Math.max(0, age);
}

function inferClinicalStatus(
  latest: LogEvent,
  readinessLevel: string,
  override?: ClinicalDecisionMeta
): { status: ClinicalOrganizerStatus; reason: string | null } {
  if (
    override &&
    (!override.updatedAt || override.updatedAt >= latest.event_date)
  ) {
    return { status: override.status, reason: override.reason ?? null };
  }
  if (latest.event === 'Создано обращение в ПО') {
    return { status: 'admitted', reason: latest.description };
  }
  if (
    latest.event === 'Отмена запланированной госпитализации' ||
    latest.event === 'Удален из ЛОГ' ||
    latest.event === 'Вернулся в ПО'
  ) {
    const desc = (latest.description ?? '').toLowerCase();
    if (desc.includes('неявк') || desc.includes('связ')) {
      return { status: 'missing_contact', reason: latest.description };
    }
    return { status: 'declined_other', reason: latest.description };
  }
  if (latest.event === 'Удаление плановой даты') {
    return { status: 'needs_stabilization', reason: latest.description };
  }
  if (latest.event === 'Добавлен в ЛОГ') {
    return { status: 'new_intake', reason: latest.description };
  }
  if (readinessLevel === 'ready') {
    return { status: 'ready_confirmed', reason: latest.description };
  }
  return { status: 'preparing', reason: latest.description };
}

export function buildCasesFromEvents(
  events: LogEvent[],
  checklists: Record<string, PreOpCheckItem[]>,
  patientNames: Record<number, string>,
  simNowIso: string,
  clinicalOverrides: Record<string, ClinicalDecisionMeta> = {}
): PatientCase[] {
  const grouped = new Map<string, LogEvent[]>();

  for (const ev of events) {
    if (!ev.ehr_case_id) continue;
    const arr = grouped.get(ev.ehr_case_id);
    if (arr) arr.push(ev);
    else grouped.set(ev.ehr_case_id, [ev]);
  }

  const result: PatientCase[] = [];

  const slotCounters = new Map<string, number>();

  for (const [caseId, caseEvents] of grouped.entries()) {
    const sorted = [...caseEvents].sort((a, b) => {
      const cmp = a.event_date.localeCompare(b.event_date);
      return cmp !== 0 ? cmp : a.row_ts.localeCompare(b.row_ts);
    });
    const first = sorted[0];
    const latest = sorted[sorted.length - 1];

    const emiasId = latest.emias_id ?? first.emias_id ?? null;
    const patientName =
      (emiasId ? patientNames[emiasId] : undefined) ||
      (emiasId ? `Пациент #${emiasId}` : `Случай ${caseId.slice(0, 8)}`);

    const diagCode = latest.hosp_plan_diag ?? first.hosp_plan_diag ?? null;
    const diagMeta = diagCode ? DIAG_LOOKUP.get(diagCode) : undefined;
    const plannedStayDays =
      latest.hosp_plan_dt && latest.leave_plan_dt
        ? Math.max(1, daysBetween(latest.hosp_plan_dt, latest.leave_plan_dt))
        : diagMeta?.avgStay ?? 4;

    const rescheduleCount = sorted.filter((e) => e.event === 'Внесены изменения').length;

    let isLateCancellation = false;
    let lateCancellationDate: string | null = null;
    if (latest.event !== 'Создано обращение в ПО') {
      for (let ei = sorted.length - 1; ei >= 0; ei--) {
        const ev = sorted[ei];
        if (
          (ev.event === 'Отмена запланированной госпитализации' ||
            ev.event === 'Вернулся в ПО') &&
          ev.hosp_plan_dt
        ) {
          const diff = daysBetween(ev.event_date, ev.hosp_plan_dt);
          if (diff <= 2) {
            isLateCancellation = true;
            lateCancellationDate = ev.event_date;
          }
          break;
        }
      }
    }

    const deptName = latest.hosp_plan_department ?? first.hosp_plan_department;
    const checklist =
      checklists[caseId] ??
      buildDefaultChecklist(
        latest.hosp_plan_bed_profile ?? first.hosp_plan_bed_profile ?? null,
        hashString(caseId),
        'on_track',
        simNowIso
      );

    const readiness = evaluateCaseReadiness(
      latest.event,
      latest.hosp_plan_dt,
      checklist,
      simNowIso
    );

    const { status: clinicalStatus, reason: clinicalReason } = inferClinicalStatus(
      latest,
      readiness.level,
      clinicalOverrides[caseId]
    );

    const orRequired = diagMeta?.orRequired ?? true;
    let orSlotCode: string | null = null;
    if (
      orRequired &&
      latest.hosp_plan_dt &&
      readiness.level !== 'cancelled' &&
      readiness.level !== 'unscheduled'
    ) {
      const slotKey = `${deptName ?? 'dept'}__${latest.hosp_plan_dt.slice(0, 10)}`;
      const curNum = (slotCounters.get(slotKey) ?? 0) + 1;
      slotCounters.set(slotKey, curNum);
      orSlotCode = `ОП-${curNum}`;
    }

    result.push({
      ehr_case_id: caseId,
      emias_id: emiasId,
      patientName,
      birth: latest.birth ?? first.birth,
      age: calculateAge(latest.birth ?? first.birth, simNowIso),
      sex: latest.sex ?? first.sex,
      erz_number: latest.erz_number ?? first.erz_number,
      facility_id: latest.facility_id,
      latestEvent: latest.event,
      latestEventDate: latest.event_date,
      createdAt: first.event_date,
      hosp_plan_dt: latest.hosp_plan_dt,
      leave_plan_dt: latest.leave_plan_dt,
      plannedStayDays,
      hosp_plan_department: latest.hosp_plan_department ?? first.hosp_plan_department,
      hosp_plan_bed_profile: latest.hosp_plan_bed_profile ?? first.hosp_plan_bed_profile,
      hosp_plan_diag: diagCode,
      diagName: diagMeta?.name ?? 'Плановое стационарное лечение',
      ward_name: latest.ward_name,
      doctor_emp_id: latest.doctor_emp_id ?? first.doctor_emp_id,
      doctorName:
        (latest.doctor_emp_id && DOCTOR_LOOKUP.get(latest.doctor_emp_id)) ||
        latest.doctor_emp_id ||
        'Не назначен',
      refer_company_med_id: latest.refer_company_med_id ?? first.refer_company_med_id,
      referOrgName:
        (latest.refer_company_med_id && REFER_LOOKUP.get(latest.refer_company_med_id)) ||
        latest.refer_company_med_id ||
        'Самообращение',
      refer_vrach_spec_name: latest.refer_vrach_spec_name,
      refer_cause: latest.refer_cause,
      is_first_hosp: latest.is_first_hosp ?? first.is_first_hosp,
      queue_num: latest.queue_num ?? first.queue_num,
      pay_type: latest.pay_type ?? first.pay_type,
      pay_comment_name: latest.pay_comment_name ?? first.pay_comment_name,
      vmp: latest.vmp ?? first.vmp,
      vmp_group_name: latest.vmp_group_name ?? first.vmp_group_name,
      vmp_num: latest.vmp_num ?? first.vmp_num,
      vmp_ticket_dt: latest.vmp_ticket_dt ?? first.vmp_ticket_dt,
      events: sorted,
      rescheduleCount,
      isLateCancellation,
      lateCancellationDate,
      checklist,
      readiness,
      clinicalStatus,
      clinicalReason,
      orRequired,
      orSlotCode,
    });
  }

  return result;
}

export function computeFunnelStats(
  cases: PatientCase[],
  events: LogEvent[]
): FunnelStageStats[] {
  const total = Math.max(1, cases.length);

  return ALL_LOG_EVENTS.map((evType) => {
    const matchingCases = cases.filter((c) => c.events.some((e) => e.event === evType));
    const eventCount = events.filter((e) => e.event === evType).length;
    const isTerminalNegative =
      evType === 'Отмена запланированной госпитализации' ||
      evType === 'Вернулся в ПО' ||
      evType === 'Удаление плановой даты' ||
      evType === 'Удален из ЛОГ';

    return {
      event: evType,
      label: evType,
      description: EVENT_MEANINGS[evType],
      caseCount: matchingCases.length,
      eventCount,
      sharePct: Math.round((matchingCases.length / total) * 100),
      isTerminalNegative,
      isPositiveOutcome: evType === 'Создано обращение в ПО',
    };
  });
}

export function computeCapacityMatrix(
  cases: PatientCase[],
  simNowIso: string,
  daysCount = 10,
  departmentFilter = 'all',
  doctorFilter = 'all'
): { dates: string[]; cells: DailyCapacityCell[] } {
  const today = simNowIso.slice(0, 10);
  const dates: string[] = [];
  for (let i = 0; i < daysCount; i++) {
    dates.push(addDaysIso(today, i));
  }

  const doctorDept =
    doctorFilter !== 'all'
      ? DOCTORS.find((d) => d.id === doctorFilter)?.department ?? null
      : null;

  const activeDepts =
    departmentFilter !== 'all'
      ? DEPARTMENTS.filter((d) => d.department === departmentFilter)
      : doctorDept
      ? DEPARTMENTS.filter((d) => d.department === doctorDept)
      : DEPARTMENTS;

  const scheduledActive = cases.filter(
    (c) =>
      c.hosp_plan_dt &&
      (doctorFilter === 'all' || c.doctor_emp_id === doctorFilter) &&
      (c.latestEvent === 'Запланирован в ЛОГ' ||
        c.latestEvent === 'Внесены изменения' ||
        c.latestEvent === 'Создано обращение в ПО')
  );

  const cells: DailyCapacityCell[] = [];

  for (const dept of activeDepts) {
    for (const date of dates) {
      const dayCases = scheduledActive.filter(
        (c) =>
          c.hosp_plan_department === dept.department &&
          c.hosp_plan_dt?.slice(0, 10) === date
      );

      // Beds occupied by multi-day stays arriving on or before date
      const bedsPlanned = scheduledActive.filter((c) => {
        if (c.hosp_plan_department !== dept.department) return false;
        if (!c.hosp_plan_dt) return false;
        const start = c.hosp_plan_dt.slice(0, 10);
        const end = c.leave_plan_dt
          ? c.leave_plan_dt.slice(0, 10)
          : addDaysIso(start, c.plannedStayDays ?? 3);
        return start <= date && date < end;
      }).length;

      const orSlotsReady = dayCases.filter(
        (c) =>
          c.readiness.level === 'ready' ||
          c.readiness.level === 'on_track' ||
          c.readiness.level === 'admitted'
      ).length;
      const orSlotsAtRisk = dayCases.filter((c) => c.readiness.level === 'at_risk').length;
      const orSlotsCritical = dayCases.filter((c) => c.readiness.level === 'critical').length;
      const freeOrSlots = Math.max(0, dept.dailyOrSlotsTotal - dayCases.length);

      cells.push({
        date,
        department: dept.department,
        bedProfile: dept.bedProfile,
        orBlockName: dept.orBlockName,
        bedsTotal: dept.dailyBedsTotal,
        bedsPlanned,
        orSlotsTotal: dept.dailyOrSlotsTotal,
        orSlotsReady,
        orSlotsAtRisk,
        orSlotsCritical,
        freeOrSlots,
        cases: dayCases,
      });
    }
  }

  return { dates, cells };
}

export function computeLogMetricsSummary(
  cases: PatientCase[],
  events: LogEvent[],
  capacityCells: DailyCapacityCell[]
): LogMetricsSummary {
  const totalCases = cases.length;
  const activeCases = cases.filter(
    (c) => c.readiness.level !== 'cancelled' && c.readiness.level !== 'admitted'
  );
  const scheduledCases = cases.filter(
    (c) =>
      c.latestEvent === 'Запланирован в ЛОГ' || c.latestEvent === 'Внесены изменения'
  );
  const admittedCases = cases.filter((c) => c.latestEvent === 'Создано обращение в ПО');
  const cancelledCases = cases.filter((c) => c.readiness.level === 'cancelled');

  const readyCount = scheduledCases.filter((c) => c.readiness.level === 'ready').length;
  const atRiskCount = scheduledCases.filter((c) => c.readiness.level === 'at_risk').length;
  const criticalCount = scheduledCases.filter((c) => c.readiness.level === 'critical').length;
  const unscheduledCount = activeCases.filter((c) => c.readiness.level === 'unscheduled').length;

  // Metric 57 & 56: Late cancellations (<48h) & wasted bed-days
  const lateCancelList = cases.filter((c) => c.isLateCancellation);
  const lateCancellations48h = lateCancelList.length;
  const wastedBedDays = lateCancelList.reduce(
    (acc, c) => acc + (c.plannedStayDays ?? 3),
    0
  );
  const estimatedFinancialLossRub = lateCancelList.reduce((acc, c) => {
    const tariff = (c.pay_type ? PAY_TARIFF_LOOKUP.get(c.pay_type) : undefined) ?? 18500;
    return acc + tariff * (c.plannedStayDays ?? 3);
  }, 0);

  // Metric 59: VMP quota fulfillment
  const vmpCases = cases.filter((c) => c.vmp === 'Да');
  const vmpScheduledOrAdmitted = vmpCases.filter(
    (c) =>
      c.latestEvent === 'Создано обращение в ПО' ||
      c.latestEvent === 'Запланирован в ЛОГ' ||
      c.latestEvent === 'Внесены изменения'
  );
  const vmpQuotaFulfillmentPct =
    vmpCases.length > 0
      ? Math.round((vmpScheduledOrAdmitted.length / vmpCases.length) * 100)
      : 0;

  // Retro-edits (row_ts date > event_date date)
  const retroCount = events.filter(
    (e) => e.row_ts.slice(0, 10) > e.event_date.slice(0, 10)
  ).length;
  const retroEditSharePct =
    events.length > 0 ? Math.round((retroCount / events.length) * 1000) / 10 : 0;

  // Nullable coverage across events
  let filledCells = 0;
  let totalCells = events.length * LOG_FIELD_CATALOG.length;
  for (const ev of events) {
    for (const field of LOG_FIELD_CATALOG) {
      const val = ev[field.name as keyof LogEvent];
      if (val !== null && val !== undefined && val !== '') filledCells += 1;
    }
  }
  const nullableFieldCoveragePct =
    totalCells > 0 ? Math.round((filledCells / totalCells) * 1000) / 10 : 0;

  const conversionToAdmissionPct =
    totalCases > 0 ? Math.round((admittedCases.length / totalCases) * 100) : 0;

  const totalOrSlots = capacityCells.reduce((s, c) => s + c.orSlotsTotal, 0);
  const usedOrSlots = capacityCells.reduce(
    (s, c) => s + c.orSlotsReady + c.orSlotsAtRisk + c.orSlotsCritical,
    0
  );
  const riskyOrSlots = capacityCells.reduce(
    (s, c) => s + c.orSlotsAtRisk + c.orSlotsCritical,
    0
  );

  const orUtilizationPct =
    totalOrSlots > 0 ? Math.round((usedOrSlots / totalOrSlots) * 100) : 0;
  const orRiskSharePct =
    usedOrSlots > 0 ? Math.round((riskyOrSlots / usedOrSlots) * 100) : 0;

  return {
    totalCases,
    activeQueueCases: activeCases.length,
    scheduledCases: scheduledCases.length,
    admittedCases: admittedCases.length,
    cancelledCases: cancelledCases.length,
    readyCount,
    atRiskCount,
    criticalCount,
    unscheduledCount,
    lateCancellations48h,
    wastedBedDays,
    estimatedFinancialLossRub,
    vmpQuotaFulfillmentPct,
    retroEditSharePct,
    nullableFieldCoveragePct,
    conversionToAdmissionPct,
    orUtilizationPct,
    orRiskSharePct,
  };
}

export function findReserveCandidates(
  cases: PatientCase[],
  department: string,
  excludeCaseId?: string,
  facilityId?: number
): PatientCase[] {
  return cases
    .filter(
      (c) =>
        c.ehr_case_id !== excludeCaseId &&
        c.hosp_plan_department === department &&
        (facilityId === undefined || c.facility_id === facilityId) &&
        c.readiness.level === 'unscheduled' &&
        c.clinicalStatus !== 'declined_other' &&
        c.readiness.completedCount >= Math.max(1, c.readiness.totalCount - 3)
    )
    .sort((a, b) => b.readiness.completionPct - a.readiness.completionPct);
}

function quantile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

export interface WaitHistogramData {
  bins: Array<{ label: string; count: number; overNorm: boolean }>;
  total: number;
  median: number;
  p90: number;
  over30Pct: number;
}

export function computeWaitDistribution(cases: PatientCase[]): WaitHistogramData {
  const waits = cases
    .filter((c) => c.hosp_plan_dt !== null)
    .map((c) => Math.max(0, daysBetween(c.createdAt, c.hosp_plan_dt!)))
    .sort((a, b) => a - b);

  const edges = [0, 7, 14, 21, 30, 45, 60, 10000];
  const labels = ['0–7', '8–14', '15–21', '22–30', '31–45', '46–60', '60+'];
  const counts = [0, 0, 0, 0, 0, 0, 0];

  for (const w of waits) {
    for (let b = 0; b < 7; b++) {
      if (w >= edges[b] && w <= edges[b + 1]) {
        counts[b] += 1;
        break;
      }
    }
  }

  const over30 = waits.filter((w) => w > 30).length;
  return {
    bins: labels.map((label, idx) => ({
      label,
      count: counts[idx],
      overNorm: idx >= 4,
    })),
    total: waits.length,
    median: Math.round(quantile(waits, 0.5)),
    p90: Math.round(quantile(waits, 0.9)),
    over30Pct: waits.length > 0 ? Math.round((over30 / waits.length) * 100) : 0,
  };
}

export interface DepartmentComparisonRow {
  department: string;
  bedProfile: string;
  beds: number;
  orSlots: number;
  activeQueue: number;
  sleepers: number;
  q1: number;
  median: number;
  q3: number;
  p90: number;
  conversionPct: number;
  cancelPct: number;
  load10dPct: number;
}

export function computeDepartmentComparison(
  cases: PatientCase[],
  simNowIso: string
): DepartmentComparisonRow[] {
  const today = simNowIso.slice(0, 10);
  const horizonEnd = addDaysIso(today, 10);

  return DEPARTMENTS.map((dept) => {
    const dl = cases.filter((c) => c.hosp_plan_department === dept.department);
    const activeQueue = dl.filter(
      (c) => c.readiness.level !== 'cancelled' && c.readiness.level !== 'admitted'
    ).length;
    const sleepers = dl.filter((c) => c.readiness.level === 'unscheduled').length;

    const waits = dl
      .filter((c) => c.hosp_plan_dt !== null)
      .map((c) => Math.max(0, daysBetween(c.createdAt, c.hosp_plan_dt!)))
      .sort((a, b) => a - b);

    const admitted = dl.filter((c) => c.latestEvent === 'Создано обращение в ПО').length;
    const cancelled = dl.filter((c) => c.readiness.level === 'cancelled').length;

    const plannedBedDays = dl.reduce((sum, c) => {
      if (!c.hosp_plan_dt || c.readiness.level === 'cancelled') return sum;
      const start = c.hosp_plan_dt.slice(0, 10);
      const end = c.leave_plan_dt
        ? c.leave_plan_dt.slice(0, 10)
        : addDaysIso(start, c.plannedStayDays ?? 4);
      return sum + overlapDays(start, end, today, horizonEnd);
    }, 0);

    const capacityBedDays = Math.max(1, Math.round(dept.dailyBedsTotal * 10 * 0.85));

    return {
      department: dept.department,
      bedProfile: dept.bedProfile,
      beds: dept.dailyBedsTotal,
      orSlots: dept.dailyOrSlotsTotal,
      activeQueue,
      sleepers,
      q1: Math.round(quantile(waits, 0.25)),
      median: Math.round(quantile(waits, 0.5)),
      q3: Math.round(quantile(waits, 0.75)),
      p90: Math.round(quantile(waits, 0.9)),
      conversionPct: dl.length > 0 ? Math.round((admitted / dl.length) * 100) : 0,
      cancelPct: dl.length > 0 ? Math.round((cancelled / dl.length) * 100) : 0,
      load10dPct: Math.round((plannedBedDays / capacityBedDays) * 100),
    };
  });
}

export interface DoctorComparisonRow {
  doctorId: string;
  doctorName: string;
  spec: string;
  department: string;
  totalCases: number;
  newIntake: number;
  preparing: number;
  riskCount: number;
  waitlistCount: number;
  admittedCount: number;
  cancelledCount: number;
  medianWaitDays: number;
  conversionPct: number;
  cancelPct: number;
}

export function computeDoctorComparison(
  cases: PatientCase[],
  departmentFilter = 'all'
): DoctorComparisonRow[] {
  const doctors =
    departmentFilter === 'all'
      ? DOCTORS
      : DOCTORS.filter((d) => d.department === departmentFilter);

  return doctors
    .map((doc) => {
      const dc = cases.filter((c) => c.doctor_emp_id === doc.id);
      const newIntake = dc.filter((c) => c.clinicalStatus === 'new_intake').length;
      const preparingCases = dc.filter(
        (c) =>
          c.clinicalStatus === 'preparing' || c.clinicalStatus === 'ready_confirmed'
      );
      const riskCount = preparingCases.filter(
        (c) => c.readiness.level === 'at_risk' || c.readiness.level === 'critical'
      ).length;
      const waitlistCount = dc.filter(
        (c) => c.clinicalStatus === 'needs_stabilization'
      ).length;
      const admittedCount = dc.filter(
        (c) => c.latestEvent === 'Создано обращение в ПО'
      ).length;
      const cancelledCount = dc.filter(
        (c) => c.readiness.level === 'cancelled'
      ).length;

      const waits = dc
        .filter((c) => c.hosp_plan_dt !== null)
        .map((c) => Math.max(0, daysBetween(c.createdAt, c.hosp_plan_dt!)))
        .sort((a, b) => a - b);

      return {
        doctorId: doc.id,
        doctorName: doc.name,
        spec: doc.spec,
        department: doc.department,
        totalCases: dc.length,
        newIntake,
        preparing: preparingCases.length,
        riskCount,
        waitlistCount,
        admittedCount,
        cancelledCount,
        medianWaitDays: Math.round(quantile(waits, 0.5)),
        conversionPct: dc.length > 0 ? Math.round((admittedCount / dc.length) * 100) : 0,
        cancelPct: dc.length > 0 ? Math.round((cancelledCount / dc.length) * 100) : 0,
      };
    })
    .sort((a, b) => b.totalCases - a.totalCases);
}

export interface PlanAccuracyStats {
  onTimePct: number;
  avgReschedules: string;
  avgDriftDays: number;
  plannedTotal: number;
}

export function computePlanAccuracy(cases: PatientCase[]): PlanAccuracyStats {
  const withPlan = cases.filter((c) =>
    c.events.some((e) => e.event === 'Запланирован в ЛОГ' && e.hosp_plan_dt)
  );
  if (withPlan.length === 0) {
    return { onTimePct: 0, avgReschedules: '0.0', avgDriftDays: 0, plannedTotal: 0 };
  }

  let onTime = 0;
  let totalResched = 0;
  let totalDrift = 0;

  for (const c of withPlan) {
    const firstPlanEv = c.events.find(
      (e) => e.event === 'Запланирован в ЛОГ' && e.hosp_plan_dt
    );
    const firstDt = firstPlanEv?.hosp_plan_dt ?? c.hosp_plan_dt;
    if (firstDt && c.hosp_plan_dt) {
      const drift = Math.abs(daysBetween(firstDt, c.hosp_plan_dt));
      totalDrift += daysBetween(firstDt, c.hosp_plan_dt);
      if (drift <= 1 && c.readiness.level !== 'cancelled') {
        onTime += 1;
      }
    }
    totalResched += c.rescheduleCount;
  }

  return {
    onTimePct: Math.round((onTime / withPlan.length) * 100),
    avgReschedules: (totalResched / withPlan.length).toFixed(1),
    avgDriftDays: Math.round(totalDrift / withPlan.length),
    plannedTotal: withPlan.length,
  };
}

export interface WeeklyBedForecastRow {
  weekStart: string;
  totalBedDays: number;
  capacity85: number;
  byDept: Record<string, { cases: number; bedDays: number }>;
}

export function computeWeeklyBedForecast(
  cases: PatientCase[],
  simNowIso: string,
  departmentFilter: string,
  doctorFilter = 'all'
): WeeklyBedForecastRow[] {
  const today = simNowIso.slice(0, 10);
  const doctorDept =
    doctorFilter !== 'all'
      ? DOCTORS.find((d) => d.id === doctorFilter)?.department ?? null
      : null;

  const depts =
    departmentFilter !== 'all'
      ? DEPARTMENTS.filter((d) => d.department === departmentFilter)
      : doctorDept
      ? DEPARTMENTS.filter((d) => d.department === doctorDept)
      : DEPARTMENTS;

  const totalDailyBeds = depts.reduce((s, d) => s + d.dailyBedsTotal, 0);
  const capacity85 = Math.round(totalDailyBeds * 7 * 0.85);

  const weeks: WeeklyBedForecastRow[] = [];
  for (let w = 0; w < 6; w++) {
    const wStart = addDaysIso(today, w * 7);
    const wEnd = addDaysIso(wStart, 7);
    const byDept: Record<string, { cases: number; bedDays: number }> = {};
    for (const d of depts) {
      byDept[d.department] = { cases: 0, bedDays: 0 };
    }

    let totalBedDays = 0;
    for (const c of cases) {
      if (
        !c.hosp_plan_dt ||
        c.readiness.level === 'cancelled' ||
        (departmentFilter !== 'all' && c.hosp_plan_department !== departmentFilter) ||
        (doctorFilter !== 'all' && c.doctor_emp_id !== doctorFilter)
      ) {
        continue;
      }
      const pDate = c.hosp_plan_dt.slice(0, 10);
      const pEnd = c.leave_plan_dt
        ? c.leave_plan_dt.slice(0, 10)
        : addDaysIso(pDate, c.plannedStayDays ?? 4);
      const bdInWeek = overlapDays(pDate, pEnd, wStart, wEnd);
      if (bdInWeek > 0) {
        const deptName = c.hosp_plan_department ?? '';
        if (byDept[deptName]) {
          if (pDate >= wStart && pDate < wEnd) {
            byDept[deptName].cases += 1;
          }
          byDept[deptName].bedDays += bdInWeek;
        }
        totalBedDays += bdInWeek;
      }
    }

    weeks.push({
      weekStart: wStart,
      totalBedDays,
      capacity85,
      byDept,
    });
  }

  return weeks;
}

export interface SleeperCaseItem {
  caseData: PatientCase;
  waitingDays: number;
}

export function computeSleepers(cases: PatientCase[], simNowIso: string): SleeperCaseItem[] {
  const today = simNowIso.slice(0, 10);
  return cases
    .filter((c) => c.readiness.level === 'unscheduled')
    .map((c) => ({
      caseData: c,
      waitingDays: Math.max(0, daysBetween(c.createdAt, today)),
    }))
    .sort((a, b) => b.waitingDays - a.waitingDays);
}

export interface PayVmpReferralAnalytics {
  payMix: Array<{ type: string; count: number; sharePct: number }>;
  vmpTotal: number;
  vmpCompleted: number;
  vmpMedianTicketDays: number;
  referrals: Array<{
    orgId: string;
    orgName: string;
    total: number;
    admitted: number;
    conversionPct: number;
  }>;
}

export function computePayVmpReferralStats(cases: PatientCase[]): PayVmpReferralAnalytics {
  const total = Math.max(1, cases.length);
  const payCounts = new Map<string, number>();
  for (const p of PAY_TYPES) payCounts.set(p.type, 0);

  for (const c of cases) {
    const pt = c.pay_type ?? 'ОМС';
    payCounts.set(pt, (payCounts.get(pt) ?? 0) + 1);
  }

  const payMix = Array.from(payCounts.entries()).map(([type, count]) => ({
    type,
    count,
    sharePct: Math.round((count / total) * 100),
  }));

  const vmpCases = cases.filter((c) => c.vmp === 'Да');
  const vmpCompleted = vmpCases.filter(
    (c) =>
      c.latestEvent === 'Создано обращение в ПО' ||
      c.latestEvent === 'Запланирован в ЛОГ' ||
      c.latestEvent === 'Внесены изменения'
  ).length;

  const ticketDays = vmpCases
    .filter((c) => c.vmp_ticket_dt && c.hosp_plan_dt)
    .map((c) => Math.max(0, daysBetween(c.vmp_ticket_dt!, c.hosp_plan_dt!)))
    .sort((a, b) => a - b);

  const refMap = new Map<string, { orgName: string; total: number; admitted: number }>();
  for (const c of cases) {
    const id = c.refer_company_med_id ?? 'DIRECT';
    const cur = refMap.get(id) ?? { orgName: c.referOrgName, total: 0, admitted: 0 };
    cur.total += 1;
    if (c.latestEvent === 'Создано обращение в ПО') {
      cur.admitted += 1;
    }
    refMap.set(id, cur);
  }

  const referrals = Array.from(refMap.entries())
    .map(([orgId, v]) => ({
      orgId,
      orgName: v.orgName,
      total: v.total,
      admitted: v.admitted,
      conversionPct: v.total > 0 ? Math.round((v.admitted / v.total) * 100) : 0,
    }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 6);

  return {
    payMix,
    vmpTotal: vmpCases.length,
    vmpCompleted,
    vmpMedianTicketDays: Math.round(quantile(ticketDays, 0.5)),
    referrals,
  };
}

const MONTH_SHORT_RU = [
  'Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн',
  'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек',
];

const MONTH_FULL_RU = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
];

const WEEKDAY_SHORT_RU = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

export function resolvePeriodRange(
  preset: PeriodPreset,
  simNowIso: string,
  customRange?: DateRange
): DateRange {
  const today = simNowIso.slice(0, 10);
  if (preset === 'custom' && customRange) {
    const f = customRange.from <= customRange.to ? customRange.from : customRange.to;
    const t = customRange.from <= customRange.to ? customRange.to : customRange.from;
    return { from: f, to: t };
  }
  const daysBack =
    preset === '30d' ? 29 : preset === '90d' ? 89 : preset === '180d' ? 179 : 364;
  return {
    from: addDaysIso(today, -daysBack),
    to: today,
  };
}

function makeDelta(value: number, prevValue: number): DynamicsMetricDelta {
  return {
    value,
    prevValue,
    deltaAbs: Math.round((value - prevValue) * 10) / 10,
    deltaPct: prevValue > 0 ? Math.round(((value - prevValue) / prevValue) * 100) : null,
  };
}

function getMondayOfWeek(dateStr: string): string {
  const d = new Date(`${dateStr.slice(0, 10)}T12:00:00Z`);
  const wd = (d.getUTCDay() + 6) % 7;
  return addDaysIso(dateStr, -wd);
}

function lastDayOfMonthIso(year: number, monthIdx0: number): string {
  const d = new Date(Date.UTC(year, monthIdx0 + 1, 0, 12, 0, 0));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDayMonthShort(iso: string): string {
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
}

function computeWindowSummary(
  scopedCases: PatientCase[],
  scopedEvents: LogEvent[],
  from: string,
  to: string
) {
  let incoming = 0;
  let admitted = 0;
  let cancelled = 0;
  let reschedules = 0;

  for (const ev of scopedEvents) {
    const d = ev.event_date.slice(0, 10);
    if (d < from || d > to) continue;
    if (ev.event === 'Добавлен в ЛОГ') incoming += 1;
    else if (ev.event === 'Создано обращение в ПО') admitted += 1;
    else if (
      ev.event === 'Отмена запланированной госпитализации' ||
      ev.event === 'Удален из ЛОГ' ||
      ev.event === 'Вернулся в ПО'
    ) {
      cancelled += 1;
    } else if (ev.event === 'Внесены изменения') {
      reschedules += 1;
    }
  }

  const waits = scopedCases
    .filter((c) => {
      const cd = c.createdAt.slice(0, 10);
      return cd >= from && cd <= to && c.hosp_plan_dt !== null;
    })
    .map((c) => Math.max(0, daysBetween(c.createdAt, c.hosp_plan_dt!)))
    .sort((a, b) => a - b);

  const lateList = scopedCases.filter((c) => {
    if (!c.isLateCancellation) return false;
    const ld = (c.lateCancellationDate ?? c.latestEventDate).slice(0, 10);
    return ld >= from && ld <= to;
  });

  const lossRub = lateList.reduce((acc, c) => {
    const tariff = (c.pay_type ? PAY_TARIFF_LOOKUP.get(c.pay_type) : undefined) ?? 18500;
    return acc + tariff * (c.plannedStayDays ?? 3);
  }, 0);

  const conversionPct =
    incoming > 0 ? Math.min(100, Math.round((admitted / incoming) * 100)) : 0;
  const cancelPct =
    incoming > 0 ? Math.min(100, Math.round((cancelled / incoming) * 100)) : 0;
  const medianWaitDays = Math.round(quantile(waits, 0.5));

  return {
    incoming,
    admitted,
    cancelled,
    reschedules,
    conversionPct,
    cancelPct,
    medianWaitDays,
    lateCancellations: lateList.length,
    lossRub,
  };
}

export function computeDynamicsAnalysis(
  allCases: PatientCase[],
  scopedCases: PatientCase[],
  scopedEvents: LogEvent[],
  range: DateRange,
  granularity: TimeGranularity,
  simNowIso: string,
  departmentFilter: string,
  doctorFilter: string,
  overrideBreakdownKind?: 'department' | 'doctor'
): DynamicsAnalysisResult {
  const from = range.from <= range.to ? range.from : range.to;
  const to = range.from <= range.to ? range.to : range.from;
  const periodDays = Math.max(1, daysBetween(from, to) + 1);
  const prevTo = addDaysIso(from, -1);
  const prevFrom = addDaysIso(prevTo, -(periodDays - 1));
  const prevRange: DateRange = { from: prevFrom, to: prevTo };

  let earliestDataDate: string | null = null;
  for (const ev of scopedEvents) {
    const d = ev.event_date.slice(0, 10);
    if (!earliestDataDate || d < earliestDataDate) earliestDataDate = d;
  }

  // 1. Summary KPIs + Period-over-Period deltas
  const curSum = computeWindowSummary(scopedCases, scopedEvents, from, to);
  const prevSum = computeWindowSummary(scopedCases, scopedEvents, prevFrom, prevTo);
  const hasPrevData =
    prevSum.incoming > 0 ||
    prevSum.admitted > 0 ||
    prevSum.cancelled > 0 ||
    (earliestDataDate !== null && prevFrom >= earliestDataDate);

  const summary = {
    incoming: makeDelta(curSum.incoming, prevSum.incoming),
    admitted: makeDelta(curSum.admitted, prevSum.admitted),
    conversionPct: makeDelta(curSum.conversionPct, prevSum.conversionPct),
    cancelPct: makeDelta(curSum.cancelPct, prevSum.cancelPct),
    medianWaitDays: makeDelta(curSum.medianWaitDays, prevSum.medianWaitDays),
    lateCancellations: makeDelta(curSum.lateCancellations, prevSum.lateCancellations),
    lossRub: makeDelta(curSum.lossRub, prevSum.lossRub),
    reschedules: makeDelta(curSum.reschedules, prevSum.reschedules),
  };

  // 2. Time-Series Buckets
  const buckets: Array<{ key: string; label: string; rangeLabel: string; from: string; to: string }> = [];

  if (granularity === 'week') {
    let cursor = getMondayOfWeek(from);
    while (cursor <= to) {
      const weekEnd = addDaysIso(cursor, 6);
      const bFrom = cursor < from ? from : cursor;
      const bTo = weekEnd > to ? to : weekEnd;
      buckets.push({
        key: bFrom,
        label: formatDayMonthShort(bFrom),
        rangeLabel: `${formatDayMonthShort(bFrom)}–${formatDayMonthShort(bTo)}.${bTo.slice(0, 4)}`,
        from: bFrom,
        to: bTo,
      });
      cursor = addDaysIso(cursor, 7);
      if (buckets.length >= 60) break;
    }
  } else {
    let y = Number(from.slice(0, 4));
    let m = Number(from.slice(5, 7)) - 1;
    const endYm = to.slice(0, 7);
    while (true) {
      const ym = `${y}-${String(m + 1).padStart(2, '0')}`;
      if (ym > endYm) break;
      const mStart = `${ym}-01`;
      const mEnd = lastDayOfMonthIso(y, m);
      const bFrom = mStart < from ? from : mStart;
      const bTo = mEnd > to ? to : mEnd;
      buckets.push({
        key: ym,
        label: `${MONTH_SHORT_RU[m]} ${String(y).slice(2)}`,
        rangeLabel: `${MONTH_FULL_RU[m]} ${y}`,
        from: bFrom,
        to: bTo,
      });
      m += 1;
      if (m >= 12) {
        m = 0;
        y += 1;
      }
      if (buckets.length >= 36) break;
    }
  }

  const series: DynamicsBucketPoint[] = buckets.map((b) => {
    let incoming = 0;
    let scheduled = 0;
    let admitted = 0;
    let cancelled = 0;
    let rescheduled = 0;

    for (const ev of scopedEvents) {
      const d = ev.event_date.slice(0, 10);
      if (d < b.from || d > b.to) continue;
      if (ev.event === 'Добавлен в ЛОГ') incoming += 1;
      else if (ev.event === 'Запланирован в ЛОГ') scheduled += 1;
      else if (ev.event === 'Создано обращение в ПО') admitted += 1;
      else if (ev.event === 'Внесены изменения') rescheduled += 1;
      else if (
        ev.event === 'Отмена запланированной госпитализации' ||
        ev.event === 'Удален из ЛОГ' ||
        ev.event === 'Вернулся в ПО'
      ) {
        cancelled += 1;
      }
    }

    const waits = scopedCases
      .filter((c) => {
        const cd = c.createdAt.slice(0, 10);
        return cd >= b.from && cd <= b.to && c.hosp_plan_dt !== null;
      })
      .map((c) => Math.max(0, daysBetween(c.createdAt, c.hosp_plan_dt!)))
      .sort((a, bVal) => a - bVal);

    const lateList = scopedCases.filter((c) => {
      if (!c.isLateCancellation) return false;
      const ld = (c.lateCancellationDate ?? c.latestEventDate).slice(0, 10);
      return ld >= b.from && ld <= b.to;
    });

    const lossRub = lateList.reduce((acc, c) => {
      const tariff = (c.pay_type ? PAY_TARIFF_LOOKUP.get(c.pay_type) : undefined) ?? 18500;
      return acc + tariff * (c.plannedStayDays ?? 3);
    }, 0);

    const over30 = waits.filter((w) => w > 30).length;

    return {
      ...b,
      incoming,
      scheduled,
      admitted,
      cancelled,
      rescheduled,
      lateCancellations: lateList.length,
      lossRub,
      conversionPct:
        incoming > 0 ? Math.min(100, Math.round((admitted / incoming) * 100)) : 0,
      cancelPct:
        incoming > 0 ? Math.min(100, Math.round((cancelled / incoming) * 100)) : 0,
      medianWaitDays: Math.round(quantile(waits, 0.5)),
      over30Pct: waits.length > 0 ? Math.round((over30 / waits.length) * 100) : 0,
    };
  });

  // 3. Rolling 12-Month Seasonality Profile (Jan..Dec) scoped to current Dept/Doctor
  const simToday = simNowIso.slice(0, 10);
  const seasonStart = addDaysIso(simToday, -364);
  const seasonAcc = Array.from({ length: 12 }, (_, idx) => {
    const byDept: Record<string, { incoming: number; admitted: number; cancelled: number }> = {};
    for (const d of DEPARTMENTS) {
      byDept[d.department] = { incoming: 0, admitted: 0, cancelled: 0 };
    }
    return {
      monthIndex: idx,
      incoming: 0,
      admitted: 0,
      cancelled: 0,
      waits: [] as number[],
      byDept,
    };
  });

  for (const ev of scopedEvents) {
    const d = ev.event_date.slice(0, 10);
    if (d < seasonStart || d > simToday) continue;
    const mIdx = Number(d.slice(5, 7)) - 1;
    if (mIdx < 0 || mIdx > 11) continue;
    const cell = seasonAcc[mIdx];
    const deptKey = ev.hosp_plan_department ?? '';
    if (ev.event === 'Добавлен в ЛОГ') {
      cell.incoming += 1;
      if (cell.byDept[deptKey]) cell.byDept[deptKey].incoming += 1;
    } else if (ev.event === 'Создано обращение в ПО') {
      cell.admitted += 1;
      if (cell.byDept[deptKey]) cell.byDept[deptKey].admitted += 1;
    } else if (
      ev.event === 'Отмена запланированной госпитализации' ||
      ev.event === 'Удален из ЛОГ' ||
      ev.event === 'Вернулся в ПО'
    ) {
      cell.cancelled += 1;
      if (cell.byDept[deptKey]) cell.byDept[deptKey].cancelled += 1;
    }
  }

  for (const c of scopedCases) {
    const cd = c.createdAt.slice(0, 10);
    if (cd < seasonStart || cd > simToday || !c.hosp_plan_dt) continue;
    const mIdx = Number(cd.slice(5, 7)) - 1;
    if (mIdx >= 0 && mIdx <= 11) {
      seasonAcc[mIdx].waits.push(Math.max(0, daysBetween(c.createdAt, c.hosp_plan_dt)));
    }
  }

  const totalSeasonIncoming = seasonAcc.reduce((s, m) => s + m.incoming, 0);
  const avgMonthIncoming = totalSeasonIncoming / 12;

  const seasonality: MonthlySeasonalityPoint[] = seasonAcc.map((acc) => {
    const sortedWaits = [...acc.waits].sort((a, b) => a - b);
    const byDeptOut: Record<string, { incoming: number; admitted: number; cancelPct: number }> = {};
    for (const [deptName, v] of Object.entries(acc.byDept)) {
      byDeptOut[deptName] = {
        incoming: v.incoming,
        admitted: v.admitted,
        cancelPct: v.incoming > 0 ? Math.min(100, Math.round((v.cancelled / v.incoming) * 100)) : 0,
      };
    }
    return {
      monthIndex: acc.monthIndex,
      monthShort: MONTH_SHORT_RU[acc.monthIndex],
      monthFull: MONTH_FULL_RU[acc.monthIndex],
      incoming: acc.incoming,
      admitted: acc.admitted,
      cancelled: acc.cancelled,
      conversionPct:
        acc.incoming > 0 ? Math.min(100, Math.round((acc.admitted / acc.incoming) * 100)) : 0,
      cancelPct:
        acc.incoming > 0 ? Math.min(100, Math.round((acc.cancelled / acc.incoming) * 100)) : 0,
      medianWaitDays: Math.round(quantile(sortedWaits, 0.5)),
      seasonalIndexPct:
        avgMonthIncoming > 0 ? Math.round((acc.incoming / avgMonthIncoming) * 100) : 100,
      byDept: byDeptOut,
    };
  });

  const nonZeroMonths = seasonality.filter((m) => m.incoming > 0);
  const peakMonth =
    nonZeroMonths.length > 0
      ? nonZeroMonths.reduce((best, cur) =>
          cur.seasonalIndexPct > best.seasonalIndexPct ? cur : best
        )
      : null;
  const troughMonth =
    nonZeroMonths.length > 0
      ? nonZeroMonths.reduce((best, cur) =>
          cur.seasonalIndexPct < best.seasonalIndexPct ? cur : best
        )
      : null;

  // 4. Day-of-Week Rhythm (Mon..Sun) for selected period
  const weekdays: WeekdayPatternPoint[] = WEEKDAY_SHORT_RU.map((dayShort, dayIndex) => ({
    dayIndex,
    dayShort,
    incoming: 0,
    admitted: 0,
    cancellations: 0,
    reschedules: 0,
  }));

  for (const ev of scopedEvents) {
    const d = ev.event_date.slice(0, 10);
    if (d < from || d > to) continue;
    const dt = new Date(`${d}T12:00:00Z`);
    const wd = (dt.getUTCDay() + 6) % 7;
    const row = weekdays[wd];
    if (!row) continue;
    if (ev.event === 'Добавлен в ЛОГ') row.incoming += 1;
    else if (ev.event === 'Создано обращение в ПО') row.admitted += 1;
    else if (ev.event === 'Внесены изменения') row.reschedules += 1;
    else if (
      ev.event === 'Отмена запланированной госпитализации' ||
      ev.event === 'Удален из ЛОГ' ||
      ev.event === 'Вернулся в ПО'
    ) {
      row.cancellations += 1;
    }
  }

  // 5. Breakdown by Department or Doctor for selected period
  const breakdownKind: 'department' | 'doctor' =
    overrideBreakdownKind ??
    (departmentFilter !== 'all' || doctorFilter !== 'all' ? 'doctor' : 'department');

  let breakdown: DynamicsScopeComparisonRow[];

  if (breakdownKind === 'department') {
    breakdown = DEPARTMENTS.map((dept) => {
      const dc = allCases.filter((c) => c.hosp_plan_department === dept.department);
      const de = dc.flatMap((c) => c.events);
      const cur = computeWindowSummary(dc, de, from, to);
      const prev = computeWindowSummary(dc, de, prevFrom, prevTo);
      return {
        id: dept.department,
        name: dept.department,
        subLabel: dept.bedProfile,
        incoming: cur.incoming,
        prevIncoming: prev.incoming,
        admitted: cur.admitted,
        cancelled: cur.cancelled,
        conversionPct: cur.conversionPct,
        prevConversionPct: prev.conversionPct,
        cancelPct: cur.cancelPct,
        medianWaitDays: cur.medianWaitDays,
        lossRub: cur.lossRub,
      };
    }).sort((a, b) => b.incoming - a.incoming);
  } else {
    const targetDocs =
      departmentFilter !== 'all'
        ? DOCTORS.filter((d) => d.department === departmentFilter)
        : DOCTORS;
    breakdown = targetDocs
      .map((doc) => {
        const dc = allCases.filter((c) => c.doctor_emp_id === doc.id);
        const de = dc.flatMap((c) => c.events);
        const cur = computeWindowSummary(dc, de, from, to);
        const prev = computeWindowSummary(dc, de, prevFrom, prevTo);
        return {
          id: doc.id,
          name: doc.name,
          subLabel: doc.department,
          incoming: cur.incoming,
          prevIncoming: prev.incoming,
          admitted: cur.admitted,
          cancelled: cur.cancelled,
          conversionPct: cur.conversionPct,
          prevConversionPct: prev.conversionPct,
          cancelPct: cur.cancelPct,
          medianWaitDays: cur.medianWaitDays,
          lossRub: cur.lossRub,
        };
      })
      .sort((a, b) => b.incoming - a.incoming);
  }

  return {
    range: { from, to },
    prevRange,
    hasPrevData,
    earliestDataDate,
    granularity,
    periodDays,
    summary,
    series,
    seasonality,
    peakMonth,
    troughMonth,
    weekdays,
    breakdownKind,
    breakdown,
  };
}

const FACILITY_NAME_LOOKUP = new Map(FACILITIES.map((f) => [f.id, f.name]));
const DEPT_META_LOOKUP = new Map(DEPARTMENTS.map((d) => [d.department, d]));

export function isNonProfileReferral(
  referSpec: string | null,
  department: string | null
): boolean {
  if (!referSpec || !department) return false;
  if (referSpec === 'Врач общей практики') return false;
  switch (department) {
    case 'Хирургическое отделение №1':
      return referSpec !== 'Врач-хирург';
    case 'Травматолого-ортопедическое':
      return referSpec !== 'Травматолог-ортопед';
    case 'Урологическое отделение':
      return referSpec !== 'Уролог';
    case 'Гинекологическое отделение':
      return referSpec !== 'Гинеколог' && referSpec !== 'Акушер-гинеколог';
    case 'Сосудистая хирургия':
      return referSpec !== 'Врач-хирург' && referSpec !== 'Сосудистый хирург';
    default:
      return false;
  }
}

export function computeExecutivePatternsAnalysis(
  allCases: PatientCase[],
  scopedCases: PatientCase[],
  scopedEvents: LogEvent[],
  simNowIso: string,
  departmentFilter = 'all',
  doctorFilter = 'all'
): ExecutivePatternsAnalysis {
  const today = simNowIso.slice(0, 10);
  const horizonEnd = addDaysIso(today, 10);
  const scopedCaseIdSet = new Set(scopedCases.map((c) => c.ehr_case_id));

  // 1. Route Links: refer_company_med_id -> hosp_plan_department -> outcome
  const flowMap = new Map<
    string,
    {
      referOrgId: string;
      referOrgName: string;
      department: string;
      total: number;
      admitted: number;
      active: number;
      cancelled: number;
      nonProfileCount: number;
      lateCancelCount: number;
      priorityCases: Array<{ id: string; score: number }>;
    }
  >();

  let totalAdmitted = 0;
  let totalActive = 0;
  let totalCancelled = 0;
  let nonProfileTotal = 0;

  for (const c of scopedCases) {
    const orgId = c.refer_company_med_id ?? 'DIRECT';
    const orgName = c.referOrgName;
    const dept = c.hosp_plan_department ?? 'Не указано';
    const key = `${orgId}__${dept}`;

    const isAdmitted = c.latestEvent === 'Создано обращение в ПО';
    const isCancelled = c.readiness.level === 'cancelled';
    const isActive = !isAdmitted && !isCancelled;
    const isNonProf = isNonProfileReferral(c.refer_vrach_spec_name, c.hosp_plan_department);

    if (isAdmitted) totalAdmitted += 1;
    else if (isCancelled) totalCancelled += 1;
    else totalActive += 1;
    if (isNonProf) nonProfileTotal += 1;

    const cur = flowMap.get(key) ?? {
      referOrgId: orgId,
      referOrgName: orgName,
      department: dept,
      total: 0,
      admitted: 0,
      active: 0,
      cancelled: 0,
      nonProfileCount: 0,
      lateCancelCount: 0,
      priorityCases: [],
    };

    cur.total += 1;
    if (isAdmitted) cur.admitted += 1;
    else if (isCancelled) cur.cancelled += 1;
    else cur.active += 1;
    if (isNonProf) cur.nonProfileCount += 1;
    if (c.isLateCancellation) cur.lateCancelCount += 1;

    let score = 0;
    if (c.isLateCancellation) score += 4;
    if (isNonProf) score += 3;
    if (isActive) score += 2;
    if (c.readiness.level === 'critical' || c.readiness.level === 'at_risk') score += 2;
    cur.priorityCases.push({ id: c.ehr_case_id, score });
    flowMap.set(key, cur);
  }

  const routeFlows: RouteLinkFlow[] = Array.from(flowMap.entries())
    .map(([id, v]) => ({
      id,
      referOrgId: v.referOrgId,
      referOrgName: v.referOrgName,
      department: v.department,
      total: v.total,
      admitted: v.admitted,
      active: v.active,
      cancelled: v.cancelled,
      nonProfileCount: v.nonProfileCount,
      lateCancelCount: v.lateCancelCount,
      nonProfilePct: v.total > 0 ? Math.round((v.nonProfileCount / v.total) * 100) : 0,
      cancelPct: v.total > 0 ? Math.round((v.cancelled / v.total) * 100) : 0,
      conversionPct: v.total > 0 ? Math.round((v.admitted / v.total) * 100) : 0,
      sampleCaseIds: v.priorityCases
        .sort((a, b) => b.score - a.score)
        .slice(0, 8)
        .map((x) => x.id),
    }))
    .sort((a, b) => b.total - a.total);

  const clinicMap = new Map<string, RouteClinicNode>();
  const deptMap = new Map<string, RouteDepartmentNode>();

  for (const fl of routeFlows) {
    const cNode = clinicMap.get(fl.referOrgId) ?? {
      id: fl.referOrgId,
      name: fl.referOrgName,
      total: 0,
      nonProfileCount: 0,
      cancelledCount: 0,
      admittedCount: 0,
      activeCount: 0,
    };
    cNode.total += fl.total;
    cNode.nonProfileCount += fl.nonProfileCount;
    cNode.cancelledCount += fl.cancelled;
    cNode.admittedCount += fl.admitted;
    cNode.activeCount += fl.active;
    clinicMap.set(fl.referOrgId, cNode);

    const dNode = deptMap.get(fl.department) ?? {
      name: fl.department,
      total: 0,
      nonProfileCount: 0,
      cancelledCount: 0,
      admittedCount: 0,
      activeCount: 0,
    };
    dNode.total += fl.total;
    dNode.nonProfileCount += fl.nonProfileCount;
    dNode.cancelledCount += fl.cancelled;
    dNode.admittedCount += fl.admitted;
    dNode.activeCount += fl.active;
    deptMap.set(fl.department, dNode);
  }

  const clinicNodes = Array.from(clinicMap.values()).sort((a, b) => b.total - a.total);
  const deptOrder = new Map(DEPARTMENTS.map((d, i) => [d.department, i]));
  const departmentNodes = Array.from(deptMap.values()).sort(
    (a, b) => (deptOrder.get(a.name) ?? 99) - (deptOrder.get(b.name) ?? 99)
  );

  const routeHotspotCount = routeFlows.filter(
    (f) => f.total >= 3 && (f.nonProfilePct >= 25 || f.cancelPct >= 20)
  ).length;

  // 2. Patient Cross-Links (emias_id across facilities & over 12m)
  const byEmias = new Map<number, PatientCase[]>();
  for (const c of allCases) {
    if (c.emias_id === null) continue;
    const arr = byEmias.get(c.emias_id) ?? [];
    arr.push(c);
    byEmias.set(c.emias_id, arr);
  }

  const patientLinks: PatientLinkChain[] = [];
  for (const [emiasId, group] of byEmias.entries()) {
    if (group.length < 2) continue;
    // Include patient chain if at least one episode touches current scope (hospital/dept/doctor)
    if (!group.some((c) => scopedCaseIdSet.has(c.ehr_case_id))) {
      continue;
    }

    const sortedEpisodes = [...group].sort((a, b) =>
      b.latestEventDate.localeCompare(a.latestEventDate)
    );
    const facilityIds = Array.from(new Set(sortedEpisodes.map((e) => e.facility_id)));
    const departments = Array.from(
      new Set(sortedEpisodes.map((e) => e.hosp_plan_department ?? 'Не указано'))
    );
    const activeEpisodes = sortedEpisodes.filter(
      (e) => e.readiness.level !== 'cancelled' && e.readiness.level !== 'admitted'
    );
    const activeCount = activeEpisodes.length;
    const activeDepartments = Array.from(
      new Set(activeEpisodes.map((e) => e.hosp_plan_department ?? 'Не указано'))
    );
    const hasDuplicateActiveRisk = activeCount >= 2;
    const kind: PatientLinkChain['kind'] =
      activeCount >= 2 && activeDepartments.length > 1
        ? 'cross_dept'
        : activeCount >= 2
        ? 'same_dept'
        : 'repeat_year';

    patientLinks.push({
      emiasId,
      patientName: sortedEpisodes[0].patientName,
      kind,
      facilityIds,
      departments,
      activeCount,
      totalCases: sortedEpisodes.length,
      hasDuplicateActiveRisk,
      episodes: sortedEpisodes.map((ep) => ({
        ehrCaseId: ep.ehr_case_id,
        queueNum: ep.queue_num,
        facilityId: ep.facility_id,
        facilityName:
          FACILITY_NAME_LOOKUP.get(ep.facility_id) ?? `Корпус #${ep.facility_id}`,
        department: ep.hosp_plan_department ?? 'Не указано',
        diagCode: ep.hosp_plan_diag ?? '—',
        hospPlanDt: ep.hosp_plan_dt,
        latestEvent: ep.latestEvent,
        createdAt: ep.createdAt,
        payType: ep.pay_type,
        isFirstHosp: ep.is_first_hosp,
      })),
    });
  }

  patientLinks.sort((a, b) => {
    if (a.hasDuplicateActiveRisk !== b.hasDuplicateActiveRisk) {
      return a.hasDuplicateActiveRisk ? -1 : 1;
    }
    if (a.kind !== b.kind) {
      if (a.kind === 'cross_dept') return -1;
      if (b.kind === 'cross_dept') return 1;
      if (a.kind === 'same_dept') return -1;
      if (b.kind === 'same_dept') return 1;
    }
    if (a.activeCount !== b.activeCount) return b.activeCount - a.activeCount;
    return b.totalCases - a.totalCases;
  });

  const multiFacilityCount = patientLinks.filter(
    (p) => p.kind === 'cross_dept' || p.kind === 'same_dept'
  ).length;
  const repeatPatientCount = patientLinks.filter((p) => p.kind === 'repeat_year').length;

  // 3. OR Risk <-> Reserve Swaps within 10-day window
  const riskyUpcoming = scopedCases
    .filter((c) => {
      if (!c.hosp_plan_dt) return false;
      const d = c.hosp_plan_dt.slice(0, 10);
      if (d < today || d > horizonEnd) return false;
      if (
        c.latestEvent !== 'Запланирован в ЛОГ' &&
        c.latestEvent !== 'Внесены изменения'
      ) {
        return false;
      }
      return c.readiness.level === 'critical' || c.readiness.level === 'at_risk';
    })
    .sort((a, b) => {
      if (a.readiness.level !== b.readiness.level) {
        return a.readiness.level === 'critical' ? -1 : 1;
      }
      return (a.hosp_plan_dt ?? '').localeCompare(b.hosp_plan_dt ?? '');
    });

  const usedReserveIds = new Set<string>();
  const orPairs: OrRiskReservePair[] = riskyUpcoming.map((risky) => {
    const dept = risky.hosp_plan_department ?? '';
    const deptMeta = DEPT_META_LOOKUP.get(dept);
    const tariff =
      (risky.pay_type ? PAY_TARIFF_LOOKUP.get(risky.pay_type) : undefined) ?? 18500;
    const potentialLossRub = tariff * (risky.plannedStayDays ?? 4);

    const candidates = findReserveCandidates(
      allCases,
      dept,
      risky.ehr_case_id,
      risky.facility_id
    ).filter((cand) => !usedReserveIds.has(cand.ehr_case_id));
    const matched = candidates[0] ?? null;
    if (matched) usedReserveIds.add(matched.ehr_case_id);

    return {
      pairId: `${risky.ehr_case_id}__${matched?.ehr_case_id ?? 'none'}`,
      department: dept,
      orBlockName: deptMeta?.orBlockName ?? 'Оперблок',
      planDate: risky.hosp_plan_dt!.slice(0, 10),
      riskyCaseId: risky.ehr_case_id,
      riskyPatientName: risky.patientName,
      riskyQueueNum: risky.queue_num,
      riskyDiag: risky.hosp_plan_diag ?? '—',
      riskyReadinessPct: risky.readiness.completionPct,
      riskyLevel: risky.readiness.level === 'critical' ? 'critical' : 'at_risk',
      riskyBlocking: risky.readiness.blockingItems,
      riskyPayType: risky.pay_type,
      potentialLossRub,
      reserveCaseId: matched?.ehr_case_id ?? null,
      reservePatientName: matched?.patientName ?? null,
      reserveQueueNum: matched?.queue_num ?? null,
      reserveDiag: matched?.hosp_plan_diag ?? null,
      reserveReadinessPct: matched ? matched.readiness.completionPct : null,
      reserveWaitingDays: matched
        ? Math.max(0, daysBetween(matched.createdAt, today))
        : null,
    };
  });

  const swappablePairs = orPairs.filter((p) => p.reserveCaseId !== null);
  const protectedLossRub = swappablePairs.reduce((s, p) => s + p.potentialLossRub, 0);

  // 4. Data-Link Integrity Clusters
  const activeOrRecentTotal = Math.max(1, scopedCases.length);

  const omsNoErzCases = scopedCases.filter(
    (c) => c.pay_type === 'ОМС' && !c.erz_number
  );
  const vmpNoTicketCases = scopedCases.filter(
    (c) => c.vmp === 'Да' && (!c.vmp_num || !c.vmp_ticket_dt)
  );

  const retroCaseItems: Array<{
    c: PatientCase;
    delayDays: number;
    evDate: string;
    rowDate: string;
    evName: string;
  }> = [];
  for (const c of scopedCases) {
    let maxDelay = 0;
    let worstEv: LogEvent | null = null;
    for (const ev of c.events) {
      const evD = ev.event_date.slice(0, 10);
      const rowD = ev.row_ts.slice(0, 10);
      if (rowD > evD) {
        const d = daysBetween(evD, rowD);
        if (d >= maxDelay) {
          maxDelay = d;
          worstEv = ev;
        }
      }
    }
    if (worstEv && maxDelay > 0) {
      retroCaseItems.push({
        c,
        delayDays: maxDelay,
        evDate: worstEv.event_date.slice(0, 10),
        rowDate: worstEv.row_ts.slice(0, 10),
        evName: worstEv.event,
      });
    }
  }
  retroCaseItems.sort((a, b) => b.delayDays - a.delayDays);

  const multiReschedCases = scopedCases
    .filter((c) => c.rescheduleCount >= 2)
    .sort((a, b) => b.rescheduleCount - a.rescheduleCount);

  const brokenKeyEvents = scopedEvents.filter(
    (ev) => !ev.ehr_case_id || !ev.emias_id
  );

  const integrityClusters: IntegrityCluster[] = [
    {
      id: 'vmp_no_ticket',
      title: 'ВМП без талона или даты талона',
      subtitle: 'vmp = «Да», но отсутствует vmp_num или vmp_ticket_dt',
      linkFields: 'vmp ↔ vmp_num ↔ vmp_ticket_dt',
      severity: 'critical',
      count: vmpNoTicketCases.length,
      sharePct: Math.round((vmpNoTicketCases.length / activeOrRecentTotal) * 1000) / 10,
      actionHint:
        'Оформите номер и дату квоты ВМП до плановой даты госпитализации, иначе случай не пройдет сверку счета.',
      items: vmpNoTicketCases.slice(0, 20).map((c) => ({
        id: `vmp_${c.ehr_case_id}`,
        caseId: c.ehr_case_id,
        emiasId: c.emias_id,
        title: `${c.patientName} · ${c.queue_num ?? 'без №'}`,
        detail: `${c.vmp_group_name ?? 'ВМП'} · vmp_num: ${c.vmp_num ?? 'null'} · талон: ${c.vmp_ticket_dt ?? 'null'}`,
        eventDate: c.hosp_plan_dt ? c.hosp_plan_dt.slice(0, 10) : c.createdAt.slice(0, 10),
        department: c.hosp_plan_department ?? 'Не указано',
        facilityId: c.facility_id,
      })),
    },
    {
      id: 'broken_keys',
      title: 'Битые строки потока (без UUID / ЕМИАС)',
      subtitle: 'Отсутствует ключ связки ehr_case_id или emias_id',
      linkFields: 'ehr_case_id ↔ emias_id ↔ patient_id',
      severity: 'critical',
      count: brokenKeyEvents.length,
      sharePct:
        scopedEvents.length > 0
          ? Math.round((brokenKeyEvents.length / scopedEvents.length) * 1000) / 10
          : 0,
      actionHint:
        'Проверьте пакет выгрузки МИС: без ehr_case_id событие выпадает из истории случая и не попадает в график коек.',
      items: brokenKeyEvents.slice(0, 20).map((ev, idx) => ({
        id: `broken_${idx}_${ev.event_date}`,
        caseId: ev.ehr_case_id,
        emiasId: ev.emias_id,
        title: `${ev.event} · МО #${ev.facility_id}`,
        detail: ev.description ?? 'Ключ случая не передан при выгрузке',
        eventDate: ev.event_date.slice(0, 10),
        department: ev.hosp_plan_department ?? 'Не указано',
        facilityId: ev.facility_id,
      })),
    },
    {
      id: 'oms_no_erz',
      title: 'ОМС без полиса ЕРЗЛ',
      subtitle: 'pay_type = «ОМС», но erz_number = null',
      linkFields: 'pay_type ↔ erz_number ↔ emias_id',
      severity: 'warning',
      count: omsNoErzCases.length,
      sharePct: Math.round((omsNoErzCases.length / activeOrRecentTotal) * 1000) / 10,
      actionHint:
        'Уточните номер полиса ЕРЗЛ в регистратуре до оформления в ПО, чтобы исключить отказ ТФОМС в оплате.',
      items: omsNoErzCases.slice(0, 20).map((c) => ({
        id: `erz_${c.ehr_case_id}`,
        caseId: c.ehr_case_id,
        emiasId: c.emias_id,
        title: `${c.patientName} · ${c.queue_num ?? 'без №'}`,
        detail: `${c.latestEvent} · ${c.hosp_plan_diag ?? 'без МКБ-10'} · ЕМИАС ${c.emias_id ?? '—'}`,
        eventDate: c.latestEventDate.slice(0, 10),
        department: c.hosp_plan_department ?? 'Не указано',
        facilityId: c.facility_id,
      })),
    },
    {
      id: 'retro_entries',
      title: 'Ретроспективные записи (row_ts > event_date)',
      subtitle: 'Событие внесено в таблицу позже даты факта',
      linkFields: 'event_date ↔ row_ts',
      severity: 'warning',
      count: retroCaseItems.length,
      sharePct: Math.round((retroCaseItems.length / activeOrRecentTotal) * 1000) / 10,
      actionHint:
        'Контролируйте дисциплину ввода в КДО: задержка записи искажает оперативный прогноз коек на ближайшие дни.',
      items: retroCaseItems.slice(0, 20).map((r) => ({
        id: `retro_${r.c.ehr_case_id}`,
        caseId: r.c.ehr_case_id,
        emiasId: r.c.emias_id,
        title: `${r.c.patientName} · задержка +${r.delayDays} дн.`,
        detail: `Факт ${r.evDate} → запись ${r.rowDate} (${r.evName})`,
        eventDate: r.evDate,
        department: r.c.hosp_plan_department ?? 'Не указано',
        facilityId: r.c.facility_id,
      })),
    },
    {
      id: 'multi_resched',
      title: 'Серийные переносы (2+ раз)',
      subtitle: 'Многократные события «Внесены изменения» в одном случае',
      linkFields: 'ehr_case_id ↔ Внесены изменения ↔ hosp_plan_dt',
      severity: 'info',
      count: multiReschedCases.length,
      sharePct: Math.round((multiReschedCases.length / activeOrRecentTotal) * 1000) / 10,
      actionHint:
        'Разберите причину сбоев подготовки: таких пациентов стоит временно переводить в лист ожидания до готовности анализов.',
      items: multiReschedCases.slice(0, 20).map((c) => ({
        id: `resched_${c.ehr_case_id}`,
        caseId: c.ehr_case_id,
        emiasId: c.emias_id,
        title: `${c.patientName} · ${c.rescheduleCount} переносов`,
        detail: `${c.hosp_plan_diag ?? '—'} · ${c.latestEvent} · готовность ${c.readiness.completionPct}%`,
        eventDate: c.hosp_plan_dt ? c.hosp_plan_dt.slice(0, 10) : c.latestEventDate.slice(0, 10),
        department: c.hosp_plan_department ?? 'Не указано',
        facilityId: c.facility_id,
      })),
    },
  ];

  const integrityIssueCount = integrityClusters.reduce((s, cl) => s + cl.count, 0);

  return {
    activeScopedCount: scopedCases.length,
    summary: {
      patientCollisionCount: patientLinks.length,
      multiFacilityCount,
      repeatPatientCount,
      routeHotspotCount,
      nonProfileTotal,
      nonProfilePct:
        scopedCases.length > 0
          ? Math.round((nonProfileTotal / scopedCases.length) * 100)
          : 0,
      orRiskCount: orPairs.length,
      swappablePairCount: swappablePairs.length,
      protectedLossRub,
      integrityIssueCount,
      brokenStreamRows: brokenKeyEvents.length,
    },
    routeFlows,
    clinicNodes,
    departmentNodes,
    outcomes: {
      admitted: totalAdmitted,
      active: totalActive,
      cancelled: totalCancelled,
    },
    patientLinks,
    orPairs,
    integrityClusters,
  };
}



