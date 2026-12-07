export interface ParsedYouTubeUrl {
  status: 'empty' | 'valid' | 'invalid';
  videoId: string | null;
  embedUrl: string | null;
  canonicalUrl: string | null;
  startSeconds: number | null;
  error: string | null;
}

const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

function parseStartSeconds(rawTime?: string | null): number | null {
  const clean = String(rawTime || '').trim().toLowerCase();
  if (!clean) return null;

  if (/^\d+$/.test(clean)) {
    const secs = Number(clean);
    return Number.isSafeInteger(secs) && secs > 0 ? secs : null;
  }

  const hmsMatch = clean.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!hmsMatch || (!hmsMatch[1] && !hmsMatch[2] && !hmsMatch[3])) {
    return null;
  }

  const hours = Number(hmsMatch[1] || 0);
  const minutes = Number(hmsMatch[2] || 0);
  const seconds = Number(hmsMatch[3] || 0);
  const total = hours * 3600 + minutes * 60 + seconds;
  return Number.isSafeInteger(total) && total > 0 ? total : null;
}

/**
 * Validates and extracts a YouTube video ID from standard watch links,
 * youtu.be short links, embed URLs, Shorts, and Live URLs.
 * Never allows arbitrary URLs or domains to be returned as embed targets.
 */
export function parseYouTubeUrl(rawUrl?: string | null): ParsedYouTubeUrl {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return {
      status: 'empty',
      videoId: null,
      embedUrl: null,
      canonicalUrl: null,
      startSeconds: null,
      error: null,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      status: 'invalid',
      videoId: null,
      embedUrl: null,
      canonicalUrl: null,
      startSeconds: null,
      error: 'Enter a valid YouTube URL starting with https:// (youtube.com or youtu.be).',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      status: 'invalid',
      videoId: null,
      embedUrl: null,
      canonicalUrl: null,
      startSeconds: null,
      error: 'Only https:// or http:// YouTube links are supported.',
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(hostname)) {
    return {
      status: 'invalid',
      videoId: null,
      embedUrl: null,
      canonicalUrl: null,
      startSeconds: null,
      error: 'Unsupported video link. Only official YouTube links (youtube.com or youtu.be) are allowed.',
    };
  }

  let candidateId = '';
  const pathSegments = parsed.pathname.split('/').filter(Boolean);

  if (hostname === 'youtu.be' || hostname === 'www.youtu.be') {
    candidateId = pathSegments[0] || '';
  } else if (parsed.pathname === '/watch' || parsed.pathname === '/watch/') {
    candidateId = parsed.searchParams.get('v') || '';
  } else if (
    pathSegments.length >= 2 &&
    (pathSegments[0] === 'embed' ||
      pathSegments[0] === 'shorts' ||
      pathSegments[0] === 'live' ||
      pathSegments[0] === 'v')
  ) {
    candidateId = pathSegments[1] || '';
  } else if (parsed.searchParams.has('v')) {
    candidateId = parsed.searchParams.get('v') || '';
  }

  if (!YOUTUBE_VIDEO_ID_RE.test(candidateId)) {
    return {
      status: 'invalid',
      videoId: null,
      embedUrl: null,
      canonicalUrl: null,
      startSeconds: null,
      error: 'This YouTube link does not contain a valid 11-character video ID.',
    };
  }

  const startSeconds =
    parseStartSeconds(parsed.searchParams.get('t')) ??
    parseStartSeconds(parsed.searchParams.get('start'));

  const embedParams = new URLSearchParams({
    autoplay: '1',
    rel: '0',
    playsinline: '1',
  });
  if (startSeconds && startSeconds > 0) {
    embedParams.set('start', String(startSeconds));
  }

  const embedUrl = `https://www.youtube.com/embed/${candidateId}?${embedParams.toString()}`;
  const canonicalUrl =
    startSeconds && startSeconds > 0
      ? `https://www.youtube.com/watch?v=${candidateId}&t=${startSeconds}s`
      : `https://www.youtube.com/watch?v=${candidateId}`;

  return {
    status: 'valid',
    videoId: candidateId,
    embedUrl,
    canonicalUrl,
    startSeconds,
    error: null,
  };
}

export function sanitizeYouTubeDemoUrl(rawUrl?: string | null): string {
  const parsed = parseYouTubeUrl(rawUrl);
  return parsed.status === 'valid' && parsed.canonicalUrl ? parsed.canonicalUrl : '';
}
