import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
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

interface AppHistoryState {
  __cardioAtlas: true;
  mode: 'atlas' | 'training';
  atlasCase: CaseId;
  panel: TrainingSubPanel;
}

export default function App() {
  const [mode, setMode] = useState<'atlas' | 'training'>(
    preferTrainingHome ? 'training' : 'atlas'
  );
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
  const stateRef = useRef({ mode, atlasCase, panel: trainingPanel });
  stateRef.current = { mode, atlasCase, panel: trainingPanel };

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

  const navigateToMode = useCallback((nextMode: 'atlas' | 'training', nextCase?: CaseId) => {
    const targetCase = nextCase ?? stateRef.current.atlasCase;
    const targetPanel = stateRef.current.panel;
    if (
      nextMode === stateRef.current.mode &&
      targetCase === stateRef.current.atlasCase
    ) {
      return;
    }
    setMode(nextMode);
    if (nextCase) {
      setAtlasCase(nextCase);
    }
    const nextState: AppHistoryState = {
      __cardioAtlas: true,
      mode: nextMode,
      atlasCase: targetCase,
      panel: targetPanel,
    };
    window.history.pushState(nextState, '');
  }, []);

  const handleTrainingPanelChange = useCallback(
    (nextPanel: TrainingSubPanel, historyMode: 'push' | 'replace') => {
      if (nextPanel === stateRef.current.panel) return;
      setTrainingPanel(nextPanel);
      const nextState: AppHistoryState = {
        __cardioAtlas: true,
        mode: stateRef.current.mode,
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

  return (
    <>
      <nav
        aria-label="Режим приложения"
        className="safe-top safe-x syngo-panel flex items-center gap-2 border-b pb-2 transition-colors"
      >
        <button
          onClick={() => navigateToMode('atlas')}
          className={`px-4 py-1.5 text-sm font-bold ${
            mode === 'atlas' ? 'syngo-btn-red' : 'syngo-btn'
          }`}
        >
          Атлас
        </button>
        <button
          onClick={() => navigateToMode('training')}
          className={`px-4 py-1.5 text-sm font-bold ${
            mode === 'training' ? 'syngo-btn-red' : 'syngo-btn'
          }`}
        >
          Тренировка
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Переключить тему"
          aria-pressed={theme === 'dark'}
          title={theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
          className="syngo-btn ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="h-4 w-4 text-amber-600" />
              <span className="hidden sm:inline">Светлая</span>
            </>
          ) : (
            <>
              <Moon className="h-4 w-4 text-slate-700" />
              <span className="hidden sm:inline">Тёмная</span>
            </>
          )}
        </button>
      </nav>
      {showIosInstallHint && (
        <div
          role="note"
          className="safe-x flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 py-2 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <span>
            Для офлайн-работы на iPhone: нажмите «Поделиться» → «На экран Домой».
          </span>
          <button
            type="button"
            onClick={dismissIosInstallHint}
            className="shrink-0 rounded-md border border-amber-300 bg-white px-2.5 py-1 font-semibold text-amber-900 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200"
          >
            Понятно
          </button>
        </div>
      )}
      <div className="safe-bottom">
        {mode === 'training' ? (
          <TrainingPanel
            onOpenAtlas={(id) => navigateToMode('atlas', id)}
            isDark={theme === 'dark'}
            panel={trainingPanel}
            onPanelChange={handleTrainingPanelChange}
          />
        ) : (
          <Suspense
            fallback={
              <div className="flex min-h-[240px] items-center justify-center p-6 text-sm text-slate-500 dark:text-slate-400">
                Загрузка атласа и 3D-модели…
              </div>
            }
          >
            <AtlasView key={atlasCase} initialCaseId={atlasCase} isDark={theme === 'dark'} />
          </Suspense>
        )}
      </div>
    </>
  );
}
