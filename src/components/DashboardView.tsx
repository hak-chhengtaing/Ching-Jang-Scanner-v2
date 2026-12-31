import { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Eye,
  FileDown,
  FilePlus2,
  FileText,
  Folder,
  FolderInput,
  FolderPlus,
  ListChecks,
  MoreVertical,
  Pencil,
  Search,
  SortAsc,
  SortDesc,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatTranslation, type TranslationDict } from '../i18n/translations';
import type {
  DocumentFolder,
  ScanDocument,
  SortDirection,
  SortField,
} from '../types/scanner';
import { formatBytes } from '../utils/pdfUtils';
import { BrandLogo } from './BrandLogo';
import { ConfirmDialog } from './ConfirmDialog';
import { FileDropzone } from './common/FileDropzone';
import {
  MAX_IMAGE_FILE_MB,
  MAX_PDF_FILE_MB,
  PDF_ACCEPT,
  SCAN_IMAGE_ACCEPT,
} from '../utils/uploadValidation';

interface DashboardViewProps {
  t: TranslationDict;
  documents: ScanDocument[];
  folders: DocumentFolder[];
  selectedFolderId: string | 'all' | 'unfiled';
  onSelectFolder: (folderId: string | 'all' | 'unfiled') => void;
  onOpenScanner: (tab: 'camera' | 'upload') => void;
  onQuickUploadImages: (files: File[]) => void;
  onQuickImportPdf: (file: File) => void;
  onOpenDocument: (docId: string) => void;
  onRenameDocument: (docId: string, newName: string) => void;
  onDuplicateDocument: (docId: string) => void;
  onDeleteDocument: (docId: string) => void;
  onDeleteDocuments: (docIds: string[]) => void;
  onMoveDocument: (docId: string, folderId: string | null) => void;
  onExportDocumentPdf: (doc: ScanDocument) => void;
  onCreateFolder: (name: string) => void;
  onRenameFolder: (id: string, name: string) => void;
  onDeleteFolder: (id: string) => void;
}

export function DashboardView({
  t,
  documents,
  folders,
  selectedFolderId,
  onSelectFolder,
  onOpenScanner,
  onQuickUploadImages,
  onQuickImportPdf,
  onOpenDocument,
  onRenameDocument,
  onDuplicateDocument,
  onDeleteDocument,
  onDeleteDocuments,
  onMoveDocument,
  onExportDocumentPdf,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
}: DashboardViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState<SortField>('updatedAt');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const [isDragging, setIsDragging] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [previewDoc, setPreviewDoc] = useState<ScanDocument | null>(null);
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false);

  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameFolderVal, setRenameFolderVal] = useState('');

  const [activeMenuDocId, setActiveMenuDocId] = useState<string | null>(null);
  const [renamingDocId, setRenamingDocId] = useState<string | null>(null);
  const [renameDocVal, setRenameDocVal] = useState('');
  const [movingDocId, setMovingDocId] = useState<string | null>(null);
  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState<ScanDocument | null>(null);
  const [confirmDeleteFolder, setConfirmDeleteFolder] = useState<DocumentFolder | null>(null);

  const [uploadModal, setUploadModal] = useState<'images' | 'pdf' | null>(null);

  useEffect(() => {
    if (!uploadModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setUploadModal(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [uploadModal]);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = documents.filter((doc) => {
      if (selectedFolderId === 'unfiled' && doc.folderId !== null) return false;
      if (selectedFolderId !== 'all' && selectedFolderId !== 'unfiled' && doc.folderId !== selectedFolderId) {
        return false;
      }
      if (q && !doc.name.toLowerCase().includes(q)) return false;
      return true;
    });

    return [...list].sort((a, b) => {
      let cmp = 0;
      if (sortField === 'name') {
        cmp = a.name.localeCompare(b.name);
      } else if (sortField === 'createdAt') {
        cmp = a.createdAt - b.createdAt;
      } else {
        cmp = a.updatedAt - b.updatedAt;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [documents, selectedFolderId, searchQuery, sortField, sortDir]);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length === 0) return;

    const pdf = files.find((f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'));
    if (pdf) {
      onQuickImportPdf(pdf);
      return;
    }
    if (files.length > 0) {
      // Validation and skip notifications happen in the upload handler so
      // unsupported drops are reported instead of silently ignored.
      onQuickUploadImages(files);
    }
  };

  const selectedVisibleIds = useMemo(
    () => filteredDocs.filter((doc) => selectedIds.has(doc.id)).map((doc) => doc.id),
    [filteredDocs, selectedIds],
  );
  const allVisibleSelected =
    filteredDocs.length > 0 && selectedVisibleIds.length === filteredDocs.length;

  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedIds(new Set());
  };

  const toggleSelected = (docId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(docId)) next.delete(docId);
      else next.add(docId);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredDocs.map((doc) => doc.id)));
    }
  };

  // Close rename/move/preview dialogs with Escape.
  useEffect(() => {
    if (!renamingDocId && !movingDocId && !previewDoc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setRenamingDocId(null);
      setMovingDocId(null);
      setPreviewDoc(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [renamingDocId, movingDocId, previewDoc]);

  const handleCreateFolderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    onCreateFolder(trimmed);
    setNewFolderName('');
    setCreatingFolder(false);
  };

  const handleRenameDocSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (renamingDocId && renameDocVal.trim()) {
      onRenameDocument(renamingDocId, renameDocVal.trim());
    }
    setRenamingDocId(null);
  };

  const formatDate = (ts: number) => {
    try {
      return new Intl.DateTimeFormat(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }).format(new Date(ts));
    } catch {
      return '';
    }
  };

  const activeFolderLabel =
    selectedFolderId === 'all'
      ? t.dashboard.allFiles
      : selectedFolderId === 'unfiled'
        ? t.dashboard.unfiled
        : folders.find((f) => f.id === selectedFolderId)?.name ?? t.dashboard.allFiles;

  return (
    <div
      className="relative flex-1 overflow-y-auto cj-scroll"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={handleDrop}
      onClick={() => setActiveMenuDocId(null)}
    >

      {isDragging && (
        <div className="absolute inset-3 z-40 rounded-2xl border-2 border-dashed border-blue-500 bg-blue-50/90 dark:bg-blue-950/85 backdrop-blur-sm flex items-center justify-center pointer-events-none">
          <div className="text-center px-6">
            <Upload className="w-10 h-10 text-blue-600 dark:text-blue-400 mx-auto" />
            <p className="mt-3 text-base font-semibold text-blue-900 dark:text-blue-100">
              {t.dashboard.dropHint}
            </p>
          </div>
        </div>
      )}

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8">
        {/* Page Header */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo
              size="sm"
              alt={t.brand.officialAlt}
              className="w-10 h-10 shrink-0"
            />
            <div className="min-w-0">
              <h1 className="cj-page-title font-bold text-slate-950 dark:text-white truncate">
                {activeFolderLabel}
              </h1>
              <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400 tabular-nums">
                {filteredDocs.length}{' '}
                {filteredDocs.length === 1
                  ? t.dashboard.documentCountOne
                  : t.dashboard.documentCount}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenScanner('camera')}
              className="inline-flex min-h-11 items-center gap-2 px-4 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Camera className="w-4 h-4 shrink-0" />
              <span>{t.dashboard.cameraScanner}</span>
            </button>
            <button
              type="button"
              onClick={() => setUploadModal('images')}
              className="inline-flex min-h-11 items-center gap-2 px-3.5 text-sm font-medium rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-4 h-4 shrink-0" />
              <span>{t.dashboard.uploadImages}</span>
            </button>
            <button
              type="button"
              onClick={() => setUploadModal('pdf')}
              className="inline-flex min-h-11 items-center gap-2 px-3.5 text-sm font-medium rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="w-4 h-4 shrink-0" />
              <span>{t.dashboard.importPdf}</span>
            </button>
          </div>
        </div>

        {/* Folders Strip */}
        <div className="mt-6 flex items-center gap-2 overflow-x-auto pb-1 cj-scroll">
          <button
            type="button"
            onClick={() => onSelectFolder('all')}
            className={`min-h-10 px-3 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              selectedFolderId === 'all'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {t.dashboard.allFiles}
          </button>
          <button
            type="button"
            onClick={() => onSelectFolder('unfiled')}
            className={`min-h-10 px-3 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              selectedFolderId === 'unfiled'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {t.dashboard.unfiled}
          </button>
          {folders.map((folder) => {
            const isSelected = selectedFolderId === folder.id;
            if (renamingFolderId === folder.id) {
              return (
                <form
                  key={folder.id}
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (renameFolderVal.trim()) onRenameFolder(folder.id, renameFolderVal.trim());
                    setRenamingFolderId(null);
                  }}
                  className="flex items-center gap-1 shrink-0"
                >
                  <input
                    autoFocus
                    type="text"
                    value={renameFolderVal}
                    onChange={(e) => setRenameFolderVal(e.target.value)}
                    onBlur={() => setRenamingFolderId(null)}
                    className="w-36 px-2.5 py-1 text-sm rounded-lg border border-blue-500 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none"
                  />
                </form>
              );
            }
            return (
              <div key={folder.id} className="inline-flex items-center shrink-0 group">
                <button
                  type="button"
                  onClick={() => onSelectFolder(folder.id)}
                  className={`inline-flex min-h-10 items-center gap-1.5 px-3 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Folder className="w-3.5 h-3.5 shrink-0" />
                  <span>{folder.name}</span>
                </button>
                {isSelected && (
                  <div className="ml-1 inline-flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingFolderId(folder.id);
                        setRenameFolderVal(folder.name);
                      }}
                      title={t.dashboard.renameFolder}
                      aria-label={t.dashboard.renameFolder}
                      className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteFolder(folder)}
                      title={t.dashboard.deleteFolder}
                      aria-label={t.dashboard.deleteFolder}
                      className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}

          {creatingFolder ? (
            <form onSubmit={handleCreateFolderSubmit} className="flex items-center gap-1.5 shrink-0">
              <input
                autoFocus
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder={t.dashboard.folderNamePlaceholder}
                className="w-40 px-2.5 py-1.5 text-sm rounded-lg border border-blue-500 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none"
              />
              <button
                type="submit"
                className="px-2.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 whitespace-nowrap"
              >
                {t.common.create}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreatingFolder(false);
                  setNewFolderName('');
                }}
                className="px-2 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 whitespace-nowrap"
              >
                {t.common.cancel}
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setCreatingFolder(true)}
              className="inline-flex min-h-10 items-center gap-1.5 px-3 text-sm font-medium rounded-lg text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition-colors whitespace-nowrap shrink-0"
            >
              <FolderPlus className="w-4 h-4 shrink-0" />
              <span>{t.dashboard.newFolder}</span>
            </button>
          )}
        </div>

        {/* Search & Sort Toolbar */}
        <div className="mt-5 flex flex-col sm:flex-row sm:items-center gap-3 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.dashboard.searchPlaceholder}
              aria-label={t.common.search}
              className="min-h-11 w-full pl-9 pr-3 py-2 text-sm rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
            />
          </div>

          <div className="flex items-center gap-2 sm:ml-auto">
            <label htmlFor="cj-sort-select" className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
              {t.dashboard.sortBy}
            </label>
            <select
              id="cj-sort-select"
              value={sortField}
              onChange={(e) => setSortField(e.target.value as SortField)}
              className="min-h-11 px-3 py-2 text-sm rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
            >
              <option value="updatedAt">{t.dashboard.sortModified}</option>
              <option value="createdAt">{t.dashboard.sortCreated}</option>
              <option value="name">{t.dashboard.sortName}</option>
            </select>
            <button
              type="button"
              onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
              aria-label={sortDir === 'asc' ? t.dashboard.sortDescending : t.dashboard.sortAscending}
              title={sortDir === 'asc' ? t.dashboard.sortDescending : t.dashboard.sortAscending}
              className="flex h-11 w-11 items-center justify-center rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              {sortDir === 'asc' ? <SortAsc className="w-4 h-4" /> : <SortDesc className="w-4 h-4" />}
            </button>
            {filteredDocs.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (selectionMode) exitSelectionMode();
                  else setSelectionMode(true);
                }}
                aria-pressed={selectionMode}
                className={`inline-flex min-h-11 items-center gap-1.5 px-3 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  selectionMode
                    ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/50 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <ListChecks className="w-4 h-4 shrink-0" />
                <span>{t.dashboard.selectMode}</span>
              </button>
            )}
          </div>
        </div>

        {/* Multi-select action bar */}
        {selectionMode && filteredDocs.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 px-3 py-2">
            <div className="flex items-center gap-2 text-sm">
              <span className="font-medium tabular-nums text-slate-800 dark:text-slate-100">
                {formatTranslation(t.dashboard.selectedCount, { count: selectedVisibleIds.length })}
              </span>
              <button
                type="button"
                onClick={toggleSelectAll}
                className="min-h-10 rounded-lg px-2.5 text-xs font-medium text-blue-700 hover:bg-blue-100 dark:text-blue-300 dark:hover:bg-blue-950/60"
              >
                {allVisibleSelected ? t.common.deselectAll : t.common.selectAll}
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={selectedVisibleIds.length === 0}
                onClick={() => setConfirmBatchDelete(true)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-40"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t.dashboard.deleteSelected}</span>
              </button>
              <button
                type="button"
                onClick={exitSelectionMode}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800"
              >
                <X className="w-3.5 h-3.5" />
                <span>{t.dashboard.exitSelection}</span>
              </button>
            </div>
          </div>
        )}

        {/* Document Grid or Empty State */}
        {filteredDocs.length === 0 ? (
          <div className="mt-16 text-center max-w-md mx-auto">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
              <FileText className="w-7 h-7" />
            </div>
            <h2 className="mt-4 text-lg font-semibold text-slate-900 dark:text-slate-100">
              {searchQuery ? t.common.noResults : t.dashboard.emptyTitle}
            </h2>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              {selectedFolderId !== 'all' && !searchQuery
                ? t.dashboard.emptyFolderDesc
                : t.dashboard.emptyDesc}
            </p>
            {!searchQuery && (
              <div className="mt-6 flex items-center justify-center gap-3 flex-wrap">
                <button
                  type="button"
                  onClick={() => onOpenScanner('camera')}
                  className="inline-flex min-h-11 items-center gap-2 px-4 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors"
                >
                  <Camera className="w-4 h-4" />
                  <span>{t.dashboard.newScan}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setUploadModal('images')}
                  className="inline-flex min-h-11 items-center gap-2 px-4 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <Upload className="w-4 h-4" />
                  <span>{t.dashboard.uploadImages}</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 sm:gap-5">
            {filteredDocs.map((doc) => {
              const cover = doc.pages[0]?.thumbnailDataUrl;
              const folderName = doc.folderId
                ? folders.find((f) => f.id === doc.folderId)?.name
                : null;
              const menuOpen = activeMenuDocId === doc.id;
              const isSelected = selectedIds.has(doc.id);

              return (
                <article
                  key={doc.id}
                  className={`group relative flex flex-col rounded-xl bg-white dark:bg-slate-900 border transition-colors ${
                    isSelected
                      ? 'border-blue-600 ring-2 ring-blue-600/40 dark:border-blue-500'
                      : 'border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (selectionMode) toggleSelected(doc.id);
                      else onOpenDocument(doc.id);
                    }}
                    aria-pressed={selectionMode ? isSelected : undefined}
                    aria-label={
                      selectionMode
                        ? formatTranslation(t.dashboard.selectDocument, { name: doc.name })
                        : `${doc.name} (${doc.pages.length} ${doc.pages.length === 1 ? t.common.page : t.common.pages})`
                    }
                    className="relative aspect-[3/4] w-full overflow-hidden rounded-t-[11px] bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600"
                  >
                    {cover ? (
                      <img
                        src={cover}
                        alt={doc.name}
                        loading="lazy"
                        className="w-full h-full object-cover object-top transition-transform duration-200 group-hover:scale-[1.02]"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-slate-400">
                        <FileText className="w-8 h-8" />
                      </div>
                    )}
                    {selectionMode && (
                      <span
                        aria-hidden="true"
                        className={`absolute left-2 top-2 flex h-6 w-6 items-center justify-center rounded-md border-2 transition-colors ${
                          isSelected
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-white bg-slate-900/40 text-transparent'
                        }`}
                      >
                        <Check className="h-4 w-4" />
                      </span>
                    )}
                  </button>

                  <div className="p-3 flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (selectionMode) toggleSelected(doc.id);
                          else onOpenDocument(doc.id);
                        }}
                        className="block w-full text-left text-sm font-semibold text-slate-900 dark:text-slate-100 truncate hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                      >
                        {doc.name}
                      </button>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
                        <span>
                          {doc.pages.length} {doc.pages.length === 1 ? t.common.page : t.common.pages}
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span>{formatDate(doc.updatedAt)}</span>
                      </p>
                      <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500 tabular-nums truncate">
                        <span>{formatBytes(doc.sizeBytes)}</span>
                        {folderName && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span>{folderName}</span>
                          </>
                        )}
                      </p>
                    </div>

                    {!selectionMode && (
                    <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        aria-label={`${t.dashboard.moreActions}: ${doc.name}`}
                        aria-haspopup="menu"
                        aria-expanded={menuOpen}
                        onClick={() => setActiveMenuDocId(menuOpen ? null : doc.id)}
                        className="flex h-10 w-10 -mr-1.5 items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-slate-200 dark:hover:bg-slate-800 transition-colors"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>

                      {menuOpen && (
                        <div className="absolute right-0 bottom-full mb-1 w-48 z-30 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1.5 text-sm">
                          <button
                            type="button"
                            onClick={() => {
                              setPreviewDoc(doc);
                              setActiveMenuDocId(null);
                            }}
                            className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Eye className="w-4 h-4 text-slate-400" />
                            <span>{t.dashboard.previewDoc}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingDocId(doc.id);
                              setRenameDocVal(doc.name);
                              setActiveMenuDocId(null);
                            }}
                            className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Pencil className="w-4 h-4 text-slate-400" />
                            <span>{t.common.rename}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMovingDocId(doc.id);
                              setActiveMenuDocId(null);
                            }}
                            className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <FolderInput className="w-4 h-4 text-slate-400" />
                            <span>{t.dashboard.moveToFolder}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onDuplicateDocument(doc.id);
                              setActiveMenuDocId(null);
                            }}
                            className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Copy className="w-4 h-4 text-slate-400" />
                            <span>{t.common.duplicate}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onExportDocumentPdf(doc);
                              setActiveMenuDocId(null);
                            }}
                            className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <FileDown className="w-4 h-4 text-slate-400" />
                            <span>{t.pdfExport.exportBtn}</span>
                          </button>
                          <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteDoc(doc);
                              setActiveMenuDocId(null);
                            }}
                            className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="w-4 h-4" />
                            <span>{t.common.delete}</span>
                          </button>
                        </div>
                      )}
                    </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Document Preview Modal */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`${t.dashboard.previewTitle}: ${previewDoc.name}`}
          onClick={() => setPreviewDoc(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[88dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
              <div className="min-w-0">
                <h2 className="truncate text-base font-semibold text-slate-900 dark:text-slate-100">
                  {previewDoc.name}
                </h2>
                <p className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  {previewDoc.pages.length}{' '}
                  {previewDoc.pages.length === 1 ? t.common.page : t.common.pages} · {formatBytes(previewDoc.sizeBytes)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                aria-label={t.dashboard.closePreview}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="cj-scroll flex-1 space-y-4 overflow-y-auto bg-slate-100 dark:bg-slate-950 p-4">
              {previewDoc.pages.map((page, index) => (
                <figure
                  key={page.id}
                  className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                >
                  <img
                    src={page.originalDataUrl}
                    alt={`${previewDoc.name} — ${t.common.page} ${index + 1}`}
                    loading="lazy"
                    className="mx-auto block max-h-[68dvh] w-auto max-w-full object-contain"
                  />
                  <figcaption className="border-t border-slate-200 dark:border-slate-800 px-3 py-1.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    {t.common.page} {index + 1}
                  </figcaption>
                </figure>
              ))}
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-slate-200 dark:border-slate-800 px-5 py-3">
              <button
                type="button"
                onClick={() => {
                  const id = previewDoc.id;
                  setPreviewDoc(null);
                  onOpenDocument(id);
                }}
                className="min-h-11 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700"
              >
                {t.nav.editor}
              </button>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                className="min-h-11 rounded-lg border border-slate-200 dark:border-slate-700 px-4 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {t.common.close}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rename Document Modal */}
      {renamingDocId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t.dashboard.renameDoc}
          onClick={() => setRenamingDocId(null)}
        >
          <form
            onSubmit={handleRenameDocSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-6"
          >
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              {t.dashboard.renameDoc}
            </h2>
            <input
              autoFocus
              type="text"
              aria-label={t.dashboard.renameDoc}
              value={renameDocVal}
              onChange={(e) => setRenameDocVal(e.target.value)}
              className="mt-4 min-h-11 w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenamingDocId(null)}
                className="min-h-11 px-4 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                className="min-h-11 px-4 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
              >
                {t.common.save}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Move to Folder Modal */}
      {movingDocId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t.dashboard.moveToFolder}
          onClick={() => setMovingDocId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-6"
          >
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              {t.dashboard.moveToFolder}
            </h2>
            <div className="mt-4 flex flex-col gap-1">
              <button
                type="button"
                onClick={() => {
                  onMoveDocument(movingDocId, null);
                  setMovingDocId(null);
                }}
                className="min-h-11 rounded-lg px-3 py-2 text-left text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {t.dashboard.unfiled}
              </button>
              {folders.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    onMoveDocument(movingDocId, f.id);
                    setMovingDocId(null);
                  }}
                  className="flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Folder className="w-4 h-4 text-slate-400" />
                  <span>{f.name}</span>
                </button>
              ))}
            </div>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setMovingDocId(null)}
                className="min-h-11 px-4 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
              >
                {t.common.close}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDeleteDoc)}
        title={t.common.delete}
        message={t.dashboard.deleteDocConfirm}
        confirmLabel={t.common.delete}
        cancelLabel={t.common.cancel}
        destructive
        onCancel={() => setConfirmDeleteDoc(null)}
        onConfirm={() => {
          if (confirmDeleteDoc) onDeleteDocument(confirmDeleteDoc.id);
          setConfirmDeleteDoc(null);
        }}
      />

      <ConfirmDialog
        open={confirmBatchDelete && selectedVisibleIds.length > 0}
        title={t.dashboard.deleteSelected}
        message={formatTranslation(t.dashboard.deleteSelectedConfirm, {
          count: selectedVisibleIds.length,
        })}
        confirmLabel={t.common.delete}
        cancelLabel={t.common.cancel}
        destructive
        onCancel={() => setConfirmBatchDelete(false)}
        onConfirm={() => {
          const ids = selectedVisibleIds;
          setConfirmBatchDelete(false);
          exitSelectionMode();
          if (ids.length > 0) onDeleteDocuments(ids);
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmDeleteFolder)}
        title={t.dashboard.deleteFolder}
        message={t.dashboard.deleteFolderConfirm}
        confirmLabel={t.common.delete}
        cancelLabel={t.common.cancel}
        destructive
        onCancel={() => setConfirmDeleteFolder(null)}
        onConfirm={() => {
          if (confirmDeleteFolder) onDeleteFolder(confirmDeleteFolder.id);
          setConfirmDeleteFolder(null);
        }}
      />
      {uploadModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-label={uploadModal === 'images' ? t.dashboard.uploadImages : t.dashboard.importPdf}
          onClick={() => setUploadModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {uploadModal === 'images' ? t.dashboard.uploadImages : t.dashboard.importPdf}
              </h2>
              <button
                type="button"
                onClick={() => setUploadModal(null)}
                aria-label={t.common.close}
                className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {uploadModal === 'images' ? (
              <FileDropzone
                t={t}
                accept={SCAN_IMAGE_ACCEPT}
                multiple
                maxSizeMb={MAX_IMAGE_FILE_MB}
                title={t.dropzone.dropImages}
                subtitle={t.dropzone.acceptedImages}
                buttonLabel={t.dashboard.uploadImages}
                onFilesSelected={(files) => {
                  setUploadModal(null);
                  onQuickUploadImages(files);
                }}
              />
            ) : (
              <FileDropzone
                t={t}
                accept={PDF_ACCEPT}
                multiple={false}
                maxSizeMb={MAX_PDF_FILE_MB}
                title={t.dropzone.dropPdf}
                subtitle={t.dropzone.acceptedPdf}
                buttonLabel={t.dashboard.importPdf}
                onFilesSelected={(files) => {
                  const first = files[0];
                  setUploadModal(null);
                  if (first) onQuickImportPdf(first);
                }}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
