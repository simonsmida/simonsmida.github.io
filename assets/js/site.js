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
      mark.textContent = fields[field].mark;
      current.textContent = fields[field].label;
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

  /* Lists stay text-only. On wide screens with a pointer, an entry's image
     appears in the left margin beside the row being hovered. */
  function initializePreviews() {
    const items = document.querySelectorAll("[data-preview]");
    const wide = window.matchMedia("(min-width: 1100px) and (hover: hover)");
    if (!items.length) return;

    const frame = document.createElement("figure");
    frame.className = "work-preview";
    frame.setAttribute("aria-hidden", "true");
    const image = document.createElement("img");
    image.alt = "";
    frame.append(image);
    document.body.append(frame);

    const show = (item) => {
      if (!wide.matches) return;
      image.src = item.dataset.preview;
      const rect = item.getBoundingClientRect();
      frame.style.top = `${rect.top + rect.height / 2}px`;
      frame.style.left = `${item.closest(".index-main").getBoundingClientRect().left}px`;
      frame.classList.add("is-visible");
    };
    const hide = () => frame.classList.remove("is-visible");

    items.forEach((item) => {
      item.addEventListener("pointerenter", () => show(item));
      item.addEventListener("pointerleave", hide);
    });
    window.addEventListener("scroll", hide, { passive: true });
  }

  /* ---- Startup ----------------------------------------------------------- */

  initializeTheme();
  initializeBackToTop();
  initializeFieldPicker();
  initializePreviews();
})();
