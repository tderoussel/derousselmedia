// Serves /media/<file> from the site's Cloudflare R2 bucket (binding MEDIA in
// wrangler.toml). Cloudflare Pages refuses any single file over 25 MiB, so the
// videos Alex uploads in /admin go to R2 instead and are played from here.
//
// Range support is not optional: Safari won't play a video without it, and it is
// what lets visitors skip ahead without downloading the whole file.

const TYPES = { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' };

export async function onRequest({ request, env, params }) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }

  const key = decodeKey(params.path);
  const file = key && (await env.MEDIA.head(key));
  if (!file) return new Response('Not found', { status: 404 });

  const headers = new Headers({
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=300, must-revalidate', // same as /uploads/*
    'Content-Type': TYPES[key.split('.').pop().toLowerCase()] ?? file.httpMetadata?.contentType ?? 'application/octet-stream',
    ETag: file.httpEtag,
    'X-Content-Type-Options': 'nosniff',
  });

  if (request.headers.get('If-None-Match') === file.httpEtag) {
    return new Response(null, { status: 304, headers });
  }

  // If-Range: the visitor's partial copy is of another version, so send it all.
  const ifRange = request.headers.get('If-Range');
  const range = ifRange && ifRange !== file.httpEtag ? null : parseRange(request.headers.get('Range'), file.size);
  if (range === 'unsatisfiable') {
    headers.set('Content-Range', `bytes */${file.size}`);
    return new Response(null, { status: 416, headers });
  }

  const { offset, length } = range ?? { offset: 0, length: file.size };
  if (range) headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${file.size}`);
  headers.set('Content-Length', String(length));
  const status = range ? 206 : 200;
  if (request.method === 'HEAD') return new Response(null, { status, headers });

  const object = await env.MEDIA.get(key, range ? { range } : undefined);
  if (!object) return new Response('Not found', { status: 404 });
  return new Response(object.body, { status, headers });
}

function decodeKey(path) {
  try {
    return [path ?? []].flat().map(decodeURIComponent).join('/');
  } catch {
    return ''; // malformed % escape
  }
}

// One "bytes=" range, as browsers send for video. Anything else is ignored and
// the whole file is sent, which the HTTP spec allows.
export function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '');
  if (!match || (!match[1] && !match[2])) return null;
  const [, first, last] = match;
  if (!first) {
    const length = Math.min(Number(last), size);
    return length ? { offset: size - length, length } : 'unsatisfiable';
  }
  const offset = Number(first);
  if (last && Number(last) < offset) return null;
  if (offset >= size) return 'unsatisfiable';
  return { offset, length: Math.min(last ? Number(last) : Infinity, size - 1) - offset + 1 };
}
