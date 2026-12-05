const form = document.getElementById('record-form');
const recordsBody = document.getElementById('records-body');
const feedback = document.getElementById('feedback');
const modelPathInput = document.getElementById('model-path');
const modelPathStatus = document.getElementById('model-path-status');
const modelFileInput = document.getElementById('model-file');
const uploadModelButton = document.getElementById('upload-model-button');
const viewerSectionsList = document.getElementById('viewer-sections-list');
const addViewerSectionButton = document.getElementById('add-viewer-section-button');
const hotspotList = document.getElementById('hotspot-list');
const hotspotTitleInput = document.getElementById('hotspot-title');
const hotspotDescriptionInput = document.getElementById('hotspot-description');
const hotspotTypeInput = document.getElementById('hotspot-type');
const hotspotMediaUpload = document.getElementById('hotspot-media-upload');
const hotspotMediaFileInput = document.getElementById('hotspot-media-file');
const uploadHotspotMediaButton = document.getElementById('upload-hotspot-media-button');
const hotspotMediaLabel = document.getElementById('hotspot-media-label');
const hotspotMediaStatus = document.getElementById('hotspot-media-status');
const addHotspotButton = document.getElementById('add-hotspot-button');
const placeHotspotButton = document.getElementById('place-hotspot-button');
const removeHotspotButton = document.getElementById('remove-hotspot-button');
const hotspotPosition = document.getElementById('hotspot-position');
const hotspotPreview = document.getElementById('hotspot-preview');
const hotspotStatus = document.getElementById('hotspot-status');
const saveButton = document.getElementById('save-button');
const cancelButton = document.getElementById('cancel-button');
const undoButton = document.getElementById('undo-button');
const provinces = ['Abra', 'Apayao', 'Benguet', 'Ifugao', 'Kalinga', 'Mountain Province'];
let records = [];
let undoRecord = null;
let availableModels = [...window.PasccahContent.models];
let viewerSections = [];
let hotspots = [];
let activeHotspotIndex = null;
let placingHotspotIndex = null;
let renderedRecordsSignature = '';
let hotspotMediaUploadInProgress = false;

function hotspotLabel(hotspot, index) {
  const marker = hotspot.type === 'audio'
    ? '♪'
    : hotspot.type === 'video'
      ? '▶︎'
      : `${hotspots.slice(0, index + 1).filter((entry) => (entry.type || 'number') === 'number').length}`;
  return `${marker}: ${hotspot.title || 'Untitled hotspot'}`;
}

function updateModelPathStatus() {
  modelPathStatus.textContent = modelPathInput.value
    ? `Current model: ${modelPathInput.value}`
    : 'No 3D model uploaded for this item.';
}

function renderViewerSectionsEditor() {
  viewerSectionsList.replaceChildren();
  viewerSections.forEach((section, index) => {
    const fields = document.createElement('div');
    fields.className = 'viewer-section-fields';
    const headingRow = document.createElement('div');
    headingRow.className = 'viewer-section-heading';
    const heading = document.createElement('h3');
    heading.textContent = `Viewer section ${index + 1}`;
    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.className = 'action-button delete-button';
    removeButton.textContent = 'Remove section';
    removeButton.addEventListener('click', () => {
      viewerSections.splice(index, 1);
      renderViewerSectionsEditor();
    });
    headingRow.append(heading, removeButton);

    const titleLabel = document.createElement('label');
    titleLabel.htmlFor = `viewer-section-title-${index}`;
    titleLabel.textContent = 'Section heading';
    const titleInput = document.createElement('input');
    titleInput.id = titleLabel.htmlFor;
    titleInput.maxLength = 120;
    titleInput.value = section.title;
    titleInput.addEventListener('input', () => {
      viewerSections[index].title = titleInput.value;
    });

    const contentLabel = document.createElement('label');
    contentLabel.htmlFor = `viewer-section-content-${index}`;
    contentLabel.textContent = 'Section content';
    const contentInput = document.createElement('textarea');
    contentInput.id = contentLabel.htmlFor;
    contentInput.rows = 3;
    contentInput.maxLength = 4000;
    contentInput.value = section.content;
    contentInput.addEventListener('input', () => {
      viewerSections[index].content = contentInput.value;
    });

    fields.append(headingRow, titleLabel, titleInput, contentLabel, contentInput);
    viewerSectionsList.append(fields);
  });
  addViewerSectionButton.disabled = viewerSections.length >= 20;
}

renderViewerSectionsEditor();

addViewerSectionButton.addEventListener('click', () => {
  if (viewerSections.length >= 20) return;
  viewerSections.push({ title: '', content: '' });
  renderViewerSectionsEditor();
  viewerSectionsList.lastElementChild?.querySelector('input')?.focus();
});

function renderHotspotMarkers() {
  hotspotPreview.querySelectorAll('[data-editor-hotspot]').forEach((marker) => marker.remove());
  hotspots.forEach((hotspot, index) => {
    if (!Array.isArray(hotspot.position) || !Array.isArray(hotspot.normal)) return;
    const marker = document.createElement('button');
    marker.type = 'button';
    marker.className = 'hotspot-preview-marker';
    marker.slot = `hotspot-editor-${index}`;
    marker.dataset.editorHotspot = '';
    marker.dataset.position = hotspot.position.join(' ');
    marker.dataset.normal = hotspot.normal.join(' ');
    marker.textContent = hotspot.type === 'audio'
      ? '♪'
      : hotspot.type === 'video'
        ? '▶︎'
        : String(hotspots.slice(0, index + 1)
          .filter((entry) => (entry.type || 'number') === 'number').length);
    marker.setAttribute('aria-label', hotspot.title || `Hotspot ${index + 1}`);
    marker.addEventListener('click', (event) => event.stopPropagation());
    hotspotPreview.append(marker);
  });
}

function modelPreviewReadyMessage() {
  const hasUnplacedHotspots = hotspots.some((hotspot) =>
    !Array.isArray(hotspot.position) || !Array.isArray(hotspot.normal));
  return hasUnplacedHotspots
    ? 'Model preview ready. Place every hotspot on this model before saving.'
    : 'Model preview ready. Add or review hotspots on the model.';
}

function updateHotspotEditor() {
  const activeHotspot = activeHotspotIndex === null ? null : hotspots[activeHotspotIndex];
  addHotspotButton.disabled = !modelPathInput.value || hotspots.length >= 20;
  placeHotspotButton.disabled = !activeHotspot || !modelPathInput.value;
  hotspotTitleInput.disabled = !activeHotspot;
  hotspotDescriptionInput.disabled = !activeHotspot;
  hotspotTypeInput.disabled = !activeHotspot || hotspotMediaUploadInProgress;
  uploadHotspotMediaButton.disabled = !activeHotspot || activeHotspot.type === 'number' || hotspotMediaUploadInProgress;
  removeHotspotButton.disabled = !activeHotspot || hotspotMediaUploadInProgress;
  saveButton.disabled = hotspotMediaUploadInProgress;
  cancelButton.disabled = hotspotMediaUploadInProgress;
  placeHotspotButton.textContent = activeHotspot && placingHotspotIndex === activeHotspotIndex
    ? 'Cancel placement'
    : 'Place on model';
  hotspotTitleInput.value = activeHotspot?.title || '';
  hotspotDescriptionInput.value = activeHotspot?.description || '';
  hotspotTypeInput.value = activeHotspot?.type || 'number';
  hotspotMediaUpload.hidden = !activeHotspot || activeHotspot.type === 'number';
  const mediaType = activeHotspot?.type;
  hotspotMediaLabel.textContent = mediaType || 'media';
  hotspotMediaFileInput.accept = mediaType === 'audio'
    ? '.mp3,.wav,.ogg,.m4a,.aac,.flac,audio/*'
    : '.mp4,.webm,.mov,.ogv,.m4v,video/*';
  hotspotMediaStatus.textContent = activeHotspot?.mediaUrl
    ? `Uploaded ${mediaType} file: ${activeHotspot.mediaUrl}`
    : activeHotspot && activeHotspot.type !== 'number'
      ? `No ${mediaType} file uploaded for this hotspot.`
      : 'No media uploaded for this hotspot.';
  hotspotPosition.textContent = activeHotspot?.position
    ? `Position: ${activeHotspot.position.map((coordinate) => Number(coordinate).toFixed(3)).join(', ')}`
    : activeHotspot ? 'Position not set. Place this hotspot on the model before saving.' : 'No hotspot selected.';

  hotspotList.replaceChildren();
  if (hotspots.length === 0) {
    const empty = document.createElement('li');
    empty.textContent = 'No dashboard hotspots added.';
    hotspotList.append(empty);
  } else {
    hotspots.forEach((hotspot, index) => {
      const item = document.createElement('li');
      const select = document.createElement('button');
      select.type = 'button';
      select.textContent = hotspotLabel(hotspot, index);
      select.setAttribute('aria-pressed', String(index === activeHotspotIndex));
      select.addEventListener('click', () => {
        activeHotspotIndex = index;
        placingHotspotIndex = null;
        updateHotspotEditor();
      });
      item.append(select);
      hotspotList.append(item);
    });
  }
  renderHotspotMarkers();
}

function updateHotspotPreview() {
  const modelPath = modelPathInput.value;
  hotspotPreview.hidden = !modelPath;
  if (!modelPath) {
    hotspotPreview.removeAttribute('src');
    hotspotStatus.textContent = 'Upload a 3D model to add hotspots.';
  } else {
    const source = window.PasccahContent.modelSource(modelPath, '/');
    if (hotspotPreview.getAttribute('src') !== source) {
      hotspotStatus.textContent = 'Loading 3D model preview…';
      hotspotPreview.src = source;
    } else {
      hotspotStatus.textContent = modelPreviewReadyMessage();
    }
  }
  updateHotspotEditor();
}

hotspotPreview.addEventListener('load', () => {
  hotspotStatus.textContent = modelPreviewReadyMessage();
});

addHotspotButton.addEventListener('click', () => {
  if (!modelPathInput.value || hotspots.length >= 20) return;
  hotspots.push({
    title: `Hotspot ${hotspots.length + 1}`,
    description: '',
    type: 'number',
    mediaUrl: '',
    position: null,
    normal: null,
  });
  activeHotspotIndex = hotspots.length - 1;
  placingHotspotIndex = null;
  updateHotspotEditor();
  hotspotTitleInput.focus();
  hotspotStatus.textContent = 'Enter hotspot information, then choose Place on model.';
});

placeHotspotButton.addEventListener('click', () => {
  if (activeHotspotIndex === null) return;
  placingHotspotIndex = placingHotspotIndex === activeHotspotIndex ? null : activeHotspotIndex;
  updateHotspotEditor();
  hotspotStatus.textContent = placingHotspotIndex === null
    ? 'Hotspot placement cancelled.'
    : 'Click the desired point on the 3D model surface.';
});

removeHotspotButton.addEventListener('click', () => {
  if (activeHotspotIndex === null) return;
  hotspots.splice(activeHotspotIndex, 1);
  activeHotspotIndex = null;
  placingHotspotIndex = null;
  updateHotspotEditor();
  hotspotStatus.textContent = 'Hotspot removed. Save the item to publish this change.';
});

hotspotTitleInput.addEventListener('input', () => {
  if (activeHotspotIndex === null) return;
  hotspots[activeHotspotIndex].title = hotspotTitleInput.value;
  const itemButton = hotspotList.children[activeHotspotIndex]?.querySelector('button');
  if (itemButton) itemButton.textContent = hotspotLabel(hotspots[activeHotspotIndex], activeHotspotIndex);
  renderHotspotMarkers();
});

hotspotDescriptionInput.addEventListener('input', () => {
  if (activeHotspotIndex !== null) hotspots[activeHotspotIndex].description = hotspotDescriptionInput.value;
});

hotspotTypeInput.addEventListener('change', () => {
  if (activeHotspotIndex === null) return;
  const hotspot = hotspots[activeHotspotIndex];
  hotspot.type = hotspotTypeInput.value;
  hotspot.mediaUrl = '';
  hotspotMediaFileInput.value = '';
  updateHotspotEditor();
});

uploadHotspotMediaButton.addEventListener('click', async () => {
  if (activeHotspotIndex === null) return;
  const file = hotspotMediaFileInput.files?.[0];
  if (!file) {
    showFeedback(`Choose a ${hotspots[activeHotspotIndex].type} file to upload.`, true);
    return;
  }
  const hotspot = hotspots[activeHotspotIndex];
  const type = hotspot.type;
  hotspotMediaUploadInProgress = true;
  updateHotspotEditor();
  try {
    const uploaded = await window.PasccahContent.uploadHotspotMedia(file, type, (percent) => {
      showFeedback(`Uploading ${file.name}… ${percent}%`);
    });
    hotspot.mediaUrl = uploaded.url;
    hotspotMediaFileInput.value = '';
    updateHotspotEditor();
    showFeedback(`${file.name} uploaded. Save the item to attach it to this hotspot.`);
  } catch (error) {
    showFeedback(error instanceof Error ? error.message : 'Unable to upload hotspot media.', true);
  } finally {
    hotspotMediaUploadInProgress = false;
    updateHotspotEditor();
  }
});

hotspotPreview.addEventListener('click', (event) => {
  if (placingHotspotIndex === null) return;
  if (event.target instanceof Element && event.target.closest('[data-editor-hotspot]')) return;
  if (typeof hotspotPreview.positionAndNormalFromPoint !== 'function') {
    hotspotStatus.textContent = 'Wait for the 3D model to finish loading, then place the hotspot.';
    return;
  }

  const hit = hotspotPreview.positionAndNormalFromPoint(event.clientX, event.clientY);
  if (!hit?.position || !hit?.normal) {
    hotspotStatus.textContent = 'Click directly on the model surface to place the hotspot.';
    return;
  }

  const hotspot = hotspots[placingHotspotIndex];
  hotspot.position = [hit.position.x, hit.position.y, hit.position.z].map(Number);
  hotspot.normal = [hit.normal.x, hit.normal.y, hit.normal.z].map(Number);
  activeHotspotIndex = placingHotspotIndex;
  placingHotspotIndex = null;
  updateHotspotEditor();
  hotspotStatus.textContent = 'Position set. Save the item to publish this hotspot.';
});

hotspotPreview.addEventListener('error', () => {
  hotspotStatus.textContent = 'The selected model could not be loaded for hotspot placement.';
});

function showFeedback(message, isError = false) {
  feedback.textContent = message;
  feedback.classList.toggle('error', isError);
}

function updateUndoButton() {
  undoButton.hidden = !undoRecord;
  undoButton.textContent = undoRecord ? `Undo delete: ${undoRecord.name}` : 'Undo delete';
}

function makeCell(value) {
  const cell = document.createElement('td');
  cell.textContent = value;
  return cell;
}

async function refreshRecords(showError = true) {
  try {
    const state = await window.PasccahContent.getState();
    records = state.records;
    undoRecord = state.undoRecord;
    availableModels = state.models;
    updateUndoButton();
    const search = document.getElementById('search').value.trim().toLocaleLowerCase();
    const province = document.getElementById('province-filter').value;
    const visibleRecords = records
      .filter((record) => !province || record.province === province)
      .filter((record) => `${record.name} ${record.subtitle} ${record.province} ${record.category}`.toLocaleLowerCase().includes(search))
      .sort((a, b) => a.province.localeCompare(b.province) || a.name.localeCompare(b.name));
    const signature = JSON.stringify({ visibleRecords, total: records.length, search, province });
    if (signature === renderedRecordsSignature) return;
    renderedRecordsSignature = signature;

    recordsBody.replaceChildren();
    visibleRecords.forEach((record) => {
      const row = document.createElement('tr');
      row.append(makeCell(record.name), makeCell(record.province), makeCell(record.category));
      const actions = document.createElement('td');
      const buttons = document.createElement('div');
      buttons.className = 'row-actions';
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'action-button edit-button';
      edit.textContent = 'Edit';
      edit.addEventListener('click', () => beginEdit(record));
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'action-button delete-button';
      remove.textContent = 'Delete';
      remove.addEventListener('click', () => deleteRecord(record));
      buttons.append(edit, remove);
      actions.append(buttons);
      row.append(actions);
      recordsBody.append(row);
    });
    document.getElementById('record-count').textContent = `(${visibleRecords.length} shown / ${records.length})`;
    document.getElementById('empty-state').hidden = visibleRecords.length !== 0;
  } catch (error) {
    console.error('Unable to load archive records:', error);
    if (showError) showFeedback(error instanceof Error ? error.message : 'Unable to load archive records.', true);
  }
}

function resetForm() {
  form.reset();
  document.getElementById('record-id').value = '';
  document.getElementById('form-title').textContent = 'Add archive item';
  document.getElementById('save-button').textContent = 'Add item';
  document.getElementById('cancel-button').hidden = true;
  modelPathInput.value = '';
  updateModelPathStatus();
  viewerSections = [];
  renderViewerSectionsEditor();
  hotspots = [];
  activeHotspotIndex = null;
  placingHotspotIndex = null;
  hotspotMediaFileInput.value = '';
  updateHotspotPreview();
}

function beginEdit(record) {
  if (hotspotMediaUploadInProgress) return;
  document.getElementById('record-id').value = record.id;
  document.getElementById('name').value = record.name;
  document.getElementById('subtitle').value = record.subtitle;
  document.getElementById('province').value = record.province;
  document.getElementById('category').value = record.category;
  document.getElementById('description').value = record.description;
  document.getElementById('viewer-description').value = record.viewerDescription || '';
  modelPathInput.value = record.modelPath || '';
  updateModelPathStatus();
  viewerSections = (record.viewerSections || []).map((section) => ({ ...section }));
  renderViewerSectionsEditor();
  hotspots = (record.hotspots || []).map((hotspot) => ({
    ...hotspot,
    type: hotspot.type || 'number',
    mediaUrl: hotspot.mediaUrl || '',
    position: [...hotspot.position],
    normal: [...hotspot.normal],
  }));
  activeHotspotIndex = hotspots.length ? 0 : null;
  placingHotspotIndex = null;
  updateHotspotPreview();
  document.getElementById('form-title').textContent = 'Edit archive item';
  document.getElementById('save-button').textContent = 'Save changes';
  document.getElementById('cancel-button').hidden = false;
  document.getElementById('name').focus();
}

async function deleteRecord(record) {
  if (hotspotMediaUploadInProgress) return;
  if (!window.confirm(`Delete ${record.name} from the archive?`)) return;
  try {
    undoRecord = await window.PasccahContent.remove(record.id);
    resetForm();
    await refreshRecords(false);
    showFeedback(`${record.name} was deleted. You can undo this action.`);
  } catch (error) {
    showFeedback(error instanceof Error ? error.message : 'Unable to delete this archive item.', true);
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (hotspotMediaUploadInProgress) {
    showFeedback('Wait for the hotspot media upload to finish before saving.', true);
    return;
  }
  const formData = new FormData(form);
  const existingId = String(formData.get('id') || '');
  const recordId = existingId || `item-${crypto.randomUUID()}`;
  const currentRecord = records.find((record) => record.id === existingId);
  const record = {
    id: recordId,
    name: String(formData.get('name')).trim(),
    subtitle: String(formData.get('subtitle')).trim(),
    province: String(formData.get('province')),
    category: String(formData.get('category')),
    description: String(formData.get('description')).trim(),
    viewerDescription: String(formData.get('viewerDescription') || '').trim(),
    modelPath: String(formData.get('modelPath')),
    viewerSections: viewerSections.map((section) => ({
      title: section.title.trim(),
      content: section.content.trim(),
    })),
    hotspots: hotspots.map((hotspot) => ({
      title: hotspot.title.trim(),
      description: hotspot.description.trim(),
      type: hotspot.type || 'number',
      mediaUrl: hotspot.mediaUrl || '',
      position: hotspot.position,
      normal: hotspot.normal,
    })),
    detailUrl: currentRecord?.detailUrl || `Archive/item-viewer.html?id=${encodeURIComponent(recordId)}`,
  };

  if (!record.name || !record.subtitle || !record.description) {
    showFeedback('Name, short description, and archive description are required.', true);
    return;
  }
  if (!provinces.includes(record.province)
    || !['Artifact', 'Value'].includes(record.category)
    || (!availableModels.includes(record.modelPath)
      && !window.PasccahContent.isUploadedModelUrl(record.modelPath)
      && record.modelPath !== '')) {
    showFeedback('Choose a valid province and category, and upload a valid model if one is assigned.', true);
    return;
  }
  if (record.hotspots.length > 20
    || (record.hotspots.length > 0 && !record.modelPath)
    || record.hotspots.some((hotspot) => !hotspot.title
      || !hotspot.description
      || (hotspot.type !== 'number' && !hotspot.mediaUrl)
      || !Array.isArray(hotspot.position)
      || !Array.isArray(hotspot.normal))) {
    showFeedback('Each hotspot needs a title, information, a model position, and media for audio or video markers.', true);
    return;
  }
  if (record.viewerSections.length > 20
    || record.viewerSections.some((section) => !section.title || !section.content)) {
    showFeedback('Each viewer section needs a heading and content.', true);
    return;
  }

  try {
    await window.PasccahContent.save(record, Boolean(existingId));
    resetForm();
    await refreshRecords(false);
    showFeedback(existingId ? `${record.name} was updated.` : `${record.name} was added.`);
  } catch (error) {
    showFeedback(error instanceof Error ? error.message : 'Unable to save this archive item.', true);
  }
});

uploadModelButton.addEventListener('click', async () => {
  const file = modelFileInput.files?.[0];
  if (!file) {
    showFeedback('Choose a GLB model file to upload.', true);
    return;
  }

  uploadModelButton.disabled = true;
  try {
    const replacingModel = Boolean(modelPathInput.value);
    const uploaded = await window.PasccahContent.uploadModel(file, (percent) => {
      showFeedback(`Uploading ${file.name}… ${percent}%`);
    });
    await refreshRecords(false);
    if (replacingModel && uploaded.path !== modelPathInput.value) {
      hotspots = hotspots.map((hotspot) => ({
        ...hotspot,
        position: null,
        normal: null,
      }));
      activeHotspotIndex = hotspots.length ? 0 : null;
    }
    modelPathInput.value = uploaded.path;
    updateModelPathStatus();
    placingHotspotIndex = null;
    updateHotspotPreview();
    modelFileInput.value = '';
    showFeedback(replacingModel
      ? `${file.name} uploaded. Save changes to replace this item's model. Re-place its hotspots first.`
      : `${file.name} uploaded. Save the item to attach the model.`);
  } catch (error) {
    showFeedback(error instanceof Error ? error.message : 'Unable to upload this model.', true);
  } finally {
    uploadModelButton.disabled = false;
  }
});

undoButton.addEventListener('click', async () => {
  try {
    const restored = await window.PasccahContent.undo();
    await refreshRecords(false);
    showFeedback(`${restored.name} was restored.`);
  } catch (error) {
    showFeedback(error instanceof Error ? error.message : 'Unable to undo the deletion.', true);
  }
});

cancelButton.addEventListener('click', resetForm);
document.getElementById('search').addEventListener('input', () => refreshRecords());
document.getElementById('province-filter').addEventListener('change', () => refreshRecords());
refreshRecords();
window.setInterval(() => refreshRecords(false), 3000);
