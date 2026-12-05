import './titleAnimation.css';

const MATCH = /premier|প্রিম/i;
const YEAR = /2027|২০২৭/;
const ATTR = 'data-bpl-title';
const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT']);

let current: HTMLElement | null = null;
let lastText = '';

function findTitle(): HTMLElement | null {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const parent = n.parentElement;
    if (!parent || SKIP.has(parent.tagName)) continue;
    if (!MATCH.test(n.textContent ?? '')) continue;

    let el: HTMLElement = parent;
    while (
      !YEAR.test(el.textContent ?? '') &&
      el.parentElement &&
      el.parentElement !== document.body &&
      (el.parentElement.textContent ?? '').length < 60
    ) {
      el = el.parentElement;
    }
    return el;
  }
  return null;
}

function update() {
  if (current?.isConnected && current.textContent === lastText) return;

  const el = current?.isConnected ? current : findTitle();
  if (!el) return;

  if (el !== current) {
    current?.removeAttribute(ATTR);
    current = el;
  }
  lastText = el.textContent ?? '';

  // Restart the animation when the language changes
  el.removeAttribute(ATTR);
  el.getBoundingClientRect();
  el.setAttribute(ATTR, '');
}

let queued = false;
new MutationObserver(() => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    update();
  });
}).observe(document.body, { childList: true, subtree: true, characterData: true });

update();
