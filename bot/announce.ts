import {
  ContainerBuilder,
  MediaGalleryBuilder,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
} from 'discord.js';

export type AnnouncementBannerPosition = 'top' | 'bottom';
export type AnnouncementMentionMode = 'none' | 'everyone' | 'here' | 'role';

export interface BuildAnnouncementInput {
  title?: string;
  message?: string;
  asEmbed?: boolean;
  embedColor?: number;
  footerText?: string;
  imageRef?: string | null;
  bannerPosition?: AnnouncementBannerPosition;
  mentionMode?: AnnouncementMentionMode;
  mentionRoleId?: string;
  files?: unknown[];
}

export interface AnnouncementMessagePayload {
  content?: string;
  components?: Array<ContainerBuilder | TextDisplayBuilder>;
  flags?: number;
  files?: unknown[];
  allowedMentions: {
    parse: Array<'everyone'>;
    roles?: string[];
  };
}

export function isValidMentionRoleId(roleId: unknown): roleId is string {
  return typeof roleId === 'string' && /^\d{17,22}$/.test(roleId.trim());
}

export function resolveAnnouncementMention(
  mentionMode: AnnouncementMentionMode = 'none',
  mentionRoleId?: string
): {
  mentionText: string;
  allowedMentions: { parse: Array<'everyone'>; roles?: string[] };
} {
  if (mentionMode === 'everyone') {
    return {
      mentionText: '@everyone',
      allowedMentions: { parse: ['everyone'] },
    };
  }
  if (mentionMode === 'here') {
    return {
      mentionText: '@here',
      allowedMentions: { parse: ['everyone'] },
    };
  }
  if (mentionMode === 'role' && isValidMentionRoleId(mentionRoleId)) {
    const cleanId = mentionRoleId.trim();
    return {
      mentionText: `<@&${cleanId}>`,
      allowedMentions: { parse: [], roles: [cleanId] },
    };
  }
  return {
    mentionText: '',
    allowedMentions: { parse: [] },
  };
}

function buildUnifiedAnnouncementContainer(params: {
  title: string;
  message: string;
  footerText: string;
  embedColor: number;
  imageRef: string;
  bannerPosition: AnnouncementBannerPosition;
}): ContainerBuilder {
  const { title, message, footerText, embedColor, imageRef, bannerPosition } = params;
  const container = new ContainerBuilder().setAccentColor(embedColor);
  const hasImage = Boolean(imageRef);

  const addBanner = () => {
    container.addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems({
        media: { url: imageRef },
      })
    );
  };

  if (hasImage && bannerPosition === 'top') {
    addBanner();
  }

  if (title) {
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${title}`));
    if (message) {
      container.addSeparatorComponents(
        new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small)
      );
    }
  }

  if (message) {
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(message));
  }

  if (hasImage && bannerPosition === 'bottom') {
    addBanner();
  }

  if (footerText) {
    container.addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small)
    );
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${footerText}`));
  }

  return container;
}

export function buildAnnouncementPayloads(
  input: BuildAnnouncementInput
): { ok: true; payloads: AnnouncementMessagePayload[] } | { ok: false; error: string } {
  const title = typeof input.title === 'string' ? input.title.trim().slice(0, 120) : '';
  const message = typeof input.message === 'string' ? input.message.trim().slice(0, 1800) : '';
  const footerText = typeof input.footerText === 'string' ? input.footerText.trim().slice(0, 120) : '';
  const imageRef = typeof input.imageRef === 'string' ? input.imageRef.trim() : '';
  const hasImage = Boolean(imageRef);
  const hasText = Boolean(title || message);

  if (!hasText && !hasImage) {
    return {
      ok: false,
      error: 'Isi minimal pesan pengumuman atau unggah gambar banner.',
    };
  }

  const asEmbed = input.asEmbed !== false;
  const embedColor =
    typeof input.embedColor === 'number' && Number.isFinite(input.embedColor)
      ? input.embedColor
      : 0x4f46e5;
  const bannerPosition: AnnouncementBannerPosition =
    input.bannerPosition === 'top' ? 'top' : 'bottom';
  const files = Array.isArray(input.files) && input.files.length > 0 ? input.files : undefined;
  const { mentionText, allowedMentions } = resolveAnnouncementMention(
    input.mentionMode ?? 'none',
    input.mentionRoleId
  );

  // Unified Components V2 card: guarantees the banner image aligns to the exact same width as text above/below.
  if (asEmbed) {
    const container = buildUnifiedAnnouncementContainer({
      title,
      message,
      footerText,
      embedColor,
      imageRef: hasImage ? imageRef : '',
      bannerPosition,
    });
    const components: Array<ContainerBuilder | TextDisplayBuilder> = mentionText
      ? [new TextDisplayBuilder().setContent(mentionText), container]
      : [container];

    return {
      ok: true,
      payloads: [
        {
          components,
          flags: MessageFlags.IsComponentsV2,
          ...(files ? { files } : {}),
          allowedMentions,
        },
      ],
    };
  }

  // Plain text mode
  const plainBody = title && message ? `**${title}**\n${message}` : title || message;
  if (hasImage && !hasText) {
    return {
      ok: true,
      payloads: [
        files
          ? { ...(mentionText ? { content: mentionText } : {}), files, allowedMentions }
          : { content: [mentionText, imageRef].filter(Boolean).join('\n'), allowedMentions },
      ],
    };
  }

  if (!hasImage) {
    return {
      ok: true,
      payloads: [
        {
          content: [mentionText, plainBody].filter(Boolean).join('\n'),
          allowedMentions,
        },
      ],
    };
  }

  if (bannerPosition === 'top') {
    return {
      ok: true,
      payloads: [
        files
          ? { ...(mentionText ? { content: mentionText } : {}), files, allowedMentions }
          : { content: [mentionText, imageRef].filter(Boolean).join('\n'), allowedMentions },
        {
          content: plainBody,
          allowedMentions: { parse: [] },
        },
      ],
    };
  }

  return {
    ok: true,
    payloads: [
      {
        content: files
          ? [mentionText, plainBody].filter(Boolean).join('\n')
          : [mentionText, plainBody, imageRef].filter(Boolean).join('\n'),
        ...(files ? { files } : {}),
        allowedMentions,
      },
    ],
  };
}
