/* ==========================================================================
   Blood Handbook - lightweight trigger layer
   Theme toggle, scroll reveals, drawer, sidebar filter, copy buttons, scrollspy
   ========================================================================== */

(() => {
  const root = document.documentElement;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  /* ---------- Theme toggle (system default, explicit override) ---------- */
  const schemeMeta = document.querySelector('meta[name="color-scheme"]');
  const schemeQuery = window.matchMedia("(prefers-color-scheme: dark)");
  const themeButtons = Array.from(document.querySelectorAll("[data-theme-toggle]"));

  /** Read the stored override, or null when following the system. */
  function storedScheme() {
    try {
      const value = localStorage.getItem("blood-theme");
      return value === "light" || value === "dark" ? value : null;
    } catch {
      return null;
    }
  }

  /**
   * Resolve the currently rendered scheme from storage, active meta override, or system preference.
   * @returns {"light" | "dark"}
   */
  function resolvedScheme() {
    const stored = storedScheme();

    if (stored) {
      return stored;
    }

    if (schemeMeta && (schemeMeta.content === "light" || schemeMeta.content === "dark")) {
      return schemeMeta.content;
    }

    return schemeQuery.matches ? "dark" : "light";
  }

  /**
   * Run a theme mutation without transition lag across the document.
   * @param {() => void} update
   */
  function withInstantThemeSwitch(update) {
    root.classList.add("is-theme-switching");
    update();
    void root.offsetHeight;
    requestAnimationFrame(() => {
      root.classList.remove("is-theme-switching");
    });
  }

  /**
   * Update theme toggle button labels for the active scheme.
   * @param {"light" | "dark"} currentScheme
   */
  function syncThemeLabels(currentScheme) {
    const next = currentScheme === "dark" ? "light" : "dark";
    const label = `Switch to ${next} theme`;

    themeButtons.forEach((button) => {
      button.setAttribute("aria-label", label);
      button.setAttribute("title", label);
    });
  }

  /**
   * Sync the meta color-scheme and toggle labels with the stored state.
   */
  function applyScheme() {
    const stored = storedScheme();

    if (schemeMeta) {
      schemeMeta.content = stored ?? "light dark";
    }

    syncThemeLabels(resolvedScheme());
  }

  /**
   * Store the opposite of the current scheme, or clear it when it matches the system.
   */
  function toggleScheme() {
    const system = schemeQuery.matches ? "dark" : "light";
    const target = resolvedScheme() === "dark" ? "light" : "dark";

    withInstantThemeSwitch(() => {
      try {
        if (target === system) {
          localStorage.removeItem("blood-theme");
        } else {
          localStorage.setItem("blood-theme", target);
        }

        applyScheme();
      } catch {
        /* Storage unavailable: the meta update still applies for this page view. */
        if (schemeMeta) {
          schemeMeta.content = target;
        }

        syncThemeLabels(target);
      }
    });
  }

  themeButtons.forEach((button) => button.addEventListener("click", toggleScheme));

  if (typeof schemeQuery.addEventListener === "function") {
    schemeQuery.addEventListener("change", () => withInstantThemeSwitch(applyScheme));
  }

  window.addEventListener("storage", (event) => {
    if (event.key === "blood-theme") {
      withInstantThemeSwitch(applyScheme);
    }
  });
  applyScheme();

  /* ---------- Header scrolled state ---------- */
  const nav = document.querySelector("[data-nav]");
  if (nav) {
    const syncNav = () => nav.classList.toggle("is-scrolled", window.scrollY > 6);
    window.addEventListener("scroll", syncNav, { passive: true });
    syncNav();
  }

  /* ---------- Scroll reveal + motion specimens ---------- */
  const revealItems = Array.from(document.querySelectorAll("[data-reveal], [data-motion-demo]"));
  revealItems.forEach((item) => {
    if (item.dataset.revealDelay) {
      item.style.setProperty("--reveal-delay", `${item.dataset.revealDelay}ms`);
    }
  });

  if ("IntersectionObserver" in window && revealItems.length) {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        }
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.06 },
    );
    revealItems.forEach((item) => observer.observe(item));
  } else {
    revealItems.forEach((item) => item.classList.add("is-visible"));
  }

  document.querySelectorAll("[data-replay-motion]").forEach((button) => {
    button.addEventListener("click", () => {
      const target = document.querySelector(button.dataset.replayMotion);
      if (!target) return;
      if (reduceMotion.matches) return;
      target.classList.remove("is-visible");
      requestAnimationFrame(() => {
        requestAnimationFrame(() => target.classList.add("is-visible"));
      });
    });
  });

  /* ---------- Mobile drawer ---------- */
  const drawer = document.getElementById("site-drawer");
  const drawerTriggers = Array.from(document.querySelectorAll("[data-nav-toggle]"));

  if (drawer && typeof drawer.showModal === "function") {
    const drawerFilterInput = drawer.querySelector("[data-filter-input]");
    const drawerBreakpoint = document.querySelector(".lesson-layout .sidebar")
      ? window.matchMedia("(min-width: 64rem)")
      : window.matchMedia("(min-width: 52.01rem)");

    /**
     * Sync trigger aria-expanded and page scroll lock with drawer open state.
     * @param {boolean} open
     */
    const setExpanded = (open) => {
      drawerTriggers.forEach((trigger) => trigger.setAttribute("aria-expanded", String(open)));
      root.classList.toggle("scroll-lock", open);
    };

    /** Reset any stale filter input inside the drawer. */
    const resetDrawerFilter = () => {
      if (!drawerFilterInput || !drawerFilterInput.value) {
        return;
      }

      drawerFilterInput.value = "";
      drawerFilterInput.dispatchEvent(new Event("input"));
    };

    /** Close the drawer if the viewport expands past its menu breakpoint. */
    const syncDrawerViewport = () => {
      if (drawer.open && drawerBreakpoint.matches) {
        drawer.close();
      }
    };

    drawerTriggers.forEach((trigger) => {
      trigger.addEventListener("click", () => {
        if (drawer.open) {
          return;
        }

        resetDrawerFilter();
        drawer.showModal();
        setExpanded(true);
      });
    });

    drawer.querySelectorAll("[data-drawer-close]").forEach((button) => {
      button.addEventListener("click", () => drawer.close());
    });

    drawer.addEventListener("click", (event) => {
      if (event.target === drawer) {
        drawer.close();
        return;
      }

      if (event.target instanceof Element && event.target.closest("a[href]")) {
        drawer.close();
      }
    });

    drawer.addEventListener("close", () => setExpanded(false));

    if (typeof drawerBreakpoint.addEventListener === "function") {
      drawerBreakpoint.addEventListener("change", syncDrawerViewport);
    }
  }

  /* ---------- Sidebar active lesson scroll ---------- */
  /** Scroll the active lesson link into view inside the sidebar container only. */
  function revealActiveSidebarLink() {
    const sidebar = document.querySelector(".lesson-layout .sidebar");

    if (!sidebar) {
      return;
    }

    const activeLink = sidebar.querySelector('.sidebar__link[aria-current="page"]');

    if (!activeLink) {
      return;
    }

    const sidebarRect = sidebar.getBoundingClientRect();

    if (sidebarRect.height === 0) {
      return;
    }

    const linkRect = activeLink.getBoundingClientRect();
    const isAbove = linkRect.top < sidebarRect.top;
    const isBelow = linkRect.bottom > sidebarRect.bottom;

    if (!isAbove && !isBelow) {
      return;
    }

    const linkOffset = linkRect.top - sidebarRect.top + sidebar.scrollTop;
    const centeredTop = linkOffset - sidebar.clientHeight / 2 + linkRect.height / 2;
    sidebar.scrollTop = Math.max(0, centeredTop);
  }

  revealActiveSidebarLink();

  /* ---------- Sidebar and drawer lesson filters ---------- */
  document.querySelectorAll("[data-filter-input]").forEach((input) => {
    const targetId = input.getAttribute("data-filter-target") || input.getAttribute("aria-controls");
    const scope = targetId ? document.getElementById(targetId) : input.closest("[data-filter-scope]");

    if (!scope) {
      return;
    }

    const empty = scope.querySelector("[data-filter-empty]");
    const emptyMessage = empty ? empty.textContent.trim() || "No lessons match." : "No lessons match.";

    if (empty) {
      empty.textContent = "";
    }

    input.addEventListener("input", () => {
      const query = input.value.trim().toLowerCase();
      const terms = query ? query.split(/\s+/) : [];
      let visibleCount = 0;

      scope.querySelectorAll("[data-filter-item]").forEach((item) => {
        const keywords = item.getAttribute("data-keywords") || "";
        const haystack = `${item.textContent || ""} ${keywords}`.toLowerCase();
        const match = terms.length === 0 || terms.every((term) => haystack.includes(term));
        item.hidden = !match;

        if (match) {
          visibleCount += 1;
        }
      });

      scope.querySelectorAll("[data-filter-group]").forEach((group) => {
        const hasVisible = group.querySelector("[data-filter-item]:not([hidden])");
        group.hidden = !hasVisible;
      });

      if (empty) {
        const isEmpty = visibleCount === 0;
        empty.classList.toggle("is-visible", isEmpty);
        empty.textContent = isEmpty ? emptyMessage : "";
      }
    });
  });

  /* ---------- Shared polite status announcer ---------- */
  let statusAnnouncer = null;
  let announceTimer;

  /**
   * Announce a brief status message via a shared polite live region.
   * @param {string} message
   */
  function announceStatus(message) {
    if (!statusAnnouncer) {
      statusAnnouncer = document.createElement("div");
      statusAnnouncer.className = "visually-hidden";
      statusAnnouncer.setAttribute("role", "status");
      statusAnnouncer.setAttribute("aria-live", "polite");
      statusAnnouncer.setAttribute("aria-atomic", "true");
      document.body.appendChild(statusAnnouncer);
    }

    window.clearTimeout(announceTimer);
    statusAnnouncer.textContent = "";
    announceTimer = window.setTimeout(() => {
      statusAnnouncer.textContent = message;
    }, 40);
  }

  /* ---------- Copy buttons (code blocks and terminal) ---------- */
  document.querySelectorAll("[data-copy]").forEach((button) => {
    const originalLabel = button.getAttribute("aria-label") || "Copy code";
    const originalTitle = button.getAttribute("title");
    let resetTimer;

    /** Apply temporary copied visual and accessible feedback without getting stuck. */
    const markCopied = () => {
      window.clearTimeout(resetTimer);
      button.classList.add("is-copied");
      button.setAttribute("aria-label", "Copied");
      button.setAttribute("title", "Copied");
      announceStatus("Copied to clipboard");
      resetTimer = window.setTimeout(() => {
        button.classList.remove("is-copied");
        button.setAttribute("aria-label", originalLabel);

        if (originalTitle !== null) {
          button.setAttribute("title", originalTitle);
        } else {
          button.removeAttribute("title");
        }
      }, 1600);
    };

    /**
     * Resolve the text payload for this copy button.
     * @returns {string}
     */
    const getText = () => {
      if (button.dataset.copyText) {
        return button.dataset.copyText;
      }

      const block = button.closest(".code-block");

      if (!block) {
        return "";
      }

      const code = block.querySelector("pre code");
      return code ? code.textContent : "";
    };

    /**
     * Copy text using the Async Clipboard API with a textarea fallback.
     * @param {string} text
     */
    const copyWithFallback = (text) => {
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(markCopied).catch(() => legacyCopy(text));
      } else {
        legacyCopy(text);
      }
    };

    /**
     * Copy text via a temporary readonly textarea when Clipboard API is unavailable.
     * @param {string} text
     */
    const legacyCopy = (text) => {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();

      try {
        if (document.execCommand("copy")) {
          markCopied();
        }
      } catch {
        /* Clipboard access is blocked; leave the label unchanged. */
      }

      area.remove();
    };

    button.addEventListener("click", () => {
      const text = getText();

      if (text) {
        copyWithFallback(text);
      }
    });
  });

  /* ---------- On-this-page scrollspy ---------- */
  const tocLinks = Array.from(document.querySelectorAll(".toc__link"));
  if (tocLinks.length) {
    const headings = tocLinks
      .map((link) => {
        const id = (link.getAttribute("href") || "").replace(/^#/, "");
        return id ? document.getElementById(id) : null;
      })
      .filter(Boolean);

    let ticking = false;
    const updateToc = () => {
      ticking = false;
      let current = headings[0] || null;
      for (const heading of headings) {
        if (heading.getBoundingClientRect().top <= 150) {
          current = heading;
        } else {
          break;
        }
      }
      tocLinks.forEach((link) => {
        if (current && link.getAttribute("href") === `#${current.id}`) {
          link.setAttribute("aria-current", "true");
        } else {
          link.removeAttribute("aria-current");
        }
      });
    };

    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(updateToc);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    updateToc();
  }

  /* ---------- Custom date trigger for native date inputs ---------- */
  document.querySelectorAll("[data-date-trigger]").forEach((trigger) => {
    trigger.addEventListener("click", () => {
      const wrap = trigger.closest(".form__date-wrap");
      const input = wrap ? wrap.querySelector('input[type="date"]') : null;
      if (!input) return;
      if (typeof input.showPicker === "function") {
        try {
          input.showPicker();
          return;
        } catch {
          /* Fall back to focus when the picker is unavailable. */
        }
      }
      input.focus();
    });
  });

  /* ---------- Demo forms should not navigate ---------- */
  document.querySelectorAll("[data-demo-form]").forEach((form) => {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      form.reset();
    });
  });

  /* ---------- Active nav link for the home page anchors ---------- */
  const sectionLinks = Array.from(document.querySelectorAll("[data-section-link]"));
  if (sectionLinks.length) {
    const hashOf = (href) => {
      try {
        return new URL(href, window.location.href).hash;
      } catch {
        return "";
      }
    };

    const pageLinks = Array.from(
      document.querySelectorAll(".nav__link[aria-current='page'], .drawer__link[aria-current='page']"),
    );

    /** Mark links whose target hash matches the current one. */
    const setActiveSection = (hash) => {
      const hasMatch = sectionLinks.some((link) => hashOf(link.getAttribute("href")) === hash);
      sectionLinks.forEach((link) => {
        if (hashOf(link.getAttribute("href")) === hash) {
          link.setAttribute("aria-current", "true");
        } else {
          link.removeAttribute("aria-current");
        }
      });
      pageLinks.forEach((link) => {
        if (hasMatch) {
          link.removeAttribute("aria-current");
        } else {
          link.setAttribute("aria-current", "page");
        }
      });
    };

    const targetIds = [...new Set(sectionLinks.map((link) => hashOf(link.getAttribute("href"))).filter(Boolean))];
    const targets = targetIds
      .map((hash) => document.getElementById(hash.slice(1)))
      .filter(Boolean)
      .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));

    let ticking = false;
    const updateActiveSection = () => {
      ticking = false;
      const threshold = (document.querySelector("[data-nav]")?.offsetHeight || 0) + 80;
      let currentId = "";
      for (const target of targets) {
        if (target.getBoundingClientRect().top <= threshold) {
          currentId = target.id;
        } else {
          break;
        }
      }
      setActiveSection(currentId ? `#${currentId}` : "");
    };

    const requestSectionUpdate = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(updateActiveSection);
    };

    sectionLinks.forEach((link) => {
      link.addEventListener("click", () => setActiveSection(hashOf(link.getAttribute("href"))));
    });
    window.addEventListener("hashchange", () => {
      setActiveSection(window.location.hash);
      requestSectionUpdate();
    });
    window.addEventListener("scroll", requestSectionUpdate, { passive: true });
    setActiveSection(window.location.hash);
    updateActiveSection();
  }
})();
