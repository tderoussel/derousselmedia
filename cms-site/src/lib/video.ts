// Shared video handling for the Film area (the journalism reel and the
// Videography Work section).
//
// A video is one of:
//   - a YouTube or Vimeo link  -> embedded with the privacy-friendly players
//   - a video file             -> an upload under /uploads/ (or /assets/), or a
//                                 remote .mp4/.webm link, played in <video>
//   - any other link           -> can't be embedded; shown as a "Watch" link

import { statSync } from 'node:fs';
import { join } from 'node:path';

// Cloudflare Pages refuses any single file over 25 MiB, and one such file fails
// the whole deploy. Keep in sync with scripts/prune-oversize.mjs and the
// max_file_size values in public/admin/config.yml.
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export type ResolvedVideo =
  | { kind: 'embed'; provider: 'youtube' | 'vimeo'; embedUrl: string }
  | { kind: 'file'; src: string }
  | { kind: 'link'; href: string };

// watch?v=ID (also with other params first), youtu.be/ID, embed/ID, shorts/ID, live/ID
const YOUTUBE = /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([\w-]{6,})/i;
// vimeo.com/ID, vimeo.com/ID/HASH (unlisted), player.vimeo.com/video/ID?h=HASH, vimeo.com/channels/x/ID
const VIMEO = /vimeo\.com\/(?:.*?\/)?(\d{5,})(?:\/([0-9a-f]{6,}))?/i;
const VIMEO_HASH_PARAM = /[?&]h=([0-9a-f]{6,})/i;
const VIDEO_FILE = /\.(mp4|m4v|webm|mov|ogv)(?:[?#].*)?$/i;

export function resolveVideo(raw: string | null | undefined): ResolvedVideo | null {
  const url = (raw ?? '').trim();
  if (!url) return null;

  const yt = url.match(YOUTUBE);
  if (yt) {
    return {
      kind: 'embed',
      provider: 'youtube',
      embedUrl: `https://www.youtube-nocookie.com/embed/${yt[1]}?rel=0&modestbranding=1`,
    };
  }

  const vm = url.match(VIMEO);
  if (vm) {
    const hash = vm[2] ?? url.match(VIMEO_HASH_PARAM)?.[1];
    return {
      kind: 'embed',
      provider: 'vimeo',
      embedUrl: `https://player.vimeo.com/video/${vm[1]}?${hash ? `h=${hash}&` : ''}dnt=1`,
    };
  }

  // A web address (with or without https://).
  if (/^https?:\/\//i.test(url) || /^[\w-]+(\.[\w-]+)+\//.test(url)) {
    const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    return VIDEO_FILE.test(href) ? { kind: 'file', src: href } : { kind: 'link', href };
  }

  // Otherwise a path on this site, e.g. /uploads/clip.mp4.
  return { kind: 'file', src: url };
}

// MIME type for a <source>. Left off for formats like .mov so the browser sniffs
// the file itself (Chrome skips a source labelled video/quicktime outright).
export function videoMimeType(src: string): string | undefined {
  const ext = src.split(/[?#]/)[0].split('.').pop()?.toLowerCase();
  if (ext === 'mp4' || ext === 'm4v') return 'video/mp4';
  if (ext === 'webm') return 'video/webm';
  return undefined;
}

// Size in bytes of a file under public/, or null if it isn't there. Uploads keep
// their original names, so the path may hold spaces or be percent-encoded.
export function localFileSize(src: string): number | null {
  const path = src.split(/[?#]/)[0];
  const candidates = [path];
  try {
    const decoded = decodeURIComponent(path);
    if (decoded !== path) candidates.push(decoded);
  } catch {
    // not percent-encoded
  }
  for (const candidate of candidates) {
    try {
      return statSync(join(process.cwd(), 'public', candidate)).size;
    } catch {
      // try the next spelling
    }
  }
  return null;
}

export interface VideographyItem {
  id: string;
  title: string;
  description?: string | null;
  poster?: string | null;
  video: ResolvedVideo;
}

interface VideographyEntry {
  id: string;
  data: {
    title: string;
    description?: string | null;
    videoLink?: string | null;
    videoFile?: string | null;
    poster?: string | null;
  };
}

// Turns Videography Work entries into playable items. An entry is left out
// (with a warning in the build log) when it has no video, or when its uploaded
// file is missing or too big for the host, so the site never shows a broken
// player. The link wins when both a link and a file are filled in.
export function toVideographyItems(entries: VideographyEntry[]): VideographyItem[] {
  const items: VideographyItem[] = [];
  for (const entry of entries) {
    const { title, description, videoLink, videoFile, poster } = entry.data;
    const video = resolveVideo(videoLink) ?? resolveVideo(videoFile);
    if (!video) {
      console.warn(`::warning title=Videography Work::"${title}" has no video link or file, so it is not shown on the site.`);
      continue;
    }
    if (video.kind === 'file' && video.src.startsWith('/')) {
      const size = localFileSize(video.src);
      if (size === null) {
        console.warn(`::warning title=Videography Work::"${title}": the file ${video.src} is not in the site, so it is not shown.`);
        continue;
      }
      if (size > MAX_FILE_BYTES) {
        console.warn(`::warning title=Videography Work::"${title}": ${video.src} is ${(size / 1048576).toFixed(1)} MB, over the 25 MB limit, so it is not shown. Put it on YouTube or Vimeo and paste the link instead.`);
        continue;
      }
    }
    items.push({ id: entry.id, title, description, poster: poster || null, video });
  }
  return items;
}
