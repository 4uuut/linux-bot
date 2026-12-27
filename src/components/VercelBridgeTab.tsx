import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  Rocket,
  Save,
} from 'lucide-react';
import type { VercelBridgeStatus } from '../types';

interface VercelBridgeTabProps {
  bridgeStatus?: VercelBridgeStatus;
  onRefresh: () => Promise<void>;
}

export function VercelBridgeTab({ bridgeStatus, onRefresh }: VercelBridgeTabProps) {
  const [enabled, setEnabled] = useState(false);
  const [vercelAppUrl, setVercelAppUrl] = useState('');
  const [deployHookUrl, setDeployHookUrl] = useState('');
  const [autoSyncOnChange, setAutoSyncOnChange] = useState(true);
  const [customSecret, setCustomSecret] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [showDeployHook, setShowDeployHook] = useState(false);
  const [generatedSecretOnce, setGeneratedSecretOnce] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const dirtyRef = useRef(false);
  const hydratedRef = useRef(false);

  useEffect(() => {
    if (!bridgeStatus) return;
    if (!hydratedRef.current || !dirtyRef.current) {
      hydratedRef.current = true;
      setEnabled(bridgeStatus.enabled);
      setVercelAppUrl(bridgeStatus.vercelAppUrl ?? '');
      setAutoSyncOnChange(bridgeStatus.autoSyncOnChange);
    }
  }, [bridgeStatus]);

  async function handleCopy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(label);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard failures in restricted frames
    }
  }

  async function handleSaveConfig(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setBusyAction('save');
    try {
      const payload: Record<string, unknown> = {
        enabled,
        vercelAppUrl,
        autoSyncOnChange,
      };
      if (deployHookUrl.trim()) {
        payload.deployHookUrl = deployHookUrl.trim();
      }
      if (customSecret.trim()) {
        payload.syncSecret = customSecret.trim();
      }
      const res = await fetch('/api/bridge/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error ?? 'Gagal menyimpan konfigurasi bridge Vercel.' });
        return;
      }
      const updatedSecret = Boolean(customSecret.trim());
      if (data.bridgeStatus) {
        const nextStatus = data.bridgeStatus as VercelBridgeStatus;
        setEnabled(nextStatus.enabled);
        setVercelAppUrl(nextStatus.vercelAppUrl ?? '');
        setAutoSyncOnChange(nextStatus.autoSyncOnChange);
      }
      dirtyRef.current = false;
      setIsDirty(false);
      setCustomSecret('');
      setDeployHookUrl('');
      setFeedback({
        type: 'ok',
        text: updatedSecret
          ? `Konfigurasi & Sync Secret baru (${data.bridgeStatus?.syncSecretHint ?? 'aktif'}) berhasil disimpan.`
          : 'Konfigurasi koneksi 2 arah AI Studio ↔ Vercel disimpan.',
      });
      await onRefresh();
    } catch {
      setFeedback({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRotateSecret() {
    setFeedback(null);
    setBusyAction('rotate');
    try {
      const res = await fetch('/api/bridge/rotate-secret', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error ?? 'Gagal membuat Sync Secret.' });
        return;
      }
      setGeneratedSecretOnce(data.syncSecret ?? null);
      setFeedback({
        type: 'ok',
        text: 'Sync Secret baru dibuat. Salin dan pasang di Vercel Environment Variable VERCEL_SYNC_SECRET.',
      });
      await onRefresh();
    } catch {
      setFeedback({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setBusyAction(null);
    }
  }

  async function runBridgeAction(action: 'test' | 'push' | 'pull' | 'deploy') {
    setFeedback(null);
    setBusyAction(action);
    try {
      const res = await fetch(`/api/bridge/${action}`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error ?? `Aksi ${action} gagal dijalankan.` });
        await onRefresh();
        return;
      }
      const okMessages: Record<typeof action, string> = {
        test: `Terhubung dua arah dengan Vercel (${data.latencyMs ?? 0} ms).`,
        push: 'Snapshot konfigurasi berhasil dikirim dari AI Studio → Vercel.',
        pull: 'Konfigurasi berhasil ditarik dari Vercel → AI Studio.',
        deploy: 'Deploy ulang Vercel berhasil dipicu melalui Deploy Hook.',
      };
      setFeedback({ type: 'ok', text: okMessages[action] });
      await onRefresh();
    } catch {
      setFeedback({ type: 'err', text: 'Gagal menghubungi server bridge.' });
    } finally {
      setBusyAction(null);
    }
  }

  const aiStudioUrl = bridgeStatus?.aiStudioUrl || window.location.origin;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Koneksi 2 Arah AI Studio ↔ Vercel
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                Hubungkan backend bot 24/7 di AI Studio dengan dashboard serta API proxy Vercel secara sinkron dua arah.
              </p>
            </div>
            <div className="font-mono text-xs text-slate-400">
              {bridgeStatus?.enabled ? 'Bridge Aktif' : 'Belum Aktif'}
              <span className="mx-1.5" aria-hidden="true">·</span>
              {bridgeStatus?.hasSyncSecret ? `Secret ${bridgeStatus.syncSecretHint ?? 'Siap'}` : 'Tanpa Secret'}
            </div>
          </div>

          <form onSubmit={handleSaveConfig} className="mt-5 space-y-4">
            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 px-4 py-3">
              <div>
                <p className="text-sm font-medium text-slate-200">Aktifkan Bridge AI Studio ↔ Vercel</p>
                <p className="text-xs text-slate-400">
                  Izinkan akses terautentikasi dari domain Vercel Anda ke endpoint `/api/bot/*` dan `/api/bridge/*`.
                </p>
              </div>
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => {
                  dirtyRef.current = true;
                  setIsDirty(true);
                  setEnabled(e.target.checked);
                }}
                className="h-4 w-4 rounded border-slate-700 bg-slate-900 text-indigo-600 focus:ring-indigo-500"
              />
            </label>

            <div>
              <label className="block text-xs font-medium text-slate-300">
                URL Aplikasi Vercel (HTTPS)
              </label>
              <input
                type="url"
                value={vercelAppUrl}
                onChange={(e) => {
                  dirtyRef.current = true;
                  setIsDirty(true);
                  setVercelAppUrl(e.target.value);
                }}
                placeholder="https://dashboard-linux-guard.vercel.app"
                className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="block text-xs font-medium text-slate-300">
                  Vercel Deploy Hook URL (Opsional)
                </label>
                {bridgeStatus?.hasDeployHook && (
                  <span className="font-mono text-[11px] text-slate-400">
                    Tersimpan ({bridgeStatus.deployHookHint})
                  </span>
                )}
              </div>
              <div className="relative mt-1.5">
                <input
                  type={showDeployHook ? 'text' : 'password'}
                  value={deployHookUrl}
                  onChange={(e) => {
                    dirtyRef.current = true;
                    setIsDirty(true);
                    setDeployHookUrl(e.target.value);
                  }}
                  placeholder="https://api.vercel.com/v1/integrations/deploy/... (kosongkan jika tidak mengubah)"
                  className="w-full rounded-lg border border-slate-800 bg-slate-950 py-2 pl-3 pr-9 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowDeployHook((v) => !v)}
                  aria-label={showDeployHook ? 'Sembunyikan Deploy Hook' : 'Tampilkan Deploy Hook'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                >
                  {showDeployHook ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-slate-300">
                  Sync Secret (`VERCEL_SYNC_SECRET`)
                </label>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleRotateSecret()}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-300 hover:text-indigo-200 disabled:opacity-50"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {busyAction === 'rotate' ? 'Membuat...' : 'Buat / Putar Secret'}
                </button>
              </div>
              <div className="relative mt-1.5">
                <input
                  type={showSecret ? 'text' : 'password'}
                  value={customSecret}
                  onChange={(e) => {
                    dirtyRef.current = true;
                    setIsDirty(true);
                    setCustomSecret(e.target.value);
                  }}
                  placeholder={
                    bridgeStatus?.hasSyncSecret
                      ? `Secret aktif (${bridgeStatus.syncSecretHint}) — isi hanya jika ingin mengganti manual`
                      : 'Minimal 16 karakter atau klik Buat / Putar Secret'
                  }
                  className="w-full rounded-lg border border-slate-800 bg-slate-950 py-2 pl-3 pr-9 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowSecret((v) => !v)}
                  aria-label={showSecret ? 'Sembunyikan Secret' : 'Tampilkan Secret'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                >
                  {showSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
              {isDirty && (
                <p className="mt-1 text-[11px] text-amber-300">
                  Ada perubahan belum disimpan — klik Simpan Konfigurasi untuk menerapkan.
                </p>
              )}
            </div>

            {generatedSecretOnce && (
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/25 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-emerald-300">
                    Sync Secret Baru (Tampil Sekali — Salin Sekarang)
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy('secret', generatedSecretOnce)}
                    className="inline-flex items-center gap-1 rounded border border-emerald-700/60 bg-slate-950 px-2 py-1 text-[11px] font-medium text-emerald-200 hover:bg-slate-900"
                  >
                    {copiedKey === 'secret' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copiedKey === 'secret' ? 'Disalin' : 'Salin'}
                  </button>
                </div>
                <p className="mt-1.5 break-all font-mono text-xs text-slate-100">{generatedSecretOnce}</p>
              </div>
            )}

            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 px-4 py-3">
              <div>
                <p className="text-sm font-medium text-slate-200">Auto-Sync AI Studio → Vercel</p>
                <p className="text-xs text-slate-400">
                  Otomatis kirim snapshot pembaruan ke Vercel setiap kali setting, produk, command, atau gambar diubah.
                </p>
              </div>
              <input
                type="checkbox"
                checked={autoSyncOnChange}
                onChange={(e) => {
                  dirtyRef.current = true;
                  setIsDirty(true);
                  setAutoSyncOnChange(e.target.checked);
                }}
                className="h-4 w-4 rounded border-slate-700 bg-slate-900 text-indigo-600 focus:ring-indigo-500"
              />
            </label>

            {feedback && (
              <p className={`text-xs font-medium ${feedback.type === 'ok' ? 'text-emerald-400' : 'text-rose-400'}`}>
                {feedback.text}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="submit"
                disabled={busyAction !== null}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                {busyAction === 'save' ? 'Menyimpan...' : 'Simpan Konfigurasi'}
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void runBridgeAction('test')}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm font-medium text-slate-200 hover:bg-slate-900 disabled:opacity-50"
              >
                <ArrowLeftRight className="h-4 w-4" />
                {busyAction === 'test' ? 'Menguji...' : 'Uji Koneksi'}
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void runBridgeAction('push')}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm font-medium text-slate-200 hover:bg-slate-900 disabled:opacity-50"
              >
                <ArrowUpFromLine className="h-4 w-4" />
                {busyAction === 'push' ? 'Mengirim...' : 'Push ke Vercel'}
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void runBridgeAction('pull')}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm font-medium text-slate-200 hover:bg-slate-900 disabled:opacity-50"
              >
                <ArrowDownToLine className="h-4 w-4" />
                {busyAction === 'pull' ? 'Menarik...' : 'Pull dari Vercel'}
              </button>
              <button
                type="button"
                disabled={busyAction !== null || !bridgeStatus?.hasDeployHook}
                onClick={() => void runBridgeAction('deploy')}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm font-medium text-slate-200 hover:bg-slate-900 disabled:opacity-40"
              >
                <Rocket className="h-4 w-4" />
                {busyAction === 'deploy' ? 'Memicu...' : 'Deploy Vercel'}
              </button>
            </div>
          </form>
        </section>

        <section className="space-y-6 lg:col-span-5">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-100">Status Sinkronisasi</h3>
              <button
                type="button"
                onClick={() => void onRefresh()}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-slate-200"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Segarkan
              </button>
            </div>

            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-center justify-between border-b border-slate-800/80 pb-2.5">
                <dt className="text-slate-400">Arah Terakhir</dt>
                <dd className="font-mono text-xs text-slate-200">
                  {bridgeStatus?.lastSyncDirection === 'push'
                    ? 'AI Studio → Vercel'
                    : bridgeStatus?.lastSyncDirection === 'pull'
                      ? 'Vercel → AI Studio'
                      : bridgeStatus?.lastSyncDirection === 'deploy'
                        ? 'Deploy Hook Vercel'
                        : bridgeStatus?.lastSyncDirection === 'test'
                          ? 'Uji Koneksi'
                          : 'Belum pernah'}
                </dd>
              </div>
              <div className="flex items-center justify-between border-b border-slate-800/80 pb-2.5">
                <dt className="text-slate-400">Hasil</dt>
                <dd
                  className={`font-medium ${
                    bridgeStatus?.lastSyncStatus === 'ok'
                      ? 'text-emerald-400'
                      : bridgeStatus?.lastSyncStatus === 'error'
                        ? 'text-rose-400'
                        : 'text-slate-400'
                  }`}
                >
                  {bridgeStatus?.lastSyncStatus === 'ok'
                    ? 'Berhasil'
                    : bridgeStatus?.lastSyncStatus === 'error'
                      ? 'Gagal'
                      : '-'}
                </dd>
              </div>
              <div className="flex items-center justify-between border-b border-slate-800/80 pb-2.5">
                <dt className="text-slate-400">Waktu</dt>
                <dd className="font-mono text-xs tabular-nums text-slate-300">
                  {bridgeStatus?.lastSyncAt
                    ? new Date(bridgeStatus.lastSyncAt).toLocaleString('id-ID')
                    : '-'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-400">Detail Terakhir</dt>
                <dd className="mt-1 text-xs text-slate-200">
                  {bridgeStatus?.lastSyncMessage || 'Belum ada aktivitas sinkronisasi.'}
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
            <h3 className="text-base font-semibold text-slate-100">Panduan Setup di Vercel</h3>
            <p className="mt-1 text-xs text-slate-400">
              Project ini sudah dilengkapi `vercel.json`, `/api/aistudio-sync`, dan proxy `/api/bot/*`. Tambahkan 2 Environment Variable berikut di Dashboard Project Vercel Anda:
            </p>

            <div className="mt-4 space-y-3">
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-indigo-300">AISTUDIO_URL</span>
                  <button
                    type="button"
                    onClick={() => void handleCopy('aistudio', aiStudioUrl)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-slate-200"
                  >
                    {copiedKey === 'aistudio' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copiedKey === 'aistudio' ? 'Disalin' : 'Salin URL'}
                  </button>
                </div>
                <p className="mt-1 break-all font-mono text-[11px] text-slate-300">{aiStudioUrl}</p>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <span className="font-mono text-xs font-semibold text-indigo-300">VERCEL_SYNC_SECRET</span>
                <p className="mt-1 text-[11px] text-slate-400">
                  Isi dengan nilai secret yang sama persis dari tombol <strong className="text-slate-200">Buat / Putar Secret</strong> di samping agar koneksi dua arah terautentikasi aman.
                </p>
              </div>

              <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
                <p className="text-[11px] leading-relaxed text-amber-200">
                  <strong>Catatan penting:</strong> Setelah mengisi kedua Environment Variable di Vercel, klik <strong>Redeploy</strong> agar perubahan aktif. Pastikan <code className="font-mono text-amber-100">AISTUDIO_URL</code> memakai URL backend publik (hasil Publish / hosting server tanpa halaman login/cookie-check), bukan URL preview privat <code className="font-mono text-amber-100">ais-dev</code> / <code className="font-mono text-amber-100">ais-pre</code>.
                </p>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
