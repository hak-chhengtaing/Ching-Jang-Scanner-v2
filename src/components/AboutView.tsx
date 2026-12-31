import { useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Globe,
  Mail,
  MapPin,
  Send,
  User,
} from 'lucide-react';
import developerPortrait from '../assets/images/developer-portrait.jpg';
import {
  DEVELOPER_PROFILE,
  VERIFIED_PROJECT_TECH,
} from '../data/aboutProfile';
import type { TranslationDict } from '../i18n/translations';
import type { AppLanguage } from '../types/scanner';
import { BrandLogo } from './BrandLogo';

interface AboutViewProps {
  t: TranslationDict;
  language: AppLanguage;
  onNotify?: (type: 'success' | 'error' | 'info' | 'warning', message: string) => void;
}

export function AboutView({ t, language, onNotify }: AboutViewProps) {
  const [portraitFailed, setPortraitFailed] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText(DEVELOPER_PROFILE.email);
      setCopiedEmail(true);
      onNotify?.('success', t.about.contactCopiedEmail);
      window.setTimeout(() => setCopiedEmail(false), 2200);
    } catch {
      onNotify?.('error', t.common.error);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto cj-scroll">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 space-y-12">
        {/* Page Heading */}
        <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-6 pb-8 border-b border-slate-200 dark:border-slate-800">
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <BrandLogo
                variant="icon"
                size="sm"
                alt={t.brand.officialAlt}
                className="w-9 h-9"
              />
              <h1 className="cj-page-title font-bold text-slate-950 dark:text-white">
                {t.about.pageTitle}
              </h1>
            </div>
            <p className="cj-page-subtitle max-w-2xl text-slate-600 dark:text-slate-400">
              {t.about.pageSubtitle}
            </p>
          </div>

          <a
            href={DEVELOPER_PROFILE.portfolioUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0"
          >
            <span>{t.about.visitPortfolio}</span>
            <ExternalLink className="w-4 h-4 shrink-0" />
          </a>
        </header>

        {/* 1. About the Developer */}
        <section
          aria-labelledby="about-developer-heading"
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8"
        >
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 sm:gap-8 items-center">
            <div className="md:col-span-4 lg:col-span-3 flex justify-center md:justify-start">
              <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                {!portraitFailed ? (
                  <img
                    src={developerPortrait}
                    alt={t.about.portraitAlt}
                    onError={() => setPortraitFailed(true)}
                    className="w-full h-full object-cover object-top"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center text-slate-500 dark:text-slate-400">
                    <User className="w-10 h-10 mb-1" />
                    <span className="text-sm font-semibold">CT</span>
                  </div>
                )}
              </div>
            </div>

            <div className="md:col-span-8 lg:col-span-9 space-y-4 text-center md:text-left">
              <div>
                <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                  {t.about.aboutDeveloperTitle}
                </p>
                <h2
                  id="about-developer-heading"
                  className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white"
                >
                  {DEVELOPER_PROFILE.fullName}
                </h2>
                <p className="mt-1 text-sm sm:text-base font-medium text-slate-700 dark:text-slate-300">
                  {t.about.developerRole}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row sm:flex-wrap items-center justify-center md:justify-start gap-x-3 gap-y-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                <span>{t.about.developerInstitution}</span>
                <span aria-hidden="true" className="hidden sm:inline">·</span>
                <span>{t.about.developerLocation}</span>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-center md:justify-start gap-2.5">
                <a
                  href={`mailto:${DEVELOPER_PROFILE.email}`}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.about.contactEmailLabel}</span>
                </a>
                <a
                  href={DEVELOPER_PROFILE.telegramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5 shrink-0" />
                  <span>Telegram</span>
                </a>
                <a
                  href={DEVELOPER_PROFILE.githubUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  <Code2 className="w-3.5 h-3.5 shrink-0" />
                  <span>GitHub</span>
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Personal Introduction */}
        <section aria-labelledby="personal-intro-heading" className="space-y-4">
          <h2
            id="personal-intro-heading"
            className="text-xl sm:text-2xl font-bold tracking-tight text-slate-950 dark:text-white"
          >
            {t.about.introTitle}
          </h2>
          <div className="space-y-4 text-sm sm:text-base leading-relaxed text-slate-600 dark:text-slate-300 max-w-3xl">
            <p>{t.about.introP1}</p>
            <p>{t.about.introP2}</p>
            <p>{t.about.introP3}</p>
          </div>
        </section>

        {/* 3. About Ching Jang Scanner */}
        <section
          aria-labelledby="about-project-heading"
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8"
        >
          <div className="flex flex-col md:flex-row gap-6 sm:gap-8 items-center md:items-start">
            <div className="shrink-0 flex flex-col items-center">
              <BrandLogo
                variant="icon"
                size="xl"
                alt={t.brand.officialAlt}
                className="w-28 h-28 sm:w-36 sm:h-36"
              />
            </div>

            <div className="flex-1 min-w-0 space-y-5 w-full">
              <div className="text-center md:text-left">
                <h2
                  id="about-project-heading"
                  className="text-xl sm:text-2xl font-bold tracking-tight text-slate-950 dark:text-white"
                >
                  {t.about.projectInfoTitle}
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  {t.about.projectInfoSubtitle}
                </p>
              </div>

              <dl className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                <div className="py-3 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4">
                  <dt className="sm:col-span-4 font-medium text-slate-900 dark:text-slate-100">
                    {t.about.projectNameLabel}
                  </dt>
                  <dd className="sm:col-span-8 text-slate-600 dark:text-slate-300">
                    {t.about.projectNameValue}
                  </dd>
                </div>
                <div className="py-3 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4">
                  <dt className="sm:col-span-4 font-medium text-slate-900 dark:text-slate-100">
                    {t.about.projectPurposeLabel}
                  </dt>
                  <dd className="sm:col-span-8 text-slate-600 dark:text-slate-300">
                    {t.about.projectPurposeValue}
                  </dd>
                </div>
                <div className="py-3 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4">
                  <dt className="sm:col-span-4 font-medium text-slate-900 dark:text-slate-100">
                    {t.about.projectFeaturesLabel}
                  </dt>
                  <dd className="sm:col-span-8 text-slate-600 dark:text-slate-300">
                    {t.about.projectFeaturesValue}
                  </dd>
                </div>
                <div className="py-3 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4">
                  <dt className="sm:col-span-4 font-medium text-slate-900 dark:text-slate-100">
                    {t.about.projectDevicesLabel}
                  </dt>
                  <dd className="sm:col-span-8 text-slate-600 dark:text-slate-300">
                    {t.about.projectDevicesValue}
                  </dd>
                </div>
                <div className="py-3 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4">
                  <dt className="sm:col-span-4 font-medium text-slate-900 dark:text-slate-100">
                    {t.about.projectLanguagesLabel}
                  </dt>
                  <dd className="sm:col-span-8 text-slate-600 dark:text-slate-300">
                    {t.about.projectLanguagesValue}
                  </dd>
                </div>
                <div className="py-3 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4">
                  <dt className="sm:col-span-4 font-medium text-slate-900 dark:text-slate-100">
                    {t.about.projectPrivacyLabel}
                  </dt>
                  <dd className="sm:col-span-8 text-slate-600 dark:text-slate-300">
                    {t.about.projectPrivacyValue}
                  </dd>
                </div>
                <div className="py-3 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4">
                  <dt className="sm:col-span-4 font-medium text-slate-900 dark:text-slate-100">
                    {t.about.projectTechLabel}
                  </dt>
                  <dd className="sm:col-span-8 text-slate-600 dark:text-slate-300 leading-relaxed">
                    {VERIFIED_PROJECT_TECH.join(' · ')}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </section>

        {/* Contact & Social Links */}
        <section
          aria-labelledby="contact-heading"
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-6"
        >
          <div>
            <h2
              id="contact-heading"
              className="text-xl sm:text-2xl font-bold tracking-tight text-slate-950 dark:text-white"
            >
              {t.about.contactTitle}
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {t.about.contactSubtitle}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <a
              href={DEVELOPER_PROFILE.telegramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Send className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {t.about.contactTelegramLabel}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {DEVELOPER_PROFILE.telegramHandle} · {t.about.contactTelegramNote}
                  </p>
                </div>
              </div>
              <ExternalLink className="w-4 h-4 text-slate-400 shrink-0" />
            </a>

            <div className="flex items-center justify-between gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-3 min-w-0">
                <Mail className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {t.about.contactEmailLabel}
                  </p>
                  <a
                    href={`mailto:${DEVELOPER_PROFILE.email}`}
                    className="text-xs text-blue-600 dark:text-blue-400 hover:underline truncate block"
                  >
                    {DEVELOPER_PROFILE.email}
                  </a>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyEmail}
                aria-label={t.about.contactCopyEmail}
                title={t.about.contactCopyEmail}
                className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
              >
                {copiedEmail ? (
                  <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
              </button>
            </div>

            <a
              href={DEVELOPER_PROFILE.githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Code2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {t.about.contactGithubLabel}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {DEVELOPER_PROFILE.githubHandle} · {t.about.contactGithubNote}
                  </p>
                </div>
              </div>
              <ExternalLink className="w-4 h-4 text-slate-400 shrink-0" />
            </a>

            <a
              href={DEVELOPER_PROFILE.facebookUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Globe className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {t.about.contactFacebookLabel}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {DEVELOPER_PROFILE.fullName} · {t.about.contactFacebookNote}
                  </p>
                </div>
              </div>
              <ExternalLink className="w-4 h-4 text-slate-400 shrink-0" />
            </a>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
            <MapPin className="w-3.5 h-3.5 shrink-0" />
            <span>{t.about.developerLocation}</span>
          </div>
        </section>
      </div>
    </div>
  );
}
