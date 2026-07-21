(() => {
  "use strict";

  const STORAGE_KEY = "infoquiz-bachillerato-v1";
  const TOPICS = ["Hardware", "Software", "Redes", "Seguridad", "Programación", "Ofimática", "Bases de datos"];
  const LETTERS = ["A", "B", "C", "D"];
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];

  const defaultData = { history: [], bestScore: 0, bestStreak: 0, topicStats: {}, achievements: [] };
  let data = loadData();
  let state = { questions: [], index: 0, answers: [], seconds: 0, timerSeconds: 45, timerId: null, startedAt: 0, streak: 0, quizBestStreak: 0, lastSetup: null, feedbackVisible: false };
  let soundOn = true;
  let audioContext;

  function loadData() {
    try { return { ...defaultData, ...JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}")} } catch { return { ...defaultData }; }
  }
  function saveData() { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); }
  function shuffle(items) { return [...items].sort(() => Math.random() - .5); }
  function pad(value) { return String(Math.max(0, value)).padStart(2, "0"); }
  function formatTime(total) { return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`; }
  function escapeHtml(text) { const e = document.createElement("div"); e.textContent = text; return e.innerHTML; }

  function showScreen(name) {
    clearTimer();
    $$(".screen").forEach((screen) => screen.classList.remove("active"));
    $(`#${name}-screen`).classList.add("active");
    $$(".nav-link").forEach((item) => item.classList.toggle("active", item.dataset.go === name || (name === "setup" && item.dataset.go === "home")));
    if (name === "stats") renderStats();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function setSelectableGroup(container) {
    container.addEventListener("change", (event) => {
      if (!event.target.matches("input")) return;
      [...container.querySelectorAll("label")].forEach((label) => label.classList.toggle("selected", label.contains(event.target)));
    });
  }

  function buildQuiz(config) {
    let pool = QUESTION_BANK.filter((q) => (config.topic === "Todas" || q.topic === config.topic) && q.level === config.level);
    if (pool.length < config.amount) pool = QUESTION_BANK.filter((q) => config.topic === "Todas" || q.topic === config.topic);
    if (pool.length < config.amount && config.topic !== "Todas") {
      toast(`Hay ${pool.length} preguntas de ${config.topic}; el simulacro se ajustó a esa cantidad.`);
    }
    const size = Math.min(config.amount, pool.length);
    return shuffle(pool).slice(0, size).map((question) => ({ ...question, choices: shuffle(question.a.map((text, index) => ({ text, index }))) }));
  }

  function startQuiz(config) {
    const questions = buildQuiz(config);
    if (!questions.length) { toast("No hay preguntas disponibles con esa configuración."); return; }
    state = { questions, index: 0, answers: Array(questions.length).fill(null), seconds: 0, timerSeconds: 45, timerId: null, startedAt: Date.now(), streak: 0, quizBestStreak: 0, lastSetup: config, feedbackVisible: false };
    showScreen("quiz");
    renderQuestion();
  }

  function renderQuestion() {
    clearTimer();
    const question = state.questions[state.index];
    const answered = state.answers[state.index];
    state.feedbackVisible = Boolean(answered && answered.done);
    $("#quiz-topic").textContent = (state.lastSetup.topic === "Todas" ? question.topic : state.lastSetup.topic).toUpperCase();
    $("#question-counter").textContent = `Pregunta ${state.index + 1} de ${state.questions.length}`;
    $("#question-level").textContent = question.level.toUpperCase();
    $("#question-text").textContent = question.q;
    $("#timer-box").classList.toggle("hidden", !state.lastSetup.timer);
    $("#quiz-progress-bar").style.width = `${(state.index / state.questions.length) * 100}%`;
    $("#answer-options").innerHTML = question.choices.map((choice, choiceIndex) => `
      <button class="answer ${answered?.selected === choice.index ? "selected" : ""}" type="button" data-choice="${choice.index}" role="radio" aria-checked="${answered?.selected === choice.index}">
        <span class="answer-key">${LETTERS[choiceIndex]}</span><span>${escapeHtml(choice.text)}</span>
      </button>`).join("");
    $("#feedback").className = "feedback hidden";
    $("#next-button").disabled = !answered || answered.selected === null;
    $("#next-button").innerHTML = "Comprobar respuesta <span>→</span>";
    $("#skip-button").disabled = false;
    $("#skip-button").textContent = "Omitir pregunta";

    $$(".answer").forEach((button) => button.addEventListener("click", () => selectAnswer(Number(button.dataset.choice))));
    if (answered && answered.done) showFeedback(answered);
    else if (state.lastSetup.timer) startTimer();
  }

  function selectAnswer(choice) {
    const current = state.answers[state.index];
    if (current?.done) return;
    state.answers[state.index] = { selected: choice, done: false, seconds: 45 - state.timerSeconds };
    $$(".answer").forEach((button) => {
      const selected = Number(button.dataset.choice) === choice;
      button.classList.toggle("selected", selected);
      button.setAttribute("aria-checked", String(selected));
    });
    $("#next-button").disabled = false;
    playTone(380, .06);
  }

  function submitOrContinue() {
    const answer = state.answers[state.index];
    if (!answer) return;
    if (!answer.done) {
      answer.done = true;
      answer.correct = answer.selected === state.questions[state.index].c;
      clearTimer();
      updateStreak(answer.correct);
      showFeedback(answer);
      return;
    }
    moveNext();
  }

  function skipQuestion(fromTimer = false) {
    const current = state.answers[state.index];
    if (current?.done) { moveNext(); return; }
    clearTimer();
    state.answers[state.index] = { selected: null, done: true, correct: false, skipped: true, seconds: 45 - state.timerSeconds };
    state.streak = 0;
    showFeedback(state.answers[state.index], fromTimer ? "Se agotó el tiempo." : "Pregunta omitida.");
  }

  function showFeedback(answer, prefix = "") {
    const question = state.questions[state.index];
    const correct = answer.correct;
    $$(".answer").forEach((button) => {
      const originalChoice = Number(button.dataset.choice);
      button.disabled = true;
      if (originalChoice === question.c) button.classList.add("correct");
      if (answer.selected === originalChoice && !correct) button.classList.add("incorrect");
    });
    const feedback = $("#feedback");
    const title = correct ? "¡Respuesta correcta!" : answer.skipped ? prefix || "Pregunta omitida." : "Respuesta incorrecta.";
    feedback.className = `feedback ${correct ? "good" : "bad"}`;
    feedback.innerHTML = `<span>${correct ? "✓" : "!"}</span><div><strong>${title}</strong>${escapeHtml(question.e)}</div>`;
    $("#next-button").disabled = false;
    $("#next-button").innerHTML = state.index === state.questions.length - 1 ? "Ver resultados <span>→</span>" : "Siguiente pregunta <span>→</span>";
    $("#skip-button").disabled = false;
    $("#skip-button").textContent = "Continuar";
    playTone(correct ? 620 : 180, .13);
  }

  function moveNext() {
    if (state.index >= state.questions.length - 1) finishQuiz();
    else { state.index += 1; renderQuestion(); }
  }

  function updateStreak(correct) {
    state.streak = correct ? state.streak + 1 : 0;
    state.quizBestStreak = Math.max(state.quizBestStreak, state.streak);
    if (correct && state.streak === 5) toast("¡Racha de 5 respuestas correctas! ⚡");
  }

  function startTimer() {
    $("#timer-box").classList.remove("hidden", "danger");
    state.timerSeconds = 45;
    updateTimerDisplay();
    state.timerId = window.setInterval(() => {
      state.timerSeconds -= 1;
      updateTimerDisplay();
      if (state.timerSeconds <= 0) { clearTimer(); skipQuestion(true); }
    }, 1000);
  }
  function clearTimer() { if (state.timerId) window.clearInterval(state.timerId); state.timerId = null; }
  function updateTimerDisplay() { $("#timer-value").textContent = formatTime(state.timerSeconds); $("#timer-box").classList.toggle("danger", state.timerSeconds <= 10); }

  function finishQuiz() {
    clearTimer();
    const elapsed = Math.max(1, Math.round((Date.now() - state.startedAt) / 1000));
    const correct = state.answers.filter((a) => a.correct).length;
    const omitted = state.answers.filter((a) => a.skipped).length;
    const wrong = state.questions.length - correct - omitted;
    const score = Math.round((correct / state.questions.length) * 100);
    const topicResult = {};
    state.questions.forEach((question, index) => {
      if (!topicResult[question.topic]) topicResult[question.topic] = { total: 0, correct: 0 };
      topicResult[question.topic].total += 1;
      if (state.answers[index].correct) topicResult[question.topic].correct += 1;
    });
    Object.entries(topicResult).forEach(([topic, result]) => {
      const saved = data.topicStats[topic] || { total: 0, correct: 0 };
      data.topicStats[topic] = { total: saved.total + result.total, correct: saved.correct + result.correct };
    });
    const record = { date: new Date().toISOString(), topic: state.lastSetup.topic, level: state.lastSetup.level, score, correct, total: state.questions.length, elapsed, streak: state.quizBestStreak };
    data.history.unshift(record); data.history = data.history.slice(0, 12);
    data.bestScore = Math.max(data.bestScore || 0, score);
    data.bestStreak = Math.max(data.bestStreak || 0, state.quizBestStreak);
    const achievement = getAchievement(score, state.quizBestStreak, correct, state.questions.length);
    if (achievement && !data.achievements.includes(achievement.id)) data.achievements.push(achievement.id);
    saveData();
    renderResults({ correct, wrong, omitted, elapsed, score, achievement });
    showScreen("results");
    if (score >= 80) launchConfetti();
  }

  function getAchievement(score, streak, correct, total) {
    if (score === 100) return { id: "perfect", text: "🏆 Insignia desbloqueada: Puntaje perfecto" };
    if (streak >= 5) return { id: "streak5", text: "⚡ Insignia desbloqueada: Racha imparable" };
    if (score >= 80) return { id: "expert", text: "✦ Insignia desbloqueada: Dominio destacado" };
    if (correct === total) return { id: "precision", text: "✦ Insignia desbloqueada: Precisión total" };
    return null;
  }

  function renderResults(summary) {
    const message = summary.score >= 90 ? "¡Excelente! Tienes un dominio sobresaliente." : summary.score >= 70 ? "Vas muy bien. Sigue reforzando los temas que fallaste." : summary.score >= 50 ? "Buen avance. Revisar las explicaciones te hará mejorar." : "Cada intento suma. Repasa y vuelve más fuerte.";
    $("#results-title").textContent = summary.score >= 80 ? "¡Excelente trabajo!" : summary.score >= 50 ? "¡Vas avanzando!" : "Sigue practicando";
    $("#result-message").textContent = message;
    $("#result-score").textContent = summary.score;
    $(".score-ring").style.setProperty("--score", `${summary.score}%`);
    $("#correct-count").textContent = summary.correct;
    $("#wrong-count").textContent = summary.wrong;
    $("#skip-count").textContent = summary.omitted;
    $("#time-count").textContent = formatTime(summary.elapsed);
    $("#result-badge").textContent = summary.score >= 80 ? "🏆" : summary.score >= 50 ? "✦" : "↗";
    const achievementBox = $("#achievement-box");
    achievementBox.textContent = summary.achievement?.text || "✦ Has completado un nuevo paso de tu ruta de aprendizaje.";
    achievementBox.classList.remove("hidden");
    $("#review-list").innerHTML = state.questions.map((question, index) => {
      const answer = state.answers[index]; const status = answer.correct ? "correct" : answer.skipped ? "omitted" : "incorrect";
      const statusText = answer.correct ? "Correcta" : answer.skipped ? "Omitida" : "Incorrecta";
      const picked = answer.selected === null ? "No respondiste" : question.a[answer.selected];
      return `<details class="review-item ${status}"><summary>${index + 1}. ${escapeHtml(question.q)} <span>— ${statusText}</span></summary><p>Tu respuesta: <b>${escapeHtml(picked)}</b><br />Respuesta correcta: <b>${escapeHtml(question.a[question.c])}</b><br />${escapeHtml(question.e)}</p></details>`;
    }).join("");
    $("#review-list").classList.add("hidden"); $("#review-toggle").setAttribute("aria-expanded", "false"); $("#review-toggle").textContent = "Mostrar revisión ↓";
  }

  function renderStats() {
    const history = data.history || [];
    const average = history.length ? Math.round(history.reduce((sum, attempt) => sum + attempt.score, 0) / history.length) : 0;
    $("#total-quizzes").textContent = history.length;
    $("#average-score").textContent = `${average}%`;
    $("#best-score").textContent = `${data.bestScore || 0}%`;
    $("#best-streak").textContent = data.bestStreak || 0;
    $("#stats-subtitle").textContent = history.length ? `Has completado ${history.length} simulacro${history.length === 1 ? "" : "s"}. ¡Sigue así!` : "Completa tu primer simulacro para descubrir tu progreso.";
    $("#topic-chart").innerHTML = TOPICS.map((topic) => {
      const info = data.topicStats[topic]; const score = info?.total ? Math.round((info.correct / info.total) * 100) : 0;
      return `<div class="topic-row"><span>${topic}</span><div class="topic-track"><div class="topic-fill" style="width:${score}%"></div></div><strong>${info?.total ? `${score}%` : "—"}</strong></div>`;
    }).join("");
    $("#history-list").innerHTML = history.length ? history.slice(0, 6).map((attempt) => {
      const date = new Intl.DateTimeFormat("es-EC", { day: "numeric", month: "short" }).format(new Date(attempt.date));
      return `<div class="history-item"><span class="history-icon">✦</span><div><strong>${escapeHtml(attempt.topic)} · ${escapeHtml(attempt.level)}</strong><small>${date} · ${attempt.correct}/${attempt.total} correctas</small></div><span class="history-score">${attempt.score}%</span></div>`;
    }).join("") : `<div class="empty-state">Aún no hay intentos guardados.<br />Tu progreso aparecerá aquí al completar un simulacro.</div>`;
  }

  function toast(message) { const element = $("#toast"); element.textContent = message; element.classList.add("show"); window.clearTimeout(element._timeout); element._timeout = window.setTimeout(() => element.classList.remove("show"), 3200); }
  function playTone(frequency, duration) {
    if (!soundOn) return;
    try { audioContext ||= new (window.AudioContext || window.webkitAudioContext)(); const oscillator = audioContext.createOscillator(); const gain = audioContext.createGain(); oscillator.frequency.value = frequency; gain.gain.setValueAtTime(.045, audioContext.currentTime); gain.gain.exponentialRampToValueAtTime(.001, audioContext.currentTime + duration); oscillator.connect(gain).connect(audioContext.destination); oscillator.start(); oscillator.stop(audioContext.currentTime + duration); } catch { /* Algunos navegadores bloquean el sonido hasta una interacción. */ }
  }
  function launchConfetti() { const host = $("#confetti"); host.innerHTML = ""; const colors = ["#716dff", "#52d9ab", "#ffc962", "#ff738b", "#63c8ff"]; for (let i = 0; i < 70; i++) { const piece = document.createElement("i"); piece.className = "confetti"; piece.style.left = `${Math.random() * 100}vw`; piece.style.background = colors[i % colors.length]; piece.style.setProperty("--x", `${(Math.random() - .5) * 220}px`); piece.style.animationDelay = `${Math.random() * .45}s`; host.append(piece); } window.setTimeout(() => { host.innerHTML = ""; }, 3500); }

  function initEvents() {
    setSelectableGroup($("#topic-options")); setSelectableGroup($("#level-options")); setSelectableGroup($("#amount-options"));
    $$('[data-go]').forEach((button) => button.addEventListener("click", () => showScreen(button.dataset.go)));
    $("#setup-form").addEventListener("submit", (event) => { event.preventDefault(); const form = new FormData(event.currentTarget); startQuiz({ topic: form.get("topic"), level: form.get("level"), amount: Number(form.get("amount")), timer: $("#timer-input").checked }); });
    $("#next-button").addEventListener("click", submitOrContinue);
    $("#skip-button").addEventListener("click", () => { const answered = state.answers[state.index]; if (answered?.done) moveNext(); else skipQuestion(); });
    $("#retry-button").addEventListener("click", () => startQuiz(state.lastSetup));
    $("#review-toggle").addEventListener("click", () => { const list = $("#review-list"); const expanded = !list.classList.contains("hidden"); list.classList.toggle("hidden", expanded); $("#review-toggle").setAttribute("aria-expanded", String(!expanded)); $("#review-toggle").textContent = expanded ? "Mostrar revisión ↓" : "Ocultar revisión ↑"; });
    $("#theme-toggle").addEventListener("click", () => { document.body.classList.toggle("light"); const light = document.body.classList.contains("light"); $("#theme-toggle").textContent = light ? "◐" : "☼"; $("#theme-toggle").setAttribute("aria-label", light ? "Cambiar a modo oscuro" : "Cambiar a modo claro"); localStorage.setItem("infoquiz-theme", light ? "light" : "dark"); });
    $("#sound-toggle").addEventListener("click", () => { soundOn = !soundOn; $("#sound-toggle").textContent = soundOn ? "♬" : "♩"; $("#sound-toggle").setAttribute("aria-pressed", String(soundOn)); toast(soundOn ? "Sonidos activados" : "Sonidos desactivados"); });
    $("#reset-data").addEventListener("click", () => $("#confirm-modal").classList.remove("hidden"));
    $("#cancel-reset").addEventListener("click", () => $("#confirm-modal").classList.add("hidden"));
    $("#confirm-reset").addEventListener("click", () => { data = { ...defaultData }; saveData(); $("#confirm-modal").classList.add("hidden"); renderStats(); toast("Tus datos se restablecieron correctamente."); });
  }

  if (localStorage.getItem("infoquiz-theme") === "light") { document.body.classList.add("light"); $("#theme-toggle").textContent = "◐"; }
  initEvents(); renderStats();
})();
