/*
 * Site behaviour: theme, back-to-top, background field picker, and hover
 * previews on the work lists.
 */
(() => {
  "use strict";

  const LIGHT_THEME = "slate-blue";
  const DARK_THEME = "midnight-navy";
  const THEME_STORAGE_KEY = "site-theme";
  const FIELD_STORAGE_KEY = "site-field";
  const REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)");

  const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));

  function remember(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      /* Preferences still apply for the current visit without storage. */
    }
  }

  /* ---- Theme ------------------------------------------------------------ */

  function applyTheme(theme) {
    const isDark = theme === DARK_THEME;
    const label = isDark ? "Switch to light mode" : "Switch to dark mode";
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]').content = isDark ? "#111111" : "#FAF9F6";

    const button = document.querySelector("[data-theme-trigger]");
    button.setAttribute("aria-pressed", String(isDark));
    button.setAttribute("aria-label", label);
    button.setAttribute("title", label);

    /* Browsers repaint the tab icon reliably when the link element itself is
       replaced, not only when its href changes. */
    const icon = document.querySelector("[data-theme-icon]");
    const nextIcon = icon.cloneNode(true);
    nextIcon.href = isDark ? icon.dataset.dark : icon.dataset.light;
    icon.replaceWith(nextIcon);

    /* Keep the giscus discussion frame in the same light or dark theme. */
    document.querySelector("iframe.giscus-frame")?.contentWindow.postMessage(
      { giscus: { setConfig: { theme: isDark ? "noborder_dark" : "noborder_light" } } },
      "https://giscus.app"
    );

    remember(THEME_STORAGE_KEY, theme);
    emit("site-theme-change", { theme });
  }

  function initializeTheme() {
    applyTheme(document.documentElement.dataset.theme === DARK_THEME ? DARK_THEME : LIGHT_THEME);
    document.querySelector("[data-theme-trigger]").addEventListener("click", () => {
      applyTheme(document.documentElement.dataset.theme === DARK_THEME ? LIGHT_THEME : DARK_THEME);
    });
  }

  /* ---- Article back-to-top control -------------------------------------- */

  function initializeBackToTop() {
    const button = document.querySelector("[data-back-to-top]");
    if (!button) return;
    const control = button.closest(".back-to-top-wrap") || button;

    const updateVisibility = () => {
      control.classList.toggle("is-visible", window.scrollY > window.innerHeight * .65);
    };

    button.addEventListener("click", () => {
      window.scrollTo({
        top: 0,
        behavior: REDUCED_MOTION.matches ? "auto" : "smooth"
      });
    });

    const sentinel = document.querySelector(".back-to-top-sentinel");
    if (sentinel && "IntersectionObserver" in window) {
      const observer = new IntersectionObserver(([entry]) => {
        control.classList.toggle("is-visible", !entry.isIntersecting);
      });
      observer.observe(sentinel);
    } else {
      window.addEventListener("scroll", updateVisibility, { passive: true });
      document.addEventListener("scroll", updateVisibility, { passive: true, capture: true });
      updateVisibility();
      window.setInterval(updateVisibility, 250);
    }
    window.addEventListener("hashchange", updateVisibility);
    window.addEventListener("pageshow", updateVisibility);
  }

  /* ---- Background field picker ------------------------------------------- */

  function initializeFieldPicker() {
    const picker = document.querySelector("[data-field-picker]");
    const fields = window.SITE_FIELDS;
    if (!picker || !fields) return;

    const trigger = picker.querySelector("[data-field-trigger]");
    const menu = picker.querySelector("[data-field-menu]");
    const mark = picker.querySelector("[data-field-mark]");
    const current = picker.querySelector("[data-field-current]");

    menu.replaceChildren(...Object.entries(fields).map(([name, field]) => {
      const option = document.createElement("button");
      option.type = "button";
      option.role = "menuitemradio";
      option.dataset.fieldOption = name;
      option.innerHTML = `<span aria-hidden="true">${field.mark}</span><span>${field.label}</span>`;
      return option;
    }));

    function apply(name, { save = true } = {}) {
      const field = fields[name] ? name : Object.keys(fields)[0];
      document.documentElement.dataset.field = field;
      if (mark) mark.textContent = fields[field].mark;
      if (current) current.textContent = fields[field].label;
      menu.querySelectorAll("[data-field-option]").forEach((option) => {
        option.setAttribute("aria-checked", String(option.dataset.fieldOption === field));
      });
      if (save) remember(FIELD_STORAGE_KEY, field);
      emit("site-field-change", { field });
    }

    function close({ focus = false } = {}) {
      menu.hidden = true;
      trigger.setAttribute("aria-expanded", "false");
      if (focus) trigger.focus();
    }

    trigger.addEventListener("click", () => {
      const open = menu.hidden;
      menu.hidden = !open;
      trigger.setAttribute("aria-expanded", String(open));
      if (open) menu.querySelector('[aria-checked="true"]')?.focus();
    });
    menu.addEventListener("click", (event) => {
      const option = event.target.closest("[data-field-option]");
      if (!option) return;
      apply(option.dataset.fieldOption);
      close({ focus: true });
    });
    document.addEventListener("pointerdown", (event) => {
      if (!menu.hidden && !picker.contains(event.target)) close();
    });
    picker.addEventListener("keydown", (event) => {
      if (event.key === "Escape") close({ focus: true });
    });

    apply(document.documentElement.dataset.field, { save: false });
  }

  /* ---- Hover previews ---------------------------------------------------- */

  /* Lists stay text-only. On wide screens with a pointer, hovering an entry
     shows a small card to the right of the column: an article's hero image,
     title and summary, or a paper's first page. */
  function initializePreviews() {
    const items = [...document.querySelectorAll("[data-preview-title]")];
    const wide = window.matchMedia("(min-width: 1100px) and (hover: hover)");
    if (!items.length) return;

    const card = document.createElement("aside");
    card.className = "preview-card";
    card.setAttribute("aria-hidden", "true");
    card.innerHTML = '<div class="preview-card-media"><img alt=""></div>'
      + '<div class="preview-card-body"><p class="preview-card-meta"></p>'
      + '<p class="preview-card-title"></p><p class="preview-card-text"></p></div>';
    document.body.append(card);
    /* A screenshot that is not there yet leaves the text card on its own. */
    card.querySelector("img").addEventListener("error", (event) => {
      event.currentTarget.closest(".preview-card-media").hidden = true;
    });
    const media = card.querySelector(".preview-card-media");
    const image = card.querySelector("img");
    const parts = ["meta", "title", "text"].map((name) => [name, card.querySelector(`.preview-card-${name}`)]);

    /* Warm the cache so the image is ready by the time a row is hovered. */
    items.forEach((item) => {
      if (item.dataset.previewImage) new Image().src = item.dataset.previewImage;
    });

    let hideTimer = 0;
    const show = (item) => {
      if (!wide.matches) return;
      window.clearTimeout(hideTimer);
      const { previewImage, previewKind } = item.dataset;
      media.hidden = !previewImage;
      if (previewImage) {
        image.hidden = false;
        image.src = previewImage;
      }
      card.dataset.kind = previewKind || "article";
      parts.forEach(([name, element]) => {
        const value = item.dataset[`preview${name[0].toUpperCase()}${name.slice(1)}`] || "";
        element.textContent = value;
        element.hidden = !value;
      });

      /* One fixed place for every entry: the right of the column, level
         with the start of the list, and pinned near the top once the list
         scrolls under it. Only the content changes between entries. */
      const main = item.closest("main");
      const column = main.getBoundingClientRect();
      /* Level with the page title (or the intro line on the home page). */
      const list = main.querySelector(".index-title, .index-intro") || main;
      card.style.left = `${main.closest(".index-layout").getBoundingClientRect().right - card.offsetWidth}px`;
      card.style.top = `${Math.max(32, list.getBoundingClientRect().top + 4)}px`;
      if (card.classList.contains("is-visible")) {
        card.classList.remove("is-swapping");
        void card.offsetWidth;
        card.classList.add("is-swapping");
      }
      card.classList.add("is-visible");
    };
    /* A short grace period lets the pointer move between rows without the
       card disappearing and reappearing. */
    const hide = () => {
      hideTimer = window.setTimeout(() => card.classList.remove("is-visible"), 180);
    };

    items.forEach((item) => {
      item.addEventListener("pointerenter", () => show(item));
      item.addEventListener("pointerleave", hide);
    });
    window.addEventListener("scroll", () => {
      if (!card.classList.contains("is-visible")) return;
      const list = document.querySelector(".index-main .index-title, .index-main .index-intro");
      if (list) card.style.top = `${Math.max(32, list.getBoundingClientRect().top + 4)}px`;
    }, { passive: true });
  }

  /* ---- Startup ----------------------------------------------------------- */

  initializeTheme();
  initializeBackToTop();
  initializeFieldPicker();
  initializePreviews();

  // External links and files (PDFs etc.) open in a new tab; site pages stay in place.
  function isExternal(link) {
    if (!/^https?:$/.test(link.protocol)) return false;
    if (link.origin !== location.origin) return true;
    if (/^\/(convolution|interpretability|unet)-demo\//.test(link.pathname)) return true;
    return /\.(pdf|png|jpe?g|webp|svg|zip)$/i.test(link.pathname);
  }
  function markExternalLinks(root) {
    root.querySelectorAll("a[href]").forEach(function (link) {
      if (link.hasAttribute("target") || !isExternal(link)) return;
      link.target = "_blank";
      link.rel = (link.rel + " noopener noreferrer").trim();
    });
  }
  markExternalLinks(document);
  new MutationObserver(function (records) {
    records.forEach(function (r) {
      r.addedNodes.forEach(function (n) { if (n.nodeType === 1) markExternalLinks(n.parentNode || n); });
    });
  }).observe(document.body, { childList: true, subtree: true });
})();
