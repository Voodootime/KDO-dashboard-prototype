export type LogEventType =
  | 'Добавлен в ЛОГ'
  | 'Запланирован в ЛОГ'
  | 'Внесены изменения'
  | 'Создано обращение в ПО'
  | 'Вернулся в ПО'
  | 'Отмена запланированной госпитализации'
  | 'Удаление плановой даты'
  | 'Удален из ЛОГ';

export interface LogEvent {
  facility_id: number;
  event: LogEventType;
  event_date: string; // ISO datetime Europe/Moscow
  row_ts: string; // ISO datetime Europe/Moscow
  ehr_case_id: string | null;
  emp_id_changed: string | null;
  description: string | null;
  emias_id: number | null;
  patient_id: number | null;
  erz_number: string | null;
  birth: string | null; // YYYY-MM-DD
  sex: '1' | '2' | null;
  refer_company_med_id: string | null;
  refer_vrach_spec_name: string | null;
  refer_cause: string | null;
  hosp_plan_dt: string | null;
  leave_plan_dt: string | null;
  hosp_plan_department: string | null;
  hosp_plan_bed_profile: string | null;
  hosp_plan_diag: string | null;
  ward_name: string | null;
  doctor_emp_id: string | null;
  is_first_hosp: string | null;
  queue_num: string | null;
  pay_type: string | null;
  pay_comment_name: string | null;
  vmp: string | null;
  vmp_group_name: string | null;
  vmp_num: string | null;
  vmp_ticket_dt: string | null;
}

export type CheckItemStatus = 'not_started' | 'in_progress' | 'done' | 'expired';

export type CheckCategory = 'lab' | 'instrumental' | 'consult' | 'anesthesia';

export interface PreOpCheckItem {
  id: string;
  title: string;
  category: CheckCategory;
  turnaroundDays: number;
  validityDays: number;
  status: CheckItemStatus;
  completedAt: string | null; // YYYY-MM-DD
  expiresAt: string | null; // YYYY-MM-DD
  note?: string;
}

export type ReadinessLevel =
  | 'ready'
  | 'on_track'
  | 'at_risk'
  | 'critical'
  | 'unscheduled'
  | 'admitted'
  | 'cancelled';

export type ClinicalOrganizerStatus =
  | 'new_intake'
  | 'preparing'
  | 'ready_confirmed'
  | 'needs_stabilization'
  | 'missing_contact'
  | 'declined_other'
  | 'admitted';

export interface ClinicalDecisionMeta {
  status: ClinicalOrganizerStatus;
  reason?: string;
  updatedAt?: string;
}

export interface ReadinessAssessment {
  level: ReadinessLevel;
  completedCount: number;
  totalCount: number;
  completionPct: number;
  daysUntilPlan: number | null;
  requiredDays: number;
  marginDays: number | null;
  estimatedReadyDate: string | null;
  blockingItems: string[];
  expiringBeforePlan: string[];
  summaryLabel: string;
}

export interface PatientCase {
  ehr_case_id: string;
  emias_id: number | null;
  patientName: string;
  birth: string | null;
  age: number | null;
  sex: '1' | '2' | null;
  erz_number: string | null;
  facility_id: number;
  latestEvent: LogEventType;
  latestEventDate: string;
  createdAt: string;
  hosp_plan_dt: string | null;
  leave_plan_dt: string | null;
  plannedStayDays: number | null;
  hosp_plan_department: string | null;
  hosp_plan_bed_profile: string | null;
  hosp_plan_diag: string | null;
  diagName: string;
  ward_name: string | null;
  doctor_emp_id: string | null;
  doctorName: string;
  refer_company_med_id: string | null;
  referOrgName: string;
  refer_vrach_spec_name: string | null;
  refer_cause: string | null;
  is_first_hosp: string | null;
  queue_num: string | null;
  pay_type: string | null;
  pay_comment_name: string | null;
  vmp: string | null;
  vmp_group_name: string | null;
  vmp_num: string | null;
  vmp_ticket_dt: string | null;
  events: LogEvent[];
  rescheduleCount: number;
  isLateCancellation: boolean;
  lateCancellationDate: string | null;
  checklist: PreOpCheckItem[];
  readiness: ReadinessAssessment;
  clinicalStatus: ClinicalOrganizerStatus;
  clinicalReason: string | null;
  orRequired: boolean;
  orSlotCode: string | null;
}

export type SimulationScenario =
  | 'normal'
  | 'surge'
  | 'late_cancellations'
  | 'diagnostic_bottleneck';

export type SimulationSpeed = 0 | 1 | 2 | 5;

export type AppMode = 'physician' | 'executive';

export type ExecutiveTab = 'funnel' | 'dynamics' | 'capacity' | 'patterns' | 'datamart';

export interface BedOrCapacityQuota {
  department: string;
  bedProfile: string;
  dailyBedsTotal: number;
  dailyOrSlotsTotal: number;
  orBlockName: string;
}

export interface DailyCapacityCell {
  date: string; // YYYY-MM-DD
  department: string;
  bedProfile: string;
  orBlockName: string;
  bedsTotal: number;
  bedsPlanned: number;
  orSlotsTotal: number;
  orSlotsReady: number;
  orSlotsAtRisk: number;
  orSlotsCritical: number;
  freeOrSlots: number;
  cases: PatientCase[];
}

export interface FunnelStageStats {
  event: LogEventType;
  label: string;
  description: string;
  caseCount: number;
  eventCount: number;
  sharePct: number;
  isTerminalNegative: boolean;
  isPositiveOutcome: boolean;
}

export interface LogMetricsSummary {
  totalCases: number;
  activeQueueCases: number;
  scheduledCases: number;
  admittedCases: number;
  cancelledCases: number;
  readyCount: number;
  atRiskCount: number;
  criticalCount: number;
  unscheduledCount: number;
  lateCancellations48h: number;
  wastedBedDays: number;
  estimatedFinancialLossRub: number;
  vmpQuotaFulfillmentPct: number;
  retroEditSharePct: number;
  nullableFieldCoveragePct: number;
  conversionToAdmissionPct: number;
  orUtilizationPct: number;
  orRiskSharePct: number;
}

export type PeriodPreset = '30d' | '90d' | '180d' | '12m' | 'custom';

export type TimeGranularity = 'week' | 'month';

export interface DateRange {
  from: string;
  to: string;
}

export interface DynamicsMetricDelta {
  value: number;
  prevValue: number;
  deltaAbs: number;
  deltaPct: number | null;
}

export interface DynamicsBucketPoint {
  key: string;
  label: string;
  rangeLabel: string;
  from: string;
  to: string;
  incoming: number;
  scheduled: number;
  admitted: number;
  cancelled: number;
  rescheduled: number;
  lateCancellations: number;
  lossRub: number;
  conversionPct: number;
  cancelPct: number;
  medianWaitDays: number;
  over30Pct: number;
}

export interface MonthlySeasonalityPoint {
  monthIndex: number;
  monthShort: string;
  monthFull: string;
  incoming: number;
  admitted: number;
  cancelled: number;
  conversionPct: number;
  cancelPct: number;
  medianWaitDays: number;
  seasonalIndexPct: number;
  byDept: Record<string, { incoming: number; admitted: number; cancelPct: number }>;
}

export interface WeekdayPatternPoint {
  dayIndex: number;
  dayShort: string;
  incoming: number;
  admitted: number;
  cancellations: number;
  reschedules: number;
}

export interface DynamicsScopeComparisonRow {
  id: string;
  name: string;
  subLabel: string;
  incoming: number;
  prevIncoming: number;
  admitted: number;
  cancelled: number;
  conversionPct: number;
  prevConversionPct: number;
  cancelPct: number;
  medianWaitDays: number;
  lossRub: number;
}

export interface DynamicsAnalysisResult {
  range: DateRange;
  prevRange: DateRange;
  hasPrevData: boolean;
  earliestDataDate: string | null;
  granularity: TimeGranularity;
  periodDays: number;
  summary: {
    incoming: DynamicsMetricDelta;
    admitted: DynamicsMetricDelta;
    conversionPct: DynamicsMetricDelta;
    cancelPct: DynamicsMetricDelta;
    medianWaitDays: DynamicsMetricDelta;
    lateCancellations: DynamicsMetricDelta;
    lossRub: DynamicsMetricDelta;
    reschedules: DynamicsMetricDelta;
  };
  series: DynamicsBucketPoint[];
  seasonality: MonthlySeasonalityPoint[];
  peakMonth: MonthlySeasonalityPoint | null;
  troughMonth: MonthlySeasonalityPoint | null;
  weekdays: WeekdayPatternPoint[];
  breakdownKind: 'department' | 'doctor';
  breakdown: DynamicsScopeComparisonRow[];
}

export type PatternCategory = 'or_swaps' | 'patient_links' | 'routes' | 'integrity';

export interface RouteLinkFlow {
  id: string;
  referOrgId: string;
  referOrgName: string;
  department: string;
  total: number;
  admitted: number;
  active: number;
  cancelled: number;
  nonProfileCount: number;
  lateCancelCount: number;
  nonProfilePct: number;
  cancelPct: number;
  conversionPct: number;
  sampleCaseIds: string[];
}

export interface RouteClinicNode {
  id: string;
  name: string;
  total: number;
  nonProfileCount: number;
  cancelledCount: number;
  admittedCount: number;
  activeCount: number;
}

export interface RouteDepartmentNode {
  name: string;
  total: number;
  nonProfileCount: number;
  cancelledCount: number;
  admittedCount: number;
  activeCount: number;
}

export interface PatientLinkEpisode {
  ehrCaseId: string;
  queueNum: string | null;
  facilityId: number;
  facilityName: string;
  department: string;
  diagCode: string;
  hospPlanDt: string | null;
  latestEvent: LogEventType;
  createdAt: string;
  payType: string | null;
  isFirstHosp: string | null;
}

export interface PatientLinkChain {
  emiasId: number;
  patientName: string;
  kind: 'cross_dept' | 'same_dept' | 'repeat_year' | 'multi_facility';
  facilityIds: number[];
  departments: string[];
  activeCount: number;
  totalCases: number;
  hasDuplicateActiveRisk: boolean;
  episodes: PatientLinkEpisode[];
}

export interface OrRiskReservePair {
  pairId: string;
  department: string;
  orBlockName: string;
  planDate: string;
  riskyCaseId: string;
  riskyPatientName: string;
  riskyQueueNum: string | null;
  riskyDiag: string;
  riskyReadinessPct: number;
  riskyLevel: 'at_risk' | 'critical';
  riskyBlocking: string[];
  riskyPayType: string | null;
  potentialLossRub: number;
  reserveCaseId: string | null;
  reservePatientName: string | null;
  reserveQueueNum: string | null;
  reserveDiag: string | null;
  reserveReadinessPct: number | null;
  reserveWaitingDays: number | null;
}

export type IntegrityClusterId =
  | 'oms_no_erz'
  | 'vmp_no_ticket'
  | 'retro_entries'
  | 'multi_resched'
  | 'broken_keys';

export interface IntegrityClusterItem {
  id: string;
  caseId: string | null;
  emiasId: number | null;
  title: string;
  detail: string;
  eventDate: string;
  department: string;
  facilityId: number;
}

export interface IntegrityCluster {
  id: IntegrityClusterId;
  title: string;
  subtitle: string;
  linkFields: string;
  severity: 'critical' | 'warning' | 'info';
  count: number;
  sharePct: number;
  actionHint: string;
  items: IntegrityClusterItem[];
}

export interface ExecutivePatternsAnalysis {
  activeScopedCount: number;
  summary: {
    patientCollisionCount: number;
    multiFacilityCount: number;
    repeatPatientCount: number;
    routeHotspotCount: number;
    nonProfileTotal: number;
    nonProfilePct: number;
    orRiskCount: number;
    swappablePairCount: number;
    protectedLossRub: number;
    integrityIssueCount: number;
    brokenStreamRows: number;
  };
  routeFlows: RouteLinkFlow[];
  clinicNodes: RouteClinicNode[];
  departmentNodes: RouteDepartmentNode[];
  outcomes: {
    admitted: number;
    active: number;
    cancelled: number;
  };
  patientLinks: PatientLinkChain[];
  orPairs: OrRiskReservePair[];
  integrityClusters: IntegrityCluster[];
}


