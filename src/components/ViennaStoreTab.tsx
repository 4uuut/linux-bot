import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { Globe, ImagePlus, PackagePlus, Pencil, Plus, RefreshCw, RotateCcw, Save, Send, ShieldCheck, Ticket, Trash2, Wand2, X } from 'lucide-react';
import type { BotStatusSnapshot, GuildViennaData, ManualProduct } from '../types';
import { SharedCatalogSection } from './SharedCatalogSection';

interface ViennaStoreTabProps {
  status: BotStatusSnapshot;
  guildData: GuildViennaData | null;
  onRefresh: () => Promise<void>;
}

function formatRupiah(amount: number): string {
  return `Rp ${Math.max(0, Math.round(amount)).toLocaleString('id-ID')}`;
}

function formatCompactRupiah(amount: number): string {
  return `Rp${Math.max(0, Math.round(amount)).toLocaleString('id-ID')}`;
}

export function ViennaStoreTab({ status, guildData, onRefresh }: ViennaStoreTabProps) {
  const [sharedRefreshSignal, setSharedRefreshSignal] = useState(0);
  const [form, setForm] = useState({
    adminRoleId: '',
    orderChannelId: '',
    welcomeChannelId: '',
    inviterChannelId: '',
    verifyChannelId: '',
    verifyRoleId: '',
    resetRoleId: '',
    ticketPanelChannelId: '',
    purchaseLogChannelId: '',
    purchaseCategoryId: '',
    reportCategoryId: '',
    questionCategoryId: '',
    welcomeBackgroundUrl: '',
    verifyBannerUrl: '',
    ticketBannerUrl: '',
    qrisImageUrl: '',
    paymentLogImageUrl: '',
  });
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [productForm, setProductForm] = useState({
    name: '',
    code: '',
    price: '',
    channelId: '',
    sellerName: '',
    sellerQrisUrl: '',
    imageUrl: '',
    footer: 'Powered by Guard Sistem Linux Store • Support Server',
    description: '',
  });
  const [productBusy, setProductBusy] = useState(false);
  const [productFeedback, setProductFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [rowPublishChannels, setRowPublishChannels] = useState<Record<string, string>>({});
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [previewVersion, setPreviewVersion] = useState<number>(() => Date.now());

  const [selectedGuildId, setSelectedGuildId] = useState<string>(
    () => status.primaryGuildId || status.guilds[0]?.id || ''
  );
  const [activeGuildData, setActiveGuildData] = useState<GuildViennaData | null>(guildData);
  const [loadingGuildConfig, setLoadingGuildConfig] = useState(false);

  const [rolePanelChannelId, setRolePanelChannelId] = useState('');
  const [rolePanelTitle, setRolePanelTitle] = useState('Ambil Role Otomatis');
  const [rolePanelDescription, setRolePanelDescription] = useState(
    'Klik tombol di bawah untuk mengambil atau melepas role pilihanmu.'
  );
  const [rolePanelItems, setRolePanelItems] = useState<Array<{ roleId: string; label: string; emoji: string; removeRoleId: string }>>([
    { roleId: '', label: '', emoji: '', removeRoleId: '' },
  ]);
  const [rolePanelBusy, setRolePanelBusy] = useState(false);
  const [rolePanelFeedback, setRolePanelFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const DEFAULT_TICKET_TITLE = '୨୧ 𝐓𝐢𝐜𝐤𝐞𝐭 𝐂𝐞𝐧𝐭𝐞𝐫';
  const DEFAULT_TICKET_DESC =
    '**Silahkan pilih TOMBOL di bawah ini :**\n• 🛒 Buy : Untuk Mengajukan Pembelian\n• ❗ Report : Untuk mengajukan Laporan\n• ❓ Ask : Untuk mengajukan Pertanyaan';
  const DEFAULT_TICKET_FOOTER = '© Guard Sistem Linux Store — We Appreciate Your Support!';

  const [ticketPanelChannelId, setTicketPanelChannelId] = useState('');
  const [ticketPanelTitle, setTicketPanelTitle] = useState(DEFAULT_TICKET_TITLE);
  const [ticketPanelDesc, setTicketPanelDesc] = useState(DEFAULT_TICKET_DESC);
  const [ticketPanelFooter, setTicketPanelFooter] = useState(DEFAULT_TICKET_FOOTER);
  const [ticketPanelBannerUrl, setTicketPanelBannerUrl] = useState('');
  const [ticketPanelBusy, setTicketPanelBusy] = useState(false);
  const [ticketPanelUploading, setTicketPanelUploading] = useState(false);
  const [ticketPanelFeedback, setTicketPanelFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [isDirty, setIsDirty] = useState(false);

  const hydratedGuildRef = useRef<string>('');
  const dirtyRef = useRef(false);

  function buildFormFromGuildData(data: GuildViennaData) {
    return {
      adminRoleId: data.adminRoleId ?? '',
      orderChannelId: data.orderChannelId ?? '',
      welcomeChannelId: data.welcomeChannelId ?? '',
      inviterChannelId: data.inviterChannelId ?? '',
      verifyChannelId: data.verify.channelId ?? '',
      verifyRoleId: data.verify.verifyRoleId ?? '',
      resetRoleId: data.verify.resetRoleId ?? '',
      ticketPanelChannelId: data.ticket.panelChannelId ?? '',
      purchaseLogChannelId: data.ticket.purchaseLogChannelId ?? '',
      purchaseCategoryId: data.ticket.purchaseCategoryId ?? '',
      reportCategoryId: data.ticket.reportCategoryId ?? '',
      questionCategoryId: data.ticket.questionCategoryId ?? '',
      welcomeBackgroundUrl: data.welcomeBackgroundUrl ?? '',
      verifyBannerUrl: data.verifyBannerUrl ?? '',
      ticketBannerUrl: data.ticketBannerUrl ?? '',
      qrisImageUrl: data.qrisImageUrl ?? '',
      paymentLogImageUrl: data.paymentLogImageUrl ?? '',
    };
  }

  function applyHydratedGuildData(data: GuildViennaData, bumpPreview = true) {
    hydratedGuildRef.current = data.guildId;
    dirtyRef.current = false;
    setIsDirty(false);
    setActiveGuildData(data);
    setForm(buildFormFromGuildData(data));
    setProductForm((prev) => ({
      ...prev,
      channelId: data.orderChannelId || '',
    }));
    setRowPublishChannels({});
    setEditingProductId(null);
    setTicketPanelChannelId(data.ticket.panelChannelId ?? '');
    setTicketPanelTitle(data.ticket.panelTitle || DEFAULT_TICKET_TITLE);
    setTicketPanelDesc(data.ticket.panelDescription || DEFAULT_TICKET_DESC);
    setTicketPanelFooter(data.ticket.panelFooter ?? DEFAULT_TICKET_FOOTER);
    setTicketPanelBannerUrl(data.ticketBannerUrl ?? '');
    if (bumpPreview) {
      setPreviewVersion(Date.now());
    }
  }

  function updateFormField(key: keyof typeof form, value: string) {
    dirtyRef.current = true;
    setIsDirty(true);
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  useEffect(() => {
    if (!selectedGuildId && (status.primaryGuildId || status.guilds[0]?.id)) {
      setSelectedGuildId(status.primaryGuildId || status.guilds[0].id);
    } else if (
      selectedGuildId &&
      status.guilds.length > 0 &&
      !status.guilds.some((g) => g.id === selectedGuildId)
    ) {
      setSelectedGuildId(status.primaryGuildId || status.guilds[0].id);
    }
  }, [selectedGuildId, status.guilds, status.primaryGuildId]);

  useEffect(() => {
    if (!selectedGuildId) return;
    if (selectedGuildId === guildData?.guildId && guildData) {
      setActiveGuildData(guildData);
      if (hydratedGuildRef.current !== selectedGuildId) {
        applyHydratedGuildData(guildData, true);
      }
      return;
    }
    if (hydratedGuildRef.current === selectedGuildId) {
      let cancelled = false;
      fetch(`/api/bot/guild-config?guildId=${encodeURIComponent(selectedGuildId)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!cancelled && data?.guildData) {
            const fresh = data.guildData as GuildViennaData;
            setActiveGuildData((prev) =>
              prev && prev.guildId === fresh.guildId
                ? { ...prev, activeTickets: fresh.activeTickets, invoices: fresh.invoices, products: fresh.products }
                : fresh
            );
          }
        })
        .catch(() => undefined);
      return () => {
        cancelled = true;
      };
    }
    let cancelled = false;
    setLoadingGuildConfig(true);
    fetch(`/api/bot/guild-config?guildId=${encodeURIComponent(selectedGuildId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.guildData) {
          applyHydratedGuildData(data.guildData as GuildViennaData, true);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoadingGuildConfig(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedGuildId, guildData]);

  const primaryGuild =
    status.guilds.find((g) => g.id === selectedGuildId) ??
    status.guilds.find((g) => g.id === status.primaryGuildId) ??
    status.guilds[0] ??
    null;
  const textChannels = primaryGuild?.channels.filter((c) => c.type === 'text') ?? [];
  const categories = primaryGuild?.channels.filter((c) => c.type === 'category') ?? [];
  const roles = primaryGuild?.roles ?? [];

  function resolveSelectValue(value: string, allowedIds: Set<string>, hasList: boolean): string {
    if (!value) return '';
    if (!hasList) return value;
    return allowedIds.has(value) ? value : '';
  }

  const roleIdSet = new Set(roles.map((r) => r.id));
  const textChannelIdSet = new Set(textChannels.map((c) => c.id));
  const categoryIdSet = new Set(categories.map((c) => c.id));

  const groupedTextChannels = (() => {
    const groups = new Map<string, typeof textChannels>();
    for (const ch of textChannels) {
      const label = ch.parentName?.trim() || 'Tanpa Kategori';
      const arr = groups.get(label) ?? [];
      arr.push(ch);
      groups.set(label, arr);
    }
    return Array.from(groups.entries());
  })();

  function renderGroupedChannelOptions() {
    return groupedTextChannels.map(([groupName, chList]) => (
      <optgroup key={groupName} label={`📁 ${groupName}`}>
        {chList.map((ch) => (
          <option key={ch.id} value={ch.id}>
            #{ch.name}
          </option>
        ))}
      </optgroup>
    ));
  }

  function handleAutoDetectServerMappings() {
    if (!primaryGuild) return;
    const matchText = (patterns: RegExp[]) => {
      for (const rx of patterns) {
        const found = textChannels.find((c) => rx.test(c.name) || rx.test(c.parentName ?? ''));
        if (found) return found.id;
      }
      return '';
    };
    const matchTextNameOnly = (patterns: RegExp[]) => {
      for (const rx of patterns) {
        const found = textChannels.find((c) => rx.test(c.name));
        if (found) return found.id;
      }
      return '';
    };
    const matchCategory = (patterns: RegExp[]) => {
      for (const rx of patterns) {
        const found = categories.find((c) => rx.test(c.name));
        if (found) return found.id;
      }
      return '';
    };
    const matchRole = (patterns: RegExp[]) => {
      for (const rx of patterns) {
        const found = roles.find((r) => !r.managed && rx.test(r.name));
        if (found) return found.id;
      }
      return '';
    };

    const detected: Partial<typeof form> = {
      adminRoleId: matchRole([/admin|owner|founder|ceo|staff|mod/i]),
      verifyRoleId: matchRole([/verif|member|buyer|customer|citizen/i]),
      resetRoleId: matchRole([/unverif|reset|guest|pending|visitor/i]),
      verifyChannelId: matchText([/verif/i]),
      ticketPanelChannelId: matchTextNameOnly([/ticket|tiket|open[-_ ]?ticket|panel[-_ ]?ticket/i]),
      orderChannelId: matchTextNameOnly([/order|pricelist|catalog|katalog|store|shop|robux|produk/i]),
      purchaseLogChannelId: matchText([/purch|purches|puchas|payment[-_ ]?log|pay[-_ ]?log|buy[-_ ]?log|vouch|transaksi/i]),
      welcomeChannelId: matchText([/welcome|selamat[-_ ]?datang|lobby|greet/i]),
      inviterChannelId: matchText([/invite|inviter/i]),
      purchaseCategoryId: matchCategory([/ticket|tiket|order|buy|purch|purches|store|shop/i]),
      reportCategoryId: matchCategory([/report|lapor|ticket|tiket|support/i]),
      questionCategoryId: matchCategory([/ask|tanya|question|help|support|ticket|tiket/i]),
    };

    let matchedCount = 0;
    setForm((prev) => {
      const next = { ...prev };
      for (const [k, v] of Object.entries(detected) as Array<[keyof typeof form, string]>) {
        if (v) {
          next[k] = v;
          matchedCount += 1;
        }
      }
      return next;
    });
    if (detected.ticketPanelChannelId) {
      setTicketPanelChannelId(detected.ticketPanelChannelId);
    }
    dirtyRef.current = true;
    setIsDirty(true);
    setFeedback({
      type: matchedCount > 0 ? 'ok' : 'err',
      text:
        matchedCount > 0
          ? `Terdeteksi otomatis ${matchedCount} channel/kategori/role di ${primaryGuild.name}. Periksa lalu klik Simpan Pemetaan.`
          : `Belum ada nama channel/kategori/role yang cocok otomatis di ${primaryGuild.name}. Pilih manual dari dropdown.`,
    });
  }

  useEffect(() => {
    if (textChannels.length > 0 && !textChannels.some((c) => c.id === rolePanelChannelId)) {
      setRolePanelChannelId(textChannels[0].id);
    }
  }, [rolePanelChannelId, textChannels]);

  useEffect(() => {
    if (textChannels.length > 0 && !textChannels.some((c) => c.id === ticketPanelChannelId)) {
      setTicketPanelChannelId(textChannels[0].id);
    }
  }, [ticketPanelChannelId, textChannels]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSaving(true);
    const hasRoles = roles.length > 0;
    const hasChannels = textChannels.length > 0;
    const hasCategories = categories.length > 0;
    const cleanPayload = {
      ...form,
      guildId: primaryGuild?.id || selectedGuildId,
      adminRoleId: resolveSelectValue(form.adminRoleId, roleIdSet, hasRoles),
      verifyRoleId: resolveSelectValue(form.verifyRoleId, roleIdSet, hasRoles),
      resetRoleId: resolveSelectValue(form.resetRoleId, roleIdSet, hasRoles),
      orderChannelId: resolveSelectValue(form.orderChannelId, textChannelIdSet, hasChannels),
      welcomeChannelId: resolveSelectValue(form.welcomeChannelId, textChannelIdSet, hasChannels),
      inviterChannelId: resolveSelectValue(form.inviterChannelId, textChannelIdSet, hasChannels),
      verifyChannelId: resolveSelectValue(form.verifyChannelId, textChannelIdSet, hasChannels),
      ticketPanelChannelId: resolveSelectValue(form.ticketPanelChannelId, textChannelIdSet, hasChannels),
      purchaseLogChannelId: resolveSelectValue(form.purchaseLogChannelId, textChannelIdSet, hasChannels),
      purchaseCategoryId: resolveSelectValue(form.purchaseCategoryId, categoryIdSet, hasCategories),
      reportCategoryId: resolveSelectValue(form.reportCategoryId, categoryIdSet, hasCategories),
      questionCategoryId: resolveSelectValue(form.questionCategoryId, categoryIdSet, hasCategories),
    };
    try {
      const res = await fetch('/api/bot/vienna-config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cleanPayload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error ?? 'Gagal menyimpan konfigurasi.' });
        return;
      }
      if (data.guildData) {
        applyHydratedGuildData(data.guildData as GuildViennaData, true);
      } else {
        dirtyRef.current = false;
        setIsDirty(false);
        setPreviewVersion(Date.now());
      }
      setFeedback({
        type: 'ok',
        text: `Konfigurasi channel, role, dan aset gambar disimpan untuk ${primaryGuild?.name ?? 'server terpilih'}.`,
      });
      await onRefresh();
    } catch {
      setFeedback({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleSendRolePanel(e: FormEvent) {
    e.preventDefault();
    setRolePanelFeedback(null);
    const chosen = rolePanelItems.filter((item) => item.roleId);
    if (!rolePanelChannelId || chosen.length === 0) {
      setRolePanelFeedback({ type: 'err', text: 'Pilih channel tujuan dan minimal 1 role.' });
      return;
    }
    setRolePanelBusy(true);
    try {
      const res = await fetch('/api/bot/role-panel/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId: primaryGuild?.id || selectedGuildId,
          channelId: rolePanelChannelId,
          title: rolePanelTitle,
          description: rolePanelDescription,
          roles: chosen,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRolePanelFeedback({ type: 'err', text: data.error ?? 'Gagal mengirim panel role.' });
        return;
      }
      setRolePanelFeedback({
        type: 'ok',
        text: `Panel ambil role (${data.count} tombol) berhasil dikirim ke #${textChannels.find((c) => c.id === rolePanelChannelId)?.name ?? 'channel'}.`,
      });
      await onRefresh();
    } catch {
      setRolePanelFeedback({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setRolePanelBusy(false);
    }
  }

  async function handleTicketBannerUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      setTicketPanelFeedback({ type: 'err', text: 'Ukuran file banner maksimal 6 MB.' });
      return;
    }
    setTicketPanelUploading(true);
    setTicketPanelFeedback(null);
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
          guildId: primaryGuild?.id || selectedGuildId,
          field: 'ticketBannerUrl',
          fileName: file.name,
          dataUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTicketPanelFeedback({ type: 'err', text: data.error ?? 'Gagal mengunggah banner ticket.' });
        return;
      }
      setTicketPanelBannerUrl(data.url);
      setForm((prev) => ({ ...prev, ticketBannerUrl: data.url }));
      setTicketPanelFeedback({ type: 'ok', text: `Banner ticket berhasil diunggah (${file.name}).` });
    } catch {
      setTicketPanelFeedback({ type: 'err', text: 'Gagal mengunggah banner ticket.' });
    } finally {
      setTicketPanelUploading(false);
    }
  }

  async function handleSendTicketPanel(e: FormEvent) {
    e.preventDefault();
    setTicketPanelFeedback(null);
    if (!ticketPanelChannelId) {
      setTicketPanelFeedback({ type: 'err', text: 'Pilih channel tujuan panel ticket terlebih dahulu.' });
      return;
    }
    setTicketPanelBusy(true);
    try {
      const res = await fetch('/api/bot/ticket-panel/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId: primaryGuild?.id || selectedGuildId,
          channelId: ticketPanelChannelId,
          purchaseLogChannelId: resolveSelectValue(form.purchaseLogChannelId, textChannelIdSet, textChannels.length > 0),
          purchaseCategoryId: resolveSelectValue(form.purchaseCategoryId, categoryIdSet, categories.length > 0),
          reportCategoryId: resolveSelectValue(form.reportCategoryId, categoryIdSet, categories.length > 0),
          questionCategoryId: resolveSelectValue(form.questionCategoryId, categoryIdSet, categories.length > 0),
          title: ticketPanelTitle,
          description: ticketPanelDesc,
          footer: ticketPanelFooter,
          bannerUrl: ticketPanelBannerUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTicketPanelFeedback({ type: 'err', text: data.error ?? 'Gagal mengirim panel Ticket Center.' });
        return;
      }
      if (data.guildData) {
        setActiveGuildData(data.guildData as GuildViennaData);
        setForm((prev) => ({
          ...prev,
          ticketPanelChannelId: ticketPanelChannelId,
          ticketBannerUrl: ticketPanelBannerUrl,
        }));
      }
      const chName = textChannels.find((c) => c.id === ticketPanelChannelId)?.name ?? 'channel';
      setTicketPanelFeedback({
        type: 'ok',
        text: `Panel Ticket Center berhasil dikirim ke #${chName}!`,
      });
      await onRefresh();
    } catch {
      setTicketPanelFeedback({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setTicketPanelBusy(false);
    }
  }

  async function handleAssetFileChange(
    field:
      | 'welcomeBackgroundUrl'
      | 'verifyBannerUrl'
      | 'ticketBannerUrl'
      | 'qrisImageUrl'
      | 'paymentLogImageUrl'
      | 'productImageUrl'
      | 'sellerQrisUrl',
    e: ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const isProductField = field === 'productImageUrl' || field === 'sellerQrisUrl';

    if (file.size > 6 * 1024 * 1024) {
      const msg = 'Ukuran file gambar maksimal 6 MB.';
      if (isProductField) {
        setProductFeedback({ type: 'err', text: msg });
      } else {
        setFeedback({ type: 'err', text: msg });
      }
      return;
    }

    setUploadingField(field);
    if (isProductField) setProductFeedback(null);
    else setFeedback(null);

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
          guildId: primaryGuild?.id || selectedGuildId,
          field,
          fileName: file.name,
          dataUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const errText = data.error ?? 'Gagal mengunggah gambar.';
        if (isProductField) {
          setProductFeedback({ type: 'err', text: errText });
        } else {
          setFeedback({ type: 'err', text: errText });
        }
        return;
      }

      if (field === 'productImageUrl') {
        setProductForm((prev) => ({ ...prev, imageUrl: data.url }));
        setProductFeedback({ type: 'ok', text: `Gambar produk berhasil diunggah (${file.name}).` });
      } else if (field === 'sellerQrisUrl') {
        setProductForm((prev) => ({ ...prev, sellerQrisUrl: data.url }));
        setProductFeedback({ type: 'ok', text: `QRIS penanggung jawab berhasil diunggah (${file.name}). Jangan lupa klik Simpan/Perbarui.` });
      } else {
        setForm((prev) => ({ ...prev, [field]: data.url }));
        if (data.guildData) {
          setActiveGuildData((prev) => (prev ? { ...prev, [field]: data.url } : (data.guildData as GuildViennaData)));
        }
        setFeedback({
          type: 'ok',
          text: dirtyRef.current
            ? `Gambar berhasil diunggah (${file.name}). Jangan lupa klik Simpan Pemetaan untuk menyimpan pilihan role/channel.`
            : `Gambar berhasil diunggah & aktif permanen (${file.name}).`,
        });
        if (field === 'welcomeBackgroundUrl') {
          setPreviewVersion(Date.now());
        }
      }
      await onRefresh();
    } catch {
      const errText = 'Gagal mengunggah gambar ke server.';
      if (isProductField) {
        setProductFeedback({ type: 'err', text: errText });
      } else {
        setFeedback({ type: 'err', text: errText });
      }
    } finally {
      setUploadingField(null);
    }
  }

  async function handleResetWelcomeBackground() {
    setFeedback(null);
    setSaving(true);
    try {
      const res = await fetch('/api/bot/vienna-config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          guildId: primaryGuild?.id || selectedGuildId,
          welcomeBackgroundUrl: '',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error ?? 'Gagal mereset latar welcome.' });
        return;
      }
      if (data.guildData) {
        applyHydratedGuildData(data.guildData as GuildViennaData, true);
      } else {
        setForm((prev) => ({ ...prev, welcomeBackgroundUrl: '' }));
        setPreviewVersion(Date.now());
      }
      setFeedback({ type: 'ok', text: 'Latar welcome direset ke taman bunga bawaan bot.' });
      await onRefresh();
    } catch {
      setFeedback({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setSaving(false);
    }
  }

  function renderChannelField(label: string, key: keyof typeof form) {
    const selectedValue = resolveSelectValue(form[key], textChannelIdSet, textChannels.length > 0);
    return (
      <div>
        <label className="block text-xs font-medium text-slate-300">{label}</label>
        {textChannels.length > 0 ? (
          <select
            value={selectedValue}
            onChange={(e) => updateFormField(key, e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
          >
            <option value="">Belum dipilih</option>
            {renderGroupedChannelOptions()}
          </select>
        ) : (
          <input
            type="text"
            value={form[key]}
            onChange={(e) => updateFormField(key, e.target.value)}
            placeholder="Discord Channel ID (18–19 digit)"
            className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
          />
        )}
      </div>
    );
  }

  function renderCategoryField(label: string, key: keyof typeof form) {
    const selectedValue = resolveSelectValue(form[key], categoryIdSet, categories.length > 0);
    return (
      <div>
        <label className="block text-xs font-medium text-slate-300">{label}</label>
        {categories.length > 0 ? (
          <select
            value={selectedValue}
            onChange={(e) => updateFormField(key, e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
          >
            <option value="">Otomatis / Tanpa kategori</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                📁 {cat.name}
              </option>
            ))}
          </select>
        ) : (
          <input
            type="text"
            value={form[key]}
            onChange={(e) => updateFormField(key, e.target.value)}
            placeholder="Discord Category ID (18–19 digit)"
            className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
          />
        )}
      </div>
    );
  }

  function renderRoleField(label: string, key: keyof typeof form) {
    const selectedValue = resolveSelectValue(form[key], roleIdSet, roles.length > 0);
    return (
      <div>
        <label className="block text-xs font-medium text-slate-300">{label}</label>
        {roles.length > 0 ? (
          <select
            value={selectedValue}
            onChange={(e) => updateFormField(key, e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
          >
            <option value="">Belum dipilih</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                @{r.name}
              </option>
            ))}
          </select>
        ) : (
          <input
            type="text"
            value={form[key]}
            onChange={(e) => updateFormField(key, e.target.value)}
            placeholder="Discord Role ID (18–19 digit)"
            className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
          />
        )}
      </div>
    );
  }

  const isMatchingActiveGuild = Boolean(activeGuildData && activeGuildData.guildId === (primaryGuild?.id || selectedGuildId));
  const scopedGuildData = isMatchingActiveGuild
    ? activeGuildData
    : guildData?.guildId === (primaryGuild?.id || selectedGuildId)
      ? guildData
      : null;
  const activeTickets = scopedGuildData?.activeTickets ?? [];
  const orphanTicketsCount = activeTickets.filter((t) => t.inExpectedCategory === false).length;
  const products = scopedGuildData?.products ?? [];
  const invoices = scopedGuildData?.invoices ?? [];
  const [ticketActionBusy, setTicketActionBusy] = useState<string | null>(null);
  const [ticketActionMsg, setTicketActionMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  async function handleSyncTickets() {
    const targetGuildId = primaryGuild?.id || selectedGuildId;
    if (!targetGuildId) return;
    setTicketActionBusy('sync');
    setTicketActionMsg(null);
    try {
      const res = await fetch(`/api/bot/guild-config?guildId=${encodeURIComponent(targetGuildId)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyinkronkan tiket.');
      if (data.guildData) {
        const fresh = data.guildData as GuildViennaData;
        setActiveGuildData((prev) =>
          prev && prev.guildId === fresh.guildId
            ? { ...prev, activeTickets: fresh.activeTickets, invoices: fresh.invoices }
            : fresh
        );
        setTicketActionMsg({
          type: 'ok',
          text: `${fresh.activeTickets.length} tiket aktif ditemukan di Discord.`,
        });
      }
      await onRefresh();
    } catch (err) {
      setTicketActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyinkronkan tiket.',
      });
    } finally {
      setTicketActionBusy(null);
    }
  }

  async function handleCloseTicket(channelId: string, code: string) {
    const targetGuildId = primaryGuild?.id || selectedGuildId;
    if (!targetGuildId) return;
    setTicketActionBusy(channelId);
    setTicketActionMsg(null);
    try {
      const res = await fetch('/api/bot/tickets/close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guildId: targetGuildId, channelId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus tiket.');
      if (data.guildData) {
        setActiveGuildData(data.guildData as GuildViennaData);
      }
      setTicketActionMsg({ type: 'ok', text: `Tiket #${code} berhasil dihapus dari Discord.` });
      await onRefresh();
    } catch (err) {
      setTicketActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menghapus tiket.',
      });
    } finally {
      setTicketActionBusy(null);
    }
  }

  async function handleCleanupOrphanTickets() {
    const targetGuildId = primaryGuild?.id || selectedGuildId;
    if (!targetGuildId) return;
    setTicketActionBusy('cleanup');
    setTicketActionMsg(null);
    try {
      const res = await fetch('/api/bot/tickets/cleanup-orphans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guildId: targetGuildId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal membersihkan tiket di luar kategori.');
      if (data.guildData) {
        setActiveGuildData(data.guildData as GuildViennaData);
      }
      setTicketActionMsg({
        type: 'ok',
        text: `${data.removed ?? 0} tiket duplikat di luar kategori berhasil dihapus.`,
      });
      await onRefresh();
    } catch (err) {
      setTicketActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal membersihkan tiket di luar kategori.',
      });
    } finally {
      setTicketActionBusy(null);
    }
  }

  function resetProductForm() {
    setEditingProductId(null);
    const defaultOrderCh = resolveSelectValue(
      scopedGuildData?.orderChannelId ?? '',
      textChannelIdSet,
      textChannels.length > 0
    );
    setProductForm({
      name: '',
      code: '',
      price: '',
      channelId: defaultOrderCh || textChannels[0]?.id || '',
      sellerName: '',
      sellerQrisUrl: '',
      imageUrl: '',
      footer: 'Powered by Guard Sistem Linux Store • Support Server',
      description: '',
    });
  }

  function startEditProduct(p: ManualProduct) {
    setEditingProductId(p.id);
    setProductFeedback(null);
    const safeCh = resolveSelectValue(
      p.channelId || scopedGuildData?.orderChannelId || '',
      textChannelIdSet,
      textChannels.length > 0
    );
    setProductForm({
      name: p.name,
      code: p.code,
      price: String(p.price),
      channelId: safeCh,
      sellerName: p.sellerName ?? '',
      sellerQrisUrl: p.sellerQrisUrl ?? '',
      imageUrl: p.imageUrl ?? '',
      footer: p.footer || 'Powered by Guard Sistem Linux Store • Support Server',
      description: p.description,
    });
  }

  async function saveProduct(publishNow: boolean) {
    setProductFeedback(null);
    setProductBusy(true);
    const targetGuildId = primaryGuild?.id || selectedGuildId;
    const serverLabel = primaryGuild?.name ?? 'server terpilih';
    try {
      const endpoint = editingProductId ? `/api/bot/products/${editingProductId}` : '/api/bot/products';
      const method = editingProductId ? 'PUT' : 'POST';
      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...productForm,
          guildId: targetGuildId,
          price: Number(productForm.price.replace(/[^\d]/g, '') || 0),
          publishNow: !editingProductId && publishNow,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setProductFeedback({ type: 'err', text: data.error ?? 'Gagal menyimpan produk.' });
        return;
      }
      if (data.guildData && data.guildId === targetGuildId) {
        setActiveGuildData(data.guildData as GuildViennaData);
      }

      if (editingProductId && publishNow && data.product?.id) {
        const pubRes = await fetch(`/api/bot/products/${data.product.id}/publish`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ guildId: targetGuildId, channelId: productForm.channelId }),
        });
        const pubData = await pubRes.json();
        if (!pubRes.ok) {
          setProductFeedback({
            type: 'err',
            text: `Produk diperbarui di ${serverLabel}, tetapi gagal dikirim: ${pubData.error ?? 'Error tidak diketahui'}`,
          });
          await onRefresh();
          return;
        }
        if (pubData.guildData && pubData.guildId === targetGuildId) {
          setActiveGuildData(pubData.guildData as GuildViennaData);
        }
        setProductFeedback({ type: 'ok', text: `Produk diperbarui dan kartu berhasil dikirim ke ${serverLabel}!` });
      } else if (data.publishError) {
        setProductFeedback({ type: 'err', text: `Produk tersimpan di ${serverLabel}, tetapi belum terkirim: ${data.publishError}` });
      } else if (data.published) {
        setProductFeedback({ type: 'ok', text: `Produk "${data.product.name}" [${data.product.code}] berhasil disimpan dan dikirim ke ${serverLabel}!` });
      } else {
        setProductFeedback({ type: 'ok', text: `Produk "${data.product.name}" [${data.product.code}] berhasil disimpan ke katalog ${serverLabel}.` });
      }
      resetProductForm();
      setSharedRefreshSignal((n) => n + 1);
      await onRefresh();
    } catch {
      setProductFeedback({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setProductBusy(false);
    }
  }

  async function publishExistingProduct(product: ManualProduct) {
    const targetGuildId = primaryGuild?.id || selectedGuildId;
    const channelId = rowPublishChannels[product.id] ?? product.channelId;
    setProductFeedback(null);
    setProductBusy(true);
    try {
      const res = await fetch(`/api/bot/products/${product.id}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guildId: targetGuildId, channelId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setProductFeedback({ type: 'err', text: data.error ?? 'Gagal mengirim produk ke Discord.' });
        return;
      }
      if (data.guildData && data.guildId === targetGuildId) {
        setActiveGuildData(data.guildData as GuildViennaData);
      }
      setProductFeedback({ type: 'ok', text: `Kartu "${product.name}" berhasil dikirim ke ${primaryGuild?.name ?? 'server terpilih'}.` });
      await onRefresh();
    } catch {
      setProductFeedback({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setProductBusy(false);
    }
  }

  async function deleteProduct(product: ManualProduct) {
    const targetGuildId = primaryGuild?.id || selectedGuildId;
    setProductFeedback(null);
    setProductBusy(true);
    try {
      const res = await fetch(
        `/api/bot/products/${product.id}?guildId=${encodeURIComponent(targetGuildId)}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) {
        setProductFeedback({ type: 'err', text: data.error ?? 'Gagal menghapus produk.' });
        return;
      }
      if (data.guildData && data.guildId === targetGuildId) {
        setActiveGuildData(data.guildData as GuildViennaData);
      }
      if (editingProductId === product.id) resetProductForm();
      setProductFeedback({ type: 'ok', text: `Produk "${product.name}" dihapus dari katalog ${primaryGuild?.name ?? 'server terpilih'}.` });
      await onRefresh();
    } catch {
      setProductFeedback({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setProductBusy(false);
    }
  }

  async function saveProductToGlobal(product: ManualProduct) {
    const fromGuildId = primaryGuild?.id || selectedGuildId;
    setProductFeedback(null);
    setProductBusy(true);
    try {
      const res = await fetch('/api/bot/shared-products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromGuildId, productId: product.id }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setProductFeedback({ type: 'err', text: data.error ?? 'Gagal menyimpan ke Katalog Global.' });
        return;
      }
      setSharedRefreshSignal((n) => n + 1);
      setProductFeedback({ type: 'ok', text: `Produk "${product.name}" [${product.code}] tersimpan di Katalog Global — siap dikirim ke server mana saja!` });
    } catch {
      setProductFeedback({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setProductBusy(false);
    }
  }

  const previewPriceNum = Number(productForm.price.replace(/[^\d]/g, '') || 0);
  const previewBullets = (productForm.description || 'Semua fitur Advanced\nSetup ticket system dasar\nEmbed rules & informasi')
    .split(/\r?\n/)
    .map((line) => line.replace(/^(\*|-|•)\s*/, '').trim())
    .filter(Boolean);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Pemetaan Channel, Role &amp; Aset Server
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                Pilih server untuk mendeteksi otomatis channel, role (Admin/Verify/Reset), dan aset banner/QRIS milik server tersebut.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {status.guilds.length > 0 && (
                <select
                  aria-label="Pilih Server Discord"
                  value={primaryGuild?.id ?? selectedGuildId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    hydratedGuildRef.current = '';
                    dirtyRef.current = false;
                    setIsDirty(false);
                    setFeedback(null);
                    setSelectedGuildId(nextId);
                    setRolePanelItems([{ roleId: '', label: '', emoji: '', removeRoleId: '' }]);
                  }}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-100 focus:border-indigo-500 focus:outline-none"
                >
                  {status.guilds.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.id})
                    </option>
                  ))}
                </select>
              )}
              {primaryGuild && (
                <button
                  type="button"
                  onClick={handleAutoDetectServerMappings}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/50 bg-indigo-500/10 px-2.5 py-1.5 text-xs font-medium text-indigo-200 transition-colors hover:bg-indigo-500/20"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  Deteksi Otomatis
                </button>
              )}
              {activeGuildData && (
                <span className="font-mono text-[11px] text-slate-500">
                  App {activeGuildData.applicationId}
                </span>
              )}
            </div>
          </div>
          {loadingGuildConfig && (
            <p className="mt-2 text-xs text-indigo-300">Memuat konfigurasi server terpilih...</p>
          )}

          <form onSubmit={handleSave} className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {renderRoleField('Admin Role Bot', 'adminRoleId')}
              {renderRoleField('Verify & Member Role', 'verifyRoleId')}
              {renderRoleField('Reset Verify Role', 'resetRoleId')}
              {renderChannelField('Channel Verify Panel', 'verifyChannelId')}
              {renderChannelField('Channel Ticket Panel', 'ticketPanelChannelId')}
              {renderChannelField('Channel Tombol ORDER', 'orderChannelId')}
              {renderChannelField('Channel Purchase Log', 'purchaseLogChannelId')}
              {renderChannelField('Channel Welcome Banner', 'welcomeChannelId')}
              {renderChannelField('Channel Inviter Log', 'inviterChannelId')}
              {renderCategoryField('Category Tiket Buy / Purchase', 'purchaseCategoryId')}
              {renderCategoryField('Category Tiket Report', 'reportCategoryId')}
              {renderCategoryField('Category Tiket Ask / Question', 'questionCategoryId')}
            </div>

            <div className="border-t border-slate-800 pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-300">
                  Gambar Banner &amp; QRIS (Upload Langsung atau Link HTTPS / Google Drive Publik)
                </h3>
                <span className="text-[11px] text-slate-500">PNG · JPG · WEBP · GIF (maks 6 MB)</span>
              </div>
              {(
                [
                  ['Welcome Background URL', 'welcomeBackgroundUrl'],
                  ['Verify Banner URL', 'verifyBannerUrl'],
                  ['Ticket Banner URL', 'ticketBannerUrl'],
                  ['QRIS Image URL', 'qrisImageUrl'],
                  ['Payment Log Banner URL', 'paymentLogImageUrl'],
                ] as const
              ).map(([label, key]) => (
                <div key={key}>
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-medium text-slate-400">{label}</label>
                    <div className="flex items-center gap-2">
                      {key === 'welcomeBackgroundUrl' && form.welcomeBackgroundUrl && (
                        <button
                          type="button"
                          onClick={() => void handleResetWelcomeBackground()}
                          disabled={saving}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-slate-200 disabled:opacity-50"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Latar Bawaan
                        </button>
                      )}
                      <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition-colors hover:border-indigo-500 hover:text-white">
                        <ImagePlus className="h-3 w-3" />
                        {uploadingField === key ? 'Mengunggah...' : 'Upload Gambar'}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          className="hidden"
                          disabled={uploadingField !== null}
                          onChange={(e) => void handleAssetFileChange(key, e)}
                        />
                      </label>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={form[key]}
                    onChange={(e) => updateFormField(key, e.target.value)}
                    placeholder="Upload gambar atau tempel URL HTTPS / Google Drive publik..."
                    className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                  />
                  {key !== 'welcomeBackgroundUrl' && form[key] && (
                    <img
                      key={form[key]}
                      src={form[key]}
                      alt={label}
                      className="mt-2 max-h-24 rounded-md border border-slate-800 bg-slate-950/60 object-contain"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                    />
                  )}
                </div>
              ))}

              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-300">Pratinjau Live Welcome Banner</span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {primaryGuild?.name ?? 'Server'} · 735 × 250 px
                  </span>
                </div>
                <img
                  src={`/api/bot/welcome-preview?guildId=${encodeURIComponent(primaryGuild?.id || selectedGuildId)}&url=${encodeURIComponent(form.welcomeBackgroundUrl)}&v=${previewVersion}`}
                  alt="Pratinjau Welcome Banner"
                  className="w-full rounded-md border border-slate-800 object-cover"
                />
              </div>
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

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                {saving ? 'Menyimpan...' : 'Simpan Pemetaan'}
              </button>
              {isDirty && (
                <span className="text-xs font-medium text-amber-300">
                  Ada perubahan belum disimpan
                </span>
              )}
            </div>
          </form>
        </section>

        <div className="space-y-6 lg:col-span-5">
          <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-slate-100">Tiket Aktif</h2>
                <span className="font-mono text-xs tabular-nums text-slate-400">
                  {activeTickets.length} terbuka
                </span>
              </div>
              <div className="flex items-center gap-2">
                {orphanTicketsCount > 0 && (
                  <button
                    type="button"
                    disabled={ticketActionBusy !== null}
                    onClick={() => void handleCleanupOrphanTickets()}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
                  >
                    <Trash2 className="h-3 w-3" />
                    Hapus Luar Kategori ({orphanTicketsCount})
                  </button>
                )}
                <button
                  type="button"
                  disabled={ticketActionBusy !== null}
                  onClick={() => void handleSyncTickets()}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-slate-500 hover:text-white disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${ticketActionBusy === 'sync' ? 'animate-spin' : ''}`} />
                  Sinkron
                </button>
              </div>
            </div>
            <p className="mt-1 text-sm text-slate-400">
              Terdeteksi otomatis dari channel tiket di {primaryGuild?.name ?? 'server'}. Member dibatasi maksimal 1 tiket aktif.
            </p>
            {ticketActionMsg && (
              <p
                className={`mt-2 text-xs font-medium ${
                  ticketActionMsg.type === 'ok' ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {ticketActionMsg.text}
              </p>
            )}

            {activeTickets.length === 0 ? (
              <div className="mt-5 rounded-lg border border-slate-800 bg-slate-950 p-6 text-center text-sm text-slate-400">
                Belum ada tiket terbuka saat ini.
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-slate-800">
                {activeTickets.map((t) => {
                  const categoryName = t.parentId
                    ? categories.find((c) => c.id === t.parentId)?.name ?? null
                    : null;
                  const isOrphan = t.inExpectedCategory === false;
                  return (
                    <li key={t.channelId || t.code} className="flex items-center justify-between gap-3 py-3 text-sm">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium text-slate-200">
                            #{t.code} · {t.type.toUpperCase()}
                          </p>
                          {isOrphan ? (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                              Di luar kategori
                            </span>
                          ) : categoryName ? (
                            <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                              {categoryName}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-slate-400">
                          Pembuat: {t.username} · {new Date(t.createdAt).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={ticketActionBusy !== null}
                        onClick={() => void handleCloseTicket(t.channelId, t.code)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hapus
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Ticket className="h-4 w-4 text-indigo-400" />
                <h2 className="text-base font-semibold text-slate-100">Panel Ticket Center</h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTicketPanelTitle(DEFAULT_TICKET_TITLE);
                  setTicketPanelDesc(DEFAULT_TICKET_DESC);
                  setTicketPanelFooter(DEFAULT_TICKET_FOOTER);
                }}
                className="text-[11px] font-medium text-indigo-300 hover:text-indigo-200"
              >
                Gunakan Preset
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Buat &amp; kirim kartu Ticket Center dengan tombol <strong>Buy</strong>, <strong>Report</strong>, dan <strong>Ask</strong> ke channel pilihan di <strong>{primaryGuild?.name ?? 'server terpilih'}</strong>.
            </p>

            <form onSubmit={handleSendTicketPanel} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300">Channel Tujuan Panel Ticket</label>
                <select
                  value={ticketPanelChannelId}
                  onChange={(e) => setTicketPanelChannelId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="">Pilih channel...</option>
                  {renderGroupedChannelOptions()}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-400">Channel Purchase Log</label>
                  <select
                    value={resolveSelectValue(form.purchaseLogChannelId, textChannelIdSet, textChannels.length > 0)}
                    onChange={(e) => updateFormField('purchaseLogChannelId', e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="">Belum dipilih</option>
                    {renderGroupedChannelOptions()}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400">Category Tiket Buy</label>
                  <select
                    value={resolveSelectValue(form.purchaseCategoryId, categoryIdSet, categories.length > 0)}
                    onChange={(e) => updateFormField('purchaseCategoryId', e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="">Otomatis</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        📁 {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400">Category Tiket Report</label>
                  <select
                    value={resolveSelectValue(form.reportCategoryId, categoryIdSet, categories.length > 0)}
                    onChange={(e) => updateFormField('reportCategoryId', e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="">Otomatis</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        📁 {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400">Category Tiket Ask</label>
                  <select
                    value={resolveSelectValue(form.questionCategoryId, categoryIdSet, categories.length > 0)}
                    onChange={(e) => updateFormField('questionCategoryId', e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="">Otomatis</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        📁 {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-slate-300">Banner Ticket (GIF / Gambar)</label>
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 text-[11px] font-medium text-slate-200 hover:border-indigo-500">
                    <ImagePlus className="h-3 w-3" />
                    {ticketPanelUploading ? 'Mengunggah...' : 'Upload'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      disabled={ticketPanelUploading}
                      onChange={(e) => void handleTicketBannerUpload(e)}
                    />
                  </label>
                </div>
                <input
                  type="text"
                  value={ticketPanelBannerUrl}
                  onChange={(e) => setTicketPanelBannerUrl(e.target.value)}
                  placeholder="Upload GIF/gambar atau tempel link HTTPS..."
                  className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 font-mono text-[11px] text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">Judul Panel</label>
                <input
                  type="text"
                  maxLength={120}
                  value={ticketPanelTitle}
                  onChange={(e) => setTicketPanelTitle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">Isi / Deskripsi</label>
                <textarea
                  rows={4}
                  maxLength={2000}
                  value={ticketPanelDesc}
                  onChange={(e) => setTicketPanelDesc(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">Footer (Opsional)</label>
                <input
                  type="text"
                  maxLength={200}
                  value={ticketPanelFooter}
                  onChange={(e) => setTicketPanelFooter(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="rounded-lg border border-slate-700/80 bg-[#2b2d31] p-3">
                <p className="mb-2 text-[10px] font-medium uppercase tracking-wide text-slate-400">
                  Pratinjau Kartu Discord
                </p>
                {ticketPanelBannerUrl && (
                  <img
                    key={ticketPanelBannerUrl}
                    src={ticketPanelBannerUrl}
                    alt="Pratinjau Banner Ticket"
                    className="mb-2.5 max-h-32 w-full rounded-md bg-slate-950/50 object-cover"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                )}
                <p className="text-sm font-bold text-white">{ticketPanelTitle || DEFAULT_TICKET_TITLE}</p>
                <div className="my-2 border-t border-white/10" />
                <div className="space-y-0.5 text-xs text-slate-200 whitespace-pre-line">
                  {(ticketPanelDesc || DEFAULT_TICKET_DESC).replace(/\*\*/g, '')}
                </div>
                <div className="my-2 border-t border-white/10" />
                <div className="flex flex-wrap gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded bg-[#4e5058] px-3 py-1.5 text-xs font-medium text-white">
                    🛒 Buy
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded bg-[#4e5058] px-3 py-1.5 text-xs font-medium text-white">
                    ❗ Report
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded bg-[#4e5058] px-3 py-1.5 text-xs font-medium text-white">
                    ❔ Ask
                  </span>
                </div>
                {ticketPanelFooter && (
                  <p className="mt-2 text-[10px] text-slate-400">{ticketPanelFooter}</p>
                )}
              </div>

              {ticketPanelFeedback && (
                <p
                  className={`text-xs font-medium ${
                    ticketPanelFeedback.type === 'ok' ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {ticketPanelFeedback.text}
                </p>
              )}

              <button
                type="submit"
                disabled={ticketPanelBusy || textChannels.length === 0}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {ticketPanelBusy ? 'Mengirim Panel...' : 'Kirim Panel Ticket Center'}
              </button>
            </form>
          </section>

          <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-indigo-400" />
              <h2 className="text-base font-semibold text-slate-100">Panel Ambil Role (Tombol)</h2>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Kirim pesan dengan tombol interaktif ke channel di <strong>{primaryGuild?.name ?? 'server terpilih'}</strong> agar member bisa ambil atau lepas role secara otomatis.
            </p>

            <form onSubmit={handleSendRolePanel} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300">Channel Tujuan Panel</label>
                <select
                  value={rolePanelChannelId}
                  onChange={(e) => setRolePanelChannelId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="">Pilih channel...</option>
                  {renderGroupedChannelOptions()}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">Judul Panel</label>
                <input
                  type="text"
                  maxLength={120}
                  value={rolePanelTitle}
                  onChange={(e) => setRolePanelTitle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">Deskripsi</label>
                <textarea
                  rows={2}
                  maxLength={1500}
                  value={rolePanelDescription}
                  onChange={(e) => setRolePanelDescription(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-300">Daftar Tombol Role</label>
                  <button
                    type="button"
                    onClick={() =>
                      setRolePanelItems((prev) =>
                        prev.length >= 10 ? prev : [...prev, { roleId: '', label: '', emoji: '', removeRoleId: '' }]
                      )
                    }
                    disabled={rolePanelItems.length >= 10}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-300 hover:text-indigo-200 disabled:opacity-40"
                  >
                    <Plus className="h-3 w-3" />
                    Tambah Role
                  </button>
                </div>

                {rolePanelItems.map((item, idx) => (
                  <div key={idx} className="space-y-1.5 rounded-lg border border-slate-800/80 bg-slate-950/50 p-2">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        maxLength={8}
                        value={item.emoji}
                        onChange={(e) =>
                          setRolePanelItems((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, emoji: e.target.value } : row))
                          )
                        }
                        placeholder="🎉"
                        className="w-11 rounded-lg border border-slate-800 bg-slate-950 px-2 py-1.5 text-center text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                      />
                      <select
                        value={item.roleId}
                        onChange={(e) => {
                          const rId = e.target.value;
                          const roleObj = roles.find((r) => r.id === rId);
                          const savedRemove = scopedGuildData?.rolePanelRemoveMap?.[rId] ?? '';
                          setRolePanelItems((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, roleId: rId, label: row.label || roleObj?.name || '', removeRoleId: row.removeRoleId || savedRemove }
                                : row
                            )
                          );
                        }}
                        className="min-w-0 flex-1 rounded-lg border border-slate-800 bg-slate-950 px-2 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                      >
                        <option value="">Pilih role...</option>
                        {roles.map((r) => (
                          <option key={r.id} value={r.id}>
                            @{r.name}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        maxLength={40}
                        value={item.label}
                        onChange={(e) =>
                          setRolePanelItems((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, label: e.target.value } : row))
                          )
                        }
                        placeholder="Label"
                        className="w-24 rounded-lg border border-slate-800 bg-slate-950 px-2 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                      />
                      {rolePanelItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setRolePanelItems((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="rounded-md p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-2 pl-1">
                      <span className="shrink-0 text-[11px] text-slate-400">Cabut otomatis:</span>
                      <select
                        value={item.removeRoleId}
                        onChange={(e) =>
                          setRolePanelItems((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, removeRoleId: e.target.value } : row))
                          )
                        }
                        className="min-w-0 flex-1 rounded-md border border-slate-800 bg-slate-950 px-2 py-1 text-[11px] text-slate-200 focus:border-indigo-500 focus:outline-none"
                      >
                        <option value="">Tidak ada role yang dicabut</option>
                        {roles
                          .filter((r) => r.id !== item.roleId)
                          .map((r) => (
                            <option key={r.id} value={r.id}>
                              @{r.name}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>
                ))}
              </div>

              {rolePanelFeedback && (
                <p
                  className={`text-xs font-medium ${
                    rolePanelFeedback.type === 'ok' ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {rolePanelFeedback.text}
                </p>
              )}

              <button
                type="submit"
                disabled={rolePanelBusy || textChannels.length === 0}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {rolePanelBusy ? 'Mengirim Panel...' : 'Kirim Panel Role ke Discord'}
              </button>
            </form>
          </section>
        </div>
      </div>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Tambah &amp; Terbitkan Produk Manual
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Buat katalog produk manual khusus untuk <strong>{primaryGuild?.name ?? 'server terpilih'}</strong>, pilih channel Discord tujuan, lalu tombol Buy otomatis membuat format pembelian, invoice QRIS, dan mengirim QRIS saat diminta.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {status.guilds.length > 0 && (
              <select
                aria-label="Pilih Server Katalog Produk"
                value={primaryGuild?.id ?? selectedGuildId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  hydratedGuildRef.current = '';
                  dirtyRef.current = false;
                  setIsDirty(false);
                  setFeedback(null);
                  setProductFeedback(null);
                  setSelectedGuildId(nextId);
                  setRolePanelItems([{ roleId: '', label: '', emoji: '', removeRoleId: '' }]);
                }}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-100 focus:border-indigo-500 focus:outline-none"
              >
                {status.guilds.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            )}
            <span className="font-mono text-xs tabular-nums text-slate-400">
              {products.length} produk
            </span>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-300">Nama Produk</label>
                <input
                  type="text"
                  value={productForm.name}
                  onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                  placeholder="Contoh: Completed Pack"
                  className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">Kode Produk (Opsional)</label>
                <input
                  type="text"
                  value={productForm.code}
                  onChange={(e) => setProductForm({ ...productForm, code: e.target.value.toUpperCase() })}
                  placeholder="Contoh: COMP-01 (otomatis jika kosong)"
                  className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs uppercase text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">Harga (Rp)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={productForm.price}
                  onChange={(e) => setProductForm({ ...productForm, price: e.target.value.replace(/[^\d]/g, '') })}
                  placeholder="Contoh: 15000"
                  className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">Channel Discord Tujuan</label>
                {textChannels.length > 0 ? (
                  <select
                    value={productForm.channelId}
                    onChange={(e) => setProductForm({ ...productForm, channelId: e.target.value })}
                    className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="">Pilih channel untuk kartu produk...</option>
                    {renderGroupedChannelOptions()}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={productForm.channelId}
                    onChange={(e) => setProductForm({ ...productForm, channelId: e.target.value })}
                    placeholder="Discord Channel ID (18–19 digit)"
                    className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                  />
                )}
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-300">
                  Penanggung Jawab / Penjual Produk (Username / Nama Penjual)
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={productForm.sellerName}
                  onChange={(e) => setProductForm({ ...productForm, sellerName: e.target.value })}
                  placeholder="Contoh: @username_penjual, nama tampilan, atau Discord User ID"
                  className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Saat pembeli membuka tiket produk ini, hanya pembeli dan penanggung jawab tersebut yang bisa membalas di tiket.
                </p>
              </div>
              <div className="sm:col-span-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-slate-200">
                    QRIS Penanggung Jawab (Khusus Pembayaran Produk Ini)
                  </label>
                  <div className="flex items-center gap-3">
                    {productForm.sellerQrisUrl.trim() && (
                      <button
                        type="button"
                        onClick={() => setProductForm((prev) => ({ ...prev, sellerQrisUrl: '' }))}
                        className="text-[11px] font-medium text-rose-400 hover:text-rose-300"
                      >
                        Hapus QRIS
                      </button>
                    )}
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-indigo-600/90 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-indigo-500">
                      <ImagePlus className="h-3.5 w-3.5" />
                      {uploadingField === 'sellerQrisUrl' ? 'Mengunggah...' : 'Upload QRIS'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        disabled={uploadingField !== null}
                        onChange={(e) => void handleAssetFileChange('sellerQrisUrl', e)}
                      />
                    </label>
                  </div>
                </div>
                <div className="mt-2 flex items-center gap-3">
                  {productForm.sellerQrisUrl.trim() && (
                    <img
                      src={productForm.sellerQrisUrl.trim()}
                      alt="Preview QRIS penanggung jawab"
                      className="h-14 w-14 shrink-0 rounded-md border border-slate-700 bg-white object-contain p-0.5"
                    />
                  )}
                  <input
                    type="text"
                    value={productForm.sellerQrisUrl}
                    onChange={(e) => setProductForm({ ...productForm, sellerQrisUrl: e.target.value })}
                    placeholder="Upload gambar QRIS penjual atau tempel link HTTPS / Google Drive publik"
                    className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">
                  Saat pembeli menekan <span className="font-medium text-slate-300">Kirim QRIS</span> atau mengetik <span className="font-medium text-slate-300">qris</span> di tiket produk ini, bot mengirim QRIS milik penanggung jawab ini — bukan QRIS umum server Discord.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-slate-300">Banner Gambar (Opsional)</label>
                  <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-indigo-300 hover:text-indigo-200">
                    <ImagePlus className="h-3 w-3" />
                    {uploadingField === 'productImageUrl' ? 'Mengunggah...' : 'Upload'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      disabled={uploadingField !== null}
                      onChange={(e) => void handleAssetFileChange('productImageUrl', e)}
                    />
                  </label>
                </div>
                <input
                  type="text"
                  value={productForm.imageUrl}
                  onChange={(e) => setProductForm({ ...productForm, imageUrl: e.target.value })}
                  placeholder="Upload gambar atau https://... / Pinterest"
                  className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">Footer Kartu</label>
                <input
                  type="text"
                  value={productForm.footer}
                  onChange={(e) => setProductForm({ ...productForm, footer: e.target.value })}
                  placeholder="Powered by Guard Sistem Linux Store • Support Server"
                  className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">
                Daftar Fitur / Deskripsi Produk (satu poin per baris)
              </label>
              <textarea
                rows={4}
                value={productForm.description}
                onChange={(e) => setProductForm({ ...productForm, description: e.target.value })}
                placeholder={'Semua fitur Advanced\nSetup ticket system dasar\nEmbed rules & informasi\nCustom role dan permission'}
                className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            {productFeedback && (
              <p className={`text-xs font-medium ${productFeedback.type === 'ok' ? 'text-emerald-400' : 'text-rose-400'}`}>
                {productFeedback.text}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={productBusy}
                onClick={() => void saveProduct(true)}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                {editingProductId ? 'Perbarui & Kirim ke Channel' : 'Simpan & Kirim ke Channel'}
              </button>
              <button
                type="button"
                disabled={productBusy}
                onClick={() => void saveProduct(false)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-4 py-2 text-sm font-medium text-slate-200 transition-colors hover:border-slate-600 hover:bg-slate-900 disabled:opacity-50"
              >
                <PackagePlus className="h-4 w-4" />
                {editingProductId ? 'Simpan Perubahan' : 'Simpan ke Katalog'}
              </button>
              {editingProductId && (
                <button
                  type="button"
                  onClick={resetProductForm}
                  className="text-xs font-medium text-slate-400 underline-offset-4 hover:text-slate-200 hover:underline"
                >
                  Batal edit
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-5">
            <p className="mb-2 text-xs font-medium text-slate-400">Pratinjau Kartu Discord</p>
            <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#2b2d31] p-4 text-slate-100 shadow-sm">
              {productForm.imageUrl.trim() ? (
                <img
                  src={productForm.imageUrl.trim()}
                  alt="Preview banner produk"
                  className="mb-3 h-28 w-full rounded-lg object-cover"
                />
              ) : (
                <div className="mb-3 h-20 w-full rounded-lg bg-gradient-to-r from-rose-950 via-red-900/70 to-slate-900" />
              )}
              <h3 className="text-lg font-bold tracking-tight text-white">
                {productForm.name.trim() || 'Completed Pack'}
              </h3>
              <p className="mt-1 font-mono text-xs text-slate-300">
                <span className="rounded bg-slate-900/90 px-1.5 py-0.5 text-slate-200">
                  {formatCompactRupiah(previewPriceNum || 15000)}
                </span>
                <span className="mx-2 text-slate-500">·</span>
                <span className="text-indigo-300">
                  Kode {productForm.code.trim() || 'PRD-XXXX'}
                </span>
              </p>
              {productForm.sellerName.trim() && (
                <p className="mt-1 text-xs text-slate-300">
                  Penanggung Jawab:{' '}
                  <span className="font-semibold text-indigo-300">{productForm.sellerName.trim()}</span>
                </p>
              )}
              <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-200">
                {previewBullets.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              <div className="mt-4 border-t border-slate-700/70 pt-3">
                <span className="inline-flex items-center gap-1.5 rounded bg-[#4e5058] px-3.5 py-1.5 text-xs font-semibold text-white">
                  🛒 Buy
                </span>
              </div>
              <div className="mt-3 border-t border-slate-700/70 pt-2 text-[11px] text-slate-400">
                {productForm.footer.trim() || 'Powered by Guard Sistem Linux Store • Support Server'}
              </div>
            </div>
          </div>
        </div>

        {products.length > 0 && (
          <div className="mt-6 overflow-x-auto border-t border-slate-800 pt-5">
            <h3 className="mb-3 text-sm font-semibold text-slate-200">
              Daftar Produk Tersimpan · {primaryGuild?.name ?? 'Server Terpilih'}
            </h3>
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Kode</th>
                  <th className="py-2.5 pr-4 font-medium">Nama Produk</th>
                  <th className="py-2.5 pr-4 font-medium">Penjual / PJ</th>
                  <th className="py-2.5 pr-4 font-medium">Harga</th>
                  <th className="py-2.5 pr-4 font-medium">Channel Tujuan</th>
                  <th className="py-2.5 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {products.map((prod) => {
                  const selectedCh = resolveSelectValue(
                    rowPublishChannels[prod.id] ?? prod.channelId,
                    textChannelIdSet,
                    textChannels.length > 0
                  );
                  return (
                    <tr key={prod.id} className="hover:bg-slate-800/25">
                      <td className="py-3 pr-4 font-mono text-xs font-semibold text-indigo-300">
                        {prod.code}
                      </td>
                      <td className="py-3 pr-4 font-medium text-slate-100">{prod.name}</td>
                      <td className="py-3 pr-4 text-xs">
                        <div className="flex flex-col gap-0.5">
                          {prod.sellerName ? (
                            <>
                              <span className="font-medium text-slate-200">{prod.sellerName}</span>
                              <span className={prod.sellerUserId ? 'text-[10px] text-emerald-400' : 'text-[10px] text-amber-400'}>
                                {prod.sellerUserId ? 'Terhubung' : 'Belum cocok member'}
                              </span>
                            </>
                          ) : (
                            <span className="text-slate-500">Semua admin</span>
                          )}
                          <span className={prod.sellerQrisUrl ? 'text-[10px] text-indigo-300' : 'text-[10px] text-amber-400'}>
                            {prod.sellerQrisUrl ? 'QRIS PJ terpasang' : 'Belum ada QRIS PJ'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 pr-4 font-mono tabular-nums text-slate-200">
                        {formatRupiah(prod.price)}
                      </td>
                      <td className="py-3 pr-4">
                        {textChannels.length > 0 ? (
                          <select
                            value={selectedCh}
                            onChange={(e) =>
                              setRowPublishChannels((prev) => ({ ...prev, [prod.id]: e.target.value }))
                            }
                            className="rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
                          >
                            <option value="">Pilih channel...</option>
                            {renderGroupedChannelOptions()}
                          </select>
                        ) : (
                          <span className="font-mono text-xs text-slate-400">
                            {prod.channelId || '-'}
                          </span>
                        )}
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={productBusy || !selectedCh}
                            onClick={() => void publishExistingProduct(prod)}
                            className="inline-flex items-center gap-1 rounded-md bg-indigo-600/90 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
                          >
                            <Send className="h-3.5 w-3.5" />
                            Kirim
                          </button>
                          <button
                            type="button"
                            disabled={productBusy}
                            onClick={() => void saveProductToGlobal(prod)}
                            className="inline-flex items-center gap-1 rounded-md border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/20 disabled:opacity-40"
                            title="Simpan ke Katalog Global lintas server"
                          >
                            <Globe className="h-3.5 w-3.5" />
                            Global
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditProduct(prod)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={productBusy}
                            onClick={() => void deleteProduct(prod)}
                            className="inline-flex items-center gap-1 rounded-md border border-rose-900/60 bg-rose-950/40 px-2.5 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-900/50 disabled:opacity-40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Hapus
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <SharedCatalogSection
        status={status}
        activeGuildId={primaryGuild?.id || selectedGuildId}
        onRefresh={onRefresh}
        refreshSignal={sharedRefreshSignal}
      />

      <section className="rounded-xl border border-slate-800 bg-slate-900/60">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Riwayat Invoice QRIS Manual
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Masuk otomatis saat tombol Buy ditekan atau dibuat lewat `/qrist`, lalu disetujui admin lewat `/acc payment`.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-slate-400">
            {invoices.length} invoice
          </span>
        </div>

        {invoices.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-400">
            Belum ada invoice QRIS yang dibuat. Jalankan `/qrist` di channel tiket Discord untuk membuat invoice pertama.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400">
                  <th className="px-6 py-3 font-medium">Kode</th>
                  <th className="px-6 py-3 font-medium">Produk</th>
                  <th className="px-6 py-3 font-medium">Penjual / PJ</th>
                  <th className="px-6 py-3 font-medium">Nominal</th>
                  <th className="px-6 py-3 font-medium">Status</th>
                  <th className="px-6 py-3 font-medium">Waktu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {invoices.slice(0, 20).map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-800/30">
                    <td className="px-6 py-3 font-mono text-xs text-indigo-300">
                      #{inv.ticketCode}
                    </td>
                    <td className="px-6 py-3 font-medium text-slate-200">{inv.product}</td>
                    <td className="px-6 py-3 text-xs text-slate-300">
                      {inv.sellerName || '-'}
                    </td>
                    <td className="px-6 py-3 font-mono tabular-nums text-slate-200">
                      {formatRupiah(inv.amount)}
                    </td>
                    <td className="px-6 py-3 text-xs font-medium">
                      {inv.status === 'paid' ? (
                        <span className="text-emerald-400">Lunas</span>
                      ) : inv.status === 'pending' ? (
                        <span className="text-amber-400">Menunggu ACC</span>
                      ) : inv.status === 'denied' ? (
                        <span className="text-rose-400">Ditolak</span>
                      ) : (
                        <span className="text-slate-400">Belum Dibayar</span>
                      )}
                    </td>
                    <td className="px-6 py-3 font-mono text-xs tabular-nums text-slate-400">
                      {new Date(inv.updatedAt).toLocaleString('id-ID')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
