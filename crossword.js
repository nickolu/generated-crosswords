class CrosswordPuzzle {
  constructor(puzzleData) {
    this.puzzle = puzzleData;
    this.selectedCell = null;
    this.selectedClue = null;
    this.userAnswers = {};
    this.startTime = null;
    this.elapsedTime = 0;
    this.timerAnimationId = null;
    this.isRunning = false;
    this.isPaused = false;
    this.isCompleted = false;
    this.showFeedback = false; // Feedback is disabled by default
    this.gameStarted = false; // Track if game has been started
    this.userName = this.getCookie('crossword_user_name') || null;
    this.currentLeaderboardData = null; // Store current leaderboard data for sharing
    this.userAverageTime = null; // Cache user's median completion time
    this.initialViewportHeight = window.innerHeight; // Store initial viewport height for keyboard detection
    this.keyboardAdjustmentTimeout = null; // For debouncing keyboard adjustments
    this.resizeTimeout = null; // For debouncing window resize events
    this.isKeyboardVisible = false; // Track keyboard state for scroll prevention
    this.keydownHandler = null; // Store reference to keydown event handler for cleanup
    this.visibilityChangeHandler = null; // Store reference to visibilitychange event handler for cleanup
    this._incorrectCount = 0; // Track current incorrect letter count for persistent display
    this._isPuzzleFullyFilled = false; // Track if puzzle is fully filled to determine when to show incorrect count
    this.lastSelectedClueNumber = null; // Track last selected clue number for cycling through across/down
    this.allowsNumbers = this.hasNumbersInAnswers(); // Digits in answers: allow entry, disable number-key clue shortcuts

    // Parse URL flag to allow replaying a completed puzzle without recording stats
    const urlParams = new URLSearchParams(window.location.search);
    this.isResetPlaythrough = urlParams.get('reset') === 'true';

    // Place emojis for leaderboard rankings
    this.placeEmojis = {
      1: '🥇',
      2: '🥈',
      3: '🥉',
      4: '🦥',
      5: '🐌',
      6: '🐢',
      default: '⏳', // For 7th place and beyond
    };

    this.init();
  }

  // Helper method to get the emoji for a given rank
  getRankEmoji(rank) {
    return this.placeEmojis[rank] || this.placeEmojis.default;
  }

  init() {
    console.log('=== INIT START ===');
    console.log('userName:', this.userName);
    console.log('isCompleted:', this.isCompleted);
    console.log('isResetPlaythrough:', this.isResetPlaythrough);

    this.setupGrid();
    this.clearAllFormInputs(); // Ensure clean state
    this.setupTimer();
    this.setupEventListeners();
    this.setupMobileClueNavigator();
    this.updateMobileNavigationVisibility();
    this.setupMobileDynamicSizing();
    this.blurClues();

    // Fetch user's median time early (if username exists) to avoid delay in leaderboard
    if (this.userName) {
      this.calculateUserAverageTime()
        .then(averageTime => {
          this.userAverageTime = averageTime;
        })
        .catch(error => {
          console.warn('Failed to pre-fetch user median time:', error);
        });
    }

    // If reset mode is enabled, skip completion restore and start fresh
    if (this.isResetPlaythrough) {
      this.showGameOverlay();
      this.showStartGameBtn();
    } else {
      // Check if user has already completed this puzzle (only if we have a username)
      if (this.userName) {
        console.log('User has name, checking completion...');
        this.checkExistingCompletion()
          .then(() => {
            // Only show game overlay if puzzle is not already completed
            if (!this.isCompleted) {
              this.showGameOverlay();
              this.showStartGameBtn();
            } else {
              this.hideGameOverlay();
            }
          })
          .catch(error => {
            // If completion check fails, treat as not completed
            console.log('Completion check failed:', error);
            this.showGameOverlay();
            this.showStartGameBtn();
          });
      } else {
        // No username
        console.log('No username, showing overlay for name');
        this.showGameOverlay();
        this.showStartGameBtn();
      }
    }
  }

  // Cookie utility functions
  setCookie(name, value, days = 365) {
    const expires = new Date();
    expires.setTime(expires.getTime() + days * 24 * 60 * 60 * 1000);
    document.cookie = `${name}=${value};expires=${expires.toUTCString()};path=/`;
  }

  getCookie(name) {
    const nameEQ = name + '=';
    const ca = document.cookie.split(';');
    for (let i = 0; i < ca.length; i++) {
      let c = ca[i];
      while (c.charAt(0) === ' ') c = c.substring(1, c.length);
      if (c.indexOf(nameEQ) === 0) return c.substring(nameEQ.length, c.length);
    }
    return null;
  }

  // Check if user has already completed this puzzle
  async checkExistingCompletion() {
    if (!this.puzzle.date) {
      console.log('No puzzle date, returning early');
      return;
    }

    try {
      // Try to load leaderboard data for this puzzle date
      const dataUrl = `mini/leaderboard/${this.puzzle.date}`;
      console.log('Fetching data from:', dataUrl);
      const response = await fetch(dataUrl, {
        method: 'GET',
        mode: 'cors',
        cache: 'no-cache',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
          Expires: '0',
        },
      });

      console.log('Response status:', response.status);
      if (!response.ok) {
        // No completion data exists yet
        throw new Error('Response not ok');
      }

      const leaderboardData = await response.json();
      console.log('Leaderboard data:', leaderboardData);

      // Check if current user has a completion time
      const userCompletionData = leaderboardData[this.userName];
      console.log('User completion data:', userCompletionData);
      if (userCompletionData) {
        // Handle both old format (number) and new format (object with time and completion_timestamp)
        let userCompletionTime;
        if (
          typeof userCompletionData === 'object' &&
          userCompletionData !== null &&
          !Array.isArray(userCompletionData)
        ) {
          // New format with completion_timestamp
          userCompletionTime = userCompletionData.time;
        } else {
          // Old format: just a number
          userCompletionTime = userCompletionData;
        }

        // Validate it's a valid number
        userCompletionTime = parseInt(userCompletionTime, 10);
        if (!isNaN(userCompletionTime) && userCompletionTime > 0) {
          console.log(
            `User ${this.userName} already completed this puzzle in ${userCompletionTime} seconds`
          );
          await this.restoreCompletedPuzzle(userCompletionTime);
        } else {
          console.log('Invalid completion time data:', userCompletionData);
        }
      } else {
        console.log('User not found in leaderboard');
      }
    } catch (error) {
      console.log('No existing completion data found:', error);
    }
  }

  // Restore the puzzle to completed state with all answers filled
  async restoreCompletedPuzzle(completionTimeSeconds) {
    // Set completion state
    this.isCompleted = true;
    this.isRunning = false;
    this.isPaused = true;
    this.elapsedTime = completionTimeSeconds * 1000; // Convert to milliseconds
    this.gameStarted = true; // Mark as started so interface is active

    this.hideGameOverlay();

    // Fill in all the correct answers and make cells non-editable
    this.puzzle.cells.forEach((cell, index) => {
      if (cell && Object.keys(cell).length > 0 && cell.answer) {
        this.userAnswers[index] = cell.answer;

        // Update the visual cell with the answer
        const cellWrapper = document.querySelector(`[data-index="${index}"]`);
        const cellInput = cellWrapper?.querySelector('.cell');
        if (cellInput) {
          cellInput.value = cell.answer;
          // Remove empty state since cell has content
          cellWrapper.classList.remove('empty');
          cellInput.readOnly = true;
        }
      }
    });

    // Update timer display to show completion time
    this.updateTimerDisplay();

    // Enable the share button (both desktop and mobile)
    const persistentShareBtn = document.getElementById('persistentShareBtn');
    if (persistentShareBtn) {
      persistentShareBtn.disabled = false;
    }

    // Also enable mobile share button if it exists and is synced
    const mobileShareBtn = document.getElementById('mobileShareBtn');
    if (mobileShareBtn && persistentShareBtn) {
      mobileShareBtn.disabled = persistentShareBtn.disabled;
    }

    // Disable pause button since puzzle is completed (both desktop and mobile)
    const pauseBtn = document.getElementById('pauseBtn');
    if (pauseBtn) {
      pauseBtn.disabled = true;
    }

    // Also disable mobile pause button if it exists and is synced
    const mobilePauseBtn = document.getElementById('mobilePauseBtn');
    if (mobilePauseBtn && pauseBtn) {
      mobilePauseBtn.disabled = pauseBtn.disabled;
    }

    // Unblur clues since puzzle is completed
    this.unblurClues();
  }

  blurClues() {
    const cluesSection = document.querySelector('.clues-section');
    if (cluesSection) {
      cluesSection.classList.add('blurred');
    }
  }

  unblurClues() {
    const cluesSection = document.querySelector('.clues-section');
    if (cluesSection) {
      cluesSection.classList.remove('blurred');
    }
  }

  showGameOverlay() {
    const overlay = document.getElementById('gameOverlay');
    if (overlay) {
      // This method is now only called when there's no username
      // (the completion check happens separately in init() for users with usernames)
      if (!this.userName) {
        console.log('No username, showing name prompt');
        this.showNamePrompt();
        overlay.style.display = 'flex';
      } else if (!this.isCompleted) {
        this.showWelcomeOverlay();
        overlay.style.display = 'flex';
      }
    }
  }

  showStartGameBtn() {
    const startGameBtn = document.getElementById('startGameBtn');
    if (startGameBtn) {
      startGameBtn.style.display = 'inline';
    }
  }

  showNamePrompt() {
    const overlay = document.getElementById('gameOverlay');
    if (overlay) {
      const overlayContent = overlay.querySelector('.overlay-content');
      if (overlayContent) {
        console.log('Setting overlay content for name prompt');
        overlayContent.innerHTML = `
                    <h2 class="title">Welcome to<br />Manchat Daily Crossword!</h2>
                    <p>Before we start, what's your name?</p>
                    <div style="margin: 20px 0;">
                        <input type="text" id="userNameInput" placeholder="Enter your name" 
                               style="padding: 10px; font-size: 16px; border: 2px solid #333; border-radius: 5px; margin-bottom: 10px; width: 200px;">
                    </div>
                    <button class="start-game-btn" id="saveNameBtn">Save & Continue</button>
                `;

        // Setup event listeners for name input
        const nameInput = document.getElementById('userNameInput');
        const saveBtn = document.getElementById('saveNameBtn');

        if (nameInput && saveBtn) {
          nameInput.addEventListener('keypress', e => {
            if (e.key === 'Enter') {
              this.saveUserName();
            }
          });

          saveBtn.addEventListener('click', () => this.saveUserName());

          // Focus the input
          setTimeout(() => nameInput.focus(), 100);
        }
      }
    }
  }

  saveUserName() {
    const nameInput = document.getElementById('userNameInput');
    if (nameInput && nameInput.value.trim()) {
      this.userName = nameInput.value.trim();
      this.setCookie('crossword_user_name', this.userName);

      this.hideGameOverlay(); // Hide the name prompt overlay

      // In reset mode, skip completion restore and start fresh
      if (this.isResetPlaythrough) {
        this.showGameOverlay();
        // showStartGameBtn() is not needed here as showWelcomeOverlay() already creates the button
        return;
      }

      // Check if this user has already completed the puzzle
      this.checkExistingCompletion()
        .then(() => {
          if (!this.isCompleted) {
            this.showGameOverlay();
            // showStartGameBtn() is not needed here as showWelcomeOverlay() already creates the button
          }
          // If completed, just leave everything hidden (puzzle is already shown)
        })
        .catch(() => {
          // If completion check fails, treat as not completed
          this.showGameOverlay();
          // showStartGameBtn() is not needed here as showWelcomeOverlay() already creates the button
        });
    }
  }

  showWelcomeOverlay() {
    // Don't show welcome overlay if puzzle is already completed
    if (this.isCompleted) {
      this.hideGameOverlay();
      return;
    }

    const overlay = document.getElementById('gameOverlay');
    if (overlay) {
      const overlayContent = overlay.querySelector('.overlay-content');
      if (overlayContent) {
        const greeting = this.userName ? `Welcome back, ${this.userName}!` : 'Welcome!';
        console.log('Setting overlay content for welcome state');
        overlayContent.innerHTML = `
                    <h2 class="title">Manchat Daily<br />Crossword Classic</h2>
                    <p>${greeting}</p>
                    <p>A classic crossword challenge.</p>
                    <h2>Ready?</h2>
                    <button class="start-game-btn" id="startGameBtn">Start the Game</button>
                `;

        // Setup start button event listener with proper mobile Safari handling
        const startGameBtn = document.getElementById('startGameBtn');
        if (startGameBtn) {
          // Remove any existing event listeners to prevent duplicates
          const newStartGameBtn = startGameBtn.cloneNode(true);
          startGameBtn.parentNode.replaceChild(newStartGameBtn, startGameBtn);

          // Add event listener to the new button
          newStartGameBtn.addEventListener('click', e => {
            e.preventDefault();
            e.stopPropagation();
            console.log('Start game button clicked');
            this.startGame();
          });

          // Also add touchstart for better mobile Safari support
          newStartGameBtn.addEventListener('touchstart', e => {
            e.preventDefault();
            e.stopPropagation();
            console.log('Start game button touched');
            this.startGame();
          });
        }
      }
    }
  }

  hideGameOverlay() {
    const overlay = document.getElementById('gameOverlay');
    if (overlay) {
      overlay.style.display = 'none';
    }
  }

  showPauseOverlay() {
    const overlay = document.getElementById('gameOverlay');
    if (overlay) {
      // Update overlay content for pause state
      const overlayContent = overlay.querySelector('.overlay-content');
      if (overlayContent) {
        console.log('Setting overlay content for pause state');
        overlayContent.innerHTML = `
                    <h2>Game Paused ⏸️</h2>
                    <p>Your progress is saved. Click "Resume" to continue your puzzle.</p>
                    <button class="start-game-btn" id="resumeGameBtn">Resume Game</button>
                `;

        // Add event listener to the resume button
        const resumeBtn = overlayContent.querySelector('#resumeGameBtn');
        if (resumeBtn) {
          resumeBtn.addEventListener('click', () => this.resumeFromPause());
        }
      }
      overlay.style.display = 'flex';
    }
  }

  resumeFromPause() {
    this.startTimer();
    // Restore focus to the currently selected cell
    if (this.selectedCell !== null) {
      const wrappers = document.querySelectorAll('.cell-wrapper');
      const targetWrapper = wrappers[this.selectedCell];
      const targetInput = targetWrapper?.querySelector('.cell');
      if (targetInput) {
        setTimeout(() => {
          targetInput.focus();
        }, 100);
      }
    }
  }

  startGame() {
    this.gameStarted = true;
    this.hideGameOverlay();
    this.unblurClues();
    this.startTimer();
    this.focusFirstAcrossWord();

    // Auto-scroll to crossword grid on mobile after starting the game
    if (window.innerWidth <= 768) {
      this.scrollToCrosswordOnStart();
      // Ensure mobile navigation is properly visible after scroll
      this.updateMobileNavigationVisibility();
      // Recalculate mobile sizing now that the overlay is hidden
      this.updateMobileDynamicSizing();
    }
  }

  focusFirstAcrossWord() {
    // Find the first clue in the 'across' direction
    const acrossClueList = this.puzzle.clueLists.find(list => list.name.toLowerCase() === 'across');

    if (acrossClueList && acrossClueList.clues && acrossClueList.clues.length > 0) {
      const firstAcrossClueIndex = acrossClueList.clues[0];
      this.selectClue(firstAcrossClueIndex);
    }
  }

  setupGrid() {
    // Set the grid columns dynamically based on puzzle width with responsive sizing
    const grid = document.querySelector('.grid');
    if (grid && this.puzzle.dimensions) {
      // Use CSS custom property for responsive cell sizing
      grid.style.gridTemplateColumns = `repeat(${this.puzzle.dimensions.width}, var(--cell-size))`;
    }
  }

  clearAllFormInputs() {
    console.log('=== CLEARING ALL FORM INPUTS ===');
    console.log('Current userAnswers before clear:', { ...this.userAnswers });

    // Clear all form inputs to prevent state carryover between puzzles
    const inputs = document.querySelectorAll('#crossword input.cell');
    console.log('Found', inputs.length, 'input elements to clear');
    inputs.forEach((input, index) => {
      if (input.value) {
        console.log(`Clearing input ${index} with value:`, input.value);
      }
      input.value = '';
      input.removeAttribute('value');
    });

    // Reset userAnswers object to be completely clean
    this.userAnswers = {};
    console.log('userAnswers reset to:', this.userAnswers);

    // Clear any selected state
    this.selectedCell = null;
    this.selectedClue = null;

    // Remove any visual selections
    document.querySelectorAll('.cell-wrapper.selected, .cell.selected').forEach(el => {
      el.classList.remove('selected');
    });
    document.querySelectorAll('.clue-item.active').forEach(el => {
      el.classList.remove('active');
    });

    console.log('=== FORM INPUTS CLEARED ===');
  }

  setupMobileClueNavigator() {
    const prevBtn = document.getElementById('prevClueBtn');
    const nextBtn = document.getElementById('nextClueBtn');

    if (prevBtn && nextBtn) {
      prevBtn.addEventListener('click', () => this.navigateToPreviousClue());
      nextBtn.addEventListener('click', () => this.navigateToNextClue());
    }

    // Initialize with empty state
    this.updateMobileClueDisplay();

    // Set up initial positioning (this will be enhanced by setupMobileDynamicSizing)
    this.adjustMobileClueNavigatorForKeyboard();
  }

  setupTimer() {
    const pauseBtn = document.getElementById('pauseBtn');
    const persistentShareBtn = document.getElementById('persistentShareBtn');
    const feedbackToggle = document.getElementById('feedbackToggle');
    const leaderboardBtn = document.getElementById('leaderboardBtn');

    pauseBtn.addEventListener('click', () => this.pauseTimer());

    if (persistentShareBtn) {
      persistentShareBtn.addEventListener('click', () => this.shareScore());
    }

    if (feedbackToggle) {
      feedbackToggle.addEventListener('change', e => this.toggleFeedback(e.target.checked));
    }

    if (leaderboardBtn) {
      leaderboardBtn.addEventListener('click', () => this.showLeaderboard());
    }

    // Setup leaderboard modal close functionality
    const closeLeaderboardBtn = document.getElementById('closeLeaderboardBtn');
    const leaderboardModal = document.getElementById('leaderboardModal');
    const leaderboardShareBtn = document.getElementById('leaderboardShareBtn');
    const shareLeaderboardBtn = document.getElementById('shareLeaderboardBtn');

    if (closeLeaderboardBtn) {
      closeLeaderboardBtn.addEventListener('click', () => this.hideLeaderboard());
    }

    if (leaderboardModal) {
      leaderboardModal.addEventListener('click', e => {
        if (e.target === leaderboardModal) {
          this.hideLeaderboard();
        }
      });
    }

    if (leaderboardShareBtn) {
      leaderboardShareBtn.addEventListener('click', () => this.shareScore());
    }

    if (shareLeaderboardBtn) {
      shareLeaderboardBtn.addEventListener('click', () => this.shareLeaderboard());
    }

    const nextIncompleteBtn = document.getElementById('nextIncompleteBtn');
    if (nextIncompleteBtn) {
      nextIncompleteBtn.addEventListener('click', () => {
        const target = nextIncompleteBtn.dataset.puzzle;
        if (target) {
          window.location.href = `mini?puzzle=${encodeURIComponent(target)}`;
        }
      });
    }

    const allCompleteArchiveBtn = document.getElementById('allCompleteArchiveBtn');
    if (allCompleteArchiveBtn) {
      allCompleteArchiveBtn.addEventListener('click', () => {
        window.location.href = 'mini-archive';
      });
    }

    // Auto-pause when browser tab loses focus (but not if puzzle is completed)
    // Store reference to the visibilitychange handler so we can remove it later
    if (this.visibilityChangeHandler) {
      document.removeEventListener('visibilitychange', this.visibilityChangeHandler);
    }

    this.visibilityChangeHandler = () => {
      if (
        document.hidden &&
        this.isRunning &&
        !this.isPaused &&
        this.gameStarted &&
        !this.isCompleted
      ) {
        this.pauseTimer();
      }
    };

    document.addEventListener('visibilitychange', this.visibilityChangeHandler);

    // Handle window resize to show/hide mobile navigation
    window.addEventListener('resize', () => {
      this.handleWindowResize();
    });

    // Handle orientation change on mobile devices
    window.addEventListener('orientationchange', () => {
      // Small delay to let orientation change complete
      setTimeout(() => {
        this.handleWindowResize();
        this.updateMobileDynamicSizing();
        this.updateMobileClueNavigatorPosition();
      }, 200);
    });

    // Setup mobile options menu
    this.setupMobileOptionsMenu();

    // Setup iOS viewport height fix
    this.setupIOSViewportFix();
  }

  startTimer() {
    if (!this.isRunning) {
      this.startTime = Date.now() - this.elapsedTime;
      this.isRunning = true;
      this.isPaused = false;
    } else if (this.isPaused) {
      this.startTime = Date.now() - this.elapsedTime;
      this.isPaused = false;
    }

    // Remove blur from clues when starting and hide any overlays
    this.unblurClues();
    this.hideGameOverlay();

    this.startTimerAnimation();

    document.getElementById('pauseBtn').disabled = false;
  }

  startTimerAnimation() {
    if (this.timerAnimationId) {
      cancelAnimationFrame(this.timerAnimationId);
    }

    let lastSeconds = -1;

    const animate = () => {
      if (!this.isPaused && this.isRunning && this.startTime !== null) {
        this.elapsedTime = Date.now() - this.startTime;

        // Only update display when seconds change to avoid unnecessary DOM updates
        const currentSeconds = Math.floor(this.elapsedTime / 1000);
        if (currentSeconds !== lastSeconds) {
          this.updateTimerDisplay();
          lastSeconds = currentSeconds;
        }

        this.timerAnimationId = requestAnimationFrame(animate);
      }
    };

    this.timerAnimationId = requestAnimationFrame(animate);
  }

  pauseTimer() {
    if (this.timerAnimationId) {
      cancelAnimationFrame(this.timerAnimationId);
      this.timerAnimationId = null;
    }
    this.isPaused = true;

    // Show overlay and blur clues when paused
    this.showPauseOverlay();
    this.blurClues();

    document.getElementById('pauseBtn').disabled = true;
  }

  updateTimerDisplay() {
    // Ensure elapsedTime is a valid number
    const elapsedTime =
      this.elapsedTime && !isNaN(this.elapsedTime) && this.elapsedTime >= 0 ? this.elapsedTime : 0;

    const minutes = Math.floor(elapsedTime / 60000);
    const seconds = Math.floor((elapsedTime % 60000) / 1000);
    const timeDisplay = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;

    // Create desktop and mobile displays
    let desktopDisplay = timeDisplay;
    let mobileDisplay = timeDisplay;

    if (this._incorrectCount > 0 && !this.isCompleted && this._isPuzzleFullyFilled) {
      // Desktop: Full text format
      desktopDisplay = `${timeDisplay} - ${this._incorrectCount} letter${this._incorrectCount === 1 ? '' : 's'} incorrect`;
      // Mobile: Compact format with emoji
      mobileDisplay = `${timeDisplay} - ${this._incorrectCount} ❌`;
    }

    // Update timer displays with appropriate format
    const desktopTimer = document.getElementById('timer');
    const mobileTimer = document.getElementById('mobileTimer');
    const mobileTimerMain = document.getElementById('mobileTimerMain');

    if (desktopTimer) desktopTimer.textContent = desktopDisplay;
    if (mobileTimer) mobileTimer.textContent = mobileDisplay;
    if (mobileTimerMain) mobileTimerMain.textContent = mobileDisplay;
  }

  formatTime(milliseconds) {
    const minutes = Math.floor(milliseconds / 60000);
    const seconds = Math.floor((milliseconds % 60000) / 1000);
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
  }

  toggleFeedback(enabled) {
    this.showFeedback = enabled;
    // Update all existing cells to show/hide feedback
    this.updateAllCellsFeedback();
  }

  updateAllCellsFeedback() {
    const cells = document.querySelectorAll('.cell');
    cells.forEach((cellElement, index) => {
      const cell = this.puzzle.cells[index];
      const userAnswer = this.userAnswers[index];

      if (cell && userAnswer) {
        if (this.showFeedback) {
          // Remove any existing autocheck classes
          cellElement.classList.remove('autocheck-correct', 'autocheck-incorrect');
          // Add appropriate autocheck class
          if (cell.answer === userAnswer) {
            cellElement.classList.add('autocheck-correct');
          } else {
            cellElement.classList.add('autocheck-incorrect');
          }
        } else {
          // Remove autocheck classes and inline background styles
          cellElement.classList.remove('autocheck-correct', 'autocheck-incorrect');
          cellElement.style.removeProperty('background');
        }
      }
    });
  }

  setupEventListeners() {
    // Store reference to the keydown handler so we can remove it later
    if (this.keydownHandler) {
      document.removeEventListener('keydown', this.keydownHandler);
    }

    this.keydownHandler = e => {
      this.handleKeyDown(e);
    };

    document.addEventListener('keydown', this.keydownHandler);

    // Setup cell event listeners
    document.querySelectorAll('.cell-wrapper').forEach(wrapper => {
      const cellIndex = parseInt(wrapper.dataset.index);
      const input = wrapper.querySelector('.cell');
      if (input) {
        wrapper.addEventListener('click', e => this.handleCellClick(cellIndex, e));
        // Add input cleanup for paste/edge cases (but don't handle normal typing)
        input.addEventListener('input', e => this.cleanupInput(e, cellIndex));
      }
    });

    // Setup clue event listeners
    document.querySelectorAll('.clue-item').forEach(item => {
      const clueIndex = parseInt(item.dataset.clueIndex);
      item.addEventListener('click', () => this.selectClue(clueIndex));
    });

    // iOS scroll prevention is disabled to allow natural scrolling behavior
    // This prevents issues with scrolling to top on iOS devices

    // Mobile cell scroll prevention will be set up after grid generation
  }

  // Setup mobile options menu functionality
  setupMobileOptionsMenu() {
    const mobileOptionsBtn = document.getElementById('mobileOptionsBtn');
    const mobileOptionsMenu = document.getElementById('mobileOptionsMenu');

    if (mobileOptionsBtn && mobileOptionsMenu) {
      // Remove any existing event listeners to prevent duplicates
      const newMobileOptionsBtn = mobileOptionsBtn.cloneNode(true);
      mobileOptionsBtn.parentNode.replaceChild(newMobileOptionsBtn, mobileOptionsBtn);

      // Toggle menu on button click
      newMobileOptionsBtn.addEventListener('click', e => {
        e.stopPropagation();
        const isVisible = mobileOptionsMenu.style.display === 'block';
        mobileOptionsMenu.style.display = isVisible ? 'none' : 'block';
      });

      // Store reference to the click outside handler so we can remove it later
      if (this.mobileMenuClickHandler) {
        document.removeEventListener('click', this.mobileMenuClickHandler);
      }

      this.mobileMenuClickHandler = e => {
        if (!mobileOptionsMenu.contains(e.target) && !newMobileOptionsBtn.contains(e.target)) {
          mobileOptionsMenu.style.display = 'none';
        }
      };

      // Close menu when clicking outside
      document.addEventListener('click', this.mobileMenuClickHandler);

      // Connect mobile buttons to their desktop counterparts
      this.connectMobileButtons();
    }
  }

  // Connect mobile option buttons to desktop functionality
  connectMobileButtons() {
    // Pause button
    const mobilePauseBtn = document.getElementById('mobilePauseBtn');
    const desktopPauseBtn = document.getElementById('pauseBtn');
    if (mobilePauseBtn && desktopPauseBtn) {
      mobilePauseBtn.addEventListener('click', () => {
        desktopPauseBtn.click();
        this.closeMobileOptionsMenu();
      });
      // Sync disabled state
      this.syncButtonStates(mobilePauseBtn, desktopPauseBtn);
    }

    // Share button
    const mobileShareBtn = document.getElementById('mobileShareBtn');
    const desktopShareBtn = document.getElementById('persistentShareBtn');
    if (mobileShareBtn && desktopShareBtn) {
      mobileShareBtn.addEventListener('click', () => {
        desktopShareBtn.click();
        this.closeMobileOptionsMenu();
      });
      this.syncButtonStates(mobileShareBtn, desktopShareBtn);
    }

    // Leaderboard button
    const mobileLeaderboardBtn = document.getElementById('mobileLeaderboardBtn');
    const desktopLeaderboardBtn = document.getElementById('leaderboardBtn');
    if (mobileLeaderboardBtn && desktopLeaderboardBtn) {
      mobileLeaderboardBtn.addEventListener('click', () => {
        desktopLeaderboardBtn.click();
        this.closeMobileOptionsMenu();
      });
    }

    // Feedback toggle
    const mobileFeedbackToggle = document.getElementById('mobileFeedbackToggle');
    const desktopFeedbackToggle = document.getElementById('feedbackToggle');
    if (mobileFeedbackToggle && desktopFeedbackToggle) {
      mobileFeedbackToggle.addEventListener('change', e => {
        desktopFeedbackToggle.checked = e.target.checked;
        desktopFeedbackToggle.dispatchEvent(new Event('change'));
      });
      // Sync initial state
      mobileFeedbackToggle.checked = desktopFeedbackToggle.checked;
    }
  }

  // Sync button enabled/disabled states
  syncButtonStates(mobileBtn, desktopBtn) {
    const observer = new MutationObserver(() => {
      mobileBtn.disabled = desktopBtn.disabled;
    });
    observer.observe(desktopBtn, { attributes: true, attributeFilter: ['disabled'] });
    // Set initial state
    mobileBtn.disabled = desktopBtn.disabled;
  }

  // Close mobile options menu
  closeMobileOptionsMenu() {
    const mobileOptionsMenu = document.getElementById('mobileOptionsMenu');
    if (mobileOptionsMenu) {
      mobileOptionsMenu.style.display = 'none';
    }
  }

  // Setup iOS viewport height fix and scroll prevention
  setupIOSViewportFix() {
    if (window.innerWidth <= 768) {
      const setViewportHeight = () => {
        const pageContainer = document.querySelector('.page-container');
        if (pageContainer) {
          // Use the actual visual viewport height
          const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
          pageContainer.style.height = `${vh}px`;
          console.log('Setting viewport height to:', vh + 'px');
        }
      };

      // Set initial height
      setViewportHeight();

      // Prevent scrolling but allow crossword interactions
      const preventScroll = e => {
        // Allow touch events on crossword elements
        if (
          e.target.closest('.cell-wrapper') ||
          e.target.closest('.mobile-options-menu') ||
          e.target.closest('.mobile-options-btn') ||
          e.target.closest('.clue-item')
        ) {
          return true; // Allow the event
        }

        // Prevent scrolling everywhere else
        e.preventDefault();
        e.stopPropagation();
        return false;
      };

      // Add scroll prevention listeners
      document.addEventListener('touchmove', preventScroll, { passive: false });
      document.addEventListener(
        'scroll',
        e => {
          e.preventDefault();
          window.scrollTo(0, 0);
        },
        { passive: false }
      );
      document.addEventListener('wheel', preventScroll, { passive: false });

      // Prevent scrolling on window
      window.addEventListener(
        'scroll',
        () => {
          window.scrollTo(0, 0);
        },
        { passive: false }
      );

      // Update on viewport changes (keyboard show/hide)
      if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', setViewportHeight);
        window.visualViewport.addEventListener('scroll', preventScroll);
      } else {
        // Fallback for older browsers
        window.addEventListener('resize', setViewportHeight);
        window.addEventListener('orientationchange', () => {
          setTimeout(setViewportHeight, 100);
        });
      }

      // Also listen for focus/blur on inputs to catch keyboard events
      document.addEventListener('focusin', e => {
        if (e.target.classList.contains('cell')) {
          setTimeout(setViewportHeight, 300);
        }
      });

      document.addEventListener('focusout', e => {
        if (e.target.classList.contains('cell')) {
          setTimeout(setViewportHeight, 300);
        }
      });

      // Force scroll position to stay at 0,0
      const lockScroll = () => {
        window.scrollTo(0, 0);
        document.body.scrollTop = 0;
        document.documentElement.scrollTop = 0;
      };

      // Lock scroll position repeatedly
      setInterval(lockScroll, 100);

      console.log('iOS viewport fix and scroll prevention enabled');
    }
  }

  getClueDirection(clueIndex) {
    // Find which direction list contains this clue
    for (const clueList of this.puzzle.clueLists) {
      if (clueList.clues.includes(clueIndex)) {
        return clueList.name.toLowerCase(); // "across" or "down"
      }
    }
    return null;
  }

  // Check if puzzle answers contain any numbers
  hasNumbersInAnswers() {
    for (const cell of this.puzzle.cells) {
      if (cell && cell.answer && /\d/.test(cell.answer)) {
        return true;
      }
    }
    return false;
  }

  // Find clues by number (returns array of clue indices: [acrossClueIndex, downClueIndex] or [clueIndex] if only one exists)
  findCluesByNumber(number) {
    const acrossClueList = this.puzzle.clueLists.find(list => list.name.toLowerCase() === 'across');
    const downClueList = this.puzzle.clueLists.find(list => list.name.toLowerCase() === 'down');

    const acrossClue = acrossClueList?.clues.find(clueIndex => {
      const clue = this.puzzle.clues[clueIndex];
      return clue && clue.label === String(number);
    });

    const downClue = downClueList?.clues.find(clueIndex => {
      const clue = this.puzzle.clues[clueIndex];
      return clue && clue.label === String(number);
    });

    const clues = [];
    if (acrossClue !== undefined) clues.push(acrossClue);
    if (downClue !== undefined) clues.push(downClue);

    return clues;
  }

  // Select clue by number, cycling through across and down if both exist
  selectClueByNumber(number) {
    const clues = this.findCluesByNumber(number);

    if (clues.length === 0) {
      return false; // No clue with this number
    }

    if (clues.length === 1) {
      // Only one clue with this number, select it
      this.selectClue(clues[0]);
      this.lastSelectedClueNumber = number;
      return true;
    }

    // Both across and down exist - cycle through them
    if (this.lastSelectedClueNumber === number && this.selectedClue !== null) {
      // We're on the same number, cycle to the other direction
      const currentIndex = clues.indexOf(this.selectedClue);
      if (currentIndex !== -1) {
        const nextIndex = (currentIndex + 1) % clues.length;
        this.selectClue(clues[nextIndex]);
        this.lastSelectedClueNumber = number;
        return true;
      }
    }

    // First time selecting this number, or not currently on this number
    // Start with across (first in array)
    this.selectClue(clues[0]);
    this.lastSelectedClueNumber = number;
    return true;
  }

  selectCell(index, forceToggle = false) {
    const wrappers = document.querySelectorAll('.cell-wrapper');
    const clueItems = document.querySelectorAll('.clue-item');
    const cell = this.puzzle.cells[index];

    if (!cell || !cell.clues || cell.clues.length === 0) {
      return; // Invalid cell
    }

    let targetClueIndex = null;

    if (
      forceToggle &&
      this.selectedClue !== null &&
      cell.clues.includes(this.selectedClue) &&
      cell.clues.length > 1
    ) {
      // Explicit toggle request - switch to the other clue
      targetClueIndex = cell.clues.find(clueIndex => clueIndex !== this.selectedClue);
    } else if (this.selectedClue !== null && cell.clues.includes(this.selectedClue)) {
      // Cell is part of current word - keep the same word selected
      targetClueIndex = this.selectedClue;
    } else {
      // New cell - try to maintain direction, or use first clue
      if (this.selectedClue !== null) {
        const currentDirection = this.getClueDirection(this.selectedClue);
        // Look for a clue in the same direction
        targetClueIndex =
          cell.clues.find(clueIndex => this.getClueDirection(clueIndex) === currentDirection) ||
          cell.clues[0];
      } else {
        // No previous selection
        targetClueIndex = cell.clues[0];
      }
    }

    // Clear previous selections
    wrappers.forEach(wrapper => {
      wrapper.classList.remove('selected', 'highlighted', 'empty');
    });
    clueItems.forEach(item => item.classList.remove('selected'));

    // Set new selection
    this.selectedCell = index;
    this.selectedClue = targetClueIndex;

    // Find the target wrapper using data-index attribute
    const targetWrapper = document.querySelector(`.cell-wrapper[data-index="${index}"]`);
    const targetInput = targetWrapper?.querySelector('.cell');
    if (targetWrapper && targetInput) {
      targetWrapper.classList.add('selected');
      this.updateCellEmptyState(targetWrapper, index);

      // Focus handling for mobile vs desktop
      if (window.innerWidth <= 640) {
        // On mobile, only focus if needed for keyboard input, and prevent scrolling
        // Use a more aggressive approach to prevent any scrolling
        const currentScrollTop = window.pageYOffset || document.documentElement.scrollTop;
        targetInput.focus({ preventScroll: true });
        // Immediately restore scroll position if it changed
        setTimeout(() => {
          const newScrollTop = window.pageYOffset || document.documentElement.scrollTop;
          if (Math.abs(newScrollTop - currentScrollTop) > 5) {
            window.scrollTo({ top: currentScrollTop, behavior: 'instant' });
          }
        }, 0);
      } else {
        targetInput.focus();
        targetInput.select();
      }
    }

    // Highlight the word and clue
    if (targetClueIndex !== null) {
      this.highlightWord(targetClueIndex);
      const clueItem = document.querySelector(`[data-clue-index="${targetClueIndex}"]`);
      if (clueItem) {
        clueItem.classList.add('selected');
      }
    }

    // Start timer on first interaction (only if game has been started)
    if (this.gameStarted && !this.isRunning && !this.isPaused) {
      this.startTimer();
    }

    // Unblur clues when a cell is selected on mobile, even if game hasn't started
    if (window.innerWidth <= 768) {
      this.unblurClues();
    }

    // Update mobile clue navigator
    this.updateMobileClueDisplay();
  }

  handleCellClick(index, event = null) {
    const cell = this.puzzle.cells[index];

    // Prevent default behavior and scrolling on mobile
    if (event && window.innerWidth <= 768) {
      event.preventDefault();
      // Store current scroll position to restore if needed
      const currentScrollTop = window.pageYOffset || document.documentElement.scrollTop;

      // Use setTimeout to restore scroll position after any potential browser scrolling
      setTimeout(() => {
        if (
          Math.abs((window.pageYOffset || document.documentElement.scrollTop) - currentScrollTop) >
          10
        ) {
          window.scrollTo({ top: currentScrollTop, behavior: 'instant' });
        }
      }, 0);
    }

    // Check if this is a click on the same cell that's already selected
    // and the cell has multiple clues (crossing words)
    if (
      this.selectedCell === index &&
      this.selectedClue !== null &&
      cell &&
      cell.clues &&
      cell.clues.includes(this.selectedClue) &&
      cell.clues.length > 1
    ) {
      // Toggle to the crossing word
      this.selectCell(index, true);
    } else {
      // Normal selection
      this.selectCell(index, false);
    }
  }

  selectClue(clueIndex) {
    const clueItems = document.querySelectorAll('.clue-item');
    clueItems.forEach(item => item.classList.remove('selected'));

    const wrappers = document.querySelectorAll('.cell-wrapper');
    wrappers.forEach(wrapper => {
      wrapper.classList.remove('selected', 'highlighted', 'empty');
    });

    this.selectedClue = clueIndex;

    // Track the clue number for cycling
    const clue = this.puzzle.clues[clueIndex];
    if (clue && clue.label) {
      const clueNumber = parseInt(clue.label, 10);
      if (!isNaN(clueNumber)) {
        this.lastSelectedClueNumber = clueNumber;
      }
    }

    const clueItem = document.querySelector(`[data-clue-index="${clueIndex}"]`);
    if (clueItem) {
      clueItem.classList.add('selected');
    }

    this.highlightWord(clueIndex);

    // Focus on first unfilled cell of the word, or first cell if all filled
    let targetCellIndex = clue.cells[0]; // default to first cell

    // Find first unfilled cell
    for (const cellIndex of clue.cells) {
      if (!this.userAnswers[cellIndex]) {
        targetCellIndex = cellIndex;
        break;
      }
    }

    // Find the target wrapper using data-index attribute
    const targetWrapper = document.querySelector(`.cell-wrapper[data-index="${targetCellIndex}"]`);
    const targetInput = targetWrapper?.querySelector('.cell');
    if (targetWrapper && targetInput) {
      this.selectedCell = targetCellIndex;
      targetWrapper.classList.add('selected');
      this.updateCellEmptyState(targetWrapper, targetCellIndex);

      // Focus handling for mobile vs desktop
      if (window.innerWidth <= 640) {
        // On mobile, only focus if needed for keyboard input, and prevent scrolling
        // Use a more aggressive approach to prevent any scrolling
        const currentScrollTop = window.pageYOffset || document.documentElement.scrollTop;
        targetInput.focus({ preventScroll: true });
        // Immediately restore scroll position if it changed
        setTimeout(() => {
          const newScrollTop = window.pageYOffset || document.documentElement.scrollTop;
          if (Math.abs(newScrollTop - currentScrollTop) > 5) {
            window.scrollTo({ top: currentScrollTop, behavior: 'instant' });
          }
        }, 0);
      } else {
        targetInput.focus();
        targetInput.select();
      }
    }

    // Start timer on first interaction (only if game has been started)
    if (this.gameStarted && !this.isRunning && !this.isPaused) {
      this.startTimer();
    }

    // Unblur clues when a clue is selected on mobile, even if game hasn't started
    if (window.innerWidth <= 768) {
      this.unblurClues();
    }

    // Update mobile clue navigator
    this.updateMobileClueDisplay();
  }

  highlightWord(clueIndex) {
    const clue = this.puzzle.clues[clueIndex];

    clue.cells.forEach(cellIndex => {
      // Only highlight valid, non-black cells that are part of this clue
      const cell = this.puzzle.cells[cellIndex];
      if (cell && Object.keys(cell).length > 0) {
        // Find the wrapper element using data-index attribute
        const wrapper = document.querySelector(`.cell-wrapper[data-index="${cellIndex}"]`);
        if (wrapper) {
          wrapper.classList.add('highlighted');
        }
      }
    });
  }

  cleanupInput(event, cellIndex) {
    // Simple cleanup for paste/edge cases - only ensures valid single character
    const value = event.target.value.toUpperCase();
    const validCharPattern = this.allowsNumbers ? /[A-Z0-9]/ : /[A-Z]/;
    const firstValidChar = value.match(validCharPattern)?.[0] || '';

    if (firstValidChar && firstValidChar !== value) {
      // Input has invalid characters or multiple characters, clean it
      event.target.value = firstValidChar;
      this.userAnswers[cellIndex] = firstValidChar;
    } else if (firstValidChar) {
      // Valid single character - ensure userAnswers is updated (important for mobile browsers)
      this.userAnswers[cellIndex] = firstValidChar;
    } else if (!firstValidChar && value) {
      // Input has no valid characters but has content, clear it
      event.target.value = '';
      delete this.userAnswers[cellIndex];
    }

    // Update visual state to match
    const wrapper = event.target.closest('.cell-wrapper');
    if (wrapper) this.updateCellEmptyState(wrapper, cellIndex);

    // Check completion and provide feedback if the cleanup resulted in a valid character
    if (firstValidChar) {
      this.checkPuzzleCompletion();
      // The incorrect count is now shown persistently in the timer display via checkPuzzleCompletion()
      if (this.showFeedback) {
        const cell = this.puzzle.cells[cellIndex];
        // Remove any existing autocheck classes
        event.target.classList.remove('autocheck-correct', 'autocheck-incorrect');
        if (cell && cell.answer === firstValidChar) {
          event.target.classList.add('autocheck-correct');
        } else {
          event.target.classList.add('autocheck-incorrect');
        }
      }
    }
  }

  updateCellEmptyState(wrapperElement, cellIndex) {
    // Add or remove 'empty' class and cursor element based on whether the cell has content
    const hasContent = this.userAnswers[cellIndex] && this.userAnswers[cellIndex].length > 0;

    if (hasContent) {
      wrapperElement.classList.remove('empty');
    } else {
      wrapperElement.classList.add('empty');
    }
  }

  checkPuzzleCompletion() {
    let allCorrect = true;
    let allFilled = true;
    let incorrectCount = 0;

    this.puzzle.cells.forEach((cell, index) => {
      if (cell && Object.keys(cell).length > 0) {
        const userAnswer = this.userAnswers[index];
        if (!userAnswer) {
          allFilled = false;
        } else if (userAnswer !== cell.answer) {
          allCorrect = false;
          incorrectCount++;
        }
      }
    });

    // Track if puzzle is fully filled for display purposes
    this._isPuzzleFullyFilled = allFilled;

    // Update the incorrect count only when puzzle is fully filled
    if (allFilled) {
      this._incorrectCount = incorrectCount;
    } else {
      this._incorrectCount = 0; // Don't show count until puzzle is fully filled
    }

    if (allFilled && allCorrect) {
      // Clear incorrect count when puzzle is completed
      this._incorrectCount = 0;
      this.onPuzzleComplete();
      return { allFilled: true, allCorrect: true, incorrectCount: 0 };
    }

    // Update timer display to show current incorrect count (only if fully filled)
    this.updateTimerDisplay();

    return { allFilled, allCorrect, incorrectCount };
  }

  onPuzzleComplete() {
    // Stop the timer
    if (this.timerAnimationId) {
      cancelAnimationFrame(this.timerAnimationId);
      this.timerAnimationId = null;
    }
    this.isRunning = false;
    this.isPaused = true;
    this.isCompleted = true;

    // Clear incorrect count and update timer display
    this._incorrectCount = 0;
    this.updateTimerDisplay();

    document.getElementById('pauseBtn').disabled = true;

    // Enable the persistent share button
    const persistentShareBtn = document.getElementById('persistentShareBtn');
    if (persistentShareBtn) {
      persistentShareBtn.disabled = false;
    }

    // Show initial completion feedback immediately
    this.showCompletionLeaderboard();

    // Send results to server, then refresh leaderboard data
    this.sendResultsToServer()
      .then(() => {
        // Update header to show submission success
        this.loadLeaderboardData(this.puzzle.date);
      })
      .catch(() => {
        // Update header to show submission failed but continue
        const modal = document.getElementById('leaderboardModal');
        const leaderboardHeader = modal?.querySelector('.leaderboard-header h2');
        if (leaderboardHeader) {
          leaderboardHeader.innerHTML =
            '🎉 Puzzle Complete! 🎉<br/><span style="font-size: 0.8em; font-weight: normal;">Showing current leaderboard...</span>';
        }
        console.log('Results submission failed, but leaderboard is already displayed');
      });
  }

  sendResultsToServer() {
    // Only send if we have a username and valid completion time
    if (this.isResetPlaythrough) {
      console.log('Skipping results submission: reset mode enabled');
      return Promise.resolve();
    }
    if (!this.userName || !this.elapsedTime || this.elapsedTime === 0) {
      console.log('Skipping results submission: missing username or completion time');
      return Promise.resolve(); // Return resolved promise for consistency
    }

    // Convert milliseconds to integer seconds
    const timeInSeconds = Math.floor(this.elapsedTime / 1000);

    // Construct the URL
    const url = `mini/results?user=${encodeURIComponent(this.userName)}&time=${timeInSeconds}&date=${this.puzzle.date}`;

    // Send GET request and return the promise
    return fetch(url, {
      method: 'GET',
      mode: 'cors',
      cache: 'no-cache',
    })
      .then(async response => {
        if (!response.ok) {
          // Try to get error message from response body
          let errorMessage = `HTTP ${response.status}: ${response.statusText}`;
          try {
            const errorData = await response.json();
            if (errorData.error) {
              errorMessage = `${errorMessage} - ${errorData.error}`;
            }
          } catch {
            // If response isn't JSON, use status text
          }
          throw new Error(errorMessage);
        }
        return response.json();
      })
      .then(data => {
        console.log(
          `Results sent successfully: ${this.userName} completed in ${timeInSeconds} seconds`,
          data
        );
        return data;
      })
      .catch(error => {
        console.error('Failed to send results to server:', error);
        // Don't show error to user, just log it
        throw error; // Re-throw so caller can handle
      });
  }

  getSharePuzzleTitle() {
    const titleEl = document.getElementById('puzzleTitle');
    if (titleEl?.dataset?.shareTitle) {
      return titleEl.dataset.shareTitle;
    }
    return titleEl?.textContent?.replace(/\*$/, '').trim() || '';
  }

  async shareScore() {
    const puzzleTitle = this.getSharePuzzleTitle();
    const completionTime = this.formatTime(this.elapsedTime);

    // Check if puzzle is actually completed
    if (!this.elapsedTime || this.elapsedTime === 0) {
      this.showPersistentShareFeedback('Complete the puzzle first!');
      return;
    }

    const userNameText = this.userName ? `👤 ${this.userName}\n` : '';
    const shareText = `🧩 ${puzzleTitle} completed!\n${userNameText}⏱️ Time: ${completionTime}\n🔗 Play today's crossword: https://manchat.men/mini`;

    // Use Web Share API only on iOS where clipboard API is unreliable
    if (this.isIOSDevice() && navigator.share && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: puzzleTitle, text: shareText });
        this.showPersistentShareFeedback('Shared!');
      } catch (err) {
        if (err.name !== 'AbortError') {
          this.showPersistentShareFeedback('Unable to share');
        }
      }
      return;
    }

    // Desktop/non-iOS path: copy to clipboard, then try to enhance with streak data
    // Build base share text synchronously to copy immediately
    // This preserves user gesture context on mobile
    const copyPromise = this.copyToClipboard(shareText, false);

    // Only fetch streak if this is today's puzzle (async, after copy)
    const today = new Date().toISOString().split('T')[0];
    const isToday = this.puzzle.date === today;

    if (isToday && this.userName) {
      try {
        const response = await fetch(`mini/streak/${encodeURIComponent(this.userName)}`, {
          method: 'GET',
          mode: 'cors',
          cache: 'no-cache',
        });
        if (response.ok) {
          const data = await response.json();
          const streak = data.streak || 0;
          // Show streak if it's >= 1
          if (streak >= 1) {
            const streakText = `🔥 Current Streak: ${streak} day${streak !== 1 ? 's' : ''}\n`;
            // Update share text with streak and copy again (optional enhancement)
            const enhancedShareText = `🧩 ${puzzleTitle} completed!\n${userNameText}⏱️ Time: ${completionTime}\n${streakText}🔗 Play today's crossword: https://manchat.men/mini`;
            // Try to copy enhanced version, but don't show error if it fails (already copied base version)
            this.copyToClipboard(enhancedShareText, false).catch(() => {});
          }
        }
      } catch (error) {
        console.warn('Failed to fetch streak for share:', error);
      }
    }

    // Wait for initial copy to complete
    await copyPromise;
  }

  isIOSDevice() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  }

  copyToClipboard(text, isLeaderboard = false) {
    // Try to use the modern Clipboard API first (preserves user gesture context)
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard
        .writeText(text)
        .then(() => {
          if (isLeaderboard) {
            this.showShareLeaderboardFeedback('Leaderboard copied to clipboard!');
          } else {
            this.showPersistentShareFeedback('Score copied to clipboard!');
          }
        })
        .catch(() => {
          // Fallback if clipboard API fails
          return this.fallbackCopyToClipboard(text, isLeaderboard);
        });
    } else {
      // Fallback for older browsers or non-HTTPS contexts
      return Promise.resolve(this.fallbackCopyToClipboard(text, isLeaderboard));
    }
  }

  fallbackCopyToClipboard(text, isLeaderboard = false) {
    // Create a temporary textarea element
    const textArea = document.createElement('textarea');
    textArea.value = text;
    // Use absolute positioning that works better on mobile
    textArea.style.position = 'fixed';
    textArea.style.left = '0';
    textArea.style.top = '0';
    textArea.style.width = '2em';
    textArea.style.height = '2em';
    textArea.style.padding = '0';
    textArea.style.border = 'none';
    textArea.style.outline = 'none';
    textArea.style.boxShadow = 'none';
    textArea.style.background = 'transparent';
    textArea.style.opacity = '0';
    textArea.setAttribute('readonly', '');
    textArea.setAttribute('aria-hidden', 'true');
    document.body.appendChild(textArea);

    // Select text - use both focus/select and setSelectionRange for better mobile support
    if (navigator.userAgent.match(/ipad|iphone/i)) {
      // iOS specific handling
      const range = document.createRange();
      range.selectNodeContents(textArea);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      textArea.setSelectionRange(0, 999999);
    } else {
      textArea.focus();
      textArea.select();
    }

    try {
      const successful = document.execCommand('copy');
      if (successful) {
        if (isLeaderboard) {
          this.showShareLeaderboardFeedback('Leaderboard copied to clipboard!');
        } else {
          this.showPersistentShareFeedback('Score copied to clipboard!');
        }
      } else {
        throw new Error('execCommand copy failed');
      }
    } catch (err) {
      if (isLeaderboard) {
        this.showShareLeaderboardFeedback('Unable to copy to clipboard');
      } else {
        this.showPersistentShareFeedback('Unable to copy to clipboard');
      }
    } finally {
      // Clean up
      if (document.body.contains(textArea)) {
        document.body.removeChild(textArea);
      }
    }
  }

  showCopyFeedback(message) {
    const shareBtn = document.getElementById('shareBtn');
    const originalText = shareBtn.textContent;
    shareBtn.textContent = message;
    shareBtn.style.backgroundColor = 'rgba(255, 255, 255, 0.4)';

    setTimeout(() => {
      shareBtn.textContent = originalText;
      shareBtn.style.backgroundColor = 'rgba(255, 255, 255, 0.2)';
    }, 2000);
  }

  async shareLeaderboard() {
    const puzzleTitle = this.getSharePuzzleTitle();

    // Get current leaderboard data
    const leaderboardData = this.currentLeaderboardData;
    if (!leaderboardData || Object.keys(leaderboardData).length === 0) {
      this.showShareLeaderboardFeedback('No leaderboard data available');
      return;
    }

    // Convert to sorted array
    // Handle both old format (timeInSeconds is a number) and new format (timeInSeconds is an object with time and completion_timestamp)
    const entries = Object.entries(leaderboardData)
      .map(([name, timeData]) => {
        let timeInSeconds;
        if (typeof timeData === 'object' && timeData !== null && !Array.isArray(timeData)) {
          // New format with completion_timestamp
          timeInSeconds = parseInt(timeData.time, 10);
        } else {
          // Old format: just a number
          timeInSeconds = parseInt(timeData, 10);
        }

        // Validate timeInSeconds is a valid number
        if (isNaN(timeInSeconds) || timeInSeconds < 0) {
          console.warn(`Invalid time data for user ${name} in share:`, timeData);
          return null;
        }

        return {
          name,
          timeInSeconds,
          timeFormatted: this.formatTimeFromSeconds(timeInSeconds),
        };
      })
      .filter(entry => entry !== null) // Remove invalid entries
      .sort((a, b) => a.timeInSeconds - b.timeInSeconds);

    // Assign tie-aware ranks
    let previousTime = null;
    let previousRank = 0;
    entries.forEach((entry, index) => {
      if (index === 0) {
        entry.rank = 1;
      } else if (entry.timeInSeconds === previousTime) {
        entry.rank = previousRank;
      } else {
        entry.rank = index + 1;
      }
      previousTime = entry.timeInSeconds;
      previousRank = entry.rank;
    });

    // Build base share text
    let shareText = `🏆 ${puzzleTitle} Leaderboard\n\n`;
    entries.forEach(entry => {
      const rank = entry.rank;
      const rankEmoji = this.getRankEmoji(rank);
      shareText += `${rankEmoji} ${entry.name} - ${entry.timeFormatted}\n`;
    });
    shareText += `\n🔗 Play today's crossword: https://manchat.men/mini`;

    // Use Web Share API only on iOS where clipboard API is unreliable
    if (this.isIOSDevice() && navigator.share && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: `${puzzleTitle} Leaderboard`, text: shareText });
        this.showShareLeaderboardFeedback('Shared!');
      } catch (err) {
        if (err.name !== 'AbortError') {
          this.showShareLeaderboardFeedback('Unable to share');
        }
      }
      return;
    }

    // Desktop/non-iOS path: copy to clipboard, then try to enhance with streak data
    // Copy immediately to preserve user gesture context (critical for mobile)
    const copyPromise = this.copyToClipboard(shareText, true);

    // Only fetch streaks if this is today's puzzle (async, after copy)
    const today = new Date().toISOString().split('T')[0];
    const isToday = this.puzzle.date === today;

    if (isToday) {
      // Fetch streaks for all players in a single request
      const usernames = entries.map(entry => entry.name);

      try {
        const response = await fetch('mini/streaks', {
          method: 'POST',
          mode: 'cors',
          cache: 'no-cache',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ usernames }),
        });

        if (response.ok) {
          const streaks = await response.json();
          // Convert object to Map
          const streakMap = new Map(Object.entries(streaks));

          // Default to 0 for any players not in the response
          entries.forEach(entry => {
            if (!streakMap.has(entry.name)) {
              streakMap.set(entry.name, 0);
            }
          });

          // Build enhanced share text with streaks
          let enhancedShareText = `🏆 ${puzzleTitle} Leaderboard\n\n`;
          entries.forEach(entry => {
            const rank = entry.rank;
            const rankEmoji = this.getRankEmoji(rank);
            const streak = streakMap.get(entry.name) || 0;
            const streakText = streak > 1 ? ` (🔥 ${streak} day streak)` : '';
            enhancedShareText += `${rankEmoji} ${entry.name} - ${entry.timeFormatted}${streakText}\n`;
          });
          enhancedShareText += `\n🔗 Play today's crossword: https://manchat.men/mini`;

          // Try to copy enhanced version, but don't show error if it fails (already copied base version)
          this.copyToClipboard(enhancedShareText, true).catch(() => {});
        }
      } catch (error) {
        console.warn('Failed to fetch streaks:', error);
      }
    }

    // Wait for initial copy to complete
    await copyPromise;
  }

  showPersistentShareFeedback(message) {
    const persistentShareBtn = document.getElementById('persistentShareBtn');
    const leaderboardShareBtn = document.getElementById('leaderboardShareBtn');

    // Update persistent share button if it exists
    if (persistentShareBtn) {
      const originalText = persistentShareBtn.textContent;
      persistentShareBtn.textContent = message;

      setTimeout(() => {
        persistentShareBtn.textContent = originalText;
      }, 2000);
    }

    // Update leaderboard share button if it exists
    if (leaderboardShareBtn) {
      const originalText = leaderboardShareBtn.textContent;
      leaderboardShareBtn.textContent = message;

      setTimeout(() => {
        leaderboardShareBtn.textContent = originalText;
      }, 2000);
    }
  }

  showShareLeaderboardFeedback(message) {
    const shareLeaderboardBtn = document.getElementById('shareLeaderboardBtn');

    if (shareLeaderboardBtn) {
      const originalText = shareLeaderboardBtn.textContent;
      shareLeaderboardBtn.textContent = message;

      setTimeout(() => {
        shareLeaderboardBtn.textContent = originalText;
      }, 2000);
    }
  }

  moveToNextCell(currentIndex) {
    if (this.selectedClue !== null) {
      const clue = this.puzzle.clues[this.selectedClue];
      const currentPosition = clue.cells.indexOf(currentIndex);

      if (currentPosition >= 0 && currentPosition < clue.cells.length - 1) {
        // Look for the next empty cell in the current word
        let nextEmptyCellIndex = null;

        for (let i = currentPosition + 1; i < clue.cells.length; i++) {
          const cellIndex = clue.cells[i];
          if (!this.userAnswers[cellIndex]) {
            nextEmptyCellIndex = cellIndex;
            break;
          }
        }

        if (nextEmptyCellIndex !== null) {
          // Found an empty cell, move to it
          this.moveToCell(nextEmptyCellIndex);
        } else {
          // All remaining cells in this word are filled, move to next word
          this.moveToNextWord();
        }
      } else if (currentPosition === clue.cells.length - 1) {
        // We're at the last cell of the current word, move to next word
        this.moveToNextWord();
      }
    }
  }

  moveToNextIncompleteInWord() {
    if (this.selectedClue !== null) {
      const clue = this.puzzle.clues[this.selectedClue];
      const currentPosition = clue.cells.indexOf(this.selectedCell);

      if (currentPosition >= 0) {
        // Look for the next incomplete cell starting from current position + 1
        let nextIncompleteIndex = null;

        // First, search from current position + 1 to end of word
        for (let i = currentPosition + 1; i < clue.cells.length; i++) {
          const cellIndex = clue.cells[i];
          if (!this.userAnswers[cellIndex]) {
            nextIncompleteIndex = cellIndex;
            break;
          }
        }

        // If no incomplete cell found after current position, wrap to beginning
        if (nextIncompleteIndex === null) {
          for (let i = 0; i <= currentPosition; i++) {
            const cellIndex = clue.cells[i];
            if (!this.userAnswers[cellIndex]) {
              nextIncompleteIndex = cellIndex;
              break;
            }
          }
        }

        // Move to the found incomplete cell, or stay at current if all filled
        if (nextIncompleteIndex !== null) {
          this.moveToCell(nextIncompleteIndex);
        }
      }
    }
  }

  findCrossingClue(direction) {
    if (this.selectedCell === null || this.selectedClue === null) return null;

    const cell = this.puzzle.cells[this.selectedCell];
    if (!cell || !cell.clues) return null;

    // Find a clue in the specified direction that crosses the current cell
    let crossingClue = null;
    for (const clueIndex of cell.clues) {
      const clueDirection = this.getClueDirection(clueIndex);
      const matches = clueDirection === direction;
      const different = clueIndex !== this.selectedClue;

      if (different && matches) {
        crossingClue = clueIndex;
        break;
      }
    }

    return crossingClue;
  }

  moveWithinWord(direction) {
    if (this.selectedClue === null) return;

    const clue = this.puzzle.clues[this.selectedClue];
    const currentPosition = clue.cells.indexOf(this.selectedCell);

    if (currentPosition === -1) return;

    let targetPosition;
    if (direction === 'forward') {
      targetPosition = currentPosition + 1;
    } else {
      // backward
      targetPosition = currentPosition - 1;
    }

    // Check bounds and move to target position
    if (targetPosition >= 0 && targetPosition < clue.cells.length) {
      const targetCellIndex = clue.cells[targetPosition];
      this.moveToCell(targetCellIndex);
    }
  }

  moveToCell(index) {
    // Simple cell movement without changing word selection
    const wrappers = document.querySelectorAll('.cell-wrapper');

    // Remove selected class from current cell
    wrappers.forEach(wrapper => {
      wrapper.classList.remove('selected', 'empty');
    });

    // Set new selected cell
    this.selectedCell = index;
    // Find the target wrapper using data-index attribute
    const targetWrapper = document.querySelector(`.cell-wrapper[data-index="${index}"]`);
    const targetInput = targetWrapper?.querySelector('.cell');
    if (targetWrapper && targetInput) {
      targetWrapper.classList.add('selected');
      this.updateCellEmptyState(targetWrapper, index);

      // Focus handling for mobile vs desktop
      if (window.innerWidth <= 640) {
        // On mobile, only focus if needed for keyboard input, and prevent scrolling
        // Use a more aggressive approach to prevent any scrolling
        const currentScrollTop = window.pageYOffset || document.documentElement.scrollTop;
        targetInput.focus({ preventScroll: true });
        // Immediately restore scroll position if it changed
        setTimeout(() => {
          const newScrollTop = window.pageYOffset || document.documentElement.scrollTop;
          if (Math.abs(newScrollTop - currentScrollTop) > 5) {
            window.scrollTo({ top: currentScrollTop, behavior: 'instant' });
          }
        }, 0);
      } else {
        targetInput.focus();
        targetInput.select();
      }
    }
  }

  moveToNextWord() {
    if (this.selectedClue === null) return;

    // Find next unfilled word globally (same as navigateToNextClue)
    const nextWordClueIndex = this.findNextUnfilledWord();

    if (nextWordClueIndex !== null) {
      // Found next unfilled word
      this.selectClue(nextWordClueIndex);
    } else {
      // If all words are filled, fall back to sequential global navigation
      const acrossClues =
        this.puzzle.clueLists.find(list => list.name.toLowerCase() === 'across')?.clues || [];
      const downClues =
        this.puzzle.clueLists.find(list => list.name.toLowerCase() === 'down')?.clues || [];

      const allClues = [...acrossClues, ...downClues];
      const currentIndex = allClues.indexOf(this.selectedClue);

      if (currentIndex !== -1) {
        const nextIndex = (currentIndex + 1) % allClues.length;
        this.selectClue(allClues[nextIndex]);
      }
    }
  }

  findNextUnfilledWord() {
    // Create a global list of all clues in order (across first, then down)
    const acrossClues =
      this.puzzle.clueLists.find(list => list.name.toLowerCase() === 'across')?.clues || [];
    const downClues =
      this.puzzle.clueLists.find(list => list.name.toLowerCase() === 'down')?.clues || [];

    const allClues = [...acrossClues, ...downClues];
    const currentClueIndex = this.selectedClue;
    const currentPositionInGlobalList = allClues.indexOf(currentClueIndex);

    if (currentPositionInGlobalList === -1) return null;

    // Look for next unfilled word starting from current position + 1
    for (let i = currentPositionInGlobalList + 1; i < allClues.length; i++) {
      const clueIndex = allClues[i];
      if (this.isWordUnfilled(clueIndex)) {
        return clueIndex;
      }
    }

    // If we didn't find one after current position, wrap around and look from beginning
    for (let i = 0; i < currentPositionInGlobalList; i++) {
      const clueIndex = allClues[i];
      if (this.isWordUnfilled(clueIndex)) {
        return clueIndex;
      }
    }

    return null;
  }

  findPreviousUnfilledWord() {
    // Create a global list of all clues in order (across first, then down)
    const acrossClues =
      this.puzzle.clueLists.find(list => list.name.toLowerCase() === 'across')?.clues || [];
    const downClues =
      this.puzzle.clueLists.find(list => list.name.toLowerCase() === 'down')?.clues || [];

    const allClues = [...acrossClues, ...downClues];
    const currentClueIndex = this.selectedClue;
    const currentPositionInGlobalList = allClues.indexOf(currentClueIndex);

    if (currentPositionInGlobalList === -1) return null;

    // Look for previous unfilled word starting from current position - 1
    for (let i = currentPositionInGlobalList - 1; i >= 0; i--) {
      const clueIndex = allClues[i];
      if (this.isWordUnfilled(clueIndex)) {
        return clueIndex;
      }
    }

    // If we didn't find one before current position, wrap around and look from end
    for (let i = allClues.length - 1; i > currentPositionInGlobalList; i--) {
      const clueIndex = allClues[i];
      if (this.isWordUnfilled(clueIndex)) {
        return clueIndex;
      }
    }

    return null;
  }

  isWordUnfilled(clueIndex) {
    const clue = this.puzzle.clues[clueIndex];
    if (!clue || !clue.cells) return false;

    // Check if any cell in the word is empty
    return clue.cells.some(cellIndex => !this.userAnswers[cellIndex]);
  }

  isLastWordInDirection(clueIndex, direction) {
    const clueList = this.puzzle.clueLists.find(
      list => list.name.toLowerCase() === direction.toLowerCase()
    );

    if (!clueList) return false;

    // Check if this clue is the last one in the direction's clue list
    return clueList.clues[clueList.clues.length - 1] === clueIndex;
  }

  findFirstWordInDirection(direction) {
    const clueList = this.puzzle.clueLists.find(
      list => list.name.toLowerCase() === direction.toLowerCase()
    );

    if (!clueList || clueList.clues.length === 0) return null;

    // Return the first clue in the direction
    return clueList.clues[0];
  }

  findNextValidCell(startIndex, direction) {
    const { width, height } = this.puzzle.dimensions;
    let currentIndex = startIndex;

    // Define step based on direction
    let step;
    switch (direction) {
      case 'ArrowUp':
        step = -width;
        break;
      case 'ArrowDown':
        step = width;
        break;
      case 'ArrowLeft':
        step = -1;
        break;
      case 'ArrowRight':
        step = 1;
        break;
      default:
        return null;
    }

    // Search for next valid cell in the given direction
    let attempts = 0;
    const maxAttempts = Math.max(width, height); // Prevent infinite loops

    while (attempts < maxAttempts) {
      // Check bounds based on direction
      const currentRow = Math.floor(currentIndex / width);
      const currentCol = currentIndex % width;

      if (direction === 'ArrowUp' && currentRow <= 0) break;
      if (direction === 'ArrowDown' && currentRow >= height - 1) break;
      if (direction === 'ArrowLeft' && currentCol <= 0) break;
      if (direction === 'ArrowRight' && currentCol >= width - 1) break;

      // Check if we would wrap around rows when moving left/right
      if (direction === 'ArrowLeft' && currentCol === 0) break;
      if (direction === 'ArrowRight' && currentCol === width - 1) break;

      const cell = this.puzzle.cells[currentIndex];

      // A valid cell has content (not empty object) and has clues
      if (cell && Object.keys(cell).length > 0 && cell.clues && cell.clues.length > 0) {
        return currentIndex;
      }

      currentIndex += step;
      attempts++;
    }

    return null; // No valid cell found
  }

  handleKeyDown(event) {
    // Check if spacebar is pressed and overlay is visible - handle start/pause actions
    if (event.key === ' ') {
      const overlay = document.getElementById('gameOverlay');
      if (overlay && overlay.style.display === 'flex') {
        const overlayContent = overlay.querySelector('.overlay-content');

        // Check if this is the pause overlay
        const resumeBtn = overlayContent?.querySelector('#resumeGameBtn');
        if (resumeBtn && this.isPaused) {
          this.resumeFromPause();
          event.preventDefault();
          return;
        }

        // Check if this is the start game overlay
        const startGameBtn = overlayContent?.querySelector('#startGameBtn');
        if (startGameBtn && !this.gameStarted) {
          this.startGame();
          event.preventDefault();
          return;
        }
      }
    }

    // Handle number keys for clue navigation (only if puzzle has no numbers in answers)
    // Allow this even when no cell is selected for better UX
    if (
      event.key >= '0' &&
      event.key <= '9' &&
      !this.allowsNumbers &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      const number = parseInt(event.key, 10);
      if (this.selectClueByNumber(number)) {
        event.preventDefault();
        return;
      }
    }

    if (this.selectedCell === null) return;

    const { width, height } = this.puzzle.dimensions;
    const currentRow = Math.floor(this.selectedCell / width);
    const currentCol = this.selectedCell % width;

    let nextIndex = null;

    // Handle letter (and digit, when answers contain numbers) input directly in keydown
    const charPattern = this.allowsNumbers ? /^[A-Za-z0-9]$/ : /^[A-Za-z]$/;
    if (event.key.match(charPattern)) {
      if (this.isCompleted) return;
      const letter = event.key.toUpperCase();
      const currentCell = document.querySelector(`input.cell[data-index="${this.selectedCell}"]`);
      const cell = this.puzzle.cells[this.selectedCell];

      if (currentCell && cell) {
        // Set the character in the cell
        currentCell.value = letter;
        this.userAnswers[this.selectedCell] = letter;

        // Update empty state for cursor display
        const wrapper = currentCell.closest('.cell-wrapper');
        if (wrapper) this.updateCellEmptyState(wrapper, this.selectedCell);

        // Only show feedback if enabled
        if (this.showFeedback && cell) {
          // Remove any existing autocheck classes
          currentCell.classList.remove('autocheck-correct', 'autocheck-incorrect');
          if (cell.answer === letter) {
            currentCell.classList.add('autocheck-correct');
          } else {
            currentCell.classList.add('autocheck-incorrect');
          }
        } else {
          // Remove autocheck classes and inline styles
          currentCell.classList.remove('autocheck-correct', 'autocheck-incorrect');
          currentCell.style.removeProperty('background');
        }

        // Check for puzzle completion
        const status = this.checkPuzzleCompletion();

        // If all cells are filled but some are incorrect, don't auto-advance
        // The incorrect count is now shown persistently in the timer display
        if (
          status &&
          status.allFilled &&
          !status.allCorrect &&
          status.incorrectCount > 0 &&
          !this.isCompleted
        ) {
          // Do not auto-advance in this case; keep the last entered cell selected
        } else if (this.isRunning) {
          // Only move to next cell if puzzle is not completed and not in the incorrect-filled state
          this.moveToNextCell(this.selectedCell);
        }
      }
      event.preventDefault();
      return;
    }

    switch (event.key) {
      case 'Tab':
        if (event.shiftKey) {
          // Shift+Tab: Move to previous unfilled word
          this.navigateToPreviousClue();
        } else {
          // Tab: Move to next word in current direction, or switch direction if at end
          this.moveToNextWord();
        }
        event.preventDefault();
        break;
      case ' ':
        // Spacebar: Move to next incomplete letter in current word, wrapping to beginning
        this.moveToNextIncompleteInWord();
        event.preventDefault();
        break;
      case 'ArrowUp':
        if (this.selectedClue !== null) {
          const currentDirection = this.getClueDirection(this.selectedClue);

          if (currentDirection === 'across') {
            // Switch to crossing down clue if it exists
            const crossingClue = this.findCrossingClue('down');
            if (crossingClue !== null) {
              this.selectedClue = crossingClue;
              this.selectCell(this.selectedCell, false);
              event.preventDefault();
              return;
            }
          } else if (currentDirection === 'down') {
            // Move backward within the current down word
            this.moveWithinWord('backward');
            event.preventDefault();
            return;
          }
        }

        // Fallback to normal grid navigation
        if (currentRow > 0) {
          nextIndex = this.selectedCell - width;
        }
        break;
      case 'ArrowDown':
        if (this.selectedClue !== null) {
          const currentDirection = this.getClueDirection(this.selectedClue);

          if (currentDirection === 'across') {
            // Switch to crossing down clue if it exists
            const crossingClue = this.findCrossingClue('down');
            if (crossingClue !== null) {
              this.selectedClue = crossingClue;
              this.selectCell(this.selectedCell, false);
              event.preventDefault();
              return;
            }
          } else if (currentDirection === 'down') {
            // Move forward within the current down word
            this.moveWithinWord('forward');
            event.preventDefault();
            return;
          }
        }

        // Fallback to normal grid navigation
        if (currentRow < height - 1) {
          nextIndex = this.selectedCell + width;
        }
        break;
      case 'ArrowLeft':
        if (this.selectedClue !== null) {
          const currentDirection = this.getClueDirection(this.selectedClue);

          if (currentDirection === 'down') {
            // Switch to crossing across clue if it exists
            const crossingClue = this.findCrossingClue('across');
            if (crossingClue !== null) {
              this.selectedClue = crossingClue;
              this.selectCell(this.selectedCell, false);
              event.preventDefault();
              return;
            }
          } else if (currentDirection === 'across') {
            // Move backward within the current across word
            this.moveWithinWord('backward');
            event.preventDefault();
            return;
          }
        }

        // Fallback to normal grid navigation
        if (currentCol > 0) {
          nextIndex = this.selectedCell - 1;
        }
        break;
      case 'ArrowRight':
        if (this.selectedClue !== null) {
          const currentDirection = this.getClueDirection(this.selectedClue);

          if (currentDirection === 'down') {
            // Switch to crossing across clue if it exists
            const crossingClue = this.findCrossingClue('across');
            if (crossingClue !== null) {
              this.selectedClue = crossingClue;
              this.selectCell(this.selectedCell, false);
              event.preventDefault();
              return;
            }
          } else if (currentDirection === 'across') {
            // Move forward within the current across word
            this.moveWithinWord('forward');
            event.preventDefault();
            return;
          }
        }

        // Fallback to normal grid navigation
        if (currentCol < width - 1) {
          nextIndex = this.selectedCell + 1;
        }
        break;
      case 'Backspace':
        if (this.selectedClue !== null) {
          const currentCell = document.querySelector(
            `input.cell[data-index="${this.selectedCell}"]`
          );

          // Check if current cell has content
          if (currentCell && currentCell.value) {
            // Delete current cell content
            currentCell.value = '';
            delete this.userAnswers[this.selectedCell];
            currentCell.classList.remove('autocheck-correct', 'autocheck-incorrect');
            currentCell.style.removeProperty('background');

            // Update empty state for cursor display
            const wrapper = currentCell.closest('.cell-wrapper');
            if (wrapper) this.updateCellEmptyState(wrapper, this.selectedCell);

            // Update incorrect count after deletion
            this.checkPuzzleCompletion();
          } else {
            // Current cell is empty, move to previous cell and delete its content
            const clue = this.puzzle.clues[this.selectedClue];
            const currentPosition = clue.cells.indexOf(this.selectedCell);
            if (currentPosition > 0) {
              const prevCellIndex = clue.cells[currentPosition - 1];
              // Move to previous cell
              this.moveToCell(prevCellIndex);
              // Immediately delete the letter in the previous cell
              const prevCell = document.querySelector(`input.cell[data-index="${prevCellIndex}"]`);
              if (prevCell) {
                prevCell.value = '';
                delete this.userAnswers[prevCellIndex];
                prevCell.classList.remove('autocheck-correct', 'autocheck-incorrect');
                prevCell.style.removeProperty('background');

                // Update empty state for cursor display
                const wrapper = prevCell.closest('.cell-wrapper');
                if (wrapper) this.updateCellEmptyState(wrapper, prevCellIndex);

                // Update incorrect count after deletion
                this.checkPuzzleCompletion();
              }
            }
          }
        }
        event.preventDefault();
        break;
      case 'Delete':
        if (this.selectedClue !== null) {
          const currentCell = document.querySelector(
            `input.cell[data-index="${this.selectedCell}"]`
          );

          // Check if current cell has content
          if (currentCell && currentCell.value) {
            // Delete current cell content
            currentCell.value = '';
            delete this.userAnswers[this.selectedCell];
            currentCell.classList.remove('autocheck-correct', 'autocheck-incorrect');
            currentCell.style.removeProperty('background');

            // Update empty state for cursor display
            const wrapper = currentCell.closest('.cell-wrapper');
            if (wrapper) this.updateCellEmptyState(wrapper, this.selectedCell);

            // Update incorrect count after deletion
            this.checkPuzzleCompletion();
          } else {
            // Current cell is empty, move to next cell and delete its content
            const clue = this.puzzle.clues[this.selectedClue];
            const currentPosition = clue.cells.indexOf(this.selectedCell);
            if (currentPosition < clue.cells.length - 1) {
              const nextCellIndex = clue.cells[currentPosition + 1];
              // Move to next cell
              this.moveToCell(nextCellIndex);
              // Immediately delete the letter in the next cell
              const nextCell = document.querySelector(`input.cell[data-index="${nextCellIndex}"]`);
              if (nextCell) {
                nextCell.value = '';
                delete this.userAnswers[nextCellIndex];
                nextCell.classList.remove('autocheck-correct', 'autocheck-incorrect');
                nextCell.style.removeProperty('background');

                // Update empty state for cursor display
                const wrapper = nextCell.closest('.cell-wrapper');
                if (wrapper) this.updateCellEmptyState(wrapper, nextCellIndex);

                // Update incorrect count after deletion
                this.checkPuzzleCompletion();
              }
            }
          }
        }
        event.preventDefault();
        break;
      default:
        // Prevent all other keys (numbers, punctuation, etc.) from being input
        if (!event.ctrlKey && !event.metaKey && !event.altKey) {
          event.preventDefault();
        }
        break;
    }

    if (nextIndex !== null) {
      // Find the next valid cell (skip black squares)
      const validIndex = this.findNextValidCell(nextIndex, event.key);
      if (validIndex !== null) {
        this.selectCell(validIndex);
      }
      event.preventDefault();
    }
  }

  // Leaderboard functionality
  showLeaderboard() {
    const modal = document.getElementById('leaderboardModal');
    if (modal) {
      modal.style.display = 'flex';
      this.loadLeaderboardData();
      this.updateShareButtonVisibility();

      // Fetch and display streak if user is logged in and viewing today's puzzle
      if (this.userName && this.puzzle.date) {
        // Check if this is today's puzzle
        const today = new Date().toISOString().split('T')[0];
        if (this.puzzle.date === today) {
          this.loadStreak();
        } else {
          // Hide streak for non-today puzzles
          const streakDisplay = document.getElementById('streakDisplay');
          if (streakDisplay) {
            streakDisplay.style.display = 'none';
          }
        }
      }
    }
  }

  showCompletionLeaderboard() {
    const modal = document.getElementById('leaderboardModal');
    if (modal) {
      // Show completion celebration header
      const leaderboardHeader = modal.querySelector('.leaderboard-header h2');
      if (leaderboardHeader) {
        leaderboardHeader.innerHTML = '🎉 Puzzle Complete! 🎉';
      }

      modal.style.display = 'flex';
      this.updateShareButtonVisibility();

      // Fetch and display streak if user is logged in
      if (this.userName) {
        this.loadStreak();
      }

      // Offer a jump to the next incomplete puzzle (only for this completion modal)
      const requestId = CrosswordPuzzle.bumpNextIncompleteRequestId();
      this.updateNextIncompletePuzzleButton(requestId);

      // Reset header after 3 seconds
      setTimeout(() => {
        if (leaderboardHeader) {
          leaderboardHeader.innerHTML = "🏆 Today's Leaderboard";
        }
      }, 3000);
    }
  }

  async loadStreak() {
    if (!this.userName) return;

    try {
      const response = await fetch(`mini/streak/${encodeURIComponent(this.userName)}`, {
        method: 'GET',
        mode: 'cors',
        cache: 'no-cache',
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = await response.json();
      const streak = data.streak || 0;

      // Display streak (only if at least 2 days)
      const streakDisplay = document.getElementById('streakDisplay');
      const streakCount = document.getElementById('streakCount');

      if (streakDisplay && streakCount) {
        streakCount.textContent = streak;
        streakDisplay.style.display = streak >= 2 ? 'block' : 'none';
      }
    } catch (error) {
      console.warn('Failed to load streak:', error);
      // Don't show error to user, just hide streak display
      const streakDisplay = document.getElementById('streakDisplay');
      if (streakDisplay) {
        streakDisplay.style.display = 'none';
      }
    }
  }

  hideLeaderboard() {
    const modal = document.getElementById('leaderboardModal');
    if (modal) {
      modal.style.display = 'none';
      modal.style.animation = '';
    }
    // Invalidate any pending next-incomplete lookup for this modal
    CrosswordPuzzle.bumpNextIncompleteRequestId();
    this.hideNextIncompletePuzzleSection();
  }

  /**
   * Hide the "next incomplete puzzle" section of the leaderboard modal.
   */
  hideNextIncompletePuzzleSection() {
    const section = document.getElementById('nextIncompleteSection');
    if (section) {
      section.style.display = 'none';
    }
  }

  async loadLeaderboardData() {
    const leaderboardBody = document.getElementById('leaderboardBody');
    if (!leaderboardBody) return;

    // Show loading state
    leaderboardBody.innerHTML = '<div class="loading">Loading today\'s leaderboard...</div>';

    try {
      const dataUrl = `mini/leaderboard/${this.puzzle.date}`;

      const response = await fetch(dataUrl, {
        method: 'GET',
        mode: 'cors',
        cache: 'no-cache',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
          Expires: '0',
        },
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = await response.json();
      this.displayLeaderboardData(data);

      // Fetch and display streak if user is logged in and viewing today's puzzle
      if (this.userName && this.puzzle.date) {
        const today = new Date().toISOString().split('T')[0];
        if (this.puzzle.date === today) {
          this.loadStreak();
        } else {
          // Hide streak for non-today puzzles
          const streakDisplay = document.getElementById('streakDisplay');
          if (streakDisplay) {
            streakDisplay.style.display = 'none';
          }
        }
      }
    } catch (error) {
      console.warn('Failed to load leaderboard data:', error);
      this.displayLeaderboardError();
    }
  }

  displayLeaderboardData(data) {
    const leaderboardBody = document.getElementById('leaderboardBody');
    if (!leaderboardBody) return;

    // Store the leaderboard data for sharing
    this.currentLeaderboardData = data;

    if (!data || Object.keys(data).length === 0) {
      leaderboardBody.innerHTML =
        '<div class="empty-leaderboard">No times recorded yet today.<br/>Be the first to complete the puzzle!</div>';
      // Update share button visibility for empty leaderboard
      this.updateShareButtonVisibility();
      return;
    }

    // Convert object to array and sort by time (ascending)
    // Handle both old format (timeInSeconds is a number) and new format (timeInSeconds is an object with time and completion_timestamp)
    const entries = Object.entries(data)
      .map(([name, timeData]) => {
        let timeInSeconds, completionTimestamp;
        if (typeof timeData === 'object' && timeData !== null && !Array.isArray(timeData)) {
          // New format with completion_timestamp
          timeInSeconds = parseInt(timeData.time, 10);
          completionTimestamp = timeData.completion_timestamp || null;
        } else {
          // Old format: just a number
          timeInSeconds = parseInt(timeData, 10);
          completionTimestamp = null;
        }

        // Validate timeInSeconds is a valid number
        if (isNaN(timeInSeconds) || timeInSeconds < 0) {
          console.warn(`Invalid time data for user ${name}:`, timeData);
          return null;
        }

        return {
          name,
          timeInSeconds,
          timeFormatted: this.formatTimeFromSeconds(timeInSeconds),
          completionTimestamp,
        };
      })
      .filter(entry => entry !== null) // Remove invalid entries
      .sort((a, b) => a.timeInSeconds - b.timeInSeconds);

    // Assign tie-aware ranks (1,1,3 for times like 33,33,45)
    let previousTime = null;
    let previousRank = 0;
    entries.forEach((entry, index) => {
      if (index === 0) {
        entry.rank = 1;
      } else if (entry.timeInSeconds === previousTime) {
        entry.rank = previousRank;
      } else {
        entry.rank = index + 1;
      }
      previousTime = entry.timeInSeconds;
      previousRank = entry.rank;
    });

    // Generate leaderboard HTML
    let html = '<ul class="leaderboard-list">';
    entries.forEach(entry => {
      const rank = entry.rank;
      const isTopThree = rank <= 3;
      const isCurrentUser = this.userName && entry.name === this.userName;

      const rankDisplay = this.getRankEmoji(rank);

      const itemClasses = [];
      if (isTopThree) itemClasses.push('top-3');
      if (isCurrentUser) itemClasses.push('user-entry');

      // Add tooltip if completion timestamp is available
      const tooltipAttr = entry.completionTimestamp
        ? `title="${this.formatCompletionTime(entry.completionTimestamp)}"`
        : '';

      html += `
                <li class="leaderboard-item ${itemClasses.join(' ')}" ${tooltipAttr}>
                    <span class="leaderboard-rank">${rankDisplay}</span>
                    <span class="leaderboard-name">${this.escapeHtml(entry.name)}</span>
                    <span class="leaderboard-time">${entry.timeFormatted}</span>
                </li>
            `;
    });
    html += '</ul>';

    leaderboardBody.innerHTML = html;

    // Update share button visibility after loading data
    this.updateShareButtonVisibility();
  }

  displayLeaderboardError() {
    const leaderboardBody = document.getElementById('leaderboardBody');
    if (!leaderboardBody) return;

    leaderboardBody.innerHTML = `
            <div class="error-message">
                ⚠️ Unable to load today's leaderboard.<br/>
                Please check your connection and try again.
            </div>
        `;

    // Update share button visibility for error state (no data)
    this.currentLeaderboardData = {};
    this.updateShareButtonVisibility();
  }

  formatTimeFromSeconds(seconds) {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
  }

  formatCompletionTime(isoTimestamp) {
    try {
      // Parse ISO timestamp (e.g., "2024-01-15T20:33:00+00:00" or "2024-01-15T20:33:00.123456+00:00")
      const date = new Date(isoTimestamp);

      // Format as "Completed 3:33PM" in local time
      const hours = date.getHours();
      const minutes = date.getMinutes();
      const ampm = hours >= 12 ? 'PM' : 'AM';
      const displayHours = hours % 12 || 12; // Convert to 12-hour format
      const displayMinutes = minutes.toString().padStart(2, '0');

      return `Completed ${displayHours}:${displayMinutes}${ampm}`;
    } catch {
      // If parsing fails, return empty string (no tooltip)
      return '';
    }
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  async calculateUserAverageTime() {
    if (!this.userName) {
      return null;
    }

    try {
      // Fetch median time from backend (endpoint name kept as average-time for compatibility)
      const response = await fetch(
        `mini/statistics/average-time/${encodeURIComponent(this.userName)}`,
        {
          method: 'GET',
          mode: 'cors',
          cache: 'no-cache',
        }
      );

      if (!response.ok) {
        return null;
      }

      const data = await response.json();
      return data.average_time || null; // Field name kept as average_time for compatibility
    } catch (error) {
      console.warn('Failed to fetch user median time:', error);
      return null;
    }
  }

  async updateShareButtonVisibility() {
    const shareSection = document.getElementById('leaderboardShareSection');
    if (shareSection) {
      // Show share section if there's at least 1 time on the leaderboard
      const hasLeaderboardData =
        this.currentLeaderboardData && Object.keys(this.currentLeaderboardData).length > 0;
      shareSection.style.display = hasLeaderboardData ? 'block' : 'none';
    }

    const completionTimeSection = shareSection?.querySelector('.completion-time');
    if (completionTimeSection) {
      // Only show completion time if the current user has completed the puzzle
      completionTimeSection.style.display = this.isCompleted ? 'block' : 'none';
    }

    if (this.isCompleted) {
      // Update the completion time display in the modal
      const completionTimeElement = document.getElementById('leaderboardCompletionTime');
      const completionTimeComparison = document.getElementById('completionTimeComparison');
      if (completionTimeElement) {
        const timeText = this.formatTime(this.elapsedTime);
        completionTimeElement.textContent = timeText;

        // Use cached median time if available, otherwise try to fetch it
        let medianTime = this.userAverageTime;
        if (medianTime === null && this.userName) {
          // Fallback: fetch if not already cached (shouldn't happen, but just in case)
          medianTime = await this.calculateUserAverageTime();
          this.userAverageTime = medianTime;
        }

        if (medianTime !== null && medianTime > 0) {
          // Convert elapsedTime from milliseconds to seconds for comparison
          // (medianTime from database is already in seconds)
          const elapsedTimeInSeconds = Math.floor(this.elapsedTime / 1000);

          const difference = elapsedTimeInSeconds - medianTime;
          let comparisonText = '';

          if (difference === 0) {
            comparisonText = ' (equal to average)';
          } else if (difference > 0) {
            comparisonText = ` (${difference} second${difference !== 1 ? 's' : ''} slower than average)`;
          } else {
            const absDifference = Math.abs(difference);
            comparisonText = ` (${absDifference} second${absDifference !== 1 ? 's' : ''} faster than average)`;
          }

          completionTimeComparison.textContent = comparisonText;
        } else {
          completionTimeComparison.textContent = '';
        }
      }
    }
  }

  // Legacy method - kept for compatibility but no longer used for cell selection
  // Only used for specific scenarios where scrolling is intentionally needed
  scrollToPuzzleOnMobile() {
    // Only scroll on mobile devices and only if user is far from the puzzle
    if (window.innerWidth <= 640) {
      const crosswordGrid = document.querySelector('.crossword-grid');
      if (crosswordGrid) {
        const rect = crosswordGrid.getBoundingClientRect();
        // Only scroll if the grid is significantly out of view
        if (rect.top < -100 || rect.top > window.innerHeight - 100) {
          crosswordGrid.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
          });
        }
      }
    }
  }

  // Auto-scroll to crossword grid when game starts on mobile
  scrollToCrosswordOnStart() {
    const crosswordGrid = document.querySelector('.crossword-grid');
    if (crosswordGrid) {
      // Get the grid's position
      const rect = crosswordGrid.getBoundingClientRect();
      const viewportHeight = window.innerHeight;

      // Calculate optimal scroll position to show grid with some padding
      const targetScrollTop = window.pageYOffset + rect.top - 60; // 60px from top

      // Ensure we don't scroll beyond the document bounds
      const maxScrollTop = Math.max(0, document.body.scrollHeight - viewportHeight);
      const safeScrollTop = Math.max(0, Math.min(targetScrollTop, maxScrollTop));

      // Smooth scroll to the calculated position
      window.scrollTo({
        top: safeScrollTop,
        behavior: 'smooth',
      });
    }
  }

  // Handle window resize events
  handleWindowResize() {
    // Debounce resize events
    clearTimeout(this.resizeTimeout);
    this.resizeTimeout = setTimeout(() => {
      this.updateMobileNavigationVisibility();
      this.adjustMobileClueNavigatorForKeyboard();
      this.updateMobileDynamicSizing();
      this.updateMobileClueNavigatorPosition();
    }, 100); // 100ms debounce for resize events
  }

  // Show/hide mobile navigation based on window width
  updateMobileNavigationVisibility() {
    const navigator = document.getElementById('mobileClueNavigator');
    if (navigator) {
      if (window.innerWidth <= 768) {
        // Show mobile navigation
        navigator.style.display = 'flex';
        navigator.style.visibility = 'visible';
        navigator.style.opacity = '1';
      } else {
        // Hide mobile navigation on larger screens
        navigator.style.display = 'none';
        navigator.style.visibility = 'hidden';
        navigator.style.opacity = '0';
      }
    }
  }

  // Debounced version for performance
  debouncedAdjustMobileClueNavigator() {
    clearTimeout(this.keyboardAdjustmentTimeout);
    this.keyboardAdjustmentTimeout = setTimeout(() => {
      this.adjustMobileClueNavigatorForKeyboard();
    }, 50); // 50ms debounce
  }

  // Simplified mobile clue navigator adjustment
  adjustMobileClueNavigatorForKeyboard() {
    if (window.innerWidth <= 768) {
      const navigator = document.getElementById('mobileClueNavigator');

      if (navigator) {
        // Just ensure it's visible - CSS handles positioning
        navigator.style.display = 'flex';
        navigator.style.visibility = 'visible';
        navigator.style.opacity = '1';

        // Simplified keyboard detection - no longer used for scroll prevention
        if (window.visualViewport) {
          const keyboardHeight = window.innerHeight - window.visualViewport.height;
          this.isKeyboardVisible = keyboardHeight > 50;
        } else {
          this.isKeyboardVisible = false;
        }
      }
    }
  }

  // Setup mobile dynamic sizing system
  setupMobileDynamicSizing() {
    if (window.innerWidth <= 768) {
      this.updateMobileDynamicSizing();
      this.setupMobileClueNavigatorPositioning();

      // Watch for viewport changes (keyboard show/hide)
      if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', () => {
          setTimeout(() => {
            this.updateMobileDynamicSizing();
            this.updateMobileClueNavigatorPosition();
          }, 100);
        });
      }
    }
  }

  // Calculate and apply dynamic mobile sizing
  updateMobileDynamicSizing() {
    if (window.innerWidth > 768) return; // Only apply to mobile

    const root = document.documentElement;
    const puzzle = this.puzzle;

    if (!puzzle || !puzzle.dimensions) return;

    // Get available dimensions
    const viewportHeight = window.visualViewport
      ? window.visualViewport.height
      : window.innerHeight;
    const viewportWidth = window.visualViewport ? window.visualViewport.width : window.innerWidth;

    // Calculate available space for the grid
    const titleArea = document.querySelector('.title-area');
    const titleAreaHeight = titleArea ? titleArea.offsetHeight : 60;

    const navigatorHeight = 80; // Fixed height for the clue navigator
    const containerPadding = 16; // Container padding (top/bottom)
    const gridPadding = 16; // Grid internal padding
    const buffer = 20; // Safety buffer

    const availableHeight =
      viewportHeight - titleAreaHeight - navigatorHeight - containerPadding - buffer;
    const availableWidth = viewportWidth - containerPadding;

    // Calculate optimal cell size based on grid dimensions
    const gridWidth = puzzle.dimensions.width;
    const gridHeight = puzzle.dimensions.height;

    // Factor in grid gap (2px between cells)
    const totalGapWidth = (gridWidth - 1) * 2;
    const totalGapHeight = (gridHeight - 1) * 2;

    // Calculate maximum cell size that fits within available space
    const maxCellWidth = (availableWidth - totalGapWidth - gridPadding) / gridWidth;
    const maxCellHeight = (availableHeight - totalGapHeight - gridPadding) / gridHeight;

    // Use the smaller dimension to ensure the grid fits completely
    let cellSize = Math.floor(Math.min(maxCellWidth, maxCellHeight));

    // Enforce minimum and maximum sizes for usability
    const minCellSize = 28; // Minimum for touch accessibility
    const maxCellSize = 60; // Maximum to prevent overly large cells

    cellSize = Math.max(minCellSize, Math.min(maxCellSize, cellSize));

    // Calculate proportional font sizes
    const cellFontSize = Math.max(12, Math.floor(cellSize * 0.5));
    const cellNumberSize = Math.max(8, Math.floor(cellSize * 0.2));

    // Apply the calculated sizes via CSS custom properties
    root.style.setProperty('--mobile-cell-size', `${cellSize}px`);
    root.style.setProperty('--mobile-cell-font-size', `${cellFontSize}px`);
    root.style.setProperty('--mobile-cell-number-size', `${cellNumberSize}px`);
    root.style.setProperty('--mobile-available-height', `${availableHeight}px`);
    root.style.setProperty('--mobile-available-width', `${availableWidth}px`);

    console.log(
      `Mobile sizing: ${cellSize}px cells (${gridWidth}x${gridHeight} grid) in ${availableWidth}x${availableHeight}px space`
    );
  }

  // Setup mobile clue navigator positioning for iOS keyboard handling
  setupMobileClueNavigatorPositioning() {
    if (window.innerWidth > 768) return;

    // Initial positioning
    this.updateMobileClueNavigatorPosition();

    // Listen for focus events on input cells to handle keyboard appearance
    document.addEventListener('focusin', e => {
      if (e.target.classList.contains('cell')) {
        // Small delay to let keyboard animation complete
        setTimeout(() => this.updateMobileClueNavigatorPosition(), 300);
      }
    });

    document.addEventListener('focusout', e => {
      if (e.target.classList.contains('cell')) {
        // Small delay to let keyboard animation complete
        setTimeout(() => this.updateMobileClueNavigatorPosition(), 300);
      }
    });
  }

  // Update mobile clue navigator position based on keyboard state
  updateMobileClueNavigatorPosition() {
    if (window.innerWidth > 768) return;

    const navigator = document.getElementById('mobileClueNavigator');
    if (!navigator) return;

    // Check if this is iOS Safari
    const isIOS =
      /iPad|iPhone|iPod/.test(window.navigator.userAgent) ||
      (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
    const isSafari =
      /Safari/.test(window.navigator.userAgent) && !/Chrome/.test(window.navigator.userAgent);

    // Get viewport information with fallbacks
    const windowHeight = window.innerHeight;
    let visualViewportHeight = windowHeight;
    let visualViewportOffsetTop = 0;

    if (window.visualViewport) {
      visualViewportHeight = window.visualViewport.height;
      visualViewportOffsetTop = window.visualViewport.offsetTop || 0;
    }

    // Calculate keyboard height
    const keyboardHeight = windowHeight - visualViewportHeight - visualViewportOffsetTop;

    // Use different thresholds for iOS vs other platforms
    const keyboardThreshold = isIOS ? 80 : 50; // iOS keyboard detection needs higher threshold
    const isKeyboardVisible = keyboardHeight > keyboardThreshold;

    if (isKeyboardVisible) {
      // Position navigator above the keyboard
      let bottomOffset = keyboardHeight + 10; // 10px buffer above keyboard

      // For iOS, add additional safe area padding
      if (isIOS && isSafari) {
        bottomOffset += 10; // Extra buffer for iOS Safari
      }

      navigator.style.position = 'fixed';
      navigator.style.bottom = `${bottomOffset}px`;
      navigator.style.transform = 'translateY(0)';
      navigator.style.zIndex = '1000'; // Ensure it's above everything

      console.log(
        `Keyboard detected (${isIOS ? 'iOS' : 'Other'}): ${keyboardHeight}px, positioning navigator at bottom: ${bottomOffset}px`
      );
    } else {
      // Position navigator at bottom of viewport
      navigator.style.position = 'fixed';
      navigator.style.bottom = '0px';
      navigator.style.transform = 'translateY(0)';
      navigator.style.zIndex = '100';

      console.log('No keyboard detected, positioning navigator at viewport bottom');
    }

    // Ensure navigator is visible
    navigator.style.visibility = 'visible';
    navigator.style.opacity = '1';
  }

  // Removed showScrollToTopButton method - no longer needed with simplified scrolling

  // Mobile Clue Navigator Methods
  updateMobileClueDisplay() {
    const clueNumberEl = document.getElementById('mobileClueNumber');
    const clueDirectionEl = document.getElementById('mobileClueDirection');
    const clueTextEl = document.getElementById('mobileClueText');
    const prevBtn = document.getElementById('prevClueBtn');
    const nextBtn = document.getElementById('nextClueBtn');

    // Update mobile navigator visibility based on current window size
    this.updateMobileNavigationVisibility();

    if (!clueNumberEl || !clueDirectionEl || !clueTextEl) {
      return;
    }

    if (this.selectedClue === null) {
      clueNumberEl.textContent = '';
      clueDirectionEl.textContent = '';
      clueTextEl.textContent = 'Select a clue to begin';
      if (prevBtn) prevBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;
      return;
    }

    const clue = this.puzzle.clues[this.selectedClue];
    const direction = this.getClueDirection(this.selectedClue);

    if (clue && direction) {
      clueNumberEl.textContent = clue.label;
      clueDirectionEl.textContent = direction.charAt(0).toUpperCase() + direction.slice(1);
      clueTextEl.textContent = clue.text[0].plain;

      // Update button states (if buttons exist)
      if (prevBtn && nextBtn) {
        const { hasPrev, hasNext } = this.getNavigationState();
        prevBtn.disabled = !hasPrev;
        nextBtn.disabled = !hasNext;
      }
    }
  }

  getNavigationState() {
    if (this.selectedClue === null) {
      return { hasPrev: false, hasNext: false };
    }

    const currentDirection = this.getClueDirection(this.selectedClue);
    const currentClueList = this.puzzle.clueLists.find(
      list => list.name.toLowerCase() === currentDirection.toLowerCase()
    );

    if (!currentClueList) {
      return { hasPrev: false, hasNext: false };
    }

    const currentIndex = currentClueList.clues.indexOf(this.selectedClue);
    const isFirstInDirection = currentIndex === 0;
    const isLastInDirection = currentIndex === currentClueList.clues.length - 1;

    // Check if there are clues in the opposite direction
    const oppositeDirection = currentDirection === 'across' ? 'down' : 'across';
    const oppositeClueList = this.puzzle.clueLists.find(
      list => list.name.toLowerCase() === oppositeDirection.toLowerCase()
    );

    const hasOppositeDirection = oppositeClueList && oppositeClueList.clues.length > 0;

    const hasPrev = !isFirstInDirection || hasOppositeDirection;
    const hasNext = !isLastInDirection || hasOppositeDirection;

    return { hasPrev, hasNext };
  }

  navigateToPreviousClue() {
    if (this.selectedClue === null) return;

    // Try to find previous unfilled word globally
    const prevUnfilledClue = this.findPreviousUnfilledWord();

    if (prevUnfilledClue !== null) {
      this.selectClue(prevUnfilledClue);
      return;
    }

    // If all words are filled, fall back to sequential global navigation
    const acrossClues =
      this.puzzle.clueLists.find(list => list.name.toLowerCase() === 'across')?.clues || [];
    const downClues =
      this.puzzle.clueLists.find(list => list.name.toLowerCase() === 'down')?.clues || [];

    const allClues = [...acrossClues, ...downClues];
    const currentIndex = allClues.indexOf(this.selectedClue);

    if (currentIndex !== -1) {
      const prevIndex = (currentIndex - 1 + allClues.length) % allClues.length;
      this.selectClue(allClues[prevIndex]);
    }
  }

  navigateToNextClue() {
    if (this.selectedClue === null) return;

    // Try to find next unfilled word globally
    const nextUnfilledClue = this.findNextUnfilledWord();

    if (nextUnfilledClue !== null) {
      this.selectClue(nextUnfilledClue);
      return;
    }

    // If all words are filled, fall back to sequential global navigation
    const acrossClues =
      this.puzzle.clueLists.find(list => list.name.toLowerCase() === 'across')?.clues || [];
    const downClues =
      this.puzzle.clueLists.find(list => list.name.toLowerCase() === 'down')?.clues || [];

    const allClues = [...acrossClues, ...downClues];
    const currentIndex = allClues.indexOf(this.selectedClue);

    if (currentIndex !== -1) {
      const nextIndex = (currentIndex + 1) % allClues.length;
      this.selectClue(allClues[nextIndex]);
    }
  }

  // ---------------------------------------------------------------------------
  // Next incomplete puzzle (completion modal)
  // ---------------------------------------------------------------------------

  /**
   * Advance and return the shared request counter for the next-incomplete lookup.
   * Shared across puzzle instances so that loading another puzzle (which creates a
   * new instance) also invalidates a lookup started by the previous one.
   * @returns {number}
   */
  static bumpNextIncompleteRequestId() {
    CrosswordPuzzle.nextIncompleteRequestCounter =
      (CrosswordPuzzle.nextIncompleteRequestCounter || 0) + 1;
    return CrosswordPuzzle.nextIncompleteRequestCounter;
  }

  /**
   * Format a Date as a local YYYY-MM-DD string.
   * @param {Date} date
   * @returns {string}
   */
  formatLocalDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  /**
   * Publication date (YYYY-MM-DD, from the filename) of the puzzle being played.
   * @returns {string|null}
   */
  getCurrentPublicationDate() {
    if (this.puzzle && this.puzzle.publicationDate) {
      return this.puzzle.publicationDate;
    }
    const puzzleParam = new URLSearchParams(window.location.search).get('puzzle');
    const match = puzzleParam && puzzleParam.match(/(\d{4}-\d{2}-\d{2})/);
    return match ? match[1] : null;
  }

  /**
   * Display date (publication date + year offset) used as the leaderboard key.
   * Same calculation as CrosswordLoader.calculateDisplayDate / archive.js.
   * @param {string} publicationDate - YYYY-MM-DD
   * @param {number} yearOffset
   * @returns {string} - YYYY-MM-DD
   */
  calculateLeaderboardDate(publicationDate, yearOffset) {
    const pubDate = new Date(publicationDate);
    const displayDate = new Date(pubDate.setFullYear(pubDate.getFullYear() + yearOffset));
    return displayDate.toISOString().split('T')[0];
  }

  /**
   * Load the list of playable puzzles and which of them this user has completed.
   * Uses the same sources as the archive page: mini/crossword-jsons for the puzzle
   * list (puzzles newer than today minus the year offset are not yet playable) and
   * mini/statistics/all-leaderboards for completions, keyed by display date.
   * @returns {Promise<{puzzles: Array<{filename: string, publicationDate: string}>, completed: Set<string>}>}
   */
  async loadPuzzleCompletionStatus() {
    const yearOffset =
      this.puzzle && Number.isFinite(this.puzzle.yearOffset) ? this.puzzle.yearOffset : 11;

    const [filesResponse, leaderboardsResponse] = await Promise.all([
      fetch('mini/crossword-jsons', { method: 'GET', mode: 'cors', cache: 'no-cache' }),
      fetch('mini/statistics/all-leaderboards', { method: 'GET', mode: 'cors', cache: 'no-cache' }),
    ]);

    if (!filesResponse.ok) {
      throw new Error(`Failed to fetch puzzle list: ${filesResponse.status}`);
    }
    if (!leaderboardsResponse.ok) {
      throw new Error(`Failed to fetch leaderboards: ${leaderboardsResponse.status}`);
    }

    const filesData = await filesResponse.json();
    const allLeaderboards = await leaderboardsResponse.json();

    // Latest playable publication date: today minus the year offset (local time, as in archive.js)
    const now = new Date();
    const latestPlayable = this.formatLocalDate(
      new Date(now.getFullYear() - yearOffset, now.getMonth(), now.getDate())
    );

    const puzzles = [];
    for (const filename of filesData.files || []) {
      const match = filename.match(/(\d{4}-\d{2}-\d{2})\.json$/);
      if (!match) continue;
      const publicationDate = match[1];
      if (publicationDate > latestPlayable) continue; // not released yet
      puzzles.push({ filename, publicationDate });
    }
    puzzles.sort((a, b) =>
      a.publicationDate < b.publicationDate ? -1 : a.publicationDate > b.publicationDate ? 1 : 0
    );

    const completed = new Set();
    for (const puzzle of puzzles) {
      const displayDate = this.calculateLeaderboardDate(puzzle.publicationDate, yearOffset);
      const leaderboard = allLeaderboards ? allLeaderboards[displayDate] : null;
      if (!leaderboard || !this.userName) continue;
      let userTime = leaderboard[this.userName];
      if (typeof userTime === 'object' && userTime !== null && !Array.isArray(userTime)) {
        userTime = userTime.time;
      }
      userTime = parseInt(userTime, 10);
      if (!isNaN(userTime) && userTime > 0) {
        completed.add(puzzle.publicationDate);
      }
    }

    return { puzzles, completed };
  }

  /**
   * Choose the next incomplete puzzle.
   * "Next" = the nearest older puzzle that the user has not completed; if there is
   * none older, the nearest newer incomplete puzzle. The current puzzle is never
   * chosen. Returns null when every (other) playable puzzle is complete.
   * @param {Array<{filename: string, publicationDate: string}>} puzzles - sorted ascending
   * @param {Set<string>} completed - publication dates completed by the user
   * @param {string|null} currentPublicationDate
   * @returns {{filename: string, publicationDate: string}|null}
   */
  selectNextIncompletePuzzle(puzzles, completed, currentPublicationDate) {
    const incomplete = puzzles.filter(
      p => p.publicationDate !== currentPublicationDate && !completed.has(p.publicationDate)
    );
    if (incomplete.length === 0) {
      return null;
    }

    if (currentPublicationDate) {
      // Nearest older = largest publication date strictly before the current one
      for (let i = incomplete.length - 1; i >= 0; i--) {
        if (incomplete[i].publicationDate < currentPublicationDate) {
          return incomplete[i];
        }
      }
    }

    // Fallback: nearest newer incomplete puzzle (or the oldest, if current is unknown)
    return incomplete[0];
  }

  /**
   * Show the "Next Incomplete Puzzle" button in the completion modal, or an archive
   * link when every puzzle is complete. Hidden when the user has no name or the
   * data can't be loaded.
   */
  async updateNextIncompletePuzzleButton(requestId) {
    const section = document.getElementById('nextIncompleteSection');
    const nextBtn = document.getElementById('nextIncompleteBtn');
    const archiveBtn = document.getElementById('allCompleteArchiveBtn');
    if (!section || !nextBtn || !archiveBtn) return;

    this.hideNextIncompletePuzzleSection();
    if (!this.isCompleted || !this.userName) return;

    try {
      const { puzzles, completed } = await this.loadPuzzleCompletionStatus();
      if (puzzles.length === 0) return;

      // The modal may have been closed (or reopened as the plain leaderboard) while loading
      if (requestId !== CrosswordPuzzle.nextIncompleteRequestCounter) return;

      const target = this.selectNextIncompletePuzzle(
        puzzles,
        completed,
        this.getCurrentPublicationDate()
      );

      if (target) {
        nextBtn.dataset.puzzle = target.filename;
        nextBtn.title = `Go to the puzzle from ${target.publicationDate}`;
        nextBtn.style.display = '';
        archiveBtn.style.display = 'none';
      } else {
        delete nextBtn.dataset.puzzle;
        nextBtn.style.display = 'none';
        archiveBtn.style.display = '';
      }
      section.style.display = 'block';
    } catch (error) {
      console.warn('Could not determine next incomplete puzzle:', error);
      this.hideNextIncompletePuzzleSection();
    }
  }
}

/**
 * CrosswordLoader - Handles loading and displaying crossword puzzles with configurable year offset.
 *
 * The yearOffset parameter controls the delay between puzzle publication and display dates.
 * For example, with yearOffset=11, a puzzle published on 2014-08-29 will be displayed
 * and have its scores/leaderboard tracked as 2025-08-29.
 */
class CrosswordLoader {
  constructor(yearOffset = 11) {
    this.puzzle = null;
    this.crosswordInstance = null;
    this.yearOffset = yearOffset; // Number of years to add to publication date for display
    this.currentPuzzleDate = null;
    this.nonCreditDates = new Set();
    this.setupNavigation();
  }

  /**
   * Clean up the current puzzle instance
   */
  cleanup() {
    if (this.crosswordInstance) {
      // Stop any running timers
      if (this.crosswordInstance.timerAnimationId) {
        cancelAnimationFrame(this.crosswordInstance.timerAnimationId);
        this.crosswordInstance.timerAnimationId = null;
      }

      // Reset timer state
      this.crosswordInstance.isRunning = false;
      this.crosswordInstance.isPaused = false;
      this.crosswordInstance.isCompleted = false;
      this.crosswordInstance.elapsedTime = 0;
      this.crosswordInstance.gameStarted = false;

      // Remove mobile menu event listener
      if (this.crosswordInstance.mobileMenuClickHandler) {
        document.removeEventListener('click', this.crosswordInstance.mobileMenuClickHandler);
        this.crosswordInstance.mobileMenuClickHandler = null;
      }

      // Remove keydown event listener
      if (this.crosswordInstance.keydownHandler) {
        document.removeEventListener('keydown', this.crosswordInstance.keydownHandler);
        this.crosswordInstance.keydownHandler = null;
      }

      // Remove visibilitychange event listener
      if (this.crosswordInstance.visibilityChangeHandler) {
        document.removeEventListener(
          'visibilitychange',
          this.crosswordInstance.visibilityChangeHandler
        );
        this.crosswordInstance.visibilityChangeHandler = null;
      }

      // Clear the crossword instance
      this.crosswordInstance = null;
    }

    // Clear puzzle data
    this.puzzle = null;

    // Hide any open modals
    const leaderboardModal = document.getElementById('leaderboardModal');
    if (leaderboardModal) {
      leaderboardModal.style.display = 'none';
    }
    CrosswordPuzzle.bumpNextIncompleteRequestId();
    const nextIncompleteSection = document.getElementById('nextIncompleteSection');
    if (nextIncompleteSection) {
      nextIncompleteSection.style.display = 'none';
    }

    // Reset timer displays
    const desktopTimer = document.getElementById('timer');
    const mobileTimer = document.getElementById('mobileTimer');
    const mobileTimerMain = document.getElementById('mobileTimerMain');

    if (desktopTimer) desktopTimer.textContent = '00:00';
    if (mobileTimer) mobileTimer.textContent = '00:00';
    if (mobileTimerMain) mobileTimerMain.textContent = '00:00';

    // Reset button states
    const pauseBtn = document.getElementById('pauseBtn');
    const mobilePauseBtn = document.getElementById('mobilePauseBtn');
    const persistentShareBtn = document.getElementById('persistentShareBtn');
    const mobileShareBtn = document.getElementById('mobileShareBtn');

    if (pauseBtn) {
      pauseBtn.disabled = true;
      pauseBtn.textContent = 'Pause';
    }
    if (mobilePauseBtn) {
      mobilePauseBtn.disabled = true;
      mobilePauseBtn.textContent = '⏸️ Pause';
    }
    if (persistentShareBtn) persistentShareBtn.disabled = true;
    if (mobileShareBtn) mobileShareBtn.disabled = true;

    // Clear the puzzle grid
    const crosswordContainer = document.getElementById('crossword');
    if (crosswordContainer) {
      // Clear any form inputs first to prevent browser caching
      const inputs = crosswordContainer.querySelectorAll('input');
      inputs.forEach(input => {
        input.value = '';
        input.removeAttribute('value');
      });
      crosswordContainer.innerHTML = '';
    }

    // Clear the clues
    const cluesContainer = document.getElementById('cluesContainer');
    if (cluesContainer) {
      cluesContainer.innerHTML = '';
    }

    // Hide mobile clue navigator
    const mobileClueNavigator = document.getElementById('mobileClueNavigator');
    if (mobileClueNavigator) {
      mobileClueNavigator.style.display = 'none';
    }

    // Close mobile options menu
    const mobileOptionsMenu = document.getElementById('mobileOptionsMenu');
    if (mobileOptionsMenu) {
      mobileOptionsMenu.style.display = 'none';
    }

    // Reset puzzle info
    const puzzleInfo = document.getElementById('puzzleInfo');
    if (puzzleInfo) {
      puzzleInfo.textContent = 'Loading puzzle information...';
    }

    // Reset title
    const puzzleTitle = document.getElementById('puzzleTitle');
    if (puzzleTitle) {
      puzzleTitle.textContent = 'Loading Crossword...';
      delete puzzleTitle.dataset.shareTitle;
    }
  }

  /**
   * Set up navigation event listeners
   */
  setupNavigation() {
    // Desktop navigation
    const prevBtn = document.getElementById('prevPuzzleBtn');
    const nextBtn = document.getElementById('nextPuzzleBtn');

    if (prevBtn) prevBtn.addEventListener('click', () => this.navigateToPreviousPuzzle());
    if (nextBtn) nextBtn.addEventListener('click', () => this.navigateToNextPuzzle());

    // Mobile navigation
    const mobilePrevBtn = document.getElementById('mobilePrevPuzzleBtn');
    const mobileNextBtn = document.getElementById('mobileNextPuzzleBtn');

    if (mobilePrevBtn)
      mobilePrevBtn.addEventListener('click', () => this.navigateToPreviousPuzzle());
    if (mobileNextBtn) mobileNextBtn.addEventListener('click', () => this.navigateToNextPuzzle());
  }

  /**
   * Navigate to the previous puzzle (one day earlier)
   */
  async navigateToPreviousPuzzle() {
    if (!this.currentPuzzleDate) return;

    const currentDate = new Date(this.currentPuzzleDate);
    currentDate.setDate(currentDate.getDate() - 1);
    const prevDateString = currentDate.toISOString().split('T')[0];

    const puzzlePath = `crosswords/mini_${prevDateString}.json`;
    await this.loadPuzzle(puzzlePath);

    // Update URL
    const url = new URL(window.location);
    url.searchParams.set('puzzle', `mini_${prevDateString}.json`);
    window.history.pushState({}, '', url);
  }

  /**
   * Navigate to the next puzzle (one day later)
   */
  async navigateToNextPuzzle() {
    if (!this.currentPuzzleDate) return;

    const currentDate = new Date(this.currentPuzzleDate);
    currentDate.setDate(currentDate.getDate() + 1);
    const nextDateString = currentDate.toISOString().split('T')[0];

    const puzzlePath = `crosswords/mini_${nextDateString}.json`;
    await this.loadPuzzle(puzzlePath);

    // Update URL
    const url = new URL(window.location);
    url.searchParams.set('puzzle', `mini_${nextDateString}.json`);
    window.history.pushState({}, '', url);
  }

  /**
   * Update navigation button visibility and state
   */
  updateNavigationButtons() {
    if (!this.currentPuzzleDate) return;

    const todaysPuzzleDate = this.calculateTodaysPuzzleDate();
    const firstPuzzleDate = '2014-08-21';

    // Desktop buttons
    const prevBtn = document.getElementById('prevPuzzleBtn');
    const nextBtn = document.getElementById('nextPuzzleBtn');

    // Mobile buttons
    const mobilePrevBtn = document.getElementById('mobilePrevPuzzleBtn');
    const mobileNextBtn = document.getElementById('mobileNextPuzzleBtn');

    // Show/hide previous button
    const showPrev = this.currentPuzzleDate > firstPuzzleDate;
    if (prevBtn) prevBtn.style.display = showPrev ? 'block' : 'none';
    if (mobilePrevBtn) mobilePrevBtn.style.display = showPrev ? 'block' : 'none';

    // Show/hide next button
    const showNext = this.currentPuzzleDate < todaysPuzzleDate;
    if (nextBtn) nextBtn.style.display = showNext ? 'block' : 'none';
    if (mobileNextBtn) mobileNextBtn.style.display = showNext ? 'block' : 'none';
  }

  /**
   * Extract date from filename (supports both mini_YYYY-MM-DD.json and YYYY-MM-DD.json formats)
   * @param {string} filePath - Path to the puzzle file
   * @returns {string|null} - Date string in YYYY-MM-DD format, or null if not found
   */
  extractDateFromPath(filePath) {
    const dateMatch = filePath.match(/(\d{4}-\d{2}-\d{2})/);
    return dateMatch ? dateMatch[1] : null;
  }

  /**
   * Calculate the display date by adding the yearOffset to the publication date
   * @param {string} publicationDate - Date string in YYYY-MM-DD format
   * @returns {string} - Display date string in YYYY-MM-DD format
   */
  calculateDisplayDate(publicationDate) {
    const pubDate = new Date(publicationDate);
    const displayDate = new Date(pubDate.setFullYear(pubDate.getFullYear() + this.yearOffset));
    return displayDate.toISOString().split('T')[0];
  }

  /**
   * Calculate today's date minus yearOffset to determine which puzzle should be shown
   * @returns {string} - Date string in YYYY-MM-DD format
   */
  calculateTodaysPuzzleDate() {
    const today = new Date();
    const puzzleDate = new Date(
      today.getFullYear() - this.yearOffset,
      today.getMonth(),
      today.getDate()
    );
    const year = puzzleDate.getFullYear();
    const month = String(puzzleDate.getMonth() + 1).padStart(2, '0');
    const day = String(puzzleDate.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  /**
   * Check if a puzzle date is too recent (beyond today minus yearOffset)
   * @param {string} filePath - Path to the puzzle file
   * @returns {boolean} - True if the puzzle date is too recent
   */
  isPuzzleDateTooRecent(filePath) {
    const puzzleDate = this.extractDateFromPath(filePath);
    if (!puzzleDate) {
      return false; // If no date found, allow it
    }

    const puzzleDateObj = new Date(puzzleDate);
    const today = new Date();
    const allowedDate = new Date(
      today.getFullYear() - this.yearOffset,
      today.getMonth(),
      today.getDate()
    );

    return puzzleDateObj > allowedDate;
  }

  async loadPuzzle(jsonPath = null) {
    try {
      // Clean up the previous puzzle instance before loading new one
      this.cleanup();
      await this.loadNonCreditDates();

      // If no specific path provided, determine path from URL parameters or use today's date
      if (!jsonPath) {
        const pathResult = this.determinePuzzlePath();
        if (pathResult.tooRecent) {
          this.showPuzzleNotPlayableMessage();
          return;
        }
        jsonPath = pathResult.path;
      } else {
        // Check if manually provided path has a date that's too recent
        if (this.isPuzzleDateTooRecent(jsonPath)) {
          this.showPuzzleNotPlayableMessage();
          return;
        }
      }

      // Extract date from the filename
      const publicationDate = this.extractDateFromPath(jsonPath);
      if (!publicationDate) {
        throw new Error('Failed to extract date from filename');
      }

      // Calculate the display date using the year offset
      const displayDate = this.calculateDisplayDate(publicationDate);

      const response = await fetch(jsonPath);
      if (!response.ok) {
        throw new Error(`Failed to load puzzle: ${response.status}`);
      }

      const puzzleData = await response.json();
      this.puzzle = puzzleData.body[0];
      this.puzzle.date = displayDate;
      this.puzzle.publicationDate = publicationDate; // Original publication date (from filename)
      this.puzzle.yearOffset = this.yearOffset;
      this.currentPuzzleDate = publicationDate; // Store the original publication date

      // Update navigation buttons
      this.updateNavigationButtons();

      // Update page title and info
      this.updatePuzzleInfo(puzzleData, jsonPath);

      // Generate the grid and clues
      this.generateGrid();
      this.generateClues();

      // Initialize the crossword puzzle directly without global variables
      this.crosswordInstance = new CrosswordPuzzle(this.puzzle);
    } catch (error) {
      console.error('Error loading puzzle:', error);
      this.showError(error.message);
    }
  }

  determinePuzzlePath() {
    // Check URL parameters first
    const urlParams = new URLSearchParams(window.location.search);
    const puzzleParam = urlParams.get('puzzle');

    if (puzzleParam) {
      // If puzzle parameter is provided, check if date is too recent
      let filePath;
      if (puzzleParam.endsWith('.json')) {
        filePath = `crosswords/${puzzleParam}`;
      } else {
        filePath = `crosswords/${puzzleParam}.json`;
      }

      const tooRecent = this.isPuzzleDateTooRecent(filePath);
      return { path: filePath, tooRecent: tooRecent };
    }

    // Calculate today's puzzle date using yearOffset
    const dateString = this.calculateTodaysPuzzleDate();

    return { path: `crosswords/mini_${dateString}.json`, tooRecent: false };
  }

  async loadNonCreditDates() {
    this.nonCreditDates = new Set();
    try {
      const response = await fetch('mini/non-credit-dates', {
        method: 'GET',
        mode: 'cors',
        cache: 'no-cache',
      });
      if (response.ok) {
        const data = await response.json();
        (data.dates || []).forEach(date => this.nonCreditDates.add(date));
      }
    } catch (error) {
      console.warn('Failed to fetch non-credit dates:', error);
    }
  }

  updatePuzzleInfo(puzzleData, jsonPath) {
    const date = puzzleData.publicationDate || 'Unknown';
    const constructor = puzzleData.constructors ? puzzleData.constructors.join(', ') : 'Unknown';
    const puzzleName = jsonPath.split('/').pop().replace('.json', '');
    const titleText = puzzleName.split('_').join(' ').replace('.json', '');
    const isNonCredit = this.puzzle?.date && this.nonCreditDates.has(this.puzzle.date);

    const puzzleTitle = document.getElementById('puzzleTitle');
    puzzleTitle.dataset.shareTitle = titleText;
    if (isNonCredit) {
      puzzleTitle.innerHTML = `${titleText}<span class="non-credit-marker" title="Does not count for streaks or statistics">*</span>`;
    } else {
      puzzleTitle.textContent = titleText;
    }
    document.getElementById('puzzleInfo').innerHTML =
      `<strong>Date:</strong> ${date} | <strong>Constructor:</strong> ${constructor}`;
    document.title = `${puzzleName} - Interactive Crossword`;
  }

  generateGrid() {
    const grid = document.getElementById('crossword');
    const { width } = this.puzzle.dimensions;
    // Set grid template columns with responsive sizing
    grid.style.gridTemplateColumns = `repeat(${width}, var(--cell-size))`;

    // Generate a unique puzzle identifier to prevent form state carryover
    const puzzleId = this.puzzle.date ? this.puzzle.date.replace(/-/g, '') : Date.now().toString();

    let gridHTML = '';
    this.puzzle.cells.forEach((cell, index) => {
      if (!cell || Object.keys(cell).length === 0) {
        gridHTML += `<div class="cell black" data-index="${index}"></div>`;
      } else {
        gridHTML += `<div class="cell-wrapper" data-index="${index}" style="position: relative;">
                    <input class="cell" type="text" maxlength="1" data-index="${index}" autocomplete="off" value="" name="cell_${puzzleId}_${index}">
                    ${cell.label ? `<span class="cell-number">${cell.label}</span>` : ''}
                </div>`;
      }
    });

    grid.innerHTML = gridHTML;
  }

  generateClues() {
    const container = document.getElementById('cluesContainer');
    let cluesHTML = '';

    this.puzzle.clueLists.forEach(clueList => {
      cluesHTML += `<div class="clue-group">
                <h3>${clueList.name}</h3>
                <ul class="clue-list">`;

      clueList.clues.forEach(clueIndex => {
        const clue = this.puzzle.clues[clueIndex];
        const clueText = clue.text[0].plain;
        cluesHTML += `<li class="clue-item" data-clue-index="${clueIndex}">
                    <span class="clue-number">${clue.label}</span> ${clueText}
                </li>`;
      });

      cluesHTML += `</ul></div>`;
    });

    container.innerHTML = cluesHTML;
  }

  showPuzzleNotPlayableMessage() {
    // Hide the main content areas
    document.querySelector('.container').style.display = 'none';
    document.querySelector('.timer').style.display = 'none';

    // Hide specific buttons
    document.getElementById('pauseBtn').style.display = 'none';
    document.getElementById('leaderboardBtn').style.display = 'none';
    document.getElementById('persistentShareBtn').style.display = 'none';

    // Hide the game overlay (start the game popup)
    document.getElementById('gameOverlay').style.display = 'none';

    // Update page title
    document.getElementById('puzzleTitle').textContent = 'Puzzle Not Available';
    delete document.getElementById('puzzleTitle').dataset.shareTitle;
    document.getElementById('puzzleInfo').innerHTML = 'This puzzle is not yet available for play.';
  }

  showError(message) {
    document.getElementById('puzzleTitle').textContent = 'Error Loading Puzzle';
    delete document.getElementById('puzzleTitle').dataset.shareTitle;
    document.getElementById('puzzleInfo').innerHTML = `<strong>Error:</strong> ${message}`;
    document.getElementById('crossword').innerHTML =
      `<div style="padding: 20px; text-align: center; color: #ff6b6b;">Failed to load puzzle. Please check the URL or try again later.</div>`;
    document.getElementById('cluesContainer').innerHTML = '';
  }
}

/**
 * Initialize crossword when page loads
 *
 * Configuration options for yearOffset (default: 11):
 * 1. Set window.CROSSWORD_YEAR_OFFSET = number before this script loads
 * 2. Add data-year-offset="number" attribute to <body> tag
 * 3. Use default value of 11 years
 *
 * Example configurations:
 * - <script>window.CROSSWORD_YEAR_OFFSET = 10;</script>
 * - <body data-year-offset="12">
 */
window.addEventListener('DOMContentLoaded', async () => {
  // Check for custom yearOffset configuration
  // Priority: 1) global variable 2) data attribute on body 3) default (11)
  let yearOffset = 11; // default

  if (typeof window.CROSSWORD_YEAR_OFFSET !== 'undefined') {
    yearOffset = window.CROSSWORD_YEAR_OFFSET;
  } else if (document.body.dataset.yearOffset) {
    yearOffset = parseInt(document.body.dataset.yearOffset, 10);
  }

  const loader = new CrosswordLoader(yearOffset);
  await loader.loadPuzzle();
});
