import { BedOrCapacityQuota, LogEventType } from '../types/log';

export const ALL_LOG_EVENTS: LogEventType[] = [
  'Добавлен в ЛОГ',
  'Запланирован в ЛОГ',
  'Внесены изменения',
  'Создано обращение в ПО',
  'Вернулся в ПО',
  'Отмена запланированной госпитализации',
  'Удаление плановой даты',
  'Удален из ЛОГ',
];

export const EVENT_MEANINGS: Record<LogEventType, string> = {
  'Добавлен в ЛОГ': 'Человек попал в общий список ожидания и ждет дату.',
  'Запланирован в ЛОГ': 'Назначили точный день и время, когда нужно приехать в больницу.',
  'Внесены изменения': 'Поменяли день приезда, палату или врача.',
  'Создано обращение в ПО': 'Человек приехал в больницу и зашел в приемное отделение.',
  'Вернулся в ПО': 'Человека не пустили на операцию по здоровью и отправили долечиваться.',
  'Отмена запланированной госпитализации': 'Визит в больницу отменили заранее.',
  'Удаление плановой даты': 'Убрали назначенный день, пока человек дома.',
  'Удален из ЛОГ': 'Пациент снят с листа ожидания (отказ от операции, противопоказания или выбор другого стационара).',
};

export const FACILITIES = [
  { id: 1042, name: 'Корпус 1 · Хирургический стационар' },
  { id: 1088, name: 'Корпус 2 · Лечебно-диагностический корпус' },
];

export const DEPARTMENTS: BedOrCapacityQuota[] = [
  {
    department: 'Хирургическое отделение №1',
    bedProfile: 'Абдоминальная хирургия',
    dailyBedsTotal: 8,
    dailyOrSlotsTotal: 5,
    orBlockName: 'Оперблок А · Залы 1–2',
  },
  {
    department: 'Травматолого-ортопедическое',
    bedProfile: 'Травматология и ортопедия',
    dailyBedsTotal: 7,
    dailyOrSlotsTotal: 4,
    orBlockName: 'Оперблок Б · Зал 3',
  },
  {
    department: 'Урологическое отделение',
    bedProfile: 'Урология',
    dailyBedsTotal: 6,
    dailyOrSlotsTotal: 4,
    orBlockName: 'Оперблок А · Зал 4',
  },
  {
    department: 'Гинекологическое отделение',
    bedProfile: 'Гинекология',
    dailyBedsTotal: 6,
    dailyOrSlotsTotal: 3,
    orBlockName: 'Оперблок В · Зал 5',
  },
  {
    department: 'Сосудистая хирургия',
    bedProfile: 'Сердечно-сосудистая хирургия',
    dailyBedsTotal: 5,
    dailyOrSlotsTotal: 3,
    orBlockName: 'Оперблок Б · Гибридная',
  },
];

export const DIAGNOSES_BY_DEPT: Record<
  string,
  Array<{ code: string; name: string; avgStay: number; orRequired: boolean; vmpEligible: boolean }>
> = {
  'Хирургическое отделение №1': [
    { code: 'K80.2', name: 'Желчнокаменная болезнь без холецистита', avgStay: 4, orRequired: true, vmpEligible: false },
    { code: 'K40.9', name: 'Паховая грыжа односторонняя', avgStay: 3, orRequired: true, vmpEligible: false },
    { code: 'K43.2', name: 'Послеоперационная вентральная грыжа', avgStay: 5, orRequired: true, vmpEligible: true },
  ],
  'Травматолого-ортопедическое': [
    { code: 'M16.1', name: 'Первичный коксартроз (эндопротезирование)', avgStay: 7, orRequired: true, vmpEligible: true },
    { code: 'M17.1', name: 'Первичный гонартроз', avgStay: 6, orRequired: true, vmpEligible: true },
    { code: 'M23.2', name: 'Поражение мениска вследствие разрыва', avgStay: 3, orRequired: true, vmpEligible: false },
  ],
  'Урологическое отделение': [
    { code: 'N20.0', name: 'Камни почки (ДЛТ / нефролитолапаксия)', avgStay: 4, orRequired: true, vmpEligible: true },
    { code: 'N40', name: 'Гиперплазия предстательной железы', avgStay: 5, orRequired: true, vmpEligible: false },
  ],
  'Гинекологическое отделение': [
    { code: 'D25.1', name: 'Лейомиома матки (лапароскопия)', avgStay: 4, orRequired: true, vmpEligible: true },
    { code: 'N80.1', name: 'Эндометриоз яичников', avgStay: 3, orRequired: true, vmpEligible: false },
  ],
  'Сосудистая хирургия': [
    { code: 'I70.2', name: 'Атеросклероз артерий конечностей', avgStay: 6, orRequired: true, vmpEligible: true },
    { code: 'I65.2', name: 'Стеноз сонной артерии', avgStay: 5, orRequired: true, vmpEligible: true },
    { code: 'I83.9', name: 'Варикозное расширение вен', avgStay: 2, orRequired: true, vmpEligible: false },
  ],
};

export const DOCTORS = [
  { id: 'EMP_4012', name: 'Соколов И.В.', spec: 'Хирург КДО', department: 'Хирургическое отделение №1' },
  { id: 'EMP_4025', name: 'Громов П.А.', spec: 'Хирург КДО', department: 'Хирургическое отделение №1' },
  { id: 'EMP_4089', name: 'Морозова Е.А.', spec: 'Травматолог-ортопед', department: 'Травматолого-ортопедическое' },
  { id: 'EMP_4094', name: 'Белов К.С.', spec: 'Травматолог-ортопед', department: 'Травматолого-ортопедическое' },
  { id: 'EMP_4115', name: 'Волков Д.Н.', spec: 'Уролог', department: 'Урологическое отделение' },
  { id: 'EMP_4128', name: 'Тихонов М.Р.', spec: 'Уролог', department: 'Урологическое отделение' },
  { id: 'EMP_4150', name: 'Кузнецова О.П.', spec: 'Акушер-гинеколог', department: 'Гинекологическое отделение' },
  { id: 'EMP_4162', name: 'Зайцева Н.В.', spec: 'Акушер-гинеколог', department: 'Гинекологическое отделение' },
  { id: 'EMP_4203', name: 'Лебедев А.М.', spec: 'Сосудистый хирург', department: 'Сосудистая хирургия' },
  { id: 'EMP_4218', name: 'Орлов В.Д.', spec: 'Сосудистый хирург', department: 'Сосудистая хирургия' },
];

export const OPERATORS = [
  'REG_7710',
  'REG_7742',
  'KDO_ADMIN_04',
  'EMP_4012',
  'EMP_4089',
];

export const REFER_ORGS = [
  { id: 'MO_201', name: 'ГП №218 (Филиал 2)', spec: 'Врач-хирург' },
  { id: 'MO_114', name: 'ГП №68 (ЦАО)', spec: 'Врач общей практики' },
  { id: 'MO_309', name: 'КДЦ №4', spec: 'Травматолог-ортопед' },
  { id: 'MO_512', name: 'ГП №195', spec: 'Уролог' },
  { id: 'MO_087', name: 'Частный центр «МедСфера»', spec: 'Гинеколог' },
];

export const PAY_TYPES = [
  { type: 'ОМС', comment: 'Территориальный фонд ОМС', avgTariffDayRub: 18500 },
  { type: 'ВМП', comment: 'Федеральная квота ВМП', avgTariffDayRub: 42000 },
  { type: 'ДМС', comment: 'Добровольное мед. страхование', avgTariffDayRub: 29000 },
  { type: 'Платно', comment: 'Прямой договор с пациентом', avgTariffDayRub: 32500 },
];

export const LOG_FIELD_CATALOG: Array<{
  name: string;
  type: string;
  nullable: boolean;
  block: 'Каркас' | 'Пациент' | 'Направление' | 'План' | 'Деньги';
  fact: string;
}> = [
  { name: 'facility_id', type: 'int64', nullable: false, block: 'Каркас', fact: 'Идентификатор медицинской организации' },
  { name: 'event', type: 'string', nullable: false, block: 'Каркас', fact: 'Тип события ЛОГ (8 значений)' },
  { name: 'event_date', type: 'datetime<MSK>', nullable: false, block: 'Каркас', fact: 'Дата и время события' },
  { name: 'row_ts', type: 'datetime<MSK>', nullable: false, block: 'Каркас', fact: 'Время записи строки в таблицу' },
  { name: 'ehr_case_id', type: 'nullable<uuid>', nullable: true, block: 'Каркас', fact: 'Идентификатор случая лечения' },
  { name: 'emp_id_changed', type: 'nullable<string>', nullable: true, block: 'Каркас', fact: 'Сотрудник, который изменил запись' },
  { name: 'description', type: 'nullable<string>', nullable: true, block: 'Каркас', fact: 'Комментарий к событию' },
  { name: 'emias_id', type: 'nullable<int64>', nullable: true, block: 'Пациент', fact: 'Единый идентификатор пациента (ЕРП)' },
  { name: 'patient_id', type: 'nullable<int64>', nullable: true, block: 'Пациент', fact: 'Внутренний идентификатор пациента' },
  { name: 'erz_number', type: 'nullable<string>', nullable: true, block: 'Пациент', fact: 'Номер полиса в регистре ЕРЗЛ' },
  { name: 'birth', type: 'nullable<date32>', nullable: true, block: 'Пациент', fact: 'Дата рождения' },
  { name: 'sex', type: 'nullable<string>', nullable: true, block: 'Пациент', fact: 'Пол (1 мужской, 2 женский)' },
  { name: 'refer_company_med_id', type: 'nullable<string>', nullable: true, block: 'Направление', fact: 'Направившая медорганизация' },
  { name: 'refer_vrach_spec_name', type: 'nullable<string>', nullable: true, block: 'Направление', fact: 'Специальность направившего врача' },
  { name: 'refer_cause', type: 'nullable<string>', nullable: true, block: 'Направление', fact: 'Показания к госпитализации' },
  { name: 'hosp_plan_dt', type: 'nullable<datetime<MSK>>', nullable: true, block: 'План', fact: 'Плановая дата госпитализации' },
  { name: 'leave_plan_dt', type: 'nullable<datetime<MSK>>', nullable: true, block: 'План', fact: 'Плановая дата выписки' },
  { name: 'hosp_plan_department', type: 'nullable<string>', nullable: true, block: 'План', fact: 'Отделение госпитализации' },
  { name: 'hosp_plan_bed_profile', type: 'nullable<string>', nullable: true, block: 'План', fact: 'Профиль койки' },
  { name: 'hosp_plan_diag', type: 'nullable<string>', nullable: true, block: 'План', fact: 'Код диагноза по МКБ-10' },
  { name: 'ward_name', type: 'nullable<string>', nullable: true, block: 'План', fact: 'Плановая палата' },
  { name: 'doctor_emp_id', type: 'nullable<string>', nullable: true, block: 'План', fact: 'Лечащий врач' },
  { name: 'is_first_hosp', type: 'nullable<string>', nullable: true, block: 'План', fact: 'Первичная или повторная госпитализация в году' },
  { name: 'queue_num', type: 'nullable<string>', nullable: true, block: 'План', fact: 'Номер в листе ожидания' },
  { name: 'pay_type', type: 'nullable<string>', nullable: true, block: 'Деньги', fact: 'Источник оплаты' },
  { name: 'pay_comment_name', type: 'nullable<string>', nullable: true, block: 'Деньги', fact: 'Программа оплаты' },
  { name: 'vmp', type: 'nullable<string>', nullable: true, block: 'Деньги', fact: 'Признак ВМП' },
  { name: 'vmp_group_name', type: 'nullable<string>', nullable: true, block: 'Деньги', fact: 'Группа ВМП' },
  { name: 'vmp_num', type: 'nullable<string>', nullable: true, block: 'Деньги', fact: 'Номер талона ВМП' },
  { name: 'vmp_ticket_dt', type: 'nullable<date32>', nullable: true, block: 'Деньги', fact: 'Дата выдачи талона ВМП' },
];
