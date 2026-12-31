import { test, expect, type Page } from '@playwright/test';

interface CspViolationEntry {
  url: string;
  effectiveDirective: string;
  violatedDirective: string;
  blockedURI: string;
  disposition: string;
  sourceFile: string;
  lineNumber: number;
}

interface AuditReport {
  project: string;
  baseURL: string;
  headers: Record<string, string>;
  cspViolations: CspViolationEntry[];
  consoleErrors: string[];
  pageErrors: string[];
  failedResponses: Array<{ url: string; status: number }>;
  externalOrigins: string[];
}

const ALLOWED_EXTERNAL_HOSTS = new Set([
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'cdn.jsdelivr.net',
  'tessdata.projectnaptha.com',
]);

// Valid 1x1 PNG for non-destructive upload validation testing
const TINY_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

async function attachAuditMonitors(page: Page, baseURL: string): Promise<AuditReport> {
  const origin = new URL(baseURL).origin;
  const externalSet = new Set<string>();

  const report: AuditReport = {
    project: '',
    baseURL,
    headers: {},
    cspViolations: [],
    consoleErrors: [],
    pageErrors: [],
    failedResponses: [],
    externalOrigins: [],
  };

  // Capture securitypolicyviolation events for both Report-Only and enforced CSP
  await page.addInitScript(() => {
    const key = '__cjsCspViolations';
    const w = window as unknown as Record<string, unknown[]>;
    w[key] = w[key] || [];
    document.addEventListener('securitypolicyviolation', (ev) => {
      w[key].push({
        url: window.location.href,
        effectiveDirective: ev.effectiveDirective,
        violatedDirective: ev.violatedDirective,
        blockedURI: ev.blockedURI,
        disposition: ev.disposition,
        sourceFile: ev.sourceFile,
        lineNumber: ev.lineNumber,
      });
    });
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      report.consoleErrors.push(msg.text());
    }
  });

  page.on('pageerror', (err) => {
    report.pageErrors.push(err.message);
  });

  page.on('request', (req) => {
    const reqUrl = req.url();
    if (reqUrl.startsWith('http://') || reqUrl.startsWith('https://')) {
      const reqOrigin = new URL(reqUrl).origin;
      if (reqOrigin !== origin) {
        externalSet.add(reqOrigin);
      }
    }
  });

  page.on('response', (res) => {
    if (res.status() >= 400 && !res.url().includes('favicon')) {
      report.failedResponses.push({ url: res.url(), status: res.status() });
    }
  });

  (page as unknown as { __collectCsp?: () => Promise<void> }).__collectCsp = async () => {
    const collected = await page.evaluate(() => {
      const w = window as unknown as Record<string, CspViolationEntry[]>;
      return w.__cjsCspViolations || [];
    });
    report.cspViolations = collected;
    report.externalOrigins = Array.from(externalSet).sort();
  };

  return report;
}

async function openDashboardIfLanding(page: Page) {
  const enterBtn = page
    .getByRole('button', {
      name: /open scanner|get started|launch app|dashboard|all documents|បើកកម្មវិធី|ចាប់ផ្តើម/i,
    })
    .first();

  if (await enterBtn.isVisible({ timeout: 2500 }).catch(() => false)) {
    await enterBtn.click();
    await page.waitForTimeout(500);
  }
}

async function tryClickNav(page: Page, labelPattern: RegExp): Promise<boolean> {
  const candidates = [
    page.getByRole('button', { name: labelPattern }).first(),
    page.getByRole('link', { name: labelPattern }).first(),
  ];

  for (const locator of candidates) {
    if (await locator.isVisible({ timeout: 1500 }).catch(() => false)) {
      await locator.click();
      await page.waitForTimeout(700);
      return true;
    }
  }
  return false;
}

test.describe('Ching Jang Scanner — E2E, Bilingual & CSP Audit', () => {
  test('Full route sweep, CSP header check, EN/KM overflow & upload validation', async ({
    page,
    baseURL,
  }, testInfo) => {
    const targetUrl = baseURL || 'http://127.0.0.1:4173';
    const report = await attachAuditMonitors(page, targetUrl);
    report.project = testInfo.project.name;

    // 1. Load entry page and capture security headers
    const mainResponse = await page.goto(targetUrl, { waitUntil: 'networkidle' });
    expect(mainResponse, 'Main document response should exist').not.toBeNull();

    const rawHeaders = mainResponse!.headers();
    for (const key of [
      'content-security-policy',
      'content-security-policy-report-only',
      'x-content-type-options',
      'referrer-policy',
      'permissions-policy',
      'x-frame-options',
    ]) {
      if (rawHeaders[key]) {
        report.headers[key] = rawHeaders[key];
      }
    }

    // 2. Check horizontal overflow across Desktop (1440x900) and Mobile (390x844)
    const checkNoHorizontalOverflow = async (stepName: string) => {
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect
        .soft(
          overflow.scrollWidth,
          `Horizontal overflow detected at "${stepName}" (${overflow.scrollWidth}px > ${overflow.clientWidth}px)`
        )
        .toBeLessThanOrEqual(overflow.clientWidth + 2);
    };

    await checkNoHorizontalOverflow('initial-landing');
    await openDashboardIfLanding(page);
    await checkNoHorizontalOverflow('dashboard-en');

    // 3. Test English <-> Khmer language switching and overflow
    const switchedToKm = await tryClickNav(page, /ភាសាខ្មែរ|ខ្មែរ/);
    if (switchedToKm) {
      await checkNoHorizontalOverflow('dashboard-km');
      await expect
        .soft(page.locator('body'))
        .toContainText(/ឯកសារទាំងអស់|ស្កេនតាមកាមេរ៉ា|ការកំណត់/);
      await tryClickNav(page, /^english$|english/i);
      await checkNoHorizontalOverflow('dashboard-back-en');
    } else {
      testInfo.annotations.push({
        type: 'warning',
        description: 'Khmer language toggle button not matched by default label locator.',
      });
    }

    // 4. Walk through all modules to wake lazy-loaded chunks (PDF.js, pdf-lib, Tesseract.js)
    const modules: Array<{ name: string; pattern: RegExp }> = [
      { name: 'all-documents', pattern: /all documents|ឯកសារទាំងអស់|^library$/i },
      { name: 'camera-scanner', pattern: /camera scanner|ស្កេនតាមកាមេរ៉ា|^scan$/i },
      { name: 'sign-pdf', pattern: /sign pdf|ចុះហត្ថលេខា|^sign$/i },
      { name: 'pdf-tools', pattern: /pdf tools|ឧបករណ៍ pdf/i },
      { name: 'image-converter', pattern: /image converter|បម្លែងរូបភាព|^convert$/i },
      { name: 'ocr-tools', pattern: /ocr tools|ស្គាល់អក្សរ/i },
      { name: 'settings', pattern: /settings|ការកំណត់/i },
    ];

    for (const mod of modules) {
      const opened = await tryClickNav(page, mod.pattern);
      if (opened) {
        await checkNoHorizontalOverflow(`view-${mod.name}`);
        await page.keyboard.press('Escape');
      } else {
        testInfo.annotations.push({
          type: 'info',
          description: `Module "${mod.name}" not directly visible (may be inside mobile "More" drawer).`,
        });
      }
    }

    // 5. File upload validation (invalid .txt and valid PNG) + Escape key
    const fileInput = page.locator('input[type="file"]').first();
    if ((await fileInput.count()) > 0) {
      await fileInput.setInputFiles({
        name: 'invalid-sample.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('not an image'),
      });
      await page.waitForTimeout(500);

      await fileInput.setInputFiles({
        name: 'audit-sample.png',
        mimeType: 'image/png',
        buffer: TINY_PNG_BUFFER,
      });
      await page.waitForTimeout(800);
      await page.keyboard.press('Escape');
    }

    // 6. Attach collected audit JSON to Playwright HTML report
    const collect = (page as unknown as { __collectCsp?: () => Promise<void> }).__collectCsp;
    if (collect) {
      await collect();
    }

    await testInfo.attach('audit-summary.json', {
      body: JSON.stringify(report, null, 2),
      contentType: 'application/json',
    });

    // Core assertions
    expect.soft(report.pageErrors, 'Uncaught page errors found').toEqual([]);
    expect.soft(report.failedResponses, 'HTTP >= 400 responses found').toEqual([]);
    expect
      .soft(
        report.cspViolations.length,
        `Found ${report.cspViolations.length} CSP violation(s). Inspect audit-summary.json before enforcing CSP.`
      )
      .toBe(0);

    const unexpectedOrigins = report.externalOrigins.filter((originUrl) => {
      try {
        return !ALLOWED_EXTERNAL_HOSTS.has(new URL(originUrl).hostname);
      } catch {
        return true;
      }
    });
    expect
      .soft(unexpectedOrigins, 'Unexpected external network origins detected')
      .toEqual([]);
  });
});
