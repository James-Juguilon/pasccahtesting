const itemId = new URLSearchParams(window.location.search).get('id');
const modelViewer = document.getElementById('artifact-viewer');
const fullscreenButton = document.getElementById('fullscreen-btn');
const loadingMessage = modelViewer.querySelector('.model-loading');
const viewerSectionsContainer = document.getElementById('viewer-sections');
let renderedRecord = '';

function renderRecord(record) {
  if (!record) {
    document.title = 'Archive item not found | PASCCAH';
    document.getElementById('item-name').textContent = 'Archive item not found';
    document.getElementById('item-description').textContent = 'This record may have been removed from the archive.';
    viewerSectionsContainer.replaceChildren();
    viewerSectionsContainer.hidden = true;
    window.PasccahContent.renderHotspots(modelViewer, []);
    modelViewer.hidden = true;
    fullscreenButton.hidden = true;
    document.getElementById('model-unavailable').hidden = true;
    return;
  }

  document.title = `${record.name} | PASCCAH`;
  document.getElementById('item-name').textContent = record.name;
  document.getElementById('item-subtitle').textContent = `${record.subtitle} · ${record.province} · ${record.category}`;
  const viewerDescription = document.getElementById('item-description');
  viewerDescription.textContent = record.viewerDescription || '';
  viewerDescription.hidden = !record.viewerDescription;
  window.PasccahContent.renderViewerSections(viewerSectionsContainer, record.viewerSections || []);
  document.getElementById('back-link').href = `/Archive/${encodeURIComponent(record.province)}/`;
  document.getElementById('back-link').textContent = `← Back to ${record.province} archive`;
  window.PasccahContent.renderHotspots(modelViewer, record.hotspots || []);
  modelViewer.hidden = !record.modelPath;
  fullscreenButton.hidden = !record.modelPath;
  document.getElementById('model-unavailable').hidden = Boolean(record.modelPath);
  if (record.modelPath) {
    modelViewer.src = window.PasccahContent.modelSource(record.modelPath, '/');
    modelViewer.alt = `3D model of ${record.name}`;
  }
}

async function refreshViewer() {
  try {
    const records = await window.PasccahContent.getAll();
    const record = records.find((entry) => entry.id === itemId) || null;
    const signature = JSON.stringify(record);
    if (signature !== renderedRecord) {
      renderRecord(record);
      renderedRecord = signature;
    }
  } catch (error) {
    console.error('Unable to load archive item:', error);
    document.getElementById('item-name').textContent = 'Archive unavailable';
    document.getElementById('item-description').textContent = error instanceof Error
      ? error.message
      : 'Check your connection and try again.';
  }
}

modelViewer.addEventListener('load', () => {
  loadingMessage.hidden = true;
});
modelViewer.addEventListener('error', () => {
  loadingMessage.textContent = 'The 3D artifact could not be loaded.';
});
function updateFullscreenButton() {
  fullscreenButton.textContent = document.fullscreenElement === modelViewer.parentElement
    ? 'Exit Fullscreen'
    : 'Toggle Fullscreen';
}

document.addEventListener('fullscreenchange', updateFullscreenButton);
updateFullscreenButton();

fullscreenButton.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement === modelViewer.parentElement) await document.exitFullscreen();
    else await modelViewer.parentElement.requestFullscreen();
  } catch (error) {
    console.error('Unable to toggle fullscreen mode:', error);
  }
});

refreshViewer();
window.setInterval(refreshViewer, 3000);
