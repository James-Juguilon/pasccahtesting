import { ApiError } from './http.js';

export const PROVINCES = ['Abra', 'Apayao', 'Benguet', 'Ifugao', 'Kalinga', 'Mountain Province'];
export const CATEGORIES = ['Artifact', 'Value'];

const PHP_TRIM = /^[ \t\n\r\0\x0B]+|[ \t\n\r\0\x0B]+$/g;

function trim(value) {
  return value.replace(PHP_TRIM, '');
}

/** Length in Unicode characters (code points), matching the PHP validation. */
function characterLength(value) {
  return [...value].length;
}

function isText(value, max) {
  return typeof value === 'string' && trim(value) !== '' && characterLength(trim(value)) <= max;
}

function normalizeVector(value, field) {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new ApiError(`Each hotspot needs a valid three-dimensional ${field}.`, 400);
  }
  return value.map((coordinate) => {
    if (typeof coordinate !== 'number' || !Number.isFinite(coordinate) || Math.abs(coordinate) > 10000) {
      throw new ApiError(`Hotspot ${field} values must be finite numbers within the supported range.`, 400);
    }
    return coordinate;
  });
}

const BLOB_HOST_SUFFIX = '.public.blob.vercel-storage.com';
const HOTSPOT_MEDIA_EXTENSIONS = {
  audio: 'mp3|wav|ogg|m4a|aac|flac',
  video: 'mp4|webm|mov|ogv|m4v',
};

/** True for a public Vercel Blob URL that points at an uploaded .glb under models/. */
export function isBlobModelUrl(value) {
  if (typeof value !== 'string' || value.length > 500) return false;
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return url.protocol === 'https:'
    && url.hostname.toLowerCase().endsWith(BLOB_HOST_SUFFIX)
    && !url.username && !url.password && !url.search && !url.hash
    && /^\/models\/[A-Za-z0-9_.-]+\.glb$/i.test(url.pathname);
}

export function isBlobHotspotMediaUrl(value, type) {
  if (typeof value !== 'string' || value.length > 1000
    || !Object.prototype.hasOwnProperty.call(HOTSPOT_MEDIA_EXTENSIONS, type)) return false;
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return url.protocol === 'https:'
    && url.hostname.toLowerCase().endsWith(BLOB_HOST_SUFFIX)
    && !url.username && !url.password && !url.search && !url.hash
    && new RegExp(`^/hotspots/${type}/[A-Za-z0-9_.-]+\\.(?:${HOTSPOT_MEDIA_EXTENSIONS[type]})$`, 'i')
      .test(url.pathname);
}

export function isBlobAssetUrl(value) {
  return isBlobModelUrl(value)
    || Object.keys(HOTSPOT_MEDIA_EXTENSIONS).some((type) => isBlobHotspotMediaUrl(value, type));
}

/**
 * Validates and cleans one archive record. Error messages match the original PHP API.
 * allowModel(path) decides whether a non-empty modelPath may be assigned.
 */
export function normalizeRecord(record, seedById, allowModel) {
  const { id, name, subtitle, province, category, description } = record;
  const viewerDescription = record.viewerDescription ?? '';
  const modelPath = record.modelPath ?? '';
  const viewerSections = record.viewerSections ?? [];
  const hotspots = record.hotspots ?? [];

  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,119}$/.test(id)) {
    throw new ApiError('A valid item ID is required.', 400);
  }
  if (!isText(name, 150) || !isText(subtitle, 180) || !isText(description, 4000)) {
    throw new ApiError(
      'Name, short description, and archive description are required and must be within their length limits.',
      400,
    );
  }
  if (typeof viewerDescription !== 'string' || characterLength(trim(viewerDescription)) > 4000) {
    throw new ApiError('Viewer description must be text within 4000 characters.', 400);
  }
  if (!PROVINCES.includes(province)) {
    throw new ApiError('Choose a valid province.', 400);
  }
  if (!CATEGORIES.includes(category)) {
    throw new ApiError('Choose Artifact or Value as the category.', 400);
  }
  if (!Array.isArray(viewerSections) || viewerSections.length > 20) {
    throw new ApiError('An item can have up to 20 viewer content sections.', 400);
  }
  if (typeof modelPath !== 'string' || (modelPath !== '' && !allowModel(modelPath))) {
    throw new ApiError('The assigned model is not a valid project or uploaded asset.', 400);
  }
  if (!Array.isArray(hotspots) || hotspots.length > 20) {
    throw new ApiError('An item can have up to 20 hotspots.', 400);
  }
  if (hotspots.length > 0 && modelPath === '') {
    throw new ApiError('Choose a 3D model before adding hotspots.', 400);
  }

  const normalizedHotspots = hotspots.map((hotspot) => {
    if (hotspot === null || typeof hotspot !== 'object' || Array.isArray(hotspot)
      || !isText(hotspot.title, 120) || !isText(hotspot.description, 2000)) {
      throw new ApiError('Each hotspot needs a title and description within their length limits.', 400);
    }
    const position = normalizeVector(hotspot.position, 'position');
    const normal = normalizeVector(hotspot.normal, 'surface normal');
    if (normal.reduce((sum, coordinate) => sum + coordinate ** 2, 0) < 0.000001) {
      throw new ApiError('Each hotspot needs a non-zero surface normal.', 400);
    }
    const type = hotspot.type ?? 'number';
    const mediaUrl = hotspot.mediaUrl ?? '';
    if (!['number', 'audio', 'video'].includes(type)) {
      throw new ApiError('Each hotspot must use a number, audio, or video marker.', 400);
    }
    if ((type === 'number' && mediaUrl !== '')
      || (type !== 'number' && !isBlobHotspotMediaUrl(mediaUrl, type))) {
      throw new ApiError(type === 'number'
        ? 'Number hotspots cannot have an uploaded media file.'
        : `Each ${type} hotspot needs an uploaded ${type} file.`, 400);
    }
    return {
      title: trim(hotspot.title),
      description: trim(hotspot.description),
      type,
      mediaUrl,
      position,
      normal,
    };
  });

  const normalizedSections = viewerSections.map((section) => {
    if (section === null || typeof section !== 'object' || Array.isArray(section)
      || !isText(section.title, 120) || !isText(section.content, 4000)) {
      throw new ApiError('Each viewer content section needs a heading and content within their length limits.', 400);
    }
    return { title: trim(section.title), content: trim(section.content) };
  });

  return {
    id,
    name: trim(name),
    subtitle: trim(subtitle),
    province,
    category,
    description: trim(description),
    viewerDescription: trim(viewerDescription),
    viewerSections: normalizedSections,
    detailUrl: seedById[id]?.detailUrl ?? `Archive/item-viewer.html?id=${encodeURIComponent(id)}`,
    modelPath,
    hotspots: normalizedHotspots,
  };
}
