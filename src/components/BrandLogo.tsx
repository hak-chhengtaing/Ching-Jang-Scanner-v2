import { useState } from 'react';

export type BrandLogoSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

interface BrandLogoProps {
  className?: string;
  variant?: 'icon' | 'full';
  tone?: 'auto' | 'light' | 'dark';
  size?: BrandLogoSize;
  label?: string;
  subtitle?: string;
  alt?: string;
  animate?: boolean;
  priority?: boolean;
}

const SOURCE_BY_SIZE: Record<BrandLogoSize, string> = {
  xs: '/assets/brand/logo-128.webp',
  sm: '/assets/brand/logo-128.webp',
  md: '/assets/brand/logo-256.webp',
  lg: '/assets/brand/logo-256.webp',
  xl: '/assets/brand/logo-512.webp',
};

const FALLBACK_LOGO_SRC = '/assets/aistudio/logo_scanner_a344a0b6.png';

/**
 * Official Ching Jang Scanner brand logo.
 * Uses the user-uploaded official transparent logo with optimized WebP sizes
 * for crisp rendering across light and dark themes without distortion.
 */
export function BrandLogo({
  className = 'w-7 h-7',
  variant = 'icon',
  tone = 'auto',
  size = 'sm',
  label = 'Ching Jang Scanner',
  subtitle,
  alt = 'Ching Jang Scanner official logo',
  animate = false,
  priority = false,
}: BrandLogoProps) {
  const [src, setSrc] = useState<string>(SOURCE_BY_SIZE[size]);

  const textColor =
    tone === 'dark'
      ? 'text-white'
      : tone === 'light'
        ? 'text-slate-900'
        : 'text-slate-900 dark:text-slate-100';

  const subColor =
    tone === 'dark'
      ? 'text-slate-300'
      : tone === 'light'
        ? 'text-slate-500'
        : 'text-slate-500 dark:text-slate-400';

  const rimClass =
    tone === 'dark'
      ? 'drop-shadow-[0_1px_6px_rgba(255,255,255,0.18)]'
      : tone === 'light'
        ? 'drop-shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
        : 'drop-shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:drop-shadow-[0_1px_6px_rgba(255,255,255,0.18)]';

  const icon = (
    <img
      src={src}
      alt={alt}
      width={size === 'xl' ? 512 : size === 'md' || size === 'lg' ? 256 : 128}
      height={size === 'xl' ? 512 : size === 'md' || size === 'lg' ? 256 : 128}
      loading={priority ? 'eager' : 'lazy'}
      decoding={priority ? 'sync' : 'async'}
      referrerPolicy="no-referrer"
      onError={() => {
        if (src !== FALLBACK_LOGO_SRC) setSrc(FALLBACK_LOGO_SRC);
      }}
      className={`aspect-square object-contain select-none shrink-0 ${rimClass} ${
        animate ? 'cj-logo-breathe' : ''
      } ${className}`}
    />
  );

  if (variant === 'icon') {
    return icon;
  }

  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      {icon}
      <span className="flex flex-col leading-none min-w-0">
        <span className={`font-semibold tracking-tight whitespace-nowrap ${textColor}`}>
          {label}
        </span>
        {subtitle && (
          <span className={`text-[11px] font-medium mt-0.5 whitespace-nowrap ${subColor}`}>
            {subtitle}
          </span>
        )}
      </span>
    </span>
  );
}
