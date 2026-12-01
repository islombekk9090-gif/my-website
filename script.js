(() => {
  "use strict";
  const quote = "The quiet forest wakes slowly as warm sunlight slips between the branches. A small bird sings above the river, while the morning breeze carries the fresh scent of pine through the valley.";
  const socket = typeof window.io === "function" ? window.io() : null;
  const state = { roomCode: "", playerId: "", hostId: "", players: [], isHost: false, localMode: false, quote, startedAt: 0, raceTimer: null, toastTimer: null, finished: false };
  const $ = (id) => document.getElementById(id);
  const views = ["homeView", "lobbyView", "raceView", "resultsView"];
  const byId = (id) => state.players.find((player) => player.id === id);

  function showView(id) { views.forEach((viewId) => $(viewId).classList.toggle("active", viewId === id)); }
  function notify(message) {
    $("toast").textContent = message;
    $("toast").classList.add("show");
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => $("toast").classList.remove("show"), 2600);
  }
  function setConnection(connected) {
    const indicator = document.querySelector(".connection");
    indicator.classList.toggle("online", connected);
    indicator.classList.toggle("offline", !connected);
    $("connectionLabel").textContent = connected ? "Server ulandi" : "Offline mashq rejimi";
  }
  function cleanName(value) { return value.trim().replace(/\s+/g, " ").slice(0, 18); }

  function enterRoom(eventName, payload) {
    if (!socket || !socket.connected) {
      if (eventName === "room:create" && !socket) {
        state.localMode = true;
        state.roomCode = "SOLO";
        state.playerId = "local-player";
        state.hostId = state.playerId;
        state.isHost = true;
        state.players = [{ id: state.playerId, name: payload.name, progress: 0, wpm: 0, accuracy: 100 }];
        $("displayRoomCode").textContent = "SOLO";
        $("raceRoomCode").textContent = "SOLO";
        renderLobby();
        $("lobbyStatus").textContent = "Server yo'q — yakka mashq rejimi";
        showView("lobbyView");
        return;
      }
      notify("Serverga ulanib bo'lmadi. Avval npm start orqali serverni ishga tushiring.");
      return;
    }
    socket.emit(eventName, payload, (response) => {
      if (!response || !response.ok) return notify(response && response.error ? response.error : "Xonaga ulanishda xatolik yuz berdi.");
      state.roomCode = response.roomCode;
      state.playerId = response.playerId;
      state.hostId = response.hostId;
      state.isHost = response.hostId === response.playerId;
      state.players = response.players;
      $("displayRoomCode").textContent = state.roomCode;
      $("raceRoomCode").textContent = state.roomCode;
      renderLobby();
      showView("lobbyView");
    });
  }

  function renderLobby() {
    $("playerCount").textContent = `${state.players.length} / 8`;
    $("startButton").disabled = !state.isHost || state.players.length < 1;
    $("startButton").innerHTML = state.isHost ? "<span>Poygani boshlash</span><span>→</span>" : "<span>Tashkilotchi kutilmoqda</span><span>…</span>";
    $("lobbyStatus").textContent = state.players.length === 1 ? "Do'stlaringizga xona kodini yuboring" : "Hamma tayyor — tashkilotchi start bersin";
    $("playerList").replaceChildren(...state.players.map((player) => {
      const row = document.createElement("div");
      row.className = "player-row";
      const avatar = document.createElement("span");
      avatar.className = "avatar";
      avatar.textContent = player.name.charAt(0).toUpperCase();
      const name = document.createElement("span");
      name.className = "player-name";
      name.textContent = player.name;
      if (player.id === state.hostId) {
        const badge = document.createElement("span");
        badge.className = "host-badge";
        badge.textContent = "TASHKILOTCHI";
        name.append(badge);
      }
      const status = document.createElement("span");
      status.className = "player-status ready";
      status.textContent = "Tayyor";
      row.append(avatar, name, status);
      return row;
    }));
  }

  function renderTracks() {
    const sorted = [...state.players].sort((a, b) => b.progress - a.progress || a.name.localeCompare(b.name));
    $("raceTrack").replaceChildren(...sorted.map((player, index) => {
      const row = document.createElement("div");
      row.className = "track-row";
      const rank = document.createElement("span");
      rank.className = "track-rank";
      rank.textContent = String(index + 1).padStart(2, "0");
      const line = document.createElement("div");
      line.className = "track-line";
      const progress = document.createElement("div");
      progress.className = "track-progress";
      progress.style.width = `${player.progress}%`;
      const name = document.createElement("span");
      name.className = "track-name";
      name.textContent = player.name;
      const car = document.createElement("span");
      car.className = "track-car";
      car.style.left = `${player.progress}%`;
      car.textContent = "🚗";
      line.append(progress, name, car);
      const speed = document.createElement("span");
      speed.className = "track-speed";
      const speedValue = document.createElement("b");
      speedValue.textContent = String(Math.round(player.wpm || 0));
      speed.append(speedValue, document.createTextNode(" wpm"));
      row.append(rank, line, speed);
      return row;
    }));
  }

  function renderQuote() {
    const typed = $("typingInput").value;
    const fragment = document.createDocumentFragment();
    for (let index = 0; index < state.quote.length; index += 1) {
      const span = document.createElement("span");
      span.textContent = state.quote[index];
      if (index < typed.length) span.className = typed[index] === state.quote[index] ? "char-correct" : "char-wrong";
      else if (index === typed.length) span.className = "char-current";
      fragment.append(span);
    }
    $("quoteText").replaceChildren(fragment);
  }

  function calculateStats() {
    const input = $("typingInput").value;
    let correct = 0;
    for (let index = 0; index < input.length; index += 1) if (input[index] === state.quote[index]) correct += 1;
    const elapsedMinutes = Math.max((Date.now() - state.startedAt) / 60000, 1 / 60);
    return {
      progress: Math.min(100, correct / state.quote.length * 100),
      wpm: Math.min(300, Math.round(correct / 5 / elapsedMinutes)),
      accuracy: input.length ? Math.round(correct / input.length * 100) : 100,
      complete: correct === state.quote.length
    };
  }

  function updateProgress() {
    if (state.finished) return;
    const stats = calculateStats();
    renderQuote();
    const ownPlayer = byId(state.playerId);
    if (ownPlayer) Object.assign(ownPlayer, stats);
    renderTracks();
    if (socket) socket.emit("race:progress", { roomCode: state.roomCode, ...stats });
    if (stats.complete) {
      state.finished = true;
      $("typingInput").disabled = true;
      if (socket) {
        socket.emit("race:finish", { roomCode: state.roomCode, ...stats });
      } else {
        const player = byId(state.playerId);
        renderResults([{ ...player, ...stats, finished: true, finishTime: Date.now() - state.startedAt }]);
      }
    }
  }

  function startLocalRace() {
    state.quote = quote;
    state.startedAt = Date.now();
    state.finished = false;
    $("typingInput").value = "";
    $("typingInput").disabled = false;
    $("typingInput").placeholder = "Yozishni shu yerdan boshlang...";
    renderQuote();
    renderTracks();
    startTimer();
    $("typingInput").focus();
  }

  function startTimer() {
    window.clearInterval(state.raceTimer);
    state.raceTimer = window.setInterval(() => {
      const seconds = Math.max(0, Math.floor((Date.now() - state.startedAt) / 1000));
      $("raceTimer").textContent = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
    }, 250);
  }

  function renderResults(players) {
    const ranked = [...players].sort((a, b) => {
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      return (a.finishTime ?? Infinity) - (b.finishTime ?? Infinity) || b.wpm - a.wpm;
    });
    $("resultCount").textContent = `${ranked.length} O'YINCHI`;
    $("podium").replaceChildren();
    [{ place: 2, css: "second" }, { place: 1, css: "first" }, { place: 3, css: "third" }].forEach(({ place, css }) => {
      const player = ranked[place - 1];
      if (!player) return;
      const block = document.createElement("div");
      block.className = `podium-place ${css}`;
      const avatar = document.createElement("div");
      avatar.className = "podium-avatar";
      avatar.textContent = player.name.charAt(0).toUpperCase();
      const name = document.createElement("div");
      name.className = "podium-name";
      name.textContent = player.name;
      const wpm = document.createElement("div");
      wpm.className = "podium-wpm";
      wpm.textContent = `${Math.round(player.wpm || 0)} WPM`;
      const podiumBlock = document.createElement("div");
      podiumBlock.className = "podium-block";
      podiumBlock.textContent = `0${place}`;
      block.append(avatar, name, wpm, podiumBlock);
      $("podium").append(block);
    });
    $("resultsList").replaceChildren(...ranked.map((player, index) => {
      const row = document.createElement("div");
      row.className = "result-row";
      const rank = document.createElement("span");
      rank.className = `result-rank${index === 0 ? " winner" : ""}`;
      rank.textContent = `0${index + 1}`;
      const name = document.createElement("span");
      name.className = "result-player";
      name.textContent = player.name;
      const accuracy = document.createElement("span");
      accuracy.className = "result-accuracy";
      accuracy.textContent = `${player.accuracy || 0}% ANIQLIK`;
      const wpm = document.createElement("span");
      wpm.className = "result-wpm";
      wpm.textContent = `${Math.round(player.wpm || 0)} WPM`;
      row.append(rank, name, accuracy, wpm);
      return row;
    }));
    showView("resultsView");
  }

  $("createButton").addEventListener("click", () => {
    const name = cleanName($("hostName").value);
    if (!name) return notify("Avval poyga uchun ismingizni kiriting.");
    enterRoom("room:create", { name });
  });
  $("joinButton").addEventListener("click", () => {
    const name = cleanName($("guestName").value);
    const roomCode = $("roomCode").value.trim().toUpperCase();
    if (!name) return notify("Avval ismingizni kiriting.");
    if (!/^[A-Z]{5}$/.test(roomCode)) return notify("Xona kodi aynan 5 ta harfdan iborat bo'lishi kerak.");
    enterRoom("room:join", { name, roomCode });
  });
  $("roomCode").addEventListener("input", (event) => {
    event.target.value = event.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 5);
  });
  $("startButton").addEventListener("click", () => {
    if (state.localMode) {
      $("countdownOverlay").classList.add("visible");
      showView("raceView");
      let count = 3;
      $("countdownNumber").textContent = String(count);
      const interval = window.setInterval(() => {
        count -= 1;
        if (count > 0) {
          $("countdownNumber").textContent = String(count);
        } else {
          window.clearInterval(interval);
          $("countdownOverlay").classList.remove("visible");
          startLocalRace();
        }
      }, 1000);
      return;
    }
    if (state.isHost && socket) socket.emit("room:start", { roomCode: state.roomCode }, (response) => {
      if (!response.ok) notify(response.error);
    });
  });
  $("typingInput").addEventListener("input", () => {
    $("typingInput").value = $("typingInput").value.slice(0, state.quote.length);
    updateProgress();
  });
  $("copyCodeButton").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(state.roomCode);
      $("copyCodeButton").textContent = "Nusxa olindi!";
      window.setTimeout(() => { $("copyCodeButton").textContent = "Kodni nusxalash"; }, 1600);
    } catch (error) {
      notify(`Xona kodi: ${state.roomCode}`);
    }
  });
  $("copyInviteButton").addEventListener("click", async () => {
    if (state.localMode || window.location.protocol === "file:") {
      notify("Taklif havolasi uchun avval start.bat orqali serverni ishga tushiring.");
      return;
    }
    const inviteUrl = new URL(window.location.href);
    inviteUrl.searchParams.set("room", state.roomCode);
    try {
      await navigator.clipboard.writeText(inviteUrl.toString());
      $("copyInviteButton").textContent = "Havola nusxalandi!";
      window.setTimeout(() => { $("copyInviteButton").textContent = "Taklif havolasini nusxalash"; }, 1800);
    } catch (error) {
      notify("Havolani nusxalab bo'lmadi. Xona kodini nusxalab yuboring.");
    }
  });
  $("leaveLobbyButton").addEventListener("click", () => {
    if (socket) socket.emit("room:leave", { roomCode: state.roomCode });
    state.roomCode = "";
    showView("homeView");
  });
  $("playAgainButton").addEventListener("click", () => {
    const currentPlayer = byId(state.playerId);
    $("hostName").value = currentPlayer ? currentPlayer.name : "";
    if (socket && state.roomCode && !state.localMode) socket.emit("room:leave", { roomCode: state.roomCode });
    state.roomCode = "";
    state.players = [];
    state.finished = false;
    state.localMode = false;
    showView("homeView");
  });
  $("themeButton").addEventListener("click", () => {
    const next = document.body.dataset.theme === "night" ? "dawn" : "night";
    document.body.dataset.theme = next;
    localStorage.setItem("typerush-theme", next);
    $("themeLabel").textContent = next === "night" ? "Tungi fon" : "Tonggi fon";
    $("themeIcon").textContent = next === "night" ? "◐" : "☼";
  });
  const savedTheme = localStorage.getItem("typerush-theme");
  if (savedTheme === "night" || savedTheme === "dawn") {
    document.body.dataset.theme = savedTheme;
    $("themeLabel").textContent = savedTheme === "night" ? "Tungi fon" : "Tonggi fon";
    $("themeIcon").textContent = savedTheme === "night" ? "◐" : "☼";
  }
  const invitedRoom = new URLSearchParams(window.location.search).get("room");
  if (invitedRoom && /^[A-Z]{5}$/i.test(invitedRoom)) {
    $("roomCode").value = invitedRoom.toUpperCase();
    $("guestName").focus();
  }

  if (socket) {
    socket.on("connect", () => setConnection(true));
    socket.on("disconnect", () => setConnection(false));
    socket.on("connect_error", () => setConnection(false));
    socket.on("room:update", (room) => {
      if (room.roomCode !== state.roomCode) return;
      state.players = room.players;
      state.hostId = room.hostId;
      state.isHost = state.playerId === state.hostId;
      renderLobby();
    });
    socket.on("room:closed", () => {
      notify("Xona yopildi. Tashkilotchi aloqani uzdi.");
      state.roomCode = "";
      showView("homeView");
    });
    socket.on("race:countdown", () => {
      state.finished = false;
      $("typingInput").value = "";
      $("typingInput").disabled = true;
      $("countdownOverlay").classList.add("visible");
      showView("raceView");
      let count = 3;
      $("countdownNumber").textContent = String(count);
      const interval = window.setInterval(() => {
        count -= 1;
        if (count > 0) {
          $("countdownNumber").textContent = String(count);
          $("countdownNumber").style.animation = "none";
          void $("countdownNumber").offsetWidth;
          $("countdownNumber").style.animation = "";
        } else {
          window.clearInterval(interval);
          $("countdownOverlay").classList.remove("visible");
        }
      }, 1000);
    });
    socket.on("race:start", (race) => {
      state.quote = race.quote;
      state.startedAt = race.startedAt;
      state.players = race.players;
      state.finished = false;
      $("typingInput").value = "";
      $("typingInput").disabled = false;
      $("typingInput").placeholder = "Yozishni shu yerdan boshlang...";
      renderQuote();
      renderTracks();
      startTimer();
      $("typingInput").focus();
    });
    socket.on("race:progress", (player) => {
      const current = byId(player.id);
      if (current) Object.assign(current, player);
      renderTracks();
    });
    socket.on("race:results", (players) => {
      state.finished = true;
      window.clearInterval(state.raceTimer);
      $("typingInput").disabled = true;
      renderResults(players);
    });
  } else {
    setConnection(false);
  }
})();