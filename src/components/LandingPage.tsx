import { ArrowRight, Globe, Lock, Moon, Monitor, Sun } from 'lucide-react';
import type { QuickToolAction } from '../data/quickTools';
import type { TranslationDict } from '../i18n/translations';
import type { AppLanguage, AppView, ThemeMode } from '../types/scanner';
import { BrandLogo } from './BrandLogo';
import { FeatureQuickBar } from './FeatureQuickBar';
import { HowItWorksSection } from './HowItWorksSection';

const HERO_BANNER = '/assets/aistudio/banner_scan_f1c4de46.jpeg';
const FEATURES_BANNER = '/assets/aistudio/scannn_c8a1e47d.png';
const PRIVACY_IMG = '/src/assets/images/privacy_vault_visual_1798290125628.jpg';

interface LandingPageProps {
  t: TranslationDict;
  language: AppLanguage;
  onChangeLanguage: (lang: AppLanguage) => void;
  theme: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  onNavigate: (view: AppView) => void;
  onQuickTool?: (action: QuickToolAction) => void;
}

export function LandingPage({
  t,
  language,
  onChangeLanguage,
  theme,
  onChangeTheme,
  onNavigate,
  onQuickTool,
}: LandingPageProps) {
  const cycleTheme = () => {
    const next: ThemeMode = theme === 'light' ? 'dark' : theme === 'dark' ? 'system' : 'light';
    onChangeTheme(next);
  };

  const themeIcon =
    theme === 'dark' ? (
      <Moon className="w-4 h-4" />
    ) : theme === 'system' ? (
      <Monitor className="w-4 h-4" />
    ) : (
      <Sun className="w-4 h-4" />
    );

  const steps = [
    { num: '01', title: t.landing.step1Title, desc: t.landing.step1Desc },
    { num: '02', title: t.landing.step2Title, desc: t.landing.step2Desc },
    { num: '03', title: t.landing.step3Title, desc: t.landing.step3Desc },
  ];

  const privacyPoints = [
    { title: t.landing.privacyPoint1Title, desc: t.landing.privacyPoint1Desc },
    { title: t.landing.privacyPoint2Title, desc: t.landing.privacyPoint2Desc },
    { title: t.landing.privacyPoint3Title, desc: t.landing.privacyPoint3Desc },
    { title: t.landing.privacyPoint4Title, desc: t.landing.privacyPoint4Desc },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      {/* Header */}
      <header className="pt-safe sticky top-0 z-30 bg-white/90 dark:bg-slate-950/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2 sm:gap-8">
          <button
            type="button"
            onClick={() => onNavigate('landing')}
            className="flex items-center gap-2 sm:gap-2.5 text-slate-900 dark:text-slate-100 font-semibold text-sm sm:text-base tracking-tight whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-md"
          >
            <BrandLogo
              size="sm"
              priority
              alt={t.brand.officialAlt}
              className="w-8 h-8 shrink-0"
            />
            <span className="hidden sm:inline">{t.brand.name}</span>
            <span className="sm:hidden">{t.brand.shortName}</span>
          </button>

          <nav className="hidden xl:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a
              href="#features"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              {t.nav.features}
            </a>
            <a
              href="#how-it-works"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              {t.nav.howItWorks}
            </a>
            <button
              type="button"
              onClick={() => onNavigate('sign-pdf')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              {t.nav.signPdf}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('converter')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              {t.nav.converter}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('pdf-tools')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              {t.nav.pdfTools}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('about')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              {t.nav.aboutMe}
            </button>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onChangeLanguage(language === 'en' ? 'km' : 'en')}
              aria-label={language === 'en' ? t.lang.km : t.lang.en}
              title={language === 'en' ? t.lang.km : t.lang.en}
              className="inline-flex min-h-11 items-center gap-1.5 px-2.5 text-xs font-medium rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Globe className="w-4 h-4 shrink-0" />
              <span>{language === 'en' ? t.lang.km : t.lang.en}</span>
            </button>

            <button
              type="button"
              onClick={cycleTheme}
              aria-label={`${t.theme.label}: ${t.theme[theme]}`}
              title={`${t.theme.label}: ${t.theme[theme]}`}
              className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
            >
              {themeIcon}
            </button>

            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="hidden sm:inline-flex items-center px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0"
            >
              {t.landing.startScanning}
            </button>
          </div>
        </div>
      </header>

      <main>
        {/* Hero Banner */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-16 lg:pt-12 lg:pb-20">
          <div className="relative overflow-hidden rounded-3xl border border-slate-200/80 dark:border-slate-800 px-6 pt-9 pb-8 sm:px-10 sm:pt-12 sm:pb-10 lg:px-14 lg:py-16 lg:min-h-[460px] flex flex-col lg:flex-row lg:items-center bg-[#fcfcfa] dark:bg-slate-950">
            <div className="relative z-10 w-full max-w-xl lg:max-w-[54%] flex flex-col justify-center">
              <div className="flex items-center gap-3">
                <BrandLogo
                  size="sm"
                  priority
                  alt={t.brand.officialAlt}
                  className="w-11 h-11 shrink-0"
                />
                <p className="text-xs font-medium tracking-wide text-slate-600 dark:text-slate-300">
                  {t.landing.heroEyebrow}
                </p>
              </div>

              <h1
                className={`mt-4 font-bold tracking-tight text-slate-950 dark:text-white ${
                  language === 'km' ? 'leading-[1.35]' : 'leading-[1.12]'
                }`}
                style={{
                  fontSize: 'clamp(2.15rem, 4vw, 3.45rem)',
                  textWrap: 'balance',
                }}
              >
                {t.landing.heroTitle}
              </h1>

              <p className="mt-5 text-base sm:text-lg leading-relaxed text-slate-700 dark:text-slate-200 max-w-xl">
                {t.landing.heroSubtitle}
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('dashboard')}
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition-colors whitespace-nowrap shrink-0"
                >
                  <span>{t.landing.startScanning}</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('pdf-tools')}
                  className="inline-flex items-center px-6 py-3 text-sm font-semibold rounded-lg bg-white/95 dark:bg-slate-900/90 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  {t.landing.explorePdfTools}
                </button>
              </div>

              <div className="mt-6 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>{t.landing.privacyNote}</span>
              </div>
            </div>

            <div
              aria-hidden="true"
              className="relative mt-8 w-full lg:m-0 lg:absolute lg:inset-0 lg:h-full pointer-events-none select-none"
            >
              <img
                src={HERO_BANNER}
                alt=""
                loading="eager"
                decoding="sync"
                referrerPolicy="no-referrer"
                className="mx-auto block h-auto w-full max-w-[520px] object-contain object-center lg:h-full lg:max-w-none lg:object-cover lg:object-right dark:brightness-[0.9] dark:contrast-[1.06]"
              />
              {/* Desktop dark-mode left-to-right fade so copy stays high-contrast while illustration remains crisp */}
              <div className="hidden lg:block absolute inset-0 dark:bg-gradient-to-r dark:from-slate-950 dark:via-slate-950/92 dark:via-[46%] dark:to-slate-950/18" />
            </div>
          </div>

          <FeatureQuickBar
            language={language}
            onSelectTool={(action) => {
              if (onQuickTool) {
                onQuickTool(action);
              } else {
                onNavigate(action.view === 'editor' ? 'dashboard' : action.view);
              }
            }}
          />
        </section>

        {/* Capabilities Section */}
        <section
          id="features"
          className="bg-white dark:bg-slate-900 border-y border-slate-200 dark:border-slate-800 py-16 lg:py-24"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="relative overflow-hidden rounded-3xl border border-slate-200/80 dark:border-slate-800 bg-[#edf5ff] dark:bg-slate-950 flex flex-col">
              <div className="relative z-10 px-6 pt-8 pb-5 sm:px-10 sm:pt-11 sm:pb-6 lg:px-14 lg:pt-12 lg:pb-8 max-w-3xl mx-auto text-center">
                <h2
                  className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white"
                  style={{ textWrap: 'balance' }}
                >
                  {t.landing.featuresTitle}
                </h2>
                <p className="mt-3 sm:mt-4 text-base leading-relaxed text-slate-700 dark:text-slate-300">
                  {t.landing.featuresSubtitle}
                </p>
              </div>

              <div
                aria-hidden="true"
                className="relative w-full aspect-[16/9] max-h-[600px] lg:max-h-[640px] overflow-hidden select-none pointer-events-none"
              >
                <img
                  src={FEATURES_BANNER}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover object-center scale-[1.03] dark:brightness-[0.88] dark:contrast-[1.06]"
                />
                {/* Soft top edge transition into the heading area for both light and dark modes */}
                <div className="absolute inset-0 bg-gradient-to-b from-[#edf5ff] via-[#edf5ff]/25 via-[16%] to-transparent dark:from-slate-950 dark:via-slate-950/35 dark:via-[18%] dark:to-slate-950/12" />
              </div>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <HowItWorksSection
          language={language}
          overviewSteps={steps}
          onSelectTool={(action) => {
            if (onQuickTool) {
              onQuickTool(action);
            } else {
              onNavigate(action.view === 'editor' ? 'dashboard' : action.view);
            }
          }}
        />

        {/* Privacy Section */}
        <section
          id="privacy"
          className="bg-slate-900 dark:bg-slate-900/70 text-slate-100 py-16 lg:py-24 border-t border-slate-800"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
              <div className="lg:col-span-5">
                <div className="w-full h-full min-h-[260px] rounded-2xl overflow-hidden bg-slate-800 border border-slate-700">
                  <img
                    src={PRIVACY_IMG}
                    alt={t.landing.privacyImgAlt}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>

              <div className="lg:col-span-7 flex flex-col justify-center">
                <h2
                  className="text-2xl sm:text-3xl font-bold tracking-tight text-white"
                  style={{ textWrap: 'balance' }}
                >
                  {t.landing.privacyTitle}
                </h2>
                <p className="mt-4 text-base leading-relaxed text-slate-300 max-w-2xl">
                  {t.landing.privacySubtitle}
                </p>
                <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-6">
                  {privacyPoints.map((pt) => (
                    <div key={pt.title} className="pt-4 border-t border-slate-700">
                      <h3 className="text-sm font-semibold text-white">{pt.title}</h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-300/90">
                        {pt.desc}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-20 text-center">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
            {t.landing.ctaTitle}
          </h2>
          <p className="mt-3 text-base text-slate-600 dark:text-slate-400">
            {t.landing.ctaSubtitle}
          </p>
          <div className="mt-7 flex items-center justify-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0"
            >
              <span>{t.landing.startScanning}</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('sign-pdf')}
              className="inline-flex items-center px-5 py-3 text-sm font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              {t.nav.signPdf}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('converter')}
              className="inline-flex items-center px-5 py-3 text-sm font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              {t.nav.converter}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('ocr')}
              className="inline-flex items-center px-5 py-3 text-sm font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              {t.nav.ocr}
            </button>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-center justify-center md:justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center justify-center gap-2.5 text-center">
            <BrandLogo size="xs" alt={t.brand.officialAlt} className="w-7 h-7 shrink-0" />
            <span className="sm:hidden whitespace-nowrap">{t.landing.footerCopyrightShort}</span>
            <span className="hidden sm:inline">{t.landing.footerCopyright}</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
            <button
              type="button"
              onClick={() => onNavigate('about')}
              className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap"
            >
              {t.nav.aboutMe}
            </button>
            <span aria-hidden="true">·</span>
            <a
              href="https://chengtang.vercel.app/"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap"
            >
              {t.about.visitPortfolio}
            </a>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <span className="hidden sm:inline">{t.landing.footerStorageNote}</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
