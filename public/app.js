const videos = [...document.querySelectorAll(".lineups video")];
const motion = document.querySelector("#motion");
const motionText = document.querySelector("#motion-label");
const next = document.querySelector("#next");
const previous = document.querySelector("#previous");
const matchupView = document.querySelector("#matchup-view");
const homeView = document.querySelector("#home-view");
const changeQuestion = document.querySelector("#change-question");
const matchupQuestion = document.querySelector("#matchup-question");
const mainEvent = document.querySelector("#main-event");
const dailyCard = document.querySelector("#daily-card");
const questionsGrid = document.querySelector("#questions");
const filters = document.querySelector("#filters");
const selection = document.querySelector("#selection");
const startMatchup = document.querySelector("#start-matchup");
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
const resultRows = [...document.querySelectorAll("[data-result]")];
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const formatter = new Intl.NumberFormat("en");

let lineup;
let results;
let loadUrl;
let loading = false;
let submitting = false;
let pendingRead;
let mediaController;
let revealFrame = 0;
let catalog;
let featured;
let selectedQuestion;
let activeCategory = "All";
let historyQueued = false;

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
    button.hidden = hasVoted;
    button.disabled = loading || !votingAvailable || submitting || hasVoted;
    button.textContent = "Vote " + (lineup?.people[index].name ?? "…");
    resultRows[index].hidden = !hasVoted;
    document.querySelector("#your-vote-" + index).hidden = results?.choice !== index;
    document.querySelector("#bar-" + index).style.width = (hasVoted ? percentages[index] : 0) + "%";
  });
  next.classList.toggle("primary", hasVoted);
  next.disabled = previous.disabled = share.disabled = !lineup || loading || submitting;
  mainEvent.disabled = !featured || loading || submitting;
  dailyCard.disabled = mainEvent.disabled;
  changeQuestion.disabled = startMatchup.disabled = loading || submitting;
  profileButtons.forEach((button, index) => {
    button.disabled = loading || submitting || !lineup?.people[index].bio;
  });
  if (!animateFrom || reducedMotion.matches) {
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

async function request(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error("Vote service unavailable");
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
    setVoteStatus(state.choice === null ? "" : "Your vote is recorded.", true);
    renderResults();
  } catch {
    if (controller.signal.aborted) return;
    setVoteStatus("Couldn’t refresh the totals.");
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

function setMedia(people) {
  mediaController?.abort();
  mediaController = new AbortController();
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
    image.hidden = Boolean(person.clip) || !person.poster;
    if (person.poster) image.src = person.poster;
    else image.removeAttribute("src");
    image.alt = person.name;
    standin.hidden = Boolean(person.clip || person.poster);
    document.querySelector("#monogram-" + slot).textContent = initialsFor(person.name);
    document.querySelector("#standin-name-" + slot).textContent = person.name;
  });
  document.querySelector("#media-credit").hidden = !people.some(person => person.clip || person.poster);
  motion.disabled = false;
  motionLabel();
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

function matchupAddress(current) {
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set("pair", current.pair);
  if (current.topic) {
    url.searchParams.set("topic", current.topic);
    url.searchParams.set("mode", current.mode);
  }
  return url;
}

function goHome(updateHistory = true) {
  if (!matchupView.hidden) mediaController?.abort();
  videos.forEach(video => video.pause());
  if (profileDialog.open) profileDialog.close();
  if (shareDialog.open) shareDialog.close();
  pendingRead?.abort();
  pendingRead = null;
  lineup = null;
  results = null;
  matchupView.hidden = true;
  homeView.hidden = false;
  mainEvent.removeAttribute("aria-current");
  if (updateHistory && location.search) history.pushState(null, "", location.pathname);
  renderResults();
}

function syncLocation() {
  if (loading || submitting) {
    historyQueued = true;
    return;
  }
  const params = new URL(location.href).searchParams;
  if (!params.has("pair")) {
    goHome(false);
    return;
  }
  showMatchup(rotationUrl(params), "none");
}

function flushHistory() {
  if (!historyQueued) return;
  historyQueued = false;
  syncLocation();
}

async function showMatchup(url, historyAction = "replace") {
  if (loading || submitting) return;
  if (profileDialog.open) profileDialog.close();
  if (shareDialog.open) shareDialog.close();
  const hadLineup = Boolean(lineup);
  loadUrl = url;
  pendingRead?.abort();
  pendingRead = null;
  loading = true;
  retry.hidden = true;
  if (!hadLineup) catalogStatus.textContent = "Loading matchup…";
  renderResults();
  const outgoing = hadLineup ? fadeMatchup(true) : Promise.resolve();
  let changed = false;
  try {
    const [state] = await Promise.all([request(url), outgoing]);
    lineup = state.lineup;
    results = state;
    const isFeatured = lineup.id === lineup.main_event.id;
    const progress = document.querySelector("#progress");
    const type = lineup.mode === "random" ? "Surprise me" : lineup.mode === "career" ? "Matched by career" : "Legacy matchup";
    progress.textContent = isFeatured
      ? "Today’s Main Event"
      : type + " · Matchup " + formatter.format(lineup.position + 1) + " of " + formatter.format(lineup.total);
    progress.classList.toggle("featured", isFeatured);
    mainEvent.setAttribute("aria-current", String(isFeatured));
    matchupQuestion.textContent = lineup.question;
    lineup.people.forEach((person, slot) => {
      document.querySelector("#name-" + slot).textContent = person.name;
      document.querySelector("#field-" + slot).textContent = person.field;
      resultRows[slot].setAttribute("role", "group");
      resultRows[slot].setAttribute("aria-label", "Votes for " + person.name);
      const button = profileButtons[slot];
      button.hidden = !person.bio;
      const prompt = person.pronoun ? "Who is " + person.pronoun + "?" : "Who are they?";
      button.textContent = prompt;
      button.setAttribute("aria-label", prompt + " About " + person.name);
    });
    if (!historyQueued && historyAction === "push") history.pushState(null, "", matchupAddress(lineup));
    if (!historyQueued && historyAction === "replace") history.replaceState(null, "", matchupAddress(lineup));
    setVoteStatus(state.choice === null ? "" : "Your vote is recorded.", true);
    catalogStatus.textContent = "";
    homeView.hidden = true;
    matchupView.hidden = false;
    setMedia(lineup.people);
    changed = true;
    if (hadLineup) {
      renderResults();
      await preloadLineups(mediaController.signal);
    }
  } catch {
    if (hadLineup) {
      setVoteStatus("Couldn’t load that matchup.");
      retry.hidden = false;
    } else {
      catalogStatus.textContent = "Couldn’t load that matchup. Pick a question to try another.";
    }
  } finally {
    if (changed && !historyQueued) window.scrollTo(0, 0);
    if (hadLineup && matchupView.classList.contains("fading")) await fadeMatchup(false);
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
  shareLink.value = matchupAddress(lineup).href;
  document.querySelector("#share-matchup").textContent =
    lineup.people.map(person => person.name).join(" vs. ") + " · " + lineup.question;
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
  if (!lineup || status.textContent === "Couldn’t load that matchup.") showMatchup(loadUrl);
  else refresh();
});

function renderQuestions() {
  const visible = catalog.filter(question => activeCategory === "All" || question.category === activeCategory);
  questionsGrid.replaceChildren(...visible.map(question => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "question-option";
    button.dataset.question = question.id;
    button.setAttribute("aria-pressed", String(selectedQuestion?.id === question.id));
    const category = document.createElement("span");
    category.textContent = question.category;
    const title = document.createElement("strong");
    title.textContent = question.question;
    button.append(category, title);
    return button;
  }));
}

function renderCatalog() {
  const categories = ["All", ...new Set(catalog.map(question => question.category))];
  filters.replaceChildren(...categories.map(category => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = category;
    button.setAttribute("aria-pressed", String(activeCategory === category));
    button.addEventListener("click", () => {
      activeCategory = category;
      for (const button of filters.children) {
        button.setAttribute("aria-pressed", String(button.textContent === category));
      }
      renderQuestions();
    });
    return button;
  }));
  document.querySelector("#daily-question").textContent = featured.question;
  document.querySelector("#daily-people").textContent = featured.people.join(" vs. ");
  dailyCard.hidden = false;
  renderQuestions();
}

async function loadCatalog() {
  catalogRetry.hidden = true;
  try {
    const data = await request("/api/questions");
    catalog = data.questions;
    featured = data.main_event;
    if (!catalogStatus.textContent.startsWith("Couldn’t load that matchup")) catalogStatus.textContent = "";
    renderCatalog();
    renderResults();
  } catch {
    catalogStatus.textContent = "Couldn’t load the questions.";
    catalogRetry.hidden = false;
  }
}

function openDaily() {
  if (!featured) return;
  showMatchup(rotationUrl({ topic: featured.topic, pair: featured.pair, mode: "career" }), "push");
}

function openProfile(slot) {
  const person = lineup?.people[slot];
  if (!person?.bio) return;
  document.querySelector("#profile-topic").textContent = lineup.question;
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
  const source = document.querySelector("#profile-source");
  source.hidden = !person.source;
  if (person.source) source.href = person.source;
  else source.removeAttribute("href");
  profileDialog.showModal();
}

questionsGrid.addEventListener("click", event => {
  const option = event.target.closest("[data-question]");
  if (!option || loading || submitting) return;
  selectedQuestion = catalog.find(question => question.id === option.dataset.question);
  for (const button of questionsGrid.children) button.setAttribute("aria-pressed", String(button === option));
  document.querySelector("#selected-question").textContent = selectedQuestion.question;
  selection.hidden = false;
  selection.querySelector("input:checked").focus({ preventScroll: true });
  selection.scrollIntoView({ block: "nearest", behavior: reducedMotion.matches ? "instant" : "smooth" });
});
startMatchup.addEventListener("click", () => {
  if (!selectedQuestion) return;
  const mode = selection.querySelector("input:checked").value;
  showMatchup(rotationUrl({ topic: selectedQuestion.id, mode }), "push");
});
changeQuestion.addEventListener("click", () => {
  goHome();
  (selection.hidden ? document.querySelector(".question-option") : startMatchup)?.focus();
});
document.querySelector("#brand").addEventListener("click", event => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (!loading && !submitting) {
    goHome();
    window.scrollTo(0, 0);
  }
});
profileButtons.forEach((button, slot) => button.addEventListener("click", () => openProfile(slot)));
catalogRetry.addEventListener("click", loadCatalog);
mainEvent.addEventListener("click", () => {
  if (homeView.hidden) openDaily();
  else dailyCard.focus();
});
dailyCard.addEventListener("click", openDaily);
window.addEventListener("popstate", syncLocation);

loadCatalog();
syncLocation();
setInterval(() => { if (!document.hidden) refresh(); }, 5000);
