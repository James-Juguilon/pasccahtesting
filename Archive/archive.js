const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
const panels = Array.from(document.querySelectorAll('.archive-panel'));
const province = document.querySelector('.archive-header h1').textContent.replace(/\s+Archive$/i, '').trim();
const notice = document.createElement('p');
let renderedRecords = '';

notice.className = 'archive-empty';
notice.setAttribute('role', 'alert');

function buildAlphabetFilters() {
  panels.forEach((panel) => {
    const items = Array.from(panel.querySelectorAll('.archive-item'));
    const alphabetBar = panel.querySelector('.alphabet-bar');
    const count = panel.querySelector('.item-count');
    const lettersWithItems = new Set(
      items.map((item) => item.querySelector('h4').textContent.trim().charAt(0).toUpperCase()),
    );
    count.textContent = `(${items.length})`;
    alphabetBar.replaceChildren();

    ['All', ...letters].forEach((letter) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'alphabet-button';
      button.textContent = letter;
      button.setAttribute('aria-pressed', String(letter === 'All'));
      button.disabled = letter !== 'All' && !lettersWithItems.has(letter);
      button.addEventListener('click', () => {
        alphabetBar.querySelectorAll('.alphabet-button').forEach((filter) => {
          filter.setAttribute('aria-pressed', String(filter === button));
        });
        items.forEach((item) => {
          const initial = item.querySelector('h4').textContent.trim().charAt(0).toUpperCase();
          item.hidden = letter !== 'All' && initial !== letter;
        });
        panel.querySelector('.archive-items').scrollTo({ top: 0, behavior: 'smooth' });
      });
      alphabetBar.append(button);
    });
  });
}

function getDetailHref(record) {
  const detailUrl = String(record.detailUrl || `item-viewer.html?id=${encodeURIComponent(record.id)}`);
  if (/^(?:\/)?(?:Archive\/)?item-viewer\.html(?:\?|$)/i.test(detailUrl)) {
    const query = detailUrl.split('?')[1];
    return `/Archive/item-viewer.html${query ? `?${query}` : `?id=${encodeURIComponent(record.id)}`}`;
  }

  if (/^https?:\/\//i.test(detailUrl)) return detailUrl;

  const legacyPath = detailUrl.match(/^(.+?) (Artifacts|Values)\/([^/]+)$/);
  if (legacyPath) {
    return `/Archive/${[legacyPath[1], legacyPath[2], legacyPath[3]]
      .map((segment) => encodeURIComponent(segment))
      .join('/')}`;
  }

  const [path, query] = detailUrl.replace(/^\/+/, '').split('?');
  const segments = path.split('/');
  const route = `/${segments.map((segment) => encodeURIComponent(segment)).join('/')}`;
  return query ? `${route}?${query}` : route;
}

function createCard(record) {
  const card = document.createElement('a');
  card.className = 'archive-item archive-item-link';
  card.href = getDetailHref(record);

  const header = document.createElement('div');
  header.className = 'archive-item-header';
  const title = document.createElement('h4');
  title.textContent = record.name;
  const subtitle = document.createElement('p');
  subtitle.textContent = record.subtitle;
  header.append(title, subtitle);

  const content = document.createElement('div');
  content.className = 'archive-item-content';
  const description = document.createElement('p');
  description.className = 'archive-item-description';
  description.textContent = record.description;
  const meta = document.createElement('div');
  meta.className = 'archive-item-meta';
  const provinceMeta = document.createElement('span');
  const provinceLabel = document.createElement('strong');
  provinceLabel.textContent = 'Province: ';
  provinceMeta.append(provinceLabel, document.createTextNode(record.province));
  const categoryMeta = document.createElement('span');
  const categoryLabel = document.createElement('strong');
  categoryLabel.textContent = 'Type: ';
  categoryMeta.append(categoryLabel, document.createTextNode(record.category));
  meta.append(provinceMeta, categoryMeta);
  const view = document.createElement('span');
  view.className = 'view-button';
  view.append(document.createTextNode('View Item '));
  const arrow = document.createElement('span');
  arrow.setAttribute('aria-hidden', 'true');
  arrow.textContent = '→';
  view.append(arrow);
  content.append(description, meta, view);
  card.append(header, content);
  return card;
}

function renderRecords(records) {
  ['Artifact', 'Value'].forEach((category) => {
    const list = document.querySelector(category === 'Artifact'
      ? '#artifacts-panel .archive-items'
      : '#values-panel .archive-items');
    const matchingRecords = records
      .filter((record) => record.province === province && record.category === category)
      .sort((a, b) => a.name.localeCompare(b.name));
    const cards = matchingRecords.map(createCard);
    if (cards.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'archive-empty';
      empty.textContent = `No ${category.toLowerCase()} have been added to the ${province} archive yet.`;
      cards.push(empty);
    }
    list.replaceChildren(...cards);
  });
  buildAlphabetFilters();
}

async function refreshArchive() {
  try {
    const records = await window.PasccahContent.getAll();
    const signature = JSON.stringify(records);
    if (signature !== renderedRecords) {
      renderRecords(records);
      renderedRecords = signature;
    }
    notice.remove();
  } catch (error) {
    console.error('Unable to load saved PASCCAH archive content:', error);
    notice.textContent = error instanceof Error
      ? `Archive updates are unavailable: ${error.message}`
      : 'Archive updates are unavailable. Check your connection and try again.';
    if (!notice.isConnected) document.querySelector('.archive-section').prepend(notice);
  }
}

function selectTab(selectedTab) {
  tabs.forEach((tab) => {
    const selected = tab === selectedTab;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
  });
}

tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => selectTab(tab));
  tab.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const direction = event.key === 'ArrowRight' ? 1 : -1;
      const nextTab = tabs[(index + direction + tabs.length) % tabs.length];
      selectTab(nextTab);
      nextTab.focus();
    }
  });
});

document.querySelectorAll('[data-scroll]').forEach((button) => {
  button.addEventListener('click', () => {
    const panel = button.closest('.archive-panel');
    const list = panel.querySelector('.archive-items');
    const direction = button.dataset.scroll === 'down' ? 1 : -1;
    list.scrollBy({ top: direction * list.clientHeight * 0.8, behavior: 'smooth' });
  });
});

refreshArchive();
window.setInterval(refreshArchive, 3000);
