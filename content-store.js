(() => {
  const apiUrl = new URL('/api/archive', window.location.origin);
  const MAX_MODEL_SIZE = 100 * 1024 * 1024;
  const isAdminPage = window.location.pathname.replace(/\/+$/, '').startsWith('/admin');
  const legacyStorageKey = 'pasccah.archive.records.v1';
  const models = [
    '3D ASSETS/abra-pasiking.glb',
    '3D ASSETS/abra-tinali.glb',
    '3D ASSETS/apayao-aliwa.glb',
    '3D ASSETS/apayao-tongali.glb',
    '3D ASSETS/benguet-kayabang.glb',
    '3D ASSETS/benguet-solibao.glb',
    '3D ASSETS/ifugao-bulul.glb',
    '3D ASSETS/ifugao-ginuttu.glb',
    '3D ASSETS/kalinga-immoso.glb',
    '3D ASSETS/kalinga-sinawit.glb',
    '3D ASSETS/mt.province-baoya.glb',
    '3D ASSETS/mt.province-kalasag.glb',
    '3D ASSETS VALUES/Benguet-Atang.glb',
    '3D ASSETS VALUES/abra-innaluyon.glb',
    '3D ASSETS VALUES/apayao-palnah.glb',
    '3D ASSETS VALUES/ifugao-tugun.glb',
    '3D ASSETS VALUES/kalinga-paniyew.glb',
    '3D ASSETS VALUES/mt.province-kasiyana.glb',
  ];

  async function request(method, body) {
    const response = await fetch(apiUrl, {
      method,
      cache: 'no-store',
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error(`The archive server returned an unexpected response (${response.status}).`);
    }
    if (response.status === 401 && isAdminPage) {
      window.location.replace('/admin/login.html');
    }
    if (!response.ok) {
      const error = new Error(result.error || `Archive request failed (${response.status}).`);
      error.status = response.status;
      throw error;
    }
    return result;
  }

  // Uploaded models live in Vercel Blob and are stored as full https URLs.
  // Bundled models are stored as site paths such as "3D ASSETS/abra-pasiking.glb".
  function modelSource(modelPath, base = '') {
    if (/^https?:\/\//i.test(modelPath)) return modelPath;
    return `${base}${modelPath.split('/').map(encodeURIComponent).join('/')}`;
  }

  function isUploadedModelUrl(modelPath) {
    try {
      const url = new URL(modelPath);
      return url.protocol === 'https:'
        && url.hostname.endsWith('.public.blob.vercel-storage.com')
        && /^\/models\/[A-Za-z0-9_.-]+\.glb$/i.test(url.pathname);
    } catch {
      return false;
    }
  }

  // Mirrors the server's GLB 2.0 checks so obviously bad files are rejected before uploading 100 MB.
  async function validateGlb(file) {
    if (!/\.glb$/i.test(file.name)) {
      throw new Error('Only binary glTF (.glb) models are supported.');
    }
    if (file.size < 20 || file.size > MAX_MODEL_SIZE) {
      throw new Error('The model must be a valid GLB file no larger than 100 MB.');
    }
    const header = new DataView(await file.slice(0, 20).arrayBuffer());
    const magic = String.fromCharCode(header.getUint8(0), header.getUint8(1), header.getUint8(2), header.getUint8(3));
    const version = header.getUint32(4, true);
    const declaredLength = header.getUint32(8, true);
    const jsonChunkLength = header.getUint32(12, true);
    const jsonChunkType = header.getUint32(16, true);
    if (magic !== 'glTF' || version !== 2 || declaredLength !== file.size
      || jsonChunkType !== 0x4E4F534A || jsonChunkLength < 4 || 20 + jsonChunkLength > file.size) {
      throw new Error('The file is not a valid GLB 2.0 model.');
    }
    let document;
    try {
      const jsonText = new TextDecoder().decode(await file.slice(20, 20 + jsonChunkLength).arrayBuffer());
      document = JSON.parse(jsonText.replace(/[\s\0]+$/, ''));
    } catch {
      throw new Error('The GLB model contains invalid JSON.');
    }
    if (document?.asset?.version !== '2.0') {
      throw new Error('The GLB model must declare glTF version 2.0.');
    }
  }

  // GLB files go straight from the browser to Vercel Blob; the API only issues a short-lived token.
  async function uploadModel(file, onProgress) {
    await validateGlb(file);
    const baseName = file.name.replace(/\.[^.]*$/, '');
    const safeBaseName = (baseName.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^[-_]+|[-_]+$/g, '') || 'model').slice(0, 60);

    let upload;
    try {
      ({ upload } = await import('/vendor/vercel-blob-client.js'));
    } catch {
      throw new Error('The model uploader could not be loaded. Refresh the page and try again.');
    }

    let blob;
    try {
      blob = await upload(`models/${safeBaseName}.glb`, file, {
        access: 'public',
        handleUploadUrl: '/api/upload-model',
        contentType: 'model/gltf-binary',
        multipart: file.size > 50 * 1024 * 1024,
        onUploadProgress: ({ percentage }) => {
          if (typeof onProgress === 'function') onProgress(Math.round(percentage));
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      throw new Error(/log in|401|token/i.test(message)
        ? 'Your admin session expired or model storage is not configured. Log in again and retry.'
        : `Model upload failed. ${message}`.trim());
    }
    if (typeof blob?.url !== 'string') {
      throw new Error('The model upload response did not include a file URL.');
    }
    return { name: safeBaseName, path: blob.url };
  }

  function renderHotspots(modelViewer, hotspots) {
    modelViewer.querySelectorAll('[data-api-hotspot]').forEach((hotspot) => hotspot.remove());
    const numberOffset = modelViewer.querySelectorAll('.model-hotspot:not([data-api-hotspot])').length;
    hotspots.forEach((hotspot, index) => {
      const button = document.createElement('button');
      button.className = 'model-hotspot';
      button.slot = `hotspot-api-${index}`;
      button.dataset.apiHotspot = '';
      button.dataset.position = hotspot.position.join(' ');
      button.dataset.normal = hotspot.normal.join(' ');
      button.setAttribute('aria-label', `${hotspot.title} detail`);
      button.setAttribute('aria-expanded', 'false');

      const number = document.createElement('span');
      number.className = 'hotspot-number';
      number.textContent = String(numberOffset + index + 1);
      const label = document.createElement('span');
      label.className = 'hotspot-label';
      const title = document.createElement('strong');
      title.textContent = hotspot.title;
      label.append(title, document.createTextNode(` — ${hotspot.description}`));
      button.append(number, label);
      button.addEventListener('click', () => {
        const expanded = !button.classList.contains('is-expanded');
        modelViewer.querySelectorAll('.model-hotspot').forEach((otherHotspot) => {
          otherHotspot.classList.remove('is-expanded');
          otherHotspot.setAttribute('aria-expanded', 'false');
        });
        button.classList.toggle('is-expanded', expanded);
        button.setAttribute('aria-expanded', String(expanded));
      });
      modelViewer.append(button);
    });
  }

  function renderViewerSections(container, sections) {
    const sectionElements = sections.map((section) => {
      const wrapper = document.createElement('section');
      wrapper.className = 'viewer-content-section';
      const title = document.createElement('h2');
      title.textContent = section.title;
      const content = document.createElement('p');
      content.textContent = section.content;
      wrapper.append(title, content);
      return wrapper;
    });
    container.replaceChildren(...sectionElements);
    container.hidden = sectionElements.length === 0;
  }

  async function getState() {
    const result = await request('GET');
    const availableModels = Array.isArray(result.models) ? result.models : models;
    const legacyData = result.legacyImportAllowed ? localStorage.getItem(legacyStorageKey) : null;
    const isAdminDashboard = window.location.pathname.replace(/\/+$/, '').startsWith('/admin');
    if (isAdminDashboard && legacyData !== null) {
      const records = JSON.parse(legacyData);
      if (!Array.isArray(records)) {
        throw new Error('Legacy archive data is invalid and could not be migrated.');
      }

      try {
        const migrated = await request('POST', { action: 'migrate', records });
        localStorage.removeItem(legacyStorageKey);
        return {
          records: migrated.records,
          undoRecord: migrated.undoRecord || null,
          models: migrated.models || availableModels,
        };
      } catch (error) {
        if (error.status !== 409) throw error;
        const latest = await request('GET');
        return {
          records: latest.records,
          undoRecord: latest.undoRecord || null,
          models: latest.models || availableModels,
        };
      }
    }
    return {
      records: result.records,
      undoRecord: result.undoRecord || null,
      models: availableModels,
    };
  }

  window.PasccahContent = Object.freeze({
    getAll: async () => (await getState()).records,
    getState,
    save: (record, isUpdate = false) => request(isUpdate ? 'PUT' : 'POST', record),
    remove: async (id) => (await request('DELETE', { id })).record,
    undo: async () => (await request('POST', { action: 'undo' })).record,
    uploadModel,
    modelSource,
    isUploadedModelUrl,
    renderHotspots,
    renderViewerSections,
    models: Object.freeze(models),
  });
})();
