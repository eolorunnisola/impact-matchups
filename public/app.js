const videos = [...document.querySelectorAll(".lineups video")];
const motion = document.querySelector("#motion");
const motionText = document.querySelector("#motion-label");
const next = document.querySelector("#next");
const previous = document.querySelector("#previous");
const matchupView = document.querySelector("#matchup-view");
const homeView = document.querySelector("#home-view");
const questionsView = document.querySelector("#questions-view");
const matchupHeading = document.querySelector("#matchup-heading");
const matchupContent = document.querySelector("#matchup-content");
const matchupPending = document.querySelector("#matchup-pending");
const matchupLoadStatus = document.querySelector("#matchup-load-status");
const retryMatchup = document.querySelector("#retry-matchup");
const matchupQuestion = document.querySelector("#matchup-question");
const scenarioBrief = document.querySelector("#scenario-brief");
const powerCards = [...document.querySelectorAll(".power-card")];
const dailyCard = document.querySelector("#daily-card");
const questionsList = document.querySelector("#questions");
const categoryChoices = document.querySelector("#category-choices");
const modeChoices = document.querySelector("#mode-choices");
const subcategoryChoices = document.querySelector("#subcategory-choices");
const mediaCredit = document.querySelector("#media-credit");
const careerChoice = modeChoices.querySelector('[data-mode="career"]');
const questionsTitle = document.querySelector("#questions-title");
const directoryContext = document.querySelector("#directory-context");
const directoryBack = document.querySelector("#directory-back");
const catalogStatus = document.querySelector("#catalog-status");
const catalogRetry = document.querySelector("#catalog-retry");
const profileDialog = document.querySelector("#profile-dialog");
const profileButtons = [...document.querySelectorAll("[data-profile]")];
const share = document.querySelector("#share");
const shareDialog = document.querySelector("#share-dialog");
const shareLink = document.querySelector("#share-link");
const shareStatus = document.querySelector("#share-status");
const copyLink = document.querySelector("#copy-link");
const retry = document.querySelector("#retry");
const status = document.querySelector("#status");
const total = document.querySelector("#total");
const tallyLabel = document.querySelector("#tally-label");
const voteButtons = [...document.querySelectorAll("[data-choice]")];
const contenders = voteButtons.map(button => button.closest(".contender"));
const resultRows = [...document.querySelectorAll("[data-result]")];
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const formatter = new Intl.NumberFormat("en");
const showVoteResults = document.body.dataset.voteResults !== "hidden";

let lineup;
let results;
let loadUrl;
let loading = false;
let submitting = false;
let pendingRead;
let matchupLoad;
let mediaController;
let revealFrame = 0;
let questionGroups;
let catalogLoading = false;
let directoryFade;
let matchupEntryFade;
let historyQueued = false;
let currentView;

function formatVotes(count) {
  return formatter.format(count) + (count === 1 ? " vote" : " votes");
}

function percentagesFor(counts) {
  const count = counts[0] + counts[1];
  const left = count ? Math.round(counts[0] / count * 100) : 0;
  return [left, count ? 100 - left : 0];
}

function renderTallies(counts, percentages, hasResults) {
  total.textContent = hasResults
    ? formatVotes(counts[0] + counts[1]) + " total"
    : loading ? "Loading votes…" : "Votes unavailable";
  percentages.forEach((percent, index) => {
    document.querySelector("#percent-" + index).textContent = percent + "%";
    document.querySelector("#count-" + index).textContent = formatVotes(counts[index]);
  });
}

function renderResults(animateFrom) {
  const counts = results?.counts ?? [0, 0];
  const percentages = percentagesFor(counts);
  const votingAvailable = Boolean(results && results.voting_available !== false);
  const hasVoted = votingAvailable && results.choice !== null;
  cancelAnimationFrame(revealFrame);
  revealFrame = 0;
  tallyLabel.textContent = hasVoted ? "Vote recorded" : "Community vote";
  voteButtons.forEach((button, index) => {
    const selected = hasVoted && results.choice === index;
    button.hidden = hasVoted;
    button.disabled = loading || !votingAvailable || submitting || hasVoted;
    button.textContent = "Vote " + (lineup?.people[index].name ?? "…");
    resultRows[index].hidden = !hasVoted;
    document.querySelector("#your-vote-" + index).hidden = !selected;
    contenders[index].classList.toggle("is-voted", selected);
    document.querySelector("#bar-" + index).style.width = (hasVoted ? percentages[index] : 0) + "%";
  });
  next.classList.toggle("primary", hasVoted);
  next.disabled = previous.disabled = share.disabled = !lineup || loading || submitting;
  profileButtons.forEach((button, index) => {
    button.disabled = loading || submitting || !lineup?.people[index].bio;
  });
  if (!showVoteResults || !animateFrom || reducedMotion.matches) {
    renderTallies(counts, percentages, votingAvailable);
    return;
  }

  const started = performance.now();
  const interpolate = (from, to, amount) => Math.round(from + (to - from) * amount);
  function tick(now) {
    const progress = Math.min(1, (now - started) / 560);
    const eased = 1 - (1 - progress) ** 3;
    renderTallies(
      counts.map((count, index) => interpolate(animateFrom[index], count, eased)),
      percentages.map(percent => interpolate(0, percent, eased)),
      true,
    );
    revealFrame = progress < 1 ? requestAnimationFrame(tick) : 0;
  }
  revealFrame = requestAnimationFrame(tick);
}

function setVoteStatus(message, announceOnly = false) {
  status.textContent = message;
  status.classList.toggle("sr-only", announceOnly);
}

function showStoredVote(state) {
  if (state.voting_available === false) {
    setVoteStatus("Voting is temporarily unavailable.");
  } else {
    setVoteStatus(state.choice === null ? "" : "Your vote is recorded.", true);
  }
}

async function request(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) {
    const error = new Error("Vote service unavailable");
    error.status = response.status;
    throw error;
  }
  return response.json();
}

async function refresh() {
  if (!lineup || loading || pendingRead || submitting || revealFrame) return;
  const controller = new AbortController();
  pendingRead = controller;
  try {
    const state = await request(ballotUrl(), { signal: controller.signal });
    if (controller.signal.aborted) return;
    results = state;
    retry.hidden = true;
    showStoredVote(state);
    renderResults();
  } catch {
    if (controller.signal.aborted) return;
    setVoteStatus("Couldn’t refresh voting.");
    retry.hidden = false;
  } finally {
    if (pendingRead === controller) pendingRead = null;
  }
}

async function submitVote(choice) {
  if (loading || !results || results.voting_available === false || submitting || results.choice !== null) return;
  const moveFocus = document.activeElement === voteButtons[choice];
  pendingRead?.abort();
  pendingRead = null;
  submitting = true;
  setVoteStatus("Recording your vote…");
  const before = results.counts;
  let recorded = false;
  renderResults();
  try {
    results = await request(ballotUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ choice }),
    });
    setVoteStatus("Your vote is recorded.", true);
    retry.hidden = true;
    recorded = true;
  } catch {
    setVoteStatus("Couldn’t confirm your vote. Try again.");
  } finally {
    submitting = false;
    renderResults(recorded ? before : undefined);
    if (recorded && moveFocus && !historyQueued) next.focus({ preventScroll: true });
    flushHistory();
  }
}

function ballotUrl() {
  return "/api/matchups/" + encodeURIComponent(lineup.id);
}

function activeVideos() {
  return videos.filter(video => !video.hidden);
}

function motionLabel() {
  const playable = activeVideos();
  motion.hidden = !playable.length;
  if (motion.disabled) return;
  if (playable.every(video => video.ended)) motionText.textContent = "Replay intro";
  else motionText.textContent = playable.some(video => !video.paused) ? "Pause intro" : "Play intro";
}

function waitForVideo(video, signal) {
  if (signal.aborted) return Promise.reject(signal.reason);
  if (video.error) return Promise.reject(video.error);
  if (video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const events = new AbortController();
    function finish(callback, value) {
      events.abort();
      callback(value);
    }
    video.addEventListener("canplay", () => finish(resolve), { signal: events.signal });
    video.addEventListener("error", () => finish(reject, video.error), { signal: events.signal });
    signal.addEventListener("abort", () => finish(reject, signal.reason), { signal: events.signal });
  });
}

async function playTogether(signal) {
  const playable = activeVideos();
  if (motion.disabled || !playable.length) return;
  motion.disabled = true;
  motionText.textContent = "Loading intro…";
  try {
    const ready = AbortSignal.any([signal, AbortSignal.timeout(6000)]);
    await Promise.all(playable.map(video => waitForVideo(video, ready)));
    if (signal.aborted) return;
    const time = playable.every(video => video.ended) ? 0 : Math.min(...playable.map(video => video.currentTime));
    for (const video of playable) {
      if (Math.abs(video.currentTime - time) > 0.06 || video.ended) video.currentTime = time;
    }
    await Promise.all(playable.map(video => video.play()));
  } catch {
    if (!signal.aborted) playable.forEach(video => video.pause());
  } finally {
    if (!signal.aborted) {
      motion.disabled = false;
      motionLabel();
    }
  }
}

function initialsFor(name) {
  return name.split(/\s+/).slice(0, 2).map(word => word[0]).join("");
}

async function revealPoster(image, standin, signal) {
  try {
    await image.decode();
  } catch {
    if (!signal.aborted) standin.hidden = false;
    return;
  }
  if (signal.aborted) return;
  image.hidden = false;
  if (canFade(image)) {
    image.animate({ opacity: [0, 1] }, { duration: 330, easing: "ease-out" });
  }
}

function setMedia(people, usesPosters) {
  mediaController?.abort();
  mediaController = new AbortController();
  const { signal } = mediaController;
  videos.forEach((video, slot) => {
    const person = people[slot];
    const image = document.querySelector("#portrait-" + slot);
    const standin = document.querySelector("#standin-" + slot);
    video.pause();
    video.hidden = !person.clip;
    video.setAttribute("aria-label", person.name + " lineup entrance");
    video.classList.toggle("mirrored", person.side !== "ensemble" && person.side !== (slot === 0 ? "left" : "right"));
    if (person.poster && reducedMotion.matches) video.poster = person.poster;
    else video.removeAttribute("poster");
    if (person.clip) video.src = person.clip;
    else {
      video.removeAttribute("src");
      video.load();
    }
    image.hidden = usesPosters || Boolean(person.clip) || !person.poster;
    if (person.poster) image.src = person.poster;
    else image.removeAttribute("src");
    image.alt = usesPosters ? person.name + " promotional poster" : person.name;
    standin.hidden = Boolean(person.clip || person.poster);
    document.querySelector("#monogram-" + slot).textContent = initialsFor(person.name);
    document.querySelector("#standin-name-" + slot).textContent = person.name;
    if (usesPosters && person.poster) revealPoster(image, standin, signal);
  });
  mediaCredit.hidden = !people.some(person => person.clip || person.poster);
  motion.disabled = false;
  motionLabel();
}

function setMediaCredit(lineup, usesPosters) {
  if (!usesPosters) {
    mediaCredit.textContent = lineup.scenario ? "AI-generated fictional characters" : "AI-generated likenesses";
    return;
  }
  mediaCredit.textContent = "Show artwork via ";
  const credits = new Map(lineup.people.map(person => [person.poster_credit.name, person.poster_credit.url]));
  for (const [name, url] of credits) {
    const link = document.createElement("a");
    link.textContent = name;
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    if (mediaCredit.querySelector("a")) mediaCredit.append(" · ");
    mediaCredit.append(link);
  }
}

function fadeMatchup(hidden) {
  if (reducedMotion.matches) {
    matchupView.classList.remove("fading");
    return Promise.resolve();
  }
  return new Promise(resolve => {
    const controller = new AbortController();
    function finish() {
      clearTimeout(timer);
      controller.abort();
      resolve();
    }
    const timer = setTimeout(finish, hidden ? 220 : 320);
    matchupView.addEventListener("transitionend", event => {
      if (event.target === matchupView && event.propertyName === "opacity") finish();
    }, { signal: controller.signal });
    matchupView.classList.toggle("fading", hidden);
  });
}

function preloadLineups(signal) {
  if (reducedMotion.matches) return Promise.resolve();
  const controller = new AbortController();
  const timeout = AbortSignal.timeout(900);
  const bounded = AbortSignal.any([signal, timeout, controller.signal]);
  return Promise.all(activeVideos().map(video => waitForVideo(video, bounded)))
    .catch(() => {})
    .finally(() => controller.abort());
}

function rotationUrl(params) {
  return "/api/rotation?" + new URLSearchParams(params);
}

function matchupAddress({ pair, topic, mode, round }) {
  const params = new URLSearchParams();
  if (pair) params.set("pair", pair);
  if (topic) params.set("topic", topic);
  if (mode) params.set("mode", mode);
  if (round) params.set("round", round);
  return "/matchups?" + params;
}

function stopMatchup() {
  mediaController?.abort();
  for (const video of videos) {
    video.pause();
    video.removeAttribute("src");
    video.load();
  }
  if (profileDialog.open) profileDialog.close();
  if (shareDialog.open) shareDialog.close();
  pendingRead?.abort();
  pendingRead = null;
  lineup = null;
  results = null;
  matchupHeading.hidden = matchupContent.hidden = true;
  renderResults();
}

function activateView(view) {
  if (currentView === view) return;
  if (currentView === matchupView) stopMatchup();
  if (currentView === questionsView) cancelDirectoryFade();
  currentView = view;
  for (const element of [homeView, questionsView, matchupView]) element.hidden = element !== view;
  homeView.classList.toggle("entering", view === homeView);
  document.title = view === homeView ? "Impact Matchups"
    : (view === questionsView ? "Questions" : "Matchup") + " | Impact Matchups";
  for (const link of document.querySelectorAll(".site-nav a")) {
    const current = view === homeView ? link.pathname === "/" : link.pathname === "/questions";
    if (current) link.setAttribute("aria-current", view === matchupView ? "location" : "page");
    else link.removeAttribute("aria-current");
  }
}

function syncLocation(moveFocus = false) {
  if (loading || submitting) {
    historyQueued = true;
    matchupLoad?.abort();
    if (currentView === questionsView) cancelDirectoryFade();
    matchupEntryFade?.finish();
    return;
  }
  const params = new URL(location.href).searchParams;
  let path = location.pathname.replace(/\/+$/, "") || "/";
  if (path === "/matchups" || ((path === "/" || path === "/index.html") && params.has("pair"))) {
    if (params.has("pair") || params.has("topic")) {
      showMatchup(rotationUrl(params));
      return;
    }
    path = "/questions";
    history.replaceState(null, "", path);
  }
  if (path === "/questions") {
    const fade = currentView === questionsView;
    activateView(questionsView);
    if (questionGroups) {
      showDirectoryStep({ fade, moveFocus });
    } else {
      loadCatalog();
      if (moveFocus) questionsTitle.focus({ preventScroll: true });
    }
    return;
  }
  activateView(homeView);
  if (moveFocus) document.querySelector("#landing-title").focus({ preventScroll: true });
}

function flushHistory() {
  if (!historyQueued) return;
  historyQueued = false;
  syncLocation(true);
}

async function showMatchup(url) {
  if (loading || submitting) return;
  if (profileDialog.open) profileDialog.close();
  if (shareDialog.open) shareDialog.close();
  const hadLineup = Boolean(lineup);
  const fadeEntry = currentView === questionsView && canFade(questionsView);
  if (!fadeEntry) activateView(matchupView);
  loadUrl = url;
  pendingRead?.abort();
  pendingRead = null;
  loading = true;
  const controller = new AbortController();
  matchupLoad = controller;
  retry.hidden = true;
  if (!hadLineup) {
    matchupPending.hidden = false;
    retryMatchup.hidden = true;
    matchupLoadStatus.textContent = "Loading matchup…";
  }
  renderResults();
  let outgoing = Promise.resolve();
  if (hadLineup) {
    outgoing = fadeMatchup(true);
  } else if (fadeEntry) {
    outgoing = fadeOutDirectory().then(finished => {
      if (finished && !controller.signal.aborted) {
        activateView(matchupView);
        window.scrollTo(0, 0);
      }
    });
  }
  let changed = false;
  try {
    const [state] = await Promise.all([
      request(url, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]) }),
      outgoing,
    ]);
    if (controller.signal.aborted) return;
    lineup = state.lineup;
    results = state;
    const isFeatured = lineup.id === lineup.main_event?.id;
    const progress = document.querySelector("#progress");
    const type = lineup.mode === "random" ? "Randomized" : lineup.mode === "career" ? "Matched by career" : null;
    progress.textContent = isFeatured
      ? "Today’s Main Event · " + lineup.category
      : lineup.round_type ?? [lineup.category, type].filter(Boolean).join(" · ");
    progress.classList.toggle("featured", isFeatured);
    matchupQuestion.textContent = lineup.question;
    scenarioBrief.hidden = !lineup.scenario;
    if (lineup.scenario) {
      document.querySelector("#scenario-title").textContent = lineup.scenario.title;
      document.querySelector("#scenario-stakes").textContent = lineup.scenario.stakes;
    }
    const usesPosters = lineup.mode === "tv" || lineup.mode === "movie";
    matchupContent.classList.toggle("has-posters", usesPosters);
    setMediaCredit(lineup, usesPosters);
    lineup.people.forEach((person, slot) => {
      document.querySelector("#name-" + slot).textContent = person.name;
      document.querySelector("#field-" + slot).textContent = person.field;
      resultRows[slot].setAttribute("role", "group");
      resultRows[slot].setAttribute("aria-label", "Votes for " + person.name);
      const button = profileButtons[slot];
      button.hidden = !person.bio;
      const prompt = usesPosters ? (lineup.mode === "movie" ? "About the movie" : "About the show")
        : person.pronoun ? "Who is " + person.pronoun + "?" : "Who are they?";
      button.textContent = prompt;
      button.setAttribute("aria-label", usesPosters ? "About " + person.name : prompt + " About " + person.name);
      const card = powerCards[slot];
      card.hidden = !person.power;
      if (person.power) {
        card.querySelector("dd strong").textContent = person.power.name;
        card.querySelector("dd span").textContent = person.power.effect;
        card.querySelector("dd:last-child").textContent = person.power.weakness;
      }
    });
    history.replaceState(null, "", matchupAddress(lineup));
    document.title = lineup.question + " | Impact Matchups";
    showStoredVote(state);
    matchupPending.hidden = true;
    matchupHeading.hidden = matchupContent.hidden = false;
    setMedia(lineup.people, usesPosters);
    changed = true;
    if (hadLineup) {
      renderResults();
      await preloadLineups(mediaController.signal);
    } else if (fadeEntry && canFade(matchupView)) {
      matchupView.inert = true;
      matchupEntryFade = fadeIn(matchupView);
      await matchupEntryFade.finished;
    }
  } catch (error) {
    await outgoing;
    if (controller.signal.aborted) return;
    if (hadLineup) {
      setVoteStatus("Couldn’t load that matchup.");
      retry.hidden = false;
    } else {
      const unavailable = error.status === 404;
      matchupLoadStatus.textContent = unavailable ? "This matchup is unavailable." : "Couldn’t load that matchup.";
      retryMatchup.hidden = unavailable;
      matchupLoadStatus.focus({ preventScroll: true });
    }
  } finally {
    matchupEntryFade = null;
    matchupView.inert = false;
    if (changed && !historyQueued) window.scrollTo(0, 0);
    if (historyQueued) matchupView.classList.remove("fading");
    else if (hadLineup && matchupView.classList.contains("fading")) await fadeMatchup(false);
    matchupLoad = null;
    loading = false;
    renderResults();
    if (changed && !historyQueued) {
      matchupQuestion.focus({ preventScroll: true });
      if (!reducedMotion.matches) playTogether(mediaController.signal);
    }
    flushHistory();
  }
}

function nextInRotation(offset) {
  if (!lineup) return;
  const params = { index: lineup.position + offset };
  if (lineup.topic) Object.assign(params, { topic: lineup.topic, mode: lineup.mode });
  showMatchup(rotationUrl(params));
}

function shareMatchup() {
  if (!lineup || loading || submitting) return;
  shareLink.value = new URL(matchupAddress(lineup), location.origin).href;
  document.querySelector("#share-matchup").textContent =
    [lineup.people.map(person => person.name).join(" vs. "),
      lineup.scenario?.title, lineup.question].filter(Boolean).join(" · ");
  copyLink.textContent = "Copy matchup link";
  shareStatus.textContent = "";
  shareDialog.showModal();
}

async function copyMatchupLink() {
  const url = shareLink.value;
  try {
    await navigator.clipboard.writeText(url);
    if (!shareDialog.open || shareLink.value !== url) return;
    copyLink.textContent = "✓ Link copied";
    shareStatus.textContent = "Matchup link copied.";
  } catch {
    if (!shareDialog.open || shareLink.value !== url) return;
    shareLink.focus();
    shareLink.select();
    shareStatus.textContent = "Copy this link to share the matchup.";
  }
}

for (const [slot, video] of videos.entries()) {
  for (const event of ["play", "pause", "ended"]) video.addEventListener(event, motionLabel);
  video.addEventListener("error", () => {
    if (video.error && lineup) {
      video.hidden = true;
      const person = lineup.people[slot];
      document.querySelector("#portrait-" + slot).hidden = !person.poster;
      document.querySelector("#standin-" + slot).hidden = Boolean(person.poster);
      motionLabel();
    }
  });
}
motion.addEventListener("click", () => {
  if (!mediaController) return;
  if (activeVideos().some(video => !video.paused)) activeVideos().forEach(video => video.pause());
  else playTogether(mediaController.signal);
});
voteButtons.forEach(button => button.addEventListener("click", () => submitVote(Number(button.dataset.choice))));
next.addEventListener("click", () => nextInRotation(1));
previous.addEventListener("click", () => nextInRotation(-1));
share.addEventListener("click", shareMatchup);
copyLink.addEventListener("click", copyMatchupLink);
retry.addEventListener("click", () => {
  if (status.textContent === "Couldn’t load that matchup.") showMatchup(loadUrl);
  else refresh();
});
retryMatchup.addEventListener("click", () => showMatchup(loadUrl));

function openQuestionStep(category, mode, subcategory) {
  if (questionsView.inert) return;
  history.pushState({ questions: { category, mode, subcategory } }, "");
  showDirectoryStep({ fade: true, moveFocus: true, scrollToTop: true });
}

function cancelDirectoryFade() {
  directoryFade?.cancel();
  directoryFade = null;
  questionsView.inert = false;
}

function canFade(view) {
  return !reducedMotion.matches && typeof view.animate === "function";
}

function fadeIn(view) {
  return view.animate({ opacity: [0, 1] }, { duration: 205, easing: "ease-out" });
}

async function fadeOutDirectory() {
  const opacity = Number(getComputedStyle(questionsView).opacity);
  cancelDirectoryFade();
  const outgoing = questionsView.animate({ opacity: [opacity, 0] }, {
    duration: 135, easing: "ease-in", fill: "forwards",
  });
  questionsView.inert = true;
  directoryFade = outgoing;
  try {
    await outgoing.finished;
  } catch {
    return false;
  }
  return directoryFade === outgoing;
}

async function showDirectoryStep({ fade, moveFocus, scrollToTop = false }) {
  const animate = fade && canFade(questionsView);
  if (animate && !await fadeOutDirectory()) return;
  renderDirectory();
  cancelDirectoryFade();
  if (scrollToTop) window.scrollTo(0, 0);
  if (animate && canFade(questionsView)) directoryFade = fadeIn(questionsView);
  if (moveFocus) questionsTitle.focus({ preventScroll: true });
}

function renderDirectory() {
  const { category, mode, subcategory } = history.state?.questions ?? {};
  const questions = questionGroups.get(category);
  const careerQuestions = questions?.filter(question => question.career_available !== false);
  const fictional = mode === "fictional";
  const hasSubcategories = mode === "tv" || mode === "movie";
  const subcategoryQuestions = hasSubcategories
    ? questions?.filter(question => question.subcategory.id === subcategory) : [];
  const eligibleQuestions = hasSubcategories ? subcategoryQuestions
    : (mode === "random" || fictional ? questions : careerQuestions);
  const showQuestions = Boolean(mode && eligibleQuestions?.length);
  const showCategories = !questions;
  const showSubcategories = Boolean(hasSubcategories && questions && !showQuestions);
  const showModes = Boolean(questions && !hasSubcategories && !showQuestions);

  questionsTitle.textContent = showCategories ? "Pick a category."
    : showSubcategories ? (mode === "movie" ? "Pick a movie genre." : "Pick a TV subcategory.")
    : showModes ? "Choose a matchup type." : fictional ? "Pick a round type." : "Pick a question.";
  directoryContext.hidden = showCategories;
  if (hasSubcategories && showQuestions) {
    const group = subcategoryQuestions[0].subcategory;
    directoryContext.textContent = [category, group.name, group.years].filter(Boolean).join(" · ");
  } else {
    directoryContext.textContent = showQuestions && !fictional
      ? category + " · " + (mode === "career" ? "Matched by career" : "Randomized")
      : category ?? "";
  }
  categoryChoices.hidden = !showCategories;
  modeChoices.hidden = !showModes;
  subcategoryChoices.hidden = !showSubcategories;
  questionsList.hidden = !showQuestions;
  dailyCard.hidden = !showCategories || !dailyCard.hasAttribute("href");

  if (showSubcategories) {
    const groups = new Map(questions.map(question => [question.subcategory.id, question.subcategory]));
    subcategoryChoices.replaceChildren(...Array.from(groups.values(), group => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "picker-card";
      button.textContent = group.name;
      if (group.years) {
        const years = document.createElement("span");
        years.textContent = group.years;
        button.append(years);
      }
      button.addEventListener("click", () => openQuestionStep(category, mode, group.id));
      return button;
    }));
  }
  catalogStatus.hidden = questionGroups.size > 0;
  catalogStatus.textContent = questionGroups.size ? "" : "No matchups are available right now.";

  if (showModes) {
    careerChoice.disabled = !careerQuestions.length;
    document.querySelector("#career-mode-description").textContent = careerChoice.disabled
      ? "Career matchups are unavailable in this category."
      : "Both contenders have experience relevant to the question.";
  }
  questionsList.replaceChildren(...(showQuestions ? eligibleQuestions : []).map(question => {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.className = "question-option";
    link.href = matchupAddress({ topic: question.id, mode });
    link.dataset.route = "";
    if (fictional) {
      link.classList.add("round-option");
      const name = document.createElement("strong");
      name.textContent = question.name;
      const detail = document.createElement("span");
      detail.textContent = question.question;
      link.append(name, detail);
    } else {
      link.textContent = question.question;
    }
    item.append(link);
    return item;
  }));
}

async function loadCatalog() {
  if (catalogLoading) return;
  catalogLoading = true;
  catalogStatus.hidden = false;
  catalogStatus.textContent = "Loading questions…";
  catalogRetry.hidden = true;
  try {
    const data = await request("/api/questions");
    const groups = new Map();
    for (const question of data.questions) {
      if (!groups.has(question.category)) groups.set(question.category, []);
      groups.get(question.category).push(question);
    }
    categoryChoices.replaceChildren(...Array.from(groups.keys(), category => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "picker-card";
      button.textContent = category;
      const mode = groups.get(category)[0].mode;
      const fictional = mode === "fictional";
      if (fictional) {
        button.classList.add("fictional-category");
        const description = document.createElement("span");
        description.textContent = groups.get(category).map(question => question.name).join(" · ");
        button.append(description);
      }
      button.addEventListener("click", () => openQuestionStep(category, mode));
      return button;
    }));
    questionGroups = groups;
    const featured = data.main_event;
    if (featured) {
      document.querySelector("#daily-question").textContent = featured.question;
      document.querySelector("#daily-people").textContent = featured.people.join(" vs. ");
      dailyCard.href = matchupAddress({ topic: featured.topic, pair: featured.pair, mode: "career" });
    }
    renderDirectory();
  } catch {
    catalogStatus.textContent = "Couldn’t load the questions.";
    catalogRetry.hidden = false;
  } finally {
    catalogLoading = false;
  }
}

function openProfile(slot) {
  const person = lineup?.people[slot];
  if (!person?.bio) return;
  document.querySelector("#profile-topic").textContent = person.career_match === false
    ? "Career highlights" : lineup.question;
  document.querySelector("#profile-name").textContent = person.name;
  document.querySelector("#profile-role").textContent = person.field;
  document.querySelector("#profile-copy").textContent = person.bio.join(" ");
  const portrait = document.querySelector("#profile-portrait");
  const monogram = document.querySelector("#profile-monogram");
  portrait.hidden = !person.poster;
  if (person.poster) portrait.src = person.poster;
  else portrait.removeAttribute("src");
  monogram.hidden = Boolean(person.poster);
  monogram.textContent = initialsFor(person.name);
  profileDialog.showModal();
}

for (const button of modeChoices.querySelectorAll("[data-mode]")) {
  button.addEventListener("click", () => openQuestionStep(history.state.questions.category, button.dataset.mode));
}
directoryBack.addEventListener("click", () => {
  if (history.state?.questions?.category || history.state?.enteredFromHome) {
    history.back();
  } else {
    history.replaceState(null, "", "/");
    window.scrollTo(0, 0);
    syncLocation(true);
  }
});
document.addEventListener("click", event => {
  const link = event.target.closest("a[data-route]");
  if (!link || event.defaultPrevented || event.button !== 0
    || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (link.href === location.href) return;
  const enteredFromHome = currentView === homeView && link.pathname === "/questions";
  history.pushState(enteredFromHome ? { enteredFromHome } : null, "", link.href);
  if (currentView !== questionsView || link.pathname !== "/matchups" || !canFade(questionsView)) {
    window.scrollTo(0, 0);
  }
  syncLocation(true);
});
profileButtons.forEach((button, slot) => button.addEventListener("click", () => openProfile(slot)));
catalogRetry.addEventListener("click", loadCatalog);
window.addEventListener("popstate", () => syncLocation(true));
reducedMotion.addEventListener("change", event => {
  if (event.matches) {
    directoryFade?.finish();
    matchupEntryFade?.finish();
  }
});

function wireDemo() {
  const perspective = document.querySelector("#demo-perspective");
  const card = document.querySelector("#demo-card");
  const choices = [...card.querySelectorAll("[data-demo-choice]")];
  const finePointer = matchMedia("(hover: hover) and (pointer: fine)");
  let tiltFrame = 0;
  perspective.addEventListener("pointermove", event => {
    if (reducedMotion.matches || !finePointer.matches || event.pointerType === "touch") return;
    cancelAnimationFrame(tiltFrame);
    tiltFrame = requestAnimationFrame(() => {
      const bounds = perspective.getBoundingClientRect();
      const x = (event.clientX - bounds.left) / bounds.width - .5;
      const y = (event.clientY - bounds.top) / bounds.height - .5;
      card.style.setProperty("--tilt-y", Math.max(-6, Math.min(6, 12 * x)) + "deg");
      card.style.setProperty("--tilt-x", Math.max(-6, Math.min(6, -12 * y)) + "deg");
    });
  }, { passive: true });
  perspective.addEventListener("pointerleave", () => {
    cancelAnimationFrame(tiltFrame);
    card.style.removeProperty("--tilt-x");
    card.style.removeProperty("--tilt-y");
  });
  choices.forEach((button, index) => button.addEventListener("click", () => {
    card.dataset.picked = index;
    const counts = [44, 55];
    counts[index] += 1;
    const [left, right] = percentagesFor(counts);
    choices.forEach((choice, slot) => choice.setAttribute("aria-pressed", String(slot === index)));
    document.querySelector("#demo-percent-0").textContent = left + "%";
    document.querySelector("#demo-percent-1").textContent = right + "%";
    document.querySelector("#demo-caption").textContent = showVoteResults
      ? "Demo result · AI likenesses" : "Demo vote recorded · AI likenesses";
    document.querySelector("#demo-status").textContent = showVoteResults
      ? "Demo result. Vincent van Gogh " + left + " percent. Michael Jackson " + right + " percent."
      : "Demo vote recorded.";
  }));

  const rules = document.querySelector(".home-rules");
  const observer = new IntersectionObserver(entries => {
    if (!entries[0].isIntersecting) return;
    rules.classList.add("revealed");
    observer.disconnect();
  }, { threshold: .18 });
  observer.observe(rules);
}

wireDemo();
syncLocation();
setInterval(() => { if (!document.hidden) refresh(); }, 5000);
