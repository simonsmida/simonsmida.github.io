/*
 * Site behaviour: theme toggle, article back-to-top, background field picker,
 * hover previews on work lists, and external link handling.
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

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = isDark ? "#12161c" : "#FAF9F6";

    const button = document.querySelector("[data-theme-trigger]");
    if (button) {
      button.setAttribute("aria-pressed", String(isDark));
      button.setAttribute("aria-label", label);
      button.setAttribute("title", label);
    }

    /* Browsers repaint the tab icon reliably when the link element itself is
       replaced, not only when its href changes. */
    const icon = document.querySelector("[data-theme-icon]");
    if (icon) {
      const nextIcon = icon.cloneNode(true);
      nextIcon.href = isDark ? icon.dataset.dark : icon.dataset.light;
      icon.replaceWith(nextIcon);
    }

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
    const button = document.querySelector("[data-theme-trigger]");
    if (!button) return;
    button.addEventListener("click", () => {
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
      updateVisibility();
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
    if (!trigger || !menu) return;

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

    const media = card.querySelector(".preview-card-media");
    const image = card.querySelector("img");
    image.addEventListener("error", () => { media.hidden = true; });
    const parts = ["meta", "title", "text"].map((name) => [name, card.querySelector(`.preview-card-${name}`)]);

    /* Warm and decode the cache on wide pointer screens during idle time. */
    const preloadedImages = new Map();
    let preloaded = false;
    const warmPreviews = () => {
      if (preloaded || !wide.matches) return;
      preloaded = true;
      const run = () => {
        items.forEach((item) => {
          const src = item.dataset.previewImage;
          if (!src || preloadedImages.has(src)) return;
          const preload = new Image();
          preload.src = src;
          preload.decode?.().catch(() => {});
          preloadedImages.set(src, preload);
        });
      };
      if ("requestIdleCallback" in window) window.requestIdleCallback(run, { timeout: 1500 });
      else window.setTimeout(run, 300);
    };
    warmPreviews();

    let activeItem = null;
    let showTimer = 0;
    let hideTimer = 0;
    let scrollFrame = 0;

    const positionCard = (item) => {
      const main = item?.closest("main") || document.querySelector(".index-main");
      const layout = main?.closest(".index-layout");
      const side = layout?.querySelector(".side-notes");
      if (layout) card.style.left = `${layout.getBoundingClientRect().right - card.offsetWidth}px`;
      if (side) {
        /* On Home, place the preview cleanly below Currently reading & Contact, beside Latest. */
        const latest = main?.querySelector(".work-stream");
        const minTop = side.getBoundingClientRect().bottom + 24;
        const latestTop = latest ? latest.getBoundingClientRect().top : minTop;
        const idealTop = Math.max(minTop, latestTop);
        const maxTop = Math.max(minTop, window.innerHeight - card.offsetHeight - 24);
        card.style.top = `${Math.min(idealTop, maxTop)}px`;
        return;
      }
      const list = main?.querySelector(".index-title, .index-intro") || main;
      if (list) {
        const idealTop = Math.max(32, list.getBoundingClientRect().top + 4);
        const maxTop = Math.max(32, window.innerHeight - card.offsetHeight - 24);
        card.style.top = `${Math.min(idealTop, maxTop)}px`;
      }
    };

    const hideNow = () => {
      window.clearTimeout(showTimer);
      window.clearTimeout(hideTimer);
      activeItem = null;
      card.classList.remove("is-visible", "is-swapping");
    };

    const scheduleHide = () => {
      window.clearTimeout(showTimer);
      window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => {
        activeItem = null;
        card.classList.remove("is-visible", "is-swapping");
      }, 160);
    };

    const show = (item) => {
      if (!wide.matches || !item) return;
      window.clearTimeout(showTimer);
      window.clearTimeout(hideTimer);
      const switching = activeItem !== null && activeItem !== item && card.classList.contains("is-visible");
      if (activeItem === item && card.classList.contains("is-visible")) return;
      activeItem = item;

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

      positionCard(item);

      if (switching) {
        card.classList.remove("is-swapping");
        void card.offsetWidth;
        card.classList.add("is-swapping");
      }
      card.classList.add("is-visible");
    };

    const requestShow = (item) => {
      if (!wide.matches || !item) return;
      window.clearTimeout(hideTimer);
      /* Instant switch when already visible; short intent delay on initial hover
         so moving the cursor across the list doesn't flicker the preview card. */
      if (card.classList.contains("is-visible")) {
        show(item);
        return;
      }
      window.clearTimeout(showTimer);
      showTimer = window.setTimeout(() => show(item), 70);
    };

    /* Delegated pointer tracking guarantees rapid movement across rows never misses an update. */
    const container = document.querySelector(".index-main");
    if (container) {
      container.addEventListener("pointerover", (event) => {
        if (event.pointerType === "touch") return;
        const item = event.target.closest("[data-preview-title]");
        if (item) requestShow(item);
        else if (activeItem) scheduleHide();
      });
      container.addEventListener("pointerleave", scheduleHide);
      container.addEventListener("focusin", (event) => {
        const item = event.target.closest("[data-preview-title]");
        if (item) show(item);
      });
      container.addEventListener("focusout", (event) => {
        if (!container.contains(event.relatedTarget)) scheduleHide();
      });
    }

    wide.addEventListener("change", () => {
      if (wide.matches) warmPreviews();
      else hideNow();
    });
    window.addEventListener("blur", hideNow);
    window.addEventListener("resize", () => {
      if (activeItem && card.classList.contains("is-visible")) positionCard(activeItem);
    }, { passive: true });
    window.addEventListener("scroll", () => {
      if (scrollFrame || !card.classList.contains("is-visible")) return;
      scrollFrame = window.requestAnimationFrame(() => {
        scrollFrame = 0;
        if (activeItem) positionCard(activeItem);
      });
    }, { passive: true });
  }

  /* ---- External links ---------------------------------------------------- */

  function isExternal(link) {
    if (!/^https?:$/.test(link.protocol)) return false;
    if (link.origin !== location.origin) return true;
    if (/^\/(convolution|interpretability|unet)-demo\//.test(link.pathname)) return true;
    return /\.(pdf|png|jpe?g|webp|svg|zip)$/i.test(link.pathname);
  }

  function markLink(link) {
    if (link.hasAttribute("target") || !isExternal(link)) return;
    link.target = "_blank";
    link.rel = (link.rel + " noopener noreferrer").trim();
  }

  function markExternalLinks(root) {
    if (root instanceof HTMLAnchorElement && root.hasAttribute("href")) {
      markLink(root);
      return;
    }
    root.querySelectorAll?.("a[href]").forEach(markLink);
  }

  function initializeScrollFades() {
    document.querySelectorAll("[data-scroll-fade]").forEach((list) => {
      const section = list.parentElement;
      const cue = section?.querySelector("[data-scroll-cue]");
      const yearLabel = section?.querySelector("[data-active-year]");
      const datedRows = yearLabel ? [...list.querySelectorAll("[data-year]")] : [];

      const update = () => {
        const atEnd = list.scrollTop + list.clientHeight >= list.scrollHeight - 4;
        list.classList.toggle("is-at-end", atEnd);
        if (cue) cue.classList.toggle("is-hidden", atEnd);
        if (yearLabel && datedRows.length) {
          const threshold = list.scrollTop + 20;
          let activeYear = datedRows[0].dataset.year;
          for (const row of datedRows) {
            if (row.offsetTop <= threshold && row.dataset.year) activeYear = row.dataset.year;
            else break;
          }
          if (activeYear && yearLabel.textContent !== activeYear) yearLabel.textContent = activeYear;
        }
      };
      if (cue) {
        cue.addEventListener("click", () => {
          list.scrollBy({ top: 110, behavior: REDUCED_MOTION.matches ? "auto" : "smooth" });
        });
      }
      list.addEventListener("scroll", update, { passive: true });
      window.addEventListener("resize", update, { passive: true });
      update();
    });
  }

  /* ---- Startup ----------------------------------------------------------- */

  initializeTheme();
  initializeBackToTop();
  initializeFieldPicker();
  initializePreviews();
  initializeScrollFades();
  markExternalLinks(document);

  const dynamicRoot = document.querySelector(".article-content");
  if (dynamicRoot) {
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.nodeType === 1) markExternalLinks(node);
        }
      }
    }).observe(dynamicRoot, { childList: true, subtree: true });
  }
})();
