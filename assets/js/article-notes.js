/*
 * Reader notes: select text in an article, add a note, and it appears beside
 * the paragraph in the right margin (or in a popover on narrow screens).
 *
 * Notes live only in this browser (localStorage, one list per article). Each
 * one is anchored by the quoted text plus a little context on either side
 * (the W3C Web Annotation "text quote" idea), so notes survive small edits
 * to the article; a note whose text can no longer be found is kept, unplaced.
 */
(() => {
  "use strict";

  const article = document.querySelector(".article-content");
  if (!article) return;

  const KEY = `article-notes:${location.pathname}`;
  const CONTEXT = 32;
  const SKIP = "script, style, button, textarea, svg, mjx-container, .MathJax, .katex, .note-ui";
  const wide = window.matchMedia("(min-width: 1280px)");

  let notes = load();
  let editing = null;

  /* ---- Storage ----------------------------------------------------------- */

  function load() {
    try {
      return JSON.parse(localStorage.getItem(KEY)) || [];
    } catch {
      return [];
    }
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(notes));
    } catch {
      /* Private mode or full storage: notes last for this visit only. */
    }
  }

  /* ---- Text anchoring -------------------------------------------------------- */

  function textIndex() {
    const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => (node.parentElement?.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
    });
    const nodes = [];
    let text = "";
    while (walker.nextNode()) {
      const node = walker.currentNode;
      nodes.push({ node, start: text.length });
      text += node.nodeValue;
    }
    return { nodes, text };
  }

  function offsetOf(index, container, offset) {
    if (container.nodeType !== Node.TEXT_NODE) {
      const range = document.createRange();
      range.selectNodeContents(article);
      range.setEnd(container, offset);
      /* Count the indexed text that precedes this boundary. */
      const before = range.cloneContents();
      const walker = document.createTreeWalker(before, NodeFilter.SHOW_TEXT);
      let length = 0;
      while (walker.nextNode()) {
        if (!walker.currentNode.parentElement?.closest(SKIP)) length += walker.currentNode.nodeValue.length;
      }
      return length;
    }
    const entry = index.nodes.find((item) => item.node === container);
    return entry ? entry.start + offset : -1;
  }

  function quoteFromRange(range) {
    const index = textIndex();
    let start = offsetOf(index, range.startContainer, range.startOffset);
    let end = offsetOf(index, range.endContainer, range.endOffset);
    if (start < 0 || end <= start) return null;
    /* Drop the stray spaces a drag-selection usually picks up at its ends. */
    while (start < end && /\s/.test(index.text[start])) start += 1;
    while (end > start && /\s/.test(index.text[end - 1])) end -= 1;
    const exact = index.text.slice(start, end);
    if (!exact.trim()) return null;
    return {
      exact,
      prefix: index.text.slice(Math.max(0, start - CONTEXT), start),
      suffix: index.text.slice(end, end + CONTEXT)
    };
  }

  function locate(text, quote) {
    const exact = quote.exact;
    const full = text.indexOf(quote.prefix + exact + quote.suffix);
    if (full !== -1) return full + quote.prefix.length;
    /* Otherwise score every occurrence by how much context still matches. */
    let best = -1;
    let bestScore = -1;
    for (let at = text.indexOf(exact); at !== -1; at = text.indexOf(exact, at + 1)) {
      let score = 0;
      while (score < quote.prefix.length && text[at - 1 - score] === quote.prefix[quote.prefix.length - 1 - score]) score += 1;
      let after = 0;
      while (after < quote.suffix.length && text[at + exact.length + after] === quote.suffix[after]) after += 1;
      if (score + after > bestScore) {
        bestScore = score + after;
        best = at;
      }
    }
    return best;
  }

  function wrap(start, end, id) {
    const { nodes } = textIndex();
    const hits = nodes.filter(({ node, start: s }) => s < end && s + node.nodeValue.length > start);
    for (let i = hits.length - 1; i >= 0; i -= 1) {
      let { node } = hits[i];
      const s = hits[i].start;
      const a = Math.max(0, start - s);
      const b = Math.min(node.nodeValue.length, end - s);
      if (b <= a || !node.nodeValue.slice(a, b).trim()) continue;
      if (b < node.nodeValue.length) node.splitText(b);
      if (a > 0) node = node.splitText(a);
      const mark = document.createElement("mark");
      mark.className = "note-highlight";
      mark.dataset.noteId = id;
      mark.tabIndex = -1;
      node.replaceWith(mark);
      mark.append(node);
    }
  }

  function unwrapAll() {
    article.querySelectorAll("mark.note-highlight").forEach((mark) => {
      const parent = mark.parentNode;
      mark.replaceWith(...mark.childNodes);
      parent.normalize();
    });
  }

  /* ---- Interface ------------------------------------------------------------- */

  const rail = document.createElement("aside");
  rail.className = "note-ui note-rail";
  rail.setAttribute("aria-label", "Your notes");
  document.body.append(rail);

  const addButton = document.createElement("button");
  addButton.type = "button";
  addButton.className = "note-ui note-add";
  addButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/></svg><span>Add note</span>';
  addButton.hidden = true;
  document.body.append(addButton);

  const popover = document.createElement("div");
  popover.className = "note-ui note-popover";
  popover.hidden = true;
  document.body.append(popover);

  function cardFor(note) {
    const card = document.createElement("article");
    card.className = "note-card";
    card.dataset.noteId = note.id;
    card.innerHTML = `
      <blockquote class="note-quote"></blockquote>
      <p class="note-text"></p>
      <textarea class="note-input" rows="3" placeholder="Write a note…" aria-label="Note"></textarea>
      <div class="note-actions">
        <button type="button" data-note-action="edit">Edit</button>
        <button type="button" data-note-action="delete">Delete</button>
        <button type="button" data-note-action="save" class="note-save">Save</button>
      </div>`;
    card.querySelector(".note-quote").textContent = note.exact.length > 90 ? `${note.exact.slice(0, 88).trim()}…` : note.exact;
    card.querySelector(".note-text").textContent = note.text;
    return card;
  }

  function render() {
    unwrapAll();
    const { text } = textIndex();
    const placed = [];
    notes.forEach((note) => {
      const at = locate(text, note);
      note.orphan = at === -1;
      if (note.orphan) return;
      placed.push({ note, start: at, end: at + note.exact.length });
    });
    /* Wrap from the end so earlier offsets stay valid. */
    placed.sort((a, b) => b.start - a.start).forEach(({ note, start, end }) => wrap(start, end, note.id));
    rail.replaceChildren(...notes.filter((note) => !note.orphan).map(cardFor));
    if (editing) openEditor(editing);
    position();
  }

  function position() {
    if (!wide.matches) {
      rail.hidden = true;
      return;
    }
    rail.hidden = false;
    const bounds = article.getBoundingClientRect();
    rail.style.left = `${bounds.right + scrollX + 48}px`;
    let floor = 0;
    const cards = [...rail.children].map((card) => {
      const mark = article.querySelector(`mark[data-note-id="${card.dataset.noteId}"]`);
      return { card, top: mark ? mark.getBoundingClientRect().top + scrollY : 0 };
    }).sort((a, b) => a.top - b.top);
    cards.forEach(({ card, top }) => {
      const y = Math.max(top, floor);
      card.style.top = `${y}px`;
      floor = y + card.offsetHeight + 12;
    });
  }

  function setActive(id) {
    document.querySelectorAll(".note-highlight, .note-card").forEach((element) => {
      element.classList.toggle("is-active", Boolean(id) && element.dataset.noteId === id);
    });
  }

  function openEditor(id) {
    editing = id;
    const note = notes.find((item) => item.id === id);
    const card = wide.matches ? rail.querySelector(`[data-note-id="${id}"]`) : showPopover(id);
    if (!card || !note) return;
    card.classList.add("is-editing");
    const input = card.querySelector(".note-input");
    input.value = note.text;
    input.focus();
    setActive(id);
    position();
  }

  function commit(card) {
    const id = card.dataset.noteId;
    const note = notes.find((item) => item.id === id);
    if (!note) return;
    const value = card.querySelector(".note-input").value.trim();
    editing = null;
    if (!value) {
      remove(id);
      return;
    }
    note.text = value;
    note.updated = new Date().toISOString();
    save();
    hidePopover();
    render();
    setActive(id);
  }

  function remove(id) {
    notes = notes.filter((item) => item.id !== id);
    if (editing === id) editing = null;
    save();
    hidePopover();
    render();
  }

  function showPopover(id) {
    const note = notes.find((item) => item.id === id);
    const mark = article.querySelector(`mark[data-note-id="${id}"]`);
    if (!note || !mark) return null;
    const card = cardFor(note);
    popover.replaceChildren(card);
    popover.hidden = false;
    const rect = mark.getBoundingClientRect();
    const width = Math.min(320, innerWidth - 32);
    popover.style.width = `${width}px`;
    popover.style.left = `${Math.min(Math.max(16, rect.left + scrollX), scrollX + innerWidth - width - 16)}px`;
    popover.style.top = `${rect.bottom + scrollY + 10}px`;
    setActive(id);
    return card;
  }

  function hidePopover() {
    popover.hidden = true;
    popover.replaceChildren();
  }

  /* ---- Selection → "Add note" ------------------------------------------------- */

  function currentRange() {
    const selection = getSelection();
    if (!selection.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    if (!article.contains(range.commonAncestorContainer)) return null;
    return range;
  }

  function placeAddButton() {
    const range = currentRange();
    if (!range || !range.toString().trim()) {
      addButton.hidden = true;
      return;
    }
    const rect = range.getBoundingClientRect();
    addButton.hidden = false;
    const width = addButton.offsetWidth;
    addButton.style.left = `${Math.max(8, rect.left + rect.width / 2 - width / 2 + scrollX)}px`;
    addButton.style.top = `${rect.top + scrollY - addButton.offsetHeight - 10}px`;
  }

  let selectionTimer = 0;
  document.addEventListener("selectionchange", () => {
    window.clearTimeout(selectionTimer);
    selectionTimer = window.setTimeout(placeAddButton, 120);
  });

  addButton.addEventListener("pointerdown", (event) => event.preventDefault());
  addButton.addEventListener("click", () => {
    const range = currentRange();
    const quote = range && quoteFromRange(range);
    addButton.hidden = true;
    if (!quote) return;
    const note = { id: `n${Date.now().toString(36)}`, ...quote, text: "", created: new Date().toISOString() };
    notes.push(note);
    getSelection().removeAllRanges();
    editing = note.id;
    render();
  });

  /* ---- Events ------------------------------------------------------------------ */

  function onCardClick(event) {
    const card = event.target.closest(".note-card");
    if (!card) return;
    const action = event.target.closest("[data-note-action]")?.dataset.noteAction;
    if (action === "edit") openEditor(card.dataset.noteId);
    else if (action === "delete") remove(card.dataset.noteId);
    else if (action === "save") commit(card);
    else if (!card.classList.contains("is-editing")) {
      article.querySelector(`mark[data-note-id="${card.dataset.noteId}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
      setActive(card.dataset.noteId);
    }
  }

  function onCardKey(event) {
    const card = event.target.closest(".note-card");
    if (!card || !event.target.matches(".note-input")) return;
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      commit(card);
    } else if (event.key === "Escape") {
      const note = notes.find((item) => item.id === card.dataset.noteId);
      editing = null;
      if (note && !note.text) remove(note.id);
      else {
        hidePopover();
        render();
      }
    }
  }

  [rail, popover].forEach((element) => {
    element.addEventListener("click", onCardClick);
    element.addEventListener("keydown", onCardKey);
  });

  rail.addEventListener("pointerover", (event) => {
    const card = event.target.closest(".note-card");
    if (card && !editing) setActive(card.dataset.noteId);
  });

  article.addEventListener("click", (event) => {
    const mark = event.target.closest("mark.note-highlight");
    if (!mark || !getSelection().isCollapsed) return;
    if (wide.matches) {
      setActive(mark.dataset.noteId);
      rail.querySelector(`[data-note-id="${mark.dataset.noteId}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } else {
      showPopover(mark.dataset.noteId);
    }
  });

  document.addEventListener("pointerdown", (event) => {
    if (event.target.closest(".note-ui, mark.note-highlight")) return;
    if (!popover.hidden) hidePopover();
    if (!editing) setActive(null);
  });

  new ResizeObserver(() => position()).observe(article);
  wide.addEventListener("change", () => {
    hidePopover();
    position();
  });
  window.addEventListener("load", position);
  /* MathJax typesets after load and changes the text layout. */
  window.MathJax?.startup?.promise?.then(render);

  render();
})();
