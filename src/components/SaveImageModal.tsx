import type { TranslationDict } from '../i18n/translations';
import type { PageEditState } from '../types/scanner';
import { ExportDialog } from './common/ExportDialog';

interface SaveImageModalProps {
  open: boolean;
  t: TranslationDict;
  item: {
    originalDataUrl: string;
    originalWidth: number;
    originalHeight: number;
  };
  edits: PageEditState;
  pageIndex: number;
  fileNameBase?: string;
  includePageNumber?: boolean;
  onClose: () => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', msg: string) => void;
}

/** Backward-compatible wrapper around the universal ExportDialog. */
export function SaveImageModal({
  open,
  t,
  item,
  edits,
  pageIndex,
  fileNameBase,
  includePageNumber = false,
  onClose,
  onNotify,
}: SaveImageModalProps) {
  return (
    <ExportDialog
      open={open}
      t={t}
      source={{
        kind: 'image',
        originalDataUrl: item.originalDataUrl,
        originalWidth: item.originalWidth,
        originalHeight: item.originalHeight,
        edits,
        pageIndex,
        fileNameBase,
        includePageNumber,
        allowOriginalToggle: true,
      }}
      onClose={onClose}
      onNotify={onNotify}
    />
  );
}
