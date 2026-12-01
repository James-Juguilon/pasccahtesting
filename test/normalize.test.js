import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeRecord } from '../lib/normalize.js';

const record = (hotspot) => normalizeRecord({
  id: 'item-test',
  name: 'Test item',
  subtitle: 'Test subtitle',
  province: 'Ifugao',
  category: 'Artifact',
  description: 'Test description',
  modelPath: '3D ASSETS/test.glb',
  viewerSections: [],
  hotspots: [{
    title: 'Hotspot',
    description: 'Details',
    position: [0, 0, 0],
    normal: [0, 1, 0],
    ...hotspot,
  }],
}, {}, () => true).hotspots[0];

const normalize = (overrides = {}) => normalizeRecord({
  id: 'item-test',
  name: 'Test item',
  subtitle: 'Test subtitle',
  province: 'Ifugao',
  category: 'Artifact',
  description: 'Archive description',
  modelPath: '3D ASSETS/test.glb',
  viewerSections: [],
  hotspots: [],
  ...overrides,
}, {}, () => true);

describe('hotspot marker normalization', () => {
  it('treats legacy hotspots as number markers', () => {
    assert.deepEqual(record({}), {
      title: 'Hotspot',
      description: 'Details',
      type: 'number',
      mediaUrl: '',
      position: [0, 0, 0],
      normal: [0, 1, 0],
    });
  });

  it('accepts audio and video markers only with matching uploaded media', () => {
    assert.equal(record({
      type: 'audio',
      mediaUrl: 'https://store.public.blob.vercel-storage.com/hotspots/audio/song-AbC123.mp3',
    }).type, 'audio');
    assert.equal(record({
      type: 'video',
      mediaUrl: 'https://store.public.blob.vercel-storage.com/hotspots/video/clip-AbC123.mp4',
    }).type, 'video');
    assert.throws(() => record({ type: 'audio' }), /needs an uploaded audio file/);
    assert.throws(() => record({
      type: 'video',
      mediaUrl: 'https://store.public.blob.vercel-storage.com/hotspots/audio/song.mp3',
    }), /needs an uploaded video file/);
    assert.throws(() => record({ type: 'image' }), /must use a number, audio, or video marker/);
  });
});

describe('separate viewer descriptions', () => {
  it('keeps archive and viewer descriptions as separate fields', () => {
    const normalized = normalize({ viewerDescription: '  Viewer-only description  ' });
    assert.equal(normalized.description, 'Archive description');
    assert.equal(normalized.viewerDescription, 'Viewer-only description');
  });

  it('defaults legacy records to an empty viewer description', () => {
    assert.equal(normalize().viewerDescription, '');
  });

  it('rejects invalid or oversized viewer descriptions', () => {
    assert.throws(() => normalize({ viewerDescription: 12 }), /Viewer description must be text/);
    assert.throws(() => normalize({ viewerDescription: 'x'.repeat(4001) }), /Viewer description must be text/);
  });
});
