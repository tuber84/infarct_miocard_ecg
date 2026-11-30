import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  ClipboardCheck,
  Crosshair,
  Heart,
  HeartPulse,
  Moon,
  Radiation,
  Sun,
} from 'lucide-react';
import type { AtlasSubTab } from './components/AtlasView';
import { TrainingPanel, type TrainingSubPanel } from './components/TrainingPanel';
import { CaseId } from './core/types';
import {
  isIosSafari,
  isStandalonePwa,
  preferTrainingHome,
} from './platform/runtime';
import { applyTheme, readInitialTheme, type ThemeMode } from './platform/theme';

const AtlasView = lazy(() => import('./components/AtlasView'));
const IOS_INSTALL_DISMISSED_KEY = 'cardioatlas.iosInstallDismissed.v1';

type WorkspaceTab = AtlasSubTab | 'training';

interface AppHistoryState {
  __cardioAtlas: true;
  mode: 'atlas' | 'training';
  atlasTab: AtlasSubTab;
  atlasCase: CaseId;
  panel: TrainingSubPanel;
}

const NAV_ITEMS: {
  id: WorkspaceTab;
  label: string;
  shortLabel: string;
  title: string;
  Icon: typeof Crosshair;
}[] = [
  { id: 'localizer', label: 'Локализатор', shortLabel: 'Атлас', title: 'Локализатор, 3D-сердце и AHA', Icon: Crosshair },
  { id: 'cathlab', label: 'С-дуга', shortLabel: 'С-дуга', title: 'КАГ (С-дуга) и проекции', Icon: Radiation },
  { id: 'ecg', label: 'ЭКГ', shortLabel: 'ЭКГ', title: 'Живой монитор и 12-канальная лента', Icon: Activity },
  { id: 'insights', label: 'Разбор', shortLabel: 'Разбор', title: 'Клинический разбор и рекомендации РФ', Icon: BookOpen },
  { id: 'physiology', label: 'Физиология', shortLabel: 'Физиол.', title: 'Физиология и электрофизиология (резерв)', Icon: HeartPulse },
  { id: 'training', label: 'Тренировка', shortLabel: 'Тренинг', title: 'Клинический тренажёр', Icon: ClipboardCheck },
];

export default function App() {
  const [mode, setMode] = useState<'atlas' | 'training'>(
    preferTrainingHome ? 'training' : 'atlas'
  );
  const [atlasTab, setAtlasTab] = useState<AtlasSubTab>('localizer');
  const [atlasCase, setAtlasCase] = useState<CaseId>('lad_prox');
  const [trainingPanel, setTrainingPanel] = useState<TrainingSubPanel>('patient');
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
  const [showIosInstallHint, setShowIosInstallHint] = useState<boolean>(() => {
    if (!isIosSafari || isStandalonePwa || typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(IOS_INSTALL_DISMISSED_KEY) !== '1';
    } catch {
      return true;
    }
  });
  const stateRef = useRef({ mode, atlasTab, atlasCase, panel: trainingPanel });
  stateRef.current = { mode, atlasTab, atlasCase, panel: trainingPanel };

  const dismissIosInstallHint = useCallback(() => {
    setShowIosInstallHint(false);
    try {
      window.localStorage.setItem(IOS_INSTALL_DISMISSED_KEY, '1');
    } catch {
      // Игнорируем отказ хранилища: скрываем подсказку до конца текущей сессии.
    }
  }, []);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  useEffect(() => {
    const initial: AppHistoryState = {
      __cardioAtlas: true,
      mode: stateRef.current.mode,
      atlasTab: stateRef.current.atlasTab,
      atlasCase: stateRef.current.atlasCase,
      panel: stateRef.current.panel,
    };
    window.history.replaceState(initial, '');

    const onPopState = (event: PopStateEvent) => {
      const st = event.state as Partial<AppHistoryState> | null;
      if (!st || !st.__cardioAtlas) return;
      if (st.mode === 'atlas' || st.mode === 'training') {
        setMode(st.mode);
      }
      if (st.atlasTab) {
        setAtlasTab(st.atlasTab);
      }
      if (st.atlasCase) {
        setAtlasCase(st.atlasCase);
      }
      if (st.panel === 'patient' || st.panel === 'data' || st.panel === 'answer') {
        setTrainingPanel(st.panel);
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateToWorkspace = useCallback(
    (tab: WorkspaceTab, nextCase?: CaseId) => {
      const nextMode: 'atlas' | 'training' = tab === 'training' ? 'training' : 'atlas';
      const nextAtlasTab: AtlasSubTab = tab === 'training' ? stateRef.current.atlasTab : tab;
      const targetCase = nextCase ?? stateRef.current.atlasCase;
      const targetPanel = stateRef.current.panel;
      if (
        nextMode === stateRef.current.mode &&
        nextAtlasTab === stateRef.current.atlasTab &&
        targetCase === stateRef.current.atlasCase
      ) {
        return;
      }
      setMode(nextMode);
      if (tab !== 'training') {
        setAtlasTab(nextAtlasTab);
      }
      if (nextCase) {
        setAtlasCase(nextCase);
      }
      const nextState: AppHistoryState = {
        __cardioAtlas: true,
        mode: nextMode,
        atlasTab: nextAtlasTab,
        atlasCase: targetCase,
        panel: targetPanel,
      };
      window.history.pushState(nextState, '');
    },
    []
  );

  const handleTrainingPanelChange = useCallback(
    (nextPanel: TrainingSubPanel, historyMode: 'push' | 'replace') => {
      if (nextPanel === stateRef.current.panel) return;
      setTrainingPanel(nextPanel);
      const nextState: AppHistoryState = {
        __cardioAtlas: true,
        mode: stateRef.current.mode,
        atlasTab: stateRef.current.atlasTab,
        atlasCase: stateRef.current.atlasCase,
        panel: nextPanel,
      };
      if (historyMode === 'push') {
        window.history.pushState(nextState, '');
      } else {
        window.history.replaceState(nextState, '');
      }
    },
    []
  );

  const activeWorkspaceTab: WorkspaceTab = mode === 'training' ? 'training' : atlasTab;

  return (
    <div className="syngo-surface flex h-[100dvh] w-full flex-col overflow-hidden md:flex-row">
      {/* Вертикальный боковой rail (десктоп и планшет) */}
      <aside
        aria-label="Навигация по разделам"
        className="syngo-panel hidden w-[84px] shrink-0 flex-col items-center justify-between border-r py-2 shadow-sm transition-colors md:flex"
      >
        <div className="flex w-full flex-col items-center gap-1.5 px-1.5">
          <div
            title="КардиоАтлас ЭКГ · НЕ-СИМЕНС А2"
            className="mb-1 flex h-9 w-9 items-center justify-center rounded-md bg-red-700 text-white shadow-sm"
          >
            <Heart className="h-5 w-5" />
          </div>

          {NAV_ITEMS.map(({ id, label, title, Icon }) => {
            const active = activeWorkspaceTab === id;
            return (
              <button
                key={id}
                type="button"
                title={title}
                aria-current={active ? 'page' : undefined}
                onClick={() => navigateToWorkspace(id)}
                className={`flex w-full flex-col items-center justify-center gap-0.5 px-1 py-2 text-[9.5px] font-bold leading-tight ${
                  active ? 'syngo-btn-red' : 'syngo-btn'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="w-full text-center">{label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Переключить тему"
          aria-pressed={theme === 'dark'}
          title={theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
          className="syngo-btn flex w-[60px] flex-col items-center gap-0.5 px-1 py-1.5 text-[9.5px] font-bold"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="h-4 w-4 text-amber-500" />
              <span>Светлая</span>
            </>
          ) : (
            <>
              <Moon className="h-4 w-4 text-slate-700" />
              <span>Тёмная</span>
            </>
          )}
        </button>
      </aside>

      {/* Основная рабочая колонка */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {showIosInstallHint && (
          <div
            role="note"
            className="safe-x flex shrink-0 items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 py-1.5 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <span>
              Для офлайн-работы на iPhone: нажмите «Поделиться» → «На экран Домой».
            </span>
            <button
              type="button"
              onClick={dismissIosInstallHint}
              className="syngo-btn shrink-0 px-2.5 py-0.5 text-xs font-bold"
            >
              Понятно
            </button>
          </div>
        )}

        <div className={mode === 'training' ? 'min-h-0 flex-1 overflow-y-auto' : 'flex min-h-0 flex-1 flex-col overflow-hidden'}>
          {mode === 'training' ? (
            <TrainingPanel
              onOpenAtlas={(id) => navigateToWorkspace('localizer', id)}
              isDark={theme === 'dark'}
              panel={trainingPanel}
              onPanelChange={handleTrainingPanelChange}
            />
          ) : (
            <Suspense
              fallback={
                <div className="flex h-full min-h-[240px] items-center justify-center p-6 text-sm text-slate-500 dark:text-slate-400">
                  Загрузка атласа и 3D-модели…
                </div>
              }
            >
              <AtlasView
                key={atlasCase}
                initialCaseId={atlasCase}
                isDark={theme === 'dark'}
                activeTab={atlasTab}
                onTabChange={(nextTab) => navigateToWorkspace(nextTab)}
                onToggleTheme={toggleTheme}
              />
            </Suspense>
          )}
        </div>
      </div>

      {/* Нижний tab-bar для мобильных экранов */}
      <nav
        aria-label="Навигация по разделам"
        className="syngo-panel safe-bottom grid shrink-0 grid-cols-6 gap-0.5 border-t px-1 py-1 md:hidden"
      >
        {NAV_ITEMS.map(({ id, shortLabel, title, Icon }) => {
          const active = activeWorkspaceTab === id;
          return (
            <button
              key={id}
              type="button"
              title={title}
              aria-current={active ? 'page' : undefined}
              onClick={() => navigateToWorkspace(id)}
              className={`flex flex-col items-center justify-center gap-0.5 px-0.5 py-1 text-[9px] font-bold leading-none ${
                active ? 'syngo-btn-red' : 'syngo-btn'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="w-full truncate text-center">{shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
