'use client';

import React, { useState, useEffect, useRef, useCallback, useSyncExternalStore } from 'react';
import { GitEngine, type ConflictResolutionSession } from '@/engine/git-simulator';
import { CommandAssistance } from '@/components/command-assistance';
import { commandSuggestions } from '@/learning/command-suggestions';
import { LearningReference } from '@/components/learning-reference';
import { LearningTransfer } from '@/components/learning-transfer';
import type { SavedSession } from '@/learning/session-store';
import { GitGraph } from '@/components/git-graph';
import { ConflictSolver } from '@/components/conflict-solver';
import { FileTree } from '@/components/file-tree';
import { FilePreview } from '@/components/file-preview';
import { WorkingFileEditor } from '@/components/working-file-editor';
import { openWorkingFile,applyWorkingFile,type WorkingFileDraft } from '@/learning/working-file-edit';
import { TerminalOutput, type TerminalLine } from '@/components/terminal-output';
import { GitState, Scenario, CommandResult } from '@/types/git';
import { scenarios } from '@/engine/scenarios';
import { assessGoal } from '@/engine/goal-checker';
import { ProgressStore, PROGRESS_PREFIX, SELECTION_KEY, completedFromSnapshot, detailsFromSnapshot, formatDuration, type CompletionDetails } from '@/learning/progress';
import { lessonHints } from '@/learning/hints';
import { operationGuidance } from '@/learning/operation-guidance';
import { lessonNotes } from '@/learning/lesson-notes';
import { scenarioCategory, preparationFor, recommendedNext, learningPath } from '@/learning/learning-path';
import type { GoalAssessment } from '@/engine/goal-checker';
import { Terminal, Play, RotateCcw, BookOpen, CheckCircle, HelpCircle } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import clsx from 'clsx';
import Link from 'next/link';
import confetti from 'canvas-confetti';

const scenarioIds = new Set(scenarios.map(item => item.id));
const categories = [...new Set(scenarios.map(scenarioCategory))];

/**
 * Main Application Component
 * 
 * Manages the global state of the Git simulator, handles user input,
 * and renders the main UI layout including Terminal, Visualizer, and Scenario list.
 */
const subscribeHydration = () => () => {};
export default function Game() {
  const ready = useSyncExternalStore(subscribeHydration, () => true, () => false);
  return ready ? <LearningSession /> : <main className="min-h-screen bg-gray-950 text-gray-100 p-4" aria-busy="true">学習画面を読み込み中…</main>;
}

function LearningSession() {
  const reducedMotion = useReducedMotion();
  const [terminalSession, setTerminalSession] = useState(0);
  const [graphSession, setGraphSession] = useState(0);
  const [saved] = useState(() => {
    try {
      const store = new ProgressStore(window.localStorage, new Set(scenarios.map(item => item.id)), new Set(categories));
      return { store, snapshot: store.snapshot() };
    } catch {
      return { store: null, snapshot: { lastId: null, category: 'all', search: '', completed: new Map<string, number>(), details: new Map(), hints: new Map<string, number>(), unreadableCompletions: new Set<string>(), warnings: ['ブラウザの保存領域にアクセスできません。保存の許可を確認してください。この画面では学習を続けられます。'] } };
    }
  });
  const requestedLesson = new URLSearchParams(window.location.search).get('lesson');
  const initialScenario = requestedLesson === 'free' ? null : scenarios.find(item => item.id === (requestedLesson ?? saved.snapshot.lastId)) ?? null;
  // GitEngineを初期化。一度だけ作成されるようにlazy initializerを使用。
  const [engine] = useState(() => new GitEngine(initialScenario?.initialState));
  
  // 描画用のGit状態を追跡するReactステート
  const [state, setState] = useState<GitState>(() => engine.getState());
  
  // ターミナル出力行
  const [output, setOutput] = useState<TerminalLine[]>(initialScenario ? [
    { type: 'info', content: `演習を開始: ${initialScenario.title}` },
    { type: 'info', content: initialScenario.description }
  ] : [
    { type: 'info', content: '自由練習です。ブラウザ内の模擬Gitを試せます。' },
    { type: 'info', content: '演習を選ぶか「基本操作から始める」で学習できます。' }
  ]);
  
  // 現在のコマンド入力
  const [input, setInput] = useState('');
  
  // コマンド履歴
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  
  // 現在アクティブなシナリオ
  const [currentScenario, setCurrentScenario] = useState<Scenario | null>(initialScenario);
  
  // シナリオのゴールが達成されたかを示すフラグ
  const [isGoalMet, setIsGoalMet] = useState(false);
  const [completionReasons, setCompletionReasons] = useState<string[]>([]);
  const [completedIds, setCompletedIds] = useState<Set<string>>(() => new Set(saved.snapshot.completed.keys()));
  const [completionDetails, setCompletionDetails] = useState(saved.snapshot.details);
  const [resolvingFile, setResolvingFile] = useState<ConflictResolutionSession | null>(null);
  const [editingFile,setEditingFile] = useState<WorkingFileDraft|null>(null);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [hintLevel, setHintLevel] = useState(0);
  const [lastAttempt, setLastAttempt] = useState<{ command: string; result: CommandResult } | null>(null);
  const [saveError, setSaveError] = useState(saved.snapshot.warnings.join(' '));
  const [notice, setNotice] = useState({ text: '', count: 0 });
  const [deleteScope, setDeleteScope] = useState<'all' | 'current' | null>(null);
  const storeRef = useRef<ProgressStore | null>(saved.store);
  const pendingCompletions = useRef(new Map<string, { completedAt: number; details: CompletionDetails }>());
  // Opening a lesson starts its timer; a resumed checkpoint clears it because the earlier time is unknown.
  const attemptStartedAt = useRef<number | null>(null);
  const pendingHints = useRef(new Map<string, number>());
  const commandRef = useRef<HTMLInputElement>(null);
  const saveAlertRef = useRef<HTMLParagraphElement>(null);
  const filePanelRef = useRef<HTMLDivElement>(null);
  const fileReturnPath = useRef<string | null>(null);
  const composing = useRef(false);
  const focusPanel = useRef(false);
  const focusReturn = useRef(false);
  const notify = useCallback((text: string) => setNotice(previous => ({ text, count: previous.count + 1 })), []);
  const [category, setCategory] = useState(requestedLesson && requestedLesson !== saved.snapshot.lastId ? 'all' : saved.snapshot.category);
  const [search, setSearch] = useState(requestedLesson && requestedLesson !== saved.snapshot.lastId ? '' : saved.snapshot.search);
  const [difficulty, setDifficulty] = useState('all');
  const [completionFilter, setCompletionFilter] = useState('all');
  const [hintUsage, setHintUsage] = useState(saved.snapshot.hints);
  const query = search.trim().toLocaleLowerCase();
  // Older records lack a per-completion hint level, so they fall back to the highest stage ever opened.
  const lastHintLevel = (id: string) => completionDetails.get(id)?.hintLevel ?? hintUsage.get(id) ?? 0;
  const matchesCompletion = (id: string) => {
    const done = completedIds.has(id);
    if (completionFilter === 'unfinished') return !done;
    if (completionFilter === 'completed') return done;
    // The two hint filters split completed lessons by the same last-completion rule, so none falls between them.
    if (completionFilter === 'hinted') return done && lastHintLevel(id) > 0;
    return completionFilter === 'all' || (done && lastHintLevel(id) === 0);
  };
  const completionNote = (id: string) => {
    const detail = completionDetails.get(id);
    return `${detail?.durationMs === undefined ? '' : `・前回${formatDuration(detail.durationMs)}`}${detail?.hintLevel ? `・ヒント${detail.hintLevel}段階` : ''}`;
  };
  const visibleScenarios = scenarios.filter(scenario =>
    (category === 'all' || scenarioCategory(scenario) === category) &&
    (difficulty === 'all' || scenario.difficulty === difficulty) &&
    matchesCompletion(scenario.id) &&
    (!query || [scenario.title, scenario.description, ...scenario.hints].join(' ').toLocaleLowerCase().includes(query))
  );
  
  const assessment = currentScenario ? assessGoal(state, currentScenario, lastAttempt?.command, lastAttempt?.result) : null;
  const guidance = operationGuidance(state);
  const hints = currentScenario ? lessonHints(currentScenario) : [];
  const preparation = currentScenario ? preparationFor(currentScenario) : [];
  const nextLesson = currentScenario ? recommendedNext(currentScenario.id, completedIds) : null;
  const currentDetail = currentScenario ? completionDetails.get(currentScenario.id) : undefined;

  // ゴール達成時に紙吹雪を飛ばす
  useEffect(() => {
    if (isGoalMet) {
      confetti({
        disableForReducedMotion: true,
        particleCount: 100,
        spread: 70,
        origin: { y: 0.6 }
      });
    }
  }, [isGoalMet]);

  /**
   * 特定のシナリオをエンジンにロードします。
   * 状態をシナリオの初期状態にリセットします。
   */
  const loadScenario = useCallback((scenario: Scenario) => {
    attemptStartedAt.current = performance.now();
    setTerminalSession(previous => previous + 1);
    setGraphSession(previous => previous + 1);
    setHintLevel(0);
    setLastAttempt(null);
    setDeleteScope(null);
    setCurrentScenario(scenario);
    setIsGoalMet(false);
    setCompletionReasons([]);
    setInput('');
    setSelectedFile(null);
    setResolvingFile(null);
    setEditingFile(null);
    if (scenario.initialState) {
      engine.loadState(scenario.initialState);
    } else {
      // 初期状態が提供されていない場合、クリーンな空のリポジトリにリセット
      const emptyState = new GitEngine().getState();
      engine.loadState(emptyState);
    }
    setState(engine.getState());
    setOutput([
      { type: 'info', content: `演習を開始: ${scenario.title}` },
      { type: 'info', content: scenario.description }
    ]);
    setHistory([]);
    setHistoryIndex(-1);
  }, [engine]);


  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key !== null && !event.key.startsWith(PROGRESS_PREFIX)) return;
      try {
        if (event.storageArea !== window.localStorage) return;
        if ((event.key === null || event.key === SELECTION_KEY) && event.newValue === null && window.localStorage.getItem(SELECTION_KEY) === null) { const url = new URL(window.location.href); url.searchParams.delete('lesson'); window.history.replaceState(null,'',url); }
      } catch {
        setSaveError('保存領域にアクセスできません。ブラウザの保存設定を確認して、保存を再試行してください。');
        return;
      }
      const snapshot = storeRef.current?.snapshot();
      if (snapshot) {
        // Read the current disk, not event.newValue: queued events may already be stale.
        setHintUsage(new Map([...snapshot.hints,...pendingHints.current]));
        const unsaved = [...pendingCompletions.current.keys()];
        setCompletedIds(previous => completedFromSnapshot(snapshot, previous, unsaved));
        setCompletionDetails(previous => detailsFromSnapshot(snapshot, previous, pendingCompletions.current));
        if (snapshot.warnings.length) setSaveError(snapshot.warnings.join(' '));
      }
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  useEffect(() => { attemptStartedAt.current = performance.now(); }, []);

  const saveSelection = (id: string | null, nextCategory = category, nextSearch = search) => {
    const error = storeRef.current?.select({ lastId: id, category: nextCategory, search: nextSearch }) ?? (storeRef.current ? null : '演習選択を保存できません。保存を再試行してください。');
    if (error) setSaveError(error);
  };
  const chooseScenario = (scenario: Scenario) => {
    loadScenario(scenario);
    const visible = visibleScenarios.some(item => item.id === scenario.id);
    if (!visible) { setCategory('all'); setSearch(''); setDifficulty('all'); setCompletionFilter('all'); }
    const url = new URL(window.location.href); url.searchParams.set('lesson',scenario.id); window.history.pushState(null,'',url);
    saveSelection(scenario.id, visible ? category : 'all', visible ? search : '');
    notify(`${scenario.title} を初期状態から開始しました。`);
    commandRef.current?.focus();
  };
  const resetFreePractice = useCallback(() => {
    engine.loadState(new GitEngine().getState());
    setState(engine.getState());
    setCurrentScenario(null);
    setIsGoalMet(false);
    setCompletionReasons([]);
    setHintLevel(0);
    setSelectedFile(null);
    setResolvingFile(null);
    setEditingFile(null);
    setLastAttempt(null);
    setDeleteScope(null);
    setTerminalSession(previous => previous + 1);
    setGraphSession(previous => previous + 1);
    setOutput([{ type: 'info', content: '自由練習です。演習を選ばずに模擬Gitを試せます。' }]);
    setInput('');
    setHistory([]);
    setHistoryIndex(-1);
    notify('自由練習を初期状態にリセットしました。完了記録は保持しています。');
    commandRef.current?.focus();
  }, [engine, notify]);
  useEffect(() => {
    const onBack = () => {
      const id = new URLSearchParams(window.location.search).get('lesson');
      const scenario = scenarios.find(item => item.id === id);
      if (scenario) loadScenario(scenario); else resetFreePractice();
      const error = storeRef.current?.select({lastId:scenario?.id ?? null,category:'all',search:''}) ?? (storeRef.current ? null : '演習選択を保存できません。保存を再試行してください。');
      if (error) setSaveError(error);
      setCategory('all'); setSearch(''); setDifficulty('all'); setCompletionFilter('all');
    };
    window.addEventListener('popstate',onBack);
    return () => window.removeEventListener('popstate',onBack);
  }, [loadScenario,resetFreePractice]);
  const resumeSession = (session: SavedSession) => {
    const scenario = scenarios.find(item => item.id === session.scenarioId);
    if (scenario) loadScenario(scenario); else resetFreePractice();
    attemptStartedAt.current = null;
    engine.loadState(session.state); setState(engine.getState());
    setOutput(session.output); setHistory(session.history); setHintLevel(session.hintLevel);
    const attempt = session.lastAttempt ? {...session.lastAttempt,result:{...session.lastAttempt.result,...(session.lastAttempt.result.stateChanged ? {newState:session.state} : {})}} : null;
    setLastAttempt(attempt);
    const result = scenario ? assessGoal(session.state,scenario,attempt?.command,attempt?.result) : null;
    setIsGoalMet(result?.met ?? false); setCompletionReasons(result?.met ? result.conditions.map(item => item.label) : []);
    setCategory('all'); setSearch(''); setDifficulty('all'); setCompletionFilter('all');
    notify('途中状態を再開しました。');
    // Later commands skip recording once the goal shows as met, so a missing record must be written here.
    if (scenario && result?.met && !completedIds.has(scenario.id)) recordCompletion(scenario, result, session.hintLevel);
  };
  const recordCompletion = (scenario: Scenario, assessment: GoalAssessment, usedHintLevel = hintLevel) => {
    setIsGoalMet(true);
    setCompletionReasons(assessment.conditions.map(item => item.label));
    setCompletedIds(previous => new Set(previous).add(scenario.id));
    const timestamp = Date.now();
    // Monotonic clock: a wall-clock change during the attempt must not produce a negative time.
    const details: CompletionDetails = { hintLevel: usedHintLevel, ...(attemptStartedAt.current === null ? {} : { durationMs: Math.round(performance.now() - attemptStartedAt.current) }) };
    setCompletionDetails(previous => new Map(previous).set(scenario.id, details));
    const error = storeRef.current?.complete(scenario.id, timestamp, details) ?? (storeRef.current ? null : '保存領域を利用できません。保存を再試行してください。');
    if (error) {
      pendingCompletions.current.set(scenario.id, { completedAt: timestamp, details });
      setSaveError(error);
    } else pendingCompletions.current.delete(scenario.id);
    notify(`${scenario.title} の達成条件を満たしました。${error ? '完了記録の保存は失敗しました。' : '完了記録を保存しました。'}`);
  };
  const retrySaving = () => {
    try {
      if (!storeRef.current) storeRef.current = new ProgressStore(window.localStorage, new Set(scenarios.map(item => item.id)), new Set(categories));
      const errors: string[] = [];
      const selectionError = storeRef.current.select({ lastId: currentScenario?.id ?? null, category, search });
      if (selectionError) errors.push(selectionError);
      for (const [id, { completedAt, details }] of pendingCompletions.current) {
        const error = storeRef.current.complete(id, completedAt, details);
        if (error) errors.push(error); else pendingCompletions.current.delete(id);
      }
      for (const [id, level] of pendingHints.current) {
        const error = storeRef.current.reveal(id, level);
        if (error) errors.push(error); else pendingHints.current.delete(id);
      }
      const snapshot = storeRef.current.snapshot();
      setHintUsage(new Map([...snapshot.hints,...pendingHints.current]));
      const unsaved = [...pendingCompletions.current.keys()];
      setCompletedIds(previous => completedFromSnapshot(snapshot, previous, unsaved));
      setCompletionDetails(previous => detailsFromSnapshot(snapshot, previous, pendingCompletions.current));
      errors.push(...snapshot.warnings);
      setSaveError([...new Set(errors)].join(' '));
      notify(errors.length ? '保存を再試行しましたが、未保存または確認できない記録があります。' : '保存を再試行しました。');
    } catch { setSaveError('保存領域にアクセスできません。ブラウザの保存設定を確認してください。'); }
  };
  const refreshImportedProgress = () => {
    try {
      const store = storeRef.current ?? new ProgressStore(window.localStorage, scenarioIds, new Set(categories));
      storeRef.current = store;
      const snapshot = store.snapshot();
      setCompletedIds(previous => completedFromSnapshot(snapshot, previous, pendingCompletions.current.keys()));
      setCompletionDetails(previous => detailsFromSnapshot(snapshot, previous, pendingCompletions.current));
      const hints = new Map(snapshot.hints);
      for (const [id, level] of pendingHints.current) hints.set(id, Math.max(level, hints.get(id) ?? 0));
      setHintUsage(hints);
      setSaveError(snapshot.warnings.join(' '));
    } catch {
      const message = '取り込みは保存済みですが、保存領域を読み直せません。保存の許可を確認して再試行してください。';
      setSaveError(message);
      throw new Error(message);
    }
  };
  const deleteRecords = () => {
    const id = deleteScope === 'current' ? currentScenario?.id ?? null : undefined;
    const error = storeRef.current?.clear(id) ?? (storeRef.current ? null : '保存領域にアクセスできません。');
    if (error) {
      setSaveError(error);
      // Reveal the recovery message inside the small-screen sidebar after this explicit action.
      requestAnimationFrame(() => saveAlertRef.current?.focus());
      return;
    }
    if (id) {
      pendingCompletions.current.delete(id);
      pendingHints.current.delete(id);
      setHintUsage(previous => { const next = new Map(previous); next.delete(id); return next; });
      setCompletedIds(previous => { const next = new Set(previous); next.delete(id); return next; });
      setCompletionDetails(previous => { const next = new Map(previous); next.delete(id); return next; });
    } else if (id === undefined) {
      pendingCompletions.current.clear();
      pendingHints.current.clear();
      setCompletedIds(new Set()); setCompletionDetails(new Map()); setHintUsage(new Map());
      const url = new URL(window.location.href); url.searchParams.delete('lesson'); window.history.replaceState(null,'',url);
    }
    // Unsaved completions or hints still need the retry banner; deleting a checkpoint does not save them.
    if (!pendingCompletions.current.size && !pendingHints.current.size) setSaveError('');
    setDeleteScope(null);
    notify('保存記録を削除しました。現在のGit状態はそのままです。');
    commandRef.current?.focus();
  };
  const openHint = () => {
    if (!currentScenario || currentScenario.practiceMode === 'independent' || hintLevel >= 4) return;
    const next = hintLevel + 1;
    setHintUsage(previous => new Map(previous).set(currentScenario.id, Math.max(next,previous.get(currentScenario.id) ?? 0)));
    setHintLevel(next);
    const error = storeRef.current?.reveal(currentScenario.id, next) ?? (storeRef.current ? null : 'ヒント利用を保存できません。保存を再試行してください。');
    if (error) { pendingHints.current.set(currentScenario.id, Math.max(next, pendingHints.current.get(currentScenario.id) ?? 0)); setSaveError(error); }
    else pendingHints.current.delete(currentScenario.id);
  };



  /**
   * Handles submission of git commands from the terminal input.
   */
  const handleCommand = (e: React.FormEvent) => {
    e.preventDefault();
    if (composing.current || !input.trim()) return;

    const cmd = input.trim();
    setOutput(prev => [...prev, { type: 'command', content: `$ ${cmd}` }]);
    setHistory(prev => [...prev, cmd]);
    setHistoryIndex(-1); // Reset history index

    if (cmd === 'clear') {
      setTerminalSession(previous => previous + 1);
      setOutput([]);
      setInput('');
      return;
    }

    // コマンド実行
    let result: CommandResult;
    // execute restores its own state on any error, so no copy is taken here; this catch only reports.
    const versionBefore = engine.version;
    try { result = engine.execute(cmd); }
    catch {
      result = { success: false, message: '予期しないエラーが起きたため、このコマンドの直前へ戻しました。入力を確認するか演習をリセットしてください。' };
    }
    setLastAttempt({ command: cmd, result });
    if (result.message) {
      setOutput(prev => [...prev, { type: result.success ? 'success' : 'error', content: result.message }]);
    }

    // Conflicts can change files even when the command reports failure, so the version decides, not success.
    // An unchanged state keeps the same object, which spares the copy and the graph's layout and re-render.
    const changed = engine.version !== versionBefore;
    const nextState = changed ? engine.getState() : state;
    if (changed) setState(nextState);
    if (nextState.activeWorktree !== state.activeWorktree) setSelectedFile(null);
    if (resolvingFile && !engine.isConflictResolutionCurrent(resolvingFile)) setResolvingFile(null);
    const nextAssessment = currentScenario ? assessGoal(nextState, currentScenario, cmd, result) : null;
    if (currentScenario && !isGoalMet && nextAssessment?.met) {
      recordCompletion(currentScenario, nextAssessment);
      setOutput(prev => [...prev, { type: 'success', content: '達成条件を満たしました。完了後の解説を確認できます。' }]);
    } else if (!result.success) {
      notify(guidance?.title !== operationGuidance(nextState)?.title && operationGuidance(nextState)
        ? `${operationGuidance(nextState)!.title}。状態と復旧方法を確認してください。`
        : `コマンドが失敗しました。${result.message.split('\n')[0].slice(0, 180)}`);
    } else if (guidance?.title !== operationGuidance(nextState)?.title) {
      notify(operationGuidance(nextState) ? `${operationGuidance(nextState)!.title}。状態案内を確認してください。` : '進行中の操作が終了しました。');
    }

    setInput('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (composing.current || e.nativeEvent.isComposing || e.keyCode === 229) {
      if (e.key === 'Enter') e.preventDefault();
      return;
    }
    if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && e.currentTarget.selectionStart === input.length && e.currentTarget.selectionEnd === input.length && !/\s$/.test(input)) {
      const suggestions = commandSuggestions(input, state);
      if (suggestions.length === 1) { e.preventDefault(); setInput(suggestions[0].value); setHistoryIndex(-1); return; }
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (history.length === 0) return;
      
      const newIndex = historyIndex === -1 ? history.length - 1 : Math.max(0, historyIndex - 1);
      setHistoryIndex(newIndex);
      setInput(history[newIndex]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (history.length === 0 || historyIndex === -1) return;
      
      const newIndex = historyIndex + 1;
      if (newIndex >= history.length) {
        setHistoryIndex(-1);
        setInput('');
      } else {
        setHistoryIndex(newIndex);
        setInput(history[newIndex]);
      }
    }
  };

  const previewFile = selectedFile === null ? null : { path: selectedFile, content: state.workingDirectory[selectedFile] };

  /**
   * UIでコンフリクトが解消されたときのコールバック。
   * ワーキングディレクトリを解消された内容で更新します。
   */
  const handleResolve = (path: string, resolvedContent: string) => {
    if (!resolvingFile || resolvingFile.path !== path) return;
    const result = engine.resolveConflict(resolvingFile, resolvedContent);
    setResolvingFile(null);
    setOutput(prev => [...prev, { type: result.success ? 'success' : 'error', content: result.message }]);
    if (!result.success) { notify(result.message); focusReturn.current = true; return; }
    setState(engine.getState());
    setLastAttempt({ command: '', result });
    notify(result.success ? '競合の解決内容を適用しました。stageと続行の条件を確認してください。' : result.message);
    const nextAssessment = currentScenario ? assessGoal(engine.getState(), currentScenario, '', result) : null;
    if (currentScenario && !isGoalMet && nextAssessment?.met) recordCompletion(currentScenario, nextAssessment);
    focusReturn.current = true;
  };

  const beginFileEdit = (path:string|null) => {
    fileReturnPath.current=path;setEditingFile(openWorkingFile(engine.getState(),path));setSelectedFile(null);setResolvingFile(null);focusPanel.current=true;
  };
  const applyFileEdit = (path:string,content:string|undefined):CommandResult => {
    if(!editingFile)return {success:false,message:'編集を開き直してください。'};
    const result=applyWorkingFile(engine,editingFile,path,content);
    if(!result.success){notify(result.message);return result;}
    const next=engine.getState();setState(next);setLastAttempt({command:'',result});
    setOutput(previous=>[...previous,{type:'info',content:`作業ファイルを${content===undefined?'削除':'保存'}しました: ${path}。stage・commitは別の操作です。`}]);
    const assessment=currentScenario?assessGoal(next,currentScenario,'',result):null;
    if(currentScenario && !isGoalMet && assessment?.met)recordCompletion(currentScenario,assessment);
    else notify(`作業ファイルを${content===undefined?'削除':'保存'}しました。`);
    setEditingFile(null);setSelectedFile(content===undefined?null:path);fileReturnPath.current=path;
    if(content===undefined)focusReturn.current=true;else focusPanel.current=true;
    return result;
  };
  const closeFile = () => {
    setSelectedFile(null);
    setResolvingFile(null);
    setEditingFile(null);
    focusReturn.current = true;
  };
  useEffect(() => {
    if (focusPanel.current) {
      const selector=editingFile ? editingFile.path===null ? 'input' : 'textarea' : 'button';
      filePanelRef.current?.querySelector<HTMLElement>(selector)?.focus();
      focusPanel.current = false;
    } else if (focusReturn.current) {
      const target = [...(filePanelRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(button => button.getAttribute('aria-label') === `${fileReturnPath.current}を開く`);
      (target ?? commandRef.current)?.focus();
      focusReturn.current = false;
    }
  }, [selectedFile, resolvingFile, editingFile]);

  return (
    <main className="flex flex-col min-h-screen lg:flex-row lg:h-screen bg-gray-950 text-gray-100 font-sans lg:overflow-hidden">
      <a href="#command-input" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:p-3 focus:bg-gray-900 focus:text-blue-200">コマンド入力へ移動</a>
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only"><span key={notice.count}>{notice.text}</span></div>
      {/* サイドバー: シナリオ */}
      <aside aria-label="学習する演習" className="lg:w-72 lg:shrink-0 max-h-96 lg:max-h-none bg-gray-900 border-b lg:border-b-0 lg:border-r border-gray-800 flex flex-col overflow-y-auto">
        <div className="p-4 border-b border-gray-800 flex items-center gap-2 font-bold text-lg text-blue-400">
          <BookOpen className="w-5 h-5" />
          演習を選ぶ
        </div>
        <div className="p-3 space-y-3 border-b border-gray-800">
          <div>
            <label htmlFor="course-category" className="block mb-1 text-sm text-gray-300">学習コース</label>
            <select id="course-category" value={category} onChange={event => { setCategory(event.target.value); saveSelection(currentScenario?.id ?? null, event.target.value); }} className="w-full min-h-11 bg-gray-950 text-gray-100 border border-gray-700 rounded px-2 focus-visible:outline-2 focus-visible:outline-blue-400">
              <option value="all">すべてのコース</option>
              {categories.map(item => <option key={item} value={item}>{item}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="exercise-search" className="block mb-1 text-sm text-gray-300">演習を検索</label>
            <input id="exercise-search" type="search" value={search} maxLength={512} onChange={event => { setSearch(event.target.value); saveSelection(currentScenario?.id ?? null, category, event.target.value); }} placeholder="操作やコマンド名" className="w-full min-h-11 bg-gray-950 text-gray-100 placeholder:text-gray-400 border border-gray-700 rounded px-3 focus-visible:outline-2 focus-visible:outline-blue-400" />
          </div>
          <p className="text-xs text-gray-400">難易度は操作の判断量に基づく編集上の分類です。所要時間は未計測の目安です。</p>
          <label className="block text-sm">難易度<select aria-label="難易度" value={difficulty} onChange={event => setDifficulty(event.target.value)} className="block w-full min-h-11 bg-gray-950 border border-gray-700 rounded"><option value="all">すべて</option><option value="beginner">初級</option><option value="intermediate">中級</option><option value="advanced">上級</option></select></label>
          <label className="block text-sm">完了状態<select aria-label="完了状態" value={completionFilter} onChange={event => setCompletionFilter(event.target.value)} className="block w-full min-h-11 bg-gray-950 border border-gray-700 rounded"><option value="all">すべて</option><option value="unfinished">未完了</option><option value="completed">完了済み・復習</option><option value="unaided">前回ヒントなしで完了</option><option value="hinted">前回ヒントを使って完了</option></select></label>
          <Link href="/" tabIndex={0} className="inline-block min-h-11 text-blue-200 underline">ホームへ戻る</Link>
          {currentScenario ? <a tabIndex={0} href={`?lesson=${encodeURIComponent(currentScenario.id)}`} className="block min-h-11 text-blue-200 underline">この演習の固定リンク</a> : null}
          <p aria-live="polite" className="text-xs text-gray-300">{visibleScenarios.length} / {scenarios.length} 演習 · {completedIds.size} 完了</p>
          {!currentScenario ? <button tabIndex={0} onClick={() => chooseScenario(learningPath[0])} className="min-h-11 px-2 border border-blue-500/50 rounded text-blue-200">基本操作から始める</button> : null}
          <button tabIndex={0} onClick={() => { resetFreePractice(); saveSelection(null); const url = new URL(window.location.href); url.searchParams.set('lesson','free'); window.history.pushState(null,'',url); }} className="min-h-11 px-2 border border-gray-600 rounded text-gray-200">自由練習に切り替える</button>
          <p className="text-xs text-gray-300">切り替えると現在のGitの途中状態は破棄されます。完了記録は残ります。</p>
        </div>
        <LearningReference />
        <LearningTransfer ids={scenarioIds} categories={new Set(categories)} scenarioId={currentScenario?.id ?? null}
          capture={() => ({version:1,scenarioId:currentScenario?.id ?? null,state:engine.getState(),output,history,hintLevel,lastAttempt:lastAttempt ? {command:lastAttempt.command,result:{success:lastAttempt.result.success,message:lastAttempt.result.message,stateChanged:!!lastAttempt.result.newState}} : null})}
          resume={resumeSession} imported={refreshImportedProgress} />
        <details className="p-3 border-b border-gray-800 text-sm">
          <summary tabIndex={0} className="min-h-11 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-400">保存と再開</summary>
          <p className="text-gray-300 mb-2">このブラウザに完了日時・ヒント利用・最後の演習とコース・検索を保存します。通常の再読み込みは演習の初期状態から再開します。「途中状態・バックアップ」で保存したGitと端末履歴は、再開ボタンで復元できます。</p>
          <p className="text-gray-300 mb-2">演習のリセットは保存記録を消しません。別タブの完了・削除は一覧に反映します。別タブの演習選択で現在の演習は切り替わりません。</p>
          <div className="flex flex-wrap gap-2">
            <button tabIndex={0} onClick={() => setDeleteScope('current')} className="min-h-11 px-2 border border-gray-600 rounded">{currentScenario ? 'この演習の保存記録を削除' : '自由練習の途中保存を削除'}</button>
            <button tabIndex={0} onClick={() => setDeleteScope('all')} className="min-h-11 px-2 border border-gray-600 rounded">すべての保存記録を削除</button>
          </div>
          {deleteScope ? <div className="mt-2">
            <p>{deleteScope === 'all' ? 'すべての完了・ヒント・演習選択・保存した途中状態' : currentScenario ? '現在の演習の完了・ヒント・保存した途中状態' : '自由練習の保存した途中状態'}の記録を削除します。現在のGit状態は変わりません。</p>
            <button tabIndex={0} onClick={deleteRecords} className="min-h-11 px-3 text-red-300">削除する</button>
            <button tabIndex={0} onClick={() => { setDeleteScope(null); commandRef.current?.focus(); }} className="min-h-11 px-3">キャンセル</button>
          </div> : null}
        </details>
        {saveError ? <div className="p-3 text-sm text-amber-200 border-b border-gray-800">
          <p ref={saveAlertRef} role="alert" tabIndex={-1} className="focus-visible:outline-2 focus-visible:outline-blue-400">{saveError}</p>
          <button tabIndex={0} onClick={retrySaving} className="min-h-11 underline">保存を再試行</button>
        </div> : null}
        <div tabIndex={-1} className="flex-1 min-h-20 overflow-auto p-2 space-y-2">
          {visibleScenarios.length === 0 ? <p className="p-3 text-sm text-gray-300">該当する演習がありません。検索語やコースを変更してください。</p> : null}
          {visibleScenarios.map(scenario => (
            <button tabIndex={0}
              key={scenario.id}
              onClick={() => chooseScenario(scenario)}
              aria-pressed={currentScenario?.id === scenario.id}
              className={clsx(
                "w-full text-left p-3 rounded-lg text-sm transition-colors border focus-visible:outline-2 focus-visible:outline-blue-400",
                currentScenario?.id === scenario.id 
                  ? "bg-blue-900/30 border-blue-500/50 text-blue-200" 
                  : "bg-gray-800/50 border-transparent hover:bg-gray-800 text-gray-300 hover:text-gray-100"
              )}
            >
              <div className="font-bold mb-1">{scenario.title}</div>
              <p className="text-xs">{{beginner:'初級・目安3〜5分',intermediate:'中級・目安5〜10分',advanced:'上級・目安10〜20分'}[scenario.difficulty]}</p>
              {completedIds.has(scenario.id) ? <span className="text-xs text-green-300">完了済み{completionNote(scenario.id)}</span> : null}
              <div className="text-xs opacity-70 line-clamp-2">{scenario.description}</div>
            </button>
          ))}
        </div>
      </aside>

      {/* 中央パネル: ターミナル */}
      <div className="lg:w-2/5 min-w-0 h-[36rem] lg:h-auto flex flex-col border-b lg:border-b-0 lg:border-r border-gray-800">
        <div className="p-4 border-b border-gray-800 bg-gray-900 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Terminal className="w-5 h-5 text-green-400" />
            <h1 className="font-bold text-lg">ターミナル</h1>
          </div>
          <button tabIndex={0}
            onClick={() => { if (currentScenario) { loadScenario(currentScenario); notify("演習を初期状態にリセットしました。保存記録は保持しています。"); commandRef.current?.focus(); } else resetFreePractice(); }}
            aria-label="現在の演習を最初からやり直す"
            className="min-w-11 min-h-11 flex items-center justify-center p-2 hover:bg-gray-800 rounded-full text-gray-400 hover:text-white transition-colors"
            title="演習をやり直す"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
        {state.activeWorktree ? <p className="px-4 py-2 text-xs font-mono text-gray-300 break-all border-b border-gray-800">仮想作業場所: {state.activeWorktree}</p> : null}

        <div className="min-h-0 flex-1 flex flex-col">
        <div role={currentScenario || guidance ? 'region' : undefined} aria-label={currentScenario || guidance ? '演習の説明と操作案内' : undefined} tabIndex={currentScenario || guidance ? 0 : undefined} className="min-h-0 max-h-[60%] shrink overflow-auto focus-visible:outline-2 focus-visible:outline-blue-400">
        {/* ターミナル内のシナリオ情報オーバーレイ */}
        {currentScenario && (
          <div className="bg-blue-900/20 border-b border-blue-500/20 p-3 text-sm">
            <div className="font-bold text-blue-300 flex items-center gap-2">
              <HelpCircle className="w-4 h-4" />
              達成条件:
            </div>
            <p className="text-gray-300 mt-1">{currentScenario.description}</p>
            <details className="mt-2 text-gray-300">
              <summary tabIndex={0} className="min-h-11 cursor-pointer">この演習の前提</summary>
              <p>各演習は独立した初期状態から始まります。前の演習の途中状態や完了は必要ありません。</p>
              {preparation.length ? <><p className="mt-2">先に練習すると理解しやすい操作:</p>
                {preparation.map(item => <button tabIndex={0} key={item.id} onClick={() => chooseScenario(item)} className="block min-h-11 text-left text-blue-200 underline">{item.title}</button>)}</> : <p>Gitの初期化から始める演習です。</p>}
            </details>
            <ul aria-label="達成条件" className="mt-2 space-y-1">
              {assessment?.conditions.map(condition => <li key={condition.id} className="break-words">
                <span className={condition.met ? 'text-green-300' : 'text-gray-300'}>{condition.met ? '達成' : '未達'}: {condition.label}</span>
              </li>)}
            </ul>
            <div className="mt-3">
              {currentScenario.practiceMode === 'independent' ? <p className="text-gray-300">この総合課題ではヒントを表示しません。達成条件と状態から操作を選んでください。達成後に解答例を確認できます。</p> : <>
              <p className="text-gray-300">ヒントは必要なときだけ開けます。</p>
              {hints.slice(0, hintLevel).map((hint, index) => <div key={hint.title} id={`hint-${index}`} className="mt-2">
                <h2 className="font-bold text-blue-200">{index + 1}. {hint.title}</h2>
                <p className="whitespace-pre-wrap break-words text-gray-300">{hint.text}</p>
              </div>)}
              <button tabIndex={0} onClick={openHint} disabled={hintLevel >= 4} aria-expanded={hintLevel > 0} className="min-h-11 mt-1 px-3 border border-blue-500/50 rounded text-blue-200 disabled:opacity-50">{hintLevel < 4 ? `ヒント ${hintLevel + 1}: ${hints[hintLevel]?.title}を開く` : 'すべてのヒントを表示中'}</button>
              </>}
            </div>
            {isGoalMet && (
              <section aria-label="完了後の解説" className="mt-3 space-y-2">
              <motion.div 
                initial={reducedMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={reducedMotion ? { duration: 0 } : undefined}
                className="mt-2 p-2 bg-green-500/20 text-green-300 rounded flex items-center gap-2 font-bold"
              >
                <CheckCircle className="w-4 h-4" />
                演習を達成しました！
              </motion.div>
              {currentScenario.practiceMode === 'independent' ? <details><summary tabIndex={0} className="min-h-11 cursor-pointer">総合課題の解答例</summary><p className="whitespace-pre-wrap break-words">{currentScenario.solution?.join('\n')}</p><p>これは一例です。必要な状態を満たす別の手順でも達成できます。</p></details> : null}
              <h2 className="font-bold text-green-300">なぜ達成したか</h2>
              <p className="text-gray-300">{lessonNotes[currentScenario.id].concept}</p>
              <details className="text-gray-300">
                <summary tabIndex={0} className="min-h-11 cursor-pointer">達成時に満たした条件</summary>
                <ul className="space-y-1">{completionReasons.map((reason, index) => <li key={index} className="break-words">{reason}</li>)}</ul>
                <p className="mt-2">達成した時点の記録です。その後の操作で現在の条件が変わることがあります。</p>
              </details>
              <p className="text-gray-300">{currentDetail?.durationMs === undefined ? '所要時間の記録はありません（途中状態から再開した完了と、記録を始める前の完了には残りません）。' : `記録した所要時間: ${formatDuration(currentDetail.durationMs)}（演習を開いてから達成まで。このブラウザにだけ保存します）`}{currentDetail?.hintLevel ? ` ヒントを${currentDetail.hintLevel}段階まで開きました。完了状態の「前回ヒントを使って完了」から、ヒントなしで再挑戦できます。` : ''}</p>
              <p className="text-gray-300">実務での注意: {lessonNotes[currentScenario.id].caution}</p>
              {nextLesson ? <button tabIndex={0} onClick={() => chooseScenario(nextLesson)} className="min-h-11 px-3 text-left border border-blue-500/50 rounded text-blue-200">次のおすすめ: {nextLesson.title}</button> : <p className="text-green-300">すべての演習に完了記録があります。自由に選んで復習できます。</p>}
              <p className="text-gray-300">演習は一覧から自由に選べます。別の演習を選ぶと、現在のGitの途中状態は破棄されます。</p>
              </section>
            )}
          </div>
        )}

        {guidance ? <section aria-label="操作中の状態" className="p-3 border-b border-gray-700 text-sm space-y-2">
          <h2 className="font-bold text-amber-200">{guidance.title}</h2>
          <p className="text-gray-300 break-words">{guidance.detail}</p>
          <p className="text-gray-300">入力候補を選び、内容を確認してEnterで実行します。</p>
          <div className="flex flex-wrap gap-2">{guidance.commands.map(command => <button tabIndex={0} key={command} onClick={() => { setInput(command); commandRef.current?.focus(); }} className="min-h-11 px-2 rounded border border-gray-600 text-gray-100 font-mono break-all text-left">{command}</button>)}</div>
        </section> : null}
        {state.operation?.awaiting === 'todo' ? (
          <div className="p-3 border-b border-gray-700 space-y-2">
            <label htmlFor="rebase-todo" className="block font-bold text-sm">コミットの整理</label>
            <p className="text-sm text-gray-300">pick / reword / edit / squash / fixup / drop を指定し、行を並べ替えられます。</p>
            <textarea id="rebase-todo" value={state.operation.todo ?? ''} onChange={event => { engine.setRebaseTodo(event.target.value); setState(engine.getState()); }} rows={4} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} className="w-full bg-gray-950 text-gray-100 border border-gray-700 rounded p-2 font-mono text-base focus-visible:outline-2 focus-visible:outline-blue-400" />
            <p className="text-sm text-gray-300">編集後に git rebase --continue を実行してください。</p>
          </div>
        ) : null}
        </div>
        <TerminalOutput key={terminalSession} lines={output} />

        </div>
        <form onSubmit={handleCommand} className="p-4 bg-gray-900 border-t border-gray-800">
          <div className="flex-1 flex items-center gap-2 bg-black rounded px-3 py-2 border border-gray-700 focus-within:border-blue-500 transition-colors">
            <span className="text-green-400">$</span>
            <input
              ref={commandRef}
              id="command-input"
              type="text"
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              onCompositionStart={() => { composing.current = true; }}
              onCompositionEnd={() => { composing.current = false; }}
              aria-label="演習コマンド"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              className="flex-1 min-w-0 bg-transparent outline-none font-mono text-base placeholder:text-gray-400"
              placeholder={state.patchSession ? 'y / n / q を入力' : 'git status などを入力'}
            />
          </div>
        </form>
          <CommandAssistance key={terminalSession} value={input} history={history} state={state} onSelect={value=>{setInput(value);setHistoryIndex(-1);commandRef.current?.focus();}} />
      </div>

      {/* 右パネル: 可視化とファイル */}
      <div className="flex-1 min-w-0 h-[36rem] lg:h-auto flex flex-col bg-gray-900">
        <div className="h-2/3 flex flex-col border-b border-gray-800">
          <div className="p-4 border-b border-gray-800 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-bold text-lg flex items-center gap-2">
              <Play className="w-5 h-5 text-purple-400" />
              コミットとファイル
            </h2>
            <div className="flex gap-4 text-sm text-gray-400">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-blue-500"></span> コミット
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-green-500"></span> ブランチ
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-yellow-500"></span> HEAD
              </div>
            </div>
          </div>
          
          <div className="flex-1 relative overflow-hidden bg-gray-950/50">
            <GitGraph key={graphSession} state={state} />
            
            {Object.keys(state.commits).length === 0 && (
              <div className="absolute inset-0 flex items-center justify-center text-gray-400 pointer-events-none">
                <p>コミットを記録すると履歴が表示されます。</p>
              </div>
            )}
          </div>
        </div>

        {/* ワーキングディレクトリ / ファイルリスト */}
        <div className="flex-1 flex flex-col bg-gray-900 overflow-hidden">
          <div className="p-3 border-b border-gray-800 font-bold text-sm text-gray-400 flex flex-wrap gap-2 justify-between items-center">
            <span>作業ツリー</span>
            <button type="button" tabIndex={0} disabled={!!editingFile} onClick={()=>beginFileEdit(null)} className="min-h-11 px-2 underline text-blue-200 disabled:opacity-50">ファイルを作成</button>
            <span className="text-xs normal-case text-gray-300">
              <span className="text-yellow-500">●</span> 変更
              <span className="text-green-500 ml-2">●</span> ステージ
              <span className="text-red-500 ml-2">●</span> 競合
            </span>
          </div>
          <div ref={filePanelRef} onKeyDown={event => { if (event.key === "Escape" && !event.nativeEvent.isComposing && event.keyCode!==229 && (selectedFile || resolvingFile || editingFile)) { event.preventDefault(); closeFile(); } }} className="flex-1 overflow-auto">
            {editingFile ? <WorkingFileEditor draft={editingFile} onApply={applyFileEdit} onClose={closeFile} /> : resolvingFile && engine.isConflictResolutionCurrent(resolvingFile) ? (
              <ConflictSolver 
                key={`${resolvingFile.path}:${resolvingFile.revision}`}
                filePath={resolvingFile.path} 
                content={resolvingFile.content} 
                onResolve={handleResolve} 
                onCancel={closeFile}
              />
            ) : previewFile ? (
              <FilePreview
                file={previewFile}
                state={state}
                onEdit={()=>beginFileEdit(previewFile.path)}
                onClose={closeFile}
              />
            ) : null}
            <div hidden={!!editingFile || !!resolvingFile || !!previewFile}>
              <FileTree 
                state={state} 
                onFileClick={(path) => {
                  fileReturnPath.current = path;
                  focusPanel.current = true;
                  const session = engine.openConflictResolution(path);
                  if (session) {
                    setResolvingFile(session);
                    setSelectedFile(null);
                  } else {
                    setSelectedFile(path);
                    setResolvingFile(null);
                  }
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
