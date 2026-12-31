import { useState } from 'react';
import {
  AlertTriangle,
  Download,
  Globe,
  HardDrive,
  Lock,
  Monitor,
  Moon,
  Sun,
  Trash2,
} from 'lucide-react';
import { formatTranslation, type TranslationDict } from '../i18n/translations';
import type { AppLanguage, ThemeMode } from '../types/scanner';
import { downloadBlobFile } from '../utils/exportEngine';
import { formatBytes } from '../utils/pdfUtils';
import {
  buildBackupJson,
  type RestoreBackupResult,
  type StorageStats,
} from '../utils/storage';
import {
  JSON_ACCEPT,
  MAX_BACKUP_FILE_BYTES,
  validateJsonBackupFile,
} from '../utils/uploadValidation';
import { BrandLogo } from './BrandLogo';
import { ConfirmDialog } from './ConfirmDialog';
import { type DropzoneFileItem, FileDropzone } from './common/FileDropzone';

const MAX_BACKUP_MB = Math.round(MAX_BACKUP_FILE_BYTES / (1024 * 1024));

interface SettingsViewProps {
  t: TranslationDict;
  language: AppLanguage;
  onChangeLanguage: (lang: AppLanguage) => void;
  theme: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  storageStats: StorageStats;
  onImportBackupJson: (jsonText: string) => Promise<RestoreBackupResult>;
  onClearAllData: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', msg: string) => void;
}

export function SettingsView({
  t,
  language,
  onChangeLanguage,
  theme,
  onChangeTheme,
  storageStats,
  onImportBackupJson,
  onClearAllData,
  onNotify,
}: SettingsViewProps) {
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);
  const [lastBackupFile, setLastBackupFile] = useState<DropzoneFileItem | null>(null);

  const handleExportBackup = async () => {
    try {
      const json = await buildBackupJson();
      const blob = new Blob([json], { type: 'application/json' });
      const dateStr = new Date().toISOString().slice(0, 10);
      downloadBlobFile(blob, `ching-jang-scanner-backup-${dateStr}.json`);
      onNotify('success', t.settings.backupExported);
    } catch {
      onNotify('error', t.common.error);
    }
  };

  const handleImportFiles = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    setImportError(null);
    setImportSuccess(null);
    setImporting(true);
    try {
      const check = await validateJsonBackupFile(file, MAX_BACKUP_FILE_BYTES);
      if (!check.ok) {
        const msg =
          check.reason === 'invalid-signature'
            ? t.validation.invalidBackupSignature
            : t.settings.backupError;
        setImportError(msg);
        onNotify('error', msg);
        return;
      }

      if (storageStats.warningLevel === 'warning' || storageStats.warningLevel === 'critical') {
        const pct = Math.round(storageStats.usagePct ?? 0);
        onNotify(
          'warning',
          formatTranslation(t.validation.batchStorageWarning, { pct }),
        );
      }

      const text = await file.text();
      const result = await onImportBackupJson(text);
      setLastBackupFile({
        id: `${file.name}-${Date.now()}`,
        name: file.name,
        size: file.size,
        type: 'application/json',
      });
      if (result.skipped > 0) {
        const msg = formatTranslation(t.settings.backupSkippedNotice, {
          skipped: result.skipped,
        });
        setImportSuccess(msg);
        onNotify('warning', msg);
      } else {
        setImportSuccess(t.settings.backupImported);
        onNotify('success', t.settings.backupImported);
      }
    } catch {
      setImportError(t.settings.backupError);
      onNotify('error', t.settings.backupError);
    } finally {
      setImporting(false);
    }
  };

  const usagePct =
    storageStats.usagePct !== null
      ? storageStats.usagePct
      : storageStats.quotaBytes && storageStats.quotaBytes > 0
        ? Math.min(100, ((storageStats.usageBytes ?? storageStats.dbBytes) / storageStats.quotaBytes) * 100)
        : null;

  const barColorClass =
    storageStats.warningLevel === 'critical'
      ? 'bg-red-600'
      : storageStats.warningLevel === 'warning'
        ? 'bg-amber-500'
        : 'bg-blue-600';

  return (
    <div className="flex-1 overflow-y-auto cj-scroll">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8 space-y-6">
        <div>
          <h1 className="cj-page-title font-bold text-slate-950 dark:text-white">
            {t.settings.title}
          </h1>
          <p className="cj-page-subtitle mt-1 text-slate-600 dark:text-slate-400">
            {t.settings.subtitle}
          </p>
        </div>

        {/* Language & Theme */}
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t.settings.appearanceTitle}
          </h2>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
            <div>
              <div className="flex items-center gap-2 text-sm font-medium text-slate-800 dark:text-slate-100">
                <Globe className="w-4 h-4 text-slate-400" />
                <span>{t.lang.label}</span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {t.settings.languageDesc}
              </p>
            </div>
            <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800 shrink-0">
              {(['en', 'km'] as AppLanguage[]).map((lng) => (
                <button
                  key={lng}
                  type="button"
                  onClick={() => onChangeLanguage(lng)}
                  className={`min-h-10 px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    language === lng
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {t.lang[lng]}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-slate-800 dark:text-slate-100">
                {t.theme.label}
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {t.settings.themeDesc}
              </p>
            </div>
            <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800 shrink-0">
              {(
                [
                  { id: 'light', icon: Sun, label: t.theme.light },
                  { id: 'dark', icon: Moon, label: t.theme.dark },
                  { id: 'system', icon: Monitor, label: t.theme.system },
                ] as const
              ).map(({ id, icon: Icon, label }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChangeTheme(id)}
                  className={`inline-flex min-h-10 items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    theme === id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Storage Monitoring */}
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <div className="flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-slate-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t.settings.storageTitle}
            </h2>
          </div>
          <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {t.settings.storageDesc}
          </p>

          {(storageStats.warningLevel === 'warning' || storageStats.warningLevel === 'critical') && (
            <div
              role="alert"
              className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-xs ${
                storageStats.warningLevel === 'critical'
                  ? 'border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200'
                  : 'border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
              }`}
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  {storageStats.warningLevel === 'critical'
                    ? t.storageMonitor.criticalTitle
                    : t.storageMonitor.warningTitle}
                </p>
                <p className="leading-relaxed">
                  {formatTranslation(
                    storageStats.warningLevel === 'critical'
                      ? t.storageMonitor.criticalBody
                      : t.storageMonitor.warningBody,
                    { pct: Math.round(usagePct ?? 0) },
                  )}
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 pt-2">
            <div>
              <span className="block text-xs text-slate-500">{t.settings.dbSize}</span>
              <span className="font-mono tabular-nums text-base font-semibold text-slate-900 dark:text-white">
                {formatBytes(storageStats.dbBytes)}
              </span>
            </div>
            <div>
              <span className="block text-xs text-slate-500">{t.settings.browserQuota}</span>
              <span className="font-mono tabular-nums text-base font-semibold text-slate-900 dark:text-white">
                {storageStats.quotaBytes ? formatBytes(storageStats.quotaBytes) : '—'}
              </span>
            </div>
            <div>
              <span className="block text-xs text-slate-500">{t.storageMonitor.usagePct}</span>
              <span className="font-mono tabular-nums text-base font-semibold text-slate-900 dark:text-white">
                {usagePct !== null ? `${usagePct.toFixed(1)}%` : '—'}
              </span>
            </div>
            <div>
              <span className="block text-xs text-slate-500">{t.storageMonitor.remaining}</span>
              <span className="font-mono tabular-nums text-base font-semibold text-slate-900 dark:text-white">
                {storageStats.remainingBytes !== null ? formatBytes(storageStats.remainingBytes) : '—'}
              </span>
            </div>
            <div>
              <span className="block text-xs text-slate-500">{t.settings.docsStored}</span>
              <span className="font-mono tabular-nums text-base font-semibold text-slate-900 dark:text-white">
                {storageStats.docCount}
              </span>
            </div>
            <div>
              <span className="block text-xs text-slate-500">{t.settings.pagesStored}</span>
              <span className="font-mono tabular-nums text-base font-semibold text-slate-900 dark:text-white">
                {storageStats.pageCount}
              </span>
            </div>
          </div>

          {usagePct !== null ? (
            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${barColorClass}`}
                style={{ width: `${Math.max(1, usagePct)}%` }}
              />
            </div>
          ) : (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t.storageMonitor.unsupportedNote}
            </p>
          )}
          <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            {t.storageMonitor.limitNote}
          </p>
        </section>

        {/* Backup & Restore */}
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.settings.backupTitle}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {t.settings.backupDesc}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleExportBackup()}
              className="inline-flex min-h-11 items-center gap-2 px-4 text-sm font-medium rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>{t.settings.exportBackup}</span>
            </button>
          </div>

          <FileDropzone
            t={t}
            accept={JSON_ACCEPT}
            multiple={false}
            variant="compact"
            loading={importing}
            error={importError}
            success={importSuccess}
            maxSizeMb={MAX_BACKUP_MB}
            title={t.settings.importBackup}
            subtitle={JSON_ACCEPT}
            buttonLabel={t.settings.importBackup}
            files={lastBackupFile ? [lastBackupFile] : []}
            onFilesSelected={(f) => void handleImportFiles(f)}
            onRemoveFile={() => {
              setLastBackupFile(null);
              setImportSuccess(null);
            }}
            onDismissError={() => setImportError(null)}
          />
        </section>

        {/* Brand Identity & Logo */}
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t.settings.brandCardTitle}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {t.settings.brandCardDesc}
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4 flex items-center justify-center">
              <BrandLogo
                variant="full"
                tone="light"
                size="sm"
                className="w-10 h-10"
                label={t.brand.name}
                subtitle={t.brand.tagline}
                alt={t.brand.officialAlt}
              />
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 flex items-center justify-center">
              <BrandLogo
                variant="full"
                tone="dark"
                size="sm"
                className="w-10 h-10"
                label={t.brand.name}
                subtitle={t.brand.tagline}
                alt={t.brand.officialAlt}
              />
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-4 flex items-center justify-center gap-4">
              <BrandLogo variant="icon" size="sm" className="w-8 h-8" alt={t.brand.officialAlt} />
              <BrandLogo variant="icon" size="md" className="w-12 h-12" animate alt={t.brand.officialAlt} />
            </div>
          </div>
        </section>

        {/* Privacy Guarantee */}
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-2">
          <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100">
            <Lock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="text-base font-semibold">{t.settings.privacyCardTitle}</h2>
          </div>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            {t.settings.privacyCardBody}
          </p>
          <p className="pt-2 text-xs text-slate-500 dark:text-slate-500">
            {t.settings.aboutBody}
          </p>
        </section>

        {/* Danger Zone */}
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/60 p-6 space-y-3">
          <h2 className="text-base font-semibold text-red-700 dark:text-red-400">
            {t.settings.dangerTitle}
          </h2>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            {t.settings.dangerDesc}
          </p>
          <button
            type="button"
            onClick={() => setConfirmClearOpen(true)}
            className="inline-flex min-h-11 items-center gap-2 px-4 text-sm font-medium rounded-xl border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
          >
            <Trash2 className="w-4 h-4" />
            <span>{t.settings.clearAllBtn}</span>
          </button>
        </section>
      </div>

      <ConfirmDialog
        open={confirmClearOpen}
        title={t.settings.clearAllBtn}
        message={t.settings.clearConfirm}
        confirmLabel={t.settings.clearAllBtn}
        cancelLabel={t.common.cancel}
        destructive
        onCancel={() => setConfirmClearOpen(false)}
        onConfirm={async () => {
          setConfirmClearOpen(false);
          try {
            await onClearAllData();
            onNotify('success', t.settings.clearedSuccess);
          } catch {
            onNotify('error', t.common.error);
          }
        }}
      />
    </div>
  );
}
