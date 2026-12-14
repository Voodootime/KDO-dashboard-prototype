import {
  DEPARTMENTS,
  DIAGNOSES_BY_DEPT,
  DOCTORS,
  FACILITIES,
  OPERATORS,
  PAY_TYPES,
  REFER_ORGS,
} from './referenceData';
import {
  addDaysIso,
  buildDefaultChecklist,
  SIMULATION_ANCHOR_ISO,
} from '../engine/readinessEngine';
import {
  LogEvent,
  LogEventType,
  PatientCase,
  PreOpCheckItem,
  SimulationScenario,
} from '../types/log';

const LAST_NAMES_M = [
  'Иванов', 'Смирнов', 'Кузнецов', 'Попов', 'Васильев', 'Петров', 'Соколов',
  'Михайлов', 'Новиков', 'Федоров', 'Морозов', 'Волков', 'Алексеев', 'Лебедев',
  'Семенов', 'Егоров', 'Павлов', 'Козлов', 'Степанов', 'Николаев', 'Орлов',
  'Макаров', 'Андреев', 'Захаров', 'Зайцев',
];

const LAST_NAMES_F = [
  'Иванова', 'Смирнова', 'Кузнецова', 'Попова', 'Васильева', 'Петрова', 'Соколова',
  'Михайлова', 'Новикова', 'Федорова', 'Морозова', 'Волкова', 'Алексеева', 'Лебедева',
  'Семенова', 'Егорова', 'Павлова', 'Козлова', 'Степанова', 'Николаева', 'Орлова',
  'Макарова', 'Андреева', 'Захарова', 'Зайцева',
];

const INITIALS = ['А.С.', 'Е.В.', 'И.Н.', 'О.А.', 'Д.М.', 'С.П.', 'Н.И.', 'М.Г.', 'Т.К.', 'В.Р.'];

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function makeUuid(idx: number, rand: () => number): string {
  const hex = (n: number, len: number) => Math.floor(n).toString(16).padStart(len, '0');
  return `${hex(10000000 + idx * 137, 8)}-${hex(rand() * 65535, 4)}-4${hex(rand() * 4095, 3)}-a${hex(rand() * 4095, 3)}-${hex(rand() * 281474976710655, 12)}`;
}

function formatMskDateTime(dateStr: string, hour: number, min: number): string {
  const h = String(Math.max(0, Math.min(23, hour))).padStart(2, '0');
  const m = String(Math.max(0, Math.min(59, min))).padStart(2, '0');
  return `${dateStr}T${h}:${m}:00+03:00`;
}

function getWeekdayUtc(dateStr: string): number {
  const d = new Date(`${dateStr.slice(0, 10)}T12:00:00Z`);
  return (d.getUTCDay() + 6) % 7;
}

function adjustDateForWeekday(
  dateStr: string,
  rand: () => number,
  minDate: string,
  maxDate: string,
  allowWeekendChance = 0.04
): string {
  const wd = getWeekdayUtc(dateStr);
  if (wd < 5) {
    return dateStr;
  }
  if (rand() < allowWeekendChance) return dateStr;
  const offsets = wd === 5 ? [-2, -1, 3] : [1, 2, -2];
  const delta = offsets[Math.floor(rand() * offsets.length)];
  const shifted = addDaysIso(dateStr, delta);
  if (shifted >= minDate && shifted <= maxDate) return shifted;
  const fallback = addDaysIso(dateStr, wd === 5 ? -1 : -2);
  return fallback >= minDate && fallback <= maxDate ? fallback : dateStr;
}

const DEPT_MATCH_REFER_ID: Record<string, string> = {
  'Хирургическое отделение №1': 'MO_201',
  'Травматолого-ортопедическое': 'MO_309',
  'Урологическое отделение': 'MO_512',
  'Гинекологическое отделение': 'MO_087',
  'Сосудистая хирургия': 'MO_201',
};

function pickReferOrgForDepartment(
  deptName: string,
  rand: () => number
): (typeof REFER_ORGS)[number] {
  const matchedId = DEPT_MATCH_REFER_ID[deptName] ?? 'MO_201';
  const matchedOrg = REFER_ORGS.find((r) => r.id === matchedId) ?? REFER_ORGS[0];
  const gpOrg = REFER_ORGS.find((r) => r.id === 'MO_114') ?? REFER_ORGS[1];
  const nonProfileOrgs = REFER_ORGS.filter(
    (r) => r.id !== matchedId && r.id !== 'MO_114'
  );
  const roll = rand();
  if (roll < 0.60) return matchedOrg;
  if (roll < 0.83) return gpOrg;
  return nonProfileOrgs[Math.floor(rand() * nonProfileOrgs.length)] ?? REFER_ORGS[0];
}

const SEASONAL_BASE_WEIGHTS: Record<number, number> = {
  0: 0.68, // Январь — праздники
  1: 0.94, // Февраль
  2: 1.16, // Март — весенний рост
  3: 1.24, // Апрель — весенний пик
  4: 0.85, // Май — майские праздники
  5: 0.95, // Июнь
  6: 0.76, // Июль — летний спад
  7: 0.80, // Август — отпуска
  8: 1.14, // Сентябрь — осенний подъем
  9: 1.26, // Октябрь — осенний пик
  10: 1.16, // Ноябрь
  11: 1.04, // Декабрь
};

const DEPT_SEASONAL_BIAS: Record<string, Record<number, number>> = {
  'Травматолого-ортопедическое': { 0: 1.25, 1: 1.18, 6: 0.95, 7: 0.95, 11: 1.15 },
  'Урологическое отделение': { 0: 0.95, 6: 1.08, 7: 1.05 },
  'Сосудистая хирургия': { 2: 1.08, 3: 1.10, 9: 1.10, 10: 1.08 },
};

// Department operational profiles to create realistic variance across departments
const DEPT_PROFILES: Record<
  string,
  { waitDelta: number; cancelAdj: number; returnChance: number; reschedChance: number }
> = {
  'Хирургическое отделение №1': { waitDelta: -2, cancelAdj: -0.02, returnChance: 0.02, reschedChance: 0.14 },
  'Травматолого-ортопедическое': { waitDelta: 8, cancelAdj: 0.03, returnChance: 0.03, reschedChance: 0.24 },
  'Урологическое отделение': { waitDelta: 0, cancelAdj: 0.0, returnChance: 0.03, reschedChance: 0.16 },
  'Гинекологическое отделение': { waitDelta: -4, cancelAdj: -0.04, returnChance: 0.01, reschedChance: 0.10 },
  'Сосудистая хирургия': { waitDelta: 4, cancelAdj: 0.02, returnChance: 0.06, reschedChance: 0.22 },
};

export interface SyntheticDataset {
  events: LogEvent[];
  checklists: Record<string, PreOpCheckItem[]>;
  patientNames: Record<number, string>;
}

export function generateSyntheticDataset(seed = 20261208): SyntheticDataset {
  const rand = seededRandom(seed);
  const events: LogEvent[] = [];
  const checklists: Record<string, PreOpCheckItem[]> = {};
  const patientNames: Record<number, string> = {};
  const today = SIMULATION_ANCHOR_ISO.slice(0, 10);

  // 1. Rolling 12-month historical terminal cohorts (2025-12-09 .. 2026-11-08)
  const HISTORICAL_BUCKETS: Array<{
    monthIdx: number;
    start: string;
    end: string;
    targetCount: number;
  }> = [
    { monthIdx: 11, start: '2025-12-09', end: '2025-12-31', targetCount: 73 },
    { monthIdx: 0, start: '2026-01-01', end: '2026-01-31', targetCount: 53 },
    { monthIdx: 1, start: '2026-02-01', end: '2026-02-28', targetCount: 73 },
    { monthIdx: 2, start: '2026-03-01', end: '2026-03-31', targetCount: 90 },
    { monthIdx: 3, start: '2026-04-01', end: '2026-04-30', targetCount: 97 },
    { monthIdx: 4, start: '2026-05-01', end: '2026-05-31', targetCount: 66 },
    { monthIdx: 5, start: '2026-06-01', end: '2026-06-30', targetCount: 74 },
    { monthIdx: 6, start: '2026-07-01', end: '2026-07-31', targetCount: 59 },
    { monthIdx: 7, start: '2026-08-01', end: '2026-08-31', targetCount: 62 },
    { monthIdx: 8, start: '2026-09-01', end: '2026-09-30', targetCount: 89 },
    { monthIdx: 9, start: '2026-10-01', end: '2026-10-31', targetCount: 98 },
    { monthIdx: 10, start: '2026-11-01', end: '2026-11-08', targetCount: 4 },
  ];

  let histSeq = 0;

  for (const bucket of HISTORICAL_BUCKETS) {
    const startMs = Date.parse(`${bucket.start}T12:00:00Z`);
    const endMs = Date.parse(`${bucket.end}T12:00:00Z`);
    const spanDays = Math.max(1, Math.round((endMs - startMs) / 86400000));
    const seasonalLoad = SEASONAL_BASE_WEIGHTS[bucket.monthIdx] ?? 1;

    const deptWeights = DEPARTMENTS.map(
      (d) => (DEPT_SEASONAL_BIAS[d.department]?.[bucket.monthIdx] ?? 1) * d.dailyBedsTotal
    );
    const deptWeightSum = deptWeights.reduce((a, b) => a + b, 0);

    for (let k = 0; k < bucket.targetCount; k++) {
      histSeq += 1;
      const gIdx = 2000 + histSeq;

      let pick = rand() * deptWeightSum;
      let deptIdx = 0;
      for (let di = 0; di < deptWeights.length; di++) {
        pick -= deptWeights[di];
        if (pick <= 0) {
          deptIdx = di;
          break;
        }
      }
      const dept = DEPARTMENTS[deptIdx];
      const deptProf = DEPT_PROFILES[dept.department];
      const diagList = DIAGNOSES_BY_DEPT[dept.department];
      const diag = diagList[Math.floor(rand() * diagList.length)];
      const deptDoctors = DOCTORS.filter((d) => d.department === dept.department);
      const doc = deptDoctors[histSeq % deptDoctors.length] ?? DOCTORS[0];
      const refOrg = histSeq % 29 === 0 ? null : pickReferOrgForDepartment(dept.department, rand);
      const facility = FACILITIES[histSeq % 4 === 0 ? 1 : 0];
      const sex: '1' | '2' = rand() > 0.48 ? '2' : '1';

      const emiasId = 6800000 + histSeq * 17 + Math.floor(rand() * 9);
      const patientId = 810000 + histSeq * 7;
      const lastName =
        sex === '1'
          ? LAST_NAMES_M[Math.floor(rand() * LAST_NAMES_M.length)]
          : LAST_NAMES_F[Math.floor(rand() * LAST_NAMES_F.length)];
      const init = INITIALS[Math.floor(rand() * INITIALS.length)];
      patientNames[emiasId] = `${lastName} ${init}`;

      const birthYear = 1945 + Math.floor(rand() * 56);
      const birthMonth = String(1 + Math.floor(rand() * 12)).padStart(2, '0');
      const birthDay = String(1 + Math.floor(rand() * 27)).padStart(2, '0');
      const birth = `${birthYear}-${birthMonth}-${birthDay}`;

      const payRoll = rand();
      let payIdx = 0;
      if (diag.vmpEligible && payRoll > 0.70) payIdx = 1;
      else if (payRoll > 0.87) payIdx = 2;
      else if (payRoll > 0.94) payIdx = 3;
      const pay = PAY_TYPES[payIdx];
      const isVmp = pay.type === 'ВМП';

      const caseId = makeUuid(gIdx, rand);
      const queueNum = `ЛОГ-${1100 + histSeq}`;
      const erzNumber = rand() > 0.08 ? `770000${String(2000000 + histSeq * 19)}` : null;

      const rawAdded = addDaysIso(bucket.start, Math.floor(rand() * (spanDays + 1)));
      const addedDate = adjustDateForWeekday(rawAdded, rand, bucket.start, bucket.end, 0.03);
      const addedTs = formatMskDateTime(addedDate, 9 + Math.floor(rand() * 8), Math.floor(rand() * 59));

      const baseWait =
        seasonalLoad >= 1.14
          ? 20 + Math.floor(rand() * 15)
          : seasonalLoad <= 0.82
          ? 7 + Math.floor(rand() * 10)
          : 11 + Math.floor(rand() * 13);
      const waitMean = Math.max(2, baseWait + deptProf.waitDelta);

      const rawPlanDate = addDaysIso(addedDate, waitMean);
      const maxTerminalDate = addDaysIso(today, -2);
      const cappedPlan = rawPlanDate > maxTerminalDate ? maxTerminalDate : rawPlanDate;
      const planDateOnly = adjustDateForWeekday(cappedPlan, rand, addedDate, maxTerminalDate, 0);
      const leaveDateOnly = addDaysIso(planDateOnly, diag.avgStay);

      const makeHistEvent = (
        event: LogEventType,
        eventDate: string,
        rowTs: string,
        hospPlanDt: string | null,
        leavePlanDt: string | null,
        description: string | null,
        empId: string | null,
        wardOverride?: string | null
      ): LogEvent => ({
        facility_id: facility.id,
        event,
        event_date: eventDate,
        row_ts: rowTs,
        ehr_case_id: caseId,
        emp_id_changed: empId,
        description,
        emias_id: emiasId,
        patient_id: patientId,
        erz_number: erzNumber,
        birth,
        sex,
        refer_company_med_id: refOrg ? refOrg.id : null,
        refer_vrach_spec_name: refOrg && rand() > 0.12 ? refOrg.spec : null,
        refer_cause: `Направление на плановое лечение (${diag.code})`,
        hosp_plan_dt: hospPlanDt,
        leave_plan_dt: leavePlanDt,
        hosp_plan_department: dept.department,
        hosp_plan_bed_profile: dept.bedProfile,
        hosp_plan_diag: diag.code,
        ward_name:
          wardOverride !== undefined
            ? wardOverride
            : hospPlanDt && rand() > 0.35
            ? `Палата ${1 + (histSeq % 6)}`
            : null,
        doctor_emp_id: doc.id,
        is_first_hosp: histSeq % 5 === 0 ? 'повторная' : 'первичная',
        queue_num: queueNum,
        pay_type: pay.type,
        pay_comment_name: rand() > 0.15 ? pay.comment : null,
        vmp: isVmp ? 'Да' : 'Нет',
        vmp_group_name: isVmp ? `ВМП-группа ${14 + (deptIdx % 5)}` : null,
        vmp_num: isVmp ? `77.00.${3000 + histSeq}` : null,
        vmp_ticket_dt: isVmp ? addDaysIso(addedDate, -2) : null,
      });

      events.push(
        makeHistEvent(
          'Добавлен в ЛОГ',
          addedTs,
          addedTs,
          null,
          null,
          refOrg ? 'Первичная регистрация направления из поликлиники' : 'Самообращение в КДО',
          OPERATORS[histSeq % OPERATORS.length]
        )
      );

      const winterCancelBoost =
        bucket.monthIdx === 0 || bucket.monthIdx === 1 || bucket.monthIdx === 10 ? 0.05 : 0;
      const outcomeRoll = rand();

      // 6% removed before scheduling
      if (outcomeRoll < 0.06) {
        const delDate = adjustDateForWeekday(
          addDaysIso(addedDate, 3 + Math.floor(rand() * 6)),
          rand,
          addedDate,
          maxTerminalDate,
          0.05
        );
        const delTs = formatMskDateTime(delDate, 14, 10 + (histSeq % 40));
        events.push(
          makeHistEvent(
            'Удален из ЛОГ',
            delTs,
            delTs,
            null,
            null,
            histSeq % 3 === 0 ? 'Отказ пациента от госпитализации' : 'Госпитализация в другую клинику',
            OPERATORS[2]
          )
        );
        checklists[caseId] = buildDefaultChecklist(dept.bedProfile, gIdx, 'unscheduled');
        continue;
      }

      const hospPlanDt = formatMskDateTime(planDateOnly, 8, 30);
      const leavePlanDt = formatMskDateTime(leaveDateOnly, 12, 0);
      const plannedDate = addDaysIso(addedDate, Math.min(3, Math.max(0, Math.floor(rand() * 3))));
      const plannedTs = formatMskDateTime(
        plannedDate > planDateOnly ? addedDate : plannedDate,
        11 + Math.floor(rand() * 5),
        Math.floor(rand() * 59)
      );
      const plannedRowTs =
        histSeq % 14 === 0
          ? formatMskDateTime(addDaysIso(plannedDate, 1 + (histSeq % 3)), 8, 20)
          : plannedTs;

      events.push(
        makeHistEvent(
          'Запланирован в ЛОГ',
          plannedTs,
          plannedRowTs,
          hospPlanDt,
          leavePlanDt,
          'Назначена дата госпитализации и день операции',
          doc.id
        )
      );

      let curPlanDt = hospPlanDt;
      let curLeaveDt = leavePlanDt;
      let curPlanOnly = planDateOnly;

      // Reschedules (some cases get 2 consecutive reschedules)
      const reschedProb = seasonalLoad >= 1.14 ? deptProf.reschedChance + 0.08 : deptProf.reschedChance;
      if (rand() < reschedProb) {
        const reschedSteps = histSeq % 19 === 0 ? 2 : 1;
        for (let rs = 0; rs < reschedSteps; rs++) {
          const baseFrom = curPlanOnly;
          const shiftedOnly = adjustDateForWeekday(
            addDaysIso(baseFrom, 3 + ((histSeq + rs) % 4)),
            rand,
            baseFrom,
            maxTerminalDate,
            0
          );
          if (shiftedOnly <= curPlanOnly) continue;
          const editDate = adjustDateForWeekday(
            addDaysIso(curPlanOnly, -2),
            rand,
            plannedDate,
            shiftedOnly,
            0.05
          );
          curPlanOnly = shiftedOnly;
          curPlanDt = formatMskDateTime(shiftedOnly, 8, 30);
          curLeaveDt = formatMskDateTime(addDaysIso(shiftedOnly, diag.avgStay), 12, 0);
          const editTs = formatMskDateTime(editDate, 14 + rs, 10 + (histSeq % 40));
          events.push(
            makeHistEvent(
              'Внесены изменения',
              editTs,
              editTs,
              curPlanDt,
              curLeaveDt,
              rs === 0 ? 'Перенос даты для завершения обследований' : 'Корректировка графика оперблока',
              doc.id
            )
          );
        }
      }

      const cancelThreshold = Math.max(0.11, 0.06 + 0.13 + winterCancelBoost + deptProf.cancelAdj);
      const returnThreshold = cancelThreshold + deptProf.returnChance;

      // ~5% recovery loop: cancelled -> waitlist -> rescheduled -> admitted
      if (histSeq % 21 === 0 && curPlanOnly < addDaysIso(maxTerminalDate, -10)) {
        const cancelDate = addDaysIso(curPlanOnly, -2);
        events.push(
          makeHistEvent(
            'Отмена запланированной госпитализации',
            formatMskDateTime(cancelDate, 15, 10),
            formatMskDateTime(cancelDate, 15, 10),
            curPlanDt,
            curLeaveDt,
            'Временный медотвод (ОРВИ перед госпитализацией)',
            OPERATORS[1]
          )
        );
        events.push(
          makeHistEvent(
            'Удаление плановой даты',
            formatMskDateTime(cancelDate, 15, 30),
            formatMskDateTime(cancelDate, 15, 30),
            null,
            null,
            'Перевод в лист ожидания до выздоровления',
            doc.id,
            null
          )
        );
        const rePlanOnly = adjustDateForWeekday(
          addDaysIso(curPlanOnly, 9),
          rand,
          cancelDate,
          maxTerminalDate,
          0
        );
        const rePlanDt = formatMskDateTime(rePlanOnly, 8, 30);
        const reLeaveDt = formatMskDateTime(addDaysIso(rePlanOnly, diag.avgStay), 12, 0);
        events.push(
          makeHistEvent(
            'Запланирован в ЛОГ',
            formatMskDateTime(addDaysIso(cancelDate, 5), 11, 20),
            formatMskDateTime(addDaysIso(cancelDate, 5), 11, 20),
            rePlanDt,
            reLeaveDt,
            'Повторное планирование после выздоровления',
            doc.id
          )
        );
        events.push(
          makeHistEvent(
            'Создано обращение в ПО',
            formatMskDateTime(rePlanOnly, 8, 45),
            formatMskDateTime(rePlanOnly, 8, 45),
            rePlanDt,
            reLeaveDt,
            'Госпитализирован в плановом порядке',
            'REG_7710'
          )
        );
        checklists[caseId] = buildDefaultChecklist(dept.bedProfile, gIdx, 'ready');
        continue;
      }

      if (outcomeRoll < cancelThreshold) {
        const isLate = rand() < 0.56;
        const cancelOffset = isLate ? -(histSeq % 2) : -(3 + Math.floor(rand() * 4));
        const cancelRaw = addDaysIso(curPlanOnly, cancelOffset);
        const cancelDate = cancelRaw < addedDate ? addedDate : cancelRaw > maxTerminalDate ? maxTerminalDate : cancelRaw;
        const cancelTs = formatMskDateTime(cancelDate, 16, 15);
        events.push(
          makeHistEvent(
            'Отмена запланированной госпитализации',
            cancelTs,
            cancelTs,
            curPlanDt,
            curLeaveDt,
            isLate
              ? 'Поздняя отмена: острое заболевание перед госпитализацией'
              : histSeq % 4 === 0
              ? 'Не отвечает на звонки, неявка на осмотр'
              : 'Отказ пациента до даты госпитализации',
            OPERATORS[1]
          )
        );
        checklists[caseId] = buildDefaultChecklist(dept.bedProfile, gIdx, 'at_risk');
        continue;
      }

      if (outcomeRoll < returnThreshold) {
        const poTs = formatMskDateTime(curPlanOnly, 9, 0);
        const retTs = formatMskDateTime(curPlanOnly, 11, 30);
        events.push(
          makeHistEvent(
            'Создано обращение в ПО',
            poTs,
            poTs,
            curPlanDt,
            curLeaveDt,
            'Первичное обращение в приемное отделение',
            'REG_7710'
          )
        );
        events.push(
          makeHistEvent(
            'Вернулся в ПО',
            retTs,
            retTs,
            curPlanDt,
            curLeaveDt,
            'Противопоказания на осмотре анестезиолога',
            doc.id
          )
        );
        checklists[caseId] = buildDefaultChecklist(dept.bedProfile, gIdx, 'critical');
        continue;
      }

      // Admitted into PO
      const poTs = formatMskDateTime(curPlanOnly, 8, 45);
      events.push(
        makeHistEvent(
          'Создано обращение в ПО',
          poTs,
          poTs,
          curPlanDt,
          curLeaveDt,
          'Обследования пройдены, пациент оформлен в приемном отделении',
          'REG_7710'
        )
      );
      checklists[caseId] = buildDefaultChecklist(dept.bedProfile, gIdx, 'ready');
    }
  }

  // 2. Diverse operational cases in Nov–Dec 2026
  const TOTAL_CASES = 96;

  for (let i = 0; i < TOTAL_CASES; i++) {
    const deptIdx = i % DEPARTMENTS.length;
    const dept = DEPARTMENTS[deptIdx];
    const diagList = DIAGNOSES_BY_DEPT[dept.department];
    const diag = diagList[Math.floor(rand() * diagList.length)];
    const deptDoctors = DOCTORS.filter((d) => d.department === dept.department);
    const doc = deptDoctors[Math.floor(i / DEPARTMENTS.length) % deptDoctors.length] ?? DOCTORS[0];
    const refOrg = pickReferOrgForDepartment(dept.department, rand);
    const facility = FACILITIES[i % 4 === 0 ? 1 : 0];
    const sex: '1' | '2' = rand() > 0.48 ? '2' : '1';

    const emiasId = 7104000 + i * 19 + Math.floor(rand() * 11);
    const patientId = 940000 + i * 7;
    const lastName =
      sex === '1'
        ? LAST_NAMES_M[Math.floor(rand() * LAST_NAMES_M.length)]
        : LAST_NAMES_F[Math.floor(rand() * LAST_NAMES_F.length)];
    const init = INITIALS[Math.floor(rand() * INITIALS.length)];
    patientNames[emiasId] = `${lastName} ${init}`;

    const birthYear = 1948 + Math.floor(rand() * 52);
    const birthMonth = String(1 + Math.floor(rand() * 12)).padStart(2, '0');
    const birthDay = String(1 + Math.floor(rand() * 27)).padStart(2, '0');
    const birth = `${birthYear}-${birthMonth}-${birthDay}`;

    const payRoll = rand();
    let payIdx = 0;
    if (diag.vmpEligible && payRoll > 0.72) payIdx = 1;
    else if (payRoll > 0.88) payIdx = 2;
    else if (payRoll > 0.94) payIdx = 3;
    const pay = PAY_TYPES[payIdx];
    const isVmp = pay.type === 'ВМП';

    const caseId = makeUuid(i + 1, rand);
    const queueNum = `ЛОГ-${2400 + i}`;
    const erzNumber = rand() > 0.08 ? `770000${String(1045000 + i * 31)}` : null;

    const r = rand();
    const addedDaysAgo = 6 + Math.floor(rand() * 24);
    const addedDate = addDaysIso(today, -addedDaysAgo);
    const addedTs = formatMskDateTime(addedDate, 9 + Math.floor(rand() * 8), Math.floor(rand() * 59));

    const makeBaseEvent = (
      event: LogEventType,
      eventDate: string,
      rowTs: string,
      hospPlanDt: string | null,
      leavePlanDt: string | null,
      description: string | null,
      empId: string | null
    ): LogEvent => ({
      facility_id: facility.id,
      event,
      event_date: eventDate,
      row_ts: rowTs,
      ehr_case_id: caseId,
      emp_id_changed: empId,
      description,
      emias_id: emiasId,
      patient_id: patientId,
      erz_number: erzNumber,
      birth,
      sex,
      refer_company_med_id: refOrg.id,
      refer_vrach_spec_name: rand() > 0.12 ? refOrg.spec : null,
      refer_cause: `Направление на плановое лечение (${diag.code})`,
      hosp_plan_dt: hospPlanDt,
      leave_plan_dt: leavePlanDt,
      hosp_plan_department: dept.department,
      hosp_plan_bed_profile: dept.bedProfile,
      hosp_plan_diag: diag.code,
      ward_name: hospPlanDt && rand() > 0.35 ? `Палата ${1 + (i % 6)}` : null,
      doctor_emp_id: doc.id,
      is_first_hosp: i % 5 === 0 ? 'повторная' : 'первичная',
      queue_num: queueNum,
      pay_type: pay.type,
      pay_comment_name: rand() > 0.15 ? pay.comment : null,
      vmp: isVmp ? 'Да' : 'Нет',
      vmp_group_name: isVmp ? `ВМП-группа ${14 + (deptIdx % 5)}` : null,
      vmp_num: isVmp ? `77.00.${1100 + i}` : null,
      vmp_ticket_dt: isVmp ? addDaysIso(addedDate, -2) : null,
    });

    events.push(
      makeBaseEvent(
        'Добавлен в ЛОГ',
        addedTs,
        addedTs,
        null,
        null,
        'Первичная регистрация направления из поликлиники',
        OPERATORS[i % OPERATORS.length]
      )
    );

    if (r < 0.16) {
      const unschedProfile =
        i % 4 === 0 ? 'ready' : i % 3 === 0 ? 'on_track' : 'unscheduled';
      checklists[caseId] = buildDefaultChecklist(dept.bedProfile, i, unschedProfile);
      continue;
    }

    // Spread scheduled dates across 0..22 days so 6-week bed forecast is also populated
    const planOffset =
      r >= 0.76 && r < 0.88
        ? -Math.floor(rand() * 3)
        : i % 6 === 0
        ? 11 + Math.floor(rand() * 14)
        : Math.floor(rand() * 10);

    const planDateOnly = addDaysIso(today, planOffset);
    const leaveDateOnly = addDaysIso(planDateOnly, diag.avgStay);
    const hospPlanDt = formatMskDateTime(planDateOnly, 8, 30);
    const leavePlanDt = formatMskDateTime(leaveDateOnly, 12, 0);

    const plannedDate = addDaysIso(addedDate, 1 + Math.floor(rand() * 3));
    const plannedTs = formatMskDateTime(plannedDate, 10 + Math.floor(rand() * 6), Math.floor(rand() * 59));
    const plannedRowTs =
      i % 11 === 0
        ? formatMskDateTime(addDaysIso(plannedDate, 1), 8, 15)
        : plannedTs;

    events.push(
      makeBaseEvent(
        'Запланирован в ЛОГ',
        plannedTs,
        plannedRowTs,
        hospPlanDt,
        leavePlanDt,
        'Назначена дата госпитализации и день операции',
        doc.id
      )
    );

    let currentHospPlanDt = hospPlanDt;
    let currentLeavePlanDt = leavePlanDt;
    if (r >= 0.60 && r < 0.76) {
      const shiftedPlanOnly = addDaysIso(planDateOnly, 2 + (i % 3));
      const shiftedLeaveOnly = addDaysIso(shiftedPlanOnly, diag.avgStay);
      currentHospPlanDt = formatMskDateTime(shiftedPlanOnly, 8, 30);
      currentLeavePlanDt = formatMskDateTime(shiftedLeaveOnly, 12, 0);
      const editDate = addDaysIso(today, -1);
      const editTs = formatMskDateTime(editDate, 14, 15 + (i % 40));
      events.push(
        makeBaseEvent(
          'Внесены изменения',
          editTs,
          editTs,
          currentHospPlanDt,
          currentLeavePlanDt,
          i % 2 === 0
            ? 'Перенос даты: ожидание результатов КТ'
            : 'Перенос даты по графику операционной',
          doc.id
        )
      );
    }

    if (r >= 0.76 && r < 0.88) {
      const poDate = planOffset <= 0 ? planDateOnly : today;
      const poTs = formatMskDateTime(poDate, 8, 45);
      events.push(
        makeBaseEvent(
          'Создано обращение в ПО',
          poTs,
          poTs,
          currentHospPlanDt,
          currentLeavePlanDt,
          'Обследования пройдены, пациент оформлен в приемном отделении',
          'REG_7710'
        )
      );
      checklists[caseId] = buildDefaultChecklist(dept.bedProfile, i, 'ready');
      continue;
    }

    if (r >= 0.88 && r < 0.94) {
      const cancelDate = addDaysIso(today, -Math.floor(rand() * 2));
      const cancelTs = formatMskDateTime(cancelDate, 16, 20);
      events.push(
        makeBaseEvent(
          'Отмена запланированной госпитализации',
          cancelTs,
          cancelTs,
          currentHospPlanDt,
          currentLeavePlanDt,
          i % 2 === 0
            ? 'Поздняя отмена: острое заболевание перед госпитализацией'
            : 'Отказ пациента менее чем за 48 часов до даты',
          OPERATORS[1]
        )
      );
      if (i % 3 === 0) {
        events.push(
          makeBaseEvent(
            'Удаление плановой даты',
            formatMskDateTime(cancelDate, 16, 35),
            formatMskDateTime(cancelDate, 16, 35),
            null,
            null,
            'Возврат в лист ожидания после отмены',
            OPERATORS[1]
          )
        );
      }
      checklists[caseId] = buildDefaultChecklist(dept.bedProfile, i, 'at_risk');
      continue;
    }

    if (r >= 0.94 && r < 0.97) {
      const poTs = formatMskDateTime(addDaysIso(today, -1), 9, 10);
      events.push(
        makeBaseEvent(
          'Создано обращение в ПО',
          poTs,
          poTs,
          currentHospPlanDt,
          currentLeavePlanDt,
          'Первичное обращение в приемное отделение',
          'REG_7710'
        )
      );
      events.push(
        makeBaseEvent(
          'Вернулся в ПО',
          formatMskDateTime(addDaysIso(today, -1), 11, 40),
          formatMskDateTime(addDaysIso(today, -1), 11, 40),
          currentHospPlanDt,
          currentLeavePlanDt,
          'Противопоказания на осмотре анестезиолога: просрочена коагулограмма',
          doc.id
        )
      );
      checklists[caseId] = buildDefaultChecklist(dept.bedProfile, i, 'critical');
      continue;
    }

    if (r >= 0.97) {
      const delTs = formatMskDateTime(addDaysIso(today, -1), 15, 5);
      events.push(
        makeBaseEvent(
          'Удален из ЛОГ',
          delTs,
          delTs,
          null,
          null,
          'Госпитализация в другую клинику или отказ',
          OPERATORS[2]
        )
      );
      checklists[caseId] = buildDefaultChecklist(dept.bedProfile, i, 'unscheduled');
      continue;
    }

    const readinessRoll = rand();
    let profile: 'ready' | 'on_track' | 'at_risk' | 'critical';
    if (planOffset <= 1) {
      profile = readinessRoll < 0.45 ? 'ready' : readinessRoll < 0.72 ? 'at_risk' : 'critical';
    } else if (planOffset <= 4) {
      profile = readinessRoll < 0.35 ? 'ready' : readinessRoll < 0.65 ? 'on_track' : readinessRoll < 0.85 ? 'at_risk' : 'critical';
    } else {
      profile = readinessRoll < 0.25 ? 'ready' : readinessRoll < 0.75 ? 'on_track' : 'at_risk';
    }

    checklists[caseId] = buildDefaultChecklist(dept.bedProfile, i, profile);
  }

  // 3. Curated Edge-Case & Anomaly Test Suite (22 rich clinical & data scenarios + 2 ETL anomaly rows)
  let edgeSeq = 5000;
  const addCuratedCase = (opts: {
    name: string;
    emiasId: number;
    patientId: number;
    birth: string | null;
    sex: '1' | '2' | null;
    erz: string | null;
    deptIdx: number;
    diagIdx: number;
    doctorId: string;
    payIdx: number;
    facilityIdx?: number;
    omitVmpTicket?: boolean;
    isFirstHosp?: string;
    referOrgId: string | null;
    referSpec: string | null;
    stayDays?: number;
    checklistProfile: 'ready' | 'on_track' | 'at_risk' | 'critical' | 'unscheduled';
    customizeChecklist?: (items: PreOpCheckItem[]) => PreOpCheckItem[];
    steps: Array<{
      event: LogEventType;
      dayOffsetFromToday: number;
      hour: number;
      min: number;
      rowDelayDays?: number;
      planOffsetFromToday: number | null;
      stayDaysOverride?: number;
      wardName?: string | null;
      diagNull?: boolean;
      actor: string | null;
      desc: string | null;
    }>;
  }) => {
    edgeSeq += 1;
    const dept = DEPARTMENTS[opts.deptIdx];
    const diag = DIAGNOSES_BY_DEPT[dept.department][opts.diagIdx] ?? DIAGNOSES_BY_DEPT[dept.department][0];
    const pay = PAY_TYPES[opts.payIdx];
    const isVmp = pay.type === 'ВМП';
    const caseId = makeUuid(edgeSeq, rand);
    patientNames[opts.emiasId] = opts.name;

    const stay = opts.stayDays ?? diag.avgStay;
    const queueNum = `ЛОГ-${3100 + (edgeSeq - 5000)}`;
    const firstStepDate = addDaysIso(today, opts.steps[0].dayOffsetFromToday);

    for (const st of opts.steps) {
      const evDateOnly = addDaysIso(today, st.dayOffsetFromToday);
      const evTs = formatMskDateTime(evDateOnly, st.hour, st.min);
      const rowTs =
        st.rowDelayDays && st.rowDelayDays > 0
          ? formatMskDateTime(addDaysIso(evDateOnly, st.rowDelayDays), 9, 15)
          : evTs;
      const pOnly =
        st.planOffsetFromToday !== null ? addDaysIso(today, st.planOffsetFromToday) : null;
      const pDt = pOnly ? formatMskDateTime(pOnly, 8, 30) : null;
      const lDt = pOnly
        ? formatMskDateTime(addDaysIso(pOnly, st.stayDaysOverride ?? stay), 12, 0)
        : null;

      events.push({
        facility_id: (FACILITIES[opts.facilityIdx ?? 0] ?? FACILITIES[0]).id,
        event: st.event,
        event_date: evTs,
        row_ts: rowTs,
        ehr_case_id: caseId,
        emp_id_changed: st.actor,
        description: st.desc,
        emias_id: opts.emiasId,
        patient_id: opts.patientId,
        erz_number: opts.erz,
        birth: opts.birth,
        sex: opts.sex,
        refer_company_med_id: opts.referOrgId,
        refer_vrach_spec_name: opts.referSpec,
        refer_cause: st.diagNull
          ? 'Предварительное направление на консультацию КДО'
          : `Направление на плановое лечение (${diag.code})`,
        hosp_plan_dt: pDt,
        leave_plan_dt: lDt,
        hosp_plan_department: dept.department,
        hosp_plan_bed_profile: dept.bedProfile,
        hosp_plan_diag: st.diagNull ? null : diag.code,
        ward_name: st.wardName ?? null,
        doctor_emp_id: opts.doctorId,
        is_first_hosp: opts.isFirstHosp ?? 'первичная',
        queue_num: queueNum,
        pay_type: pay.type,
        pay_comment_name: pay.comment,
        vmp: isVmp ? 'Да' : 'Нет',
        vmp_group_name: isVmp ? `ВМП-группа ${14 + (opts.deptIdx % 5)}` : null,
        vmp_num: isVmp && !opts.omitVmpTicket ? `77.00.${4100 + (edgeSeq - 5000)}` : null,
        vmp_ticket_dt: isVmp && !opts.omitVmpTicket ? addDaysIso(firstStepDate, -2) : null,
      });
    }

    let cl = buildDefaultChecklist(dept.bedProfile, edgeSeq, opts.checklistProfile, SIMULATION_ANCHOR_ISO);
    if (opts.customizeChecklist) {
      cl = opts.customizeChecklist(cl);
    }
    checklists[caseId] = cl;
  };

  // Edge 1: Overdue planned surgery (-2 days) with incomplete labs
  addCuratedCase({
    name: 'Дорофеев А.С.',
    emiasId: 7900101,
    patientId: 990101,
    birth: '1962-03-14',
    sex: '1',
    erz: '7700009100101',
    deptIdx: 0,
    diagIdx: 0,
    doctorId: 'EMP_4012',
    payIdx: 0,
    referOrgId: 'MO_201',
    referSpec: 'Врач-хирург',
    checklistProfile: 'critical',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -14,
        hour: 10,
        min: 15,
        planOffsetFromToday: null,
        actor: 'REG_7710',
        desc: 'Первичная регистрация направления из поликлиники',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: -11,
        hour: 13,
        min: 40,
        planOffsetFromToday: -2,
        wardName: 'Палата 2',
        actor: 'EMP_4012',
        desc: 'Плановая дата операции пропущена, пациент не явился на оформление',
      },
    ],
  });

  // Edge 2: Expiring-before-surgery lab (7/7 done today, but coagulogram & ECG expire BEFORE hosp_plan_dt)
  addCuratedCase({
    name: 'Крылова Е.В.',
    emiasId: 7900102,
    patientId: 990102,
    birth: '1975-11-22',
    sex: '2',
    erz: '7700009100102',
    deptIdx: 0,
    diagIdx: 1,
    doctorId: 'EMP_4025',
    payIdx: 0,
    referOrgId: 'MO_114',
    referSpec: 'Врач общей практики',
    checklistProfile: 'ready',
    customizeChecklist: (items) =>
      items.map((it) =>
        it.id === 'chk_biochem' || it.id === 'chk_anesthesia'
          ? {
              ...it,
              status: 'done',
              completedAt: addDaysIso(today, -12),
              expiresAt: addDaysIso(today, 2), // expires in 2 days while plan is in 6 days!
            }
          : it
      ),
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -16,
        hour: 9,
        min: 20,
        planOffsetFromToday: null,
        actor: 'REG_7742',
        desc: 'Направление на плановую герниопластику',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: -10,
        hour: 11,
        min: 0,
        planOffsetFromToday: 6,
        wardName: 'Палата 4',
        actor: 'EMP_4025',
        desc: 'Обратить внимание: срок коагулограммы истекает до даты госпитализации',
      },
    ],
  });

  // Edge 3: Exact 0-day margin boundary (at_risk)
  addCuratedCase({
    name: 'Баранов Д.М.',
    emiasId: 7900103,
    patientId: 990103,
    birth: '1958-07-09',
    sex: '1',
    erz: '7700009100103',
    deptIdx: 4,
    diagIdx: 0,
    doctorId: 'EMP_4203',
    payIdx: 2,
    referOrgId: 'MO_309',
    referSpec: 'Травматолог-ортопед',
    checklistProfile: 'on_track',
    customizeChecklist: (items) =>
      items.map((it) => {
        if (it.category === 'anesthesia') {
          return { ...it, status: 'not_started', completedAt: null, expiresAt: null };
        }
        if (it.id === 'chk_imaging') {
          return { ...it, status: 'in_progress', completedAt: null, expiresAt: null };
        }
        return {
          ...it,
          status: 'done',
          completedAt: addDaysIso(today, -2),
          expiresAt: addDaysIso(today, 12),
        };
      }),
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -9,
        hour: 12,
        min: 5,
        planOffsetFromToday: null,
        actor: 'REG_7710',
        desc: 'Направление на реконструкцию артерий по ДМС',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: -7,
        hour: 15,
        min: 30,
        planOffsetFromToday: 3, // requiredDays = ceil(3/2)=2 + 1(anesthesia)=3 -> marginDays = 0!
        wardName: 'Палата 1',
        actor: 'EMP_4203',
        desc: 'Запас по сроку обследований равен 0 дней — требуется контроль анестезиолога',
      },
    ],
  });

  // Edge 4: Multi-reschedule "Ping-Pong" (6 events, 4 reschedules -> great scrollable timeline test)
  addCuratedCase({
    name: 'Тимофеева О.А.',
    emiasId: 7900104,
    patientId: 990104,
    birth: '1954-01-19',
    sex: '2',
    erz: '7700009100104',
    deptIdx: 1,
    diagIdx: 0,
    doctorId: 'EMP_4089',
    payIdx: 1,
    stayDays: 7,
    referOrgId: 'MO_309',
    referSpec: 'Травматолог-ортопед',
    checklistProfile: 'on_track',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -42,
        hour: 9,
        min: 10,
        planOffsetFromToday: null,
        actor: 'REG_7710',
        desc: 'Оформлена заявка на эндопротезирование ТБС по ВМП',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: -35,
        hour: 14,
        min: 0,
        planOffsetFromToday: -14,
        actor: 'EMP_4089',
        desc: 'Назначена первичная дата госпитализации',
      },
      {
        event: 'Внесены изменения',
        dayOffsetFromToday: -17,
        hour: 11,
        min: 20,
        planOffsetFromToday: -7,
        actor: 'EMP_4089',
        desc: 'Перенос #1: требуется санация полости рта у стоматолога',
      },
      {
        event: 'Внесены изменения',
        dayOffsetFromToday: -9,
        hour: 16,
        min: 45,
        planOffsetFromToday: -1,
        actor: 'KDO_ADMIN_04',
        desc: 'Перенос #2: корректировка графика поставки эндопротеза',
      },
      {
        event: 'Внесены изменения',
        dayOffsetFromToday: -3,
        hour: 10,
        min: 5,
        planOffsetFromToday: 5,
        wardName: 'Палата 5',
        actor: 'EMP_4089',
        desc: 'Перенос #3: повторная сдача коагулограммы после отмены антикоагулянтов',
      },
      {
        event: 'Внесены изменения',
        dayOffsetFromToday: -1,
        hour: 15,
        min: 50,
        rowDelayDays: 1,
        planOffsetFromToday: 8,
        wardName: 'Палата 3',
        actor: 'EMP_4089',
        desc: 'Перенос #4: закреплена палата 3 и согласован слот в оперблоке Б',
      },
    ],
  });

  // Edge 5: Long-wait sleeper (66 days in waitlist)
  addCuratedCase({
    name: 'Григорьев С.П.',
    emiasId: 7900105,
    patientId: 990105,
    birth: '1951-08-30',
    sex: '1',
    erz: '7700009100105',
    deptIdx: 1,
    diagIdx: 1,
    doctorId: 'EMP_4094',
    payIdx: 1,
    referOrgId: 'MO_201',
    referSpec: 'Врач-хирург',
    checklistProfile: 'at_risk',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -66,
        hour: 10,
        min: 30,
        planOffsetFromToday: null,
        actor: 'REG_7742',
        desc: 'Первичная постановка в ЛОГ по квоте ВМП',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: -50,
        hour: 12,
        min: 15,
        planOffsetFromToday: -32,
        actor: 'EMP_4094',
        desc: 'Назначена предварительная дата госпитализации',
      },
      {
        event: 'Удаление плановой даты',
        dayOffsetFromToday: -35,
        hour: 15,
        min: 0,
        planOffsetFromToday: null,
        actor: 'EMP_4094',
        desc: 'Длительная стабилизация артериального давления и подбор терапии',
      },
    ],
  });

  // Edge 6: Long-wait ready reserve candidate (38 days waiting, 7/7 checklist DONE!)
  addCuratedCase({
    name: 'Белякова Т.К.',
    emiasId: 7900106,
    patientId: 990106,
    birth: '1967-05-03',
    sex: '2',
    erz: '7700009100106',
    deptIdx: 0,
    diagIdx: 2,
    doctorId: 'EMP_4012',
    payIdx: 1,
    referOrgId: 'MO_114',
    referSpec: 'Врач общей практики',
    checklistProfile: 'ready',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -38,
        hour: 11,
        min: 5,
        planOffsetFromToday: null,
        actor: 'REG_7710',
        desc: 'Внесена в резерв отделения: все обследования пройдены заранее',
      },
    ],
  });

  // Edge 7: Full recovery loop (Cancel -> Waitlist -> Rescheduled -> Admitted to PO)
  addCuratedCase({
    name: 'Савельева Н.И.',
    emiasId: 7900107,
    patientId: 990107,
    birth: '1981-10-12',
    sex: '2',
    erz: '7700009100107',
    deptIdx: 3,
    diagIdx: 0,
    doctorId: 'EMP_4150',
    payIdx: 0,
    referOrgId: 'MO_087',
    referSpec: 'Гинеколог',
    checklistProfile: 'ready',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -29,
        hour: 9,
        min: 45,
        planOffsetFromToday: null,
        actor: 'REG_7710',
        desc: 'Направление на плановую лапароскопию',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: -25,
        hour: 14,
        min: 10,
        planOffsetFromToday: -14,
        actor: 'EMP_4150',
        desc: 'Первоначальное планирование',
      },
      {
        event: 'Отмена запланированной госпитализации',
        dayOffsetFromToday: -16,
        hour: 16,
        min: 20,
        planOffsetFromToday: -14,
        actor: 'KDO_ADMIN_04',
        desc: 'Поздняя отмена: повышение температуры перед госпитализацией',
      },
      {
        event: 'Удаление плановой даты',
        dayOffsetFromToday: -16,
        hour: 16,
        min: 35,
        planOffsetFromToday: null,
        actor: 'KDO_ADMIN_04',
        desc: 'Возвращена в лист ожидания на 2 недели',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: -7,
        hour: 11,
        min: 30,
        planOffsetFromToday: -1,
        wardName: 'Палата 2',
        actor: 'EMP_4150',
        desc: 'Повторное назначение даты после выздоровления',
      },
      {
        event: 'Создано обращение в ПО',
        dayOffsetFromToday: -1,
        hour: 8,
        min: 40,
        planOffsetFromToday: -1,
        wardName: 'Палата 2',
        actor: 'REG_7710',
        desc: 'Госпитализирована в гинекологическое отделение без замечаний',
      },
    ],
  });

  // Edge 8: Returned from PO active critical alert (ДМС, hypertensiv crisis)
  addCuratedCase({
    name: 'Королев И.Н.',
    emiasId: 7900108,
    patientId: 990108,
    birth: '1956-12-01',
    sex: '1',
    erz: '7700009100108',
    deptIdx: 4,
    diagIdx: 1,
    doctorId: 'EMP_4218',
    payIdx: 2,
    stayDays: 5,
    referOrgId: 'MO_201',
    referSpec: 'Врач-хирург',
    checklistProfile: 'critical',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -15,
        hour: 10,
        min: 0,
        planOffsetFromToday: null,
        actor: 'REG_7710',
        desc: 'Направление на каротидную эндартерэктомию по ДМС',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: -12,
        hour: 13,
        min: 20,
        planOffsetFromToday: 0,
        wardName: 'Палата 1',
        actor: 'EMP_4218',
        desc: 'Назначена госпитализация по договору ДМС',
      },
      {
        event: 'Создано обращение в ПО',
        dayOffsetFromToday: 0,
        hour: 8,
        min: 15,
        planOffsetFromToday: 0,
        wardName: 'Палата 1',
        actor: 'REG_7710',
        desc: 'Явка в приемное отделение по плану',
      },
      {
        event: 'Вернулся в ПО',
        dayOffsetFromToday: 0,
        hour: 9,
        min: 45,
        planOffsetFromToday: 0,
        wardName: 'Палата 1',
        actor: 'EMP_4218',
        desc: 'Гипертонический криз 195/110 при поступлении — отвод и возврат в КДО',
      },
    ],
  });

  // Edge 9: Returned from PO -> moved back to Waitlist
  addCuratedCase({
    name: 'Ершов М.Г.',
    emiasId: 7900109,
    patientId: 990109,
    birth: '1960-06-17',
    sex: '1',
    erz: '7700009100109',
    deptIdx: 2,
    diagIdx: 1,
    doctorId: 'EMP_4115',
    payIdx: 0,
    referOrgId: 'MO_512',
    referSpec: 'Уролог',
    checklistProfile: 'at_risk',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -18,
        hour: 11,
        min: 10,
        planOffsetFromToday: null,
        actor: 'REG_7742',
        desc: 'Направление на плановую операцию в урологии',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: -14,
        hour: 15,
        min: 0,
        planOffsetFromToday: -2,
        actor: 'EMP_4115',
        desc: 'Назначена операция',
      },
      {
        event: 'Создано обращение в ПО',
        dayOffsetFromToday: -2,
        hour: 8,
        min: 30,
        planOffsetFromToday: -2,
        actor: 'REG_7710',
        desc: 'Оформление в приемном отделении',
      },
      {
        event: 'Вернулся в ПО',
        dayOffsetFromToday: -2,
        hour: 10,
        min: 50,
        planOffsetFromToday: -2,
        actor: 'EMP_4115',
        desc: 'Выявлено МНО 3.4 — временный отвод',
      },
      {
        event: 'Удаление плановой даты',
        dayOffsetFromToday: -2,
        hour: 12,
        min: 5,
        planOffsetFromToday: null,
        actor: 'EMP_4115',
        desc: 'Переведен в лист ожидания до нормализации коагулограммы',
      },
    ],
  });

  // Edge 10..14: OR Overbooking spike on today + 2 in Хирургия №1 (pushes > 5 daily OR slots -> ОП-6, ОП-7!)
  const spikePatients = [
    { name: 'Фролов В.Р.', emias: 7900110, birth: '1971-04-08', sex: '1' as const, prof: 'ready' as const, doc: 'EMP_4012' },
    { name: 'Гаврилова М.Г.', emias: 7900111, birth: '1969-09-25', sex: '2' as const, prof: 'ready' as const, doc: 'EMP_4025' },
    { name: 'Романов А.С.', emias: 7900112, birth: '1983-02-11', sex: '1' as const, prof: 'on_track' as const, doc: 'EMP_4012' },
    { name: 'Чернова О.А.', emias: 7900113, birth: '1959-11-04', sex: '2' as const, prof: 'critical' as const, doc: 'EMP_4025' },
    { name: 'Медведев И.Н.', emias: 7900114, birth: '1965-01-27', sex: '1' as const, prof: 'at_risk' as const, doc: 'EMP_4012' },
    { name: 'Киселева Е.В.', emias: 7900115, birth: '1978-07-19', sex: '2' as const, prof: 'ready' as const, doc: 'EMP_4025' },
  ];
  spikePatients.forEach((sp, idx) => {
    addCuratedCase({
      name: sp.name,
      emiasId: sp.emias,
      patientId: 990110 + idx,
      birth: sp.birth,
      sex: sp.sex,
      erz: `77000091001${10 + idx}`,
      deptIdx: 0,
      diagIdx: idx % 3,
      doctorId: sp.doc,
      payIdx: idx === 5 ? 1 : 0,
      stayDays: 5,
      referOrgId: 'MO_201',
      referSpec: 'Врач-хирург',
      checklistProfile: sp.prof,
      steps: [
        {
          event: 'Добавлен в ЛОГ',
          dayOffsetFromToday: -10 - idx,
          hour: 10,
          min: 15,
          planOffsetFromToday: null,
          actor: 'REG_7710',
          desc: 'Направление в хирургическое отделение №1',
        },
        {
          event: 'Запланирован в ЛОГ',
          dayOffsetFromToday: -5,
          hour: 14,
          min: 10 + idx * 5,
          planOffsetFromToday: 2,
          wardName: `Палата ${1 + (idx % 4)}`,
          actor: sp.doc,
          desc: 'Пиковая запись в оперблок А на 10.12',
        },
      ],
    });
  });

  // Edge 15..16: Extra Trauma cases on today + 3 (pushes Trauma > 4 OR slots with risk candidates for swapSlotWithReserve)
  addCuratedCase({
    name: 'Власов С.П.',
    emiasId: 7900116,
    patientId: 990116,
    birth: '1957-03-21',
    sex: '1',
    erz: '7700009100116',
    deptIdx: 1,
    diagIdx: 0,
    doctorId: 'EMP_4089',
    payIdx: 1,
    stayDays: 7,
    referOrgId: 'MO_309',
    referSpec: 'Травматолог-ортопед',
    checklistProfile: 'critical',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -19,
        hour: 9,
        min: 30,
        planOffsetFromToday: null,
        actor: 'REG_7742',
        desc: 'Эндопротезирование ТБС по ВМП',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: -12,
        hour: 12,
        min: 40,
        planOffsetFromToday: 3,
        wardName: 'Палата 2',
        actor: 'EMP_4089',
        desc: 'Срок анализов критический — возможна замена на резерв',
      },
    ],
  });

  // Ready trauma reserve candidate for that swap
  addCuratedCase({
    name: 'Ильина Д.М.',
    emiasId: 7900117,
    patientId: 990117,
    birth: '1972-12-06',
    sex: '2',
    erz: '7700009100117',
    deptIdx: 1,
    diagIdx: 2,
    doctorId: 'EMP_4094',
    payIdx: 0,
    referOrgId: 'MO_309',
    referSpec: 'Травматолог-ортопед',
    checklistProfile: 'ready',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -21,
        hour: 11,
        min: 20,
        planOffsetFromToday: null,
        actor: 'REG_7710',
        desc: 'Артроскопия коленного сустава, полный пакет анализов готов',
      },
    ],
  });

  // Edge 17 & 18: Same patient (same emias_id 7900118) with TWO distinct ehr_case_id episodes (primary admitted + repeat active)
  addCuratedCase({
    name: 'Зуев А.С.',
    emiasId: 7900118,
    patientId: 990118,
    birth: '1963-05-15',
    sex: '1',
    erz: '7700009100118',
    deptIdx: 1,
    diagIdx: 1,
    doctorId: 'EMP_4089',
    payIdx: 1,
    isFirstHosp: 'первичная',
    referOrgId: 'MO_309',
    referSpec: 'Травматолог-ортопед',
    checklistProfile: 'ready',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -34,
        hour: 10,
        min: 0,
        planOffsetFromToday: null,
        actor: 'REG_7710',
        desc: 'Этап 1: эндопротезирование левого коленного сустава',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: -30,
        hour: 13,
        min: 0,
        planOffsetFromToday: -20,
        wardName: 'Палата 4',
        actor: 'EMP_4089',
        desc: 'Назначена дата первого этапа',
      },
      {
        event: 'Создано обращение в ПО',
        dayOffsetFromToday: -20,
        hour: 8,
        min: 45,
        planOffsetFromToday: -20,
        wardName: 'Палата 4',
        actor: 'REG_7710',
        desc: 'Первый этап успешно выполнен',
      },
    ],
  });

  addCuratedCase({
    name: 'Зуев А.С.',
    emiasId: 7900118,
    patientId: 990118,
    birth: '1963-05-15',
    sex: '1',
    erz: '7700009100118',
    deptIdx: 1,
    diagIdx: 1,
    doctorId: 'EMP_4089',
    payIdx: 1,
    isFirstHosp: 'повторная',
    referOrgId: 'MO_309',
    referSpec: 'Травматолог-ортопед',
    checklistProfile: 'on_track',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -5,
        hour: 11,
        min: 30,
        planOffsetFromToday: null,
        actor: 'EMP_4089',
        desc: 'Этап 2 (повторная госпитализация): правый коленный сустав',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: -4,
        hour: 14,
        min: 15,
        planOffsetFromToday: 7,
        wardName: 'Палата 4',
        actor: 'EMP_4089',
        desc: 'Назначена плановая дата второго этапа',
      },
    ],
  });

  // Edge 19: Age extremes — 19 y.o. fast-track + 89 y.o. 12-day stay
  addCuratedCase({
    name: 'Ткачев Д.М.',
    emiasId: 7900119,
    patientId: 990119,
    birth: '2007-04-12',
    sex: '1',
    erz: '7700009100119',
    deptIdx: 0,
    diagIdx: 1,
    doctorId: 'EMP_4025',
    payIdx: 3,
    stayDays: 2,
    referOrgId: null,
    referSpec: null,
    checklistProfile: 'ready',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: 0,
        hour: 8,
        min: 50,
        planOffsetFromToday: null,
        actor: 'REG_7710',
        desc: 'Самообращение (платно), экстренно-плановое оформление день в день',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: 0,
        hour: 9,
        min: 15,
        planOffsetFromToday: 0,
        wardName: 'Палата 6',
        actor: 'EMP_4025',
        desc: 'Ожидание 0 дней, быстрая выписка через 2 дня',
      },
      {
        event: 'Создано обращение в ПО',
        dayOffsetFromToday: 0,
        hour: 10,
        min: 0,
        planOffsetFromToday: 0,
        wardName: 'Палата 6',
        actor: 'REG_7710',
        desc: 'Оформлен в день обращения',
      },
    ],
  });

  addCuratedCase({
    name: 'Пономарева А.С.',
    emiasId: 7900120,
    patientId: 990120,
    birth: '1937-09-18',
    sex: '2',
    erz: '7700009100120',
    deptIdx: 4,
    diagIdx: 0,
    doctorId: 'EMP_4203',
    payIdx: 1,
    stayDays: 12,
    referOrgId: 'MO_114',
    referSpec: 'Врач общей практики',
    checklistProfile: 'on_track',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -12,
        hour: 10,
        min: 20,
        planOffsetFromToday: null,
        actor: 'REG_7742',
        desc: 'Возрастная пациентка (89 лет), ВМП, расширенное предоперационное наблюдение',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: -8,
        hour: 15,
        min: 40,
        planOffsetFromToday: 4,
        wardName: 'Палата 1',
        actor: 'EMP_4203',
        desc: 'Запланировано 12 койко-дней с учетом послеоперационного восстановления',
      },
    ],
  });

  // Edge 20: Expensive VMP late cancellation (<48h) + retro-edit anomaly (+4d row_ts)
  addCuratedCase({
    name: 'Воронов К.А.',
    emiasId: 7900121,
    patientId: 990121,
    birth: '1959-02-28',
    sex: '1',
    erz: '7700009100121',
    deptIdx: 1,
    diagIdx: 0,
    doctorId: 'EMP_4094',
    payIdx: 1,
    stayDays: 7,
    referOrgId: 'MO_309',
    referSpec: 'Травматолог-ортопед',
    checklistProfile: 'at_risk',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -18,
        hour: 9,
        min: 30,
        planOffsetFromToday: null,
        actor: 'REG_7710',
        desc: 'ВМП эндопротезирование',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: -15,
        hour: 12,
        min: 0,
        rowDelayDays: 4, // retro-entry anomaly!
        planOffsetFromToday: 1,
        wardName: 'Палата 3',
        actor: 'EMP_4094',
        desc: 'Ретроспективная запись в ЛОГ с задержкой 4 дня',
      },
      {
        event: 'Отмена запланированной госпитализации',
        dayOffsetFromToday: 0,
        hour: 8,
        min: 40,
        planOffsetFromToday: 1,
        actor: 'KDO_ADMIN_04',
        desc: 'Поздняя отмена ВМП за 24 часа до операции: повышение СРБ и лейкоцитоз',
      },
    ],
  });

  // Edge 21: Nullable fields & missing MKB-10 anomaly (self-referral, missing birth/sex/erz/diag)
  addCuratedCase({
    name: 'Пациент (неполные данные ЕРЗ)',
    emiasId: 7900122,
    patientId: 990122,
    birth: null,
    sex: null,
    erz: null,
    deptIdx: 2,
    diagIdx: 0,
    doctorId: 'EMP_4128',
    payIdx: 3,
    referOrgId: null,
    referSpec: null,
    checklistProfile: 'unscheduled',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -3,
        hour: 17,
        min: 15,
        planOffsetFromToday: null,
        diagNull: true,
        actor: null,
        desc: 'Аномалия карты: не заполнены ЕРЗ, дата рождения, пол и код МКБ-10',
      },
    ],
  });

  // Edge 22: Long-horizon future scheduled case (week 4 bed forecast)
  addCuratedCase({
    name: 'Лазарева В.Р.',
    emiasId: 7900123,
    patientId: 990123,
    birth: '1977-08-05',
    sex: '2',
    erz: '7700009100123',
    deptIdx: 3,
    diagIdx: 1,
    doctorId: 'EMP_4162',
    payIdx: 0,
    stayDays: 4,
    referOrgId: 'MO_087',
    referSpec: 'Гинеколог',
    checklistProfile: 'on_track',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -4,
        hour: 11,
        min: 45,
        planOffsetFromToday: null,
        actor: 'REG_7742',
        desc: 'Плановое направление на конец декабря',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: -2,
        hour: 14,
        min: 30,
        planOffsetFromToday: 21,
        wardName: 'Палата 5',
        actor: 'EMP_4162',
        desc: 'Горизонт планирования 3 недели вперед',
      },
    ],
  });

  // Edge 23: Extreme 68-day wait scheduled VMP case (populates 60+ wait distribution bin)
  addCuratedCase({
    name: 'Соболев Е.В.',
    emiasId: 7900124,
    patientId: 990124,
    birth: '1953-11-11',
    sex: '1',
    erz: '7700009100124',
    deptIdx: 1,
    diagIdx: 0,
    doctorId: 'EMP_4089',
    payIdx: 1,
    stayDays: 7,
    referOrgId: 'MO_309',
    referSpec: 'Травматолог-ортопед',
    checklistProfile: 'on_track',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -60,
        hour: 10,
        min: 15,
        planOffsetFromToday: null,
        actor: 'REG_7710',
        desc: 'Первичная заявка ВМП, длительное ожидание квоты',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: -4,
        hour: 15,
        min: 20,
        planOffsetFromToday: 8,
        wardName: 'Палата 3',
        actor: 'EMP_4089',
        desc: 'Квота ВМП согласована, назначена дата через 68 дней от постановки',
      },
    ],
  });

  // Edge 24 & 25: Distant scheduled cases in Jan 2027 (weeks 5 and 6 of bed forecast)
  addCuratedCase({
    name: 'Никитина И.Н.',
    emiasId: 7900125,
    patientId: 990125,
    birth: '1970-06-22',
    sex: '2',
    erz: '7700009100125',
    deptIdx: 2,
    diagIdx: 0,
    doctorId: 'EMP_4115',
    payIdx: 1,
    stayDays: 5,
    referOrgId: 'MO_512',
    referSpec: 'Уролог',
    checklistProfile: 'on_track',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -6,
        hour: 12,
        min: 10,
        planOffsetFromToday: null,
        actor: 'REG_7742',
        desc: 'Плановая ДЛТ в январе после праздников',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: -1,
        hour: 11,
        min: 45,
        planOffsetFromToday: 30,
        wardName: 'Палата 2',
        actor: 'EMP_4115',
        desc: 'Плановая госпитализация на 5-ю неделю горизонта',
      },
    ],
  });

  addCuratedCase({
    name: 'Калинин О.А.',
    emiasId: 7900126,
    patientId: 990126,
    birth: '1964-02-09',
    sex: '1',
    erz: '7700009100126',
    deptIdx: 4,
    diagIdx: 2,
    doctorId: 'EMP_4203',
    payIdx: 0,
    stayDays: 4,
    referOrgId: 'MO_201',
    referSpec: 'Врач-хирург',
    checklistProfile: 'on_track',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -3,
        hour: 14,
        min: 5,
        planOffsetFromToday: null,
        actor: 'REG_7710',
        desc: 'Плановая флебэктомия на середину января',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: 0,
        hour: 9,
        min: 15,
        planOffsetFromToday: 36,
        wardName: 'Палата 1',
        actor: 'EMP_4203',
        desc: 'Плановая госпитализация на 6-ю неделю горизонта',
      },
    ],
  });

  // Edge 26..33: Cross-facility parallel queues (same emias_id in both 1042 & 1088)
  const crossFacilityPairs = [
    {
      name: 'Пахомов И.С.',
      emiasId: 7900127,
      patientId: 990127,
      birth: '1966-04-12',
      sex: '1' as const,
      deptIdx: 0,
      diagIdx: 0,
      docA: 'EMP_4012',
      docB: 'EMP_4025',
      referOrgId: 'MO_201',
      referSpec: 'Врач-хирург',
      planA: 4,
      planB: 6 as number | null,
    },
    {
      name: 'Смирнова Т.Л.',
      emiasId: 7900128,
      patientId: 990128,
      birth: '1959-08-23',
      sex: '2' as const,
      deptIdx: 1,
      diagIdx: 1,
      docA: 'EMP_4089',
      docB: 'EMP_4094',
      referOrgId: 'MO_309',
      referSpec: 'Травматолог-ортопед',
      planA: 5,
      planB: null as number | null,
    },
    {
      name: 'Григорьев Н.В.',
      emiasId: 7900129,
      patientId: 990129,
      birth: '1961-10-03',
      sex: '1' as const,
      deptIdx: 2,
      diagIdx: 0,
      docA: 'EMP_4115',
      docB: 'EMP_4128',
      referOrgId: 'MO_512',
      referSpec: 'Уролог',
      planA: 7,
      planB: 9 as number | null,
    },
    {
      name: 'Александрова М.П.',
      emiasId: 7900130,
      patientId: 990130,
      birth: '1979-03-17',
      sex: '2' as const,
      deptIdx: 3,
      diagIdx: 0,
      docA: 'EMP_4150',
      docB: 'EMP_4162',
      referOrgId: 'MO_087',
      referSpec: 'Гинеколог',
      planA: 3,
      planB: null as number | null,
    },
  ];

  crossFacilityPairs.forEach((cf, idx) => {
    addCuratedCase({
      name: cf.name,
      emiasId: cf.emiasId,
      patientId: cf.patientId,
      birth: cf.birth,
      sex: cf.sex,
      erz: `7700009100${127 + idx}`,
      deptIdx: cf.deptIdx,
      diagIdx: cf.diagIdx,
      doctorId: cf.docA,
      payIdx: 0,
      facilityIdx: 0,
      referOrgId: cf.referOrgId,
      referSpec: cf.referSpec,
      checklistProfile: 'on_track',
      steps: [
        {
          event: 'Добавлен в ЛОГ',
          dayOffsetFromToday: -10 - idx,
          hour: 10,
          min: 20,
          planOffsetFromToday: null,
          actor: 'REG_7710',
          desc: 'Направление в Корпус 1 (1042)',
        },
        {
          event: 'Запланирован в ЛОГ',
          dayOffsetFromToday: -5,
          hour: 13,
          min: 10,
          planOffsetFromToday: cf.planA,
          wardName: `Палата ${1 + idx}`,
          actor: cf.docA,
          desc: 'Запланирована дата в Корпусе 1',
        },
      ],
    });

    addCuratedCase({
      name: cf.name,
      emiasId: cf.emiasId,
      patientId: cf.patientId,
      birth: cf.birth,
      sex: cf.sex,
      erz: `7700009100${127 + idx}`,
      deptIdx: (cf.deptIdx + 1) % 5,
      diagIdx: cf.diagIdx,
      doctorId: cf.docB,
      payIdx: 0,
      facilityIdx: 1,
      referOrgId: 'MO_114',
      referSpec: 'Врач общей практики',
      checklistProfile: cf.planB !== null ? 'at_risk' : 'unscheduled',
      steps:
        cf.planB !== null
          ? [
              {
                event: 'Добавлен в ЛОГ',
                dayOffsetFromToday: -8 - idx,
                hour: 11,
                min: 40,
                planOffsetFromToday: null,
                actor: 'REG_7742',
                desc: 'Параллельная регистрация в Корпус 2 (смежное отделение)',
              },
              {
                event: 'Запланирован в ЛОГ',
                dayOffsetFromToday: -3,
                hour: 15,
                min: 25,
                planOffsetFromToday: cf.planB,
                wardName: `Палата ${2 + idx}`,
                actor: cf.docB,
                desc: 'Дублирующая запись на плановую дату в Корпусе 2',
              },
            ]
          : [
              {
                event: 'Добавлен в ЛОГ',
                dayOffsetFromToday: -6 - idx,
                hour: 14,
                min: 5,
                planOffsetFromToday: null,
                actor: 'REG_7742',
                desc: 'Параллельная очередь в Корпусе 2 без плановой даты',
              },
            ],
    });
  });

  // Edge 34..39: Repeat hospitalizations over 12m (same emias_id across time)
  addCuratedCase({
    name: 'Кудрявцев В.П.',
    emiasId: 7900131,
    patientId: 990131,
    birth: '1957-09-14',
    sex: '1',
    erz: '7700009100131',
    deptIdx: 4,
    diagIdx: 0,
    doctorId: 'EMP_4203',
    payIdx: 1,
    isFirstHosp: 'первичная',
    referOrgId: 'MO_201',
    referSpec: 'Врач-хирург',
    checklistProfile: 'ready',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -125,
        hour: 10,
        min: 10,
        planOffsetFromToday: null,
        actor: 'REG_7710',
        desc: 'Этап 1: ангиопластика правой нижней конечности',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: -115,
        hour: 14,
        min: 0,
        planOffsetFromToday: -102,
        wardName: 'Палата 2',
        actor: 'EMP_4203',
        desc: 'Назначен первый этап ВМП',
      },
      {
        event: 'Создано обращение в ПО',
        dayOffsetFromToday: -102,
        hour: 8,
        min: 40,
        planOffsetFromToday: -102,
        wardName: 'Палата 2',
        actor: 'REG_7710',
        desc: 'Выполнен первый этап лечения',
      },
    ],
  });

  addCuratedCase({
    name: 'Кудрявцев В.П.',
    emiasId: 7900131,
    patientId: 990131,
    birth: '1957-09-14',
    sex: '1',
    erz: '7700009100131',
    deptIdx: 4,
    diagIdx: 1,
    doctorId: 'EMP_4218',
    payIdx: 1,
    isFirstHosp: 'повторная',
    referOrgId: 'MO_114',
    referSpec: 'Врач общей практики',
    checklistProfile: 'on_track',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -9,
        hour: 11,
        min: 15,
        planOffsetFromToday: null,
        actor: 'EMP_4218',
        desc: 'Повторное обращение через 4 месяца: стеноз сонной артерии',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: -5,
        hour: 16,
        min: 0,
        planOffsetFromToday: 5,
        wardName: 'Палата 1',
        actor: 'EMP_4218',
        desc: 'Запланирован второй этап ВМП',
      },
    ],
  });

  addCuratedCase({
    name: 'Матвеев Р.К.',
    emiasId: 7900133,
    patientId: 990133,
    birth: '1968-01-29',
    sex: '1',
    erz: '7700009100133',
    deptIdx: 0,
    diagIdx: 2,
    doctorId: 'EMP_4012',
    payIdx: 1,
    isFirstHosp: 'первичная',
    referOrgId: 'MO_201',
    referSpec: 'Врач-хирург',
    checklistProfile: 'ready',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -82,
        hour: 9,
        min: 30,
        planOffsetFromToday: null,
        actor: 'REG_7710',
        desc: 'Первичная операция грыжесечения',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: -75,
        hour: 12,
        min: 45,
        planOffsetFromToday: -64,
        wardName: 'Палата 3',
        actor: 'EMP_4012',
        desc: 'Плановая операция',
      },
      {
        event: 'Создано обращение в ПО',
        dayOffsetFromToday: -64,
        hour: 8,
        min: 30,
        planOffsetFromToday: -64,
        wardName: 'Палата 3',
        actor: 'REG_7710',
        desc: 'Госпитализирован в плановом порядке',
      },
    ],
  });

  addCuratedCase({
    name: 'Матвеев Р.К.',
    emiasId: 7900133,
    patientId: 990133,
    birth: '1968-01-29',
    sex: '1',
    erz: '7700009100133',
    deptIdx: 0,
    diagIdx: 0,
    doctorId: 'EMP_4025',
    payIdx: 0,
    isFirstHosp: 'повторная',
    referOrgId: 'MO_087',
    referSpec: 'Гинеколог', // intentional non-profile referral anomaly
    checklistProfile: 'ready',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -7,
        hour: 13,
        min: 20,
        planOffsetFromToday: null,
        actor: 'REG_7742',
        desc: 'Повторное направление (ошибочно указан профиль направившего врача)',
      },
    ],
  });

  // Edge 40..42: VMP cases missing vmp_num / vmp_ticket_dt (data integrity anomaly)
  addCuratedCase({
    name: 'Журавлев П.О.',
    emiasId: 7900134,
    patientId: 990134,
    birth: '1962-07-11',
    sex: '1',
    erz: '7700009100134',
    deptIdx: 4,
    diagIdx: 1,
    doctorId: 'EMP_4203',
    payIdx: 1,
    omitVmpTicket: true,
    referOrgId: 'MO_201',
    referSpec: 'Врач-хирург',
    checklistProfile: 'on_track',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -11,
        hour: 10,
        min: 50,
        planOffsetFromToday: null,
        actor: 'REG_7710',
        desc: 'ВМП без привязанного номера талона',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: -4,
        hour: 14,
        min: 10,
        planOffsetFromToday: 5,
        wardName: 'Палата 2',
        actor: 'EMP_4203',
        desc: 'Дата операции назначена до присвоения номера талона ВМП',
      },
    ],
  });

  addCuratedCase({
    name: 'Родионова Е.А.',
    emiasId: 7900135,
    patientId: 990135,
    birth: '1976-12-19',
    sex: '2',
    erz: '7700009100135',
    deptIdx: 3,
    diagIdx: 0,
    doctorId: 'EMP_4150',
    payIdx: 1,
    omitVmpTicket: true,
    referOrgId: 'MO_087',
    referSpec: 'Гинеколог',
    checklistProfile: 'at_risk',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -10,
        hour: 12,
        min: 15,
        planOffsetFromToday: null,
        actor: 'REG_7742',
        desc: 'Заявка ВМП без даты талона в МИС',
      },
      {
        event: 'Запланирован в ЛОГ',
        dayOffsetFromToday: -3,
        hour: 15,
        min: 30,
        planOffsetFromToday: 4,
        wardName: 'Палата 4',
        actor: 'EMP_4150',
        desc: 'Необходимо подтвердить номер квоты ВМП до госпитализации',
      },
    ],
  });

  addCuratedCase({
    name: 'Карпов Б.И.',
    emiasId: 7900136,
    patientId: 990136,
    birth: '1955-03-04',
    sex: '1',
    erz: '7700009100136',
    deptIdx: 1,
    diagIdx: 0,
    doctorId: 'EMP_4094',
    payIdx: 1,
    omitVmpTicket: true,
    referOrgId: 'MO_309',
    referSpec: 'Травматолог-ортопед',
    checklistProfile: 'unscheduled',
    steps: [
      {
        event: 'Добавлен в ЛОГ',
        dayOffsetFromToday: -14,
        hour: 9,
        min: 40,
        planOffsetFromToday: null,
        actor: 'REG_7710',
        desc: 'Ожидание талона ВМП на эндопротезирование',
      },
    ],
  });

  // 4. Two malformed ETL stream anomaly rows (missing ehr_case_id / emias_id) visible in DataMartInspectorView
  events.push({
    facility_id: FACILITIES[1].id,
    event: 'Добавлен в ЛОГ',
    event_date: formatMskDateTime(addDaysIso(today, -1), 18, 42),
    row_ts: formatMskDateTime(today, 9, 5),
    ehr_case_id: null,
    emp_id_changed: null,
    description: 'Аномалия выгрузки: отсутствует ehr_case_id при передаче из МИС',
    emias_id: null,
    patient_id: null,
    erz_number: null,
    birth: null,
    sex: null,
    refer_company_med_id: 'MO_512',
    refer_vrach_spec_name: null,
    refer_cause: 'Технический черновик без идентификатора случая',
    hosp_plan_dt: null,
    leave_plan_dt: null,
    hosp_plan_department: 'Урологическое отделение',
    hosp_plan_bed_profile: 'Урология',
    hosp_plan_diag: 'N20.0',
    ward_name: null,
    doctor_emp_id: 'EMP_4115',
    is_first_hosp: null,
    queue_num: null,
    pay_type: null,
    pay_comment_name: null,
    vmp: 'Нет',
    vmp_group_name: null,
    vmp_num: null,
    vmp_ticket_dt: null,
  });

  events.push({
    facility_id: FACILITIES[0].id,
    event: 'Внесены изменения',
    event_date: formatMskDateTime(addDaysIso(today, -2), 19, 10),
    row_ts: formatMskDateTime(today, 8, 12),
    ehr_case_id: null,
    emp_id_changed: 'REG_7742',
    description: 'Аномалия выгрузки: пакет обновления без связки ehr_case_id',
    emias_id: 7900199,
    patient_id: 990199,
    erz_number: '7700009100199',
    birth: '1980-01-10',
    sex: '1',
    refer_company_med_id: 'MO_201',
    refer_vrach_spec_name: 'Врач-хирург',
    refer_cause: 'Коррекция направления вне привязанного случая',
    hosp_plan_dt: null,
    leave_plan_dt: null,
    hosp_plan_department: 'Хирургическое отделение №1',
    hosp_plan_bed_profile: 'Абдоминальная хирургия',
    hosp_plan_diag: 'K80.2',
    ward_name: null,
    doctor_emp_id: 'EMP_4012',
    is_first_hosp: 'первичная',
    queue_num: 'ЛОГ-ERR-02',
    pay_type: 'ОМС',
    pay_comment_name: 'Территориальный фонд ОМС',
    vmp: 'Нет',
    vmp_group_name: null,
    vmp_num: null,
    vmp_ticket_dt: null,
  });

  return { events, checklists, patientNames };
}

export function generateNextLiveEvent(
  cases: PatientCase[],
  scenario: SimulationScenario,
  simNowIso: string,
  seq: number,
  facilityId?: number
): {
  event: LogEvent;
  newPatientName?: { emiasId: number; name: string };
  newChecklist?: { caseId: string; checklist: PreOpCheckItem[] };
} {
  const seedHash =
    simNowIso.split('').reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0, 0) +
    seq * 48271;
  const rand = seededRandom(Math.abs(seedHash) + 1);
  const today = simNowIso.slice(0, 10);
  const ts = simNowIso;

  const scenarioWeights: Record<
    SimulationScenario,
    { newAdd: number; schedule: number; admit: number; reschedule: number; cancel: number }
  > = {
    normal: { newAdd: 0.25, schedule: 0.28, admit: 0.24, reschedule: 0.15, cancel: 0.08 },
    surge: { newAdd: 0.42, schedule: 0.32, admit: 0.12, reschedule: 0.1, cancel: 0.04 },
    late_cancellations: { newAdd: 0.12, schedule: 0.15, admit: 0.15, reschedule: 0.23, cancel: 0.35 },
    diagnostic_bottleneck: { newAdd: 0.15, schedule: 0.2, admit: 0.12, reschedule: 0.41, cancel: 0.12 },
  };

  const w = scenarioWeights[scenario];
  const roll = rand();

  const unscheduledCases = cases.filter(
    (c) => c.latestEvent === 'Добавлен в ЛОГ' || c.latestEvent === 'Удаление плановой даты'
  );
  const scheduledCases = cases.filter(
    (c) => c.latestEvent === 'Запланирован в ЛОГ' || c.latestEvent === 'Внесены изменения'
  );
  const readyScheduled = scheduledCases.filter((c) => c.readiness.level === 'ready');
  const riskScheduled = scheduledCases.filter(
    (c) => c.readiness.level === 'at_risk' || c.readiness.level === 'critical'
  );

  if (roll < w.admit && readyScheduled.length > 0) {
    const target = readyScheduled[Math.floor(rand() * readyScheduled.length)];
    const lastEv = target.events[target.events.length - 1];
    return {
      event: {
        ...lastEv,
        event: 'Создано обращение в ПО',
        event_date: ts,
        row_ts: ts,
        emp_id_changed: 'REG_7710',
        description: 'Пациент подготовлен и оформлен в ПО',
      },
    };
  }

  if (roll < w.admit + w.cancel && scheduledCases.length > 0) {
    const pool = riskScheduled.length > 0 ? riskScheduled : scheduledCases;
    const target = pool[Math.floor(rand() * pool.length)];
    const lastEv = target.events[target.events.length - 1];
    return {
      event: {
        ...lastEv,
        event: 'Отмена запланированной госпитализации',
        event_date: ts,
        row_ts: ts,
        emp_id_changed: 'KDO_ADMIN_04',
        description:
          scenario === 'late_cancellations'
            ? 'Поздняя отмена: не сданы анализы за 48 часов до даты'
            : 'Отмена госпитализации по медицинским показаниям',
      },
    };
  }

  if (roll < w.admit + w.cancel + w.reschedule && scheduledCases.length > 0) {
    const pool = riskScheduled.length > 0 ? riskScheduled : scheduledCases;
    const target = pool[Math.floor(rand() * pool.length)];
    const lastEv = target.events[target.events.length - 1];
    const currentPlan = target.hosp_plan_dt ? target.hosp_plan_dt.slice(0, 10) : today;
    const newPlan = addDaysIso(currentPlan, 2 + Math.floor(rand() * 3));
    const stay = target.plannedStayDays ?? 4;
    return {
      event: {
        ...lastEv,
        event: 'Внесены изменения',
        event_date: ts,
        row_ts: ts,
        hosp_plan_dt: formatMskDateTime(newPlan, 8, 30),
        leave_plan_dt: formatMskDateTime(addDaysIso(newPlan, stay), 12, 0),
        emp_id_changed: target.doctor_emp_id ?? 'EMP_4012',
        description: 'Перенос даты для завершения обследований',
      },
    };
  }

  if (roll < w.admit + w.cancel + w.reschedule + w.schedule && unscheduledCases.length > 0) {
    const target = unscheduledCases[Math.floor(rand() * unscheduledCases.length)];
    const lastEv = target.events[target.events.length - 1];
    const planDate = addDaysIso(today, 2 + Math.floor(rand() * 8));
    const stay = target.plannedStayDays ?? 4;
    return {
      event: {
        ...lastEv,
        event: 'Запланирован в ЛОГ',
        event_date: ts,
        row_ts: ts,
        hosp_plan_dt: formatMskDateTime(planDate, 8, 30),
        leave_plan_dt: formatMskDateTime(addDaysIso(planDate, stay), 12, 0),
        emp_id_changed: target.doctor_emp_id ?? 'EMP_4012',
        description: 'Назначена плановая дата госпитализации',
      },
    };
  }

  const deptIdx = Math.floor(rand() * DEPARTMENTS.length);
  const dept = DEPARTMENTS[deptIdx];
  const diagList = DIAGNOSES_BY_DEPT[dept.department];
  const diag = diagList[Math.floor(rand() * diagList.length)];
  const deptDoctors = DOCTORS.filter((d) => d.department === dept.department);
  const doc = deptDoctors[Math.floor(rand() * deptDoctors.length)] ?? DOCTORS[0];
  const refOrg = pickReferOrgForDepartment(dept.department, rand);
  const sex: '1' | '2' = rand() > 0.5 ? '2' : '1';
  const emiasId = 7200000 + seq * 13 + Math.floor(rand() * 9);
  const lastName =
    sex === '1'
      ? LAST_NAMES_M[Math.floor(rand() * LAST_NAMES_M.length)]
      : LAST_NAMES_F[Math.floor(rand() * LAST_NAMES_F.length)];
  const init = INITIALS[Math.floor(rand() * INITIALS.length)];
  const caseId = makeUuid(1000 + seq, rand);
  const pay = PAY_TYPES[diag.vmpEligible && rand() > 0.7 ? 1 : 0];
  const isVmp = pay.type === 'ВМП';

  const checklist = buildDefaultChecklist(dept.bedProfile, seq, 'on_track', simNowIso);

  return {
    newPatientName: { emiasId, name: `${lastName} ${init}` },
    newChecklist: { caseId, checklist },
    event: {
      facility_id: facilityId ?? (rand() > 0.25 ? FACILITIES[0].id : FACILITIES[1].id),
      event: 'Добавлен в ЛОГ',
      event_date: ts,
      row_ts: ts,
      ehr_case_id: caseId,
      emp_id_changed: OPERATORS[0],
      description: 'Новое направление из поликлиники',
      emias_id: emiasId,
      patient_id: 950000 + seq,
      erz_number: `770000${1200000 + seq}`,
      birth: `${1955 + Math.floor(rand() * 40)}-05-14`,
      sex,
      refer_company_med_id: refOrg.id,
      refer_vrach_spec_name: refOrg.spec,
      refer_cause: `Плановое хирургическое лечение (${diag.code})`,
      hosp_plan_dt: null,
      leave_plan_dt: null,
      hosp_plan_department: dept.department,
      hosp_plan_bed_profile: dept.bedProfile,
      hosp_plan_diag: diag.code,
      ward_name: null,
      doctor_emp_id: doc.id,
      is_first_hosp: 'первичная',
      queue_num: `ЛОГ-${2600 + seq}`,
      pay_type: pay.type,
      pay_comment_name: pay.comment,
      vmp: isVmp ? 'Да' : 'Нет',
      vmp_group_name: isVmp ? `ВМП-группа ${14 + (deptIdx % 5)}` : null,
      vmp_num: isVmp ? `77.00.${2000 + seq}` : null,
      vmp_ticket_dt: isVmp ? today : null,
    },
  };
}
