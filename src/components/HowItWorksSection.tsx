import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  FileImage,
  FileStack,
  FolderOpen,
  Hash,
  Images,
  Layers,
  Minimize2,
  RotateCw,
  Scissors,
} from 'lucide-react';
import {
  HOW_IT_WORKS_CATEGORIES,
  HOW_IT_WORKS_GUIDES,
  type HowItWorksCategoryId,
  type HowItWorksGuideItem,
  type HowItWorksIconKey,
} from '../data/howItWorks';
import type { QuickToolAction } from '../data/quickTools';
import type { AppLanguage } from '../types/scanner';

interface HowItWorksSectionProps {
  language: AppLanguage;
  overviewSteps: Array<{ num: string; title: string; desc: string }>;
  onSelectTool: (action: QuickToolAction) => void;
}

function renderFallbackIcon(key?: HowItWorksIconKey) {
  const cls = 'w-6 h-6 text-blue-600 dark:text-blue-400';
  switch (key) {
    case 'layers':
      return <Layers className={cls} />;
    case 'hash':
      return <Hash className={cls} />;
    case 'merge':
      return <FileStack className={cls} />;
    case 'split':
      return <Scissors className={cls} />;
    case 'compress':
      return <Minimize2 className={cls} />;
    case 'rotate':
      return <RotateCw className={cls} />;
    case 'images-to-pdf':
      return <Images className={cls} />;
    case 'pdf-to-images':
      return <FileImage className={cls} />;
    case 'folder':
      return <FolderOpen className={cls} />;
    default:
      return <Layers className={cls} />;
  }
}

export function HowItWorksSection({
  language,
  overviewSteps,
  onSelectTool,
}: HowItWorksSectionProps) {
  const [activeCategory, setActiveCategory] = useState<HowItWorksCategoryId>('all');
  const [expandedId, setExpandedId] = useState<string | null>(HOW_IT_WORKS_GUIDES[0].id);

  const isKm = language === 'km';

  const visibleGuides = useMemo(() => {
    if (activeCategory === 'all') return HOW_IT_WORKS_GUIDES;
    return HOW_IT_WORKS_GUIDES.filter((item) => item.category === activeCategory);
  }, [activeCategory]);

  const handleCategoryChange = (cat: HowItWorksCategoryId) => {
    setActiveCategory(cat);
    const first =
      cat === 'all'
        ? HOW_IT_WORKS_GUIDES[0]
        : HOW_IT_WORKS_GUIDES.find((item) => item.category === cat);
    setExpandedId(first?.id ?? null);
  };

  const toggleItem = (item: HowItWorksGuideItem) => {
    setExpandedId((prev) => (prev === item.id ? null : item.id));
  };

  return (
    <section
      id="how-it-works"
      className="scroll-mt-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-24"
    >
      {/* Section Header */}
      <div className="max-w-3xl">
        <h2
          className={`text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white ${
            isKm ? 'leading-[1.35]' : ''
          }`}
        >
          {isKm ? 'របៀបប្រើប្រាស់' : 'How It Works'}
        </h2>
        <p
          className={`mt-3 text-base text-slate-600 dark:text-slate-400 ${
            isKm ? 'leading-[1.65]' : 'leading-relaxed'
          }`}
        >
          {isKm
            ? 'ការណែនាំជាជំហានៗសម្រាប់មុខងារស្កេន កែសម្រួលរូបភាព គ្រប់គ្រង PDF ចុះហត្ថលេខា ស្កេនអក្សរ និងបណ្ណាល័យឯកសារទាំងអស់ដែលមានក្នុង Ching Jang Scanner។'
            : 'Step-by-step instructions for every scanning, image editing, PDF management, signing, OCR, and library tool available in Ching Jang Scanner.'}
        </p>
      </div>

      {/* High-level 3-step overview strip */}
      <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-6 pb-10 border-b border-slate-200 dark:border-slate-800">
        {overviewSteps.map((step) => (
          <div key={step.num} className="pt-4 border-t border-blue-200 dark:border-blue-900/70">
            <span className="font-mono tabular-nums text-xs font-semibold text-blue-600 dark:text-blue-400">
              {step.num}
            </span>
            <h3
              className={`mt-2 text-base font-semibold text-slate-900 dark:text-slate-100 ${
                isKm ? 'leading-[1.45]' : ''
              }`}
            >
              {step.title}
            </h3>
            <p
              className={`mt-1.5 text-sm text-slate-600 dark:text-slate-400 ${
                isKm ? 'leading-[1.6]' : 'leading-relaxed'
              }`}
            >
              {step.desc}
            </p>
          </div>
        ))}
      </div>

      {/* Category Filter Tabs */}
      <div
        role="tablist"
        aria-label={isKm ? 'ប្រភេទមុខងារ' : 'Tool categories'}
        className="mt-8 flex items-center gap-2 overflow-x-auto pb-2 cj-no-scrollbar"
      >
        {HOW_IT_WORKS_CATEGORIES.map((category) => {
          const active = activeCategory === category.id;
          return (
            <button
              key={category.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleCategoryChange(category.id)}
              className={`px-4 py-2 text-xs sm:text-sm font-medium rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-blue-300 dark:hover:border-blue-600 hover:text-blue-700 dark:hover:text-blue-300'
              }`}
            >
              {category.label[language]}
            </button>
          );
        })}
      </div>

      {/* Interactive Expandable Guides Grid */}
      <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
        {visibleGuides.map((guide) => {
          const isOpen = expandedId === guide.id;
          const title = guide.title[language];
          const summary = guide.summary[language];
          const steps = guide.steps[language];
          const tags = guide.tags?.[language];
          const note = guide.note?.[language];

          return (
            <article
              key={guide.id}
              data-guide-id={guide.id}
              className={`rounded-2xl border transition-colors ${
                isOpen
                  ? 'bg-white dark:bg-slate-900 border-blue-300 dark:border-blue-700/80 shadow-[0_8px_24px_-12px_rgba(37,99,235,0.22)]'
                  : 'bg-white/90 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 hover:border-blue-200 dark:hover:border-slate-700'
              }`}
            >
              <button
                type="button"
                onClick={() => toggleItem(guide)}
                aria-expanded={isOpen}
                className="w-full p-4 sm:p-5 flex items-start gap-3.5 text-left rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-gradient-to-br from-sky-50 to-blue-100/60 dark:from-slate-800 dark:to-blue-950/50 border border-sky-100 dark:border-slate-700/70 flex items-center justify-center shrink-0">
                  {guide.imageSrc ? (
                    <img
                      src={guide.imageSrc}
                      alt=""
                      aria-hidden="true"
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 sm:w-11 sm:h-11 object-contain pointer-events-none"
                    />
                  ) : (
                    renderFallbackIcon(guide.iconKey)
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                      {guide.code}
                    </span>
                    <h3
                      className={`text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 ${
                        isKm ? 'leading-[1.45]' : 'leading-snug'
                      }`}
                    >
                      {title}
                    </h3>
                  </div>
                  <p
                    className={`mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400 ${
                      isKm ? 'leading-[1.55]' : 'leading-relaxed'
                    }`}
                  >
                    {summary}
                  </p>
                </div>

                <ChevronDown
                  className={`w-4 h-4 text-slate-400 shrink-0 mt-1 transition-transform duration-200 ${
                    isOpen ? 'rotate-180 text-blue-600 dark:text-blue-400' : ''
                  }`}
                />
              </button>

              {isOpen && (
                <div className="px-4 sm:px-5 pb-5 pt-1 border-t border-slate-100 dark:border-slate-800 space-y-4">
                  {tags && tags.length > 0 && (
                    <div className="pt-3 flex flex-wrap gap-1.5">
                      {tags.map((tag) => (
                        <span
                          key={tag}
                          className="text-xs font-medium px-2.5 py-1 rounded-md bg-sky-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-sky-100 dark:border-blue-900/60"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}

                  <ol className={`space-y-2.5 ${tags && tags.length > 0 ? '' : 'pt-3'}`}>
                    {steps.map((step, idx) => (
                      <li key={idx} className="flex items-start gap-2.5 text-sm">
                        <span className="w-5 h-5 rounded-full bg-blue-600/10 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 font-mono text-[11px] font-semibold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                          {idx + 1}
                        </span>
                        <span
                          className={`text-slate-700 dark:text-slate-300 ${
                            isKm ? 'leading-[1.6]' : 'leading-relaxed'
                          }`}
                        >
                          {step}
                        </span>
                      </li>
                    ))}
                  </ol>

                  {note && (
                    <p
                      className={`text-xs sm:text-sm rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/70 px-3.5 py-2.5 text-slate-600 dark:text-slate-300 ${
                        isKm ? 'leading-[1.6]' : 'leading-relaxed'
                      }`}
                    >
                      {note}
                    </p>
                  )}

                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => onSelectTool(guide.action)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap"
                    >
                      <span>{isKm ? 'សាកល្បងប្រើមុខងារនេះ' : 'Try This Tool'}</span>
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                    </button>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
