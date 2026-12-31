import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { QUICK_TOOL_LABELS, QUICK_TOOLS, type QuickToolAction } from '../data/quickTools';
import type { AppLanguage } from '../types/scanner';

interface FeatureQuickBarProps {
  language: AppLanguage;
  onSelectTool: (action: QuickToolAction) => void;
}

export function FeatureQuickBar({ language, onSelectTool }: FeatureQuickBarProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  const [animKey, setAnimKey] = useState(0);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const labels = QUICK_TOOL_LABELS[language];

  const updateScrollArrows = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(maxScroll - el.scrollLeft > 4);
  }, []);

  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;

    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setInView(true);
          setAnimKey((k) => k + 1);
        } else {
          setInView(false);
        }
      },
      { threshold: 0.12 },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    updateScrollArrows();
    window.addEventListener('resize', updateScrollArrows);
    return () => window.removeEventListener('resize', updateScrollArrows);
  }, [updateScrollArrows, language]);

  const scrollByAmount = (direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const delta = Math.max(220, Math.round(el.clientWidth * 0.7)) * direction;
    el.scrollBy({ left: delta, behavior: 'smooth' });
  };

  return (
    <div
      ref={containerRef}
      className="relative mt-10 pt-8 border-t border-slate-200/80 dark:border-slate-800/80 max-w-full overflow-x-clip"
      aria-label={language === 'km' ? 'ឧបករណ៍រហ័ស' : 'Quick scanning tools'}
    >
      <div
        key={inView ? `visible-${animKey}` : 'hidden'}
        className={`relative ${inView ? 'cj-slide-in-container' : 'opacity-0 -translate-x-10'}`}
      >
        {/* Subtle left/right scroll buttons shown only when cards overflow (tablet / compact desktop) */}
        {canScrollLeft && (
          <button
            type="button"
            onClick={() => scrollByAmount(-1)}
            aria-label={language === 'km' ? 'រំកិលទៅឆ្វេង' : 'Scroll left'}
            className="hidden sm:inline-flex xl:hidden items-center justify-center w-9 h-9 rounded-full bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 shadow-md hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400 transition-all absolute -left-3 top-1/2 -translate-y-1/2 z-20"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}

        {canScrollRight && (
          <button
            type="button"
            onClick={() => scrollByAmount(1)}
            aria-label={language === 'km' ? 'រំកិលទៅស្តាំ' : 'Scroll right'}
            className="hidden sm:inline-flex xl:hidden items-center justify-center w-9 h-9 rounded-full bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 shadow-md hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400 transition-all absolute -right-3 top-1/2 -translate-y-1/2 z-20"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        )}

        <div
          ref={scrollerRef}
          onScroll={updateScrollArrows}
          className="flex xl:grid xl:grid-cols-10 gap-3 xl:gap-2.5 overflow-x-auto xl:overflow-visible snap-x snap-mandatory py-2 -my-2 px-1 -mx-1 cj-no-scrollbar scroll-smooth"
        >
          {QUICK_TOOLS.map((tool, index) => {
            const label = labels[tool.labelKey];
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => onSelectTool(tool.action)}
                data-tool-id={tool.id}
                style={{
                  animationDelay: inView ? `${index * 45}ms` : '0ms',
                }}
                className={`group snap-start shrink-0 w-[104px] sm:w-[114px] xl:w-auto min-h-[124px] sm:min-h-[130px] flex flex-col items-center justify-start gap-2 rounded-2xl px-2 py-3 text-center cursor-pointer select-none
                  bg-gradient-to-b from-white via-white to-sky-50/70
                  dark:from-slate-900 dark:via-slate-900 dark:to-slate-800/80
                  border border-slate-200/85 dark:border-slate-800
                  shadow-[0_4px_14px_-6px_rgba(15,23,42,0.08)]
                  dark:shadow-[0_4px_16px_-6px_rgba(2,6,23,0.5)]
                  transition-[transform,box-shadow,border-color,background-color] duration-250 ease-out
                  hover:-translate-y-1.5 hover:border-blue-300 dark:hover:border-blue-500/70
                  hover:from-white hover:to-blue-50/95 dark:hover:from-slate-800 dark:hover:to-blue-950/50
                  hover:shadow-[0_14px_28px_-10px_rgba(37,99,235,0.28)] dark:hover:shadow-[0_14px_28px_-10px_rgba(59,130,246,0.35)]
                  active:scale-[0.95] active:translate-y-0
                  focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-950
                  ${inView ? 'cj-slide-in-card' : 'opacity-0 -translate-x-6'}`}
              >
                <div className="w-14 h-14 sm:w-16 sm:h-16 flex items-center justify-center rounded-xl bg-gradient-to-br from-sky-50/90 to-blue-100/45 dark:from-slate-800/90 dark:to-blue-950/40 border border-sky-100/80 dark:border-slate-700/60 transition-colors duration-250 group-hover:from-sky-50 group-hover:to-blue-100/80 dark:group-hover:from-slate-700/80 dark:group-hover:to-blue-900/50 shrink-0">
                  <img
                    src={tool.iconSrc}
                    alt=""
                    aria-hidden="true"
                    loading="eager"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 sm:w-13 sm:h-13 object-contain transition-transform duration-300 ease-out group-hover:scale-110 pointer-events-none"
                  />
                </div>
                <span
                  className={`text-[11px] sm:text-xs font-semibold text-slate-800 dark:text-slate-100 group-hover:text-blue-700 dark:group-hover:text-blue-300 transition-colors ${
                    language === 'km' ? 'leading-[1.4]' : 'leading-tight'
                  } line-clamp-2 w-full`}
                >
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
