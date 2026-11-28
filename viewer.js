import './content-store.js';

const pageName = decodeURIComponent(window.location.pathname.split('/').pop() || '').replace(/\.html$/i, '');
const infoSidebar = document.querySelector('.info-sidebar');
const contentSection = document.querySelector('.content-section');
const originalViewerNodes = Array.from(contentSection.childNodes)
  .filter((node) => !(node.nodeType === Node.ELEMENT_NODE && node.hasAttribute('data-api-error')))
  .map((node) => node.cloneNode(true));
let renderedRecord = '';

async function refreshViewerContent() {
  try {
    const records = await window.PasccahContent.getAll();
    const record = records.find((entry) => entry.id === pageName) || null;
    const signature = JSON.stringify(record);
    if (signature === renderedRecord) return;
    renderedRecord = signature;

    if (!record) {
      document.title = 'Item removed from archive | PASCCAH';
      infoSidebar.querySelector('h1').textContent = 'Item removed from archive';
      infoSidebar.querySelector('.meta-item').textContent = 'This item is no longer in the collection.';
      const missingModelViewer = document.getElementById('artifact-viewer');
      window.PasccahContent.renderHotspots(missingModelViewer, []);
      missingModelViewer.hidden = true;
      document.getElementById('fullscreen-btn').hidden = true;
      return;
    }

    document.title = `${record.name} | PASCCAH`;
    infoSidebar.querySelector('h1').textContent = record.name;
    infoSidebar.querySelector('.meta-item').textContent = record.subtitle;
    const backLink = infoSidebar.querySelector('.back-link');
    backLink.href = `../Archives/${record.province.toLowerCase().replaceAll(' ', '-')}-archive.html`;
    backLink.textContent = `← Back to ${record.province} Archive`;

    const summary = document.createElement('p');
    summary.dataset.archiveSummary = '';
    summary.textContent = record.description;
    const originalInstructions = originalViewerNodes.find(
      (node) => node.nodeType === Node.ELEMENT_NODE && node.matches('.viewer-instructions'),
    );
    const viewerSections = record.viewerSections || [];
    if (record.viewerDescription || viewerSections.length > 0) {
      const viewerContent = originalInstructions ? [originalInstructions.cloneNode(true), summary] : [summary];
      if (record.viewerDescription) {
        const viewerDescription = document.createElement('p');
        viewerDescription.textContent = record.viewerDescription;
        viewerContent.push(viewerDescription);
      }
      const sectionsContainer = document.createElement('div');
      sectionsContainer.className = 'viewer-sections';
      window.PasccahContent.renderViewerSections(sectionsContainer, viewerSections);
      viewerContent.push(sectionsContainer);
      contentSection.replaceChildren(...viewerContent);
    } else {
      contentSection.replaceChildren(...originalViewerNodes.map((node) => node.cloneNode(true)));
      const currentInstructions = contentSection.querySelector('.viewer-instructions');
      if (currentInstructions) currentInstructions.after(summary);
      else contentSection.prepend(summary);
    }

    const modelViewer = document.getElementById('artifact-viewer');
    window.PasccahContent.renderHotspots(modelViewer, record.hotspots || []);
    modelViewer.hidden = !record.modelPath;
    document.getElementById('fullscreen-btn').hidden = !record.modelPath;
    if (record.modelPath) {
      modelViewer.src = `../${record.modelPath.split('/').map(encodeURIComponent).join('/')}`;
      modelViewer.alt = `3D model of ${record.name}`;
    }
  } catch (error) {
    console.error('Unable to load archive item:', error);
    let errorMessage = contentSection.querySelector('[data-api-error]');
    if (!errorMessage) {
      errorMessage = document.createElement('p');
      errorMessage.dataset.apiError = '';
      errorMessage.setAttribute('role', 'alert');
      contentSection.prepend(errorMessage);
    }
    errorMessage.textContent = error instanceof Error ? error.message : 'Archive server unavailable.';
  }
}

const viewer = document.getElementById('artifact-viewer');
const fullscreenBtn = document.getElementById('fullscreen-btn');
const loadingMessage = viewer.querySelector('.model-loading');


viewer.querySelectorAll('.model-hotspot').forEach((hotspot) => {
  hotspot.setAttribute('aria-expanded', 'false');
  hotspot.addEventListener('click', () => {
    const isExpanded = !hotspot.classList.contains('is-expanded');
    viewer.querySelectorAll('.model-hotspot').forEach((otherHotspot) => {
      otherHotspot.classList.remove('is-expanded');
      otherHotspot.setAttribute('aria-expanded', 'false');
    });

    hotspot.classList.toggle('is-expanded', isExpanded);
    hotspot.setAttribute('aria-expanded', String(isExpanded));

    const audioId = hotspot.dataset.audio;
    if (audioId && isExpanded) {
      const audio = document.getElementById(audioId);
      if (audio) {
        audio.currentTime = 0;
        audio.play().catch((error) => {
          console.error('Unable to play hotspot audio:', error);
        });
      }
    }
  });
});


function handleViewerLoad() {
  loadingMessage.hidden = true;
}


viewer.addEventListener('load', handleViewerLoad);
if (viewer.loaded) {
  handleViewerLoad();
}


viewer.addEventListener('error', () => {
  loadingMessage.textContent = 'The 3D artifact could not be loaded.';
});


fullscreenBtn.addEventListener('click', async () => {
  try {
    if (!document.fullscreenElement) {
      await viewer.parentElement.requestFullscreen();
    } else {
      await document.exitFullscreen();
    }
  } catch (error) {
    console.error('Unable to toggle fullscreen mode:', error);
  }
});

refreshViewerContent();
window.setInterval(refreshViewerContent, 3000);
