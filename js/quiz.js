/* ==========================================================================
   Blood Handbook - Guided Language Quiz Engine
   "What to learn -> Answer -> Feedback & lesson link" with localStorage state.
   ========================================================================== */

(() => {
  const STORAGE_KEY = "blood-quiz-progress";
  const RESET_CONFIRM_MS = 4000;
  const DATA = window.BLOOD_QUIZ_DATA || { tracks: [] };
  const app = document.querySelector("[data-quiz-app]");

  if (!app) {
    return;
  }

  const extIconTpl = document.querySelector("[data-qz-icon-ext]");
  const EXT_ICON_HTML = extIconTpl ? extIconTpl.innerHTML.trim() : "";

  /**
   * Check whether the user prefers reduced motion.
   * @returns {boolean}
   */
  function prefersReducedMotion() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  /**
   * Load persisted quiz progress and preferences from localStorage.
   * @returns {{ answers: Record<string, { correct: boolean, chosen: number, updatedAt: number }>, guideFirst: boolean }}
   */
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);

      if (raw) {
        const parsed = JSON.parse(raw);

        if (parsed && typeof parsed === "object") {
          return {
            answers: parsed.answers && typeof parsed.answers === "object" ? parsed.answers : {},
            guideFirst: typeof parsed.guideFirst === "boolean" ? parsed.guideFirst : true,
          };
        }
      }
    } catch {
      /* ignore storage errors */
    }

    return { answers: {}, guideFirst: true };
  }

  /**
   * Persist quiz state to localStorage.
   */
  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* ignore storage errors */
    }
  }

  let state = loadState();
  let activeTrack = null;
  let queue = [];
  let index = 0;
  let sessionResults = [];
  let answeredCurrent = false;
  let learnVisible = state.guideFirst;
  let currentView = "hub";
  let resetConfirmTimer = null;

  /**
   * Escape text for safe insertion into HTML.
   * @param {unknown} text
   * @returns {string}
   */
  function escapeHtml(text) {
    return String(text ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /**
   * Encode a UTF-8 string into URL-safe base64 without padding.
   * @param {string} str
   * @returns {string}
   */
  function encodeBase64Url(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";

    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }

    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  /**
   * Map a track or question difficulty label to a semantic badge class.
   * @param {string} difficulty
   * @returns {string}
   */
  function difficultyBadgeClass(difficulty) {
    const key = String(difficulty ?? "").trim().toLowerCase();

    if (key === "beginner" || key === "easy") {
      return "badge badge--success";
    }

    if (key === "beginner-intermediate") {
      return "badge badge--muted";
    }

    if (key === "intermediate" || key === "medium") {
      return "badge badge--warning";
    }

    if (key === "advanced" || key === "hard") {
      return "badge badge--accent";
    }

    return "badge badge--muted";
  }

  /**
   * Build the inline icon and screen-reader cue for links that open in a new tab.
   * @returns {string}
   */
  function newTabCueHtml() {
    const icon = EXT_ICON_HTML || `<span aria-hidden="true">-&gt;</span>`;
    return `${icon}<span class="qz__sr-only"> (opens in new tab)</span>`;
  }

  /**
   * Focus an element safely without causing unexpected jumps when requested.
   * @param {string} selector
   * @param {boolean} [preventScroll=false]
   */
  function focusElement(selector, preventScroll = false) {
    const el = app.querySelector(selector);

    if (el && typeof el.focus === "function") {
      el.focus({ preventScroll });
    }
  }

  /**
   * Clear any pending reset confirmation timeout.
   */
  function clearResetConfirmTimer() {
    if (resetConfirmTimer !== null) {
      clearTimeout(resetConfirmTimer);
      resetConfirmTimer = null;
    }
  }

  /**
   * Flatten all tracks into a single question array with track metadata.
   * @returns {Array<object>}
   */
  function allQuestions() {
    const list = [];

    for (const track of DATA.tracks) {
      for (const q of track.questions) {
        list.push({ ...q, trackId: track.id, trackTitle: track.title });
      }
    }

    return list;
  }

  /**
   * Compute answered, correct, and percentage counts for a single track.
   * @param {object} track
   * @returns {{ total: number, answered: number, correct: number, pct: number }}
   */
  function trackStats(track) {
    const total = track.questions.length;
    let answered = 0;
    let correct = 0;

    for (const q of track.questions) {
      const rec = state.answers[q.id];

      if (rec) {
        answered++;

        if (rec.correct) {
          correct++;
        }
      }
    }

    const pct = total ? Math.round((correct / total) * 100) : 0;
    return { total, answered, correct, pct };
  }

  /**
   * Compute aggregate progress stats across every track.
   * @returns {{ total: number, answered: number, correct: number, weak: number }}
   */
  function globalStats() {
    const all = allQuestions();
    let answered = 0;
    let correct = 0;
    let weak = 0;

    for (const q of all) {
      const rec = state.answers[q.id];

      if (rec) {
        answered++;

        if (rec.correct) {
          correct++;
        } else {
          weak++;
        }
      }
    }

    return { total: all.length, answered, correct, weak };
  }

  /**
   * Start or resume a quiz track and open the runner view.
   * @param {string} trackId
   * @param {{ onlyWeak?: boolean, restart?: boolean }} [options]
   */
  function startTrack(trackId, options = {}) {
    const { onlyWeak = false, restart = false } = options;

    if (trackId === "__weak__") {
      const weakQs = allQuestions().filter((q) => {
        const rec = state.answers[q.id];
        return rec && !rec.correct;
      });

      if (!weakQs.length) {
        return;
      }

      activeTrack = { id: "__weak__", title: "Review weak questions" };
      queue = weakQs;
      index = 0;
    } else {
      const track = DATA.tracks.find((t) => t.id === trackId);

      if (!track) {
        return;
      }

      activeTrack = track;
      queue = onlyWeak
        ? track.questions.filter((q) => !state.answers[q.id]?.correct)
        : track.questions.slice();

      if (!queue.length) {
        queue = track.questions.slice();
      }

      if (!onlyWeak && !restart) {
        const firstUnanswered = queue.findIndex((q) => !state.answers[q.id]);
        index = firstUnanswered > 0 ? firstUnanswered : 0;
      } else {
        index = 0;
      }
    }

    sessionResults = [];
    answeredCurrent = false;
    learnVisible = state.guideFirst;
    renderRunner({ focusTarget: "heading" });
  }

  /**
   * Render the track hub view with global stats and track cards.
   * @param {{ focusHeading?: boolean }} [options]
   */
  function renderHub(options = {}) {
    clearResetConfirmTimer();
    activeTrack = null;
    currentView = "hub";

    const g = globalStats();
    const trackSummaries = DATA.tracks.map((track) => ({ track, stats: trackStats(track) }));
    const hasInProgress = trackSummaries.some(({ stats }) => stats.answered > 0 && stats.answered < stats.total);
    const firstUnstartedId = hasInProgress
      ? null
      : trackSummaries.find(({ stats }) => stats.answered === 0)?.track.id ?? null;

    const cards = trackSummaries
      .map(({ track, stats: s }) => {
        const isMastered = s.correct === s.total && s.total > 0;
        const isCompleted = s.answered === s.total && s.total > 0;
        const isInProgress = s.answered > 0 && s.answered < s.total;
        const badgeText = isMastered ? "Mastered" : track.difficulty;
        const badgeClass = isMastered ? "badge badge--success" : difficultyBadgeClass(track.difficulty);
        const isPrimaryCta = isInProgress || track.id === firstUnstartedId;
        const buttonClass = isPrimaryCta ? "button button--primary" : "button button--outline";
        const ctaLabel = isInProgress ? "Continue" : isCompleted ? "Retake" : "Start track";
        const fillClass = isMastered ? "qz__meter-fill qz__meter-fill--complete" : "qz__meter-fill";

        return `
      <article class="qz__track">
        <div class="qz__track-top">
          <span class="${badgeClass}">${escapeHtml(badgeText)}</span>
          <span class="qz__stat-label qz__track-score">${s.correct}/${s.total} right</span>
        </div>
        <h2 class="qz__track-title">${escapeHtml(track.title)}</h2>
        <p class="qz__track-desc">${escapeHtml(track.description)}</p>
        <div
          class="qz__meter"
          role="progressbar"
          aria-label="${escapeHtml(track.title)} mastery"
          aria-valuemin="0"
          aria-valuemax="${s.total}"
          aria-valuenow="${s.correct}"
        >
          <div class="${fillClass}" style="--qz-progress: ${s.pct}%"></div>
        </div>
        <div class="qz__track-foot">
          <span class="qz__track-score">${s.answered}/${s.total} attempted</span>
          <button
            class="${buttonClass}"
            type="button"
            data-qz-start="${escapeHtml(track.id)}"
            data-qz-restart="${isCompleted ? "true" : "false"}"
          >${ctaLabel}<span class="qz__sr-only">: ${escapeHtml(track.title)}</span></button>
        </div>
      </article>`;
      })
      .join("");

    app.innerHTML = `
      <header class="qz__header">
        <div>
          <p class="ornament__eyebrow">
            <span class="ornament__caliper" aria-hidden="true"><span class="ornament__caliper-bead"></span></span>
            <span>Guided practice - Language focus</span>
          </p>
          <h1 class="qz__title" tabindex="-1">Blood Language Quiz</h1>
          <p class="qz__lead">Learn the exact concept from the handbook first, then test your understanding on Blood syntax, ownership, effects, testing, and concurrency. Progress stays in your browser.</p>
        </div>
        <div class="qz__stats">
          <div class="qz__stat">
            <span class="qz__stat-value">${g.correct}/${g.total}</span>
            <span class="qz__stat-label">Mastered</span>
          </div>
          <div class="qz__stat">
            <span class="qz__stat-value">${g.answered}</span>
            <span class="qz__stat-label">Attempted</span>
          </div>
        </div>
      </header>

      <div class="qz__controls">
        <label class="form__switch" for="qz-guide-toggle">
          <input
            class="form__switch-input"
            id="qz-guide-toggle"
            type="checkbox"
            role="switch"
            data-qz-guide-toggle
            ${state.guideFirst ? "checked" : ""}
          >
          <span class="form__option-text">Show "What to learn" guide before each question</span>
        </label>
        <div class="qz__action-group">
          ${g.weak > 0 ? `<button class="button button--outline" type="button" data-qz-start="__weak__">Review ${g.weak} missed</button>` : ""}
          ${g.answered > 0 ? `<button class="button button--outline" type="button" data-qz-reset>Reset progress</button>` : ""}
        </div>
      </div>

      <section class="qz__grid" aria-label="Language quiz tracks">
        ${cards}
      </section>
    `;

    app.querySelectorAll("[data-qz-start]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const shouldRestart = btn.dataset.qzRestart === "true";
        startTrack(btn.dataset.qzStart, { restart: shouldRestart });
      });
    });

    const toggle = app.querySelector("[data-qz-guide-toggle]");

    if (toggle) {
      toggle.addEventListener("change", () => {
        state.guideFirst = toggle.checked;
        saveState();
      });
    }

    const resetBtn = app.querySelector("[data-qz-reset]");

    if (resetBtn) {
      /**
       * Restore the reset button to its idle label and styling.
       */
      function cancelResetConfirm() {
        clearResetConfirmTimer();
        resetBtn.dataset.confirming = "false";
        resetBtn.textContent = "Reset progress";
        resetBtn.classList.remove("qz__reset-confirm");
      }

      resetBtn.addEventListener("click", () => {
        if (resetBtn.dataset.confirming === "true") {
          clearResetConfirmTimer();
          state.answers = {};
          saveState();
          renderHub({ focusHeading: true });
          return;
        }

        resetBtn.dataset.confirming = "true";
        resetBtn.textContent = "Confirm reset?";
        resetBtn.classList.add("qz__reset-confirm");
        clearResetConfirmTimer();
        resetConfirmTimer = setTimeout(cancelResetConfirm, RESET_CONFIRM_MS);
      });

      resetBtn.addEventListener("blur", () => {
        if (resetBtn.dataset.confirming === "true") {
          cancelResetConfirm();
        }
      });

      resetBtn.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && resetBtn.dataset.confirming === "true") {
          event.preventDefault();
          cancelResetConfirm();
        }
      });
    }

    if (options.focusHeading) {
      focusElement(".qz__title");
    }
  }

  /**
   * Update the active runner progress bar value and visual fill.
   * @param {number} completed
   * @param {number} total
   */
  function updateRunnerMeter(completed, total) {
    const meter = app.querySelector("[data-qz-meter]");
    const fill = app.querySelector("[data-qz-meter-fill]");
    const pct = total > 0 ? Math.round((completed / total) * 100) : 0;

    if (meter) {
      meter.setAttribute("aria-valuenow", String(completed));
    }

    if (fill) {
      fill.style.setProperty("--qz-progress", `${pct}%`);
      fill.classList.toggle("qz__meter-fill--complete", pct >= 100);
    }
  }

  /**
   * Handle choosing an answer option for the current runner question.
   * @param {number} chosen
   * @param {object} q
   * @param {string} lessonUrl
   * @param {string | null} playgroundUrl
   */
  function selectAnswer(chosen, q, lessonUrl, playgroundUrl) {
    if (answeredCurrent) {
      return;
    }

    answeredCurrent = true;
    const correct = chosen === q.answer;

    state.answers[q.id] = { correct, chosen, updatedAt: Date.now() };
    saveState();
    sessionResults.push({ q, correct, chosen });

    app.querySelectorAll("[data-qz-answer]").forEach((optBtn) => {
      const i = Number(optBtn.dataset.qzAnswer);
      optBtn.setAttribute("aria-disabled", "true");

      if (i === q.answer) {
        optBtn.dataset.state = "correct";
      } else if (i === chosen && !correct) {
        optBtn.dataset.state = "wrong";
      }
    });

    updateRunnerMeter(index + 1, queue.length);

    const slot = app.querySelector("[data-qz-feedback-slot]");

    if (slot) {
      slot.innerHTML = `
        <div class="qz__feedback" data-result="${correct ? "correct" : "wrong"}">
          <p class="qz__feedback-title">${correct ? "Correct." : "Not quite."}</p>
          <p class="qz__feedback-body">${escapeHtml(q.explanation)}</p>
          <div class="qz__feedback-links">
            <a href="${escapeHtml(lessonUrl)}" target="_blank" rel="noopener noreferrer">Review ${escapeHtml(q.lesson.title)}${newTabCueHtml()}</a>
            ${playgroundUrl ? `<a href="${escapeHtml(playgroundUrl)}" target="_blank" rel="noopener noreferrer">Open snippet in Playground${newTabCueHtml()}</a>` : ""}
          </div>
        </div>
      `;

      const rect = slot.getBoundingClientRect();

      if (rect.bottom > window.innerHeight || rect.top < 0) {
        slot.scrollIntoView({
          behavior: prefersReducedMotion() ? "auto" : "smooth",
          block: "nearest",
        });
      }
    }

    const nextBtn = app.querySelector("[data-qz-next]");

    if (nextBtn) {
      nextBtn.hidden = false;
    }
  }

  /**
   * Advance from the current question to the next question or summary.
   */
  function advanceQuestion() {
    index++;
    answeredCurrent = false;
    learnVisible = state.guideFirst;
    renderRunner({ focusTarget: "question" });
    window.scrollTo({
      top: 0,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }

  /**
   * Render the active question runner view.
   * @param {{ focusTarget?: "heading" | "question" }} [options]
   */
  function renderRunner(options = {}) {
    clearResetConfirmTimer();
    const q = queue[index];

    if (!q) {
      renderSummary({ focusHeading: true });
      return;
    }

    currentView = "runner";
    const lessonUrl = `lessons/${q.lesson.slug}.html`;
    const playgroundUrl = q.playground
      ? `playground.html#mode=check&code=${encodeBase64Url(q.playground)}`
      : null;

    const learnBullets = (q.learn?.bullets || [])
      .map((b) => `<li>${escapeHtml(b)}</li>`)
      .join("");

    const learnCodeHtml = q.learn?.snippetHtml
      ? `<div class="qz__code">${q.learn.snippetHtml}</div>`
      : q.learn?.snippet
        ? `<pre class="qz__code"><code>${escapeHtml(q.learn.snippet)}</code></pre>`
        : "";

    const letters = ["A", "B", "C", "D"];
    const optionsHtml = q.options
      .map(
        (opt, i) => `
        <button class="qz__option" type="button" data-qz-answer="${i}">
          <span class="qz__option-key" aria-hidden="true">${letters[i] || String(i + 1)}</span>
          <span>${escapeHtml(opt)}</span>
        </button>`,
      )
      .join("");

    const initialPct = queue.length > 0 ? Math.round((index / queue.length) * 100) : 0;

    app.innerHTML = `
      <section class="qz__runner" aria-label="Active quiz question">
        <div class="qz__runner-bar">
          <div class="qz__runner-controls">
            <button class="button button--outline" type="button" data-qz-back>All tracks</button>
            <button
              class="button button--outline"
              type="button"
              data-qz-toggle-learn
              aria-expanded="${learnVisible ? "true" : "false"}"
              aria-controls="qz-learn-panel"
            >${learnVisible ? "Hide guide" : "Show guide"}</button>
          </div>
          <div class="qz__runner-heading-row">
            <h1 class="qz__runner-title" tabindex="-1">${escapeHtml(activeTrack.title)}</h1>
            <span class="qz__step-count">Question ${index + 1} of ${queue.length}</span>
          </div>
        </div>

        <div
          class="qz__meter qz__meter--runner"
          data-qz-meter
          role="progressbar"
          aria-label="Track progress"
          aria-valuemin="0"
          aria-valuemax="${queue.length}"
          aria-valuenow="${index}"
        >
          <div class="qz__meter-fill" data-qz-meter-fill style="--qz-progress: ${initialPct}%"></div>
        </div>

        <aside class="qz__learn" id="qz-learn-panel" data-qz-learn aria-label="What to learn first" ${learnVisible ? "" : "hidden"}>
          <div class="qz__learn-head">
            <span class="qz__learn-eyebrow">What to learn first</span>
            <a class="qz__lesson-link" href="${escapeHtml(lessonUrl)}" target="_blank" rel="noopener noreferrer">Open lesson: ${escapeHtml(q.lesson.title)}${newTabCueHtml()}</a>
          </div>
          <h2 class="qz__learn-title">${escapeHtml(q.learn?.title || q.lesson.title)}</h2>
          <p class="qz__learn-summary">${escapeHtml(q.learn?.summary || "")}</p>
          ${learnBullets ? `<ul class="qz__learn-list">${learnBullets}</ul>` : ""}
          ${learnCodeHtml}
        </aside>

        <article class="qz__card">
          <div class="qz__card-meta">
            <span class="badge badge--muted">${escapeHtml(q.type)}</span>
            <span class="${difficultyBadgeClass(q.difficulty)}">${escapeHtml(q.difficulty)}</span>
            <a class="qz__lesson-link" href="${escapeHtml(lessonUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(q.lesson.title)}${q.lesson.section ? ` / ${escapeHtml(q.lesson.section)}` : ""}${newTabCueHtml()}</a>
          </div>
          <h2 class="qz__prompt" tabindex="-1">${escapeHtml(q.prompt)}</h2>
          ${q.codeHtml ? `<div class="qz__code">${q.codeHtml}</div>` : q.code ? `<pre class="qz__code"><code>${escapeHtml(q.code)}</code></pre>` : ""}
          <div class="qz__options" role="group" aria-label="Answer choices">
            ${optionsHtml}
          </div>
          <div data-qz-feedback-slot aria-live="polite" aria-atomic="true"></div>
          <div class="qz__actions">
            <div class="qz__action-group">
              ${playgroundUrl ? `<a class="button button--outline" href="${escapeHtml(playgroundUrl)}" target="_blank" rel="noopener noreferrer">Try in Playground${newTabCueHtml()}</a>` : ""}
              <span class="qz__kbd-hint">Keys A-D or 1-4 to answer, Enter for next</span>
            </div>
            <button class="button button--primary" type="button" data-qz-next hidden>${index + 1 < queue.length ? "Next question" : "See results"}</button>
          </div>
        </article>
      </section>
    `;

    app.querySelector("[data-qz-back]").addEventListener("click", () => {
      renderHub({ focusHeading: true });
    });

    const toggleLearnBtn = app.querySelector("[data-qz-toggle-learn]");
    const learnPanel = app.querySelector("[data-qz-learn]");

    toggleLearnBtn.addEventListener("click", () => {
      learnVisible = !learnVisible;

      if (learnPanel) {
        learnPanel.hidden = !learnVisible;
      }

      toggleLearnBtn.textContent = learnVisible ? "Hide guide" : "Show guide";
      toggleLearnBtn.setAttribute("aria-expanded", String(learnVisible));
    });

    const nextBtn = app.querySelector("[data-qz-next]");
    nextBtn.addEventListener("click", advanceQuestion);

    app.querySelectorAll("[data-qz-answer]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectAnswer(Number(btn.dataset.qzAnswer), q, lessonUrl, playgroundUrl);
      });
    });

    if (options.focusTarget === "heading") {
      focusElement(".qz__runner-title");
    } else if (options.focusTarget === "question") {
      focusElement(".qz__prompt", true);
    }
  }

  /**
   * Render the end-of-session summary view with missed lesson review links.
   * @param {{ focusHeading?: boolean }} [options]
   */
  function renderSummary(options = {}) {
    clearResetConfirmTimer();
    currentView = "summary";

    const right = sessionResults.filter((r) => r.correct).length;
    const total = sessionResults.length;
    const missed = sessionResults.filter((r) => !r.correct);
    const isWeakReview = activeTrack.id === "__weak__";
    const remainingWeak = isWeakReview ? globalStats().weak : 0;
    const showRestart = !isWeakReview || remainingWeak > 0;
    const backBtnClass = showRestart ? "button button--outline" : "button button--primary";
    const restartLabel = isWeakReview ? `Review remaining missed (${remainingWeak})` : "Run again";

    const missedHtml = missed.length
      ? `
      <h2 class="qz__summary-heading">Recommended lessons to review</h2>
      <ul class="qz__review-list">
        ${missed
          .map(
            (r) => `
          <li class="qz__review-item">
            <span>${escapeHtml(r.q.learn?.title || r.q.prompt.slice(0, 60))}</span>
            <a href="lessons/${escapeHtml(r.q.lesson.slug)}.html">Read ${escapeHtml(r.q.lesson.title)}</a>
          </li>`,
          )
          .join("")}
      </ul>`
      : `<p class="qz__lead qz__summary-note">Clean sweep! You answered every question in this session correctly.</p>`;

    app.innerHTML = `
      <section class="qz__summary" aria-label="Quiz results">
        <p class="ornament__eyebrow">
          <span class="ornament__caliper" aria-hidden="true"><span class="ornament__caliper-bead"></span></span>
          <span>Session complete</span>
        </p>
        <h1 class="qz__title qz__summary-score" tabindex="-1">${right} / ${total} correct</h1>
        <p class="qz__lead">${escapeHtml(activeTrack.title)}</p>
        ${missedHtml}
        <div class="qz__actions">
          <button class="${backBtnClass}" type="button" data-qz-back>Back to tracks</button>
          ${showRestart ? `<div class="qz__action-group">
            ${missed.length > 0 && !isWeakReview ? `<button class="button button--outline" type="button" data-qz-retry-missed>Retry missed (${missed.length})</button>` : ""}
            <button class="button button--primary" type="button" data-qz-restart>${escapeHtml(restartLabel)}</button>
          </div>` : ""}
        </div>
      </section>
    `;

    app.querySelector("[data-qz-back]").addEventListener("click", () => {
      renderHub({ focusHeading: true });
    });

    const restartBtn = app.querySelector("[data-qz-restart]");

    if (restartBtn) {
      restartBtn.addEventListener("click", () => {
        startTrack(activeTrack.id, { restart: true });
      });
    }

    const retry = app.querySelector("[data-qz-retry-missed]");

    if (retry) {
      retry.addEventListener("click", () => {
        startTrack(activeTrack.id, { onlyWeak: true, restart: true });
      });
    }

    if (options.focusHeading) {
      focusElement(".qz__title");
    }
  }

  /**
   * Handle keyboard shortcuts (A-D / 1-4 to select an option, Enter for next) in runner view.
   * @param {KeyboardEvent} event
   */
  function handleRunnerKeydown(event) {
    if (currentView !== "runner" || !activeTrack) {
      return;
    }

    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) {
      return;
    }

    if (document.querySelector("dialog[open]")) {
      return;
    }

    const target = event.target;

    if (
      target instanceof HTMLElement &&
      (target.isContentEditable || target.matches("input, textarea, select"))
    ) {
      return;
    }

    if (!answeredCurrent) {
      const key = event.key.toLowerCase();
      const keyMap = { a: 0, b: 1, c: 2, d: 3, "1": 0, "2": 1, "3": 2, "4": 3 };
      const optionIndex = keyMap[key];

      if (optionIndex === undefined) {
        return;
      }

      const optionBtn = app.querySelector(`[data-qz-answer="${optionIndex}"]`);

      if (optionBtn && !optionBtn.disabled && optionBtn.getAttribute("aria-disabled") !== "true") {
        event.preventDefault();
        optionBtn.click();
      }

      return;
    }

    if (event.key === "Enter") {
      if (
        target instanceof HTMLElement &&
        target.closest("a, button") &&
        !target.closest("[data-qz-answer]")
      ) {
        return;
      }

      const nextBtn = app.querySelector("[data-qz-next]");

      if (nextBtn && !nextBtn.hidden) {
        event.preventDefault();
        advanceQuestion();
      }
    }
  }

  document.addEventListener("keydown", handleRunnerKeydown);
  renderHub();
})();
