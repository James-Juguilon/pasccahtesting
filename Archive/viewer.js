import '../content-store.js';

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
    backLink.href = `/Archive/${encodeURIComponent(record.province)}/`;
    backLink.textContent = `← Back to ${record.province} Archive`;

    const summary = record.viewerDescription ? document.createElement('p') : null;
    if (summary) {
      summary.dataset.viewerDescription = '';
      summary.textContent = record.viewerDescription;
    }
    const originalInstructions = originalViewerNodes.find(
      (node) => node.nodeType === Node.ELEMENT_NODE && node.matches('.viewer-instructions'),
    );
    const viewerSections = record.viewerSections || [];
    if (viewerSections.length > 0) {
      const viewerContent = originalInstructions ? [originalInstructions.cloneNode(true)] : [];
      if (summary) viewerContent.push(summary);
      const sectionsContainer = document.createElement('div');
      sectionsContainer.className = 'viewer-sections';
      window.PasccahContent.renderViewerSections(sectionsContainer, viewerSections);
      viewerContent.push(sectionsContainer);
      contentSection.replaceChildren(...viewerContent);
    } else {
      contentSection.replaceChildren(...originalViewerNodes.map((node) => node.cloneNode(true)));
      const currentInstructions = contentSection.querySelector('.viewer-instructions');
      if (summary) {
        if (currentInstructions) currentInstructions.after(summary);
        else contentSection.prepend(summary);
      }
    }

    const modelViewer = document.getElementById('artifact-viewer');
    window.PasccahContent.renderHotspots(modelViewer, record.hotspots || []);
    modelViewer.hidden = !record.modelPath;
    document.getElementById('fullscreen-btn').hidden = !record.modelPath;
    if (record.modelPath) {
      modelViewer.src = window.PasccahContent.modelSource(record.modelPath, '../../../');
      modelViewer.alt = `3D model of ${record.name}`;
      syncHotspotVisibility();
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
  hotspot.dataset.visibilityAttribute = 'visible';
});

function getHotspotMarkerCenter(hotspot) {
  const marker = hotspot.querySelector('.hotspot-number, .hotspot-symbol');
  const bounds = marker?.getBoundingClientRect() || hotspot.getBoundingClientRect();
  return {
    x: bounds.left + bounds.width / 2,
    y: bounds.top + bounds.height / 2,
  };
}

function getHotspotHitBounds(hotspot) {
  if (!hotspot.classList.contains('is-expanded')) {
    return hotspot.getBoundingClientRect();
  }

  const center = getHotspotMarkerCenter(hotspot);
  return {
    left: center.x - 22,
    right: center.x + 22,
    top: center.y - 22,
    bottom: center.y + 22,
  };
}

function findHotspotAtPoint(x, y) {
  const labelsAtPoint = new Set(
    [...viewer.querySelectorAll('.hotspot-label')]
      .filter((label) => {
        if (!label.closest('.model-hotspot')?.hasAttribute('data-visible')) return false;
        if (getComputedStyle(label).display === 'none') return false;
        const bounds = label.getBoundingClientRect();
        return x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
      })
      .map((label) => label.closest('.model-hotspot'))
      .filter(Boolean),
  );

  const candidates = [...viewer.querySelectorAll('.model-hotspot[data-visible]')]
    .map((hotspot) => ({ hotspot, bounds: getHotspotHitBounds(hotspot) }))
    .filter(({ hotspot }) => {
      if (!labelsAtPoint.has(hotspot)) return true;
      const marker = hotspot.querySelector('.hotspot-number, .hotspot-symbol');
      const bounds = marker?.getBoundingClientRect();
      return bounds
        && x >= bounds.left && x <= bounds.right
        && y >= bounds.top && y <= bounds.bottom;
    })
    .filter(({ bounds }) => (
      x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom
    ));

  return candidates.reduce((nearest, candidate) => {
    const center = getHotspotMarkerCenter(candidate.hotspot);
    const distance = Math.hypot(x - center.x, y - center.y);
    return distance < nearest.distance ? { hotspot: candidate.hotspot, distance } : nearest;
  }, { hotspot: null, distance: Infinity }).hotspot;
}

function syncHotspotVisibility() {
  window.requestAnimationFrame(() => {
    if (!viewer.loaded) return;
    viewer.querySelectorAll('.model-hotspot').forEach((hotspot) => {
      const state = viewer.queryHotspot(hotspot.slot);
      hotspot.toggleAttribute('data-visible', Boolean(state?.facingCamera));
    });
  });
}

let hotspotPointerStart = null;
viewer.addEventListener('pointerdown', (event) => {
  if (!window.matchMedia('(max-width: 768px)').matches) return;
  if (hotspotPointerStart && event.pointerId !== hotspotPointerStart.id) {
    hotspotPointerStart = null;
    return;
  }
  if (!event.isPrimary || event.button !== 0) return;
  if (event.composedPath().some((node) => (
    node instanceof Element && (
      node.matches('.model-hotspot, .ar-button, .model-loading, .hotspot-media, audio, video')
    )
  ))) return;

  hotspotPointerStart = { id: event.pointerId, x: event.clientX, y: event.clientY };
}, true);

viewer.addEventListener('pointerup', (event) => {
  if (!hotspotPointerStart || event.pointerId !== hotspotPointerStart.id) return;
  const start = hotspotPointerStart;
  hotspotPointerStart = null;

  if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) return;

  const hotspot = findHotspotAtPoint(event.clientX, event.clientY);
  if (!hotspot) return;

  const activationTarget = hotspot.matches('button')
    ? hotspot
    : hotspot.querySelector('.hotspot-marker');
  activationTarget?.click();
}, true);

viewer.addEventListener('pointercancel', () => {
  hotspotPointerStart = null;
}, true);

viewer.querySelectorAll('.model-hotspot').forEach((hotspot) => {
  hotspot.setAttribute('aria-expanded', 'false');
  hotspot.addEventListener('hotspot-visibility', (event) => {
    hotspot.toggleAttribute('data-visible', Boolean(event.detail.visible));
    if (event.detail.visible) return;
    hotspot.classList.remove('is-expanded');
    hotspot.setAttribute('aria-expanded', 'false');
  });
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
  viewer.querySelectorAll('.model-hotspot').forEach((hotspot) => {
    const state = viewer.queryHotspot(hotspot.slot);
    hotspot.toggleAttribute('data-visible', Boolean(state?.facingCamera));
  });
}


viewer.addEventListener('load', handleViewerLoad);
if (viewer.loaded) {
  handleViewerLoad();
}


viewer.addEventListener('error', () => {
  loadingMessage.textContent = 'The 3D artifact could not be loaded.';
});

function updateFullscreenButton() {
  fullscreenBtn.textContent = document.fullscreenElement === viewer.parentElement
    ? 'Exit Fullscreen'
    : 'Toggle Fullscreen';
}

document.addEventListener('fullscreenchange', updateFullscreenButton);
updateFullscreenButton();

fullscreenBtn.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement === viewer.parentElement) {
      await document.exitFullscreen();
    } else {
      await viewer.parentElement.requestFullscreen();
    }
  } catch (error) {
    console.error('Unable to toggle fullscreen mode:', error);
  }
});

refreshViewerContent();
window.setInterval(refreshViewerContent, 3000);
