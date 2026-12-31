export interface VerifiedProject {
  id: string;
  category: 'web' | 'system' | 'database';
  liveUrl?: string;
  stack: string[];
  accentColor: string;
}

export interface SkillGroup {
  id: 'languages' | 'frontend' | 'backend' | 'database';
  items: string[];
}

export const DEVELOPER_PROFILE = {
  fullName: 'Hak Chheng Taing',
  shortName: 'Chheng Taing',
  portfolioUrl: 'https://chengtang.vercel.app/',
  email: 'hakchhengtang@gmail.com',
  telegramHandle: '@HAKCHHENGTAING',
  telegramUrl: 'https://t.me/HAKCHHENGTAING',
  githubUrl: 'https://github.com/hak-chhengtaing',
  githubHandle: 'hak-chhengtaing',
  facebookUrl: 'https://www.facebook.com/share/1CRwyuobeY/?mibextid=wwXIfr',
  timezone: 'UTC+7 (Indochina Time)',
  institution: 'Kampong Speu Institute of Technology (KSIT)',
  location: 'Village of Kampong Kdei, Kampong Chen Tboung Commune, Stoung District, Kampong Thom Province.',
  studyPeriod: '2025 — Present',
} as const;

export const VERIFIED_SKILLS: SkillGroup[] = [
  {
    id: 'languages',
    items: ['JavaScript (ES6+)', 'TypeScript', 'HTML5 / Modern CSS', 'PHP Basics'],
  },
  {
    id: 'frontend',
    items: ['React.js', 'Tailwind CSS', 'Responsive UI / UX', 'Next.js Fundamentals'],
  },
  {
    id: 'backend',
    items: ['Node.js Runtime', 'Express Framework', 'REST API Design', 'JWT Authentication'],
  },
  {
    id: 'database',
    items: ['MySQL Relational', 'PostgreSQL', 'MongoDB NoSQL', 'Prisma ORM', 'Schema 3NF'],
  },
];

/**
 * Verified projects sourced directly from https://chengtang.vercel.app/
 */
export const VERIFIED_PROJECTS: VerifiedProject[] = [
  {
    id: 'glychek',
    category: 'web',
    liveUrl: 'https://glychek.vercel.app/',
    stack: ['HTML5 / CSS3', 'Vanilla JS', 'EN / KM i18n', 'Liquid Glass', 'Canvas & Lightbox'],
    accentColor: 'from-emerald-600 to-teal-700',
  },
  {
    id: 'portfolio',
    category: 'web',
    liveUrl: 'https://chengtang.vercel.app/',
    stack: ['React 19', 'Tailwind CSS', 'Canvas Physics', '3D Transforms'],
    accentColor: 'from-slate-800 to-blue-900',
  },
  {
    id: 'digitalMenu',
    category: 'web',
    stack: ['React.js', 'Node.js', 'MySQL', 'WebSockets'],
    accentColor: 'from-amber-600 to-orange-700',
  },
  {
    id: 'ecommerce',
    category: 'web',
    stack: ['TypeScript', 'Tailwind CSS', 'Express API', 'Cart State'],
    accentColor: 'from-blue-600 to-indigo-700',
  },
  {
    id: 'studentMgmt',
    category: 'system',
    stack: ['PHP', 'MySQL', 'Bootstrap / CSS', 'Role Auth'],
    accentColor: 'from-sky-600 to-blue-700',
  },
  {
    id: 'dbms',
    category: 'database',
    stack: ['MySQL 8.0', 'Stored Procedures', 'Indexing', 'ERD Modeling'],
    accentColor: 'from-slate-700 to-slate-900',
  },
];

/**
 * Technologies verified directly from this project's package.json and source files.
 */
export const VERIFIED_PROJECT_TECH = [
  'React 19',
  'TypeScript',
  'Vite 8',
  'Tailwind CSS v4',
  'HTML5 Canvas API',
  'Dexie (IndexedDB)',
  'pdf-lib',
  'PDF.js (pdfjs-dist)',
  'Tesseract.js OCR',
  'JSZip',
  'Lucide React',
] as const;

export function isValidExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
