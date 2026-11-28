(() => {
  const apiUrl = new URL('/api.php', window.location.origin);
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
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const result = await response.json();
    if (!response.ok) {
      const error = new Error(result.error || `Archive request failed (${response.status}).`);
      error.status = response.status;
      throw error;
    }
    return result;
  }

  async function uploadModel(file) {
    const formData = new FormData();
    formData.append('model', file);
    const response = await fetch(new URL('/upload-model.php', window.location.origin), {
      method: 'POST',
      cache: 'no-store',
      body: formData,
    });
    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error(response.ok
        ? 'The model upload returned an invalid server response.'
        : `Model upload failed (${response.status}). Check the PHP upload limits and server output.`);
    }
    if (!response.ok) {
      throw new Error(result.error || `Model upload failed (${response.status}).`);
    }
    if (typeof result.path !== 'string') {
      throw new Error('The model upload response did not include a file path.');
    }
    return result;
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
    renderHotspots,
    renderViewerSections,
    models: Object.freeze(models),
  });
})();
