/* ==========================================================================
   Blood Handbook - Guided Language Quiz Engine
   "What to learn -> Answer -> Feedback & lesson link" with localStorage state.
   ========================================================================== */

(() => {
  const STORAGE_KEY = "blood-quiz-progress";
  const DATA = window.BLOOD_QUIZ_DATA || { tracks: [] };
  const app = document.querySelector("[data-quiz-app]");
  if (!app) return;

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
      /* ignore */
    }
    return { answers: {}, guideFirst: true };
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* ignore */
    }
  }

  let state = loadState();
  let activeTrack = null;
  let queue = [];
  let index = 0;
  let sessionResults = [];
  let answeredCurrent = false;
  let learnVisible = state.guideFirst;

  function escapeHtml(text) {
    return String(text ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function encodeBase64Url(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function allQuestions() {
    const list = [];
    for (const track of DATA.tracks) {
      for (const q of track.questions) {
        list.push({ ...q, trackId: track.id, trackTitle: track.title });
      }
    }
    return list;
  }

  function trackStats(track) {
    const total = track.questions.length;
    let answered = 0;
    let correct = 0;
    for (const q of track.questions) {
      const rec = state.answers[q.id];
      if (rec) {
        answered++;
        if (rec.correct) correct++;
      }
    }
    const pct = total ? Math.round((correct / total) * 100) : 0;
    return { total, answered, correct, pct };
  }

  function globalStats() {
    const all = allQuestions();
    let answered = 0;
    let correct = 0;
    let weak = 0;
    for (const q of all) {
      const rec = state.answers[q.id];
      if (rec) {
        answered++;
        if (rec.correct) correct++;
        else weak++;
      }
    }
    return { total: all.length, answered, correct, weak };
  }

  function startTrack(trackId, onlyWeak = false) {
    if (trackId === "__weak__") {
      const weakQs = allQuestions().filter((q) => {
        const rec = state.answers[q.id];
        return rec && !rec.correct;
      });
      if (!weakQs.length) return;
      activeTrack = { id: "__weak__", title: "Review weak questions" };
      queue = weakQs;
    } else {
      const track = DATA.tracks.find((t) => t.id === trackId);
      if (!track) return;
      activeTrack = track;
      queue = onlyWeak
        ? track.questions.filter((q) => !state.answers[q.id]?.correct)
        : track.questions.slice();
      if (!queue.length) queue = track.questions.slice();
    }
    index = 0;
    sessionResults = [];
    answeredCurrent = false;
    learnVisible = state.guideFirst;
    renderRunner();
  }

  function renderHub() {
    activeTrack = null;
    const g = globalStats();

    const cards = DATA.tracks
      .map((track) => {
        const s = trackStats(track);
        const badgeText = s.correct === s.total && s.total > 0 ? "Mastered" : track.difficulty;
        const badgeClass = s.correct === s.total && s.total > 0 ? "badge badge--accent" : "badge badge--muted";
        return `
      <article class="qz__track">
        <div class="qz__track-top">
          <span class="${badgeClass}">${escapeHtml(badgeText)}</span>
          <span class="qz__stat-label">${s.correct}/${s.total} right</span>
        </div>
        <h2 class="qz__track-title">${escapeHtml(track.title)}</h2>
        <p class="qz__track-desc">${escapeHtml(track.description)}</p>
        <div class="qz__meter" aria-hidden="true">
          <div class="qz__meter-fill" style="width: ${s.pct}%"></div>
        </div>
        <div class="qz__track-foot">
          <span>${s.answered}/${s.total} attempted</span>
          <button class="button button--primary" type="button" data-qz-start="${escapeHtml(track.id)}">${s.answered > 0 && s.answered < s.total ? "Continue" : "Start track"}</button>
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
          <h1 class="qz__title">Blood Language Quiz</h1>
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
        <label class="qz__toggle">
          <input type="checkbox" data-qz-guide-toggle ${state.guideFirst ? "checked" : ""}>
          <span>Show "What to learn" guide before each question</span>
        </label>
        <div class="pg__toolbar-group">
          ${g.weak > 0 ? `<button class="button button--outline" type="button" data-qz-start="__weak__">Review ${g.weak} missed</button>` : ""}
          ${g.answered > 0 ? `<button class="button button--outline" type="button" data-qz-reset>Reset progress</button>` : ""}
        </div>
      </div>

      <section class="qz__grid" aria-label="Language quiz tracks">
        ${cards}
      </section>
    `;

    app.querySelectorAll("[data-qz-start]").forEach((btn) => {
      btn.addEventListener("click", () => startTrack(btn.dataset.qzStart));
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
      resetBtn.addEventListener("click", () => {
        if (!window.confirm("Reset all quiz progress stored in this browser?")) return;
        state.answers = {};
        saveState();
        renderHub();
      });
    }
  }

  function renderRunner() {
    const q = queue[index];
    if (!q) {
      renderSummary();
      return;
    }

    const lessonUrl = `lessons/${q.lesson.slug}.html`;
    const playgroundUrl = q.playground
      ? `playground.html#mode=check&code=${encodeBase64Url(q.playground)}`
      : null;

    const learnBullets = (q.learn?.bullets || [])
      .map((b) => `<li>${escapeHtml(b)}</li>`)
      .join("");

    const learnBlock = learnVisible
      ? `
      <aside class="qz__learn" aria-label="What to learn first">
        <div class="qz__learn-head">
          <span class="qz__learn-eyebrow">What to learn first</span>
          <a class="qz__lesson-link" href="${escapeHtml(lessonUrl)}" target="_blank" rel="noreferrer">Open lesson: ${escapeHtml(q.lesson.title)}</a>
        </div>
        <h2 class="qz__learn-title">${escapeHtml(q.learn?.title || q.lesson.title)}</h2>
        <p class="qz__learn-summary">${escapeHtml(q.learn?.summary || "")}</p>
        ${learnBullets ? `<ul class="qz__learn-list">${learnBullets}</ul>` : ""}
        ${q.learn?.snippet ? `<pre class="qz__code"><code>${escapeHtml(q.learn.snippet)}</code></pre>` : ""}
      </aside>`
      : "";

    const letters = ["A", "B", "C", "D"];
    const optionsHtml = q.options
      .map(
        (opt, i) => `
        <button class="qz__option" type="button" data-qz-answer="${i}">
          <span class="qz__option-key">${letters[i] || String(i + 1)}</span>
          <span>${escapeHtml(opt)}</span>
        </button>`,
      )
      .join("");

    app.innerHTML = `
      <section class="qz__runner" aria-label="Active quiz question">
        <div class="qz__runner-bar">
          <button class="button button--outline" type="button" data-qz-back>All tracks</button>
          <div class="qz__step-info">
            <span>${escapeHtml(activeTrack.title)}</span>
            <span>Question ${index + 1} of ${queue.length}</span>
          </div>
          <button class="button button--outline" type="button" data-qz-toggle-learn>${learnVisible ? "Hide guide" : "Show guide"}</button>
        </div>

        <div class="qz__meter" aria-hidden="true" style="margin-bottom: var(--space-5);">
          <div class="qz__meter-fill" style="width: ${Math.round(((index) / queue.length) * 100)}%"></div>
        </div>

        ${learnBlock}

        <article class="qz__card">
          <div class="qz__card-meta">
            <span class="badge badge--muted">${escapeHtml(q.type)}</span>
            <span class="badge badge--muted">${escapeHtml(q.difficulty)}</span>
            <a class="qz__lesson-link" href="${escapeHtml(lessonUrl)}" target="_blank" rel="noreferrer">${escapeHtml(q.lesson.title)}${q.lesson.section ? ` / ${escapeHtml(q.lesson.section)}` : ""}</a>
          </div>
          <p class="qz__prompt">${escapeHtml(q.prompt)}</p>
          ${q.code ? `<pre class="qz__code"><code>${escapeHtml(q.code)}</code></pre>` : ""}
          <div class="qz__options" role="group" aria-label="Answer choices">
            ${optionsHtml}
          </div>
          <div data-qz-feedback-slot></div>
          <div class="qz__actions">
            <div>
              ${playgroundUrl ? `<a class="button button--outline" href="${escapeHtml(playgroundUrl)}" target="_blank" rel="noreferrer">Try in Playground</a>` : ""}
            </div>
            <button class="button button--primary" type="button" data-qz-next hidden>${index + 1 < queue.length ? "Next question" : "See results"}</button>
          </div>
        </article>
      </section>
    `;

    app.querySelector("[data-qz-back]").addEventListener("click", renderHub);
    app.querySelector("[data-qz-toggle-learn]").addEventListener("click", () => {
      learnVisible = !learnVisible;
      renderRunner();
    });

    const nextBtn = app.querySelector("[data-qz-next]");
    nextBtn.addEventListener("click", () => {
      index++;
      answeredCurrent = false;
      learnVisible = state.guideFirst;
      renderRunner();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    app.querySelectorAll("[data-qz-answer]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (answeredCurrent) return;
        answeredCurrent = true;
        const chosen = Number(btn.dataset.qzAnswer);
        const correct = chosen === q.answer;

        state.answers[q.id] = { correct, chosen, updatedAt: Date.now() };
        saveState();
        sessionResults.push({ q, correct, chosen });

        app.querySelectorAll("[data-qz-answer]").forEach((optBtn) => {
          const i = Number(optBtn.dataset.qzAnswer);
          optBtn.disabled = true;
          if (i === q.answer) optBtn.dataset.state = "correct";
          else if (i === chosen && !correct) optBtn.dataset.state = "wrong";
        });

        const slot = app.querySelector("[data-qz-feedback-slot]");
        if (slot) {
          slot.innerHTML = `
            <div class="qz__feedback" data-result="${correct ? "correct" : "wrong"}">
              <p class="qz__feedback-title">${correct ? "Correct." : "Not quite."}</p>
              <p style="margin: 0;">${escapeHtml(q.explanation)}</p>
              <div class="qz__feedback-links">
                <a href="${escapeHtml(lessonUrl)}" target="_blank" rel="noreferrer">Review ${escapeHtml(q.lesson.title)}</a>
                ${playgroundUrl ? `<a href="${escapeHtml(playgroundUrl)}" target="_blank" rel="noreferrer">Open snippet in Playground</a>` : ""}
              </div>
            </div>
          `;
        }
        nextBtn.hidden = false;
      });
    });
  }

  function renderSummary() {
    const right = sessionResults.filter((r) => r.correct).length;
    const total = sessionResults.length;
    const missed = sessionResults.filter((r) => !r.correct);

    const missedHtml = missed.length
      ? `
      <h2 class="qz__learn-title" style="margin-top: var(--space-5);">Recommended lessons to review</h2>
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
      : `<p class="qz__lead" style="margin-top: var(--space-3);">Clean sweep! You answered every question in this session correctly.</p>`;

    app.innerHTML = `
      <section class="qz__summary" aria-label="Quiz results">
        <p class="ornament__eyebrow">
          <span class="ornament__caliper" aria-hidden="true"><span class="ornament__caliper-bead"></span></span>
          <span>Session complete</span>
        </p>
        <h1 class="qz__title">${right} / ${total} correct</h1>
        <p class="qz__lead">${escapeHtml(activeTrack.title)}</p>
        ${missedHtml}
        <div class="qz__actions">
          <button class="button button--outline" type="button" data-qz-back>Back to tracks</button>
          <div class="pg__toolbar-group">
            ${missed.length > 0 && activeTrack.id !== "__weak__" ? `<button class="button button--outline" type="button" data-qz-retry-missed>Retry missed (${missed.length})</button>` : ""}
            <button class="button button--primary" type="button" data-qz-restart>Run again</button>
          </div>
        </div>
      </section>
    `;

    app.querySelector("[data-qz-back]").addEventListener("click", renderHub);
    app.querySelector("[data-qz-restart]").addEventListener("click", () => startTrack(activeTrack.id));
    const retry = app.querySelector("[data-qz-retry-missed]");
    if (retry) retry.addEventListener("click", () => startTrack(activeTrack.id, true));
  }

  renderHub();
})();
