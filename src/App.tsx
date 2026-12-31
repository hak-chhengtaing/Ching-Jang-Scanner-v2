import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  FileStack,
  FolderOpen,
  Globe,
  Home,
  Image as ImageIcon,
  Menu,
  Moon,
  Monitor,
  PenTool,
  ScanText,
  Settings,
  Sun,
  User,
  X,
} from 'lucide-react';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { BrandLogo } from './components/BrandLogo';
import { ExportDialog, type ExportDialogSource } from './components/common/ExportDialog';
import { LandingPage } from './components/LandingPage';
import { LoadingScreen } from './components/LoadingScreen';
import { PdfExportModal } from './components/PdfExportModal';
import { ToastContainer } from './components/ToastContainer';
import type { EditorTabId, QuickToolAction, SignToolTab } from './data/quickTools';
import { formatTranslation, getTranslations } from './i18n/translations';
import {
  type AppLanguage,
  type AppView,
  DEFAULT_ADJUSTMENTS,
  DEFAULT_EDIT_STATE,
  type DocumentFolder,
  type PdfExportSettings,
  type PdfToolTab,
  type SavedSignature,
  type ScanDocument,
  type ScannedPage,
  type ThemeMode,
  type ToastMessage,
} from './types/scanner';
import { generateId, processUploadedImageFile } from './utils/canvasEngine';
import { formatBytes } from './utils/pdfUtils';
import { seedSampleDataIfFirstRun } from './utils/sampleDocs';
import {
  MAX_IMAGE_FILE_MB,
  MAX_PDF_FILE_MB,
  validateImageFilesWithSignatures,
  validatePdfFiles,
} from './utils/uploadValidation';

// Heavy workspace views are code-split so the landing screen and first paint
// do not download the editor, PDF engine, or OCR libraries up front.
const DashboardView = lazy(() =>
  import('./components/DashboardView').then((m) => ({ default: m.DashboardView })),
);
const DocumentEditor = lazy(() =>
  import('./components/DocumentEditor').then((m) => ({ default: m.DocumentEditor })),
);
const ScannerView = lazy(() =>
  import('./components/ScannerView').then((m) => ({ default: m.ScannerView })),
);
const SignPdfView = lazy(() =>
  import('./components/SignPdfView').then((m) => ({ default: m.SignPdfView })),
);
const PdfToolsView = lazy(() =>
  import('./components/PdfToolsView').then((m) => ({ default: m.PdfToolsView })),
);
const ImageConverterView = lazy(() =>
  import('./components/ImageConverterView').then((m) => ({ default: m.ImageConverterView })),
);
const OcrView = lazy(() =>
  import('./components/OcrView').then((m) => ({ default: m.OcrView })),
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView })),
);
const AboutView = lazy(() =>
  import('./components/AboutView').then((m) => ({ default: m.AboutView })),
);

function ViewFallback({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-1 items-center justify-center p-8 text-sm text-slate-500 dark:text-slate-400"
    >
      <span className="inline-flex items-center gap-2">
        <span
          aria-hidden="true"
          className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600 dark:border-slate-700 dark:border-t-blue-400"
        />
        {label}
      </span>
    </div>
  );
}
import {
  clearAllLocalData,
  deleteDocument,
  deleteFolderAndUnfileDocs,
  deleteSignature,
  getAllDocuments,
  getAllFolders,
  getAllSignatures,
  getStorageStats,
  loadLanguagePreference,
  loadThemePreference,
  requestPersistentStorage,
  restoreBackupJson,
  saveDocument,
  saveFolder,
  saveLanguagePreference,
  saveSignature,
  saveThemePreference,
  type StorageStats,
} from './utils/storage';

export default function App() {
  const [language, setLanguage] = useState<AppLanguage>(() => loadLanguagePreference());
  const [theme, setTheme] = useState<ThemeMode>(() => loadThemePreference());
  const [view, setView] = useState<AppView>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') return 'dashboard';
    } catch {
      // Ignore URL read error
    }
    return 'landing';
  });
  const [isBootLoading, setIsBootLoading] = useState<boolean>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('autostart') !== '1';
    } catch {
      return false;
    }
  });
  const [scannerTab, setScannerTab] = useState<'camera' | 'upload'>('camera');
  const [pdfToolsTab, setPdfToolsTab] = useState<PdfToolTab>('images-to-pdf');
  const [signPdfTab, setSignPdfTab] = useState<SignToolTab>('sign');
  const [editorInitialTab, setEditorInitialTab] = useState<EditorTabId>('filters');

  const [documents, setDocuments] = useState<ScanDocument[]>([]);
  const [folders, setFolders] = useState<DocumentFolder[]>([]);
  const [signatures, setSignatures] = useState<SavedSignature[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string | 'all' | 'unfiled'>('all');
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [storageStats, setStorageStats] = useState<StorageStats>({
    dbBytes: 0,
    quotaBytes: null,
    usageBytes: null,
    remainingBytes: null,
    usagePct: null,
    warningLevel: 'unknown',
    docCount: 0,
    pageCount: 0,
  });

  const [exportingDoc, setExportingDoc] = useState<ScanDocument | null>(null);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportProgress, setExportProgress] = useState('');
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const t = getTranslations(language);
  const toastTimersRef = useRef<Map<string, number>>(new Map());

  const notify = useCallback((type: ToastMessage['type'], message: string) => {
    const id = generateId('toast');
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    const timer = window.setTimeout(() => {
      toastTimersRef.current.delete(id);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3600);
    toastTimersRef.current.set(id, timer);
  }, []);

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  // Sync HTML lang attribute
  useEffect(() => {
    document.documentElement.lang = language;
    saveLanguagePreference(language);
  }, [language]);

  // Sync Dark / Light / System theme on <html>
  useEffect(() => {
    saveThemePreference(theme);
    const apply = () => {
      const prefersDark =
        typeof window !== 'undefined' &&
        window.matchMedia &&
        window.matchMedia('(prefers-color-scheme: dark)').matches;
      const shouldBeDark = theme === 'dark' || (theme === 'system' && prefersDark);
      document.documentElement.classList.toggle('dark', shouldBeDark);
    };
    apply();
    if (theme === 'system' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
  }, [theme]);

  // Close the mobile "More" sheet with Escape
  useEffect(() => {
    if (!mobileMoreOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileMoreOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [mobileMoreOpen]);

  // Load IndexedDB state & seed realistic sample documents once on first run
  const refreshLibrary = useCallback(async () => {
    const [docs, flds, sigs, stats] = await Promise.all([
      getAllDocuments(),
      getAllFolders(),
      getAllSignatures(),
      getStorageStats(),
    ]);
    setDocuments(docs);
    setFolders(flds);
    setSignatures(sigs);
    setStorageStats(stats);
  }, []);

  useEffect(() => {
    let active = true;
    const bootTimer = window.setTimeout(() => {
      if (active) setIsBootLoading(false);
    }, 650);
    (async () => {
      try {
        void requestPersistentStorage();
        await seedSampleDataIfFirstRun();
        if (active) await refreshLibrary();
      } catch {
        // Ignore initialization errors gracefully
      }
    })();
    return () => {
      active = false;
      window.clearTimeout(bootTimer);
    };
  }, [refreshLibrary]);

  // Document CRUD helpers
  const handleSaveDoc = useCallback(
    async (doc: ScanDocument) => {
      await saveDocument(doc);
      await refreshLibrary();
    },
    [refreshLibrary],
  );

  const handleCreateDocFromPages = async (pages: ScannedPage[], baseName?: string) => {
    const now = Date.now();
    const doc: ScanDocument = {
      id: generateId('doc'),
      name: baseName || `Scan ${new Date(now).toLocaleDateString()}`,
      folderId:
        selectedFolderId !== 'all' && selectedFolderId !== 'unfiled' ? selectedFolderId : null,
      pages,
      createdAt: now,
      updatedAt: now,
      sizeBytes: 0,
    };
    await saveDocument(doc);
    await refreshLibrary();
    setActiveDocId(doc.id);
    setView('editor');
  };

  const handleQuickUploadImages = async (files: File[]) => {
    const validation = await validateImageFilesWithSignatures(files);
    if (validation.heic.length > 0) {
      notify('warning', t.validation.heicTitle);
    }
    if (validation.invalidSignature.length > 0) {
      notify('error', t.validation.invalidImageSignature);
    }
    if (validation.unsupported.length > 0) {
      notify(
        'error',
        formatTranslation(t.common.unsupportedImagesSkipped, { count: validation.unsupported.length }),
      );
    }
    if (validation.tooLarge.length > 0) {
      notify(
        'warning',
        formatTranslation(t.common.tooLargeImagesSkipped, {
          count: validation.tooLarge.length,
          max: MAX_IMAGE_FILE_MB,
        }),
      );
    }
    if (validation.duplicates.length > 0) {
      notify(
        'info',
        formatTranslation(t.common.duplicateImagesSkipped, { count: validation.duplicates.length }),
      );
    }
    const valid = validation.accepted;
    if (valid.length === 0) {
      if (validation.rejected.length === 0) notify('error', t.dashboard.invalidFile);
      return;
    }
    if (storageStats && storageStats.warningLevel !== 'ok' && storageStats.usagePct !== null) {
      notify(
        'warning',
        formatTranslation(t.validation.batchStorageWarning, { pct: storageStats.usagePct }),
      );
    }
    try {
      const pages: ScannedPage[] = [];
      let failedCount = 0;
      for (const file of valid) {
        try {
          const res = await processUploadedImageFile(file);
          if (res.wasResized && res.originalWidth && res.originalHeight) {
            notify(
              'info',
              formatTranslation(t.validation.resizedToCanvasLimit, {
                w: res.width,
                h: res.height,
                ow: res.originalWidth,
                oh: res.originalHeight,
              }),
            );
          }
          pages.push({
            id: generateId('page'),
            originalDataUrl: res.originalDataUrl,
            thumbnailDataUrl: res.thumbnailDataUrl,
            width: res.width,
            height: res.height,
            edits: {
              ...DEFAULT_EDIT_STATE,
              adjustments: { ...DEFAULT_ADJUSTMENTS },
              cropQuad: [
                { x: 0, y: 0 },
                { x: 1, y: 0 },
                { x: 1, y: 1 },
                { x: 0, y: 1 },
              ],
              annotations: [],
            },
            sourceMime: file.type || undefined,
            sourceBytes: file.size,
            createdAt: Date.now(),
          });
        } catch {
          failedCount += 1;
        }
      }
      if (pages.length === 0) {
        notify('error', t.common.error);
        return;
      }
      const name =
        valid.length === 1 ? valid[0].name.replace(/\.[^.]+$/, '') : undefined;
      await handleCreateDocFromPages(pages, name);
      notify('success', t.dashboard.importSuccess);
      if (failedCount > 0) notify('error', t.common.error);
    } catch {
      notify('error', t.common.error);
    }
  };

  const handleQuickImportPdf = async (file: File) => {
    const validation = await validatePdfFiles([file]);
    if (validation.empty.length > 0) {
      notify('error', t.validation.pdfEmpty);
      return;
    }
    if (validation.tooLarge.length > 0) {
      notify(
        'error',
        formatTranslation(t.validation.pdfTooLarge, {
          count: validation.tooLarge.length,
          max: MAX_PDF_FILE_MB,
        }),
      );
      return;
    }
    if (validation.invalidSignature.length > 0 || validation.unsupported.length > 0) {
      notify('error', t.validation.invalidPdfSignature);
      return;
    }
    const safeFile = validation.accepted[0];
    if (!safeFile) return;
    if (storageStats && storageStats.warningLevel !== 'ok' && storageStats.usagePct !== null) {
      notify(
        'warning',
        formatTranslation(t.validation.batchStorageWarning, { pct: storageStats.usagePct }),
      );
    }
    try {
      const { importPdfFileAsPages } = await import('./utils/pdfEngine');
      const pages = await importPdfFileAsPages(safeFile);
      if (pages.length === 0) {
        notify('error', t.pdfTools.failed);
        return;
      }
      await handleCreateDocFromPages(pages, safeFile.name.replace(/\.pdf$/i, ''));
      notify('success', t.dashboard.pdfImported);
    } catch {
      notify('error', t.pdfTools.failed);
    }
  };

  const handleRenameDoc = async (docId: string, newName: string) => {
    const target = documents.find((d) => d.id === docId);
    if (!target) return;
    await saveDocument({ ...target, name: newName });
    await refreshLibrary();
    notify('success', t.dashboard.docRenamed);
  };

  const handleDuplicateDoc = async (docId: string) => {
    const target = documents.find((d) => d.id === docId);
    if (!target) return;
    const now = Date.now();
    const copy: ScanDocument = {
      ...target,
      id: generateId('doc'),
      name: `${target.name} (Copy)`,
      createdAt: now,
      updatedAt: now,
      pages: target.pages.map((p) => ({ ...p, id: generateId('page') })),
    };
    await saveDocument(copy);
    await refreshLibrary();
    notify('success', t.dashboard.docDuplicated);
  };

  const handleDeleteDoc = async (docId: string) => {
    await deleteDocument(docId);
    if (activeDocId === docId) setActiveDocId(null);
    await refreshLibrary();
    notify('success', t.dashboard.docDeleted);
  };

  const handleDeleteDocs = useCallback(
    async (docIds: string[]) => {
      await Promise.all(docIds.map((id) => deleteDocument(id)));
      setActiveDocId((current) => (current && docIds.includes(current) ? null : current));
      await refreshLibrary();
      notify('success', t.dashboard.documentsDeleted);
    },
    [notify, refreshLibrary, t.dashboard.documentsDeleted],
  );

  const handleMoveDoc = async (docId: string, folderId: string | null) => {
    const target = documents.find((d) => d.id === docId);
    if (!target) return;
    await saveDocument({ ...target, folderId });
    await refreshLibrary();
    notify('success', t.dashboard.docMoved);
  };

  const handleCreateFolder = async (name: string) => {
    await saveFolder({ id: generateId('folder'), name, createdAt: Date.now() });
    await refreshLibrary();
    notify('success', t.dashboard.folderCreated);
  };

  const handleRenameFolder = async (id: string, name: string) => {
    const folder = folders.find((f) => f.id === id);
    if (!folder) return;
    await saveFolder({ ...folder, name });
    await refreshLibrary();
  };

  const handleDeleteFolder = async (id: string) => {
    await deleteFolderAndUnfileDocs(id);
    if (selectedFolderId === id) setSelectedFolderId('all');
    await refreshLibrary();
    notify('success', t.dashboard.folderDeleted);
  };

  const handleSaveOcrToPage = async (docId: string, pageId: string, text: string) => {
    const target = documents.find((d) => d.id === docId);
    if (!target) return;
    const updated: ScanDocument = {
      ...target,
      pages: target.pages.map((p) => (p.id === pageId ? { ...p, ocrText: text } : p)),
    };
    await saveDocument(updated);
    await refreshLibrary();
  };

  const handleSaveSig = async (sig: SavedSignature) => {
    await saveSignature(sig);
    await refreshLibrary();
  };

  const handleDeleteSig = async (id: string) => {
    await deleteSignature(id);
    await refreshLibrary();
  };

  const [pdfExportSource, setPdfExportSource] = useState<ExportDialogSource | null>(null);
  const [pdfExportDialogOpen, setPdfExportDialogOpen] = useState(false);

  const handleExportModalSubmit = async (settings: PdfExportSettings) => {
    if (!exportingDoc) return;
    setExportBusy(true);
    try {
      const { exportPagesToPdfBytes } = await import('./utils/pdfEngine');
      const { sanitizeFilename } = await import('./utils/pdfUtils');
      const bytes = await exportPagesToPdfBytes(
        exportingDoc.pages,
        settings,
        (cur, tot) => setExportProgress(`${cur}/${tot}`),
      );
      const safeName = sanitizeFilename(settings.title || exportingDoc.name, 'document');
      setPdfExportSource({
        kind: 'file',
        blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }),
        fileName: `${safeName}.pdf`,
        mimeType: 'application/pdf',
        fileLabel: 'PDF',
      });
      setPdfExportDialogOpen(true);
      notify('success', t.pdfExport.exportSuccess);
      setExportingDoc(null);
    } catch {
      notify('error', t.pdfExport.exportError);
    } finally {
      setExportBusy(false);
      setExportProgress('');
    }
  };

  const cycleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : prev === 'dark' ? 'system' : 'light'));
  };

  const activeDoc = documents.find((d) => d.id === activeDocId) ?? null;

  // Never leave the editor view mounted without a document (e.g. after the
  // document was deleted) — fall back to the library instead of a blank screen.
  useEffect(() => {
    if (view === 'editor' && !activeDoc) setView('dashboard');
  }, [view, activeDoc]);

  const handleQuickTool = useCallback(
    (action: QuickToolAction) => {
      if (action.scannerTab) setScannerTab(action.scannerTab);
      if (action.pdfToolsTab) setPdfToolsTab(action.pdfToolsTab);
      if (action.signTab) setSignPdfTab(action.signTab);
      if (action.editorTab) setEditorInitialTab(action.editorTab);

      if (action.view === 'editor' && action.preferLatestDoc) {
        if (documents.length > 0) {
          setActiveDocId(documents[0].id);
          setView('editor');
          return;
        }
        setView('dashboard');
        return;
      }

      setView(action.view);
    },
    [documents],
  );

  // Render Landing Page separately for clean marketing layout
  if (view === 'landing') {
    return (
      <>
        <LoadingScreen t={t} visible={isBootLoading} />
        <AppErrorBoundary
          title={t.common.crashTitle}
          message={t.common.crashMessage}
          reloadLabel={t.common.reload}
        >
          <LandingPage
            t={t}
            language={language}
            onChangeLanguage={setLanguage}
            theme={theme}
            onChangeTheme={setTheme}
            onNavigate={(target) => {
              if (target === 'scanner') setScannerTab('camera');
              if (target === 'pdf-tools') setPdfToolsTab('images-to-pdf');
              if (target === 'sign-pdf') setSignPdfTab('sign');
              setView(target);
            }}
            onQuickTool={handleQuickTool}
          />
        </AppErrorBoundary>
        <ToastContainer
          t={t}
          toasts={toasts}
          onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))}
        />
      </>
    );
  }

  // Full-screen Document Editor layout
  if (view === 'editor' && activeDoc) {
    return (
      <div className="pt-safe flex h-[100dvh] w-screen flex-col overflow-hidden bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <AppErrorBoundary
          title={t.common.crashTitle}
          message={t.common.crashMessage}
          reloadLabel={t.common.reload}
        >
          <Suspense fallback={<ViewFallback label={t.common.loading} />}>
            <DocumentEditor
              t={t}
              document={activeDoc}
              signatures={signatures}
              initialRightTab={editorInitialTab}
              onSaveDocument={handleSaveDoc}
              onSaveSignature={handleSaveSig}
              onDeleteSignature={handleDeleteSig}
              onBack={() => setView('dashboard')}
              onNotify={notify}
            />
          </Suspense>
        </AppErrorBoundary>
        <ToastContainer
          t={t}
          toasts={toasts}
          onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))}
        />
      </div>
    );
  }

  // Workspace Shell (Dashboard / Scanner / Sign PDF / PDF Tools / Converter / OCR / Settings)
  const navItems: Array<{ id: AppView; icon: typeof FolderOpen; label: string }> = [
    { id: 'dashboard', icon: FolderOpen, label: t.nav.allDocs },
    { id: 'scanner', icon: Camera, label: t.nav.scanner },
    { id: 'sign-pdf', icon: PenTool, label: t.nav.signPdf },
    { id: 'pdf-tools', icon: FileStack, label: t.nav.pdfTools },
    { id: 'converter', icon: ImageIcon, label: t.nav.converter },
    { id: 'ocr', icon: ScanText, label: t.nav.ocr },
    { id: 'about', icon: User, label: t.nav.aboutMe },
    { id: 'settings', icon: Settings, label: t.nav.settings },
  ];

  const themeIcon =
    theme === 'dark' ? (
      <Moon className="w-4 h-4" />
    ) : theme === 'system' ? (
      <Monitor className="w-4 h-4" />
    ) : (
      <Sun className="w-4 h-4" />
    );

  return (
    <div className="flex h-[100dvh] w-screen flex-col overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 md:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden md:flex md:w-60 lg:w-64 shrink-0 flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
        <div className="h-16 px-4 flex items-center gap-2.5 border-b border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setView('landing')}
            className="flex items-center gap-2.5 text-left font-semibold text-sm tracking-tight text-slate-900 dark:text-slate-100 truncate hover:opacity-85 transition-opacity"
          >
            <BrandLogo size="sm" priority alt={t.brand.officialAlt} className="w-8 h-8 shrink-0" />
            <span className="truncate">{t.brand.name}</span>
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto cj-scroll p-3 space-y-1">
          {navItems.map(({ id, icon: Icon, label }) => {
            const active = view === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  if (id === 'scanner') setScannerTab('camera');
                  setView(id);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors ${
                  active
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            );
          })}

          <div className="pt-4 mt-4 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setView('landing')}
              className="w-full flex items-center gap-3 px-3 py-2 text-xs font-medium rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Home className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t.nav.home}</span>
            </button>
          </div>
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
            <span>{t.dashboard.storageUsed}</span>
            <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-200">
              {formatBytes(storageStats.dbBytes)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLanguage((l) => (l === 'en' ? 'km' : 'en'))}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{language === 'en' ? t.lang.km : t.lang.en}</span>
            </button>
            <button
              type="button"
              onClick={cycleTheme}
              aria-label={`${t.theme.label}: ${t.theme[theme]}`}
              title={`${t.theme.label}: ${t.theme[theme]}`}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
            >
              {themeIcon}
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Compact Header */}
      <header className="md:hidden shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 pt-safe">
        <div className="flex h-14 items-center justify-between gap-2 px-3">
          <button
            type="button"
            onClick={() => setView('landing')}
            className="flex min-h-11 min-w-0 items-center gap-2 font-semibold text-sm text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            <BrandLogo size="xs" priority alt={t.brand.officialAlt} className="w-7 h-7" />
            <span className="truncate">{t.brand.shortName}</span>
          </button>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setLanguage((l) => (l === 'en' ? 'km' : 'en'))}
              aria-label={language === 'en' ? t.lang.km : t.lang.en}
              className="inline-flex min-h-11 items-center justify-center rounded-lg px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {language === 'en' ? '🇰🇭 ខ្មែរ' : '🇬🇧 EN'}
            </button>
            <button
              type="button"
              onClick={cycleTheme}
              aria-label={t.theme.label}
              title={t.theme.label}
              className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {themeIcon}
            </button>
            <button
              type="button"
              onClick={() => setView('settings')}
              aria-label={t.nav.settings}
              title={t.nav.settings}
              className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden pb-[calc(3.5rem+env(safe-area-inset-bottom,0px))] md:pb-0">
        <AppErrorBoundary
          title={t.common.crashTitle}
          message={t.common.crashMessage}
          reloadLabel={t.common.reload}
        >
        <Suspense fallback={<ViewFallback label={t.common.loading} />}>
        {view === 'dashboard' && (
          <DashboardView
            t={t}
            documents={documents}
            folders={folders}
            selectedFolderId={selectedFolderId}
            onSelectFolder={setSelectedFolderId}
            onOpenScanner={(tab) => {
              setScannerTab(tab);
              setView('scanner');
            }}
            onQuickUploadImages={handleQuickUploadImages}
            onQuickImportPdf={handleQuickImportPdf}
            onOpenDocument={(id) => {
              setActiveDocId(id);
              setView('editor');
            }}
            onRenameDocument={handleRenameDoc}
            onDuplicateDocument={handleDuplicateDoc}
            onDeleteDocument={handleDeleteDoc}
            onDeleteDocuments={handleDeleteDocs}
            onMoveDocument={handleMoveDoc}
            onExportDocumentPdf={(doc) => setExportingDoc(doc)}
            onCreateFolder={handleCreateFolder}
            onRenameFolder={handleRenameFolder}
            onDeleteFolder={handleDeleteFolder}
          />
        )}

        {view === 'scanner' && (
          <ScannerView
            t={t}
            language={language}
            onChangeLanguage={setLanguage}
            initialTab={scannerTab}
            onFinishPages={(pages) => handleCreateDocFromPages(pages)}
            onCancel={() => setView('dashboard')}
            onNotify={notify}
          />
        )}

        {view === 'sign-pdf' && (
          <SignPdfView
            t={t}
            initialTab={signPdfTab}
            signatures={signatures}
            onSaveSignature={handleSaveSig}
            onDeleteSignature={handleDeleteSig}
            onNotify={notify}
          />
        )}

        {view === 'pdf-tools' && (
          <PdfToolsView
            t={t}
            initialTab={pdfToolsTab}
            signatures={signatures}
            onSaveSignature={handleSaveSig}
            onDeleteSignature={handleDeleteSig}
            onNotify={notify}
          />
        )}

        {view === 'converter' && <ImageConverterView t={t} onNotify={notify} />}

        {view === 'ocr' && (
          <OcrView
            t={t}
            documents={documents}
            onSaveOcrToPage={handleSaveOcrToPage}
            onNotify={notify}
          />
        )}

        {view === 'about' && (
          <AboutView
            t={t}
            language={language}
            onNotify={notify}
          />
        )}

        {view === 'settings' && (
          <SettingsView
            t={t}
            language={language}
            onChangeLanguage={setLanguage}
            theme={theme}
            onChangeTheme={setTheme}
            storageStats={storageStats}
            onImportBackupJson={async (json) => {
              const result = await restoreBackupJson(json);
              await refreshLibrary();
              return result;
            }}
            onClearAllData={async () => {
              await clearAllLocalData();
              setActiveDocId(null);
              setSelectedFolderId('all');
              await refreshLibrary();
            }}
            onNotify={notify}
          />
        )}
        </Suspense>
        </AppErrorBoundary>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 pb-safe bg-white/95 dark:bg-slate-900/95 backdrop-blur border-t border-slate-200 dark:border-slate-800">
        <div className="h-14 grid grid-cols-5">
          {(
            [
              { id: 'dashboard', icon: FolderOpen, label: t.mobileNav.docs },
              { id: 'scanner', icon: Camera, label: t.mobileNav.scan },
              { id: 'sign-pdf', icon: PenTool, label: t.mobileNav.sign },
              { id: 'converter', icon: ImageIcon, label: t.mobileNav.convert },
            ] as const
          ).map(({ id, icon: Icon, label }) => {
            const active = view === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  if (id === 'scanner') setScannerTab('camera');
                  setMobileMoreOpen(false);
                  setView(id);
                }}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium min-w-0 ${
                  active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span className="truncate max-w-full px-0.5 leading-tight">{label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMoreOpen((o) => !o)}
            aria-expanded={mobileMoreOpen}
            aria-haspopup="dialog"
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium min-w-0 ${
              mobileMoreOpen || view === 'pdf-tools' || view === 'ocr' || view === 'about' || view === 'settings'
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Menu className="w-4 h-4 shrink-0" />
            <span className="truncate max-w-full px-0.5">{t.mobileNav.more}</span>
          </button>
        </div>
      </nav>

      {/* Mobile More Sheet */}
      {mobileMoreOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[1px] flex items-end"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t.mobileNav.more}
            onClick={(e) => e.stopPropagation()}
            className="w-full rounded-t-2xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BrandLogo size="xs" alt={t.brand.officialAlt} className="w-6 h-6" />
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {t.mobileNav.more}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                aria-label={t.common.close}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'pdf-tools', icon: FileStack, label: t.nav.pdfTools },
                  { id: 'ocr', icon: ScanText, label: t.nav.ocr },
                  { id: 'about', icon: User, label: t.nav.aboutMe },
                  { id: 'settings', icon: Settings, label: t.nav.settings },
                  { id: 'landing', icon: Home, label: t.nav.home },
                ] as const
              ).map(({ id, icon: Icon, label }) => {
                const active = view === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      setView(id);
                    }}
                    className={`flex min-h-12 items-center gap-2.5 p-3 rounded-xl border text-sm font-medium ${
                      active
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Dashboard PDF Export Modal */}
      {exportingDoc && (
        <PdfExportModal
          open={Boolean(exportingDoc)}
          t={t}
          documentName={exportingDoc.name}
          totalPages={exportingDoc.pages.length}
          selectedCount={0}
          sourceTotalBytes={exportingDoc.sizeBytes}
          exporting={exportBusy}
          progressText={exportProgress}
          onClose={() => setExportingDoc(null)}
          onExport={handleExportModalSubmit}
        />
      )}

      <ExportDialog
        open={pdfExportDialogOpen}
        t={t}
        source={pdfExportSource}
        onClose={() => setPdfExportDialogOpen(false)}
        onNotify={notify}
      />

      <LoadingScreen t={t} visible={isBootLoading} />
      <ToastContainer
        t={t}
        toasts={toasts}
        onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))}
      />
    </div>
  );
}
