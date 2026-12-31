import type { AppView, PdfToolTab } from '../types/scanner';

export type QuickToolId =
  | 'smart-scanner'
  | 'auto-crop'
  | 'image-enhance'
  | 'clean-document'
  | 'edit-pdf'
  | 'sign-pdf'
  | 'watermark-pdf'
  | 'ocr'
  | 'image-converter'
  | 'pdf-tools';

export type SignToolTab = 'sign' | 'watermark' | 'numbers';
export type EditorTabId = 'filters' | 'adjust' | 'crop' | 'annotate';

export interface QuickToolAction {
  view: AppView;
  scannerTab?: 'camera' | 'upload';
  pdfToolsTab?: PdfToolTab;
  signTab?: SignToolTab;
  editorTab?: EditorTabId;
  preferLatestDoc?: boolean;
}

export interface QuickToolItem {
  id: QuickToolId;
  iconSrc: string;
  labelKey: QuickToolId;
  action: QuickToolAction;
}

export const QUICK_TOOLS: readonly QuickToolItem[] = [
  {
    id: 'smart-scanner',
    iconSrc: '/assets/feature-icons/smart-scanner.webp',
    labelKey: 'smart-scanner',
    action: { view: 'scanner', scannerTab: 'camera' },
  },
  {
    id: 'auto-crop',
    iconSrc: '/assets/feature-icons/auto-crop.webp',
    labelKey: 'auto-crop',
    action: { view: 'scanner', scannerTab: 'upload' },
  },
  {
    id: 'image-enhance',
    iconSrc: '/assets/feature-icons/image-enhance.webp',
    labelKey: 'image-enhance',
    action: { view: 'editor', editorTab: 'adjust', preferLatestDoc: true },
  },
  {
    id: 'clean-document',
    iconSrc: '/assets/feature-icons/clean-document.webp',
    labelKey: 'clean-document',
    action: { view: 'editor', editorTab: 'filters', preferLatestDoc: true },
  },
  {
    id: 'edit-pdf',
    iconSrc: '/assets/feature-icons/edit-pdf.webp',
    labelKey: 'edit-pdf',
    action: { view: 'pdf-tools', pdfToolsTab: 'edit-sign' },
  },
  {
    id: 'sign-pdf',
    iconSrc: '/assets/feature-icons/sign-pdf.webp',
    labelKey: 'sign-pdf',
    action: { view: 'sign-pdf', signTab: 'sign' },
  },
  {
    id: 'watermark-pdf',
    iconSrc: '/assets/feature-icons/watermark-pdf.webp',
    labelKey: 'watermark-pdf',
    action: { view: 'sign-pdf', signTab: 'watermark' },
  },
  {
    id: 'ocr',
    iconSrc: '/assets/feature-icons/ocr.webp',
    labelKey: 'ocr',
    action: { view: 'ocr' },
  },
  {
    id: 'image-converter',
    iconSrc: '/assets/feature-icons/image-converter.webp',
    labelKey: 'image-converter',
    action: { view: 'converter' },
  },
  {
    id: 'pdf-tools',
    iconSrc: '/assets/feature-icons/pdf-tools.webp',
    labelKey: 'pdf-tools',
    action: { view: 'pdf-tools', pdfToolsTab: 'images-to-pdf' },
  },
] as const;

export const QUICK_TOOL_LABELS = {
  en: {
    'smart-scanner': 'Smart Scanner',
    'auto-crop': 'Auto Crop',
    'image-enhance': 'Image Enhance',
    'clean-document': 'Clean Document',
    'edit-pdf': 'Edit PDF',
    'sign-pdf': 'Sign PDF',
    'watermark-pdf': 'Watermark PDF',
    ocr: 'OCR',
    'image-converter': 'Image Converter',
    'pdf-tools': 'PDF Tools',
  },
  km: {
    'smart-scanner': 'ស្កេនឯកសារ',
    'auto-crop': 'កាត់រូបភាពស្វ័យប្រវត្តិ',
    'image-enhance': 'កែលម្អរូបភាព',
    'clean-document': 'សម្អាតឯកសារ',
    'edit-pdf': 'កែសម្រួល PDF',
    'sign-pdf': 'ចុះហត្ថលេខា PDF',
    'watermark-pdf': 'ដាក់ Watermark',
    ocr: 'ស្កេនអក្សរ',
    'image-converter': 'បម្លែងទម្រង់រូបភាព',
    'pdf-tools': 'ឧបករណ៍ PDF',
  },
} as const;
