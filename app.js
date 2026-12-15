(() => {
  const STORAGE_KEY = "chinese3Q_deck_v2";
  const DECK_KEY = "chinese3Q_selected_deck_v1";
  const MODE_KEY = "chinese3Q_mode_v1";
  const THEME_KEY = "chinese3Q_theme_v1";
  const NEW_RATIO_KEY = "chinese3Q_new_ratio_v1";

  const DECK_FILES = {
    "9th": "./9th.json",
    "3q": "./3q.json",
  };
  const DEFAULT_DECK = "9th";
  const VALID_MODES = ["pinyin-to-hanzi", "hanzi-to-pinyin", "ja-to-zh"];

  // デック設定
  const MASTER_OK_COUNT = 3; // OK をこの回数達成したら二度と出題しない
  const DEFAULT_NEW_CARD_RATIO = 0.15; // 未出題が残っているときに未出題を出す割合の初期値

  const savedDeck = localStorage.getItem(DECK_KEY);
  const initialDeckId = savedDeck && DECK_FILES[savedDeck] ? savedDeck : DEFAULT_DECK;

  const savedMode = localStorage.getItem(MODE_KEY);
  const initialMode = VALID_MODES.includes(savedMode) ? savedMode : "pinyin-to-hanzi";

  function loadNewCardRatio() {
    const raw = localStorage.getItem(NEW_RATIO_KEY);
    if (raw === null) return DEFAULT_NEW_CARD_RATIO;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
      return DEFAULT_NEW_CARD_RATIO;
    }
    return parsed;
  }

  const state = {
    words: [],
    wordCache: {},
    deckId: initialDeckId,
    mode: initialMode,
    newCardRatio: loadNewCardRatio(),
    deck: loadDeck(),
    currentIndex: null,
    isFlipped: false,
    countdownTimer: null,
  };

  const els = {
    deckBtns: document.querySelectorAll(".deck-btn"),
    modeBtns: document.querySelectorAll(".mode-btn"),
    statusText: document.getElementById("status-text"),
    newRatioSelect: document.getElementById("new-ratio-select"),
    progressMastered: document.getElementById("progress-mastered"),
    progressLearning: document.getElementById("progress-learning"),
    themeBtn: document.getElementById("theme-btn"),
    resetBtn: document.getElementById("reset-btn"),
    card: document.getElementById("card"),
    frontLabel: document.getElementById("front-label"),
    frontMain: document.getElementById("front-main"),
    backQuestion: document.getElementById("back-question"),
    backPrimary: document.getElementById("back-primary"),
    backMeaning: document.getElementById("back-meaning"),
    waitingPanel: document.getElementById("waiting-panel"),
    waitingTitle: document.getElementById("waiting-title"),
    waitingCountdown: document.getElementById("waiting-countdown"),
    forceNextBtn: document.getElementById("force-next-btn"),
    btn1Min: document.getElementById("btn-1min"),
    btn5Min: document.getElementById("btn-5min"),
    btn5MinSub: document.getElementById("btn-5min-sub"),
  };

  function loadDeck() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return {};

      // 旧バージョン (単語リスト単一時代) のキーを 3q に移行
      const migrated = {};
      let changed = false;
      Object.entries(parsed).forEach(([key, val]) => {
        const hasDeckPrefix = Object.keys(DECK_FILES).some((id) =>
          key.startsWith(`${id}:`)
        );
        if (hasDeckPrefix) {
          migrated[key] = val;
        } else {
          migrated[`3q:${key}`] = val;
          changed = true;
        }
      });
      if (changed) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
      }
      return migrated;
    } catch {
      return {};
    }
  }

  function saveDeck() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.deck));
    } catch {
      // Ignore storage quota errors
    }
  }

  function cardKey(deckId, mode, word) {
    return `${deckId}:${mode}:${word.hanzi}:${word.pinyin}`;
  }

  function getCardState(word) {
    const entry = state.deck[cardKey(state.deckId, state.mode, word)];
    if (!entry) {
      return { seen: false, okCount: 0, dueAt: 0 };
    }
    return {
      seen: Boolean(entry.seen),
      okCount: Number(entry.okCount) || 0,
      dueAt: Number(entry.dueAt) || 0,
    };
  }

  function isMastered(cardState) {
    return cardState.okCount >= MASTER_OK_COUNT;
  }

  function getPools(now = Date.now()) {
    const unseen = [];
    const reviewDue = [];
    const reviewWaiting = [];
    let masteredCount = 0;
    let learningCount = 0;

    state.words.forEach((word, idx) => {
      const cs = getCardState(word);
      if (isMastered(cs)) {
        masteredCount += 1;
      } else if (!cs.seen) {
        unseen.push(idx);
      } else {
        learningCount += 1;
        if (cs.dueAt <= now) {
          reviewDue.push(idx);
        } else {
          reviewWaiting.push({ idx, dueAt: cs.dueAt });
        }
      }
    });

    return {
      unseen,
      reviewDue,
      reviewWaiting,
      masteredCount,
      learningCount,
      unseenCount: unseen.length,
    };
  }

  function updateStatus() {
    const total = state.words.length;
    if (total === 0) return;

    const { masteredCount, learningCount, unseenCount } = getPools();
    els.statusText.textContent = `習得 ${masteredCount} / ${total}（学習中 ${learningCount}・未出題 ${unseenCount}）`;

    const masteredPct = (masteredCount / total) * 100;
    const learningPct = (learningCount / total) * 100;
    els.progressMastered.style.width = `${masteredPct}%`;
    els.progressLearning.style.width = `${learningPct}%`;
  }

  function clearCountdown() {
    if (state.countdownTimer) {
      clearInterval(state.countdownTimer);
      state.countdownTimer = null;
    }
  }

  function setFlipped(flipped) {
    state.isFlipped = flipped;
    els.card.classList.toggle("is-flipped", flipped);
    els.btn1Min.disabled = !flipped || state.currentIndex === null;
    els.btn5Min.disabled = !flipped || state.currentIndex === null;
  }

  function renderCard(index) {
    const word = state.words[index];
    const cs = getCardState(word);
    state.currentIndex = index;

    els.waitingPanel.classList.add("is-hidden");
    els.card.classList.remove("is-hidden");
    els.card.classList.add("no-transition");
    setFlipped(false);
    void els.card.offsetWidth;
    els.card.classList.remove("no-transition");

    if (state.mode === "pinyin-to-hanzi") {
      els.frontLabel.textContent = "ピンイン";
      els.frontMain.textContent = word.pinyin;
      els.frontMain.classList.remove("is-hanzi", "is-meaning");

      els.backQuestion.textContent = word.pinyin;
      els.backPrimary.textContent = word.hanzi;
      els.backPrimary.classList.add("is-hanzi");
      els.backMeaning.textContent = word.meaning;
      els.backMeaning.classList.remove("is-pinyin");
    } else if (state.mode === "hanzi-to-pinyin") {
      els.frontLabel.textContent = "漢字";
      els.frontMain.textContent = word.hanzi;
      els.frontMain.classList.add("is-hanzi");
      els.frontMain.classList.remove("is-meaning");

      els.backQuestion.textContent = word.hanzi;
      els.backPrimary.textContent = word.pinyin;
      els.backPrimary.classList.remove("is-hanzi");
      els.backMeaning.textContent = word.meaning;
      els.backMeaning.classList.remove("is-pinyin");
    } else {
      els.frontLabel.textContent = "日本語";
      els.frontMain.textContent = word.meaning;
      els.frontMain.classList.remove("is-hanzi");
      els.frontMain.classList.add("is-meaning");

      els.backQuestion.textContent = word.meaning;
      els.backPrimary.textContent = word.hanzi;
      els.backPrimary.classList.add("is-hanzi");
      els.backMeaning.textContent = word.pinyin;
      els.backMeaning.classList.add("is-pinyin");
    }

    const remainingOk = MASTER_OK_COUNT - cs.okCount;
    els.btn5MinSub.textContent =
      remainingOk <= 1 ? "これで習得！" : `あと ${remainingOk} 回で習得`;

    updateStatus();
  }

  function showCompleted() {
    clearCountdown();
    state.currentIndex = null;
    setFlipped(false);
    els.card.classList.add("is-hidden");
    els.waitingPanel.classList.remove("is-hidden");
    els.waitingTitle.textContent = "すべての単語を習得しました！";
    els.waitingCountdown.textContent = "リセットすると最初からやり直せます";
    els.forceNextBtn.classList.add("is-hidden");
    updateStatus();
  }

  function showWaiting() {
    state.currentIndex = null;
    setFlipped(false);
    els.card.classList.add("is-hidden");
    els.waitingPanel.classList.remove("is-hidden");
    els.waitingTitle.textContent = "今は出題待ちのカードのみです";
    els.forceNextBtn.classList.remove("is-hidden");
    updateStatus();

    clearCountdown();
    const tick = () => {
      const { reviewWaiting } = getPools();
      if (reviewWaiting.length === 0) {
        clearCountdown();
        pickNextCard();
        return;
      }
      const nextDue = Math.min(...reviewWaiting.map((item) => item.dueAt));
      const diffSec = Math.max(0, Math.ceil((nextDue - Date.now()) / 1000));
      if (diffSec <= 0) {
        clearCountdown();
        pickNextCard();
        return;
      }
      const min = Math.floor(diffSec / 60);
      const sec = diffSec % 60;
      els.waitingCountdown.textContent =
        min > 0
          ? `次のカードまであと ${min} 分 ${sec} 秒`
          : `次のカードまであと ${sec} 秒`;
    };

    tick();
    state.countdownTimer = setInterval(tick, 1000);
  }

  function pickRandomFrom(pool) {
    let candidates = pool;
    if (candidates.length > 1 && state.currentIndex !== null) {
      candidates = candidates.filter((i) => i !== state.currentIndex);
    }
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  function pickNextCard({ force = false } = {}) {
    clearCountdown();
    if (state.words.length === 0) return;

    const { unseen, reviewDue, reviewWaiting } = getPools();

    // 全カード習得済み
    if (unseen.length === 0 && reviewDue.length === 0 && reviewWaiting.length === 0) {
      showCompleted();
      return;
    }

    let chosenPool = null;

    if (unseen.length > 0 && reviewDue.length > 0) {
      chosenPool = Math.random() < state.newCardRatio ? unseen : reviewDue;
    } else if (unseen.length > 0) {
      chosenPool = unseen;
    } else if (reviewDue.length > 0) {
      chosenPool = reviewDue;
    } else if (force && reviewWaiting.length > 0) {
      chosenPool = reviewWaiting.map((item) => item.idx);
    }

    if (!chosenPool) {
      showWaiting();
      return;
    }

    renderCard(pickRandomFrom(chosenPool));
  }

  function recordResult(isOk) {
    if (state.currentIndex === null || !state.isFlipped) return;
    const word = state.words[state.currentIndex];
    const key = cardKey(state.deckId, state.mode, word);
    const prev = getCardState(word);

    const nextOkCount = isOk ? prev.okCount + 1 : prev.okCount;
    const delayMin = isOk ? 5 : 1;

    state.deck[key] = {
      seen: true,
      okCount: nextOkCount,
      dueAt: nextOkCount >= MASTER_OK_COUNT ? 0 : Date.now() + delayMin * 60 * 1000,
    };

    saveDeck();
    pickNextCard();
  }

  function updateModeButtons() {
    els.modeBtns.forEach((btn) => {
      const active = btn.dataset.mode === state.mode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
  }

  function setMode(mode) {
    state.mode = mode;
    localStorage.setItem(MODE_KEY, mode);
    updateModeButtons();
    state.currentIndex = null;
    pickNextCard();
  }

  function updateDeckButtons() {
    els.deckBtns.forEach((btn) => {
      const active = btn.dataset.deck === state.deckId;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
  }

  async function selectDeck(deckId) {
    if (!DECK_FILES[deckId]) return;
    clearCountdown();
    state.deckId = deckId;
    localStorage.setItem(DECK_KEY, deckId);
    updateDeckButtons();
    state.currentIndex = null;

    try {
      let data = state.wordCache[deckId];
      if (!data) {
        els.statusText.textContent = "読み込み中...";
        const res = await fetch(DECK_FILES[deckId], { cache: "no-cache" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        data = await res.json();
        if (!Array.isArray(data) || data.length === 0) {
          throw new Error("Empty word list");
        }
        state.wordCache[deckId] = data;
      }
      state.words = data;
      updateModeButtons();
      pickNextCard();
    } catch (err) {
      els.statusText.textContent = "単語リストの読み込みに失敗しました";
      console.error(err);
    }
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    els.themeBtn.textContent = theme === "dark" ? "☀️" : "🌙";
    els.themeBtn.setAttribute(
      "aria-label",
      theme === "dark" ? "ライトモードに切替" : "ダークモードに切替"
    );
  }

  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "dark" || saved === "light") {
      applyTheme(saved);
    } else {
      const prefersDark =
        window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
      applyTheme(prefersDark ? "dark" : "light");
    }
  }

  function bindEvents() {
    els.deckBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.dataset.deck !== state.deckId) {
          selectDeck(btn.dataset.deck);
        }
      });
    });

    els.modeBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.dataset.mode !== state.mode) {
          setMode(btn.dataset.mode);
        }
      });
    });

    const toggleFlip = () => {
      if (state.currentIndex === null) return;
      setFlipped(!state.isFlipped);
    };

    els.card.addEventListener("click", toggleFlip);
    els.card.addEventListener("keydown", (e) => {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        toggleFlip();
      }
    });

    els.btn1Min.addEventListener("click", () => recordResult(false));
    els.btn5Min.addEventListener("click", () => recordResult(true));
    els.forceNextBtn.addEventListener("click", () => pickNextCard({ force: true }));

    els.resetBtn.addEventListener("click", () => {
      state.words.forEach((word) => {
        delete state.deck[cardKey(state.deckId, state.mode, word)];
      });
      saveDeck();
      state.currentIndex = null;
      pickNextCard();
    });

    els.themeBtn.addEventListener("click", () => {
      const current =
        document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
      const next = current === "dark" ? "light" : "dark";
      localStorage.setItem(THEME_KEY, next);
      applyTheme(next);
    });

    els.newRatioSelect.addEventListener("change", () => {
      const parsed = Number(els.newRatioSelect.value);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
        state.newCardRatio = parsed;
        localStorage.setItem(NEW_RATIO_KEY, String(parsed));
      }
    });
  }

  function initNewRatioSelect() {
    const valStr = String(state.newCardRatio);
    const hasOption = Array.from(els.newRatioSelect.options).some(
      (opt) => opt.value === valStr
    );
    els.newRatioSelect.value = hasOption ? valStr : String(DEFAULT_NEW_CARD_RATIO);
  }

  async function init() {
    initTheme();
    initNewRatioSelect();
    bindEvents();
    updateModeButtons();
    await selectDeck(state.deckId);
  }

  init();
})();
