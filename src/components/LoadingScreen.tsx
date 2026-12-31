import type { TranslationDict } from '../i18n/translations';
import { BrandLogo } from './BrandLogo';

interface LoadingScreenProps {
  t: TranslationDict;
  visible: boolean;
}

/**
 * Brief branded loading screen displaying the official Ching Jang Scanner logo.
 */
export function LoadingScreen({ t, visible }: LoadingScreenProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-hidden={!visible}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 transition-opacity duration-300 ${
        visible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
      }`}
    >
      <div className="flex flex-col items-center gap-5 px-6 text-center">
        <div className="relative flex items-center justify-center">
          <BrandLogo
            variant="icon"
            size="lg"
            priority
            animate
            alt={t.brand.officialAlt}
            className="w-28 h-28 sm:w-32 sm:h-32"
          />
        </div>
        <div className="space-y-1.5">
          <p className="text-lg sm:text-xl font-bold tracking-tight text-slate-950 dark:text-white">
            {t.brand.name}
          </p>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            {t.loading.subtitle}
          </p>
        </div>
        <div className="w-40 h-1 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
          <div className="h-full w-1/2 rounded-full bg-blue-600 dark:bg-blue-500 cj-loading-bar" />
        </div>
      </div>
    </div>
  );
}
