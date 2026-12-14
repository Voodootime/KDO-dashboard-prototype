import {
  CheckItemStatus,
  LogEventType,
  PreOpCheckItem,
  ReadinessAssessment,
  ReadinessLevel,
} from '../types/log';

export const SIMULATION_ANCHOR_ISO = '2026-12-08T10:30:00+03:00';

export function daysBetween(fromIso: string, toIso: string): number {
  if (!fromIso || !toIso) return 0;
  const d1 = Date.parse(fromIso.slice(0, 10) + 'T00:00:00Z');
  const d2 = Date.parse(toIso.slice(0, 10) + 'T00:00:00Z');
  if (Number.isNaN(d1) || Number.isNaN(d2)) return 0;
  return Math.round((d2 - d1) / (1000 * 60 * 60 * 24));
}

export function addDaysIso(baseIso: string, days: number): string {
  const safeBase = (baseIso || SIMULATION_ANCHOR_ISO).slice(0, 10);
  const parsed = Date.parse(safeBase + 'T09:00:00Z');
  const d = Number.isNaN(parsed)
    ? new Date(SIMULATION_ANCHOR_ISO.slice(0, 10) + 'T09:00:00Z')
    : new Date(parsed);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function buildDefaultChecklist(
  bedProfile: string | null,
  seed: number,
  targetReadinessProfile: 'ready' | 'on_track' | 'at_risk' | 'critical' | 'unscheduled',
  anchorIso: string = SIMULATION_ANCHOR_ISO
): PreOpCheckItem[] {
  const needsEcho =
    bedProfile === 'Сердечно-сосудистая хирургия' ||
    bedProfile === 'Травматология и ортопедия';

  const baseItems: Array<Omit<PreOpCheckItem, 'status' | 'completedAt' | 'expiresAt'>> = [
    {
      id: 'chk_cbc',
      title: 'ОАК, ОАМ и группа крови (Rh)',
      category: 'lab',
      turnaroundDays: 1,
      validityDays: 14,
    },
    {
      id: 'chk_biochem',
      title: 'Биохимия крови и коагулограмма (АЧТВ, МНО)',
      category: 'lab',
      turnaroundDays: 1,
      validityDays: 14,
    },
    {
      id: 'chk_infect',
      title: 'Госпитальный комплекс (ВИЧ, RW, HBsAg, HCV)',
      category: 'lab',
      turnaroundDays: 2,
      validityDays: 30,
    },
    {
      id: 'chk_ecg',
      title: needsEcho ? 'ЭКГ с расшифровкой и ЭхоКГ' : 'ЭКГ 12 отведений с расшифровкой',
      category: 'instrumental',
      turnaroundDays: needsEcho ? 2 : 1,
      validityDays: 14,
    },
    {
      id: 'chk_imaging',
      title:
        bedProfile === 'Травматология и ортопедия'
          ? 'Рентген или КТ сустава и грудной клетки'
          : bedProfile === 'Абдоминальная хирургия'
          ? 'УЗИ брюшной полости и флюорография'
          : 'Рентгенография ОГК и профильное УЗИ или КТ',
      category: 'instrumental',
      turnaroundDays: 3,
      validityDays: 30,
    },
    {
      id: 'chk_therapist',
      title: 'Заключение терапевта и профильного специалиста',
      category: 'consult',
      turnaroundDays: 2,
      validityDays: 14,
    },
    {
      id: 'chk_anesthesia',
      title: 'Предоперационный осмотр анестезиолога-реаниматолога',
      category: 'anesthesia',
      turnaroundDays: 1,
      validityDays: 7,
    },
  ];

  const todayDate = anchorIso.slice(0, 10);

  return baseItems.map((item, idx) => {
    let status: CheckItemStatus = 'not_started';
    let completedAt: string | null = null;
    let expiresAt: string | null = null;

    if (targetReadinessProfile === 'ready') {
      status = 'done';
      const ago = (idx % 3) + 1;
      completedAt = addDaysIso(todayDate, -ago);
      expiresAt = addDaysIso(completedAt, item.validityDays);
    } else if (targetReadinessProfile === 'on_track') {
      if (idx < 4) {
        status = 'done';
        completedAt = addDaysIso(todayDate, -2);
        expiresAt = addDaysIso(completedAt, item.validityDays);
      } else if (idx === 4 || idx === 5) {
        status = (seed + idx) % 2 === 0 ? 'in_progress' : 'done';
        if (status === 'done') {
          completedAt = addDaysIso(todayDate, -1);
          expiresAt = addDaysIso(completedAt, item.validityDays);
        }
      } else {
        status = 'not_started';
      }
    } else if (targetReadinessProfile === 'at_risk') {
      if (idx < 3) {
        status = 'done';
        completedAt = addDaysIso(todayDate, -3);
        expiresAt = addDaysIso(completedAt, item.validityDays);
      } else if (idx === 3 || idx === 4) {
        status = 'in_progress';
      } else {
        status = 'not_started';
      }
    } else if (targetReadinessProfile === 'critical') {
      if (idx === 0) {
        status = 'expired';
        completedAt = addDaysIso(todayDate, -18);
        expiresAt = addDaysIso(todayDate, -4);
      } else if (idx < 3) {
        status = 'done';
        completedAt = addDaysIso(todayDate, -5);
        expiresAt = addDaysIso(completedAt, item.validityDays);
      } else {
        status = 'not_started';
      }
    } else {
      // unscheduled
      if (idx < 2 && seed % 2 === 0) {
        status = 'done';
        completedAt = addDaysIso(todayDate, -2);
        expiresAt = addDaysIso(completedAt, item.validityDays);
      }
    }

    return {
      ...item,
      status,
      completedAt,
      expiresAt,
    };
  });
}

export function evaluateCaseReadiness(
  latestEvent: LogEventType,
  hospPlanDt: string | null,
  checklist: PreOpCheckItem[],
  simNowIso: string
): ReadinessAssessment {
  const totalCount = Math.max(1, checklist.length);
  const simToday = simNowIso.slice(0, 10);

  // Check if any done item is already expired today or expires before hospPlanDt
  const expiringBeforePlan: string[] = [];
  let effectiveCompleted = 0;

  for (const item of checklist) {
    if (item.status === 'done') {
      const expiredToday = Boolean(item.expiresAt && item.expiresAt < simToday);
      const expiresBeforeSurgery = Boolean(
        hospPlanDt && item.expiresAt && item.expiresAt < hospPlanDt.slice(0, 10)
      );
      if (expiredToday || expiresBeforeSurgery) {
        expiringBeforePlan.push(item.title);
      } else {
        effectiveCompleted += 1;
      }
    }
  }

  const completionPct = Math.round((effectiveCompleted / totalCount) * 100);

  if (
    latestEvent === 'Отмена запланированной госпитализации' ||
    latestEvent === 'Удален из ЛОГ' ||
    latestEvent === 'Вернулся в ПО'
  ) {
    return {
      level: 'cancelled',
      completedCount: effectiveCompleted,
      totalCount,
      completionPct,
      daysUntilPlan: hospPlanDt ? daysBetween(simToday, hospPlanDt) : null,
      requiredDays: 0,
      marginDays: null,
      estimatedReadyDate: null,
      blockingItems: [],
      expiringBeforePlan,
      summaryLabel: latestEvent === 'Вернулся в ПО' ? 'Возврат из ПО' : 'Отменен',
    };
  }

  if (latestEvent === 'Создано обращение в ПО') {
    return {
      level: 'admitted',
      completedCount: effectiveCompleted,
      totalCount,
      completionPct,
      daysUntilPlan: hospPlanDt ? daysBetween(simToday, hospPlanDt) : null,
      requiredDays: 0,
      marginDays: 0,
      estimatedReadyDate: simToday,
      blockingItems: [],
      expiringBeforePlan: [],
      summaryLabel: 'Поступил в ПО',
    };
  }

  // Compute remaining critical path days
  const incompleteNonAnesthesia = checklist.filter(
    (item) =>
      item.category !== 'anesthesia' &&
      (item.status !== 'done' || expiringBeforePlan.includes(item.title))
  );
  const anesthesiaItem = checklist.find((item) => item.category === 'anesthesia');
  const anesthesiaPending =
    anesthesiaItem &&
    (anesthesiaItem.status !== 'done' || expiringBeforePlan.includes(anesthesiaItem.title));

  // If in_progress, takes ceil(turnaround/2), if not_started or expired, takes full turnaroundDays
  let maxPrepDays = 0;
  for (const item of incompleteNonAnesthesia) {
    const days =
      item.status === 'in_progress'
        ? Math.max(1, Math.ceil(item.turnaroundDays / 2))
        : item.turnaroundDays;
    if (days > maxPrepDays) {
      maxPrepDays = days;
    }
  }

  const requiredDays = maxPrepDays + (anesthesiaPending ? anesthesiaItem?.turnaroundDays ?? 1 : 0);
  const blockingItems = checklist
    .filter(
      (item) => item.status !== 'done' || expiringBeforePlan.includes(item.title)
    )
    .map((item) => item.title);

  const estimatedReadyDate = addDaysIso(simToday, requiredDays);

  if (!hospPlanDt || latestEvent === 'Добавлен в ЛОГ' || latestEvent === 'Удаление плановой даты') {
    return {
      level: 'unscheduled',
      completedCount: effectiveCompleted,
      totalCount,
      completionPct,
      daysUntilPlan: null,
      requiredDays,
      marginDays: null,
      estimatedReadyDate,
      blockingItems,
      expiringBeforePlan,
      summaryLabel:
        effectiveCompleted === totalCount
          ? 'Обследования готовы, ждет дату'
          : `Ожидает дату (${effectiveCompleted}/${totalCount})`,
    };
  }

  const daysUntilPlan = daysBetween(simToday, hospPlanDt);
  const marginDays = daysUntilPlan - requiredDays;

  let level: ReadinessLevel;
  let summaryLabel: string;

  if (daysUntilPlan < -1) {
    level = 'critical';
    summaryLabel = `Плановая дата просрочена на ${Math.abs(daysUntilPlan)} дн.`;
  } else if (requiredDays === 0 && expiringBeforePlan.length === 0) {
    level = 'ready';
    summaryLabel = 'Готов к госпитализации';
  } else if (marginDays < 0 || daysUntilPlan < 0) {
    level = 'critical';
    const deficit = Math.abs(marginDays);
    summaryLabel = `Нарушение срока: не хватает ${deficit} дн.`;
  } else if (marginDays <= 1) {
    level = 'at_risk';
    summaryLabel =
      marginDays === 0
        ? 'Без запаса (0 дн.)'
        : 'Малый запас (1 дн.)';
  } else {
    level = 'on_track';
    summaryLabel = `По графику (запас +${marginDays} дн.)`;
  }

  return {
    level,
    completedCount: effectiveCompleted,
    totalCount,
    completionPct,
    daysUntilPlan,
    requiredDays,
    marginDays,
    estimatedReadyDate,
    blockingItems,
    expiringBeforePlan,
    summaryLabel,
  };
}
