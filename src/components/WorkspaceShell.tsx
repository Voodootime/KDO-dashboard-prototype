import React from 'react';
import {
  BarChart3,
  Moon,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Stethoscope,
  Sun,
} from 'lucide-react';
import { useLogDashboard } from '../context/LogDashboardContext';
import { DEPARTMENTS, DOCTORS, FACILITIES } from '../data/referenceData';
import { SimulationScenario, SimulationSpeed } from '../types/log';
import { formatDateTimeRu } from '../utils/formatters';
import { CapacityIntegrationView } from './CapacityIntegrationView';
import { DataMartInspectorView } from './DataMartInspectorView';
import { ExecutiveDynamicsView } from './ExecutiveDynamicsView';
import { ExecutiveFunnelView } from './ExecutiveFunnelView';
import { ExecutivePatternsView } from './ExecutivePatternsView';
import { InfoTooltip } from './InfoTooltip';
import { PhysicianWorkspace } from './PhysicianWorkspace';

const SCENARIO_OPTIONS: Array<{ value: SimulationScenario; label: string }> = [
  { value: 'normal', label: 'Обычный поток' },
  { value: 'surge', label: 'Высокая нагрузка' },
  { value: 'late_cancellations', label: 'Частые отмены' },
  { value: 'diagnostic_bottleneck', label: 'Задержка обследований' },
];

export const WorkspaceShell: React.FC = () => {
  const {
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
    departmentFilter,
    setDepartmentFilter,
    doctorFilter,
    setDoctorFilter,
    facilityFilter,
    setFacilityFilter,
    setSelectedCaseId,
    injectLiveEvent,
    resetSimulation,
    exportEventsCsv,
    toastMessage,
    clearToast,
  } = useLogDashboard();

  const isNavPhysician = mode === 'physician';
  const isNavFunnel = mode === 'executive' && executiveTab === 'funnel';
  const isNavDynamics = mode === 'executive' && executiveTab === 'dynamics';
  const isNavCapacity = mode === 'executive' && executiveTab === 'capacity';
  const isNavPatterns = mode === 'executive' && executiveTab === 'patterns';
  const isNavDatamart = mode === 'executive' && executiveTab === 'datamart';

  return (
    <div className="min-h-screen bg-[#E5E9F0] dark:bg-[#070A12] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Strict 3-Zone Top Bar */}
      <header className="bg-white dark:bg-slate-900 border-b border-slate-200/90 dark:border-slate-800">
        <div className="max-w-[1440px] mx-auto px-6 h-14 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setMode('physician')}
            className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 text-left"
          >
            КДО · ЛОГ
          </button>

          <nav
            aria-label="Разделы"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            <button
              type="button"
              onClick={() => setMode('physician')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                isNavPhysician
                  ? 'text-teal-700 dark:text-teal-400 border-teal-700 dark:border-teal-400'
                  : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Прием
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('executive');
                setExecutiveTab('funnel');
              }}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                isNavFunnel
                  ? 'text-teal-700 dark:text-teal-400 border-teal-700 dark:border-teal-400'
                  : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Воронка
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('executive');
                setExecutiveTab('dynamics');
              }}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                isNavDynamics
                  ? 'text-teal-700 dark:text-teal-400 border-teal-700 dark:border-teal-400'
                  : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Динамика
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('executive');
                setExecutiveTab('capacity');
              }}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                isNavCapacity
                  ? 'text-teal-700 dark:text-teal-400 border-teal-700 dark:border-teal-400'
                  : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Оперблоки
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('executive');
                setExecutiveTab('patterns');
              }}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                isNavPatterns
                  ? 'text-teal-700 dark:text-teal-400 border-teal-700 dark:border-teal-400'
                  : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Связки
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('executive');
                setExecutiveTab('datamart');
              }}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                isNavDatamart
                  ? 'text-teal-700 dark:text-teal-400 border-teal-700 dark:border-teal-400'
                  : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Витрина
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={exportEventsCsv}
              className="px-3.5 py-1.5 text-xs font-medium bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Скачать CSV
            </button>
          </div>
        </div>
      </header>

      {/* Compact Workspace Toolbar */}
      <div className="bg-slate-50/90 dark:bg-slate-900/70 border-b border-slate-200/90 dark:border-slate-800">
        <div className="max-w-[1440px] mx-auto px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="group"
              aria-label="Режим"
              className="inline-flex items-center p-0.5 bg-slate-200/70 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800"
            >
              <button
                type="button"
                onClick={() => setMode('physician')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'physician'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Stethoscope className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Врач</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('executive')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'executive'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Управленец</span>
              </button>
            </div>

            {mode === 'executive' && (
              <div className="flex md:hidden items-center gap-1 p-0.5 bg-slate-200/70 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setExecutiveTab('funnel')}
                  className={`px-2.5 py-1 text-xs rounded transition-colors ${
                    executiveTab === 'funnel'
                      ? 'bg-white dark:bg-slate-800 font-medium text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Воронка
                </button>
                <button
                  type="button"
                  onClick={() => setExecutiveTab('dynamics')}
                  className={`px-2.5 py-1 text-xs rounded transition-colors ${
                    executiveTab === 'dynamics'
                      ? 'bg-white dark:bg-slate-800 font-medium text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Динамика
                </button>
                <button
                  type="button"
                  onClick={() => setExecutiveTab('capacity')}
                  className={`px-2.5 py-1 text-xs rounded transition-colors ${
                    executiveTab === 'capacity'
                      ? 'bg-white dark:bg-slate-800 font-medium text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Оперблоки
                </button>
                <button
                  type="button"
                  onClick={() => setExecutiveTab('patterns')}
                  className={`px-2.5 py-1 text-xs rounded transition-colors ${
                    executiveTab === 'patterns'
                      ? 'bg-white dark:bg-slate-800 font-medium text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Связки
                </button>
                <button
                  type="button"
                  onClick={() => setExecutiveTab('datamart')}
                  className={`px-2.5 py-1 text-xs rounded transition-colors ${
                    executiveTab === 'datamart'
                      ? 'bg-white dark:bg-slate-800 font-medium text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Витрина
                </button>
              </div>
            )}

            <select
              aria-label="Корпус стационара"
              value={facilityFilter}
              onChange={(e) => {
                setFacilityFilter(e.target.value === 'all' ? 'all' : Number(e.target.value));
                setSelectedCaseId(null);
              }}
              className="px-2.5 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
            >
              <option value="all">Все корпуса стационара</option>
              {FACILITIES.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Отделение"
              value={departmentFilter}
              onChange={(e) => {
                setDepartmentFilter(e.target.value);
                setSelectedCaseId(null);
              }}
              className="px-2.5 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
            >
              <option value="all">Вся больница (отделения)</option>
              {DEPARTMENTS.map((d) => (
                <option key={d.department} value={d.department}>
                  {d.department}
                </option>
              ))}
            </select>

            <select
              aria-label="Врач на приеме"
              value={doctorFilter}
              onChange={(e) => {
                setDoctorFilter(e.target.value);
                setSelectedCaseId(null);
              }}
              className="px-2.5 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
            >
              <option value="all">Все врачи КДО</option>
              {DOCTORS.filter(
                (d) => departmentFilter === 'all' || d.department === departmentFilter
              ).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} · {d.spec}
                </option>
              ))}
            </select>

            {(facilityFilter !== 'all' || departmentFilter !== 'all' || doctorFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setFacilityFilter('all');
                  setDepartmentFilter('all');
                  setDoctorFilter('all');
                  setSelectedCaseId(null);
                }}
                className="px-2.5 py-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 border border-teal-200 dark:border-teal-800/80 rounded-lg transition-colors whitespace-nowrap"
              >
                Сбросить фильтры
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {formatDateTimeRu(simNowIso)}
            </span>

            <select
              aria-label="Сценарий"
              value={scenario}
              onChange={(e) => setScenario(e.target.value as SimulationScenario)}
              className="px-2.5 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
            >
              {SCENARIO_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <div
              role="group"
              aria-label="Поток событий"
              className="inline-flex items-center gap-0.5 p-0.5 bg-slate-200/70 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              <button
                type="button"
                onClick={() => setSpeed(speed === 0 ? 1 : 0)}
                title={speed === 0 ? 'Запустить поток' : 'Пауза'}
                aria-label={speed === 0 ? 'Пуск' : 'Пауза'}
                className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  speed > 0
                    ? 'bg-teal-700 text-white dark:bg-teal-600'
                    : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 shadow-xs'
                }`}
              >
                {speed === 0 ? (
                  <Play className="w-3 h-3" aria-hidden="true" />
                ) : (
                  <Pause className="w-3 h-3" aria-hidden="true" />
                )}
              </button>
              {([1, 2, 5] as SimulationSpeed[]).map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setSpeed(spd)}
                  className={`px-1.5 py-1 text-xs font-mono tabular-nums rounded-md transition-colors ${
                    speed === spd
                      ? 'bg-white dark:bg-slate-800 font-semibold text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={injectLiveEvent}
              title="Добавить событие в поток"
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Событие</span>
            </button>

            <button
              type="button"
              onClick={resetSimulation}
              title="Сбросить данные"
              aria-label="Сбросить данные"
              className="p-1.5 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-600 dark:text-slate-400 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              title={theme === 'light' ? 'Темная тема' : 'Светлая тема'}
              aria-label={theme === 'light' ? 'Темная тема' : 'Светлая тема'}
              className="p-1.5 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-700 dark:text-slate-200 transition-colors"
            >
              {theme === 'light' ? (
                <Moon className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Sun className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>

            <InfoTooltip
              label="Управление потоком"
              text="Выберите режим нагрузки, скорость обновления (1x–5x) или добавьте событие вручную. Изменения сохраняются в браузере."
            />
          </div>
        </div>
      </div>

      {/* Main Content Viewport */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-5">
        {mode === 'physician' ? (
          <PhysicianWorkspace />
        ) : executiveTab === 'funnel' ? (
          <ExecutiveFunnelView />
        ) : executiveTab === 'dynamics' ? (
          <ExecutiveDynamicsView />
        ) : executiveTab === 'capacity' ? (
          <CapacityIntegrationView />
        ) : executiveTab === 'patterns' ? (
          <ExecutivePatternsView />
        ) : (
          <DataMartInspectorView />
        )}
      </main>

      {/* Action Toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 max-w-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-2.5 rounded-xl shadow-lg flex items-center justify-between gap-4 text-xs font-medium"
        >
          <span>{toastMessage}</span>
          <button
            type="button"
            onClick={clearToast}
            className="text-slate-300 dark:text-slate-600 hover:text-white dark:hover:text-slate-900 underline shrink-0"
          >
            Закрыть
          </button>
        </div>
      )}
    </div>
  );
};
