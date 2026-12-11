(() => {
  "use strict";
  const episodes = window.COMMUNITY_EPISODES || [];
  // Screenshot-to-episode mapping is intentionally never shipped to the browser.
  const byId = Object.fromEntries(episodes.map(ep => [ep.id, ep]));
  const $ = id => document.getElementById(id);
  const input = $("episode-input"), suggestions = $("suggestions");
  const form = $("guess-form"), button = $("guess-btn"), feedback = $("feedback");
  const scoreEl = $("score"), highEl = $("high-score"), highLabel = $("high-score-label");
  const modeSelect = $("game-mode"), modePicker = $("mode-picker");
  const imageBox = $("episode-frame"), frameViewer = $("frame-viewer");
  const frameNavigation = $("frame-navigation"), previousFrameButton = $("previous-frame");
  const nextFrameButton = $("next-frame"), frameCounter = $("frame-counter");
  const menu = $("challenge-menu"), menuToggle = $("menu-toggle"), menuBackdrop = $("menu-backdrop");
  const menuClose = $("menu-close"), challengeLinks = Array.from(document.querySelectorAll("[data-challenge]"));
  const challengeSubtitle = $("challenge-subtitle"), challengeTools = $("challenge-tools");
  const progressDetail = $("progress-detail"), revealControls = $("reveal-controls");
  const revealNext = $("reveal-next"), revealLabel = $("reveal-label");
  const textAnswer = $("text-answer"), fourChoices = $("four-choices");
  const communityleBoard = $("communityle-board"), communityleDate = $("communityle-date");
  const communityleAttempts = $("communityle-attempts"), communityleGuesses = $("communityle-guesses");
  const dailyResultModal=$("daily-result-modal"),dailyResultAction=$("daily-result-action");
  const dailyShowResult=$("daily-show-result"),dailyResultClose=$("daily-result-close");
  const dailyResultBackdrop=$("daily-result-backdrop"),dailyResultScore=$("daily-result-score");
  const dailyResultDate=$("daily-result-date"),dailyResultRounds=$("daily-result-rounds");
  const dailyResultStatus=$("daily-result-status"),dailyResultShare=$("daily-result-share");
  const dailyResultCopy=$("daily-result-copy");
  const dailyBadgeUnlock=$("daily-badge-unlock"),communityleBadgeUnlock=$("communityle-badge-unlock");
  let dailyResultPreviousFocus=null;
  const communityleResultModal = $("communityle-result-modal");
  const communityleShowResult = $("communityle-show-result");
  const communityleResultClose = $("communityle-result-close");
  const communityleResultBackdrop = $("communityle-result-backdrop");
  const communityleResultTitle = $("communityle-result-title");
  const communityleResultDescription = $("communityle-result-description");
  const communityleResultScore = $("communityle-result-score");
  const communityleResultGrid = $("communityle-result-grid");
  const communityleResultStatus = $("communityle-result-status");
  const communityleShare = $("communityle-result-share");
  const communityleCopy = $("communityle-result-copy");
  let communityleResultPreviousFocus = null;
  const timelineBoard = $("timeline-board"), timelineCards = $("timeline-cards");
  const timelineSubmit = $("timeline-submit"), restart = $("restart-challenge");
  const timelineInstruction = $("timeline-instruction");
  const timelineEpisodeHint = $("timeline-episode-hint");
  const timelineShowEpisode = $("timeline-show-episode");
  const timelineEpisodeName = $("timeline-episode-name");
  const highscoresView = $("highscores-view"), highscoresGroups = $("highscores-groups");
  const highscoresStatus = $("highscores-status"), highscoresOpen = $("show-all-highscores");
  const highscoresBack = $("highscores-back"), highscoresRefresh = $("highscores-refresh");
  const featuredOne110Status = $("highscores-one110-status"), featuredOne110Finishers = $("highscores-one110-finishers");
  const profileView=$("profile-view"), profileTitle=$("public-profile-title"), profileStatus=$("public-profile-status");
  const profileHeader=$("public-profile-header");
  const profileStatsView=$("profile-stats-view");
  const profileEpisodeSelect=$("profile-episode-stats-select");
  const profileOne110=$("public-profile-one110"), profileRecords=$("public-profile-records"), profileScores=$("public-profile-scores");
  let profileFetchVersion=0,viewedProfileId=null,viewedProfileRef=null;
  let profileEpisodeStats={};
  const playersView=$("players-view");
  const gameView = document.querySelector("main.game");
  const memeView = $("meme-view"), memeOpen = $("open-meme");
  const multiplayerView=$("multiplayer-view"),multiplayerOpen=$("open-multiplayer");
  const memeFromGame = $("meme-from-game"), memeBack = $("meme-back");
  let highscoresOpenState = false, highscoresFetchVersion = 0;
  const customSetup = $("custom-setup"), customLivesInput = $("custom-lives");
  const customLivesDisplay = $("custom-lives-display");
  const customSeasonInputs = Array.from(document.querySelectorAll("[data-custom-season]"));
  const customStart = $("custom-start"), customError = $("custom-error");
  const customSummary = $("custom-summary");
  const customModifiers = {
    four:$("custom-four"), numbers:$("custom-numbers"), three:$("custom-three"),
    reveal:$("custom-reveal"), distort:$("custom-distort"), once:$("custom-once"),
    hideSolved:$("custom-hide-solved"), endTags:$("custom-end-tags")
  };
  const customFormatInput=$("custom-format"), noEndTagsInput=$("custom-no-end-tags");
  let customFormat="",customNoEndTags=false;
  const gameFormat=()=>challenge==="custom"&&customStarted?customFormat:challenge;
  const isGrouping=()=>["endTagPairs","episodeGroups"].includes(gameFormat());
  const modifierKeys = ["four","numbers","three","reveal","distort","once","hideSolved","endTags"];
  const hideSolvedRow=$("custom-hide-solved-row");
  // Keep old Custom Game personal high scores when the new rule is off.
  const customFeatureFlags = () => ["four","numbers","three","reveal","distort","once"]
    .map(key => customFeatures[key] ? "1" : "0").join("") + (customFeatures.hideSolved?"h":"") + (customFeatures.endTags?"e":"") + (customNoEndTags?"n":"") + (customFormat?":"+customFormat:"");
  const customHas = key => challenge === "custom" && customStarted && customFeatures[key];
  const hideSolvedEnabled=()=>customHas("once")&&customHas("hideSolved");
  const revealEnabled = () => challenge === "progressive" || customHas("reveal");
  const fourEnabled = () => challenge === "four" || customHas("four");
  const threeEnabled = () => (challenge === "classic" && mode === "easy") || customHas("three");
  const distortedEnabled = () => (challenge === "classic" && mode === "impossible") || customHas("distort");
  const pauseForOriginalAfterGuess = () => revealAfterGuess && (distortedEnabled() || revealEnabled());
  const isTimeline = () => ["timeline","episodeTimeline","endTagPairs","episodeGroups"].includes(gameFormat());
  const openOptions = $("open-options"), optionsPanel = $("options-panel");
  const optionsView = $("options-view"), optionsBack = $("options-back");
  let activeView = "game";
  const optionShowOnFocus = $("option-show-on-focus"), optionAutoFocus = $("option-auto-focus");
  const optionRevealAfterGuess = $("option-reveal-after-guess");
  const optionTimelineSpeed = $("option-timeline-speed");
  const optionSounds = $("option-sounds"), optionSoundCorrect = $("option-sound-correct");
  const optionSoundWrong = $("option-sound-wrong");
  const optionSoundVolume = $("option-sound-volume"), soundVolumeValue = $("sound-volume-value");
  const soundMute = $("sound-mute");
  const soundVolumeSlider = $("sound-volume-slider");
  const sounds = window.COMMUNITY_SOUNDS;
  const timelineDurations = {fast:300,normal:700,slow:1300};
  const answerReveal = $("answer-reveal"), answerRevealTitle = $("answer-reveal-title");
  const answerRevealDetail = $("answer-reveal-detail"), answerRevealItems = $("answer-reveal-items");
  const board = $("leaderboard"), boardStatus = $("leaderboard-status"), boardForm = $("leaderboard-form");
  const boardName = $("leaderboard-name"), boardSubmit = $("leaderboard-submit"), boardList = $("leaderboard-list");
  let boardRequest = 0, boardMode = "", boardScore = 0, boardSaving = false;
  const boardModal=$("leaderboard-modal"),boardModalBackdrop=$("leaderboard-modal-backdrop");
  const boardModalClose=$("leaderboard-modal-close"),boardModalLater=$("leaderboard-modal-later");
  const boardModalScore=$("leaderboard-modal-score"),boardModalError=$("leaderboard-modal-error");
  const boardReopen=$("leaderboard-reopen"),retryGame=$("retry-game");
  const boardModalTitle=$("leaderboard-modal-title"),boardModalEyebrow=$("leaderboard-modal-eyebrow");
  const boardModalDescription=$("leaderboard-modal-description");
  const guestReceipt=$("leaderboard-guest-receipt"), guestClaimCode=$("leaderboard-claim-code");
  const guestClaimButton=$("leaderboard-link-account"), copyClaimCode=$("leaderboard-copy-code");
  const one110Hall=$("one110-hall"),one110HallStatus=$("one110-hall-status");
  const one110HallList=$("one110-hall-list"),one110HallMore=$("one110-hall-more");
  const one110Victory=$("one110-victory"),one110VictoryTitle=$("one110-victory-title");
  const one110VictoryStatus=$("one110-victory-status"),one110Confetti=$("one110-confetti");
  const one110Claim=$("one110-claim");
  const one110Celebration=$("one110-celebration");
  const one110CelebrationKey="community-guesser-one110-celebration-request";
  let one110CelebrationRequest;
  let one110Cursor=null,one110FetchVersion=0;
  let boardAlreadySubmitted=false,boardModalPreviousFocus=null,pendingAutoClaim=false;
  let failedOperation=null,lastGuess=null;
  const optionsKey = "community-guesser-options-v1";
  const customKey = "community-guesser-custom-v1";
  const modeKey = "community-guesser-mode";
  const legacyHighScoreKey = "community-guesser-high-score";
  const challengeNames = {
    classic: "Classic game", progressive: "Progressive Reveal",
    endTags: "Only End Tag", four: "Four Choices", timeline: "Timeline Challenge",
    episodeTimeline: "Episode Timeline", endTagPairs:"End Tag Match", episodeGroups:"Mixed Episode Timeline", noEndTags:"No End Tag",
    one110: "One Life, 110",
    daily: "Daily Community Guesser Challenge", custom: "Custom Game",
    communityle: "Communityle"
  };
  const label = ep => ep.id + " " + ep.title;
  const normalize = value => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const episodeNumber = ep => Number(ep.id.slice(4));
  const seasonNumber = ep => Number(ep.id.slice(1, 3));
  const playable = episodes;
  let mode = "normal";
  try {
    const savedMode = localStorage.getItem(modeKey);
    if (["easy", "normal", "hard", "impossible"].includes(savedMode)) mode = savedMode;
  } catch (_) {}
  modeSelect.value = mode;
  let challenge = "classic", score = 0, high = 0;
  let customLives = 3, customSeasons = [1,2,3,4,5,6], customStarted = false;
  let customFeatures = {four:false,numbers:false,three:false,reveal:false,distort:false,once:false,hideSolved:false,endTags:false};
  let showOnFocus = true, autoFocusInput = false, revealAfterGuess = false, timelineSpeed = "slow";
  let soundsEnabled = true, soundCorrect = false, soundWrong = false;
  let soundVolume = 0.5;
  let fullEpisodeListOpened = false, inputWasFocusedOnPointerDown = false;
  try {
    const savedOptions = JSON.parse(localStorage.getItem(optionsKey) || "{}");
    if (typeof savedOptions.showOnFocus === "boolean") showOnFocus = savedOptions.showOnFocus;
    if (typeof savedOptions.autoFocusInput === "boolean") autoFocusInput = savedOptions.autoFocusInput;
    if (typeof savedOptions.revealAfterGuess === "boolean") revealAfterGuess = savedOptions.revealAfterGuess;
    if (Object.hasOwn(timelineDurations,savedOptions.timelineSpeed)) timelineSpeed = savedOptions.timelineSpeed;
    if (typeof savedOptions.soundsEnabled === "boolean") soundsEnabled = savedOptions.soundsEnabled;
    if (typeof savedOptions.soundCorrect === "boolean") soundCorrect = savedOptions.soundCorrect;
    if (typeof savedOptions.soundWrong === "boolean") soundWrong = savedOptions.soundWrong;
    if (Number.isFinite(savedOptions.soundVolume)) soundVolume = Math.max(0, Math.min(1, savedOptions.soundVolume));
    const savedCustom = JSON.parse(localStorage.getItem(customKey) || "{}");
    if (Number.isInteger(savedCustom.lives) && savedCustom.lives >= 1 && savedCustom.lives <= 10) customLives = savedCustom.lives;
    if (Array.isArray(savedCustom.seasons)) {
      const valid = [...new Set(savedCustom.seasons.map(Number))].filter(n => Number.isInteger(n) && n >= 1 && n <= 6);
      if (valid.length) customSeasons = valid.sort((a,b) => a-b);
    }
    if(["timeline","episodeTimeline","endTagPairs","episodeGroups"].includes(savedCustom.format))customFormat=savedCustom.format;
    customNoEndTags=savedCustom.features?.noEndTags===true;
    if (savedCustom.features && typeof savedCustom.features === "object") {
      modifierKeys.forEach(key => { customFeatures[key] = savedCustom.features[key] === true; });
    }
  } catch (_) {}
  optionShowOnFocus.checked = showOnFocus;
  optionAutoFocus.checked = autoFocusInput;
  optionRevealAfterGuess.checked = revealAfterGuess;
  optionTimelineSpeed.value = timelineSpeed;
  function updateSoundOptions() {
    if (optionSounds) optionSounds.checked = soundsEnabled;
    if (soundMute) {
      const label = soundsEnabled ? "Mute sounds" : "Unmute sounds";
      soundMute.setAttribute("aria-pressed", String(!soundsEnabled));
      soundMute.setAttribute("aria-label", label);
      soundMute.title = label;
    }
    if (optionSoundCorrect) {
      optionSoundCorrect.checked = soundCorrect;
      optionSoundCorrect.disabled = !soundsEnabled;
    }
    if (optionSoundWrong) {
      optionSoundWrong.checked = soundWrong;
      optionSoundWrong.disabled = !soundsEnabled;
    }
    if (optionSoundVolume) {
      const percent = String(Math.round(soundVolume * 100));
      optionSoundVolume.value = percent;
      optionSoundVolume.setAttribute("aria-valuetext", percent + "%");
      if (soundVolumeValue) soundVolumeValue.textContent = percent + "%";
      soundVolumeSlider?.style.setProperty("--volume", percent + "%");
    }
    sounds?.configure({enabled:soundsEnabled, correctAnswers:soundCorrect, wrongAnswers:soundWrong, volume:soundVolume});
  }
  updateSoundOptions();
  customLivesInput.value = String(customLives);
  customLivesDisplay.textContent = String(customLives);
  customSeasonInputs.forEach(el => { el.checked = customSeasons.includes(Number(el.value)); });
  modifierKeys.forEach(key => { customModifiers[key].checked = customFeatures[key]; });
  if(customFormatInput)customFormatInput.value=customFormat;
  if(noEndTagsInput)noEndTagsInput.checked=customNoEndTags;
  function updateCustomSummary() {
    const format=customFormatInput?.value||"";
    const group=["endTagPairs","episodeGroups"].includes(format);
    if(format)modifierKeys.forEach(k=>{customModifiers[k].checked=false;});
    modifierKeys.forEach(k=>{if(k!=="hideSolved")customModifiers[k].disabled=!!format;});
    if(noEndTagsInput){noEndTagsInput.disabled=group||customModifiers.endTags.checked;if(noEndTagsInput.disabled)noEndTagsInput.checked=false;}
    if(noEndTagsInput?.checked){customModifiers.endTags.checked=false;customModifiers.endTags.disabled=true;}
    const once=customModifiers.once.checked;
    hideSolvedRow.hidden=!once;
    customModifiers.hideSolved.disabled=!once;
    if(!once)customModifiers.hideSolved.checked=false;
    const selectedSeasons = customSeasonInputs.filter(el => el.checked).map(el => Number(el.value));
    const total = playable.filter(ep => selectedSeasons.includes(seasonNumber(ep)) && (!customModifiers.endTags.checked || ep.id!=="S01E01")).length;
    const selectedFeatures = [format?challengeNames[format]:customModifiers.four.checked ? "Four Choices" : "typed answers"];
    if(noEndTagsInput?.checked)selectedFeatures.push("no end tags");
    if (customModifiers.numbers.checked) selectedFeatures.push("numbers only");
    if (customModifiers.endTags.checked) selectedFeatures.push("end tags only");
    if (customModifiers.three.checked) selectedFeatures.push("3 images");
    if (customModifiers.reveal.checked) selectedFeatures.push("Reveal");
    if (customModifiers.distort.checked) selectedFeatures.push("Impossible");
    if (customModifiers.once.checked) selectedFeatures.push("no repeats");
    if (customModifiers.once.checked && customModifiers.hideSolved.checked)
      selectedFeatures.push("hide correct answers");
    customSummary.textContent = total + " episodes · " + customLivesInput.value + " lives · " + selectedFeatures.join(" + ");
  }
  function saveOptions() {
    try { localStorage.setItem(optionsKey, JSON.stringify({showOnFocus, autoFocusInput, revealAfterGuess, timelineSpeed, soundsEnabled, soundCorrect, soundWrong, soundVolume})); } catch (_) {}
  }
  function saveCustom() {
    try { localStorage.setItem(customKey, JSON.stringify({lives:customLives, seasons:customSeasons, format:customFormat,features:{...customFeatures,noEndTags:customNoEndTags}})); } catch (_) {}
  }
  optionShowOnFocus.addEventListener("change", () => {
    showOnFocus = optionShowOnFocus.checked;
    saveOptions();
    if (!showOnFocus && !input.value.trim()) closeSuggestions();
  });
  optionAutoFocus.addEventListener("change", () => {
    autoFocusInput = optionAutoFocus.checked;
    saveOptions();
  });
  optionRevealAfterGuess.addEventListener("change", () => {
    revealAfterGuess = optionRevealAfterGuess.checked;
    saveOptions();
  });
  optionTimelineSpeed.addEventListener("change", () => {
    if (!Object.hasOwn(timelineDurations,optionTimelineSpeed.value)) return;
    timelineSpeed=optionTimelineSpeed.value;
    saveOptions();
  });
  openOptions.addEventListener("click", () => navigateTo("options"));
  for (const control of [optionSounds, optionSoundCorrect, optionSoundWrong]) {
    control?.addEventListener("change", () => {
      soundsEnabled = optionSounds.checked;
      soundCorrect = optionSoundCorrect.checked;
      soundWrong = optionSoundWrong.checked;
      updateSoundOptions();
      saveOptions();
    });
  }
  optionsBack.addEventListener("click", () => navigateTo("game"));
  soundMute?.addEventListener("click", () => {
    soundsEnabled = !soundsEnabled;
    updateSoundOptions();
    saveOptions();
  });
  optionSoundVolume?.addEventListener("input", () => {
    const nextVolume = Number(optionSoundVolume.value) / 100;
    if (nextVolume !== soundVolume) soundsEnabled = true;
    soundVolume = nextVolume;
    updateSoundOptions();
    saveOptions();
  });
  customLivesInput.addEventListener("input", () => {
    customLivesDisplay.textContent = customLivesInput.value;
    updateCustomSummary();
  });
  modifierKeys.forEach(key => customModifiers[key].addEventListener("change", updateCustomSummary));
  customSeasonInputs.forEach(el => el.addEventListener("change", () => {
    customError.hidden = true;
    updateCustomSummary();
  }));
  customFormatInput?.addEventListener("change",updateCustomSummary);
  noEndTagsInput?.addEventListener("change",updateCustomSummary);
  updateCustomSummary();
  customStart.addEventListener("click", () => {
    const seasons = customSeasonInputs.filter(el => el.checked).map(el => Number(el.value));
    if (!seasons.length) {
      customError.hidden = false;
      return;
    }
    customSeasons = seasons;
    customLives = Math.min(10, Math.max(1, Number(customLivesInput.value) || 3));
    customFeatures = Object.fromEntries(modifierKeys.map(key => [
      key,key==="hideSolved" ? customModifiers.once.checked&&customModifiers.hideSolved.checked
        : customModifiers[key].checked
    ]));
    customFormat=customFormatInput?.value||"";
    customNoEndTags=!!noEndTagsInput?.checked;
    saveCustom();
    customStarted = true;
    resetGame();
  });
  let lives = 3, answered = 0, gameOver = false, currentRound = null;
  let solvedEpisodes=new Set();
  let pending = [], previousId = "", selected = null, highlighted = -1, visible = [];
  let currentFrame = 0, revealStage = 1, timelineSelection = -1, timelineOrder = [];
  let choices = [], dailyAnswers = [], dailyGuesses = [], dailyPlan = [], awaitingNext = false;
  let showUnmodifiedAnswer = false;
  let communityleHistory = [], communityleSolution = null;
  let epoch = 0;
  let focusInputAfterReplay = false;
  let timelineDragging = null, timelineRevealed = false, timelineRevealVersion = 0;
  let timelineMotionAnimations = [];
  let sessionId = null, remoteBusy = false, hasBooted = false;
  let accountHighScores=null,highScoreAccountVersion=0;
  let resolveSoloAccount;
  const soloAccountReady=new Promise(resolve=>{resolveSoloAccount=resolve;});
  let communityleHints = {}, communityleCompleted = false;
  const sessionStoreKey = () => "community-guesser-session-v2:" + boardKey();
  const cooldownSessionKey="community-guesser-cooldown-session-v1";
  const sharesCooldown=()=>challenge!=="daily"&&challenge!=="communityle";
  const showsHighScore=()=>challenge!=="daily"&&challenge!=="communityle"&&(challenge!=="custom"||customStarted);
  function gameSettings() {
    return {challenge,mode,lives:customLives,
      seasons:customSeasons.slice(),format:customFormat,features:{...customFeatures,noEndTags:customNoEndTags}};
  }
  async function requestGame(action, details={}) {
    const payload={action,session:sessionId,...details};
    const headers={"content-type":"application/json"};
    if(action==="start"||action==="highScore"||action==="guess"){
      await soloAccountReady;
      const accountVersion=highScoreAccountVersion;
      if(accountHighScores){
        const token=await window.COMMUNITY_ACCOUNT.playStatsToken();
        if(accountVersion!==highScoreAccountVersion)throw new Error("Your account changed. Please retry.");
        if(!token)throw new Error("Could not verify your account. Please retry.");
        headers.Authorization="Bearer "+token;
        if(action==="start"&&details.settings?.challenge==="one110"){
          try{one110CelebrationRequest??=sessionStorage.getItem(one110CelebrationKey);}catch(_){}
          one110CelebrationRequest??=crypto.randomUUID?.();
          try{if(one110CelebrationRequest)sessionStorage.setItem(one110CelebrationKey,one110CelebrationRequest);}catch(_){}
          payload.one110Celebration=one110CelebrationRequest;
        }
      }
    }
    const response=await fetch("/api/game",{
      method:"POST",headers,
      cache:"no-store",body:JSON.stringify(payload)
    });
    let value;
    try { value=await response.json(); }
    catch(_) { throw new Error("Secure game API not available. This site must be deployed on Cloudflare Pages with Functions enabled."); }
    if(!response.ok)throw Object.assign(new Error(value.error||"The game server is unavailable."),{restartGame:value.restartGame===true});
    return value;
  }
  async function playStatsToken(profileId){
    try{return await window.COMMUNITY_ACCOUNT?.playStatsToken(profileId);}
    catch(_){return null;}
  }
  function showServerFailure(error) {
    feedback.textContent=error?.message||"The game server is unavailable.";
    feedback.classList.add("is-wrong");
    input.disabled=true;button.disabled=true;
    timelineSubmit.disabled=true;fourChoices.querySelectorAll("button").forEach(b=>b.disabled=true);
    retryGame.hidden=!failedOperation;
  }
  retryGame.addEventListener("click",async()=>{
    if(!failedOperation||remoteBusy)return;
    const operation=failedOperation;
    const accountVersion=highScoreAccountVersion;
    failedOperation=null;
    retryGame.hidden=true;
    if(operation.kind==="round"&&operation.action==="next"&&sessionId){
      // A lost response may mean the server already advanced the round.
      // Ask for its state first; never advance twice.
      remoteBusy=true;
      try{
        const state=await requestGame("state");
        if(!state.awaitingNext){applyServerRound(state,accountVersion);return;}
      }catch(_){/* Retry the original operation below. */}
      finally{remoteBusy=false;}
    }
    if(operation.kind==="guess"){
      remoteBusy=true;
      try{
        const state=await requestGame("state");
        if(state.answered!==operation.answered||
          state.guesses?.length!==operation.guesses){
          applyServerRound(state,accountVersion);
          void refreshAccountHighScore();
          if(one110Victory.hidden)feedback.textContent="Connection restored. Your previous answer was saved.";
          return;
        }
      }catch(_){/* Retry if the state cannot be recovered. */}
      finally{remoteBusy=false;}
      answer(operation.value);
      return;
    }
    if(operation.kind==="round")loadServerRound(operation.action,operation.extra);
  });

  // Every mode uses a distinct website ranking. Daily puzzles are date-scoped.
  function boardKey() {
    if (challenge === "classic") return "classic:" + mode;
    if (challenge === "custom") return "custom:" + customLives + ":" + customSeasons.slice().sort((a,b)=>a-b).join("-") + ":" + customFeatureFlags();
    if (challenge === "daily") return "daily:" + dailyDate();
    if (challenge === "communityle") return "communityle:" + dailyDate();
    return "challenge:" + challenge;
  }
  function scoreDescription(points) {
    return challenge === "communityle" ? (points === 0 ? "Unsolved" : (7 - points) + " guesses") : points + " points";
  }
  const claimPromptKey=()=>sessionId
    ?"community-guesser-top3-offered-v1:"+sessionId
    :null;
  function closeBoardModal(){
    if(boardModal.hidden)return;
    boardModal.hidden=true;
    const previous=boardModalPreviousFocus;
    boardModalPreviousFocus=null;
    if(previous&&previous.isConnected&&!previous.disabled&&!previous.hidden)previous.focus();
  }
  function openBoardModal(){
    if(boardAlreadySubmitted||!boardMode||boardScore<1)return;
    if(boardMode==="challenge:one110"&&boardScore!==110)return;
    const one110=boardMode==="challenge:one110";
    boardModalEyebrow.textContent=one110?"THE 110 CLUB":"NEW HIGH SCORE";
    boardModalTitle.textContent=one110?"Perfect 110 / 110!":"You made the Top 3!";
    boardModalDescription.textContent=one110
      ?"You recognized every Community episode without losing a life. Add your name to the list of finishers!"
      :"Choose a nickname to appear on the website leaderboard.";
    boardModalPreviousFocus=document.activeElement;
    boardModalScore.textContent=one110?"110 / 110 episodes":scoreDescription(boardScore);
    boardModalError.textContent="";
    guestReceipt.hidden=true;
    boardForm.hidden=false;
    boardSubmit.textContent=one110?"Join the 110 Club":"Save score";
    boardModal.hidden=false;
    boardName.focus();
  }
  boardReopen.addEventListener("click",()=>claimRanking(true));
  one110Claim.addEventListener("click",()=>claimRanking(true));
  $("one110-replay").addEventListener("click",()=>resetGame(true));
  boardModalClose.addEventListener("click",closeBoardModal);
  boardModalLater.addEventListener("click",closeBoardModal);
  boardModalBackdrop.addEventListener("click",closeBoardModal);
  guestClaimButton.addEventListener("click",()=>{
    const code=guestClaimCode.value;
    closeBoardModal();
    window.COMMUNITY_ACCOUNT?.addGuestScore(code);
  });
  copyClaimCode.addEventListener("click",async()=>{
    const status=$("leaderboard-code-status");
    try {
      await navigator.clipboard.writeText(guestClaimCode.value);
      status.textContent="Code copied.";
    }catch(_){
      guestClaimCode.select();
      status.textContent="Copy the selected code to save it.";
    }
  });
  document.addEventListener("keydown",event=>{
    if(boardModal.hidden)return;
    if(event.key==="Escape"){event.preventDefault();closeBoardModal();return;}
    if(event.key!=="Tab")return;
    const controls=guestReceipt.hidden?[boardName,boardSubmit,boardModalLater]:[guestClaimButton,guestClaimCode,copyClaimCode];
    const items=[boardModalClose,...controls].filter(el=>!el.disabled);
    const i=items.indexOf(document.activeElement);
    if(event.shiftKey&&i<=0){event.preventDefault();items.at(-1).focus();}
    else if(!event.shiftKey&&i===items.length-1){event.preventDefault();items[0].focus();}
  });
  function offerBoardModal(){
    const key=claimPromptKey();
    let offered=false;
    if(key)try{offered=localStorage.getItem(key)==="yes";}catch(_){}
    if(offered)return;
    if(key)try{localStorage.setItem(key,"yes");}catch(_){}
    if(challenge==="communityle"&&!communityleResultModal.hidden)pendingAutoClaim=true;
    else openBoardModal();
  }
  function clearBoard() {
    ++boardRequest;
    board.hidden = true;
    closeBoardModal();
    boardForm.hidden = true;
    boardReopen.hidden = true;
    pendingAutoClaim = false;
    boardList.hidden = true;
    boardList.replaceChildren();
    boardStatus.textContent = "";
    boardName.value = "";
    boardSubmit.disabled = boardReopen.disabled = one110Claim.disabled = false;
    boardSaving = false;
    boardMode = "";
    boardScore = 0;
  }
  function rankingName(entry) {
    const name=document.createElement(entry.profileId?"a":"span");
    name.textContent=entry.name;
    if(entry.profileId){
      name.href="#/profile/"+encodeURIComponent(entry.profileSlug||entry.profileId);
      name.classList.add("ranking-profile-link");
    }
    return name;
  }
  function displayBoard(entries) {
    boardList.replaceChildren();
    entries.forEach((entry,index) => {
      const item = document.createElement("li");
      const identity = document.createElement("span");
      identity.className = "leaderboard-rank";
      const rank = document.createElement("strong");
      rank.textContent = "#" + (index + 1);
      identity.append(rank,rankingName(entry));
      const points = document.createElement("span");
      points.className = "leaderboard-points";
      points.textContent = scoreDescription(entry.score);
      item.appendChild(identity); item.appendChild(points);
      boardList.appendChild(item);
    });
    boardList.hidden = entries.length === 0;
  }
  async function checkBoard(finalScore) {
    clearBoard();
    if(challenge==="custom"||challenge==="noEndTags")return;
    const requestVersion = boardRequest;
    boardMode = boardKey();
    boardScore = finalScore;
    const context={requestVersion,mode:boardMode,session:sessionId,score:finalScore};
    board.hidden = false;
    boardStatus.textContent = "Checking the website Top 3…";
    try {
      const response = await fetch("/api/leaderboard?mode=" + encodeURIComponent(context.mode) + "&session=" + encodeURIComponent(context.session||""),{cache:"no-store"});
      if (!response.ok) throw new Error("Unavailable");
      const result = await response.json();
      if (!Array.isArray(result.entries)) throw new Error("Invalid response");
      const entries=result.entries;
      const qualifies=finalScore>=1&&(entries.length<3||finalScore>entries[2].score);
      if(requestVersion!==boardRequest){
        if(qualifies&&!result.submitted)claimRanking(false,undefined,context);
        return;
      }
      displayBoard(entries);
      if(boardAlreadySubmitted || result.submitted){
        boardAlreadySubmitted=true;
        boardStatus.textContent="Your result has already been submitted.";
        return;
      }
      sounds?.finish(qualifies, sessionId);
      if(qualifies){
        boardStatus.textContent="You made the website Top 3!";
        boardReopen.hidden=false;
        claimRanking();
      }else{
        boardStatus.textContent=finalScore<1
          ?"Score at least 1 point to enter the website Top 3."
          :"Your score did not reach the website Top 3.";
      }
    } catch (_) {
      if (requestVersion !== boardRequest) return;
      boardStatus.textContent = "Website Top 3 unavailable until the leaderboard database is connected. Your local high score remains saved.";
    }
  }
  async function saveRanking({requestVersion,mode,session,name,token}) {
    const isOne110=mode==="challenge:one110";
    const headers={"Content-Type":"application/json"};
    if(token)headers.Authorization="Bearer "+token;
    const claimCode=token?undefined:window.COMMUNITY_ACCOUNT?.guestScoreCode(session);
    const response=await fetch(isOne110?"/api/one110":"/api/leaderboard",{
      method:"POST",headers,body:JSON.stringify({mode,name,session,claimCode})
    });
    const result=await response.json();
    const claimAvailable=claimCode&&result.claimExpiresAt>Date.now();
    if(claimAvailable)window.COMMUNITY_ACCOUNT.rememberGuestScore(claimCode,result.claimExpiresAt);
    if(requestVersion!==boardRequest)return;
    if(!result.submitted&&(!response.ok||!result.accepted))
      throw new Error(result.error||"Could not submit your score. Please retry.");
    boardAlreadySubmitted=true;
    boardReopen.hidden=true;
    one110Claim.hidden=true;
    boardForm.hidden=true;
    if(claimAvailable&&!boardModal.hidden){
      boardModalTitle.textContent=isOne110?"110 Club entry saved":"Score saved";
      boardModalDescription.textContent="Add this result to your profile now or use the code on another device.";
      guestClaimCode.value=claimCode;
      $("leaderboard-code-status").textContent="";
      guestReceipt.hidden=false;
      guestClaimButton.focus();
    }else closeBoardModal();
    if(isOne110){
      one110VictoryStatus.textContent="You're in the 110 Club!";
      loadOne110Hall({reset:true});
    }else{
      boardStatus.textContent="You're in the website Top 3!";
      if(Array.isArray(result.entries))displayBoard(result.entries);
    }
  }
  async function claimRanking(manual=false, name, context={requestVersion:boardRequest,mode:boardMode,session:sessionId,score:boardScore}) {
    const isCurrent=()=>context.requestVersion===boardRequest;
    if(!context.mode||!context.session||context.score<1)return;
    const isOne110=context.mode==="challenge:one110";
    const status=isOne110?one110VictoryStatus:boardStatus;
    if(isCurrent()){
      if(boardSaving||boardAlreadySubmitted)return;
      boardSaving=true;
      boardSubmit.disabled=boardReopen.disabled=one110Claim.disabled=true;
    }
    try {
      if(!window.COMMUNITY_ACCOUNT&&document.readyState!=="complete")
        await new Promise(resolve=>window.addEventListener("load",resolve,{once:true}));
      const token=await window.COMMUNITY_ACCOUNT?.rankingToken?.();
      if(!token&&name===undefined){
        if(!isCurrent())return;
        if(manual)openBoardModal();
        else if(!isOne110)offerBoardModal();
        return;
      }
      if(isCurrent())
        (name===undefined?status:boardModalError).textContent="Saving your result…";
      await saveRanking({...context,name,token});
    }catch(error){
      if(isCurrent())
        (name===undefined?status:boardModalError).textContent=error.message||"Could not submit your score. Please retry.";
    }finally{
      if(isCurrent()){
        boardSaving=false;
        boardSubmit.disabled=boardReopen.disabled=one110Claim.disabled=false;
      }
    }
  }
  boardForm.addEventListener("submit", event => {
    event.preventDefault();
    if (boardForm.hidden || !boardMode) return;
    const name=boardName.value.normalize("NFC").trim().replace(/\s+/g," ");
    if(!/^[\p{L}\p{N} _.-]{1,20}$/u.test(name)){
      boardModalError.textContent="Use 1–20 letters, numbers, spaces, dots, underscores or hyphens.";
      return;
    }
    claimRanking(true,name);
  });

  function modeHighKey() {
    return "community-guesser-high-score-" +
      (challenge === "classic" ? mode :
       challenge === "custom" ? "custom-" + customLives + "-" + customSeasons.join("-") + "-" + customFeatureFlags() : challenge);
  }
  function loadHigh() {
    try {
      let saved = localStorage.getItem(modeHighKey());
      if (saved === null && challenge === "classic" && mode === "normal") {
        saved = localStorage.getItem(legacyHighScoreKey);
      }
      return Number.isFinite(Number(saved)) && Number(saved) > 0 ? Math.floor(Number(saved)) : 0;
    } catch (_) { return 0; }
  }
  function showAccountHighScore(value){
    high=Math.max(high,value);
    highEl.textContent=String(high);
  }
  function setHigh(data,accountVersion) {
    if(accountVersion!==highScoreAccountVersion)return;
    if(accountHighScores){
      if(Number.isInteger(data.accountScore))showAccountHighScore(data.accountScore);
      return;
    }
    if(accountHighScores===null||data.accountRun)return;
    if (score > high) {
      high = score;
      highEl.textContent = String(high);
      try { localStorage.setItem(modeHighKey(), String(high)); } catch (_) {}
    }
  }
  function resetHighScore(){
    high=accountHighScores===false?loadHigh():0;
    highEl.textContent=accountHighScores===false?String(high):"…";
  }
  async function refreshAccountHighScore(){
    if(!accountHighScores||!hasBooted||!showsHighScore())return;
    const version=epoch,accountVersion=highScoreAccountVersion;
    const current=()=>version===epoch&&accountVersion===highScoreAccountVersion;
    try{
      const {highScore}=await requestGame("highScore",{settings:gameSettings()});
      if(current()&&Number.isInteger(highScore))showAccountHighScore(highScore);
    }catch(_){
      if(current()&&highEl.textContent==="…")highEl.textContent="—";
    }
  }
  function updateSoloAccount(signedIn){
    if(accountHighScores===null)resolveSoloAccount();
    else highScoreAccountVersion++;
    accountHighScores=signedIn;
    resetHighScore();
    void refreshAccountHighScore();
  }
  document.addEventListener("community:solo-account",event=>updateSoloAccount(event.detail.signedIn));
  document.addEventListener("DOMContentLoaded",()=>{
    if(!window.COMMUNITY_ACCOUNT&&accountHighScores===null)updateSoloAccount(false);
  });
  document.addEventListener("community:ranking-claimed",refreshAccountHighScore);
  // Both daily challenges switch at 06:00 Europe/Berlin, regardless of
  // the player's device timezone and automatically across CET/CEST.
  const berlinClock = new Intl.DateTimeFormat("en-GB", {
    timeZone:"Europe/Berlin",year:"numeric",month:"2-digit",day:"2-digit",
    hour:"2-digit",hourCycle:"h23"
  });
  function dailyDate(now = new Date()) {
    const parts=Object.fromEntries(berlinClock.formatToParts(now)
      .filter(p=>p.type!=="literal").map(p=>[p.type,p.value]));
    const y=Number(parts.year),m=Number(parts.month),d=Number(parts.day);
    // Before 06:00 local time, yesterday's puzzle is still current.
    const date=new Date(Date.UTC(y,m-1,d-(Number(parts.hour)<6?1:0)));
    return date.toISOString().slice(0,10);
  }
  let loadedDailyDate = null;
  function refreshDailyAtBoundary() {
    if (challenge!=="daily" && challenge!=="communityle") return false;
    const today=dailyDate();
    if(loadedDailyDate===today)return false;
    resetGame();
    return true;
  }
  function dayKey() { return "community-guesser-daily-" + dailyDate(); }
  function communityleKey() { return "community-guesser-communityle-" + dailyDate(); }
  function randomShuffle(arr, random = Math.random) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
  function communityleDone() {
    return communityleCompleted;
  }
  // Wordle's two-pass matching: exact locations first, then only the
  // remaining unmatched numbers may count as a misplaced match.
  // Index 0 = season; index 1 = episode number.
  function communityleHint(id) {
    return communityleHints[id] || ["absent","absent"];
  }
  const communityleEmoji = state => state==="correct"?"🟩":
    state==="present"?"🟨":"⬛";
  function communityleHintDescription(state) {
    return state==="correct"?"correct position":
      state==="present"?"number in the other position":"number not found";
  }
  function renderCommunityle() {
    communityleDate.textContent = dailyDate();
    communityleAttempts.textContent = communityleHistory.length + " / 6 guesses";
    communityleGuesses.replaceChildren();
    for (let i = 0; i < 6; i++) {
      const row = document.createElement("div");
      row.className = "communityle-guess";
      const name = document.createElement("span");
      name.className = "guess-name";
      const hint = document.createElement("span");
      hint.className = "communityle-two-hints";
      hint.setAttribute("aria-label","Season then episode number");
      const id = communityleHistory[i];
      name.textContent = id && byId[id] ? (i + 1) + ". " + label(byId[id])
        : (i + 1) + ". —";
      if(id && byId[id]){
        const states=communityleHint(id);
        states.forEach((state,j)=>{
          const block=document.createElement("span");
          block.className="communityle-hint-block "+state;
          block.textContent=communityleEmoji(state);
          block.setAttribute("aria-label",
            (j===0?"Season":"Episode number")+": "+communityleHintDescription(state));
          block.title=(j===0?"Season":"Episode number")+": "+communityleHintDescription(state);
          hint.appendChild(block);
        });
      }else{
        row.classList.add("empty");
        for(let j=0;j<2;j++){
          const block=document.createElement("span");
          block.className="communityle-hint-block pending";
          block.textContent="—";
          hint.appendChild(block);
        }
      }
      row.appendChild(name);
      row.appendChild(hint);
      communityleGuesses.appendChild(row);
    }
  }
  function dailyShareUrl(){
    const base=window.location?.origin&&window.location?.pathname
      ? window.location.origin+window.location.pathname
      : "https://community-guesser.pages.dev/";
    return base+"#/daily";
  }
  function dailyShareText(){
    return window.COMMUNITY_DAILY_SHARE(loadedDailyDate||dailyDate(),dailyAnswers,dailyShareUrl());
  }
  function closeDailyResult(){
    if(dailyResultModal.hidden)return;
    dailyResultModal.hidden=true;
    if(dailyResultPreviousFocus?.isConnected&&!dailyResultPreviousFocus.disabled
      &&!dailyResultPreviousFocus.hidden)dailyResultPreviousFocus.focus();
    dailyResultPreviousFocus=null;
  }
  function openDailyResult(){
    if(challenge!=="daily"||!gameOver||dailyAnswers.length!==5)return;
    dailyResultScore.textContent=dailyAnswers.filter(Boolean).length+" / 5 correct";
    dailyResultDate.textContent="Daily Challenge · "+(loadedDailyDate||dailyDate());
    dailyResultRounds.replaceChildren();
    dailyAnswers.forEach((won,index)=>{
      const item=document.createElement("li");
      item.className=won?"won":"missed";
      const round=document.createElement("span");
      round.className="daily-round-number";
      round.textContent="Round "+(index+1);
      const status=document.createElement("span");
      status.className="daily-round-outcome";
      const symbol=document.createElement("span");
      symbol.textContent=won?"✅":"❌";
      symbol.setAttribute("aria-hidden","true");
      status.appendChild(symbol);
      status.appendChild(document.createTextNode(won?"Correct":"Missed"));
      item.appendChild(round);
      item.appendChild(status);
      item.setAttribute("aria-label","Round "+(index+1)+": "+(won?"correct":"missed"));
      dailyResultRounds.appendChild(item);
    });
    dailyResultStatus.textContent="";
    dailyResultPreviousFocus=document.activeElement;
    dailyResultModal.hidden=false;
    dailyResultClose.focus();
  }
  async function copyDailyResult(){
    const content=dailyShareText();
    try{
      if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(content);
      else{
        const field=document.createElement("textarea");
        field.value=content;field.setAttribute("readonly","");
        field.style.position="fixed";field.style.opacity="0";
        document.body.appendChild(field);
        try{
          field.select();
          if(!document.execCommand||!document.execCommand("copy"))
            throw new Error("Clipboard not available");
        }finally{field.remove();}
      }
      dailyResultStatus.textContent="Result copied! Paste it anywhere.";
    }catch(_){
      dailyResultStatus.textContent="Could not copy. Try Share result instead.";
    }
  }
  dailyShowResult.addEventListener("click",openDailyResult);
  dailyResultClose.addEventListener("click",closeDailyResult);
  dailyResultBackdrop.addEventListener("click",closeDailyResult);
  dailyResultCopy.addEventListener("click",copyDailyResult);
  dailyResultShare.addEventListener("click",async()=>{
    const content=dailyShareText();
    if(typeof navigator.share==="function"){
      try{
        await navigator.share({text:content});
        dailyResultStatus.textContent="";
        return;
      }catch(error){if(error?.name==="AbortError")return;}
    }
    await copyDailyResult();
  });
  document.addEventListener("keydown",event=>{
    if(dailyResultModal.hidden)return;
    if(event.key==="Escape"){event.preventDefault();closeDailyResult();return;}
    if(event.key==="Tab"){
      const items=[dailyResultClose,dailyResultShare,dailyResultCopy];
      const position=items.indexOf(document.activeElement);
      if(event.shiftKey&&position<=0){event.preventDefault();items.at(-1).focus();}
      else if(!event.shiftKey&&position===items.length-1){event.preventDefault();items[0].focus();}
    }
  });
  function communityleShareUrl() {
    // Use the exact hosted base path (Cloudflare Pages or a custom domain).
    // The existing #/communityle route works after a normal page reload.
    const base = window.location?.origin && window.location?.pathname
      ? window.location.origin + window.location.pathname
      : "https://www.glalbacho.de/community-guesser/";
    return base + "#/communityle";
  }
  function communityleResultRows() {
    if (!communityleSolution) return [];
    return communityleHistory.map(id=>communityleHint(id)
      .map(communityleEmoji).join(""));
  }
  function communityleShareText() {
    const won=communityleHistory.includes(communityleSolution.id);
    const count=won?communityleHistory.indexOf(communityleSolution.id)+1:"X";
    return "Communityle " + dailyDate() + " " + count + "/6"
      + "\n\n" + communityleResultRows().join("\n")
      + "\n\nPlay today's Communityle:\n" + communityleShareUrl();
  }
  function closeCommunityleResult() {
    if (communityleResultModal.hidden) return;
    communityleResultModal.hidden=true;
    if(pendingAutoClaim){pendingAutoClaim=false;openBoardModal();}
    if(communityleResultPreviousFocus && typeof communityleResultPreviousFocus.focus==="function" &&
       !communityleResultPreviousFocus.disabled && !communityleResultPreviousFocus.hidden)
      communityleResultPreviousFocus.focus();
    communityleResultPreviousFocus=null;
  }
  function openCommunityleResult() {
    if(challenge!=="communityle" || !communityleSolution || !communityleDone())return;
    const won=communityleHistory.includes(communityleSolution.id);
    communityleResultTitle.textContent=won?"Episode guessed!":"Not quite this time";
    communityleResultDescription.textContent=won
      ?"You solved today's episode. Share your spoiler-free result!"
      :"All six guesses used. Share your result and challenge your friends.";
    communityleResultScore.textContent="Communityle · "+dailyDate()+" · "+
      (won?communityleHistory.indexOf(communityleSolution.id)+1:"X")+"/6";
    communityleResultGrid.replaceChildren();
    communityleResultRows().forEach((line,i)=>{
      const row=document.createElement("div");
      row.textContent=line;
      const states=communityleHint(communityleHistory[i]);
      row.setAttribute("aria-label","Guess "+(i+1)+": season "+
        communityleHintDescription(states[0])+", episode number "+
        communityleHintDescription(states[1]));
      communityleResultGrid.appendChild(row);
    });
    communityleResultStatus.textContent="";
    communityleResultPreviousFocus=document.activeElement;
    communityleResultModal.hidden=false;
    communityleResultClose.focus();
  }
  async function copyCommunityleResult() {
    const text=communityleShareText();
    try{
      if(navigator.clipboard?.writeText){
        await navigator.clipboard.writeText(text);
      }else{
        // Copy fallback for browsers without the Clipboard API.
        const field=document.createElement("textarea");
        field.value=text;
        field.setAttribute("readonly","");
        field.style.position="fixed";
        field.style.opacity="0";
        document.body.appendChild(field);
        field.select();
        if(!document.execCommand || !document.execCommand("copy"))
          throw new Error("Clipboard copy not supported");
        field.remove();
      }
      communityleResultStatus.textContent="Result copied! Paste it anywhere.";
    }catch(_){
      communityleResultStatus.textContent="Copy unavailable here. Try Share result instead.";
    }
  }
  communityleResultClose.addEventListener("click",closeCommunityleResult);
  communityleResultBackdrop.addEventListener("click",closeCommunityleResult);
  communityleShowResult.addEventListener("click",openCommunityleResult);
  communityleCopy.addEventListener("click",copyCommunityleResult);
  communityleShare.addEventListener("click",async()=>{
    const text=communityleShareText();
    if(typeof navigator.share==="function"){
      try {
        await navigator.share({text});
        communityleResultStatus.textContent="";
        return;
      }catch(error){
        if(error && error.name==="AbortError")return;
      }
    }
    await copyCommunityleResult();
  });
  document.addEventListener("keydown",event=>{
    if(communityleResultModal.hidden)return;
    if(event.key==="Escape"){
      event.preventDefault();closeCommunityleResult();return;
    }
    if(event.key==="Tab"){
      const items=[communityleResultClose,communityleShare,communityleCopy];
      const idx=items.indexOf(document.activeElement);
      if(event.shiftKey && idx<=0){event.preventDefault();items.at(-1).focus();}
      else if(!event.shiftKey && idx===items.length-1){event.preventDefault();items[0].focus();}
    }
  });
  function finishCommunityle() {
    const won = communityleHistory.includes(communityleSolution.id);
    gameOver = true;
    input.disabled = true;
    button.disabled = true;
    closeSuggestions();
    // Once solved (or out of guesses), reveal the full unaltered screenshot.
    displayFrame();
    feedback.textContent = won
      ? "Communityle solved in " + communityleHistory.length + " / 6 guesses!"
      : "No guesses left. The episode was " + label(byId[communityleSolution.id]) + ".";
    renderCommunityle();
    clearAnswerReveal();
    communityleShowResult.hidden=false;
    openCommunityleResult();
  }
  function numbersOnly() {
    return (challenge === "classic" && (mode === "hard" || mode === "impossible")) ||
      customHas("numbers");
  }

  function displayLabel(ep) {
    return numbersOnly() ? ep.id : label(ep);
  }

  function candidateEpisodes() {
    if (challenge === "custom") return episodes.filter(ep =>
      customSeasons.includes(seasonNumber(ep)) &&
      (!customHas("endTags") || ep.id!=="S01E01") &&
      (!hideSolvedEnabled() || !solvedEpisodes.has(ep.id)));
    return episodes;
  }

  function search(value, forSubmission = false) {
    const available = candidateEpisodes();
    const query = value.trim();
    // Empty and lone separator characters are intermediate inputs, not failed searches.
    if (!query || /^[sxe]$/i.test(query)) return forSubmission && numbersOnly() ? [] : available;

    // E1 / x1 means *episode 1*, not episodes 10–19.
    const byEpisode = query.match(/^[ex]\s*(\d*)$/i);
    if (byEpisode) {
      const n = byEpisode[1];
      if (!n) return available;
      if (/^0+$/.test(n)) return available.filter(ep => episodeNumber(ep) < 10);
      return available.filter(ep => episodeNumber(ep) === Number(n) && Number(n) > 0);
    }

    // S1, S01, S1E, S1E3, S01 E 03, S1 x 03.
    const prefixed = query.match(/^s\s*(\d+)(?:\s*[ex]\s*(\d*))?$/i);
    if (prefixed) {
      const sn = prefixed[1], en = prefixed[2];
      if (!sn || Number(sn) === 0) return available;
      return filterNumbers(Number(sn), en);
    }

    // 1x3 / 01 x 03; a separator without an episode shows the entire season.
    const withX = query.match(/^(\d+)\s*x\s*(\d*)$/i);
    if (withX) return filterNumbers(Number(withX[1]), withX[2]);

    // 1 3 / 01   03, with arbitrary whitespace.
    const withSpace = query.match(/^(\d+)\s+(\d+)$/);
    if (withSpace) return filterNumbers(Number(withSpace[1]), withSpace[2]);

    // A bare number is a season, making 1 -> 1x -> 1x3 continuous.
    const bareSeason = query.match(/^(\d+)$/);
    if (bareSeason) {
      const n = Number(bareSeason[1]);
      return n === 0
        ? available
        : available.filter(ep => seasonNumber(ep) === n);
    }

    if (numbersOnly()) return forSubmission ? [] : available;

    const normalized = normalize(query);
    return available.filter(ep => normalize(label(ep)).includes(normalized));
  }

  function filterNumbers(season, episodeText) {
    return candidateEpisodes().filter(ep => {
      if (seasonNumber(ep) !== season) return false;
      if (episodeText === undefined || episodeText === "") return true;
      // While entering 03, show E01–E09 after typing only the first zero.
      if (/^0+$/.test(episodeText)) return episodeNumber(ep) < 10;
      return Number(episodeText) > 0 && episodeNumber(ep) === Number(episodeText);
    });
  }

  function closeSuggestions() {
    suggestions.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    highlighted = -1;
  }

  function renderSuggestions() {
    if (gameOver) return;
    visible = search(input.value);
    highlighted = -1;
    suggestions.replaceChildren();
    if (!visible.length) { closeSuggestions(); return; }
    visible.forEach((ep, i) => {
      const option = document.createElement("button");
      option.type = "button";
      option.className = "suggestion";
      option.id = "episode-option-" + i;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", "false");
      option.textContent = displayLabel(ep);
      option.addEventListener("mousedown", event => event.preventDefault());
      option.addEventListener("click", () => choose(ep));
      suggestions.appendChild(option);
    });
    suggestions.hidden = false;
    input.setAttribute("aria-expanded", "true");
    suggestions.scrollTop = 0;
  }

  function highlight(index) {
    if (!visible.length) return;
    highlighted = Math.max(0, Math.min(index, visible.length - 1));
    for (let i = 0; i < suggestions.children.length; i++) {
      const item = suggestions.children[i];
      const active = i === highlighted;
      item.classList.toggle("active", active);
      item.setAttribute("aria-selected", String(active));
    }
    const item = suggestions.children[highlighted];
    input.setAttribute("aria-activedescendant", item.id);
    item.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function choose(ep) {
    selected = ep;
    input.value = displayLabel(ep);
    closeSuggestions();
    feedback.textContent = "";
    input.focus();
  }


  const mainChallengeList=$("challenge-main-list");
  const challengeSubmenus = {
    daily:{title:"Daily Challenges",intro:"Choose a daily challenge.",modes:["daily","communityle"]},
    endtag:{title:"End Tag Related Games",intro:"Choose an end tag game.",modes:["endTags","noEndTags","endTagPairs"]},
    timeline:{title:"Timeline Games",intro:"Choose a timeline challenge.",modes:["timeline","episodeTimeline","episodeGroups"]}
  };
  let activeChallengeSubmenu=null;
  for(const [name,group] of Object.entries(challengeSubmenus)){
    group.list=$(name+"-menu-list");
    group.open=$("open-"+name+"-menu");
    group.back=$(name+"-menu-back");
    group.open?.addEventListener("click",()=>showChallengeSubmenu(name));
    group.back?.addEventListener("click",()=>showChallengeSubmenu(null));
  }
  function showChallengeSubmenu(name,focus=true){
    const previous=challengeSubmenus[activeChallengeSubmenu];
    const selected=challengeSubmenus[name];
    activeChallengeSubmenu=selected?name:null;
    mainChallengeList.hidden=!!selected;
    for(const [key,group] of Object.entries(challengeSubmenus)){
      group.list.hidden=key!==activeChallengeSubmenu;
      group.open.setAttribute("aria-expanded",String(key===activeChallengeSubmenu));
    }
    menu.classList.toggle("challenge-submenu",!!selected);
    $("challenge-menu-title").textContent=selected?.title||"Challenges";
    $("challenge-menu-intro").textContent=selected?.intro||"Choose how you want to play.";
    if(focus)(selected?.back||previous?.open)?.focus();
    if(typeof menu.scrollTo==="function")menu.scrollTo(0,0);
  }
  function openMenu(open) {
    if(open)showChallengeSubmenu(null,false);
    menu.classList.toggle("open", open);
    menu.setAttribute("aria-hidden", String(!open));
    menuToggle.setAttribute("aria-expanded", String(open));
    menuBackdrop.hidden = !open;
    if (open) menuClose.focus();
    else menuToggle.focus();
  }
  menuToggle.addEventListener("click", () => openMenu(true));
  menuClose.addEventListener("click", () => openMenu(false));
  menuBackdrop.addEventListener("click", () => openMenu(false));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && menu.classList.contains("open")) {
      if(activeChallengeSubmenu)showChallengeSubmenu(null);
      else openMenu(false);
    }
  });

  // The reveal uses fresh, unmodified source URLs, never the filtered
  // image/canvas from the currently running game.
  function clearAnswerReveal() {
    answerReveal.hidden = true;
    answerReveal.className = "answer-reveal";
    answerRevealTitle.textContent = "";
    answerRevealDetail.textContent = "";
    answerRevealItems.replaceChildren();
  }
  function addAnswerReveal(id, imageUrl, status, subtitle, kind) {
    if (!byId[id]) return;
    const card = document.createElement("article");
    card.className = "answer-reveal-item";
    if (kind) card.classList.add(kind);
    const img = document.createElement("img");
    img.className = "answer-reveal-image";
    img.src = imageUrl || "";
    img.alt = "Original screenshot from " + label(byId[id]);
    img.loading = "lazy";
    const meta = document.createElement("div");
    meta.className = "answer-reveal-meta";
    const textWrap = document.createElement("div");
    const title = document.createElement("div");
    title.className = "answer-reveal-label";
    title.textContent = label(byId[id]);
    textWrap.appendChild(title);
    if (subtitle) {
      const secondary = document.createElement("div");
      secondary.className = "answer-reveal-subtitle";
      secondary.textContent = subtitle;
      textWrap.appendChild(secondary);
    }
    const tag = document.createElement("span");
    tag.className = "answer-reveal-status";
    tag.textContent = status || "";
    meta.appendChild(textWrap);
    meta.appendChild(tag);
    card.appendChild(img);
    card.appendChild(meta);
    answerRevealItems.appendChild(card);
  }
  function showAnswerRevealForRound(won) {
    clearAnswerReveal();
    if (!currentRound) return;
    answerReveal.hidden = false;
    if (challenge === "timeline" && currentRound.timeline) {
      answerReveal.classList.add("timeline");
      answerRevealTitle.textContent = "Correct chronological order";
      answerRevealDetail.textContent = "These episodes aired in this order.";
      const ordered = currentRound.timeline.slice().sort((a,b) =>
        episodes.findIndex(ep => ep.id === a) - episodes.findIndex(ep => ep.id === b));
      ordered.forEach((id,i) => addAnswerReveal(id, currentRound["timelineImage-" + id],
        "POSITION " + (i+1), "Episode " + (i+1) + " in the sequence", won ? "correct" : ""));
      return;
    }
    if (!byId[currentRound.id]) { answerReveal.hidden = true; return; }
    answerRevealTitle.textContent = won ? "Correct!" : "The correct episode was…";
    answerRevealDetail.textContent = won
      ? "Here is the original screenshot without any effects."
      : "Here's the answer, revealed with the original, unfiltered picture.";
    const first = currentRound.frames && currentRound.frames[0];
    addAnswerReveal(currentRound.id, first && first.img.src, won ? "CORRECT" : "REVEALED", "", won ? "correct" : "wrong");
  }
  function showDailyAnswerReveal() {
    clearAnswerReveal();
    answerReveal.hidden = false;
    answerReveal.classList.add("daily");
    answerRevealTitle.textContent = "Your five daily answers";
    answerRevealDetail.textContent = "All five original screenshots and their correct episodes, including the last one.";
    dailyPlan.forEach((step,i) => {
      const answeredRight = dailyAnswers[i] === true;
      const guess = dailyGuesses[i];
      const subtitle = answeredRight ? "Your answer was correct"
        : guess && byId[guess] ? "You guessed: " + label(byId[guess])
        : "Your guess was not saved in the previous version";
      addAnswerReveal(step.id, step.url, answeredRight ? "CORRECT" : "MISSED",
        subtitle, answeredRight ? "correct" : "wrong");
    });
  }
  function showCommunityleAnswerReveal(won) {
    clearAnswerReveal();
    if (!communityleSolution) return;
    answerReveal.hidden = false;
    answerRevealTitle.textContent = won ? "Communityle solved!" : "Communityle answer revealed";
    answerRevealDetail.textContent = won ? "You solved today's episode."
      : "You used all six guesses. This was the correct episode.";
    addAnswerReveal(communityleSolution.id, communityleSolution.url,
      won ? "SOLVED" : "REVEALED", "Original screenshot, without distortion",
      won ? "correct" : "wrong");
  }

  function appendOne110Finishers(list,entries){
    for(const entry of entries){
      const item=document.createElement("li");
      const name=rankingName(entry);
      name.classList.add("one110-hall-member");
      const date=document.createElement("span");
      date.className="one110-hall-date";
      const completed=new Date(entry.created_at);
      date.textContent=Number.isFinite(completed.getTime())
        ?completed.toLocaleDateString(undefined,{year:"numeric",month:"short",day:"numeric"})
        :"Completed";
      item.append(name,date);
      list.appendChild(item);
    }
  }
  function one110FinisherCount(total){
    return total+" player"+(total===1?" has":"s have")+" completed all 110 episodes.";
  }
  // One Life, 110 has an unranked completion hall. Load entries in pages,
  // so every verified finisher can join without growing one huge response.
  async function loadOne110Hall({reset=false,register=false}={}){
    if(challenge!=="one110")return;
    const claim=register?{requestVersion:boardRequest,mode:boardMode,session:sessionId,score:boardScore}:null;
    const version=++one110FetchVersion;
    if(reset){
      one110Cursor=null;
      one110HallList.replaceChildren();
      one110HallStatus.textContent="Loading the 110 Club…";
    }
    one110HallMore.disabled=true;
    const before=one110Cursor;
    const params=new URLSearchParams();
    if(before)params.set("before",String(before));
    if(sessionId)params.set("session",sessionId);
    try{
      const response=await fetch("/api/one110?"+params.toString(),{cache:"no-store"});
      if(!response.ok)throw new Error("The 110 Club is temporarily unavailable.");
      const data=await response.json();
      if(version!==one110FetchVersion||challenge!=="one110"){
        if(claim&&data.eligible&&!data.submitted)claimRanking(false,undefined,claim);
        return;
      }
      if(!Array.isArray(data.entries))throw new Error("Invalid completion list.");
      appendOne110Finishers(one110HallList,data.entries);
      one110Cursor=data.nextCursor||null;
      one110HallMore.hidden=!one110Cursor;
      one110HallMore.disabled=false;
      const total=Number(data.total)||0;
      one110HallStatus.textContent=total===0
        ?"No perfect runs registered yet. Be the first!"
        :one110FinisherCount(total);
      if(data.submitted){
        boardAlreadySubmitted=true;
        one110Claim.hidden=true;
        one110VictoryStatus.textContent="You're in the 110 Club!";
      }else if(claim&&data.eligible){
        claimRanking(false,undefined,claim);
      }
    }catch(error){
      if(version!==one110FetchVersion||challenge!=="one110")return;
      one110HallStatus.textContent=error.message||"The 110 Club is temporarily unavailable.";
      one110HallMore.disabled=false;
    }
  }
  one110HallMore.addEventListener("click",()=>loadOne110Hall());

  const highscoreGroups=[
    ["Classic Games",["classic:easy","classic:normal","classic:hard","classic:impossible"]],
    ["Game Variants",["challenge:progressive","challenge:four","challenge:endTags"]],
    ["Timeline & Matching Games",["challenge:timeline","challenge:episodeTimeline","challenge:episodeGroups","challenge:endTagPairs"]]
  ];
  function rankedModeName(key){
    const [type,mode=""]=key.split(":");
    return type==="classic"&&mode?mode[0].toUpperCase()+mode.slice(1)+" Mode":challengeNames[mode];
  }
  function createHighscoreCard(key,entries){
    const title=document.createElement("h4");
    title.textContent=rankedModeName(key);
    const card=document.createElement("article");
    card.className="highscores-card";
    const caption=document.createElement("p");
    caption.className="highscores-card-sub";
    caption.textContent="Website Top 3";
    card.append(title,caption);
    if(!entries.length){
      const empty=document.createElement("p");
      empty.className="hs-empty";
      empty.textContent="No records yet";
      const link=document.createElement("a");
      link.className="highscores-play";
      link.href="#/"+key.replace("classic:","classic/").replace("challenge:","");
      link.textContent="Play "+title.textContent;
      card.append(empty,link);
      return card;
    }
    const list=document.createElement("ol");
    entries.slice(0,3).forEach((entry,i)=>{
      const li=document.createElement("li");
      const name=document.createElement("span");
      name.className="hs-name";
      name.append("#"+(i+1)+"  ",rankingName(entry));
      const points=document.createElement("span");
      points.className="hs-points";
      points.textContent=entry.score+" pts";
      li.append(name,points);
      list.appendChild(li);
    });
    card.appendChild(list);
    return card;
  }
  function showHighscoreGroups(boards){
    for(const [heading,modes] of highscoreGroups){
      const group=document.createElement("section");
      group.className="highscores-group";
      const title=document.createElement("h3");
      title.textContent=heading;
      const grid=document.createElement("div");
      grid.className="highscores-grid";
      for(const mode of modes)grid.appendChild(createHighscoreCard(mode,boards.get(mode)||[]));
      group.append(title,grid);
      highscoresGroups.appendChild(group);
    }
  }
  const isCurrentHighscoresRequest=version=>version===highscoresFetchVersion&&highscoresOpenState;
  const speedRatingLabel=(rating,provisional=false)=>Math.round(rating).toLocaleString()+(provisional?"?":"");
  function profileName(player){
    return rankingName({name:player.nickname,profileId:player.profileId,profileSlug:player.profileSlug});
  }
  async function loadFeaturedOne110(requestVersion){
    featuredOne110Status.textContent="Loading the 110 Club…";
    featuredOne110Finishers.hidden=true;
    featuredOne110Finishers.replaceChildren();
    try{
      const response=await fetch("/api/one110",{cache:"no-store"});
      if(!response.ok)throw new Error("Unavailable");
      const data=await response.json();
      if(!isCurrentHighscoresRequest(requestVersion))return;
      if(!Number.isSafeInteger(data.total)||data.total<0||!Array.isArray(data.entries))throw new Error("Invalid completion list");
      featuredOne110Status.textContent=data.total===0
        ?"No perfect runs yet. Be the first to finish all 110!"
        :one110FinisherCount(data.total);
      appendOne110Finishers(featuredOne110Finishers,data.entries.slice(0,3));
      featuredOne110Finishers.hidden=!data.entries.length;
    }catch(_){
      if(isCurrentHighscoresRequest(requestVersion))
        featuredOne110Status.textContent="The 110 Club is temporarily unavailable.";
    }
  }
  async function loadAllHighscores() {
    const requestVersion=++highscoresFetchVersion;
    loadFeaturedOne110(requestVersion);
    highscoresStatus.textContent="Loading website rankings…";
    highscoresGroups.replaceChildren();
    try{
      const response=await fetch("/api/leaderboard?catalog=1",{cache:"no-store"});
      if(!response.ok)throw new Error("Not configured");
      const data=await response.json();
      if(!isCurrentHighscoresRequest(requestVersion))return;
      if(!Array.isArray(data.boards))throw new Error("Bad response");
      showHighscoreGroups(new Map(data.boards.map(entry=>[entry.mode,entry.entries])));
      highscoresStatus.textContent="";
    }catch(_){
      if(!isCurrentHighscoresRequest(requestVersion))return;
      highscoresGroups.replaceChildren();
      highscoresStatus.textContent="Website rankings are temporarily unavailable.";
    }
  }
  function showProfileEpisode(kind,id){
    const episode=byId[id];
    $("public-profile-"+kind).hidden=!episode;
    if(episode){
      $("public-profile-"+kind+"-id").textContent=episode.id;
      $("public-profile-"+kind+"-title").textContent=episode.title;
    }
    return Boolean(episode);
  }
  function profileInitials(nickname){
    return nickname.trim().split(/\s+/).slice(0,2)
      .map(word=>Array.from(word)[0]).join("").toLocaleUpperCase();
  }
  function drawSpeedHistory(history,games){
    const canvas=$("profile-speed-chart"),context=canvas.getContext("2d");
    if(!context||!history.length)return;
    if(canvas.clientWidth)canvas.width=canvas.clientWidth;
    const ratings=[history[0].before,...history.map(entry=>entry.rating)];
    const lower=Math.floor((Math.min(...ratings)-10)/25)*25;
    const upper=Math.ceil((Math.max(...ratings)+10)/25)*25;
    const left=64,right=canvas.width-16,top=16,bottom=canvas.height-25;
    const x=index=>left+(right-left)*index/(ratings.length-1);
    const y=rating=>bottom-(bottom-top)*(rating-lower)/(upper-lower);
    context.clearRect(0,0,canvas.width,canvas.height);
    context.font="15px system-ui";
    context.fillStyle="#c8d3e4";
    context.strokeStyle="#45566b";
    for(const level of [upper,(upper+lower)/2,lower]){
      context.beginPath();context.moveTo(left,y(level));context.lineTo(right,y(level));context.stroke();
      context.fillText(Math.round(level).toLocaleString(),9,y(level)+5);
    }
    context.fillText(games>history.length?"Last "+history.length+" matches":"First match",left,canvas.height-5);
    context.textAlign="right";
    context.fillText("Latest",right,canvas.height-5);
    context.textAlign="left";
    context.beginPath();
    context.strokeStyle="#afdccb";
    context.lineWidth=3;
    context.moveTo(x(0),y(ratings[0]));
    ratings.slice(1).forEach((rating,index)=>context.lineTo(x(index+1),y(rating)));
    context.stroke();context.lineWidth=1;
    context.beginPath();context.arc(right,y(ratings.at(-1)),4,0,2*Math.PI);
    context.fillStyle="#afdccb";context.fill();
    canvas.setAttribute("aria-label","Speed rating over "+history.length+" matches, from "+
      speedRatingLabel(ratings[0])+" to "+speedRatingLabel(ratings.at(-1)));
  }
  function showSpeedProfile(speed,owner){
    const section=$("public-profile-speed"),note=$("public-profile-speed-note");
    section.hidden=!speed&&!owner;
    if(section.hidden)return;
    section.querySelector(".profile-speed-stats").hidden=!speed;
    section.querySelector(".profile-speed-history").hidden=!speed;
    section.querySelector("h4").hidden=!speed;
    const list=$("profile-speed-matches");
    list.replaceChildren();
    note.textContent=speed?(speed.provisional?"Provisional for the first 10 ranked matches.":"")
      :"Complete a Ranked Speed match to get your first rating.";
    note.hidden=!note.textContent;
    if(!speed)return;
    for(const key of ["peak","games","wins","draws","losses"])
      $("profile-speed-"+key).textContent=Math.round(speed[key]).toLocaleString();
    $("profile-speed-rating").textContent=speedRatingLabel(speed.rating,speed.provisional);
    $("profile-speed-win-rate").textContent=Math.round(100*speed.wins/speed.games)+"%";
    drawSpeedHistory(speed.history,speed.games);
    for(const match of speed.matches){
      const row=document.createElement("li"),details=document.createElement("div"),opponents=document.createElement("div");
      const placement=document.createElement("strong"),change=document.createElement("strong"),date=document.createElement("time");
      const tied=match.opponents.some(opponent=>opponent.place===match.place);
      const delta=Math.round(match.rating)-Math.round(match.before);
      const duel=match.players===2&&match.opponents.length===1;
      const outcome=duel?(tied?"Draw":match.place===1?"Win":"Loss"):(tied?"Tied ":"")+match.place+" of "+match.players;
      placement.textContent=outcome+(duel&&match.opponents[0]?" · "+match.score+"–"+match.opponents[0].score:" · "+match.score+" pts")+
        (match.forfeited?" · Forfeit":"");
      change.textContent=(delta>0?"+":"")+delta+" Elo";
      change.className=delta>0?"speed-rating-gain":delta<0?"speed-rating-loss":"";
      const at=new Date(match.at);
      date.dateTime=at.toISOString();date.textContent=at.toLocaleDateString(undefined,{dateStyle:"medium"});
      opponents.append(duel?"vs. ":"With ");
      match.opponents.forEach((opponent,index)=>{
        if(index)opponents.append(", ");
        opponents.append(profileName(opponent));
      });
      const hiddenOpponents=match.players-1-match.opponents.length;
      if(hiddenOpponents>0)opponents.append((match.opponents.length?", ":"")+
        (hiddenOpponents===1?"Unavailable player":hiddenOpponents+" unavailable players"));
      details.append(placement,opponents,date);
      row.append(details,change);list.appendChild(row);
    }
  }
  function showPublicProfile(data){
    profileTitle.textContent=data.nickname;
    $("public-profile-avatar").textContent=profileInitials(data.nickname);
    profileOne110.hidden=!data.one110;
    profileView.classList.toggle("profile-110-club",!profileOne110.hidden);
    $("public-profile-halfway").hidden=!data.badges?.halfwayThrough;
    $("public-profile-streets-ahead").hidden=!data.badges?.streetsAhead;
    $("public-profile-streets-behind").hidden=!data.badges?.streetsBehind;
    $("public-profile-seize-the-day").hidden=!data.badges?.seizeTheDay;
    $("public-profile-communityle-streak").hidden=!data.badges?.communityleStreak;
    for(const badge of profileView.querySelectorAll("[data-profile-badge]"))
      badge.hidden=!data.badges?.[badge.dataset.profileBadge];
    $("profile-speed-challenge").hidden=data.owner;

    const {stats}=data;
    const hasFavorite=showProfileEpisode("favorite",data.favoriteEpisode);
    const hasLeastFavorite=showProfileEpisode("least-favorite",data.leastFavoriteEpisode);
    const hasNemesis=showProfileEpisode("nemesis",stats?.nemesis?.episode);
    const hasFavoriteCharacter=Boolean(data.favoriteCharacter);
    $("public-profile-character").hidden=!hasFavoriteCharacter;
    $("public-profile-character-name").textContent=data.favoriteCharacter||"";
    $("public-profile-episodes").hidden=!hasFavorite&&!hasLeastFavorite&&!hasFavoriteCharacter&&!hasNemesis;
    if(hasNemesis){
      const {missed,attempts}=stats.nemesis;
      $("public-profile-nemesis-misses").textContent=`Missed ${missed.toLocaleString()} of ${attempts.toLocaleString()} times`;
    }
    $("public-profile-stats").hidden=!stats;
    $("public-profile-stats-link").href="#/profile/"+encodeURIComponent(data.profileSlug||data.profileId)+"/stats";
    $("public-profile-stats-values").hidden=!stats?.attempts;
    $("public-profile-stats-note").textContent=!stats?.attempts
      ? "Play Classic on Normal or above, One Life, 110, Only End Tag or No End Tag to build these stats."
      : data.owner&&!data.shareStats ? "Only you can see these stats." : "";
    if(stats?.attempts){
      $("public-profile-attempts").textContent=stats.attempts.toLocaleString();
      $("public-profile-correct").textContent=stats.correct.toLocaleString();
      $("public-profile-accuracy").textContent=Math.round(100*stats.correct/stats.attempts)+"%";
    }

    showProfileScores(profileScores,data.scores);
    profileRecords.hidden=!profileScores.children.length;
    const personalScores=$("public-profile-personal-scores");
    showProfileScores(personalScores,data.claimedScores||[]);
    $("public-profile-personal").hidden=!personalScores.children.length;
    $("public-profile-content").hidden=false;
    showSpeedProfile(data.speed,data.owner);
  }
  function showProfileScores(list,rows){
    list.replaceChildren();
    for(const row of rows){
      const label=rankedModeName(row.mode);
      if(!label)continue;
      const item=document.createElement("li"),name=document.createElement("span"),points=document.createElement("strong");
      name.textContent=row.mode.startsWith("classic:")?"Classic · "+label:label;
      points.textContent=row.score+" pts";
      item.append(name,points);
      list.appendChild(item);
    }
  }
  function showProfileModeRows(id,rows){
    const body=$(id);
    body.replaceChildren();
    for(const {label,attempts,correct,inSummary} of rows){
      const row=document.createElement("tr"),name=document.createElement("th");
      name.scope="row";
      name.textContent=inSummary?label+" ★":label;
      row.append(name);
      const accuracy=correct!==null&&attempts?Math.round(100*correct/attempts)+"%":"—";
      for(const value of [attempts.toLocaleString(),correct?.toLocaleString()??"—",accuracy]){
        const cell=document.createElement("td");
        cell.textContent=value;
        row.append(cell);
      }
      body.append(row);
    }
  }
  function showProfileModeStats({solo,multiplayer,legacy}){
    showProfileModeRows("profile-stats-solo-rows",solo);
    showProfileModeRows("profile-stats-multiplayer-rows",multiplayer);
    const legacyNote=$("profile-stats-legacy");
    legacyNote.hidden=!legacy.attempts;
    legacyNote.textContent=legacy.attempts
      ? `${legacy.attempts.toLocaleString()} earlier solo guesses · ${legacy.correct.toLocaleString()} correct. These guesses were recorded without a mode.`
      : "";
  }
  const episodeSummaryModes={
    standard:["solo:classic:normal","solo:classic:hard","solo:one110"],
    "end-tag":["solo:endTags"],
    "no-end-tag":["solo:noEndTags"]
  };
  function renderProfileEpisodeStats(){
    const episode=profileEpisodeSelect.value;
    $("profile-episode-stats-results").hidden=!episode;
    if(!episode)return;
    const rows=profileEpisodeStats[episode]??[];
    for(const [group,modes] of Object.entries(episodeSummaryModes)){
      let attempts=0,correct=0;
      for(const row of rows){
        if(!modes.includes(row.mode))continue;
        attempts+=row.attempts;
        correct+=row.correct;
      }
      $("profile-episode-"+group+"-accuracy").textContent=attempts?Math.round(100*correct/attempts)+"%":"—";
      $("profile-episode-"+group+"-count").textContent=attempts
        ? `${correct.toLocaleString()} of ${attempts.toLocaleString()} correct` : "No guesses";
    }
    showProfileModeRows("profile-episode-stats-rows",rows);
    $("profile-episode-stats-table").hidden=!rows.length;
  }
  function showProfileEpisodeStats(stats){
    if(profileEpisodeSelect.options.length===1){
      let season;
      let group;
      for(const episode of episodes){
        if(season!==seasonNumber(episode)){
          season=seasonNumber(episode);
          group=document.createElement("optgroup");
          group.label="Season "+season;
          profileEpisodeSelect.append(group);
        }
        const option=document.createElement("option");
        option.value=episode.id;
        option.textContent=label(episode);
        group.append(option);
      }
    }
    profileEpisodeStats=stats;
    renderProfileEpisodeStats();
  }
  profileEpisodeSelect.addEventListener("change",renderProfileEpisodeStats);
  function showDetailedProfileStats(data,reference,episodeView){
    $("profile-stats-player").textContent=data.nickname;
    $("profile-stats-player").hidden=false;
    $("profile-stats-back").href="#"+profileRoute(reference,episodeView?"profile-stats":"profile");
    if(!data.stats){
      $("profile-stats-status").textContent="This player keeps their stats private.";
      return;
    }
    const episodeLink=$("profile-episode-stats-link");
    episodeLink.href="#"+profileRoute(reference,"profile-episode-stats");
    episodeLink.hidden=episodeView;
    $("profile-mode-stats-panel").hidden=episodeView;
    $("profile-episode-stats-panel").hidden=!episodeView;
    if(episodeView)showProfileEpisodeStats(data.stats);
    else showProfileModeStats(data.stats);
    $("profile-stats-privacy").hidden=data.shareStats;
    $("profile-stats-status").textContent="";
    $("profile-stats-content").hidden=false;
  }
  async function fetchPublicProfile(reference,token,statsView){
    const headers=token?{Authorization:"Bearer "+token}:{};
    const params=new URLSearchParams({ref:reference});
    if(statsView)params.set("view",statsView);
    const response=await fetch("/api/public-profile?"+params,{cache:"no-store",headers});
    const data=await response.json();
    if(!response.ok)throw new Error(data.error||"Profile unavailable.");
    return data;
  }
  async function loadPublicProfile(reference){
    const version=++profileFetchVersion,view=activeView;
    const episodeView=view==="profile-episode-stats";
    const statsView=episodeView?"episode-stats":view==="profile-stats"?"stats":"";
    const current=()=>version===profileFetchVersion&&activeView===view;
    const status=statsView?$("profile-stats-status"):profileStatus;
    viewedProfileId=null;
    viewedProfileRef=reference;
    if(statsView){
      $("profile-stats-back").href=reference?"#"+profileRoute(reference,episodeView?"profile-stats":"profile"):"#/players";
      $("profile-stats-back").textContent=episodeView?"← Back to detailed stats":"← Back to profile";
      $("profile-stats-title").textContent=episodeView?"Episode stats":"Detailed stats";
      $("profile-episode-stats-link").hidden=true;
      $("profile-stats-player").hidden=true;
      $("profile-stats-content").hidden=true;
    }else{
      profileView.classList.remove("profile-110-club");
      profileHeader.hidden=true;
      $("public-profile-content").hidden=true;
      profileScores.replaceChildren();
    }
    status.textContent=statsView?"Loading stats…":"Loading profile…";
    try{
      const token=await playStatsToken(reference);
      if(!current())return;
      let data=await fetchPublicProfile(reference,token,statsView);
      if(!current())return;
      if(!token&&data.profileId){
        const ownerToken=await playStatsToken(data.profileId);
        if(!current())return;
        if(ownerToken)data=await fetchPublicProfile(data.profileId,ownerToken,statsView);
      }
      if(!current())return;
      viewedProfileId=data.profileId;
      viewedProfileRef=data.profileSlug;
      const canonical=data.profileSlug||data.profileId;
      setRoute(profileRoute(canonical,view),{replace:true});
      if(statsView){
        showDetailedProfileStats(data,canonical,episodeView);
      }else{
        showPublicProfile(data);
        profileHeader.hidden=false;
        status.textContent="";
        document.dispatchEvent(new CustomEvent("community:profile-viewed"));
      }
    }catch(error){
      if(current())status.textContent=error.message||"Profile unavailable.";
    }
  }
  function refreshViewedProfile(event){
    if(!isProfileView(activeView))return;
    const {profileId,previousProfileId,profileSlug,previousProfileSlug}=event.detail;
    const affected=[profileId,previousProfileId,profileSlug,previousProfileSlug].filter(Boolean);
    if(affected.includes(viewedProfileId)||affected.includes(viewedProfileRef))
      loadPublicProfile(viewedProfileId||viewedProfileRef);
  }
  document.addEventListener("community:profile-saved",refreshViewedProfile);
  document.addEventListener("community:profile-access",refreshViewedProfile);
  document.addEventListener("community:ranking-claimed",refreshViewedProfile);
  // Hash routes survive reloads and work on static Cloudflare/GitHub hosting.
  // Examples: #/daily, #/episodeTimeline, #/classic/hard, #/options.
  function gameRoute() {
    // Classic is the homepage; its difficulty is already saved in localStorage.
    if(challenge==="classic")return "";
    return "/"+challenge;
  }
  const isProfileView=view=>["profile","profile-stats","profile-episode-stats"].includes(view);
  function profileRoute(reference,view){
    const base="/profile/"+encodeURIComponent(reference);
    if(view==="profile-episode-stats")return base+"/stats/episodes";
    return view==="profile-stats"?base+"/stats":base;
  }
  function setRoute(route,{replace=false}={}) {
    if(!window.location)return;
    const currentHash=window.location.hash || "";
    const targetHash=route?"#"+route:"";
    if(currentHash===targetHash)return;
    // The bare page URL is Classic. Other modes use hash routes because
    // static hosting serves the same HTML on reload without rewrite rules.
    if(typeof window.history?.pushState==="function") {
      const base=(window.location.pathname || "/")+(window.location.search || "");
      if(replace)window.history.replaceState(null,"",base+targetHash);
      else window.history.pushState(null,"",base+targetHash);
    }else if(route){
      window.location.hash=targetHash;
    }else{
      // Fallback for environments without the History API.
      window.location.hash="";
    }
  }
  function navigateTo(view, detail="") {
    if(view==="game"&&!hasBooted)resetGame();
    if(view!=="game"&&one110Celebration.open)one110Celebration.close();
    if(view!=="players")cancelPlayerSearch();
    activeView=view;
    if(playersView)playersView.hidden=view!=="players";
    gameView.hidden=view!=="game";
    highscoresView.hidden=view!=="highscores";
    profileView.hidden=view!=="profile";
    profileStatsView.hidden=view!=="profile-stats"&&view!=="profile-episode-stats";
    optionsView.hidden=view!=="options";
    memeView.hidden=view!=="meme";
    if(multiplayerView)multiplayerView.hidden=view!=="multiplayer";
    highscoresOpenState=view==="highscores";
    if(view!=="highscores")highscoresFetchVersion++;
    openMenu(false);
    const lobbyCode=window.location.hash.match(/^#\/multiplayer\/([A-HJ-NP-Z2-9]{6})$/i)?.[1].toUpperCase();
    const route=view==="game"?gameRoute():view==="multiplayer"?"/multiplayer"+(lobbyCode?"/"+lobbyCode:"")
      :isProfileView(view)?profileRoute(detail,view):view==="players"&&detail==="all"?"/players/all":"/"+view;
    setRoute(route);
    document.dispatchEvent(new CustomEvent("community:multiplayer-view",{detail:{active:view==="multiplayer",code:lobbyCode||""}}));
    if(view==="highscores")loadAllHighscores();
    if(isProfileView(view))loadPublicProfile(detail);
    if(view==="players"){
      if(detail==="all")playersInput.value="";
      searchPlayers(detail==="all"?1:0);
    }
    if(view==="meme")window.dispatchEvent(new Event("community:meme-open"));
  }
  function restoreRoute() {
    const raw=typeof window.location?.hash==="string"?window.location.hash.slice(1):"";
    const parts=raw.replace(/^\//,"").split("/");
    const name=parts[0];
    if(name==="profile"){
      let reference="";
      try{reference=decodeURIComponent(parts[1]||"");}catch(_){}
      const view=parts[2]!=="stats"?"profile":parts[3]==="episodes"?"profile-episode-stats":"profile-stats";
      navigateTo(view,reference);
      return;
    }
    if(name==="highscores"||name==="options"||name==="meme"||name==="multiplayer"||name==="players"){
      if(name==="meme"&&!hasBooted)resetGame();
      navigateTo(name,parts[1]);
      return;
    }
    if(name==="classic"&&["easy","normal","hard","impossible"].includes(parts[1])){
      // Difficulty links land on the Classic homepage without adding a redirect to browser history.
      mode=parts[1];modeSelect.value=mode;
      window.COMMUNITY_SELECTS?.sync(modeSelect);
      try{localStorage.setItem(modeKey,mode);}catch(_){}
      setRoute("",{replace:true});
    }
    if(challengeNames[name] && name!=="classic")challenge=name;
    else {
      challenge="classic";
      // Retired routes now lead to Classic without leaving a dead URL.
      if(name==="survival"||name==="season")setRoute("");
    }
    if(challenge==="custom")customStarted=false;
    resetGame();
    activeView="game";
    highscoresOpenState=false;
    highscoresFetchVersion++;
    gameView.hidden=false;highscoresView.hidden=true;optionsView.hidden=true;memeView.hidden=true;
    profileView.hidden=true;
    profileStatsView.hidden=true;
    if(playersView)playersView.hidden=true;
    cancelPlayerSearch();
    if(multiplayerView)multiplayerView.hidden=true;
    document.dispatchEvent(new CustomEvent("community:multiplayer-view",{detail:{active:false,code:""}}));
  }
  if(typeof window.addEventListener==="function")
    window.addEventListener("popstate",restoreRoute);
  // Search only public profiles. Invalidate outdated responses when typing or navigating.
  let playersSearchVersion=0,playersSearchTimer,nextPlayersPage=0;
  const playersInput=$("players-search-input"),playersStatus=$("players-search-status"),playersResults=$("players-search-results");
  const playersLoadMore=$("players-load-more");
  function cancelPlayerSearch(){
    clearTimeout(playersSearchTimer);
    playersSearchVersion++;
  }
  async function searchPlayers(page=0){
    cancelPlayerSearch();
    if(!playersInput||activeView!=="players")return;
    const version=playersSearchVersion;
    const query=playersInput.value.trim();
    if(page<=1){
      playersResults.replaceChildren();
      playersResults.setAttribute("aria-label",page?"Player profiles":"Matching players");
      playersLoadMore.hidden=true;
    }
    if(!page&&query.length<2){
      playersStatus.textContent="";
      return;
    }
    playersLoadMore.disabled=true;
    playersStatus.textContent=page?"Loading profiles…":"Searching…";
    try{
      const params=page?"page="+page:"q="+encodeURIComponent(query);
      const response=await fetch("/api/player-search?"+params,{cache:"no-store"});
      const data=await response.json();
      if(version!==playersSearchVersion||activeView!=="players")return;
      if(!response.ok)throw new Error(data.error||"Player search unavailable.");
      for(const player of data.players){
        const li=document.createElement("li"),link=document.createElement("a");
        const reference=player.profileSlug||player.profileId;
        link.href="#/profile/"+encodeURIComponent(reference);
        if(player.one110){
          link.classList.add("profile-110-club");
          link.setAttribute("aria-label",player.nickname+", 110 Club");
        }
        link.addEventListener("click",event=>{
          if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
          event.preventDefault();
          navigateTo("profile",reference);
        });
        const avatar=document.createElement("span");
        avatar.className="public-profile-avatar";
        avatar.setAttribute("aria-hidden","true");
        avatar.textContent=profileInitials(player.nickname);
        const name=document.createElement("span");name.className="players-result-name";name.textContent=player.nickname;
        const arrow=document.createElement("span");arrow.className="players-result-arrow";arrow.textContent="›";arrow.setAttribute("aria-hidden","true");
        link.append(avatar,name,arrow);li.appendChild(link);playersResults.appendChild(li);
      }
      if(page){
        nextPlayersPage=page+1;
        playersLoadMore.hidden=!data.more;
        const count=playersResults.children.length;
        playersStatus.textContent=count?count+" "+(count===1?"profile":"profiles")+" shown.":"No profiles found.";
      }else{
        playersStatus.textContent=data.players.length===0?"No matching players found."
          :data.more?"Showing the first 25 matches. Try a more specific name."
          :data.players.length+" "+(data.players.length===1?"player":"players")+" found.";
      }
    }catch(error){
      if(version===playersSearchVersion&&activeView==="players")playersStatus.textContent=error.message||"Player search unavailable.";
    }finally{
      if(version===playersSearchVersion)playersLoadMore.disabled=false;
    }
  }
  playersInput?.addEventListener("input",()=>{
    cancelPlayerSearch();
    setRoute("/players",{replace:true});
    playersResults.replaceChildren();
    playersLoadMore.hidden=true;
    if(playersInput.value.trim().length<2){
      playersStatus.textContent="";
      return;
    }
    playersStatus.textContent="Searching…";
    playersSearchTimer=setTimeout(searchPlayers,450);
  });
  $("players-search-form")?.addEventListener("submit",event=>{event.preventDefault();searchPlayers();});
  $("players-browse-all")?.addEventListener("click",()=>navigateTo("players","all"));
  playersLoadMore?.addEventListener("click",()=>searchPlayers(nextPlayersPage));
  $("open-players")?.addEventListener("click",()=>{navigateTo("players");playersInput?.focus();});
  $("players-back")?.addEventListener("click",()=>navigateTo("game"));
  $("profile-find-players")?.addEventListener("click",event=>{
    if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();navigateTo("players");
  });
  $("profile-speed-challenge")?.addEventListener("click",()=>{
    const profileId=viewedProfileId;
    if(!profileId)return;
    const nickname=profileTitle.textContent;
    navigateTo("multiplayer");
    document.dispatchEvent(new CustomEvent("community:create-speed-challenge",{detail:{profileId,nickname}}));
  });
  function toggleHighscores(open) { navigateTo(open?"highscores":"game"); }
  highscoresOpen.addEventListener("click",()=>toggleHighscores(true));
  highscoresBack.addEventListener("click",()=>toggleHighscores(false));
  highscoresRefresh.addEventListener("click",()=>{if(highscoresOpenState)loadAllHighscores();});
  memeOpen.addEventListener("click",()=>navigateTo("meme"));
  memeBack.addEventListener("click",()=>navigateTo("game"));
  $("meme-competitive")?.addEventListener("click",()=>{
    const layout=memeView.querySelector('[data-meme-layout][aria-pressed="true"]')?.getAttribute("data-meme-layout");
    navigateTo("multiplayer");
    document.dispatchEvent(new CustomEvent("community:create-meme-lobby",{detail:{layout:layout==="4"?4:1}}));
  });
  multiplayerOpen?.addEventListener("click",()=>navigateTo("multiplayer"));
  $("multiplayer-back")?.addEventListener("click",()=>navigateTo("game"));
  const memePicker=$("meme-frame-picker"),memePickerGrid=$("meme-picker-grid");
  const memePickerClose=$("meme-picker-close");
  function closeMemePicker(){
    if(memePicker?.open)memePicker.close();
    memePickerGrid?.replaceChildren();
  }
  function importMemeFrame(source){
    if(!source)return;
    const sources=Array.isArray(source)?source:[source];
    // Import synchronously while the source still has its visible rendering.
    window.dispatchEvent(new CustomEvent("community:meme-import",{detail:{source:sources[0],sources}}));
    closeMemePicker();
    navigateTo("meme");
  }
  function openMemePicker(){
    if(!currentRound||remoteBusy)return;
    const timelineImages=isTimeline()?Array.from(new Map(Array.from(timelineCards.querySelectorAll("img")).map(img=>[img.src,img])).values()):[];
    const frames=currentRound.frames||[];
    const visible=imageBox.querySelector("canvas, img");
    const count=isTimeline()?timelineImages.length:frames.length;
    if(count<=1){
      const source=isTimeline()?timelineImages[0]:visible;
      if(source)importMemeFrame(source);
      else feedback.textContent="Wait until a screenshot is visible before making a meme.";
      return;
    }
    memePickerGrid.replaceChildren();
    const round=currentRound;
    const heading=$("meme-frame-picker-title");
    heading.textContent="Which frame do you want to make a meme with?";
    let comic=false;
    const chosen=[];
    const toolbar=document.createElement("div");
    toolbar.className="meme-selection-toolbar";
    const single=document.createElement("button"),four=document.createElement("button"),confirm=document.createElement("button");
    for(const b of [single,four,confirm])b.type="button";
    single.textContent="Single frame";four.textContent="4-frame comic";
    const sync=()=>{
      single.setAttribute("aria-pressed",String(!comic));four.setAttribute("aria-pressed",String(comic));
      confirm.hidden=!comic;confirm.disabled=chosen.length!==4;
      confirm.textContent="Create comic ("+chosen.length+"/4)";
      heading.textContent=comic?"Select four frames in comic order":"Which frame do you want to make a meme with?";
      memePickerGrid.querySelectorAll(".meme-picker-card").forEach(b=>{
        const i=chosen.indexOf(b);b.dataset.selection=i<0?"":String(i+1);
        b.setAttribute("aria-pressed",String(i>=0));
      });
    };
    single.onclick=()=>{comic=false;chosen.length=0;sync();};
    four.onclick=()=>{comic=true;chosen.length=0;sync();};
    confirm.onclick=()=>{if(chosen.length===4)importMemeFrame(chosen.map(b=>b.querySelector("img, canvas")));};
    if(count>=4){toolbar.append(single,four,confirm);memePickerGrid.appendChild(toolbar);}
    sync();
    const add=(index,source,frame)=>{
      const choice=document.createElement("button");
      choice.type="button";choice.className="meme-picker-card";
      choice.setAttribute("aria-label","Use frame "+(index+1));
      const preview=document.createElement("div");preview.className="meme-picker-preview";
      choice.appendChild(preview);memePickerGrid.appendChild(choice);
      const paint=()=>{
        if(currentRound!==round||!choice.isConnected)return;
        if(source){
          const img=source.cloneNode(true);img.draggable=false;preview.replaceChildren(img);
          if(!source.complete||!source.naturalWidth){choice.disabled=true;img.addEventListener("load",()=>{choice.disabled=false;},{once:true});return;}
        }else if(frame?.status==="ready")paintFrame(frame,preview,true);
        else{preview.textContent=frame?.status==="error"?"Image unavailable":"Loading…";choice.disabled=true;return;}
        choice.disabled=false;
      };
      paint();
      if(frame?.status==="loading"||frame?.status==="pending")frame.ready?.then(paint);
      else if(frame&&frame.status!=="ready"&&frame.status!=="error")frame.ready?.then(paint);
      choice.addEventListener("click",()=>{
        if(!comic){importMemeFrame(preview.querySelector("img, canvas"));return;}
        const i=chosen.indexOf(choice);
        if(i>=0)chosen.splice(i,1);else if(chosen.length<4)chosen.push(choice);
        sync();
      });
    };
    if(isTimeline())timelineImages.forEach((source,index)=>add(index,source,null));
    else frames.forEach((frame,index)=>add(index,null,frame));
    if(!memePicker.open)memePicker.showModal();
  }
  memeFromGame.addEventListener("click",openMemePicker);
  memePickerClose?.addEventListener("click",closeMemePicker);
  memePicker?.addEventListener("click",ev=>{if(ev.target===memePicker)closeMemePicker();});
  memePicker?.addEventListener("close",()=>memePickerGrid.replaceChildren());
  const memeDropEpsilon=16;
  function memeDropHit(frame){
    if(!frame)return false;
    const r=memeFromGame.getBoundingClientRect(),b=frame.getBoundingClientRect();
    // Distance between the two rectangles, not the pointer position.
    const dx=Math.max(r.left-b.right,b.left-r.right,0);
    const dy=Math.max(r.top-b.bottom,b.top-r.bottom,0);
    return Math.hypot(dx,dy)<=memeDropEpsilon;
  }
  function highlightMemeDrop(frame){
    memeFromGame.classList.toggle("meme-drop-hover",memeDropHit(frame));
  }
  function clearMemeDrop(){
    memeFromGame.classList.remove("meme-drop-hover");
  }
  // Drag single-view screenshots and already-revealed cards to the same target.
  // Active ordering cards use their own pointer handlers below.
  let standaloneMemeDrag=null;
  function cancelStandaloneMemeDrag(){
    const drag=standaloneMemeDrag;standaloneMemeDrag=null;
    if(drag){drag.ghost?.remove();if(drag.node.hasPointerCapture?.(drag.pointerId))drag.node.releasePointerCapture(drag.pointerId);}
    clearMemeDrop();
  }
  function bindStandaloneMemeDrag(container){
    container.addEventListener("pointerdown",ev=>{
      if(ev.button!==0||remoteBusy||memePicker?.open||standaloneMemeDrag)return;
      if(container===timelineCards&&timelineCanReorder())return;
      // Preserve horizontal swipe on the existing three-image viewer.
      if(container===imageBox&&threeEnabled()&&ev.pointerType==="touch")return;
      const card=ev.target.closest?.(".timeline-card,.group-card");
      const source=container===imageBox?container.querySelector("canvas, img"):card?.querySelector("img");
      if(!source)return;
      const node=container===imageBox?container:card;
      standaloneMemeDrag={source,node,pointerId:ev.pointerId,x:ev.clientX,y:ev.clientY,ghost:null};
      node.setPointerCapture?.(ev.pointerId);
    });
    container.addEventListener("pointermove",ev=>{
      const drag=standaloneMemeDrag;
      if(!drag||drag.pointerId!==ev.pointerId)return;
      if(!drag.ghost&&Math.hypot(ev.clientX-drag.x,ev.clientY-drag.y)<6)return;
      ev.preventDefault();
      if(!drag.ghost){
        const ghost=document.createElement("canvas"),r=drag.source.getBoundingClientRect();
        ghost.width=Math.max(1,Math.min(320,Math.round(r.width)));
        ghost.height=Math.max(1,Math.round(ghost.width*r.height/Math.max(1,r.width)));
        const ctx=ghost.getContext("2d"),style=getComputedStyle(drag.source);
        if(!ctx){cancelStandaloneMemeDrag();return;}
        if(style.filter!=="none")ctx.filter=style.filter;
        try{ctx.drawImage(drag.source,0,0,ghost.width,ghost.height);}catch(_){cancelStandaloneMemeDrag();return;}
        ghost.className="meme-drag-ghost";document.body.appendChild(ghost);drag.ghost=ghost;
      }
      drag.ghost.style.left=ev.clientX+"px";drag.ghost.style.top=ev.clientY+"px";
      highlightMemeDrop(drag.ghost);
    });
    container.addEventListener("pointerup",ev=>{
      const drag=standaloneMemeDrag;
      if(!drag||drag.pointerId!==ev.pointerId)return;
      if(drag.ghost){drag.ghost.style.left=ev.clientX+"px";drag.ghost.style.top=ev.clientY+"px";}
      const hit=!!drag.ghost&&memeDropHit(drag.ghost);
      cancelStandaloneMemeDrag();
      if(hit){ev.preventDefault();importMemeFrame(drag.source);}
    });
    container.addEventListener("pointercancel",cancelStandaloneMemeDrag);
    container.addEventListener("lostpointercapture",()=>{if(standaloneMemeDrag)cancelStandaloneMemeDrag();});
    container.addEventListener("dragstart",ev=>ev.preventDefault());
  }
  bindStandaloneMemeDrag(imageBox);
  bindStandaloneMemeDrag(timelineCards);

  function updateShell() {
    menuPickerMark();
    modePicker.hidden = challenge !== "classic";
    customSetup.hidden = challenge !== "custom" || customStarted;
    if (challenge === "custom" && !customStarted) {
      customLivesInput.value = String(customLives);
      customLivesDisplay.textContent = String(customLives);
      customSeasonInputs.forEach(el => { el.checked = customSeasons.includes(Number(el.value)); });
      modifierKeys.forEach(key => { customModifiers[key].checked = customFeatures[key]; });
      if(customFormatInput)customFormatInput.value=customFormat;
      window.COMMUNITY_SELECTS?.sync(customFormatInput);
      if(noEndTagsInput)noEndTagsInput.checked=customNoEndTags;
      updateCustomSummary();
      customError.hidden = true;
    }
    challengeSubtitle.hidden = challenge === "classic";
    challengeSubtitle.textContent = challenge==="custom"&&customStarted&&customFormat?"Custom Game · "+challengeNames[customFormat]:challengeNames[challenge] || "";
    challengeTools.hidden = challenge !== "one110" &&
      challenge !== "daily" && challenge !== "custom";
    frameViewer.hidden = isTimeline() || (challenge === "custom" && !customStarted);
    timelineBoard.hidden = !isTimeline();
    textAnswer.hidden = fourEnabled() || isTimeline() ||
      (challenge === "custom" && !customStarted);
    fourChoices.hidden = !fourEnabled();
    revealControls.hidden = !revealEnabled();
    highLabel.textContent = "High Score";
    communityleBoard.hidden = challenge !== "communityle";
    one110Hall.hidden=challenge!=="one110";
    if(challenge==="one110")loadOne110Hall({reset:true});
    form.querySelector(".score").hidden = challenge === "daily" || challenge === "communityle" || (challenge === "custom" && !customStarted);

    restart.hidden = true;
    textAnswer.classList.remove("replay-only");
    feedback.classList.remove("is-wrong","is-correct");
  }
  function menuPickerMark() {
    for(const group of Object.values(challengeSubmenus))
      group.open?.classList.toggle("active",group.modes.includes(challenge));
    challengeLinks.forEach(b => {
      const active = b.getAttribute("data-challenge") === challenge;

      b.classList.toggle("active", active);
      b.setAttribute("aria-current", active ? "page" : "false");
    });
  }
  function applyServerRound(data,accountVersion) {
    closeMemePicker();cancelStandaloneMemeDrag();
    const celebratePastWin=data.one110Celebration===true&&activeView==="game"&&accountVersion===highScoreAccountVersion;
    if(celebratePastWin){
      one110Celebration.showModal();
      one110CelebrationRequest=null;
      try{sessionStorage.removeItem(one110CelebrationKey);}catch(_){}
      playOne110Celebration(one110Celebration.querySelector(".one110-confetti"),"one110-club-celebration");
    }
    sessionId=data.session;
    if(typeof data.submitted==="boolean")boardAlreadySubmitted=data.submitted;
    try { localStorage.setItem(sessionStoreKey(),sessionId);if(sharesCooldown())localStorage.setItem(cooldownSessionKey,sessionId); }catch(_){}
    score=data.score;answered=data.answered;lives=data.lives;
    scoreEl.textContent=String(score);setHigh(data,accountVersion);
    revealStage=data.stage||1;
    communityleHints=Object.fromEntries((data.guesses||[]).map(g=>[g.id,g.hints]));
    communityleHistory=(data.guesses||[]).map(g=>g.id);
    communityleCompleted=challenge==="communityle"&&data.finished;
    solvedEpisodes=new Set(hideSolvedEnabled()&&Array.isArray(data.solvedEpisodes)
      ?data.solvedEpisodes:[]);
    dailyAnswers=(data.history||[]).map(h=>h.correct);
    dailyGuesses=(data.history||[]).map(h=>h.guess);
    dailyPlan=(data.history||[]).map(h=>({id:h.id,url:h.url}));
    awaitingNext=false;gameOver=false;showUnmodifiedAnswer=false;
    if(data.finished&&isOne110Victory()){
      finishOne110(!celebratePastWin);
      return;
    }
    if(!data.round) {
      currentRound=null;
      if(data.finished)finishGame("Challenge complete! Final score: "+score+".");
      return;
    }
    if(isTimeline()){
      const images=data.round.timeline||[];
      const tokens=images.map(item=>item.token);
      currentRound={id:null,timeline:tokens,
        timelineImages:Object.fromEntries(images.map(item=>[item.token,item.url])),
        episodeHint:data.round.episodeHint||null,
        timelineSolution:data.timelineSolution||null,
        timelineAnswerLabels:Object.fromEntries((data.timelineSolution||[]).map(item=>[item.token,item.episode]))};
      timelineOrder=tokens.slice();
      renderTimeline();
    }else{
      currentRound={id:data.revealedEpisode||null,
        frames:data.round.images.map(url=>createFrame(url)),
        choices:data.round.choices||[]};
      if(fourEnabled())buildChoices();
      displayFrame();
    }
    if(challenge==="communityle"){
      communityleSolution={id:data.revealedEpisode||null,url:data.round.images[0]};
      renderCommunityle();
    }
    updateProgress();
    if(data.finished) {
      if(challenge==="daily")finishDaily();
      else if(challenge==="communityle")finishCommunityle();
      else finishGame("Game over! Final score: "+score+".");
    }else if(data.awaitingNext) {
      if(isTimeline()){awaitingNext=true;revealTimelineInPlace(data.lastCorrect!==false);return;}
      if(data.lastCorrect===false){
        currentRound.id=data.revealedEpisode;
        pauseAfterWrongAnswer("Wrong! Correct answer: "+label(byId[data.revealedEpisode])+".");
      }else if(pauseForOriginalAfterGuess()){
        currentRound.id=data.revealedEpisode;
        pauseAfterCorrectAnswer("Correct! Score: "+score+".");
      }else{
        // When the optional reveal is off, retain automatic progression.
        Promise.resolve().then(()=>createRound());
      }
    }
  }
  async function loadServerRound(action,extra={}) {
    const version=epoch,accountVersion=highScoreAccountVersion;
    remoteBusy=true;input.disabled=true;button.disabled=true;
    timelineSubmit.disabled=true;
    fourChoices.querySelectorAll("button").forEach(b=>b.disabled=true);
    feedback.textContent="Loading screenshot…";
    failedOperation=null;retryGame.hidden=true;
    try{
      const response=await requestGame(action,extra);
      if(version!==epoch)return;
      feedback.textContent="";
      input.disabled=false;button.disabled=false;timelineSubmit.disabled=false;
      applyServerRound(response,accountVersion);
      // The input was disabled while loading. Restore focus after the
      // new screenshot arrives, for keyboard-driven replays and Next.
      if(focusInputAfterReplay){
        focusInputAfterReplay=false;
        if(!gameOver && !awaitingNext && !textAnswer.hidden && !input.disabled)input.focus({preventScroll:true});
      }
    }catch(error){
      if(version===epoch){failedOperation={kind:"round",action,extra};showServerFailure(error);}
    }finally{
      if(version===epoch)remoteBusy=false;
    }
  }
  function resetGame(focusAfterReplay=false) {
    sounds?.stop();
    focusInputAfterReplay=focusAfterReplay;
    closeMemePicker();cancelStandaloneMemeDrag();
    closeCommunityleResult();
    closeDailyResult();
    if(one110Celebration.open)one110Celebration.close();
    one110Victory.hidden=true;
    one110Claim.hidden=true;
    one110Confetti.replaceChildren();
    form.hidden=false;
    dailyBadgeUnlock.hidden=true;
    communityleBadgeUnlock.hidden=true;
    communityleShowResult.hidden=true;
    dailyResultAction.hidden=true;
    timelineRevealed=false;
    timelineSubmit.hidden=false;
    timelineSubmit.disabled=false;
    timelineSubmit.textContent="Check order";
    ++timelineRevealVersion;
    timelineDragging=null;
    clearGroupDrag();
    timelineMotionAnimations.forEach(animation=>{
      if(animation && animation.cancel)animation.cancel();
    });
    timelineMotionAnimations=[];
    timelineBoard.classList.remove("reordering","solved","incorrect");
    timelineEpisodeHint.hidden=true;
    clearBoard();clearAnswerReveal();
    fullEpisodeListOpened=false;
    inputWasFocusedOnPointerDown=false;
    ++epoch;
    currentRound=null;sessionId=null;remoteBusy=false;
    frameViewer.classList.remove("swipe-enabled");
    boardAlreadySubmitted=false;failedOperation=null;retryGame.hidden=true;
    pending=[];previousId="";
    score=0;answered=0;lives=challenge==="custom"?customLives:1;gameOver=false;
    awaitingNext=false;showUnmodifiedAnswer=false;
    selected=null;highlighted=-1;visible=[];
    solvedEpisodes=new Set();
    currentFrame=0;revealStage=1;timelineSelection=-1;
    input.value="";input.disabled=false;button.disabled=false;
    button.textContent="Guess";button.hidden=false;
    textAnswer.classList.remove("replay-only");
    feedback.classList.remove("is-wrong","is-correct");feedback.textContent="";
    closeSuggestions();
    scoreEl.textContent="0";
    resetHighScore();
    updateShell();
    if(focusAfterReplay)window.scrollTo({top:0,behavior:"instant"});
    loadedDailyDate=(challenge==="daily"||challenge==="communityle")?dailyDate():null;
    communityleHints={};communityleHistory=[];communityleCompleted=false;
    communityleSolution=null;dailyPlan=[];dailyAnswers=[];dailyGuesses=[];
    if(challenge==="custom"&&!customStarted){
      progressDetail.textContent="";
      return;
    }
    const useResume=!hasBooted||challenge==="daily"||challenge==="communityle"||
      (challenge==="one110"&&!focusAfterReplay);
    hasBooted=true;
    void refreshAccountHighScore();
    let resume=null;
    if(useResume)try{resume=localStorage.getItem(sessionStoreKey());}catch(_){}
    let previousSession=null;
    if(sharesCooldown())try{previousSession=localStorage.getItem(cooldownSessionKey)||localStorage.getItem(sessionStoreKey());}catch(_){}
    loadServerRound("start",{settings:gameSettings(),resume,previousSession});
  }
  function createRound() {
    if(gameOver||remoteBusy)return;
    currentFrame=0;revealStage=1;selected=null;
    awaitingNext=false;showUnmodifiedAnswer=false;
    input.value="";input.disabled=false;button.disabled=false;
    button.hidden=false;button.textContent="Guess";
    textAnswer.classList.remove("replay-only");
    if(fourEnabled()){fourChoices.hidden=false;textAnswer.hidden=true;}
    else if(!isTimeline()){fourChoices.hidden=true;textAnswer.hidden=false;}
    closeSuggestions();feedback.textContent="";
    loadServerRound("next");
  }

  function activate(name) {
    if (!challengeNames[name]) return;
    challenge = name;
    if (name === "custom") customStarted = false;
    openMenu(false);
    resetGame();
    navigateTo("game");
  }
  challengeLinks.forEach(link => link.addEventListener("click", () => activate(link.getAttribute("data-challenge"))));
  modeSelect.addEventListener("change", () => {
    const value = modeSelect.value;
    if (!["easy", "normal", "hard", "impossible"].includes(value) || value === mode) return;
    mode = value;
    try { localStorage.setItem(modeKey, mode); } catch (_) {}
    challenge = "classic";
    resetGame();
    navigateTo("game");
  });

  function episodePool() {
    if (challenge === "endTags") return playable.filter(ep => ep.id!=="S01E01");
    if (challenge === "custom") return playable.filter(ep => customSeasons.includes(seasonNumber(ep)) && (!customHas("endTags") || ep.id!=="S01E01"));
    return playable;
  }
  function createFrame(url, displayEpoch) {
    const img = new Image();
    img.alt = "Screenshot from a Community episode";
    img.decoding = "async";
    img.style.cssText = "width:100%;height:100%;object-fit:contain;display:block";
    // Impossible Mode uses only runtime CSS. The uploaded original is untouched.
    if (distortedEnabled()) {
      const hue = Math.round(Math.random() * 340);
      const zoom = (1.14 + Math.random() * .45).toFixed(2);
      const rotation = (Math.random() * 7 - 3.5).toFixed(1);
      const dx = Math.round((Math.random() - .5) * 10);
      const dy = Math.round((Math.random() - .5) * 10);
      const looks = [
        "contrast(1.7) saturate(2.7)", "hue-rotate(" + hue + "deg) saturate(2.4)",
        "sepia(.95) hue-rotate(" + hue + "deg) contrast(1.5)",
        "grayscale(1) contrast(2.1) brightness(.9)",
        "invert(.85) hue-rotate(" + hue + "deg) contrast(1.4)",
        "saturate(.25) contrast(2) brightness(1.2)"
      ];
      img.style.filter = looks[Math.floor(Math.random() * looks.length)];
      img.style.transform = "translate(" + dx + "%," + dy + "%) scale(" + zoom + ") rotate(" + rotation + "deg)";
    }
    const frame = {img, status:"loading", ready:null,
      pixelResolution: distortedEnabled()
        ? 28 + Math.floor(Math.random() * 108) : null};
    frame.ready = new Promise(resolve => {
      img.onload = () => { frame.status = "ready"; resolve(); };
      img.onerror = () => { frame.status = "error"; resolve(); };
      img.src = url;
    });
    return frame;
  }
  function updateProgress() {
    let message = "";
    if (challenge === "custom") message = "Lives: " + lives + " / " + customLives +
      " · " + customSeasons.map(n => "S" + n).join(", ") +
      (customHas("once") ? " · " + answered + " / " + episodePool().length : "") +
      " · " + score + " points";
    if (challenge === "one110") message = Math.min(playable.length,answered+(gameOver?0:1))+" / "+playable.length+" episodes";
    if (challenge === "daily") {
      // A paused wrong answer still displays the previous screenshot. The
      // counter advances only when the next round is actually shown.
      const roundNumber = Math.min(5, answered + (awaitingNext ? 0 : 1));
      message = dailyDate() + " · Round " + roundNumber + " / 5";
    }
    progressDetail.textContent = message;
    if (revealEnabled()) {
      revealLabel.textContent = "Reveal " + revealStage + " / 5 · " + (6-revealStage) + " points";
      revealNext.disabled = revealStage === 5 || awaitingNext || gameOver;
    }
  }
  function displayFrame() {
    if (!currentRound || !currentRound.frames) return;
    const round = currentRound, frame = round.frames[currentFrame];
    const easy = threeEnabled() && round.frames.length === 3;
    frameNavigation.hidden = !easy;
    frameViewer.classList.toggle("swipe-enabled",easy);
    if (easy) {
      frameCounter.textContent = (currentFrame + 1) + " / 3";
      previousFrameButton.disabled = currentFrame === 0;
      nextFrameButton.disabled = currentFrame === 2;
    }
    if (!frame) { imageBox.textContent = "ERROR: IMAGE NOT AVAILABLE"; return; }
    if (frame.status === "error") { imageBox.textContent = "ERROR: IMAGE NOT AVAILABLE"; return; }
    if (frame.status !== "ready") {
      imageBox.textContent = "LOADING...";
      frame.ready.then(() => {
        if (currentRound === round && round.frames[currentFrame] === frame) displayFrame();
      });
      return;
    }
    paintFrame(frame,imageBox);
    updateProgress();
  }
  function paintFrame(frame,target,copy=false){
    const putImage=()=>target.replaceChildren(copy?frame.img.cloneNode(true):frame.img);
    if (showUnmodifiedAnswer) {
      // Show the real source image in the current viewer, never a recap copy.
      // This bypasses all temporary pixelation, hue changes and transforms.
      frame.img.style.filter = "";
      frame.img.style.transform = "";
      frame.img.style.imageRendering = "auto";
      putImage();
    } else if (distortedEnabled() && !revealEnabled()) {
      try {
        const canvas = document.createElement("canvas");
        const resolution = frame.pixelResolution;
        const ratio = (frame.img.naturalHeight || 9) / (frame.img.naturalWidth || 16);
        canvas.width = resolution;
        canvas.height = Math.max(1, Math.round(resolution * ratio));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas unavailable");
        context.imageSmoothingEnabled = false;
        context.drawImage(frame.img, 0, 0, canvas.width, canvas.height);
        canvas.style.cssText = "width:100%;height:100%;object-fit:contain;image-rendering:pixelated";
        canvas.style.filter = frame.img.style.filter;
        canvas.style.transform = frame.img.style.transform;
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", "Distorted pixelated Community screenshot");
        target.replaceChildren(canvas);
      } catch (_) {
        frame.img.style.imageRendering = "pixelated";
        putImage();
      }
    } else if (challenge === "communityle" && !communityleDone()) {
      // Blur/pixelation grows clearer with each guess, but original colours
      // stay unchanged so visual clues remain fair in Communityle.
      const stage = communityleHistory.length;
      const resolutions = [9, 15, 26, 46, 90, 180];
      const blurs = [25, 18, 12, 8, 4, 1];
      const stageWidth = resolutions[stage] || resolutions[5];
      try {
        const canvas = document.createElement("canvas");
        const ratio = (frame.img.naturalHeight || 9) / (frame.img.naturalWidth || 16);
        canvas.width = stageWidth;
        canvas.height = Math.max(1, Math.round(stageWidth * ratio));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas unavailable");
        context.imageSmoothingEnabled = false;
        context.drawImage(frame.img, 0, 0, canvas.width, canvas.height);
        canvas.style.cssText = "width:100%;height:100%;object-fit:contain;image-rendering:pixelated";
        canvas.style.filter = "blur(" + blurs[stage] + "px)";
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", "Daily Communityle distorted screenshot, attempt " + (stage+1));
        target.replaceChildren(canvas);
      } catch (_) {
        frame.img.style.filter = "blur(" + blurs[stage] + "px)";
        putImage();
      }
    } else if (revealEnabled() && revealStage < 5) {
      // Canvas changes only the browser rendering, never the source WebP file.
      try {
        const canvas = document.createElement("canvas");
        const resolution = [12, 24, 44, 90][revealStage - 1];
        const ratio = (frame.img.naturalHeight || 9) / (frame.img.naturalWidth || 16);
        canvas.width = resolution;
        canvas.height = Math.max(1, Math.round(resolution * ratio));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas unavailable");
        context.imageSmoothingEnabled = false;
        context.drawImage(frame.img, 0, 0, canvas.width, canvas.height);
        canvas.style.cssText = "width:100%;height:100%;object-fit:contain;image-rendering:pixelated";
        if (distortedEnabled()) {
          canvas.style.filter = frame.img.style.filter;
          canvas.style.transform = frame.img.style.transform;
        }
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", "Pixelated Community screenshot");
        target.replaceChildren(canvas);
      } catch (_) {
        frame.img.style.filter = "blur(" + (27 - 5*revealStage) + "px)" + (distortedEnabled() ? " hue-rotate(90deg)" : "");
        putImage();
      }
    } else {
      frame.img.style.filter = frame.img.style.filter || "";
      if (revealEnabled() && !distortedEnabled()) frame.img.style.filter = "";
      putImage();
    }
  }
  function moveFrame(direction) {
    // Allow reviewing all three screenshots even after a loss or while
    // the correct answer is shown before Next. No new guesses are enabled.
    if (!threeEnabled() || !currentRound) return;
    const next = currentFrame + direction;
    if (next < 0 || next >= currentRound.frames.length) return;
    currentFrame = next; displayFrame();
  }
  // When entering text, pointer-clicking the image arrows should not steal
  // keyboard focus from the answer field.
  [previousFrameButton,nextFrameButton].forEach(arrow=>{
    arrow.addEventListener("pointerdown",event=>{
      if(threeEnabled() && document.activeElement===input)event.preventDefault();
    });
  });
  previousFrameButton.addEventListener("click", () => moveFrame(-1));
  nextFrameButton.addEventListener("click", () => moveFrame(1));
  // Only Easy Mode and Custom Game's Three screenshots feature use swiping.
  // Retain the same three frames after a wrong answer so users can review all.
  window.COMMUNITY_ATTACH_SWIPE(imageBox,
    () => !frameViewer.hidden && threeEnabled() && currentRound?.frames?.length===3
      ? currentRound : null,
    direction => moveFrame(direction));
  revealNext.addEventListener("click", async () => {
    if (!revealEnabled() || gameOver || awaitingNext || revealStage >= 5 || remoteBusy) return;
    remoteBusy=true;revealNext.disabled=true;
    try {
      const result=await requestGame("reveal");
      revealStage=result.stage;
      displayFrame();
    } catch(error) { feedback.textContent=error.message; }
    finally { remoteBusy=false;updateProgress(); }
  });
  document.addEventListener("keydown", event => {
    if (activeView !== "game" || event.altKey || event.ctrlKey || event.metaKey || menu.classList.contains("open")) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    // Right arrow sharpens Progressive Reveal even while the answer field is focused.
    // Do not intercept arrow keys in other form controls or after the round ends.
    if (event.key === "ArrowRight" && revealEnabled() && currentRound &&
        !gameOver && !awaitingNext && !remoteBusy && revealStage < 5 &&
        !revealNext.disabled) {
      const target = event.target;
      if (!target || !target.closest ||
          !target.closest("textarea, select, [contenteditable=true], input:not(#episode-input)")) {
        event.preventDefault();
        revealNext.click();
        return;
      }
    }
    if (!threeEnabled() || !currentRound) return;
    // Navigate screenshots while typing, but at the first/last image
    // let outward arrows move the text cursor normally in the input.
    const target=event.target;
    if(target && target.closest &&
       target.closest("textarea, select, [contenteditable=true]"))return;
    if(target && target.closest && target.closest("input") && target!==input)return;
    const direction=event.key==="ArrowRight"?1:-1;
    const next=currentFrame+direction;
    if(target===input && (next<0 || next>=currentRound.frames.length))return;
    event.preventDefault();
    moveFrame(direction);
  });
  function buildChoices() {
    choices = Array.isArray(currentRound?.choices) ? currentRound.choices.slice() : [];
    fourChoices.replaceChildren();
    choices.forEach(id => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = displayLabel(byId[id]);
      b.addEventListener("click", () => answer(id));
      fourChoices.appendChild(b);
    });
  }
  function timelineSortedIds() {
    return (currentRound?.timelineSolution || []).map(entry=>entry.token);
  }
  function timelineCanReorder() {
    return isTimeline() && !gameOver && !timelineRevealed && !remoteBusy;
  }
  function timelineAnimationDuration() {
    // Follow OS reduced-motion preference without changing the saved choice.
    if (typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return 0;
    return timelineDurations[timelineSpeed] || timelineDurations.slow;
  }
  function animateTimelineOrder(ordered,animate=true,fromRects=null) {
    // FLIP: capture *visual* positions, including a card under the pointer.
    // This avoids a flash back to the old grid position on pointer release.
    const oldRects=fromRects || new Map();
    if(animate && !fromRects)Array.from(timelineCards.children).forEach(card=>{
      if(card.dataset && card.getBoundingClientRect)
        oldRects.set(card.dataset.episode,card.getBoundingClientRect());
    });
    // Cancel any previous transition only after capturing the displayed
    // positions, so rapid successive drags continue smoothly.
    timelineMotionAnimations.forEach(animation=>{
      if(animation && animation.cancel)animation.cancel();
    });
    timelineMotionAnimations=[];
    timelineOrder=ordered.slice();
    const nodes=new Map(Array.from(timelineCards.children).map(el=>[el.dataset.episode,el]));
    for(const id of timelineOrder) {
      const card=nodes.get(id);
      if(card)timelineCards.appendChild(card);
    }
    // Clear the pointer transform only *after* recording the visual rectangle
    // and reflowing into the destination slot, then animate the difference.
    Array.from(timelineCards.children).forEach(card=>{card.style.transform="";});
    const duration=animate?timelineAnimationDuration():0;
    const animations=[];
    if(duration>0)Array.from(timelineCards.children).forEach(card=>{
      const before=oldRects.get(card.dataset.episode);
      if(!before||!card.getBoundingClientRect||!card.animate)return;
      const after=card.getBoundingClientRect();
      const dx=before.left-after.left,dy=before.top-after.top;
      if(Math.abs(dx)+Math.abs(dy)<2)return;
      const animation=card.animate(
        [{transform:"translate("+dx+"px,"+dy+"px)"},{transform:"translate(0,0)"}],
        {duration,easing:"cubic-bezier(.22,.72,.32,1)"});
      if(animation){
        timelineMotionAnimations.push(animation);
        if(animation.finished)animations.push(animation.finished.catch(()=>{}));
      }
    });
    if(!timelineRevealed)Array.from(timelineCards.children).forEach((card,i)=>{
      const caption=card.querySelector(".timeline-handle");
      if(caption)caption.textContent=(i+1)+" · Drag to reorder";
      card.setAttribute("aria-label","Position "+(i+1)+", drag to reorder");
    });
    return Promise.all(animations);
  }
  function moveTimelineCard(from,to,fromRects=null) {
    if(!timelineCanReorder()||from<0||to<0||
       from>=timelineOrder.length||to>=timelineOrder.length)return;
    const order=timelineOrder.slice();
    if(from!==to){
      const [moved]=order.splice(from,1);
      order.splice(to,0,moved);
    }
    timelineSelection=-1;
    // Animate even when dropped on the same slot: the dragged card should
    // settle from its release position rather than snap backward.
    animateTimelineOrder(order,true,fromRects);
  }
  function cancelTimelineDrag(card,preserveTransform=false) {
    if(!timelineDragging || timelineDragging.card!==card)return;
    if(!preserveTransform)card.style.transform="";
    card.classList.remove("dragging");
    Array.from(timelineCards.children).forEach(el=>el.classList.remove("drag-over"));
    timelineDragging=null;
    clearMemeDrop();
  }
  function updateTimelineEpisodeHint() {
    const available=gameFormat()==="episodeTimeline"&&!!currentRound
      &&!timelineRevealed&&!awaitingNext&&!gameOver;
    timelineEpisodeHint.hidden=!available;
    if(!available)return;
    const episode=currentRound.episodeHint;
    timelineShowEpisode.hidden=!!episode;
    timelineShowEpisode.disabled=false;
    timelineEpisodeName.hidden=!episode;
    timelineEpisodeName.textContent=episode&&byId[episode]
      ?"Episode: "+label(byId[episode]):"";
  }
  timelineShowEpisode.addEventListener("click",async()=>{
    if(gameFormat()!=="episodeTimeline"||!currentRound||!sessionId||
      timelineRevealed||gameOver||awaitingNext||remoteBusy||
      currentRound.episodeHint)return;
    const version=epoch,round=currentRound;
    timelineShowEpisode.disabled=true;
    try{
      const response=await requestGame("episodeHint");
      if(version!==epoch||round!==currentRound||gameFormat()!=="episodeTimeline")return;
      if(!byId[response.episode])throw new Error("Episode not found.");
      currentRound.episodeHint=response.episode;
      updateTimelineEpisodeHint();
    }catch(error){
      if(version===epoch&&round===currentRound){
        feedback.textContent=error.message||"Couldn't reveal the episode.";
      }
    }finally{
      if(version===epoch&&round===currentRound)timelineShowEpisode.disabled=false;
    }
  });
  let groupSlots=[],groupPool=[],groupSelected=null,groupDrag=null;
  function groupCardRects(){
    return new Map(Array.from(timelineCards.querySelectorAll(".group-card[data-token]")).map(node=>[node.dataset.token,node.getBoundingClientRect()]));
  }
  function animateGrouping(fromRects){
    const duration=timelineAnimationDuration();
    if(!fromRects||!duration)return;
    timelineCards.querySelectorAll(".group-card[data-token]").forEach(node=>{
      const before=fromRects.get(node.dataset.token);
      if(!before||!node.animate)return;
      const after=node.getBoundingClientRect(),dx=before.left-after.left,dy=before.top-after.top;
      if(Math.abs(dx)+Math.abs(dy)<2)return;
      node.animate([{transform:"translate3d("+dx+"px,"+dy+"px,0)"},{transform:"translate3d(0,0,0)"}],
        {duration,easing:"cubic-bezier(.22,.72,.32,1)"});
    });
  }
  function clearGroupDrag(){
    if(!groupDrag)return;
    const {card,pointerId}=groupDrag;
    groupDrag=null;
    card.classList.remove("dragging");
    card.style.transform="";
    timelineCards.querySelectorAll(".drag-over").forEach(node=>node.classList.remove("drag-over"));
    if(card.hasPointerCapture?.(pointerId))card.releasePointerCapture(pointerId);
    clearMemeDrop();
  }
  function groupDropTarget(x,y,drag){
    const inside=r=>x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom;
    return drag.targets.find(target=>inside(target.rect))||
      (drag.pool&&inside(drag.pool.rect)?drag.pool:null);
  }
  function renderGrouping(revealed=false,correct=false,preserve=false){
    const pairs=gameFormat()==="endTagPairs",size=pairs?2:4,count=pairs?4:3;
    if(!revealed&&!preserve){groupSlots=Array(size*count).fill(null);groupPool=timelineOrder.slice();groupSelected=null;timelineRevealed=false;}
    clearGroupDrag();
    timelineCards.replaceChildren();
    timelineEpisodeHint.hidden=true;
    timelineInstruction.textContent=revealed?(correct?"Correct groups!":"Correct solution:"):
      pairs?"Drag each episode screenshot and its end tag into the same group.":"Drag scenes into three groups and order them: beginning, middle, end, end tag.";
    timelineBoard.classList.toggle("solved",revealed&&correct);
    timelineBoard.classList.toggle("incorrect",revealed&&!correct);
    timelineSubmit.hidden=false;
    timelineSubmit.disabled=!revealed&&groupSlots.some(x=>!x);
    timelineSubmit.textContent=revealed?(gameOver?"Play again":"Next round →"):"Check groups";
    const place=(token,index,fromRects=null)=>{
      if(revealed||remoteBusy||!timelineCanReorder()||!token)return;
      const from=groupSlots.indexOf(token),old=groupSlots[index];
      if(from===index)return;
      if(from>=0)groupSlots[from]=old;
      else{groupPool=groupPool.filter(id=>id!==token);if(old)groupPool.push(old);}
      groupSlots[index]=token;groupSelected=null;renderGrouping(false,false,true);animateGrouping(fromRects);
    };
    const unplace=(token,fromRects=null)=>{
      const from=groupSlots.indexOf(token);
      if(from>=0){groupSlots[from]=null;groupPool.push(token);}
      groupSelected=null;renderGrouping(false,false,true);animateGrouping(fromRects);
    };
    const card=(token,index=-1)=>{
      const b=document.createElement("button");b.type="button";b.className="group-card";
      b.classList.toggle("selected",!!token&&groupSelected===token);
      if(token)b.dataset.token=token;
      if(index>=0)b.dataset.slot=String(index);
      if(token){const img=document.createElement("img");img.src=currentRound.timelineImages[token];img.alt="Community screenshot";img.draggable=false;b.appendChild(img);}
      else{b.textContent=pairs?"Drop image":["Beginning","Middle","End","End tag"][index%size];}
      if(revealed)b.setAttribute("aria-disabled","true");
      b.setAttribute("aria-label",token?"Select screenshot":("Place screenshot in group "+(Math.floor(index/size)+1)+", slot "+(index%size+1)));
      if(!revealed){
        b.draggable=false;
        b.addEventListener("dragstart",ev=>ev.preventDefault());
        const select=()=>{
          if(remoteBusy||timelineRevealed)return;
          if(index>=0&&groupSelected&&groupSelected!==token){place(groupSelected,index);return;}
          if(token){if(groupSelected===token&&index>=0){unplace(token);return;}groupSelected=groupSelected===token?null:token;renderGrouping(false,false,true);}
        };
        // Pointer capture keeps the real card under the finger/mouse.
        if(token){
          b.addEventListener("pointerdown",ev=>{
            if(!timelineCanReorder()||ev.button!==0||groupDrag)return;
            ev.preventDefault();
            const targets=Array.from(timelineCards.querySelectorAll("[data-slot]")).map(node=>({node,index:Number(node.dataset.slot),rect:node.getBoundingClientRect()}));
            const pool=timelineCards.querySelector(".group-pool");
            groupDrag={card:b,token,pointerId:ev.pointerId,startX:ev.clientX,startY:ev.clientY,active:false,targets,
              pool:pool?{node:pool,rect:pool.getBoundingClientRect()}:null};
            b.setPointerCapture?.(ev.pointerId);
          });
          b.addEventListener("pointermove",ev=>{
            const drag=groupDrag;
            if(!drag||drag.card!==b||drag.pointerId!==ev.pointerId||!timelineCanReorder())return;
            ev.preventDefault();
            const dx=ev.clientX-drag.startX,dy=ev.clientY-drag.startY;
            if(Math.hypot(dx,dy)>5)drag.active=true;
            if(!drag.active)return;
            b.classList.add("dragging");
            b.style.transform="translate3d("+dx+"px,"+dy+"px,0)";
            highlightMemeDrop(b.querySelector("img"));
            const target=groupDropTarget(ev.clientX,ev.clientY,drag);
            timelineCards.querySelectorAll(".drag-over").forEach(node=>node.classList.remove("drag-over"));
            if(target&&target.node!==b)target.node.classList.add("drag-over");
          });
          b.addEventListener("pointerup",ev=>{
            const drag=groupDrag;
            if(!drag||drag.card!==b||drag.pointerId!==ev.pointerId)return;
            ev.preventDefault();
            const target=groupDropTarget(ev.clientX,ev.clientY,drag),active=drag.active;
            if(active)b.style.transform="translate3d("+(ev.clientX-drag.startX)+"px,"+(ev.clientY-drag.startY)+"px,0)";
            const memeHit=active&&memeDropHit(b.querySelector("img"));
            const fromRects=active?groupCardRects():null;
            clearGroupDrag();
            if(memeHit){importMemeFrame(b.querySelector("img"));return;}
            if(!timelineCanReorder())return;
            if(!active){select();return;}
            if(target&&Number.isInteger(target.index)&&target.index!==index)place(token,target.index,fromRects);
            else if(target&&target===drag.pool&&index>=0)unplace(token,fromRects);
            else animateGrouping(fromRects);
          });
          b.addEventListener("pointercancel",()=>{if(groupDrag?.card===b)clearGroupDrag();});
          b.addEventListener("lostpointercapture",()=>{if(groupDrag?.card===b)clearGroupDrag();});
        }
        // Empty slots accept a tap; keyboard activation also works for cards.
        b.addEventListener("click",ev=>{if(!token||ev.detail===0)select();});
      }
      return b;
    };
    if(!revealed){
      const pool=document.createElement("div");pool.className="group-pool";
      pool.setAttribute("aria-label","Unassigned screenshots");
      groupPool.forEach(id=>pool.appendChild(card(id)));
      timelineCards.appendChild(pool);
    }
    const groups=document.createElement("div");groups.className="group-targets";
    for(let n=0;n<count;n++){
      const group=document.createElement("section");group.className="group-target";
      const title=document.createElement("h3");const ep=currentRound.timelineAnswerLabels?.[groupSlots[n*size]];
      title.textContent=revealed&&byId[ep]?label(byId[ep]):"Group "+(n+1);
      group.appendChild(title);
      const slots=document.createElement("div");slots.className="group-slots";slots.style.gridTemplateColumns="repeat("+size+",minmax(0,1fr))";
      for(let k=0;k<size;k++)slots.appendChild(card(groupSlots[n*size+k],n*size+k));
      group.appendChild(slots);groups.appendChild(group);
    }
    timelineCards.appendChild(groups);
  }
  function renderTimeline() {
    clearGroupDrag();
    timelineBoard.classList.toggle("grouping-board",isGrouping());
    if(isGrouping()){renderGrouping();return;}
    timelineCards.replaceChildren();
    timelineRevealed=false;
    timelineDragging=null;
    timelineInstruction.textContent=gameFormat()==="episodeTimeline"
      ?"All three screenshots are from the same episode. Drag the scenes into beginning, middle and end order."
      :"Drag any part of a card into broadcast order, then release it over another position.";
    timelineBoard.classList.remove("solved","incorrect","reordering");
    timelineSubmit.hidden=false;
    timelineSubmit.disabled=false;
    timelineSubmit.textContent="Check order";
    updateTimelineEpisodeHint();
    timelineOrder.forEach((id,i)=>{
      const card=document.createElement("button");
      card.type="button";
      card.className="timeline-card";
      card.dataset.episode=id;
      card.draggable=false;
      card.setAttribute("aria-label","Position "+(i+1)+", drag to reorder; use Alt+arrows with keyboard");
      const img=document.createElement("img");
      const stored=currentRound.timelineImages[id];
      img.src=stored;
      img.alt=gameFormat()==="episodeTimeline"?"Scene from the same Community episode":"Unknown Community episode screenshot";
      img.draggable=false;
      img.setAttribute("draggable","false");
      const caption=document.createElement("span");
      caption.className="timeline-handle";
      caption.textContent=(i+1)+" · Drag to reorder";
      card.appendChild(img);card.appendChild(caption);
      // Prevent native image dragging and selection; pointer gestures handle
      // the *whole* button, including the image itself.
      card.addEventListener("dragstart",event=>event.preventDefault());
      img.addEventListener("dragstart",event=>event.preventDefault());
      card.addEventListener("pointerdown",event=>{
        if(!timelineCanReorder()||event.button!==0)return;
        event.preventDefault();
        const rects=Array.from(timelineCards.children).map(node=>node.getBoundingClientRect());
        timelineDragging={
          id,card,pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,
          active:false,rects
        };
        if(card.setPointerCapture)card.setPointerCapture(event.pointerId);
      });
      card.addEventListener("pointermove",event=>{
        const drag=timelineDragging;
        if(!drag||drag.card!==card||drag.pointerId!==event.pointerId||
           !timelineCanReorder())return;
        event.preventDefault();
        const dx=event.clientX-drag.startX,dy=event.clientY-drag.startY;
        if(Math.hypot(dx,dy)>5)drag.active=true;
        if(!drag.active)return;
        card.classList.add("dragging");
        // Unlike the old implementation, the real card follows the pointer.
        card.style.transform="translate3d("+dx+"px,"+dy+"px,0)";
        highlightMemeDrop(img);
        const index=drag.rects.findIndex(r=>
          event.clientX>=r.left&&event.clientX<=r.right&&
          event.clientY>=r.top&&event.clientY<=r.bottom);
        Array.from(timelineCards.children).forEach((node,i)=>
          node.classList.toggle("drag-over",i===index&&node!==card));
      });
      card.addEventListener("pointerup",event=>{
        const drag=timelineDragging;
        if(!drag||drag.card!==card||drag.pointerId!==event.pointerId)return;
        event.preventDefault();
        const active=drag.active;
        if(active)card.style.transform="translate3d("+(event.clientX-drag.startX)+"px,"+(event.clientY-drag.startY)+"px,0)";
        if(active&&memeDropHit(img)){
          cancelTimelineDrag(card);importMemeFrame(img);return;
        }
        const from=timelineOrder.indexOf(id);
        const position=drag.rects.findIndex(r=>
          event.clientX>=r.left&&event.clientX<=r.right&&
          event.clientY>=r.top&&event.clientY<=r.bottom);
        if(active) {
          // Read all cards before clearing the pointer transform. The dragged
          // card's rectangle now reflects exactly where it was released.
          const releaseRects=new Map(Array.from(timelineCards.children).map(node=>
            [node.dataset.episode,node.getBoundingClientRect()]));
          cancelTimelineDrag(card,true);
          moveTimelineCard(from,position>=0?position:from,releaseRects);
        } else {
          cancelTimelineDrag(card);
        }
      });
      card.addEventListener("pointercancel",()=>cancelTimelineDrag(card));
      // Keyboard accessibility without accidental click-to-select behavior.
      card.addEventListener("keydown",event=>{
        if(!timelineCanReorder()||!event.altKey||
           (event.key!=="ArrowLeft"&&event.key!=="ArrowRight"))return;
        event.preventDefault();
        moveTimelineCard(timelineOrder.indexOf(id),
          timelineOrder.indexOf(id)+(event.key==="ArrowRight"?1:-1));
        card.focus();
      });
      timelineCards.appendChild(card);
    });
  }
  async function revealTimelineInPlace(correct) {
    if(isGrouping()){
      timelineRevealed=true;
      const submitted=groupSlots.slice();
      const solution=timelineSortedIds();
      groupSlots=solution;groupPool=[];groupSelected=null;
      renderGrouping(true,correct);
      if(!correct){
        const size=gameFormat()==="endTagPairs"?2:4;
        const solutions=[];
        for(let i=0;i<solution.length;i+=size)solutions.push(solution.slice(i,i+size));
        const review=document.createElement("div");review.className="group-review";
        const heading=document.createElement("h3");heading.textContent="Your answer";review.appendChild(heading);
        const legend=document.createElement("p");legend.textContent="Green: correct · Yellow: wrong position · Red: wrong episode";review.appendChild(legend);
        const groups=document.createElement("div");groups.className="group-targets";
        for(let n=0;n<submitted.length;n+=size){
          const row=submitted.slice(n,n+size);
          const ranked=solutions.map(g=>({g,score:row.filter(t=>g.includes(t)).length})).sort((a,b)=>b.score-a.score);
          const expected=ranked[0]?.g||[];
          const group=document.createElement("section");group.className="group-target";
          const title=document.createElement("h3");title.textContent="Group "+(n/size+1);group.appendChild(title);
          const slots=document.createElement("div");slots.className="group-slots";slots.style.gridTemplateColumns="repeat("+size+",minmax(0,1fr))";
          row.forEach((token,k)=>{
            const cell=document.createElement("div");cell.className="group-review-cell";
            const state=!expected.includes(token)?"wrong":size===2||expected[k]===token?"right":"position";
            cell.dataset.result=state;
            if(token){const img=document.createElement("img");img.src=currentRound.timelineImages[token];img.alt="Community screenshot";cell.appendChild(img);}
            const labelNode=document.createElement("span");
            const actual=solutions.find(g=>g.includes(token));
            const episode=currentRound.timelineAnswerLabels?.[token];
            labelNode.textContent=(byId[episode]?label(byId[episode]):"Unknown")+" · "+(size===4?["Beginning","Middle","End","End tag"][actual?.indexOf(token)]||"Unknown":"");
            cell.appendChild(labelNode);slots.appendChild(cell);
          });
          group.appendChild(slots);groups.appendChild(group);
        }
        review.appendChild(groups);
        const title=document.createElement("h3");title.textContent="Correct solution — left to right";
        timelineCards.prepend(review,title);
        timelineInstruction.textContent="Review your answer and the correct solution.";
      }
      return;
    }
    timelineRevealed=true;
    updateTimelineEpisodeHint();
    timelineDragging=null;
    timelineSelection=-1;
    const version=++timelineRevealVersion;
    const actual=timelineSortedIds();
    const needsReorder=!actual.every((id,i)=>id===timelineOrder[i]);
    timelineSubmit.disabled=true;
    timelineBoard.classList.remove("solved","incorrect");
    if(needsReorder) {
      timelineBoard.classList.add("reordering");
      timelineInstruction.textContent=gameFormat()==="episodeTimeline"
        ?"Moving the scenes into their correct chronological order…"
        :"Moving the cards into the correct broadcast order…";
      // First let every card reach its proper position.
      await animateTimelineOrder(actual,true);
    }
    if(version!==timelineRevealVersion||!isTimeline())return;
    timelineBoard.classList.remove("reordering");
    if(gameFormat()==="episodeTimeline"){
      const episode=currentRound?.id && byId[currentRound.id]
        ?label(byId[currentRound.id]):"the episode";
      timelineInstruction.textContent=correct
        ?"Perfect! These scenes from "+episode+" are in chronological order."
        :"This was the correct scene order in "+episode+".";
    }else{
      timelineInstruction.textContent=correct
        ?"Perfect! You placed the episodes in the correct order."
        :"This was the correct broadcast order.";
    }
    const popDuration=timelineAnimationDuration()===0?0:
      correct ? 90 : Math.max(130,Math.min(360,Math.round(timelineAnimationDuration()*.27)));
    // Show one answer at a time, deliberately left-to-right, only after
    // the positions have settled. Wrong answers turn red, never green.
    for(let i=0;i<timelineCards.children.length;i++) {
      if(version!==timelineRevealVersion||!isTimeline())return;
      const card=timelineCards.children[i];
      card.disabled=true;
      const scene=gameFormat()==="episodeTimeline"?["Beginning","Middle","End"][i]
        :label(byId[currentRound.timelineAnswerLabels[actual[i]]]);
      card.setAttribute("aria-label","Position "+(i+1)+": "+scene);
      const caption=card.querySelector(".timeline-handle");
      if(caption) {
        caption.className="timeline-answer";
        caption.textContent=scene;
      }
      card.classList.add(correct?"is-solved":"is-incorrect");
      if(caption && popDuration>0 && caption.animate){
        const animation=caption.animate([
          {opacity:0,transform:"translateY(15px) scale(.87)"},
          {opacity:1,transform:"translateY(0) scale(1)"}
        ],{duration:popDuration,easing:"cubic-bezier(.2,1.4,.35,1)",fill:"both"});
        if(animation && animation.finished)await animation.finished.catch(()=>{});
      }
    }
    if(version!==timelineRevealVersion||!isTimeline())return;
    timelineBoard.classList.add(correct?"solved":"incorrect");
    timelineSubmit.hidden=false;
    timelineSubmit.disabled=false;
    timelineSubmit.textContent=gameOver?"Play again":gameFormat()==="episodeTimeline"?"Next episode →":"Next timeline →";
  }
  timelineSubmit.addEventListener("click",()=>{
    if(!isTimeline())return;
    if(gameOver){
      if(!timelineSubmit.disabled)resetGame(true);
      return;
    }
    if(timelineRevealed){
      if(timelineSubmit.disabled)return;
      timelineSubmit.textContent="Check order";
      timelineSubmit.disabled=false;
      timelineSubmit.hidden=false;
      createRound();
      return;
    }
    if(isGrouping()&&groupSlots.some(x=>!x))return;
    answer(isGrouping()?groupSlots.slice():timelineOrder.slice());
  });
  function isOne110Victory() {
    return challenge==="one110"&&score===playable.length&&answered===playable.length;
  }
  function playOne110Celebration(confetti,soundId) {
    const colors=["#ffdb83","#fff1c2","#e4a247","#79c6be"];
    for(let i=0;i<36;i++){
      const piece=document.createElement("span");
      piece.style.setProperty("--left",((i+.5)/36*100)+"%");
      piece.style.setProperty("--color",colors[i%colors.length]);
      piece.style.setProperty("--delay",(i%7)*65+"ms");
      piece.style.setProperty("--drift",((i%5)-2)*24+"px");
      piece.style.setProperty("--spin",(i%2===0?1:-1)*420+"deg");
      confetti.append(piece);
    }
    sounds?.finish(true,soundId);
  }
  function finishOne110(celebrate=true) {
    gameOver=true;
    updateProgress();
    challengeTools.hidden=true;
    frameViewer.hidden=true;
    form.hidden=true;
    feedback.classList.remove("is-wrong","is-correct");
    feedback.textContent="";
    closeSuggestions();

    boardMode="challenge:one110";
    boardScore=score;
    one110Claim.hidden=boardAlreadySubmitted;
    one110VictoryStatus.textContent=boardAlreadySubmitted?"You're in the 110 Club!":"";
    one110Victory.hidden=false;

    const key="community-guesser-one110-victory:"+sessionId;
    let celebrated=false;
    try{
      celebrated=localStorage.getItem(key)==="yes";
      if(!celebrated&&activeView==="game")localStorage.setItem(key,"yes");
    }catch(_){}
    if(celebrate&&!celebrated&&activeView==="game"){
      playOne110Celebration(one110Confetti,sessionId);
      one110VictoryTitle.focus({preventScroll:true});
      one110Victory.scrollIntoView({block:"start"});
    }
    loadOne110Hall({reset:true,register:!boardAlreadySubmitted});
  }
  function finishGame(message, finalScore = score) {
    gameOver = true;
    // On a loss, restore the original in the existing viewer for every
    // mode with distortion (including Progressive Reveal and custom mixes).
    if ((message.startsWith("Game over") || revealAfterGuess) && (revealEnabled() || distortedEnabled())) {
      showUnmodifiedAnswer = true;
      if(revealEnabled())revealStage = 5;
      displayFrame();
    }
    input.disabled = true;
    fourChoices.querySelectorAll("button").forEach(b=>b.disabled=true);
    timelineSubmit.disabled = true;
    // Keep the replay action in the same place as the original large Guess
    // button. Four Choices uses that same space after the choices close;
    // Timeline uses its existing Check order button after the reveal.
    restart.hidden = true;
    if (!isTimeline()) {
      if (fourEnabled()) {
        fourChoices.hidden = true;
        textAnswer.hidden = false;
        textAnswer.classList.add("replay-only");
      }
      button.hidden = false;
      button.disabled = false;
      button.textContent = "Play again";
    }
    feedback.classList.toggle("is-wrong", message.startsWith("Game over"));
    feedback.classList.toggle("is-correct", !message.startsWith("Game over"));
    feedback.textContent = message;
    closeSuggestions();
    if (!fourEnabled() && !isTimeline()) button.disabled = false;
    if (challenge !== "daily" && challenge !== "communityle") {
      if(isTimeline()){
        // Show the corrected timeline in the same three cards.
        revealTimelineInPlace(!message.startsWith("Game over"));
      }
      // Other modes already display the answer next to the existing image.
      if(challenge==="one110")updateProgress();
      else if(challenge!=="custom")checkBoard(finalScore);
    }
  }
  function finishDaily() {
    gameOver = true;
    frameViewer.hidden = true;
    revealControls.hidden = true;
    textAnswer.hidden = true;
    fourChoices.hidden = true;
    const summary = "Daily Challenge complete: " + score + " / 5 correct. Come back tomorrow for the next challenge.";
    feedback.textContent = summary;
    progressDetail.textContent = dailyDate() + " · 5 / 5 completed";
    restart.hidden = true;
    showDailyAnswerReveal();
    dailyResultAction.hidden=false;
    const viewedKey="community-guesser-daily-result-viewed:"+sessionId;
    let alreadyViewed=false;
    try{alreadyViewed=localStorage.getItem(viewedKey)==="yes";}catch(_){}
    if(!alreadyViewed){
      try{localStorage.setItem(viewedKey,"yes");}catch(_){}
      openDailyResult();
    }
  }
  function advance() {
    if (gameOver) return;
    awaitingNext = false;
    showUnmodifiedAnswer = false;
    createRound();
  }
  function pauseAfterWrongAnswer(message) {
    awaitingNext = true;
    showUnmodifiedAnswer = true;
    input.disabled = true;
    closeSuggestions();
    if (revealEnabled()) revealStage = 5;
    displayFrame();
    // Reuse the existing Guess button for Next, including custom Four Choices.
    if (fourEnabled()) {
      fourChoices.hidden = true;
      textAnswer.hidden = false;
    }
    textAnswer.classList.add("replay-only");
    button.hidden = false;
    button.disabled = false;
    button.textContent = "Next →";
    feedback.classList.add("is-wrong");
    feedback.classList.remove("is-correct");
    feedback.textContent = message;
    updateProgress();
  }
  function pauseAfterCorrectAnswer(message) {
    awaitingNext = true;
    showUnmodifiedAnswer = true;
    input.disabled = true;
    closeSuggestions();
    if (revealEnabled()) revealStage = 5;
    displayFrame();
    if (fourEnabled()) {
      fourChoices.hidden = true;
      textAnswer.hidden = false;
    }
    textAnswer.classList.add("replay-only");
    button.hidden = false;
    button.disabled = false;
    button.textContent = "Next →";
    feedback.classList.remove("is-wrong");
    feedback.classList.add("is-correct");
    feedback.textContent = message;
    updateProgress();
  }
  async function answer(value, correction = "") {
    if(refreshDailyAtBoundary())return;
    if(gameOver||awaitingNext||!currentRound||remoteBusy||!sessionId)return;
    if(challenge==="communityle"){
      if(typeof value!=="string"||!byId[value])return;
      if(communityleHistory.includes(value)){
        feedback.textContent="You already guessed that episode.";
        return;
      }
    }
    const version=epoch,accountVersion=highScoreAccountVersion;
    let startedNextRound=false;
    remoteBusy=true;button.disabled=true;timelineSubmit.disabled=true;
    fourChoices.querySelectorAll("button").forEach(b=>b.disabled=true);
    try{
      const guess=isGrouping()?groupSlots.slice():isTimeline()?timelineOrder.slice():value;
      const result=await requestGame("guess",{guess,autoNext:!isTimeline() && !pauseForOriginalAfterGuess()});
      failedOperation=null;retryGame.hidden=true;
      if(version!==epoch)return;
      score=result.score;answered=result.answered;lives=result.lives;
      const wonOne110=result.finished&&isOne110Victory();
      if(!wonOne110)sounds?.answer(result.correct === true, {finalRankedAnswer:result.finished &&
        !["daily", "communityle", "custom", "one110"].includes(challenge)});
      if(hideSolvedEnabled()&&Array.isArray(result.solvedEpisodes))
        solvedEpisodes=new Set(result.solvedEpisodes);
      // Re-enable round advancement after the acknowledged server response.
      remoteBusy=false;
      scoreEl.textContent=String(score);setHigh(result,accountVersion);
      if(wonOne110){
        finishOne110();
        return;
      }
      currentRound.id=result.answer||null;
      if(isTimeline()){
        currentRound.timelineSolution=result.timelineSolution||[];
        currentRound.timelineAnswerLabels=Object.fromEntries(
          (result.timelineSolution||[]).map(item=>[item.token,item.episode]));
      }
      button.disabled=false;timelineSubmit.disabled=false;
      if(result.autoAdvanced){
        // The server returned the next protected frame with the guess result:
        // no second game API round-trip or unnecessary loading screen.
        selected=null;input.value="";currentFrame=0;
        closeSuggestions();
        textAnswer.classList.remove("replay-only");
        applyServerRound(result,accountVersion);
        feedback.textContent="Correct! Score: "+score;
        if(autoFocusInput&&!gameOver&&!textAnswer.hidden)input.focus();
        return;
      }
      if(challenge==="communityle"){
        communityleHistory=(result.guesses||[]).map(g=>g.id);
        communityleHints=Object.fromEntries((result.guesses||[]).map(g=>[g.id,g.hints]));
        communityleCompleted=result.finished;
        if(result.finished)communityleSolution.id=result.answer;
        renderCommunityle();
        input.value="";selected=null;closeSuggestions();
        if(result.finished){
          communityleBadgeUnlock.hidden=!result.dailyBadgeUnlocked;
          finishCommunityle();
          return;
        }
        displayFrame();
        const hints=communityleHint(value);
        const summary=(hints[0]==="correct"?"Season correct. ":
          hints[0]==="present"?"Season number belongs in the episode position. ":
          "Season number absent. ")+
          (hints[1]==="correct"?"Episode number correct. ":
            hints[1]==="present"?"Episode number belongs in the season position. ":
            "Episode number absent. ");
        feedback.textContent=summary+"The picture is clearer now.";
        if(autoFocusInput)input.focus();
        return;
      }
      if(challenge==="daily"){
        dailyPlan=(result.history||[]).map(h=>({id:h.id,url:h.url}));
        dailyAnswers=(result.history||[]).map(h=>h.correct);
        dailyGuesses=(result.history||[]).map(h=>h.guess);
        if(result.finished){
          dailyBadgeUnlock.hidden=!result.dailyBadgeUnlocked;
          finishDaily();
          return;
        }
        if(!result.correct)pauseAfterWrongAnswer(
          "Wrong! Correct answer: "+label(byId[result.answer])+".");
        else{
          startedNextRound=true;
          createRound();
          feedback.textContent="Correct! Next screenshot.";
        }
        return;
      }
      if(isTimeline()&&result.finished){finishGame("Game over! "+(isGrouping()?"Review the correct groups.":"Review the correct order.")+" · Final score: "+score+".",score);return;}
      if(isTimeline()&&!result.correct){awaitingNext=true;revealTimelineInPlace(false);feedback.textContent="Wrong! "+lives+" lives left.";updateProgress();return;}
      if(result.correct){
        if(isTimeline()){
          awaitingNext=true;
          revealTimelineInPlace(true);
          timelineSubmit.hidden=false;
          timelineSubmit.textContent=isGrouping()?"Next round →":gameFormat()==="episodeTimeline"?"Next episode →":"Next timeline →";
          feedback.textContent="Correct! Score: "+score+". Review the solution before continuing.";
          return;
        }
        if(result.finished){
          finishGame("Challenge complete! All selected episodes have been played.");
          return;
        }
        if(pauseForOriginalAfterGuess()){
          pauseAfterCorrectAnswer("Correct! Score: "+score+".");
          return;
        }
        startedNextRound=true;
        advance();
        feedback.textContent="Correct! Score: "+score;
        if(autoFocusInput&&!gameOver&&!textAnswer.hidden)input.focus();
        return;
      }
      if(challenge==="custom"&&!result.finished&&lives>0){
        pauseAfterWrongAnswer("Wrong! Correct answer: "+label(byId[result.answer])+
          ". "+lives+" "+(lives===1?"life":"lives")+" left.");
        return;
      }
      const explanation=isTimeline()?"The timeline was rearranged into the correct order.":
        "Correct answer: "+label(byId[result.answer]);
      finishGame("Game over! "+explanation+" · Final score: "+score+".",score);
    }catch(error){
      if(version===epoch){
        if(error.restartGame){resetGame(true);return;}
        failedOperation={kind:"guess",value,answered,
          guesses:communityleHistory.length};
        showServerFailure(error);
      }
    }finally{
      if(version===epoch&&!startedNextRound)remoteBusy=false;
    }
  }

  function resolveInput() {
    const matches = search(input.value, true);
    const candidate = selected && matches.some(ep=>ep.id===selected.id)
      ?selected:(matches.length === 1 ? matches[0] : null);
    if (!candidate || (challenge === "custom" && !customSeasons.includes(seasonNumber(candidate)))) {
      feedback.textContent = "Select an episode from the list.";
      return;
    }
    answer(candidate.id);
  }
  form.addEventListener("submit", event => {
    event.preventDefault();
    if(refreshDailyAtBoundary())return;
    if (awaitingNext) { advance(); return; }
    if (gameOver && challenge !== "daily" && challenge !== "communityle") { resetGame(true); return; }
    if (fourEnabled() || isTimeline() || gameOver) return;
    resolveInput();
  });
  // Legacy standalone replay control is kept hidden for compatibility.
  restart.addEventListener("click", () => { if (challenge !== "daily") resetGame(true); });
  // Enter activates Next after a wrong round or Play again after a loss,
  // even if the disabled answer input caused keyboard focus to move away.
  document.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.repeat || (!gameOver && !awaitingNext) ||
        challenge === "communityle" || !one110Victory.hidden || one110Celebration.open ||
        event.altKey || event.ctrlKey || event.metaKey ||
        menu.classList.contains("open") || activeView !== "game") return;
    const target = event.target;
    if (target && target.closest && target.closest(
      "input:not(#episode-input), textarea, select, [contenteditable=true], a, button:not(#guess-btn):not(#timeline-submit)"
    )) return;
    if (awaitingNext) {
      event.preventDefault();
      if(remoteBusy)return;
      focusInputAfterReplay=true;
      advance();
      window.scrollTo({top:0,behavior:"instant"});
      return;
    }
    if (challenge === "daily") return;
    if (isTimeline() && (timelineSubmit.disabled || timelineSubmit.hidden)) return;
    event.preventDefault();
    resetGame(true);
  });
  // First click only focuses the field. A subsequent click while it is
  // already focused explicitly opens the full episode picker.
  input.addEventListener("pointerdown", () => {
    inputWasFocusedOnPointerDown = document.activeElement === input;
  });
  input.addEventListener("focus", () => {
    // Do not open the full catalogue from focus (including auto-focus).
  });
  input.addEventListener("click", () => {
    if (gameOver) return;
    window.COMMUNITY_PLAY_VIEWPORT?.fit(frameViewer,input,{smooth:true});
    if (inputWasFocusedOnPointerDown && !input.value.trim()) {
      fullEpisodeListOpened = true;
      renderSuggestions();
    }
    inputWasFocusedOnPointerDown = false;
  });
  window.visualViewport?.addEventListener("resize", () => {
    if(activeView==="game"&&document.activeElement===input&&!input.disabled)
      window.COMMUNITY_PLAY_VIEWPORT?.fit(frameViewer,input);
  });
  input.addEventListener("input", () => {
    selected = null; feedback.textContent = "";
    if (input.value.trim()) {
      renderSuggestions();
    } else if (fullEpisodeListOpened && showOnFocus) {
      renderSuggestions();
    } else {
      closeSuggestions();
    }
  });
  input.addEventListener("keydown", event => {
    if (event.key === "Escape") { closeSuggestions(); return; }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (suggestions.hidden) renderSuggestions();
      if (!visible.length) return;
      if (highlighted === -1 && event.key === "ArrowUp") highlight(visible.length - 1);
      else highlight(highlighted + (event.key === "ArrowDown" ? 1 : -1));
    } else if (event.key === "Enter" && !suggestions.hidden && highlighted >= 0) {
      event.preventDefault(); choose(visible[highlighted]);
    }
  });
  document.addEventListener("pointerdown", event => {
    if (!event.target.closest(".search-wrap")) closeSuggestions();
  });
  restoreRoute();
  // Also refresh without a page reload if the tab stays open over 06:00.
  // In background tabs browser timers may be suspended; visibility/focus
  // triggers an immediate check on return.
  if(typeof window.setInterval==="function")
    window.setInterval(refreshDailyAtBoundary,10000);
  if(typeof document.addEventListener==="function")
    document.addEventListener("visibilitychange",()=>{
      if(!document.hidden)refreshDailyAtBoundary();
    });
  if(typeof window.addEventListener==="function")
    window.addEventListener("focus",()=>{
      refreshDailyAtBoundary();
      if(activeView==="game")void refreshAccountHighScore();
    });
})();
