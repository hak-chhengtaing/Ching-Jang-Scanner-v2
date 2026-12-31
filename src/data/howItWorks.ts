import type { QuickToolAction } from './quickTools';

export type HowItWorksCategoryId =
  | 'all'
  | 'scanner'
  | 'pdf'
  | 'sign'
  | 'ocr-convert'
  | 'library';

export type HowItWorksIconKey =
  | 'layers'
  | 'hash'
  | 'merge'
  | 'split'
  | 'compress'
  | 'rotate'
  | 'images-to-pdf'
  | 'pdf-to-images'
  | 'folder';

export interface HowItWorksCategory {
  id: HowItWorksCategoryId;
  label: {
    en: string;
    km: string;
  };
}

export interface HowItWorksGuideItem {
  id: string;
  code: string;
  category: Exclude<HowItWorksCategoryId, 'all'>;
  /** Optional 3D icon illustration from /public/assets/feature-icons/ */
  imageSrc?: string;
  /** Fallback Lucide icon key when no dedicated 3D sheet icon exists */
  iconKey?: HowItWorksIconKey;
  title: {
    en: string;
    km: string;
  };
  summary: {
    en: string;
    km: string;
  };
  steps: {
    en: string[];
    km: string[];
  };
  note?: {
    en: string;
    km: string;
  };
  /** Real chips such as available filters or signing methods */
  tags?: {
    en: string[];
    km: string[];
  };
  action: QuickToolAction;
}

export const HOW_IT_WORKS_CATEGORIES: readonly HowItWorksCategory[] = [
  { id: 'all', label: { en: 'All Tools', km: 'ទិដ្ឋភាពទូទៅ' } },
  { id: 'scanner', label: { en: 'Scanner & Image Editing', km: 'ស្កេន និងកែរូបភាព' } },
  { id: 'pdf', label: { en: 'PDF Editing & Management', km: 'កែ និងគ្រប់គ្រង PDF' } },
  { id: 'sign', label: { en: 'Signature & Watermark', km: 'ហត្ថលេខា និងសញ្ញាសម្គាល់' } },
  { id: 'ocr-convert', label: { en: 'OCR & Image Conversion', km: 'ស្កេនអក្សរ និងបម្លែង' } },
  { id: 'library', label: { en: 'Document Library', km: 'បណ្ណាល័យឯកសារ' } },
] as const;

export const HOW_IT_WORKS_GUIDES: readonly HowItWorksGuideItem[] = [
  // A. Smart Document Scanner
  {
    id: 'smart-document-scanner',
    code: 'A',
    category: 'scanner',
    imageSrc: '/assets/feature-icons/smart-scanner.webp',
    title: {
      en: 'Smart Document Scanner',
      km: 'ស្កេនឯកសារឆ្លាតវៃ',
    },
    summary: {
      en: 'Capture paper documents with your camera or upload images directly in the browser.',
      km: 'ថតឯកសារក្រដាសតាមកាមេរ៉ា ឬផ្ទុករូបភាពដោយផ្ទាល់ក្នុងកម្មវិធីរុករក។',
    },
    steps: {
      en: [
        'Open the Document Scanner.',
        'Choose Camera or Upload Image.',
        'Capture or select a document.',
        'Automatically detect document edges.',
        'Adjust crop corners manually if necessary.',
        'Apply cropping.',
        'Enhance the document.',
        'Save or export the scanned document.',
      ],
      km: [
        'បើកឧបករណ៍ស្កេនឯកសារ។',
        'ជ្រើសរើសកាមេរ៉ា ឬផ្ទុករូបភាព។',
        'ថត ឬជ្រើសរើសរូបភាពឯកសារ។',
        'អនុញ្ញាតឱ្យប្រព័ន្ធរកគែមឯកសារដោយស្វ័យប្រវត្តិ។',
        'កែជ្រុងកាត់ដោយដៃប្រសិនបើចាំបាច់។',
        'ចុចយល់ព្រមលើការកាត់។',
        'កែលម្អរូបភាពឯកសារឱ្យច្បាស់។',
        'រក្សាទុក ឬនាំចេញឯកសារដែលបានស្កេន។',
      ],
    },
    action: { view: 'scanner', scannerTab: 'camera' },
  },

  // B. Auto Crop & Edge Detection
  {
    id: 'auto-crop-edge-detection',
    code: 'B',
    category: 'scanner',
    imageSrc: '/assets/feature-icons/auto-crop.webp',
    title: {
      en: 'Auto Crop & Edge Detection',
      km: 'កាត់រូបភាពស្វ័យប្រវត្តិ និងរកគែម',
    },
    summary: {
      en: 'Straighten tilted photos using four corner handles, four middle-edge handles, and drag-to-move framing.',
      km: 'តម្រង់រូបភាពផ្ទៀងដោយប្រើជ្រុងទាំងបួន ចំណុចកណ្តាលគែមទាំងបួន និងអូសកណ្តាលដើម្បីផ្លាស់ទីស៊ុម។',
    },
    steps: {
      en: [
        'Upload or capture an image.',
        'Wait for automatic edge detection.',
        'Adjust the four corners if necessary.',
        'Use the four middle-edge handles to refine the crop.',
        'Drag the center to move the crop area.',
        'Preview the result.',
        'Press Apply to confirm.',
      ],
      km: [
        'ផ្ទុក ឬថតរូបភាពឯកសារ។',
        'រង់ចាំប្រព័ន្ធរកគែមដោយស្វ័យប្រវត្តិ។',
        'កែតម្រូវជ្រុងទាំងបួនប្រសិនបើចាំបាច់។',
        'ប្រើចំណុចកណ្តាលគែមទាំងបួនដើម្បីកែស៊ុមឱ្យកាន់តែសុក្រឹត។',
        'អូសផ្នែកកណ្តាលដើម្បីរំកិលតំបន់កាត់។',
        'ពិនិត្យលទ្ធផលជាមុន។',
        'ចុច «យល់ព្រម» ដើម្បីបញ្ជាក់ការកាត់។',
      ],
    },
    action: { view: 'scanner', scannerTab: 'upload' },
  },

  // C. Image Enhancement
  {
    id: 'image-enhancement',
    code: 'C',
    category: 'scanner',
    imageSrc: '/assets/feature-icons/image-enhance.webp',
    title: {
      en: 'Image Enhancement',
      km: 'កែលម្អរូបភាព',
    },
    summary: {
      en: 'Improve legibility with document presets, fine-tuned light/color sliders, and before/after comparison.',
      km: 'បង្កើនភាពច្បាស់ដោយប្រើតម្រងឯកសារ ឧបករណ៍កែពន្លឺ/ពណ៌ និងការប្រៀបធៀបមុន និងក្រោយ។',
    },
    steps: {
      en: [
        'Open an image in the editor.',
        'Choose an enhancement filter.',
        'Adjust brightness and contrast.',
        'Adjust sharpness and other available controls.',
        'Compare before and after.',
        'Apply and save the enhanced image.',
      ],
      km: [
        'បើករូបភាពក្នុងកម្មវិធីកែសម្រួល។',
        'ជ្រើសតម្រងកែលម្អរូបភាព។',
        'កែពន្លឺ និងកម្រិតពណ៌។',
        'កែភាពច្បាស់ និងការកំណត់ផ្សេងៗដែលមាន។',
        'ប្រៀបធៀបរូបភាពមុន និងក្រោយ។',
        'ចុចយល់ព្រម និងរក្សាទុករូបភាពដែលបានកែលម្អ។',
      ],
    },
    tags: {
      en: ['Original', 'Magic Color', 'Document Clear', 'Black & White', 'Grayscale', 'Ink Saver'],
      km: ['ដើម', 'ពណ៌វេទមន្ត', 'ឯកសារច្បាស់', 'ស និង ខ្មៅ', 'ប្រផេះ', 'សន្សំទឹកថ្នាំ'],
    },
    action: { view: 'editor', editorTab: 'adjust', preferLatestDoc: true },
  },

  // D. Clean Document
  {
    id: 'clean-document',
    code: 'D',
    category: 'scanner',
    imageSrc: '/assets/feature-icons/clean-document.webp',
    title: {
      en: 'Clean Document',
      km: 'សម្អាតឯកសារ',
    },
    summary: {
      en: 'Remove shadows, reduce noise, and whiten paper backgrounds for crisp printable pages.',
      km: 'លុបស្រមោល កាត់បន្ថយគ្រាប់អុជ និងធ្វើឱ្យផ្ទៃក្រដាសសស្អាតសម្រាប់បោះពុម្ព។',
    },
    steps: {
      en: [
        'Upload a document image.',
        'Select background cleaning.',
        'Remove shadows and noise using available controls.',
        'Improve paper whiteness and text clarity.',
        'Preview the result.',
        'Save the cleaned document.',
      ],
      km: [
        'ផ្ទុករូបភាពឯកសារ។',
        'ជ្រើសតម្រងសម្អាតផ្ទៃខាងក្រោយ។',
        'លុបស្រមោល និងកាត់បន្ថយគ្រាប់អុជដោយប្រើឧបករណ៍កែដែលមាន។',
        'បង្កើនភាពសនៃក្រដាស និងភាពច្បាស់នៃអក្សរ។',
        'ពិនិត្យលទ្ធផលជាមុន។',
        'រក្សាទុកឯកសារដែលបានសម្អាត។',
      ],
    },
    action: { view: 'editor', editorTab: 'filters', preferLatestDoc: true },
  },

  // E. Multi-page Document Management
  {
    id: 'multi-page-management',
    code: 'E',
    category: 'scanner',
    iconKey: 'layers',
    title: {
      en: 'Multi-Page Document Management',
      km: 'គ្រប់គ្រងឯកសារច្រើនទំព័រ',
    },
    summary: {
      en: 'Organize multi-page scans effortlessly by dragging, rotating, deleting, and exporting together.',
      km: 'រៀបចំឯកសារច្រើនទំព័របានងាយស្រួល ដោយអូសរៀបលំដាប់ បង្វិល លុប និងនាំចេញរួមគ្នា។',
    },
    steps: {
      en: [
        'Add multiple document pages.',
        'Rearrange pages using drag and drop.',
        'Rotate pages as needed.',
        'Delete unwanted pages.',
        'Preview all pages.',
        'Export the completed document.',
      ],
      km: [
        'បន្ថែមទំព័រឯកសារច្រើនសន្លឹក។',
        'រៀបលំដាប់ទំព័រឡើងវិញដោយអូសទម្លាក់។',
        'បង្វិលទំព័រតាមតម្រូវការ។',
        'លុបទំព័រដែលមិនត្រូវការ។',
        'មើលទំព័រទាំងអស់ជាមុន។',
        'នាំចេញឯកសារដែលបានបញ្ចប់។',
      ],
    },
    action: { view: 'editor', editorTab: 'filters', preferLatestDoc: true },
  },

  // F. Edit PDF
  {
    id: 'edit-pdf',
    code: 'F',
    category: 'pdf',
    imageSrc: '/assets/feature-icons/edit-pdf.webp',
    title: {
      en: 'Edit PDF',
      km: 'កែសម្រួល PDF',
    },
    summary: {
      en: 'Add text, dates, checkmarks, initials, and annotations directly onto any PDF page.',
      km: 'បន្ថែមអក្សរ កាលបរិច្ឆេទ សញ្ញាធីក អក្សរកាត់ និងចំណារពន្យល់លើទំព័រ PDF។',
    },
    steps: {
      en: [
        'Upload a PDF.',
        'Select the page to edit.',
        'Add text or annotations.',
        'Adjust text size, color, and position.',
        'Preview changes.',
        'Save or export the edited PDF.',
      ],
      km: [
        'ផ្ទុកឯកសារ PDF។',
        'ជ្រើសទំព័រដែលត្រូវកែសម្រួល។',
        'បន្ថែមអក្សរ ឬចំណារពន្យល់។',
        'កែទំហំអក្សរ ពណ៌ និងទីតាំង។',
        'ពិនិត្យការផ្លាស់ប្តូរជាមុន។',
        'រក្សាទុក ឬនាំចេញឯកសារ PDF ដែលបានកែសម្រួល។',
      ],
    },
    action: { view: 'pdf-tools', pdfToolsTab: 'edit-sign' },
  },

  // G. Sign PDF
  {
    id: 'sign-pdf',
    code: 'G',
    category: 'sign',
    imageSrc: '/assets/feature-icons/sign-pdf.webp',
    title: {
      en: 'Sign PDF',
      km: 'ចុះហត្ថលេខា PDF',
    },
    summary: {
      en: 'Place reusable handwritten, typed, or uploaded signatures anywhere inside your PDF.',
      km: 'ដាក់ហត្ថលេខាដែលគូរ វាយបញ្ចូល ឬផ្ទុកជារូបភាពនៅលើទំព័រណាមួយនៃឯកសារ PDF។',
    },
    steps: {
      en: [
        'Open a PDF.',
        'Select the signature method.',
        'Create or upload a signature.',
        'Change signature color.',
        'Resize and reposition the signature.',
        'Select the PDF page.',
        'Preview and apply the signature.',
        'Download the signed PDF.',
      ],
      km: [
        'បើកឯកសារ PDF។',
        'ជ្រើសវិធីសាស្ត្របង្កើតហត្ថលេខា។',
        'បង្កើត ឬផ្ទុករូបភាពហត្ថលេខា។',
        'ប្តូរពណ៌ហត្ថលេខា។',
        'កែទំហំ និងផ្លាស់ទីទីតាំងហត្ថលេខា។',
        'ជ្រើសទំព័រ PDF។',
        'ពិនិត្យជាមុន ហើយចុចយល់ព្រមដាក់ហត្ថលេខា។',
        'ទាញយកឯកសារ PDF ដែលបានចុះហត្ថលេខា។',
      ],
    },
    tags: {
      en: ['Draw Signature', 'Type Signature', 'Upload Signature Image'],
      km: ['គូរហត្ថលេខា', 'វាយហត្ថលេខា', 'ផ្ទុករូបភាពហត្ថលេខា'],
    },
    action: { view: 'sign-pdf', signTab: 'sign' },
  },

  // H. Watermark / សញ្ញាសម្គាល់
  {
    id: 'watermark-pdf',
    code: 'H',
    category: 'sign',
    imageSrc: '/assets/feature-icons/watermark-pdf.webp',
    title: {
      en: 'Watermark',
      km: 'សញ្ញាសម្គាល់',
    },
    summary: {
      en: 'Protect or label PDF pages with customizable text or image watermarks.',
      km: 'ការពារ ឬដាក់ស្លាកទំព័រ PDF ជាមួយសញ្ញាសម្គាល់អក្សរ ឬរូបភាពដែលអាចកែបាន។',
    },
    steps: {
      en: [
        'Open a PDF.',
        'Select text or image watermark.',
        'Enter text or upload an image.',
        'Change color, size, opacity, and rotation.',
        'Adjust position.',
        'Select the pages where the watermark should appear.',
        'Preview and apply.',
      ],
      km: [
        'បើកឯកសារ PDF។',
        'ជ្រើសសញ្ញាសម្គាល់អក្សរ ឬរូបភាព។',
        'បញ្ចូលអក្សរ ឬផ្ទុករូបភាពឡើង។',
        'កែពណ៌ ទំហំ ភាពច្បាស់ និងមុំបង្វិល។',
        'កែសម្រួលទីតាំង។',
        'ជ្រើសទំព័រដែលត្រូវបង្ហាញសញ្ញាសម្គាល់។',
        'ពិនិត្យជាមុន ហើយចុចយល់ព្រម។',
      ],
    },
    action: { view: 'sign-pdf', signTab: 'watermark' },
  },

  // I. PDF Page Numbering
  {
    id: 'pdf-page-numbering',
    code: 'I',
    category: 'sign',
    iconKey: 'hash',
    title: {
      en: 'PDF Page Numbering',
      km: 'ដាក់លេខទំព័រ PDF',
    },
    summary: {
      en: 'Add clean, flexible page numbers starting from any PDF page and custom start value.',
      km: 'ដាក់លេខទំព័រដោយបត់បែន ដោយកំណត់ទំព័រចាប់ផ្តើម និងលេខចាប់ផ្តើមបានតាមចិត្ត។',
    },
    steps: {
      en: [
        'Upload a PDF.',
        'Enable page numbering.',
        'Select the starting PDF page.',
        'Set the starting number.',
        'Set the ending page if needed.',
        'Choose number position, font size, and color.',
        'Preview and export.',
      ],
      km: [
        'ផ្ទុកឯកសារ PDF។',
        'បើកមុខងារដាក់លេខទំព័រ។',
        'ជ្រើសទំព័រ PDF ចាប់ផ្តើម។',
        'កំណត់លេខទំព័រចាប់ផ្តើម។',
        'កំណត់ទំព័របញ្ចប់ប្រសិនបើត្រូវការ។',
        'ជ្រើសទីតាំងលេខ ទំហំអក្សរ និងពណ៌។',
        'ពិនិត្យជាមុន ហើយនាំចេញ។',
      ],
    },
    note: {
      en: 'Example: If PDF page 3 displays number 1, then PDF page 4 displays number 2.',
      km: 'ឧទាហរណ៍៖ ប្រសិនបើទំព័រ PDF ទី 3 បង្ហាញលេខ 1 នោះទំព័រ PDF ទី 4 នឹងបង្ហាញលេខ 2។',
    },
    action: { view: 'sign-pdf', signTab: 'numbers' },
  },

  // J. Merge PDF
  {
    id: 'merge-pdf',
    code: 'J',
    category: 'pdf',
    iconKey: 'merge',
    title: {
      en: 'Merge PDF',
      km: 'បញ្ចូល PDF',
    },
    summary: {
      en: 'Combine multiple PDF files into one neatly ordered document.',
      km: 'បញ្ចូលឯកសារ PDF ច្រើនចូលគ្នាជាឯកសារតែមួយតាមលំដាប់លំដោយ។',
    },
    steps: {
      en: [
        'Select multiple PDF files.',
        'Arrange their order.',
        'Preview the file list.',
        'Merge them into one PDF.',
        'Download the resulting PDF.',
      ],
      km: [
        'ជ្រើសឯកសារ PDF ច្រើន។',
        'រៀបលំដាប់ឯកសារតាមតម្រូវការ។',
        'ពិនិត្យបញ្ជីឯកសារជាមុន។',
        'បញ្ចូលឯកសារទាំងនោះចូលគ្នា។',
        'ទាញយកឯកសារ PDF លទ្ធផល។',
      ],
    },
    action: { view: 'pdf-tools', pdfToolsTab: 'merge' },
  },

  // K. Split PDF
  {
    id: 'split-pdf',
    code: 'K',
    category: 'pdf',
    iconKey: 'split',
    title: {
      en: 'Split PDF',
      km: 'បំបែក PDF',
    },
    summary: {
      en: 'Extract specific pages or divide a large PDF into separate files.',
      km: 'ទាញយកទំព័រជាក់លាក់ ឬបំបែកឯកសារ PDF ធំទៅជាឯកសារតូចៗផ្សេងគ្នា។',
    },
    steps: {
      en: [
        'Upload a PDF.',
        'Select specific pages or page ranges.',
        'Choose the split method.',
        'Generate separate PDF files.',
        'Download the results.',
      ],
      km: [
        'ផ្ទុកឯកសារ PDF។',
        'ជ្រើសទំព័រជាក់លាក់ ឬចន្លោះទំព័រ។',
        'ជ្រើសវិធីសាស្ត្របំបែក។',
        'បង្កើតឯកសារ PDF ផ្សេងៗពីគ្នា។',
        'ទាញយកឯកសារលទ្ធផល។',
      ],
    },
    action: { view: 'pdf-tools', pdfToolsTab: 'split' },
  },

  // L. Compress PDF
  {
    id: 'compress-pdf',
    code: 'L',
    category: 'pdf',
    iconKey: 'compress',
    title: {
      en: 'Compress PDF',
      km: 'បង្រួមទំហំ PDF',
    },
    summary: {
      en: 'Reduce PDF file size locally to make sharing and uploading faster.',
      km: 'កាត់បន្ថយទំហំឯកសារ PDF លើឧបករណ៍ដើម្បីចែករំលែក និងផ្ញើបានលឿន។',
    },
    steps: {
      en: [
        'Upload a PDF.',
        'Select an available compression level.',
        'Compress the document.',
        'Preview the reduced file size.',
        'Download the compressed PDF.',
      ],
      km: [
        'ផ្ទុកឯកសារ PDF។',
        'ជ្រើសកម្រិតបង្រួមទំហំដែលមាន។',
        'ដំណើរការបង្រួមឯកសារ។',
        'ពិនិត្យទំហំឯកសារក្រោយបង្រួម។',
        'ទាញយកឯកសារ PDF ដែលបានបង្រួម។',
      ],
    },
    action: { view: 'pdf-tools', pdfToolsTab: 'compress' },
  },

  // M. Rotate PDF
  {
    id: 'rotate-pdf',
    code: 'M',
    category: 'pdf',
    iconKey: 'rotate',
    title: {
      en: 'Rotate PDF',
      km: 'បង្វិល PDF',
    },
    summary: {
      en: 'Fix upside-down or sideways pages individually or across your entire PDF.',
      km: 'កែតម្រូវទំព័រផ្កាប់ ឬបញ្ឈរខុសទិស ម្តងមួយទំព័រ ឬច្រើនទំព័រក្នុង PDF។',
    },
    steps: {
      en: [
        'Upload a PDF.',
        'Select individual pages or multiple pages.',
        'Choose the rotation direction.',
        'Preview the changes.',
        'Save the rotated PDF.',
      ],
      km: [
        'ផ្ទុកឯកសារ PDF។',
        'ជ្រើសទំព័រមួយ ឬច្រើនទំព័រ។',
        'ជ្រើសទិសដៅបង្វិល។',
        'ពិនិត្យការផ្លាស់ប្តូរជាមុន។',
        'រក្សាទុកឯកសារ PDF ដែលបានបង្វិល។',
      ],
    },
    action: { view: 'pdf-tools', pdfToolsTab: 'organize' },
  },

  // N. Image to PDF
  {
    id: 'image-to-pdf',
    code: 'N',
    category: 'pdf',
    iconKey: 'images-to-pdf',
    title: {
      en: 'Image to PDF',
      km: 'បម្លែងរូបភាពទៅ PDF',
    },
    summary: {
      en: 'Bundle JPG, PNG, and supported photos into a single crisp PDF document.',
      km: 'បម្លែងរូបភាព JPG, PNG និងទម្រង់ដែលគាំទ្រទៅជាឯកសារ PDF តែមួយ។',
    },
    steps: {
      en: [
        'Upload JPG, PNG, or supported images.',
        'Arrange image order.',
        'Select available compression and page-number options.',
        'Convert images into PDF.',
        'Download the PDF.',
      ],
      km: [
        'ផ្ទុករូបភាព JPG, PNG ឬទម្រង់ដែលគាំទ្រ។',
        'រៀបលំដាប់រូបភាព។',
        'ជ្រើសកម្រិតបង្រួម និងជម្រើសលេខទំព័រដែលមាន។',
        'បម្លែងរូបភាពទៅជា PDF។',
        'ទាញយកឯកសារ PDF។',
      ],
    },
    action: { view: 'pdf-tools', pdfToolsTab: 'images-to-pdf' },
  },

  // O. PDF to Image
  {
    id: 'pdf-to-image',
    code: 'O',
    category: 'pdf',
    iconKey: 'pdf-to-images',
    title: {
      en: 'PDF to Image',
      km: 'បម្លែង PDF ទៅរូបភាព',
    },
    summary: {
      en: 'Export individual PDF pages or the entire document as crisp PNG or JPG files.',
      km: 'នាំចេញទំព័រ PDF នីមួយៗ ឬឯកសារទាំងមូលជារូបភាព PNG ឬ JPG ច្បាស់ៗ។',
    },
    steps: {
      en: [
        'Upload a PDF.',
        'Select pages to convert.',
        'Choose PNG or JPG.',
        'Configure image resolution/scale.',
        'Convert and download the images.',
      ],
      km: [
        'ផ្ទុកឯកសារ PDF។',
        'ជ្រើសទំព័រដែលត្រូវបម្លែង។',
        'ជ្រើសទម្រង់ PNG ឬ JPG។',
        'កំណត់គុណភាព និងទំហំរូបភាព។',
        'បម្លែង និងទាញយករូបភាព។',
      ],
    },
    action: { view: 'pdf-tools', pdfToolsTab: 'pdf-to-images' },
  },

  // P. Image Format Converter
  {
    id: 'image-format-converter',
    code: 'P',
    category: 'ocr-convert',
    imageSrc: '/assets/feature-icons/image-converter.webp',
    title: {
      en: 'Image Format Converter',
      km: 'បម្លែងទម្រង់រូបភាព',
    },
    summary: {
      en: 'Convert, resize, rotate, and batch-export images right inside your browser.',
      km: 'បម្លែងទម្រង់ កែទំហំ បង្វិល និងនាំចេញរូបភាពច្រើនសន្លឹកក្នុងកម្មវិធីរុករក។',
    },
    steps: {
      en: [
        'Upload one or more images.',
        'Select the output format.',
        'Choose PNG, JPG, or WebP (plus BMP/AVIF where supported).',
        'Adjust quality and size if available.',
        'Convert the images.',
        'Download the converted files or ZIP archive.',
      ],
      km: [
        'ផ្ទុករូបភាពមួយ ឬច្រើនសន្លឹក។',
        'ជ្រើសទម្រង់ឯកសារលទ្ធផល។',
        'ជ្រើស PNG, JPG ឬ WebP (និង BMP/AVIF តាមការគាំទ្ររបស់កម្មវិធីរុករក)។',
        'កែគុណភាព និងទំហំប្រសិនបើមាន។',
        'ដំណើរការបម្លែងរូបភាព។',
        'ទាញយកឯកសារដែលបានបម្លែង ឬជា ZIP។',
      ],
    },
    action: { view: 'converter' },
  },

  // Q. OCR / ស្កេនអក្សរ
  {
    id: 'ocr-text-scan',
    code: 'Q',
    category: 'ocr-convert',
    imageSrc: '/assets/feature-icons/ocr.webp',
    title: {
      en: 'OCR Text Scan',
      km: 'ស្កេនអក្សរ (OCR)',
    },
    summary: {
      en: 'Extract editable text from scanned pages or uploaded images locally using Tesseract.js.',
      km: 'ទាញអក្សរដែលអាចកែបានពីទំព័រស្កេន ឬរូបភាពដោយប្រើ Tesseract.js លើឧបករណ៍។',
    },
    steps: {
      en: [
        'Upload a scanned image or pick a scanned document page from your library.',
        'Open OCR.',
        'Choose a supported recognition language (English, Khmer, or both).',
        'Start text recognition.',
        'Review and edit the extracted text.',
        'Copy or download the recognized text as TXT.',
      ],
      km: [
        'ផ្ទុករូបភាពស្កេន ឬជ្រើសទំព័រឯកសារពីបណ្ណាល័យ។',
        'បើកមុខងារស្កេនអក្សរ (OCR)។',
        'ជ្រើសភាសាស្កេនអក្សរដែលគាំទ្រ (អង់គ្លេស ខ្មែរ ឬទាំងពីរ)។',
        'ចាប់ផ្តើមស្កេនអក្សរ។',
        'ពិនិត្យ និងកែតម្រូវអក្សរដែលបានទាញយក។',
        'ចម្លង ឬទាញយកជាឯកសារ TXT។',
      ],
    },
    note: {
      en: 'Khmer OCR depends on the availability of the required Khmer language model (~14 MB download on first use).',
      km: 'ការស្កេនអក្សរខ្មែរ (Khmer OCR) អាស្រ័យលើភាពអាចផ្ទុកបាននៃម៉ូដែលភាសាខ្មែរ (~14 MB នៅពេលប្រើដំបូង)។',
    },
    action: { view: 'ocr' },
  },

  // R. Document Library
  {
    id: 'document-library',
    code: 'R',
    category: 'library',
    iconKey: 'folder',
    title: {
      en: 'Document Library',
      km: 'បណ្ណាល័យឯកសារ',
    },
    summary: {
      en: 'Store, organize into folders, search, rename, delete, and back up your scans locally.',
      km: 'រក្សាទុក រៀបចំក្នុងថត ស្វែងរក ប្តូរឈ្មោះ លុប និងបម្រុងទុកឯកសារលើឧបករណ៍។',
    },
    steps: {
      en: [
        'Save scanned documents locally in your browser.',
        'Browse saved files in All Documents.',
        'Create folders to keep related scans together.',
        'Rename files clearly for easy reference.',
        'Search documents by file name.',
        'Delete unwanted files.',
        'Export or restore JSON backups from Settings.',
      ],
      km: [
        'រក្សាទុកឯកសារដែលបានស្កេននៅលើកម្មវិធីរុករក។',
        'រុករកឯកសារដែលបានរក្សាទុកក្នុង «ឯកសារទាំងអស់»។',
        'បង្កើតថតដើម្បីរៀបចំឯកសារតាមប្រភេទ។',
        'ប្តូរឈ្មោះឯកសារឱ្យងាយចងចាំ។',
        'ស្វែងរកឯកសារតាមឈ្មោះ។',
        'លុបឯកសារដែលមិនត្រូវការ។',
        'នាំចេញ ឬស្ដារឯកសារបម្រុងទុក JSON នៅក្នុងការកំណត់។',
      ],
    },
    action: { view: 'dashboard' },
  },
] as const;
