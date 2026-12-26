import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  ArrowDownToLine,
  ArrowUpToLine,
  Bookmark,
  FolderOpen,
  ImagePlus,
  Megaphone,
  Pencil,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AnnouncementTemplate, BotStatusSnapshot, GuildChannelSummary } from '../types';

type BannerPosition = 'top' | 'bottom';
type MentionMode = 'none' | 'everyone' | 'here' | 'role';

interface AnnounceTabProps {
  status: BotStatusSnapshot;
  onRefresh: () => Promise<void>;
}

const MAX_BANNER_BYTES = 6 * 1024 * 1024;
const NO_CATEGORY_KEY = '__uncategorized__';

export function AnnounceTab({ status, onRefresh }: AnnounceTabProps) {
  const [guildId, setGuildId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [sendToCategory, setSendToCategory] = useState(false);
  const [channelId, setChannelId] = useState('');

  const [message, setMessage] = useState('');
  const [footerText, setFooterText] = useState('');
  const [asEmbed, setAsEmbed] = useState(true);
  const [embedColor, setEmbedColor] = useState('#4F46E5');

  const [bannerUrl, setBannerUrl] = useState('');
  const [bannerPosition, setBannerPosition] = useState<BannerPosition>('top');
  const [uploadingBanner, setUploadingBanner] = useState(false);

  const [mentionMode, setMentionMode] = useState<MentionMode>('none');
  const [mentionRoleId, setMentionRoleId] = useState('');

  const [templateName, setTemplateName] = useState('');
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [templates, setTemplates] = useState<AnnouncementTemplate[]>([]);
  const [savingTemplate, setSavingTemplate] = useState(false);

  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const formTopRef = useRef<HTMLDivElement | null>(null);

  const selectedGuild = useMemo(() => {
    if (guildId) {
      const match = status.guilds.find((g) => g.id === guildId);
      if (match) return match;
    }
    return (
      status.guilds.find((g) => g.id === status.primaryGuildId) ??
      status.guilds[0] ??
      null
    );
  }, [guildId, status.guilds, status.primaryGuildId]);

  const categories = useMemo(() => {
    if (!selectedGuild) return [];
    return selectedGuild.channels
      .filter((ch) => ch.type === 'category')
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  }, [selectedGuild]);

  const sendableChannels = useMemo(() => {
    if (!selectedGuild) return [];
    return selectedGuild.channels
      .filter((ch) => ch.type === 'text')
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  }, [selectedGuild]);

  const hasUncategorized = useMemo(
    () => sendableChannels.some((ch) => !ch.parentId),
    [sendableChannels]
  );

  const filteredChannels = useMemo(() => {
    if (!categoryId) return sendableChannels;
    if (categoryId === NO_CATEGORY_KEY) {
      return sendableChannels.filter((ch) => !ch.parentId);
    }
    return sendableChannels.filter((ch) => ch.parentId === categoryId);
  }, [categoryId, sendableChannels]);

  const groupedChannels = useMemo(() => {
    if (categoryId) return null;
    const groups: Array<{ id: string; name: string; channels: GuildChannelSummary[] }> = [];
    for (const cat of categories) {
      const children = sendableChannels.filter((ch) => ch.parentId === cat.id);
      if (children.length > 0) {
        groups.push({ id: cat.id, name: cat.name, channels: children });
      }
    }
    const uncategorized = sendableChannels.filter((ch) => !ch.parentId);
    if (uncategorized.length > 0) {
      groups.push({ id: NO_CATEGORY_KEY, name: 'Tanpa Kategori', channels: uncategorized });
    }
    return groups;
  }, [categories, categoryId, sendableChannels]);

  const mentionableRoles = useMemo(() => {
    if (!selectedGuild) return [];
    return selectedGuild.roles
      .filter((r) => r.name !== '@everyone' && !r.managed)
      .sort((a, b) => (b.position ?? 0) - (a.position ?? 0));
  }, [selectedGuild]);

  const effectiveChannelId = useMemo(() => {
    if (channelId && filteredChannels.some((ch) => ch.id === channelId)) {
      return channelId;
    }
    const announcementFirst = filteredChannels.find((ch) => ch.rawType === 'announcement');
    return announcementFirst?.id ?? filteredChannels[0]?.id ?? '';
  }, [channelId, filteredChannels]);

  const selectedCategoryObj = useMemo(
    () => (categoryId && categoryId !== NO_CATEGORY_KEY ? categories.find((c) => c.id === categoryId) ?? null : null),
    [categories, categoryId]
  );

  const selectedChannelObj = useMemo(
    () => filteredChannels.find((ch) => ch.id === effectiveChannelId) ?? null,
    [effectiveChannelId, filteredChannels]
  );

  const effectiveRoleId = useMemo(() => {
    if (mentionRoleId && mentionableRoles.some((r) => r.id === mentionRoleId)) {
      return mentionRoleId;
    }
    return mentionableRoles[0]?.id ?? '';
  }, [mentionRoleId, mentionableRoles]);

  const selectedRoleObj = useMemo(
    () => (mentionMode === 'role' ? mentionableRoles.find((r) => r.id === effectiveRoleId) ?? null : null),
    [effectiveRoleId, mentionMode, mentionableRoles]
  );

  const canSendToFolder = Boolean(selectedCategoryObj && filteredChannels.length > 0);
  const effectiveSendToCategory = sendToCategory && canSendToFolder;
  const folderTargetCount = Math.min(filteredChannels.length, 10);

  const trimmedBanner = bannerUrl.trim();
  const hasBanner = Boolean(trimmedBanner);
  const hasText = Boolean(message.trim());
  const canSubmit = Boolean(
    selectedGuild &&
      (hasText || hasBanner) &&
      (effectiveSendToCategory || effectiveChannelId) &&
      !uploadingBanner
  );

  const mentionPreviewLabel =
    mentionMode === 'everyone'
      ? '@everyone'
      : mentionMode === 'here'
        ? '@here'
        : mentionMode === 'role' && selectedRoleObj
          ? `@${selectedRoleObj.name}`
          : '';

  const fetchTemplates = useCallback(async (targetGuildId: string) => {
    if (!targetGuildId) {
      setTemplates([]);
      return;
    }
    try {
      const res = await fetch(
        `/api/bot/announcements/templates?guildId=${encodeURIComponent(targetGuildId)}`
      );
      if (!res.ok) return;
      const data = await res.json();
      setTemplates(Array.isArray(data.templates) ? data.templates : []);
    } catch {
      // Ignore transient poll errors
    }
  }, []);

  useEffect(() => {
    if (selectedGuild?.id) {
      void fetchTemplates(selectedGuild.id);
    } else {
      setTemplates([]);
    }
  }, [fetchTemplates, selectedGuild?.id]);

  function handleGuildChange(nextGuildId: string) {
    setGuildId(nextGuildId);
    setCategoryId('');
    setSendToCategory(false);
    setChannelId('');
    setMentionRoleId('');
    setEditingTemplateId(null);
    setTemplateName('');
    setFeedback(null);
  }

  function handleCategoryChange(nextCatId: string) {
    setCategoryId(nextCatId);
    setChannelId('');
    if (!nextCatId || nextCatId === NO_CATEGORY_KEY) {
      setSendToCategory(false);
    }
  }

  function handleCancelEditTemplate() {
    setEditingTemplateId(null);
    setTemplateName('');
  }

  function handleLoadTemplate(tpl: AnnouncementTemplate) {
    setEditingTemplateId(tpl.id);
    setTemplateName(tpl.name);
    setCategoryId(tpl.categoryId ?? '');
    setChannelId(tpl.channelId ?? '');
    setSendToCategory(Boolean(tpl.sendToCategory && tpl.categoryId));
    setMessage(tpl.message ?? '');
    setFooterText(tpl.footerText ?? '');
    setAsEmbed(tpl.asEmbed !== false);
    setEmbedColor(tpl.embedColor || '#4F46E5');
    setBannerUrl(tpl.bannerUrl ?? '');
    setBannerPosition(tpl.bannerPosition === 'bottom' ? 'bottom' : 'top');
    setMentionMode(tpl.mentionMode ?? 'none');
    setMentionRoleId(tpl.mentionRoleId ?? '');
    setFeedback({
      type: 'ok',
      text: `Template "${tpl.name}" dimuat. Silakan edit lalu klik Kirim Pengumuman atau Simpan Perubahan.`,
    });
    formTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function handleSaveTemplate(asNew = false) {
    if (!selectedGuild || (!hasText && !hasBanner)) {
      setFeedback({ type: 'err', text: 'Isi pesan atau unggah banner terlebih dahulu sebelum menyimpan.' });
      return;
    }
    setSavingTemplate(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/bot/announcements/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId: selectedGuild.id,
          id: !asNew && editingTemplateId ? editingTemplateId : undefined,
          name: templateName,
          categoryId: categoryId && categoryId !== NO_CATEGORY_KEY ? categoryId : '',
          channelId: effectiveSendToCategory ? '' : effectiveChannelId,
          sendToCategory: effectiveSendToCategory,
          message,
          footerText,
          asEmbed,
          embedColor,
          bannerUrl: trimmedBanner,
          bannerPosition,
          mentionMode,
          mentionRoleId: mentionMode === 'role' ? effectiveRoleId : '',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error ?? 'Gagal menyimpan pengumuman.' });
        return;
      }
      if (Array.isArray(data.templates)) {
        setTemplates(data.templates);
      }
      if (data.template) {
        setEditingTemplateId(data.template.id);
        setTemplateName(data.template.name);
        setFeedback({
          type: 'ok',
          text:
            !asNew && editingTemplateId
              ? `Perubahan pada "${data.template.name}" berhasil disimpan.`
              : `Pengumuman "${data.template.name}" disimpan. Lain kali tinggal klik Edit & Pakai.`,
        });
      }
    } catch {
      setFeedback({ type: 'err', text: 'Gagal menghubungi server untuk menyimpan.' });
    } finally {
      setSavingTemplate(false);
    }
  }

  async function handleDeleteTemplate(tpl: AnnouncementTemplate) {
    if (!selectedGuild) return;
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/bot/announcements/templates/${encodeURIComponent(tpl.id)}?guildId=${encodeURIComponent(selectedGuild.id)}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error ?? 'Gagal menghapus template.' });
        return;
      }
      setTemplates(Array.isArray(data.templates) ? data.templates : []);
      if (editingTemplateId === tpl.id) {
        setEditingTemplateId(null);
        setTemplateName('');
      }
      setFeedback({ type: 'ok', text: `Template "${tpl.name}" dihapus.` });
    } catch {
      setFeedback({ type: 'err', text: 'Gagal menghapus template dari server.' });
    }
  }

  async function handleBannerFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      setFeedback({ type: 'err', text: 'Format gambar harus PNG, JPG, WEBP, atau GIF.' });
      return;
    }
    if (file.size > MAX_BANNER_BYTES) {
      setFeedback({ type: 'err', text: 'Ukuran banner maksimal 6 MB.' });
      return;
    }
    setUploadingBanner(true);
    setFeedback(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/bot/upload-asset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId: selectedGuild?.id,
          field: 'announcementBannerUrl',
          fileName: file.name,
          dataUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        setFeedback({ type: 'err', text: data.error ?? 'Gagal mengunggah gambar banner.' });
        return;
      }
      setBannerUrl(data.url);
      setFeedback({ type: 'ok', text: `Banner "${file.name}" berhasil diunggah.` });
    } catch {
      setFeedback({ type: 'err', text: 'Gagal mengunggah gambar ke server.' });
    } finally {
      setUploadingBanner(false);
    }
  }

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit || !selectedGuild) return;
    setFeedback(null);
    setSending(true);
    try {
      const res = await fetch('/api/bot/announce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId: selectedGuild.id,
          channelId: effectiveSendToCategory ? undefined : effectiveChannelId,
          categoryId: effectiveSendToCategory ? categoryId : undefined,
          sendToCategory: effectiveSendToCategory,
          message,
          footerText,
          asEmbed,
          embedColor,
          bannerUrl: trimmedBanner || undefined,
          bannerPosition,
          mentionMode,
          mentionRoleId: mentionMode === 'role' ? effectiveRoleId : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error ?? 'Gagal mengirim pengumuman.' });
        return;
      }
      const targetSummary =
        Array.isArray(data.targetNames) && data.targetNames.length > 0
          ? data.targetNames.join(', ')
          : selectedChannelObj
            ? `#${selectedChannelObj.name}`
            : 'channel';
      const partialNote =
        Array.isArray(data.failedChannels) && data.failedChannels.length > 0
          ? ` (gagal: ${data.failedChannels.join(', ')})`
          : '';
      setFeedback({
        type: 'ok',
        text: `Pengumuman terkirim ke ${targetSummary} di ${data.guildName ?? selectedGuild.name}${partialNote}.`,
      });
      if (!editingTemplateId) {
        setMessage('');
      }
      await onRefresh();
    } catch {
      setFeedback({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setSending(false);
    }
  }

  const targetHeaderLabel = effectiveSendToCategory && selectedCategoryObj
    ? `${selectedCategoryObj.name} (${folderTargetCount} channel)`
    : selectedChannelObj
      ? `#${selectedChannelObj.name}`
      : 'Belum dipilih';

  const renderBannerPreview = () => {
    if (!hasBanner) return null;
    return (
      <div className="overflow-hidden rounded-md border border-slate-800 bg-slate-900">
        <img
          src={trimmedBanner}
          alt="Pratinjau banner pengumuman"
          className="max-h-60 w-full object-cover"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.display = 'none';
          }}
          onLoad={(e) => {
            (e.currentTarget as HTMLImageElement).style.display = 'block';
          }}
        />
      </div>
    );
  };

  return (
    <div ref={formTopRef} className="space-y-6">
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-7">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
              <Megaphone className="h-4 w-4 text-indigo-400" />
              Pengumuman Server &amp; Folder
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Pilih server yang bot masuki, tentukan channel atau folder kategori, lalu kirim tulisan saja, gambar saja, atau keduanya.
            </p>
          </div>
          {status.guilds.length > 0 && (
            <span className="shrink-0 whitespace-nowrap font-mono text-xs text-slate-400">
              {status.guilds.length} server terdeteksi
            </span>
          )}
        </div>

        {!status.connected || status.guilds.length === 0 ? (
          <div className="mt-6 rounded-lg border border-slate-800 bg-slate-950 p-6 text-sm text-slate-400">
            Bot belum terhubung ke server Discord mana pun. Pastikan{' '}
            <code className="text-indigo-300">DISCORD_BOT_TOKEN</code> sudah diatur dan undang bot ke server terlebih dahulu.
          </div>
        ) : (
          <form onSubmit={handleSend} className="mt-5 space-y-4">
            {/* Auto-detected Server & Folder/Category */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Server Discord (Otomatis)
                </label>
                <select
                  value={selectedGuild?.id ?? ''}
                  onChange={(e) => handleGuildChange(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                >
                  {status.guilds.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.memberCount} member)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                  <FolderOpen className="h-3.5 w-3.5 text-slate-400" />
                  Folder / Kategori
                </label>
                <select
                  value={categoryId}
                  onChange={(e) => handleCategoryChange(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="">Semua Folder / Kategori</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                  {hasUncategorized && (
                    <option value={NO_CATEGORY_KEY}>Tanpa Kategori</option>
                  )}
                </select>
              </div>
            </div>

            {/* Target Channel or Broadcast Whole Folder */}
            <div className="space-y-2.5">
              {canSendToFolder && (
                <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={effectiveSendToCategory}
                    onChange={(e) => setSendToCategory(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-indigo-600"
                  />
                  <span>
                    Kirim ke <strong className="text-slate-100">semua channel teks</strong> di folder{' '}
                    <strong className="text-indigo-300">{selectedCategoryObj?.name}</strong> (maks{' '}
                    {folderTargetCount} channel)
                  </span>
                </label>
              )}

              {!effectiveSendToCategory && (
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Channel Tujuan
                  </label>
                  <select
                    value={effectiveChannelId}
                    onChange={(e) => setChannelId(e.target.value)}
                    disabled={filteredChannels.length === 0}
                    className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
                  >
                    {filteredChannels.length === 0 ? (
                      <option value="">Tidak ada channel teks di folder ini</option>
                    ) : groupedChannels ? (
                      groupedChannels.map((group) => (
                        <optgroup key={group.id} label={group.name}>
                          {group.channels.map((ch) => (
                            <option key={ch.id} value={ch.id}>
                              #{ch.name}
                              {ch.rawType === 'announcement' ? ' [News]' : ''}
                            </option>
                          ))}
                        </optgroup>
                      ))
                    ) : (
                      filteredChannels.map((ch) => (
                        <option key={ch.id} value={ch.id}>
                          #{ch.name}
                          {ch.rawType === 'announcement' ? ' [News]' : ''}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}
            </div>

            {/* Banner Upload & Position */}
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <ImagePlus className="h-3.5 w-3.5 text-indigo-400" />
                  Gambar Banner (Opsional)
                </span>
                <span className="text-[11px] text-slate-500">
                  PNG · JPG · WEBP · GIF (maks 6 MB)
                </span>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  inputMode="url"
                  value={bannerUrl}
                  onChange={(e) => setBannerUrl(e.target.value)}
                  placeholder="Tempel link gambar HTTPS atau klik Upload..."
                  className="flex-1 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => void handleBannerFileChange(e)}
                />
                <button
                  type="button"
                  disabled={uploadingBanner}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-100 transition-colors hover:bg-slate-700 disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {uploadingBanner ? 'Mengunggah...' : 'Upload'}
                </button>
                {hasBanner && (
                  <button
                    type="button"
                    onClick={() => setBannerUrl('')}
                    title="Hapus banner (kirim tulisan saja)"
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300 transition-colors hover:bg-rose-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Hapus
                  </button>
                )}
              </div>

              {hasBanner && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-xs text-slate-400">Posisi Banner:</span>
                  <button
                    type="button"
                    onClick={() => setBannerPosition('top')}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      bannerPosition === 'top'
                        ? 'border-indigo-500 bg-indigo-600/20 text-indigo-200'
                        : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <ArrowUpToLine className="h-3.5 w-3.5" />
                    Atas (sebelum tulisan)
                  </button>
                  <button
                    type="button"
                    onClick={() => setBannerPosition('bottom')}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      bannerPosition === 'bottom'
                        ? 'border-indigo-500 bg-indigo-600/20 text-indigo-200'
                        : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <ArrowDownToLine className="h-3.5 w-3.5" />
                    Bawah (setelah tulisan)
                  </button>
                </div>
              )}
            </div>

            {/* Text field (optional if image is provided) */}
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Isi Pesan {hasBanner ? '(Opsional — boleh gambar saja)' : '(Wajib jika tanpa gambar)'}
              </label>
              <textarea
                rows={5}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                maxLength={1800}
                placeholder="Tulis pengumuman untuk member server..."
                className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
              />
              <div className="mt-1 text-right font-mono text-[11px] text-slate-500">
                {message.length}/1800
              </div>
            </div>

            {asEmbed && (
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Footer Embed (Opsional)
                </label>
                <input
                  type="text"
                  value={footerText}
                  onChange={(e) => setFooterText(e.target.value)}
                  maxLength={120}
                  placeholder={`${selectedGuild?.name ?? 'Linux Store'} • Pengumuman Resmi`}
                  className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            )}

            {/* Mention & Style Controls */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Mention / Ping
                </label>
                <select
                  value={mentionMode}
                  onChange={(e) => setMentionMode(e.target.value as MentionMode)}
                  className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="none">Tanpa Mention</option>
                  <option value="everyone">@everyone</option>
                  <option value="here">@here</option>
                  <option value="role" disabled={mentionableRoles.length === 0}>
                    Pilih Role Server
                  </option>
                </select>
              </div>

              {mentionMode === 'role' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Role Tujuan
                  </label>
                  <select
                    value={effectiveRoleId}
                    onChange={(e) => setMentionRoleId(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  >
                    {mentionableRoles.map((role) => (
                      <option key={role.id} value={role.id}>
                        @{role.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-300">
                <input
                  type="checkbox"
                  checked={asEmbed}
                  onChange={(e) => setAsEmbed(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-indigo-600"
                />
                Format Discord Embed
              </label>
              {asEmbed && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400">Warna</span>
                  <input
                    type="color"
                    value={embedColor}
                    onChange={(e) => setEmbedColor(e.target.value)}
                    className="h-7 w-9 cursor-pointer rounded border border-slate-700 bg-slate-950 p-0.5"
                  />
                </div>
              )}
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                  <Bookmark className="h-3.5 w-3.5 text-indigo-400" />
                  Nama Simpanan / Template (Opsional)
                </label>
                {editingTemplateId && (
                  <button
                    type="button"
                    onClick={handleCancelEditTemplate}
                    className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200"
                  >
                    <X className="h-3 w-3" />
                    Batal edit template
                  </button>
                )}
              </div>
              <input
                type="text"
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                maxLength={80}
                placeholder="Contoh: Grand Opening, Restock Robux, Promo Weekend"
                className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            {feedback && (
              <p
                className={`text-xs font-medium ${
                  feedback.type === 'ok' ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {feedback.text}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="submit"
                disabled={!canSubmit || sending}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                {sending
                  ? 'Mengirim...'
                  : effectiveSendToCategory
                    ? `Kirim ke ${folderTargetCount} Channel Folder`
                    : 'Kirim Pengumuman'}
              </button>

              <button
                type="button"
                disabled={savingTemplate || (!hasText && !hasBanner) || !selectedGuild}
                onClick={() => void handleSaveTemplate(false)}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-100 transition-colors hover:bg-slate-700 disabled:opacity-50"
              >
                <Bookmark className="h-4 w-4 text-indigo-300" />
                {savingTemplate
                  ? 'Menyimpan...'
                  : editingTemplateId
                    ? 'Simpan Perubahan'
                    : 'Simpan Pengumuman'}
              </button>

              {editingTemplateId && (
                <button
                  type="button"
                  disabled={savingTemplate || (!hasText && !hasBanner) || !selectedGuild}
                  onClick={() => void handleSaveTemplate(true)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-xs font-semibold text-slate-300 transition-colors hover:text-slate-100 disabled:opacity-50"
                >
                  Simpan Baru
                </button>
              )}
            </div>
          </form>
        )}
      </section>

      {/* Live Discord Preview */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-5">
        <h2 className="text-base font-semibold text-slate-100">
          Pratinjau Pesan Discord
        </h2>
        <p className="mt-1 text-sm text-slate-400">
          {selectedGuild ? `${selectedGuild.name} · ${targetHeaderLabel}` : 'Tampilan sebelum dikirim ke channel.'}
        </p>

        <div className="mt-5 rounded-lg border border-slate-800 bg-slate-950 p-4">
          <div className="flex items-center gap-2.5">
            {status.avatarUrl ? (
              <img
                src={status.avatarUrl}
                alt="Avatar bot"
                className="h-8 w-8 rounded-full object-cover"
              />
            ) : (
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
                {(status.botTag ?? 'LS').slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="text-sm font-semibold text-slate-100">
              {status.botTag ?? 'Linux Store Bot'}
            </div>
            <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
              APP
            </span>
          </div>

          {mentionPreviewLabel && (
            <div className="mt-2.5">
              <span className="inline-block rounded bg-indigo-500/20 px-1.5 py-0.5 text-xs font-medium text-indigo-300">
                {mentionPreviewLabel}
              </span>
            </div>
          )}

          {asEmbed ? (
            <div
              className="mt-3 overflow-hidden rounded-md border border-slate-800 bg-slate-900"
              style={{ boxShadow: `inset 3px 0 0 ${embedColor}` }}
            >
              {hasBanner && bannerPosition === 'top' && (
                <div className="p-3 pb-0">
                  {renderBannerPreview()}
                </div>
              )}

              {(hasText || !hasBanner) && (
                <div className="p-3.5">
                  {(message || !hasBanner) && (
                    <p className="whitespace-pre-wrap text-sm text-slate-300">
                      {message || 'Isi pengumuman Anda akan tampil di sini.'}
                    </p>
                  )}
                </div>
              )}

              {hasBanner && bannerPosition === 'bottom' && (
                <div className={hasText ? 'px-3 pb-3' : 'p-3'}>
                  {renderBannerPreview()}
                </div>
              )}

              {footerText && (
                <p className="mx-3.5 mb-3 border-t border-slate-800 pt-2 text-[11px] text-slate-500">
                  {footerText}
                </p>
              )}
            </div>
          ) : (
            <div className="mt-3 space-y-2.5">
              {hasBanner && bannerPosition === 'top' && renderBannerPreview()}
              {(hasText || !hasBanner) && (
                <p className="whitespace-pre-wrap text-sm text-slate-300">
                  {message || (!hasBanner ? 'Isi pengumuman Anda akan tampil di sini.' : '')}
                </p>
              )}
              {hasBanner && bannerPosition === 'bottom' && renderBannerPreview()}
            </div>
          )}
        </div>

        <div className="mt-4 text-xs text-slate-500">
          {hasBanner
            ? hasText
              ? bannerPosition === 'top'
                ? 'Mode: Banner di atas tulisan (sejajar penuh).'
                : 'Mode: Banner di bawah tulisan (sejajar penuh).'
              : 'Mode: Gambar banner saja (tanpa tulisan).'
            : 'Mode: Tulisan saja (tanpa gambar).'}
        </div>
      </section>
    </div>

    {/* Saved Announcements Library */}
    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
            <Bookmark className="h-4 w-4 text-indigo-400" />
            Pengumuman Tersimpan
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            {selectedGuild
              ? `Simpan draf untuk ${selectedGuild.name} agar lain kali tinggal klik Edit & Pakai lalu kirim.`
              : 'Pilih server untuk melihat pengumuman tersimpan.'}
          </p>
        </div>
        <span className="font-mono text-xs text-slate-400">
          {templates.length}/30 tersimpan
        </span>
      </div>

      {templates.length === 0 ? (
        <div className="mt-4 rounded-lg border border-dashed border-slate-800 bg-slate-950/60 p-6 text-center text-sm text-slate-400">
          Belum ada pengumuman tersimpan di server ini. Isi pengumuman di atas lalu klik{' '}
          <strong className="text-slate-200">Simpan Pengumuman</strong>.
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {templates.map((tpl) => {
            const targetCh = tpl.channelId
              ? selectedGuild?.channels.find((ch) => ch.id === tpl.channelId)
              : undefined;
            const targetCat = tpl.categoryId
              ? selectedGuild?.channels.find((ch) => ch.id === tpl.categoryId)
              : undefined;
            const isEditing = editingTemplateId === tpl.id;
            const targetText = tpl.sendToCategory && targetCat
              ? `Folder ${targetCat.name}`
              : targetCh
                ? `#${targetCh.name}`
                : 'Channel fleksibel';

            return (
              <article
                key={tpl.id}
                className={`flex flex-col justify-between overflow-hidden rounded-lg border bg-slate-950 transition-colors ${
                  isEditing ? 'border-indigo-500' : 'border-slate-800'
                }`}
              >
                <div>
                  {tpl.bannerUrl && (
                    <div className="h-24 w-full overflow-hidden border-b border-slate-800 bg-slate-900">
                      <img
                        src={tpl.bannerUrl}
                        alt={tpl.name}
                        className="h-full w-full object-cover"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                      />
                    </div>
                  )}
                  <div className="p-4">
                    <h3 className="truncate text-sm font-semibold text-slate-100">
                      {tpl.name}
                    </h3>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-400">
                      {tpl.message || 'Gambar banner saja (tanpa tulisan)'}
                    </p>
                    <p className="mt-2.5 text-[11px] text-slate-500">
                      {targetText} · {tpl.asEmbed ? 'Kartu' : 'Teks Biasa'}
                      {tpl.bannerUrl
                        ? ` · Banner ${tpl.bannerPosition === 'top' ? 'Atas' : 'Bawah'}`
                        : ''}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 border-t border-slate-800 bg-slate-900/50 px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => handleLoadTemplate(tpl)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-indigo-600/20 px-3 py-1.5 text-xs font-semibold text-indigo-200 transition-colors hover:bg-indigo-600/30"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit &amp; Pakai
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteTemplate(tpl)}
                    title="Hapus simpanan"
                    className="inline-flex items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 transition-colors hover:bg-rose-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
    </div>
  );
}
