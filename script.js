/**
 * General Knowledge Quiz Challenge
 *
 * Application Features:
 * - Screen navigation
 * - Player registration
 * - JSON question loading and validation
 * - Answer-key decoding
 * - Difficulty selection
 * - Countdown timer
 * - Automatic question progression
 * - Quiz scoring and results
 * - LocalStorage leaderboard
 * - Confirmation modal
 */

(() => {
  'use strict';

  /* ============================================================
     1. CONSTANTS & APPLICATION STATE
     ============================================================ */

  const STORAGE_KEY = 'quizLeaderboard';
  const QUESTIONS_URL = './questions.json';
  const QUESTIONS_PER_QUIZ = 5;

  // Must match the key used when generating the answerKey values.
  const ANSWER_OBFUSCATION_KEY = 'ARENA2026';

  const DIFFICULTY_TIMERS = {
    easy: 10,
    medium: 10,
    hard: 17
  };

  const VALID_DIFFICULTIES = ['easy', 'medium', 'hard'];
  const VALID_CHOICES = ['A', 'B', 'C'];

  const state = {
    currentScreen: 'home',
    playerName: '',
    selectedDifficulty: '',

    allQuestionsCache: null,
    activeQuestions: [],

    currentQuestionIndex: 0,
    score: 0,

    isQuestionLocked: false,
    isQuizActive: false,
    isLoadingQuestions: false,
    resultSavedForCurrentRun: false,

    timerIntervalId: null,
    questionDeadline: 0,
    questionDurationMs: 10000
  };

  /* ============================================================
     2. DOM ELEMENT REFERENCES
     ============================================================ */

  const dom = {
    topBar: document.getElementById('top-bar'),
    btnHomeNav: document.getElementById('btn-home-nav'),

    screens: {
      home: document.getElementById('screen-home'),
      name: document.getElementById('screen-name'),
      difficulty: document.getElementById('screen-difficulty'),
      quiz: document.getElementById('screen-quiz'),
      results: document.getElementById('screen-results'),
      leaderboard: document.getElementById('screen-leaderboard')
    },

    // Home
    btnStartGame: document.getElementById('btn-start-game'),
    btnOpenLeaderboard: document.getElementById('btn-open-leaderboard'),
    rankingHint: document.getElementById('ranking-hint'),

    // Player registration
    formPlayerName: document.getElementById('form-player-name'),
    inputPlayerName: document.getElementById('input-player-name'),
    btnProceedName: document.getElementById('btn-proceed-name'),

    // Difficulty selection
    displaySetupName: document.getElementById('display-setup-name'),
    quizErrorBanner: document.getElementById('quiz-error-banner'),
    difficultyButtons: document.querySelectorAll('.diff-card'),

    // Quiz gameplay
    hudPlayerName: document.getElementById('hud-player-name'),
    hudDifficulty: document.getElementById('hud-difficulty'),
    hudProgress: document.getElementById('hud-progress'),
    hudTimerText: document.getElementById('hud-timer-text'),

    timerTrack: document.querySelector('.timer-track'),
    timerBarFill: document.getElementById('timer-bar-fill'),

    questionText: document.getElementById('question-text'),

    choiceButtons: document.querySelectorAll('.choice-btn'),

    choiceTexts: {
      A: document.getElementById('choice-text-A'),
      B: document.getElementById('choice-text-B'),
      C: document.getElementById('choice-text-C')
    },

    // Results
    resPlayerName: document.getElementById('res-player-name'),
    resDifficulty: document.getElementById('res-difficulty'),
    resCorrect: document.getElementById('res-correct'),
    resScore: document.getElementById('res-score'),
    resPercentage: document.getElementById('res-percentage'),

    btnPlayAgain: document.getElementById('btn-play-again'),
    btnResultsLeaderboard: document.getElementById('btn-results-leaderboard'),
    btnResultsHome: document.getElementById('btn-results-home'),

    // Leaderboard
    leaderboardContent: document.getElementById('leaderboard-content'),
    btnClearRankings: document.getElementById('btn-clear-rankings'),

    // Confirmation modal
    confirmModal: document.getElementById('confirm-modal'),
    modalTitle: document.getElementById('modal-title'),
    modalMessage: document.getElementById('modal-message'),
    btnModalCancel: document.getElementById('btn-modal-cancel'),
    btnModalConfirm: document.getElementById('btn-modal-confirm')
  };

  let pendingModalConfirmAction = null;

  /* ============================================================
     3. ANSWER OBFUSCATION & DECODING
     ============================================================ */

  /**
   * Decodes an answerKey into its original choice letter.
   *
   * Expected decoded format:
   * "questionId:choiceLetter"
   *
   * Example:
   * "10:C"
   *
   * @param {number|string} questionId
   * @param {string} answerKey
   * @returns {string|null}
   */

  function decodeAnswerKey(questionId, answerKey) {
    if (
      typeof answerKey !== 'string' ||
      answerKey.trim() === ''
    ) {
      return null;
    }

    try {
      const rawBytes = atob(answerKey.trim());

      let decodedText = '';

      for (let i = 0; i < rawBytes.length; i += 1) {
        const keyCode =
          ANSWER_OBFUSCATION_KEY.charCodeAt(
            i % ANSWER_OBFUSCATION_KEY.length
          );

        decodedText += String.fromCharCode(
          rawBytes.charCodeAt(i) ^ keyCode
        );
      }

      const separatorIndex = decodedText.lastIndexOf(':');

      if (separatorIndex === -1) {
        return null;
      }

      const decodedId = decodedText.slice(0, separatorIndex);
      const choiceLetter = decodedText.slice(separatorIndex + 1);

      if (String(questionId) !== decodedId) {
        return null;
      }

      if (!VALID_CHOICES.includes(choiceLetter)) {
        return null;
      }

      return choiceLetter;

    } catch (error) {
      console.warn(
        `Unable to decode answerKey for question ${questionId}:`,
        error
      );

      return null;
    }
  }

  /**
   * Checks whether the player's selected answer is correct.
   *
   * @param {Object} question
   * @param {string} selectedChoice
   * @returns {boolean}
   */

  function isPlayerChoiceCorrect(question, selectedChoice) {
    const correctChoice = decodeAnswerKey(
      question.id,
      question.answerKey
    );

    return (
      correctChoice !== null &&
      selectedChoice === correctChoice
    );
  }

  /* ============================================================
     4. LOCALSTORAGE / LEADERBOARD
     ============================================================ */

  /**
   * Retrieves previously recorded quiz attempts.
   *
   * Invalid records are ignored to prevent corrupted
   * LocalStorage data from crashing the application.
   *
   * @returns {Array}
   */

  function getLeaderboardHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);

      if (!raw) {
        return [];
      }

      const parsed = JSON.parse(raw);

      if (!Array.isArray(parsed)) {
        return [];
      }

      return parsed.filter((entry) => {
        return (
          entry &&
          typeof entry.playerName === 'string' &&
          VALID_DIFFICULTIES.includes(entry.difficulty) &&
          Number.isFinite(entry.score) &&
          Number.isFinite(entry.totalQuestions) &&
          Number.isFinite(entry.percentage) &&
          typeof entry.completedAt === 'string'
        );
      });

    } catch (error) {
      console.warn(
        'Unable to read leaderboard data:',
        error
      );

      return [];
    }
  }

  /**
   * Saves a completed quiz attempt.
   *
   * @param {Object} attemptRecord
   */

  function saveAttemptToStorage(attemptRecord) {
    try {
      const history = getLeaderboardHistory();

      history.push(attemptRecord);

      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(history)
      );

    } catch (error) {
      console.error(
        'Unable to save leaderboard record:',
        error
      );
    }
  }

  /**
   * Deletes all leaderboard records.
   */

  function clearLeaderboardStorage() {
    try {
      localStorage.removeItem(STORAGE_KEY);

    } catch (error) {
      console.error(
        'Unable to clear leaderboard:',
        error
      );
    }
  }

  /**
   * Updates the home-screen leaderboard button.
   */

  function syncRankingButtonState() {
    const history = getLeaderboardHistory();
    const hasHistory = history.length > 0;

    dom.btnOpenLeaderboard.disabled = !hasHistory;

    dom.btnOpenLeaderboard.setAttribute(
      'aria-disabled',
      String(!hasHistory)
    );

    if (hasHistory) {
      dom.btnOpenLeaderboard.title =
        'View player rankings';

      dom.rankingHint.textContent =
        `${history.length} match record${history.length === 1 ? '' : 's'} logged on this terminal.`;

    } else {
      dom.btnOpenLeaderboard.title =
        'Complete at least one quiz to unlock rankings';

      dom.rankingHint.textContent =
        'Complete a match to unlock the local hall of fame.';
    }
  }

  /* ============================================================
     5. MODAL CONTROLLER
     ============================================================ */

  /**
   * Opens the confirmation modal.
   */

  function openConfirmModal(title, message, onConfirm) {
    dom.modalTitle.textContent = title;
    dom.modalMessage.textContent = message;

    pendingModalConfirmAction = onConfirm;

    dom.confirmModal.classList.remove('hidden');

    dom.btnModalCancel.focus();
  }

  /**
   * Closes the confirmation modal.
   */

  function closeConfirmModal() {
    dom.confirmModal.classList.add('hidden');

    pendingModalConfirmAction = null;
  }

  /**
   * Handles confirmation.
   */

  function confirmModalAction() {
    const action = pendingModalConfirmAction;

    closeConfirmModal();

    if (typeof action === 'function') {
      action();
    }
  }

  /* ============================================================
     6. NAVIGATION CONTROLLER
     ============================================================ */

  /**
   * Changes the active application screen.
   *
   * @param {string} targetScreen
   */

  function navigateTo(targetScreen) {
    if (!dom.screens[targetScreen]) {
      console.error(
        `Invalid screen requested: ${targetScreen}`
      );

      return;
    }

    stopQuestionTimer();

    Object.entries(dom.screens).forEach(
      ([screenName, sectionElement]) => {
        sectionElement.classList.toggle(
          'active',
          screenName === targetScreen
        );
      }
    );

    state.currentScreen = targetScreen;

    if (targetScreen === 'home') {
      dom.topBar.classList.add('hidden');

      syncRankingButtonState();

    } else {
      dom.topBar.classList.remove('hidden');
    }

    if (targetScreen === 'leaderboard') {
      renderLeaderboard();
    }
  }

  /**
   * Resets the current quiz session.
   */

  function resetQuizSessionState() {
    stopQuestionTimer();

    state.isQuizActive = false;
    state.isQuestionLocked = false;

    state.activeQuestions = [];
    state.currentQuestionIndex = 0;
    state.score = 0;

    state.selectedDifficulty = '';
    state.resultSavedForCurrentRun = false;

    dom.choiceButtons.forEach((button) => {
      button.disabled = false;
    });
  }

  /**
   * Handles requests to return to the home screen.
   */

  function handleHomeNavigationRequest() {
    if (state.currentScreen === 'quiz' && state.isQuizActive) {
      openConfirmModal(
        'ABANDON CURRENT MATCH?',
        'Your current quiz progress will be lost and will not be saved to the leaderboard.',

        () => {
          resetQuizSessionState();
          navigateTo('home');
        }
      );

      return;
    }

    resetQuizSessionState();

    navigateTo('home');
  }

  /* ============================================================
     7. DIFFICULTY ERROR HANDLING
     ============================================================ */

  /**
   * Displays an error on the difficulty-selection screen.
   *
   * @param {string} message
   */

  function showDifficultyError(message) {
    dom.quizErrorBanner.textContent = message;

    dom.quizErrorBanner.classList.remove('hidden');
  }

  /**
   * Hides the difficulty-selection error.
   */

  function hideDifficultyError() {
    dom.quizErrorBanner.textContent = '';

    dom.quizErrorBanner.classList.add('hidden');
  }

  /**
   * Enables or disables all difficulty cards.
   */

  function setDifficultyButtonsDisabled(disabled) {
    dom.difficultyButtons.forEach((button) => {
      button.disabled = disabled;
      button.setAttribute(
        'aria-disabled',
        String(disabled)
      );
    });
  }

  /* ============================================================
     8. JSON QUESTION LOADING & VALIDATION
     ============================================================ */

  /**
   * Validates an individual question.
   *
   * @param {Object} item
   * @param {number} index
   * @param {Set<string>} seenIds
   */

  function validateQuestion(item, index, seenIds) {
    const location = `JSON array index ${index}`;

    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(
        `Invalid question object at ${location}.`
      );
    }

    const hasValidId =
      (
        typeof item.id === 'number' &&
        Number.isFinite(item.id)
      ) ||
      (
        typeof item.id === 'string' &&
        item.id.trim() !== ''
      );

    if (!hasValidId) {
      throw new Error(
        `Missing or invalid question ID at ${location}.`
      );
    }

    const normalizedId = String(item.id);

    if (seenIds.has(normalizedId)) {
      throw new Error(
        `Duplicate question ID "${normalizedId}" at ${location}.`
      );
    }

    seenIds.add(normalizedId);

    if (
      typeof item.question !== 'string' ||
      item.question.trim() === ''
    ) {
      throw new Error(
        `Question text is missing for question ID ${item.id}.`
      );
    }

    if (!VALID_DIFFICULTIES.includes(item.difficulty)) {
      throw new Error(
        `Invalid difficulty for question ID ${item.id}.`
      );
    }

    if (
      !item.choices ||
      typeof item.choices !== 'object' ||
      Array.isArray(item.choices)
    ) {
      throw new Error(
        `Invalid choices object for question ID ${item.id}.`
      );
    }

    for (const choice of VALID_CHOICES) {
      if (
        typeof item.choices[choice] !== 'string' ||
        item.choices[choice].trim() === ''
      ) {
        throw new Error(
          `Missing or invalid choice ${choice} for question ID ${item.id}.`
        );
      }
    }

    const decodedChoice = decodeAnswerKey(
      item.id,
      item.answerKey
    );

    if (!decodedChoice) {
      throw new Error(
        `Invalid or undecodable answerKey for question ID ${item.id} at ${location}. Check its encoding and question ID.`
      );
    }

    return true;
  }

  /**
   * Loads and validates the questions.json file.
   *
   * The result is cached after successful validation
   * to avoid repeatedly downloading the same data.
   *
   * @returns {Promise<Array>}
   */

  async function loadAndValidateQuestions() {
    if (state.allQuestionsCache) {
      return state.allQuestionsCache;
    }

    const questionUrl = new URL(
      QUESTIONS_URL,
      document.baseURI
    );

    let response;

    // Fetch questions.json.
    try {
      response = await fetch(questionUrl.href, {
        cache: 'no-store'
      });

    } catch (error) {
      throw new Error(
        `Network error while requesting questions.json. Requested URL: ${questionUrl.href}. Make sure the project is running through a local HTTP server, such as VS Code Live Server. Details: ${error.message}`
      );
    }

    // Check HTTP response.
    if (!response.ok) {
      throw new Error(
        `Unable to load questions.json. HTTP ${response.status} ${response.statusText}. Requested URL: ${questionUrl.href}. Verify that questions.json exists in the same directory as index.html.`
      );
    }

    // Parse JSON.
    let data;

    try {
      data = await response.json();

    } catch (error) {
      throw new Error(
        `Unable to decode questions.json. The file may contain invalid JSON syntax. Details: ${error.message}`
      );
    }

    // Validate root structure.
    if (!Array.isArray(data)) {
      throw new Error(
        'Invalid JSON structure: The root element must be an array of question objects.'
      );
    }

    if (data.length === 0) {
      throw new Error(
        'The questions.json file does not contain any questions.'
      );
    }

    // Validate all questions.
    const seenIds = new Set();

    data.forEach((item, index) => {
      validateQuestion(item, index, seenIds);
    });

    // Cache only after every question passes validation.
    state.allQuestionsCache = data;

    console.info(
      `Successfully loaded and validated ${data.length} questions.`
    );

    return data;
  }

  /* ============================================================
     9. QUIZ INITIALIZATION
     ============================================================ */

  /**
   * Starts a quiz using the selected difficulty.
   *
   * @param {string} difficulty
   */

  async function startQuizWithDifficulty(difficulty) {
    if (state.isLoadingQuestions) {
      return;
    }

    if (!VALID_DIFFICULTIES.includes(difficulty)) {
      showDifficultyError(
        `Invalid difficulty selected: ${difficulty}.`
      );

      return;
    }

    hideDifficultyError();

    state.isLoadingQuestions = true;

    setDifficultyButtonsDisabled(true);

    try {
      const allQuestions = await loadAndValidateQuestions();

      const filteredQuestions = allQuestions.filter(
        (question) => question.difficulty === difficulty
      );

      if (filteredQuestions.length < QUESTIONS_PER_QUIZ) {
        throw new Error(
          `Insufficient questions for "${difficulty}" tier. Found ${filteredQuestions.length}, but ${QUESTIONS_PER_QUIZ} are required.`
        );
      }

      // Initialize the new quiz.
      state.selectedDifficulty = difficulty;

      state.activeQuestions = filteredQuestions.slice(
        0,
        QUESTIONS_PER_QUIZ
      );

      state.currentQuestionIndex = 0;
      state.score = 0;

      state.isQuizActive = true;
      state.isQuestionLocked = false;
      state.resultSavedForCurrentRun = false;

      // Update the quiz HUD.
      dom.hudPlayerName.textContent = state.playerName;

      dom.hudDifficulty.textContent =
        difficulty.toUpperCase();

      // Show the gameplay screen.
      navigateTo('quiz');

      // Display the first question.
      renderCurrentQuestion();

    } catch (error) {
      console.error(
        'Quiz startup failed:',
        error
      );

      showDifficultyError(
        `Unable to start quiz: ${error.message}`
      );

    } finally {
      state.isLoadingQuestions = false;

      setDifficultyButtonsDisabled(false);
    }
  }

  /* ============================================================
     10. QUESTION RENDERING
     ============================================================ */

  /**
   * Displays the current question and its choices.
   */

  function renderCurrentQuestion() {
    stopQuestionTimer();

    if (!state.isQuizActive) {
      return;
    }

    const currentQuestion =
      state.activeQuestions[state.currentQuestionIndex];

    if (!currentQuestion) {
      console.error(
        'No question found at index:',
        state.currentQuestionIndex
      );

      completeQuiz();

      return;
    }

    state.isQuestionLocked = false;

    const totalQuestions = state.activeQuestions.length;

    // Update question progress.
    dom.hudProgress.textContent =
      `${state.currentQuestionIndex + 1} / ${totalQuestions}`;

    // Display question.
    dom.questionText.textContent =
      currentQuestion.question;

    // Display answer choices.
    VALID_CHOICES.forEach((letter) => {
      dom.choiceTexts[letter].textContent =
        currentQuestion.choices[letter];
    });

    // Enable answer buttons.
    dom.choiceButtons.forEach((button) => {
      button.disabled = false;
    });

    // Start countdown.
    const seconds =
      DIFFICULTY_TIMERS[state.selectedDifficulty] || 10;

    startQuestionTimer(seconds);
  }

  /* ============================================================
     11. COUNTDOWN TIMER ENGINE
     ============================================================ */

  /**
   * Starts the countdown timer.
   *
   * Uses performance.now() and a deadline rather than
   * simply subtracting 1 every second. This helps maintain
   * accurate timing even when the browser is busy.
   *
   * @param {number} durationSeconds
   */

  function startQuestionTimer(durationSeconds) {
    stopQuestionTimer();

    state.questionDurationMs =
      durationSeconds * 1000;

    state.questionDeadline =
      performance.now() + state.questionDurationMs;

    updateTimerVisuals(
      state.questionDurationMs,
      state.questionDurationMs
    );

    state.timerIntervalId = window.setInterval(() => {
      const remainingMs = Math.max(
        0,
        state.questionDeadline - performance.now()
      );

      updateTimerVisuals(
        remainingMs,
        state.questionDurationMs
      );

      if (remainingMs <= 0) {
        stopQuestionTimer();

        handleTimeExpired();
      }

    }, 50);
  }

  /**
   * Updates countdown text and progress bar.
   *
   * @param {number} remainingMs
   * @param {number} totalMs
   */

  function updateTimerVisuals(remainingMs, totalMs) {
    const ratio =
      totalMs > 0 ? remainingMs / totalMs : 0;

    const percentage = Math.max(
      0,
      Math.min(100, ratio * 100)
    );

    const secondsRemaining = remainingMs / 1000;

    dom.hudTimerText.textContent =
      `${secondsRemaining.toFixed(1)}s`;

    dom.timerBarFill.style.width =
      `${percentage}%`;

    dom.timerTrack.setAttribute(
      'aria-valuenow',
      String(Math.round(percentage))
    );

    dom.timerTrack.setAttribute(
      'aria-valuetext',
      `${secondsRemaining.toFixed(1)} seconds remaining`
    );

    dom.timerBarFill.classList.remove(
      'warning',
      'danger'
    );

    dom.hudTimerText.classList.remove('danger');

    if (ratio <= 0.3) {
      dom.timerBarFill.classList.add('danger');

      dom.hudTimerText.classList.add('danger');

    } else if (ratio <= 0.55) {
      dom.timerBarFill.classList.add('warning');
    }
  }

  /**
   * Stops an active countdown timer.
   */

  function stopQuestionTimer() {
    if (state.timerIntervalId !== null) {
      window.clearInterval(state.timerIntervalId);

      state.timerIntervalId = null;
    }
  }

  /* ============================================================
     12. ANSWER SELECTION & QUESTION PROGRESSION
     ============================================================ */

  /**
   * Processes the player's selected answer.
   *
   * @param {string} selectedChoice
   */

  function handleAnswerSelection(selectedChoice) {
    if (
      !state.isQuizActive ||
      state.isQuestionLocked ||
      !VALID_CHOICES.includes(selectedChoice)
    ) {
      return;
    }

    state.isQuestionLocked = true;

    stopQuestionTimer();

    // Prevent multiple answers.
    dom.choiceButtons.forEach((button) => {
      button.disabled = true;
    });

    const currentQuestion =
      state.activeQuestions[state.currentQuestionIndex];

    if (
      isPlayerChoiceCorrect(
        currentQuestion,
        selectedChoice
      )
    ) {
      state.score += 1;
    }

    advanceToNextQuestion();
  }

  /**
   * Handles a question that reaches zero seconds.
   */

  function handleTimeExpired() {
    if (
      !state.isQuizActive ||
      state.isQuestionLocked
    ) {
      return;
    }

    state.isQuestionLocked = true;

    // No answer means no additional points.
    dom.choiceButtons.forEach((button) => {
      button.disabled = true;
    });

    advanceToNextQuestion();
  }

  /**
   * Advances to the next question or completes the quiz.
   */

  function advanceToNextQuestion() {
    state.currentQuestionIndex += 1;

    if (
      state.currentQuestionIndex <
      state.activeQuestions.length
    ) {
      renderCurrentQuestion();

    } else {
      completeQuiz();
    }
  }

  /* ============================================================
     13. SCORING & RESULTS
     ============================================================ */

  /**
   * Completes the current quiz, calculates the score,
   * saves the result, and displays the results screen.
   */

  function completeQuiz() {
    stopQuestionTimer();

    if (!state.isQuizActive) {
      return;
    }

    state.isQuizActive = false;

    const totalQuestions =
      state.activeQuestions.length;

    const correctAnswers = state.score;

    const percentage =
      totalQuestions > 0
        ? Math.round(
            (correctAnswers / totalQuestions) * 100
          )
        : 0;

    // Prevent duplicate score records.
    if (!state.resultSavedForCurrentRun) {
      state.resultSavedForCurrentRun = true;

      saveAttemptToStorage({
        playerName: state.playerName,
        difficulty: state.selectedDifficulty,
        score: correctAnswers,
        totalQuestions: totalQuestions,
        percentage: percentage,
        completedAt: new Date().toISOString()
      });
    }

    // Populate results.
    dom.resPlayerName.textContent =
      state.playerName;

    dom.resDifficulty.textContent =
      state.selectedDifficulty.toUpperCase();

    dom.resCorrect.textContent =
      `${correctAnswers} of ${totalQuestions}`;

    dom.resScore.textContent =
      `${correctAnswers}/${totalQuestions}`;

    dom.resPercentage.textContent =
      `${percentage}%`;

    // Show results screen.
    navigateTo('results');
  }

  /* ============================================================
     14. LEADERBOARD RENDERING & SORTING
     ============================================================ */

  /**
   * Builds and displays the leaderboard.
   *
   * Scores are sorted from highest to lowest.
   * For tied scores, earlier completion times rank first.
   */

  function renderLeaderboard() {
    const history = getLeaderboardHistory();

    const tiers = [
      {
        key: 'easy',
        label: 'EASY LEVEL'
      },
      {
        key: 'medium',
        label: 'MEDIUM LEVEL'
      },
      {
        key: 'hard',
        label: 'HARD LEVEL'
      }
    ];

    dom.btnClearRankings.disabled =
      history.length === 0;

    dom.leaderboardContent.innerHTML = '';

    tiers.forEach((tier) => {
      const groupElement =
        document.createElement('div');

      groupElement.className = 'lb-group';

      // Difficulty heading.
      const headingElement =
        document.createElement('h3');

      headingElement.className =
        `lb-group-title ${tier.key}`;

      headingElement.textContent = tier.label;

      groupElement.appendChild(headingElement);

      // Get records for this tier.
      const tierEntries = history
        .filter(
          (entry) => entry.difficulty === tier.key
        )
        .sort((a, b) => {
          if (b.score !== a.score) {
            return b.score - a.score;
          }

          return (
            new Date(a.completedAt).getTime() -
            new Date(b.completedAt).getTime()
          );
        });

      if (tierEntries.length === 0) {
        const emptyElement =
          document.createElement('p');

        emptyElement.className = 'lb-empty';

        emptyElement.textContent =
          'No challengers recorded in this tier yet.';

        groupElement.appendChild(emptyElement);

      } else {
        const topScore = tierEntries[0].score;

        const listElement =
          document.createElement('ol');

        listElement.className = 'lb-list';

        tierEntries.forEach((entry, index) => {
          const isTopRank =
            entry.score === topScore;

          const rowElement =
            document.createElement('li');

          rowElement.className =
            `lb-row${isTopRank ? ' top-rank' : ''}`;

          // Player rank.
          const rankElement =
            document.createElement('span');

          rankElement.className = 'lb-rank';

          rankElement.textContent =
            `${index + 1}.`;

          // Player name.
          const nameElement =
            document.createElement('span');

          nameElement.className = 'lb-name';

          nameElement.textContent =
            entry.playerName;

          // Player score.
          const scoreElement =
            document.createElement('span');

          scoreElement.className = 'lb-score';

          scoreElement.textContent =
            `${entry.score}/${entry.totalQuestions}`;

          // Accuracy percentage.
          const percentageElement =
            document.createElement('span');

          percentageElement.className =
            'lb-percent accent-cyan';

          percentageElement.textContent =
            `${entry.percentage}%`;

          // Ranking star.
          const starElement =
            document.createElement('span');

          starElement.className = 'lb-star';

          starElement.setAttribute(
            'aria-label',
            isTopRank ? 'First Place Star' : ''
          );

          starElement.textContent =
            isTopRank ? '★' : '';

          rowElement.append(
            rankElement,
            nameElement,
            scoreElement,
            percentageElement,
            starElement
          );

          listElement.appendChild(rowElement);
        });

        groupElement.appendChild(listElement);
      }

      dom.leaderboardContent.appendChild(groupElement);
    });
  }

  /* ============================================================
     15. EVENT LISTENERS
     ============================================================ */

  function bindEvents() {
    // Start game.
    dom.btnStartGame.addEventListener('click', () => {
      dom.inputPlayerName.value = '';

      dom.btnProceedName.disabled = true;

      navigateTo('name');

      dom.inputPlayerName.focus();
    });

    // Open leaderboard from home.
    dom.btnOpenLeaderboard.addEventListener('click', () => {
      if (!dom.btnOpenLeaderboard.disabled) {
        navigateTo('leaderboard');
      }
    });

    // Home navigation.
    dom.btnHomeNav.addEventListener(
      'click',
      handleHomeNavigationRequest
    );

    // Player-name input validation.
    dom.inputPlayerName.addEventListener('input', () => {
      const trimmedName =
        dom.inputPlayerName.value.trim();

      dom.btnProceedName.disabled =
        trimmedName.length === 0;
    });

    // Player registration.
    dom.formPlayerName.addEventListener(
      'submit',
      (event) => {
        event.preventDefault();

        const trimmedName =
          dom.inputPlayerName.value.trim();

        if (!trimmedName) {
          return;
        }

        state.playerName = trimmedName;

        dom.displaySetupName.textContent =
          trimmedName;

        hideDifficultyError();

        navigateTo('difficulty');
      }
    );

    // Difficulty selection.
    dom.difficultyButtons.forEach((button) => {
      button.addEventListener('click', () => {
        const selectedDifficulty =
          button.getAttribute('data-difficulty');

        if (selectedDifficulty) {
          startQuizWithDifficulty(selectedDifficulty);
        }
      });
    });

    // Answer selection.
    dom.choiceButtons.forEach((button) => {
      button.addEventListener('click', () => {
        const selectedChoice =
          button.getAttribute('data-choice');

        if (selectedChoice) {
          handleAnswerSelection(selectedChoice);
        }
      });
    });

    // Play again.
    dom.btnPlayAgain.addEventListener('click', () => {
      resetQuizSessionState();

      hideDifficultyError();

      navigateTo('difficulty');
    });

    // Results leaderboard.
    dom.btnResultsLeaderboard.addEventListener(
      'click',
      () => {
        navigateTo('leaderboard');
      }
    );

    // Results home.
    dom.btnResultsHome.addEventListener('click', () => {
      resetQuizSessionState();

      navigateTo('home');
    });

    // Clear leaderboard.
    dom.btnClearRankings.addEventListener('click', () => {
      openConfirmModal(
        'CLEAR ALL RANKINGS?',
        'This will permanently delete all saved player scores across Easy, Medium, and Hard tiers from this browser.',

        () => {
          clearLeaderboardStorage();

          syncRankingButtonState();

          renderLeaderboard();
        }
      );
    });

    // Cancel modal.
    dom.btnModalCancel.addEventListener(
      'click',
      closeConfirmModal
    );

    // Confirm modal.
    dom.btnModalConfirm.addEventListener(
      'click',
      confirmModalAction
    );

    // Close modal by clicking outside its content.
    dom.confirmModal.addEventListener(
      'click',
      (event) => {
        if (event.target === dom.confirmModal) {
          closeConfirmModal();
        }
      }
    );

    // Close modal using Escape.
    document.addEventListener('keydown', (event) => {
      if (
        event.key === 'Escape' &&
        !dom.confirmModal.classList.contains('hidden')
      ) {
        closeConfirmModal();
      }
    });
  }

  /* ============================================================
     16. APPLICATION INITIALIZATION
     ============================================================ */

  function init() {
    console.info(
      'General Knowledge Quiz Challenge initialized.'
    );

    syncRankingButtonState();

    bindEvents();

    navigateTo('home');
  }

  // Supports both normal page loading and deferred initialization.
  if (document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      init,
      { once: true }
    );
  } else {
    init();
  }

})();