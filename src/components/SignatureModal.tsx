import { useEffect, useRef, useState } from 'react';
import { Eraser, PenTool, RotateCcw, Type, Upload, X } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type { SavedSignature } from '../types/scanner';
import { generateId, loadImage } from '../utils/canvasEngine';
import { processSignatureDataUrl } from '../utils/signatureUtils';
import {
  MAX_IMAGE_FILE_MB,
  SCAN_IMAGE_ACCEPT,
  validateImageFilesWithSignatures,
} from '../utils/uploadValidation';
import { FileDropzone } from './common/FileDropzone';

interface SignatureModalProps {
  open: boolean;
  t: TranslationDict;
  onClose: () => void;
  onSaveAndInsert: (sig: SavedSignature) => void;
}

type SigMethod = 'draw' | 'type' | 'upload';

const PEN_COLORS = ['#0f172a', '#1d4ed8', '#991b1b', '#047857', '#4338ca'];
const HANDWRITING_FONTS = [
  { id: 'caveat', label: 'Caveat', family: '"Caveat", "Noto Sans Khmer", cursive' },
  { id: 'dancing', label: 'Dancing Script', family: '"Dancing Script", "Noto Sans Khmer", cursive' },
  { id: 'classic', label: 'Classic', family: 'Georgia, "Noto Sans Khmer", serif' },
];

export function SignatureModal({ open, t, onClose, onSaveAndInsert }: SignatureModalProps) {
  const [method, setMethod] = useState<SigMethod>('draw');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const typeCanvasRef = useRef<HTMLCanvasElement>(null);

  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const [hasStroke, setHasStroke] = useState(false);
  const [penColor, setPenColor] = useState(PEN_COLORS[0]);
  const [penWidth, setPenWidth] = useState(4);
  const [sigName, setSigName] = useState('');
  const [typedText, setTypedText] = useState('');
  const [typedFont, setTypedFont] = useState(HANDWRITING_FONTS[0].id);
  const [typedSize, setTypedSize] = useState(86);

  // Upload signature state (preserves untouched originalDataUrl separately!)
  const [originalUploadUrl, setOriginalUploadUrl] = useState<string | null>(null);
  const [processedUploadUrl, setProcessedUploadUrl] = useState<string | null>(null);
  const [uploadRemoveBg, setUploadRemoveBg] = useState(true);
  const [uploadBgThreshold, setUploadBgThreshold] = useState(42);
  const [uploadTint, setUploadTint] = useState<string | null>(null); // null = keep original ink
  const [uploadOpacity, setUploadOpacity] = useState(1);
  const [processingUpload, setProcessingUpload] = useState(false);
  const [heicWarning, setHeicWarning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Re-render typed signature preview canvas live
  useEffect(() => {
    if (!open || method !== 'type') return;
    const canvas = typeCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const text = typedText.trim();
    if (!text) return;

    const fontMeta = HANDWRITING_FONTS.find((f) => f.id === typedFont) ?? HANDWRITING_FONTS[0];
    ctx.save();
    ctx.fillStyle = penColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${typedSize}px ${fontMeta.family}`;
    ctx.fillText(text, canvas.width / 2, canvas.height / 2, canvas.width - 40);
    ctx.restore();
  }, [open, method, typedText, typedFont, typedSize, penColor]);

  // Non-destructively reprocess uploaded signature whenever controls change
  useEffect(() => {
    if (!open || !originalUploadUrl) return;
    let cancelled = false;
    setProcessingUpload(true);
    processSignatureDataUrl(originalUploadUrl, {
      removeBackground: uploadRemoveBg,
      bgThreshold: uploadBgThreshold,
      tintHex: uploadTint,
      opacity: uploadOpacity,
    })
      .then((res) => {
        if (!cancelled) setProcessedUploadUrl(res.dataUrl);
      })
      .catch(() => {
        if (!cancelled) setProcessedUploadUrl(originalUploadUrl);
      })
      .finally(() => {
        if (!cancelled) setProcessingUpload(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, originalUploadUrl, uploadRemoveBg, uploadBgThreshold, uploadTint, uploadOpacity]);

  if (!open) return null;

  const getPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    lastPtRef.current = getPos(e);
    setHasStroke(true);
    setError(null);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const pt = getPos(e);
    const prev = lastPtRef.current ?? pt;
    ctx.strokeStyle = penColor;
    ctx.lineWidth = penWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPtRef.current = pt;
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
    lastPtRef.current = null;
  };

  const handleClearDraw = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasStroke(false);
    setError(null);
  };

  const handleUploadFiles = async (files: File[]) => {
    setError(null);
    setHeicWarning(false);
    const validation = await validateImageFilesWithSignatures(files.slice(0, 1));
    if (validation.heic.length > 0) {
      setHeicWarning(true);
      return;
    }
    if (validation.invalidSignature.length > 0) {
      setError(t.validation.invalidImageSignature);
      return;
    }
    if (validation.unsupported.length > 0 || validation.tooLarge.length > 0 || validation.accepted.length === 0) {
      setError(t.dashboard.invalidFile);
      return;
    }
    const file = validation.accepted[0];
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImage(url);
      const maxW = 900;
      const scale = Math.min(1, maxW / Math.max(1, img.naturalWidth));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const rawPng = canvas.toDataURL('image/png');
      canvas.width = 0;
      canvas.height = 0;
      setOriginalUploadUrl(rawPng);
      setProcessedUploadUrl(rawPng);
      // JPG images usually have solid paper backgrounds, so auto-enable bg removal for JPG; keep toggleable for PNG/WebP
      const isOpaqueJpg = file.type === 'image/jpeg' || /\.jpe?g$/i.test(file.name);
      setUploadRemoveBg(isOpaqueJpg);
      setUploadBgThreshold(42);
      setUploadTint(null);
      setUploadOpacity(1);
      if (!sigName.trim()) {
        setSigName(file.name.replace(/\.[^.]+$/, ''));
      }
      setError(null);
    } catch {
      setError(t.common.error);
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const handleResetUpload = () => {
    setUploadRemoveBg(false);
    setUploadBgThreshold(42);
    setUploadTint(null);
    setUploadOpacity(1);
  };

  const handleSave = () => {
    let dataUrl = '';
    let originalDataUrl: string | undefined;
    let color: string | null | undefined;
    let bgRemoved: boolean | undefined;
    let bgThreshold: number | undefined;

    if (method === 'draw') {
      if (!hasStroke || !canvasRef.current) {
        setError(t.editor.annotate.sigEmptyWarning);
        return;
      }
      dataUrl = canvasRef.current.toDataURL('image/png');
      originalDataUrl = dataUrl;
      color = penColor;
    } else if (method === 'type') {
      if (!typedText.trim() || !typeCanvasRef.current) {
        setError(t.editor.annotate.sigTypeEmpty);
        return;
      }
      dataUrl = typeCanvasRef.current.toDataURL('image/png');
      originalDataUrl = dataUrl;
      color = penColor;
    } else {
      if (!originalUploadUrl || !processedUploadUrl) {
        setError(t.editor.annotate.sigUploadEmpty);
        return;
      }
      dataUrl = processedUploadUrl;
      originalDataUrl = originalUploadUrl;
      color = uploadTint;
      bgRemoved = uploadRemoveBg;
      bgThreshold = uploadBgThreshold;
    }

    const sig: SavedSignature = {
      id: generateId('sig'),
      name: sigName.trim() || typedText.trim() || t.editor.annotate.sigNamePlaceholder,
      dataUrl,
      originalDataUrl,
      color,
      bgRemoved,
      bgThreshold,
      createdAt: Date.now(),
    };
    onSaveAndInsert(sig);
    setSigName('');
    setTypedText('');
    setOriginalUploadUrl(null);
    setProcessedUploadUrl(null);
    setUploadTint(null);
    setUploadOpacity(1);
    setHasStroke(false);
    setError(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t.editor.annotate.createSignature}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[92vh] overflow-y-auto cj-scroll rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-4 sm:p-6"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            {t.editor.annotate.createSignature}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Method Tabs */}
        <div className="mt-4 grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
          {(
            [
              { id: 'draw', icon: PenTool, label: t.editor.annotate.sigMethodDraw },
              { id: 'type', icon: Type, label: t.editor.annotate.sigMethodType },
              { id: 'upload', icon: Upload, label: t.editor.annotate.sigMethodUpload },
            ] as const
          ).map(({ id, icon: Icon, label }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setMethod(id);
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium rounded-lg transition-colors ${
                method === id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* DRAW METHOD */}
        {method === 'draw' && (
          <div className="mt-4 space-y-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">{t.editor.annotate.sigHint}</p>
            <div className="rounded-xl border border-slate-300 dark:border-slate-700 overflow-hidden bg-white cj-canvas-bg">
              <canvas
                ref={canvasRef}
                width={640}
                height={240}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="w-full h-44 touch-none cursor-crosshair block"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {PEN_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Ink color ${c}`}
                    onClick={() => setPenColor(c)}
                    className={`w-6 h-6 rounded-full border-2 transition-transform ${
                      penColor === c
                        ? 'border-blue-600 scale-110'
                        : 'border-slate-300 dark:border-slate-600'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
                <input
                  type="color"
                  value={penColor}
                  aria-label={t.editor.annotate.sigCustomColor}
                  onChange={(e) => setPenColor(e.target.value)}
                  className="w-6 h-6 rounded cursor-pointer border border-slate-300 dark:border-slate-600 bg-transparent"
                />
                <input
                  type="range"
                  min={2}
                  max={10}
                  value={penWidth}
                  aria-label={t.common.penThickness}
                  onChange={(e) => setPenWidth(Number(e.target.value))}
                  className="w-20 cj-slider ml-1"
                />
              </div>

              <button
                type="button"
                onClick={handleClearDraw}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t.common.clear}</span>
              </button>
            </div>
          </div>
        )}

        {/* TYPE METHOD */}
        {method === 'type' && (
          <div className="mt-4 space-y-3">
            <input
              type="text"
              value={typedText}
              onChange={(e) => {
                setTypedText(e.target.value);
                setError(null);
              }}
              placeholder={t.editor.annotate.sigTypePlaceholder}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <div className="rounded-xl border border-slate-300 dark:border-slate-700 overflow-hidden bg-white cj-canvas-bg">
              <canvas
                ref={typeCanvasRef}
                width={640}
                height={200}
                className="w-full h-36 block"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              {HANDWRITING_FONTS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setTypedFont(f.id)}
                  className={`py-2 px-2 text-xs rounded-lg border transition-colors ${
                    typedFont === f.id
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                  style={{ fontFamily: f.family }}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {PEN_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Ink color ${c}`}
                    onClick={() => setPenColor(c)}
                    className={`w-6 h-6 rounded-full border-2 ${
                      penColor === c ? 'border-blue-600 scale-110' : 'border-slate-300 dark:border-slate-600'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
                <input
                  type="color"
                  value={penColor}
                  aria-label={t.editor.annotate.sigCustomColor}
                  onChange={(e) => setPenColor(e.target.value)}
                  className="w-6 h-6 rounded cursor-pointer border border-slate-300 dark:border-slate-600 bg-transparent"
                />
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="font-mono tabular-nums">{typedSize}px</span>
                <input
                  type="range"
                  min={42}
                  max={128}
                  value={typedSize}
                  onChange={(e) => setTypedSize(Number(e.target.value))}
                  className="w-24 cj-slider"
                />
              </div>
            </div>
          </div>
        )}

        {/* UPLOAD METHOD (non-destructive recolor + background removal + transparency) */}
        {method === 'upload' && (
          <div className="mt-4 space-y-3">
            {processedUploadUrl ? (
              <>
                <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white cj-canvas-bg p-3 flex flex-col items-center gap-2">
                  <img
                    src={processedUploadUrl}
                    alt="Uploaded signature preview"
                    className={`max-h-36 object-contain transition-opacity ${
                      processingUpload ? 'opacity-60' : 'opacity-100'
                    }`}
                  />
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={handleResetUpload}
                      className="inline-flex min-h-10 items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{t.editor.annotate.sigResetOriginal}</span>
                    </button>
                  </div>
                </div>
                <FileDropzone
                  t={t}
                  variant="inline"
                  accept={SCAN_IMAGE_ACCEPT}
                  multiple={false}
                  heicWarning={heicWarning}
                  maxSizeMb={MAX_IMAGE_FILE_MB}
                  title={t.editor.annotate.sigChangeImage}
                  buttonLabel={t.editor.annotate.sigChangeImage}
                  ariaLabel={t.editor.annotate.sigMethodUpload}
                  onFilesSelected={handleUploadFiles}
                />

                {/* Non-destructive cleanup controls */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-3">
                  {/* Background removal toggle + threshold */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={uploadRemoveBg}
                          onChange={(e) => setUploadRemoveBg(e.target.checked)}
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <Eraser className="w-3.5 h-3.5 text-slate-500" />
                        <span>{t.editor.annotate.sigRemoveBg}</span>
                      </label>
                      {uploadRemoveBg && (
                        <span className="text-[11px] font-mono tabular-nums text-slate-500">
                          {uploadBgThreshold}%
                        </span>
                      )}
                    </div>
                    {uploadRemoveBg && (
                      <input
                        type="range"
                        min={5}
                        max={90}
                        step={1}
                        value={uploadBgThreshold}
                        aria-label={t.editor.annotate.sigBgSensitivity}
                        onChange={(e) => setUploadBgThreshold(Number(e.target.value))}
                        className="w-full cj-slider"
                      />
                    )}
                  </div>

                  {/* Ink color presets + custom picker + original */}
                  <div className="space-y-1.5">
                    <span className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                      {t.editor.annotate.sigInkColor}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setUploadTint(null)}
                        className={`px-2 py-1 text-[11px] font-medium rounded-md border ${
                          uploadTint === null
                            ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                            : 'border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {t.editor.annotate.sigOriginalColor}
                      </button>
                      {PEN_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          aria-label={`Signature color ${c}`}
                          onClick={() => setUploadTint(c)}
                          className={`w-6 h-6 rounded-full border-2 transition-transform ${
                            uploadTint === c
                              ? 'border-blue-600 scale-110'
                              : 'border-slate-300 dark:border-slate-600'
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                      <input
                        type="color"
                        value={uploadTint ?? '#0f172a'}
                        aria-label={t.editor.annotate.sigCustomColor}
                        onChange={(e) => setUploadTint(e.target.value)}
                        className="w-6 h-6 rounded cursor-pointer border border-slate-300 dark:border-slate-600 bg-transparent"
                      />
                    </div>
                  </div>

                  {/* Transparency */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-200">
                      <span>{t.editor.annotate.sigTransparency}</span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {Math.round(uploadOpacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.15}
                      max={1}
                      step={0.05}
                      value={uploadOpacity}
                      aria-label={t.editor.annotate.sigTransparency}
                      onChange={(e) => setUploadOpacity(Number(e.target.value))}
                      className="w-full cj-slider"
                    />
                  </div>
                </div>
              </>
            ) : (
              <FileDropzone
                t={t}
                variant="compact"
                accept={SCAN_IMAGE_ACCEPT}
                multiple={false}
                heicWarning={heicWarning}
                maxSizeMb={MAX_IMAGE_FILE_MB}
                title={t.editor.annotate.sigUploadHint}
                buttonLabel={t.editor.annotate.sigMethodUpload}
                ariaLabel={t.editor.annotate.sigMethodUpload}
                onFilesSelected={handleUploadFiles}
              />
            )}
          </div>
        )}

        {error && <p className="mt-2.5 text-xs text-red-600 dark:text-red-400">{error}</p>}

        <div className="mt-4">
          <input
            type="text"
            value={sigName}
            onChange={(e) => setSigName(e.target.value)}
            placeholder={t.editor.annotate.sigNamePlaceholder}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
          >
            {t.common.cancel}
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-4 py-2 text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
          >
            {t.editor.annotate.sigSaveAndInsert}
          </button>
        </div>
      </div>
    </div>
  );
}
