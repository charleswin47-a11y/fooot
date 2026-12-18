const $ = (selector) => document.querySelector(selector);
const uiIcon = (name) => {
  const paths = {
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    goal: '<circle cx="12" cy="12" r="9"/><path d="M12 7l3 2.2-1.1 3.6h-3.8L9 9.2z"/>',
    save: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/>',
    shot: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/>',
    card: '<rect x="7" y="4" width="10" height="16" rx="1.5" fill="currentColor" stroke="none"/>',
    foul: '<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    offside: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>',
    penalty: '<rect x="3" y="5" width="18" height="14" rx="1"/><circle cx="12" cy="13" r="2"/>',
    freeKick: '<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>',
    corner: '<path d="M4 20V4h16"/><path d="M4 12a8 8 0 0 1 8 8"/>',
    injury: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 8v8M8 12h8"/>',
    halftime: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/>',
    final: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>',
    kickoff: '<polygon points="6 4 20 12 6 20 6 4"/>',
    var: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M8 15l2-6 2 6M15 9v6"/>',
    post: '<path d="M4 20V5h16v15"/>',
    substitution: '<path d="M7 16V4m0 0L3 8m4-4l4 4M17 8v12m0 0l4-4m-4 4l-4-4"/>',
    captain: '<circle cx="12" cy="12" r="9"/><path d="M14.5 9.5a3 3 0 1 0 0 5"/>',
  };
  return `<svg class="ui-icon ui-icon-${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.shield}</svg>`;
};
const clubPalette = (name = "") => {
  const palettes = [
    ["#c7fa54", "#182b1d"],
    ["#57b8ff", "#13263a"],
    ["#ff7e73", "#361816"],
    ["#f5b942", "#33260f"],
    ["#a88bff", "#231a3d"],
    ["#48e5a8", "#123026"],
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return palettes[hash % palettes.length];
};
const clubInitials = (name = "") => {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (parts[0] || "FC").slice(0, 2).toUpperCase();
};
const clubBadge = (emblem, name = "", primary = "", secondary = "") => {
  const [fallbackPrimary, fallbackSecondary] = clubPalette(name || emblem || "FC");
  const p = primary || fallbackPrimary;
  const s = secondary || fallbackSecondary;
  const initials = escapeHtml(clubInitials(name || emblem || "FC"));
  return `<span class="club-svg-crest" style="--crest-p:${escapeHtml(p)};--crest-s:${escapeHtml(s)}" aria-hidden="true"><svg viewBox="0 0 28 32" fill="none"><path d="M2 3.5L14 1l12 2.5V15c0 8.5-5.3 13.5-12 16C7.3 28.5 2 23.5 2 15V3.5z" fill="var(--crest-s)" stroke="var(--crest-p)" stroke-width="2"/><path d="M14 2.5L24.5 4.7V15c0 7.4-4.5 11.7-10.5 14V2.5z" fill="var(--crest-p)" fill-opacity="0.16"/></svg><span>${initials}</span></span>`;
};
const views = [
  "#club-hub-view",
  "#calendar-view",
  "#stats-view",
  "#market-view",
  "#finance-view",
  "#auth-view",
  "#onboarding-view",
  "#dashboard-view",
  "#team-view",
  "#leagues-view",
  "#matches-view",
];
let authMode = "login";
let socket = null;
let activeLeague = null;
let generalLeagueId = null;
let personalLeagueId = null;
let dashboardData = null;
let teamData = null;
let focusedMatch = null;
const subscribedLeagueIds = new Set();
let toastTimer;

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  if (response.status === 404 && response.headers.get("content-type")?.includes("text/html")) {
    throw new Error("O servidor está desatualizado. Reinicie o FMO no terminal e recarregue a página.");
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "Não foi possível concluir a solicitação.");
  return payload;
}

function showView(view) {
  views.forEach((selector) => $(selector).classList.toggle("hidden", selector !== view));
  $("#account-bar").classList.toggle("hidden", view === "#auth-view");
  $("#game-nav").classList.toggle("hidden", ["#auth-view", "#onboarding-view"].includes(view));
  document
    .querySelectorAll("#game-nav [data-view]")
    .forEach((button) => button.classList.toggle("active", button.dataset.view === view));
  if (view === "#club-hub-view") openClubHub();
  if (view === "#calendar-view") loadCalendar();
  if (view === "#stats-view") loadStatistics();
  if (view === "#matches-view") loadMatches();
  if (["#market-view", "#finance-view"].includes(view)) openMarket(view);
  if (view === "#team-view") loadTeam();
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 3200);
}

function setAuthMode(mode) {
  authMode = mode;
  document
    .querySelectorAll(".auth-tab")
    .forEach((tab) => tab.classList.toggle("active", tab.dataset.authMode === mode));
  $("#username-label").classList.toggle("hidden", mode !== "register");
  $("#username-label input").required = mode === "register";
  $("#auth-title").textContent = mode === "register" ? "Crie sua conta" : "Bem-vindo de volta";
  $("#auth-caption").textContent =
    mode === "register" ? "Seu universo do futebol começa aqui." : "Continue sua jornada no futebol.";
  $("#auth-submit").innerHTML =
    mode === "register" ? "Criar minha conta <span>→</span>" : "Entrar no jogo <span>→</span>";
}

function renderDashboard(data) {
  dashboardData = data;
  const trainer = data.careers.find((career) => career.type === "trainer");
  $("#welcome-user").textContent = data.user.username;
  $("#trainer-name").textContent = trainer?.character_name || "Treinador";
  $("#trainer-meta").textContent = `${trainer?.nationality || ""} · manager`;
  $("#trainer-xp").textContent = trainer?.xp || 0;
  $("#trainer-reputation").textContent = trainer?.reputation || 0;
  $("#trainer-coins").textContent = `₡${Number(trainer?.coins || 0).toLocaleString("pt-BR")}`;
  $("#club-balance").textContent = data.club ? `₡${Number(data.club.balance).toLocaleString("pt-BR")}` : "";
  if (data.generalCompetition) {
    generalLeagueId = data.generalCompetition.league.id;
    $("#dashboard-season").textContent = `LIGA GERAL · TEMPORADA ${data.generalCompetition.season.year}`;
    $("#standings-title").textContent =
      `${data.generalCompetition.league.name} · ${data.generalCompetition.season.year}`;
  }
  const allFixtures = [
    ...(data.generalCompetition?.fixtures || []),
    ...(data.personalCompetition?.fixtures || []),
  ];
  const openFixtures = allFixtures.filter((f) => f.status !== "finished");
  const timestamps = openFixtures
    .map((f) => new Date(f.scheduled_at).getTime())
    .filter((t) => Number.isFinite(t));
  const pill = $("#season-pill");
  if (pill) {
    if (timestamps.length) {
      const lastTs = Math.max(...timestamps);
      const daysLeft = Math.max(0, Math.ceil((lastTs - Date.now()) / 86400000));
      const roundsLeft = new Set(openFixtures.map((f) => f.round_number)).size;
      const daysLabel = daysLeft === 0 ? "Último dia" : daysLeft === 1 ? "Falta 1 dia" : `Faltam ${daysLeft} dias`;
      pill.innerHTML = `<span class="live-dot"></span> ${daysLabel} para o fim da temporada · <b>${roundsLeft} rodadas</b>`;
    } else {
      pill.innerHTML = `<span class="live-dot"></span> TEMPORADA EM ANDAMENTO`;
    }
  }
  $("#club-panel").innerHTML = data.club
    ? `<div class="club-inline"><span>${data.club.catalog_id ? "CLUBE ASSUMIDO" : "CLUBE FUNDADO"}</span><strong>${escapeHtml(data.club.name)}</strong></div>`
    : `<div class="club-inline"><span>PRÓXIMO PASSO</span><strong>Escolha seu clube</strong></div>`;
  document.querySelectorAll("#game-nav [data-view]").forEach((button) => {
    button.disabled = !data.club && button.dataset.view !== "#dashboard-view";
  });

  $("#club-content").innerHTML = data.club
    ? `<div class="club-profile" style="--club-primary:${escapeHtml(data.club.primary_color)};--club-secondary:${escapeHtml(data.club.secondary_color)}">
      <div class="club-crest club-crest-lg">${clubBadge(data.club.emblem, data.club.name, data.club.primary_color, data.club.secondary_color)}</div>
        <div class="club-profile-copy"><strong>${escapeHtml(data.club.name)}</strong><span>${escapeHtml(data.club.city)} · ${escapeHtml(data.club.stadium)}</span></div>
        <div class="club-profile-stats"><span>REPUTAÇÃO <b>${data.club.reputation}</b></span><span>ESTRUTURA <b>${data.club.facilities}/5</b></span></div>
      </div>
      <div class="club-quick-actions">
        <button type="button" class="button button-primary" data-open-team>Ver meu time</button>
        <button type="button" class="button button-secondary" data-shortcut="#club-hub-view">Gestão do Clube</button>
        <button type="button" class="button button-quiet" data-shortcut="#market-view">Mercado</button>
        <button type="button" class="button button-quiet" data-shortcut="#matches-view">Central de Jogos</button>
        <button type="button" class="button button-quiet" data-shortcut="#finance-view">Finanças</button>
      </div>`
    : `<div class="club-start-grid">
        <form id="club-create-form" class="club-start-option">
          <p class="eyebrow">DO ZERO</p><h3>Fundar meu clube</h3>
          <label>Nome do clube<input name="name" maxlength="32" minlength="3" placeholder="Ex.: Aurora FC" required></label>
          <label>Cidade<input name="city" maxlength="40" minlength="2" placeholder="Ex.: São Paulo" required></label>
          <label>Estádio<input name="stadium" maxlength="50" minlength="3" placeholder="Ex.: Arena Aurora" required></label>
          <div class="color-pickers">
            <label>Cor principal<input name="primaryColor" type="color" value="#c7fa54" required></label>
            <label>Cor secundária<input name="secondaryColor" type="color" value="#17351f" required></label>
          </div>
          <p class="muted small-note">Comece com ₡10 milhões, reputação inicial e estrutura básica.</p>
          <button class="button button-primary full" type="submit">Criar clube <span>→</span></button>
        </form>
        <div class="club-start-option">
          <p class="eyebrow">ASSUMIR UM TIME</p><h3>Clube existente</h3>
          <div id="available-clubs" class="available-clubs"><span class="muted">Carregando clubes...</span></div>
        </div>
      </div>`;
  $("#club-create-form")?.addEventListener("submit", createClub);
  $("[data-open-team]")?.addEventListener("click", () => showView("#team-view"));
  document.querySelectorAll("[data-shortcut]").forEach((btn) => {
    btn.addEventListener("click", () => showView(btn.dataset.shortcut));
  });
  $(".dashboard-hero")?.classList.toggle("no-club", !data.club);
  if (!data.club) loadAvailableClubs();

  $("#match-tactic").disabled = !data.club;
  $("#match-tactic").value = data.club?.strategy || "balanced";
  $("#match-tactic").onchange = async (e) => {
    try {
      await api("/api/strategy", { method: "PUT", body: { tactic: e.target.value } });
      data.club.strategy = e.target.value;
      showToast("Plano salvo para jogos manuais e automáticos.");
    } catch (error) {
      e.target.value = data.club.strategy;
      showToast(error.message);
    }
  };
  document
    .querySelectorAll(
      "#league-create-form input, #league-create-form button, #league-join-form input, #league-join-form button",
    )
    .forEach((control) => {
      control.disabled = !data.club;
    });
  $("#roster-count").textContent = data.roster.length
    ? `${data.roster.length} atletas`
    : "Escolha um clube para montar o elenco";
  if ($("#match-speed-select")) {
    $("#match-speed-select").value = data.club?.match_speed || "complete";
    $("#match-speed-select").onchange = async (e) => {
      try {
        await api("/api/club-hub/speed", { method: "POST", body: { speed: e.target.value } });
        if (data.club) data.club.match_speed = e.target.value;
        showToast("Velocidade das partidas atualizada.");
      } catch (err) {
        showToast(err.message);
      }
    };
  }
  $("#roster-body").innerHTML =
    data.roster
      .map(
        (playerRow, idx) => `
    <tr><td><button type="button" class="player-link" data-roster-idx="${idx}">${escapeHtml(playerRow.name)}</button></td><td><span class="pos-badge" data-pos="${playerRow.position}">${playerRow.position}</span></td><td>${playerRow.age}</td><td><span class="ovr-pill">${playerRow.overall}</span></td><td>${playerRow.potential}</td></tr>
  `,
      )
      .join("") || `<tr><td colspan="5" class="muted">Seu elenco aparecerá aqui.</td></tr>`;
  $("#roster-body").querySelectorAll("[data-roster-idx]").forEach((btn) => {
    btn.onclick = () => openPlayerProfile(data.roster[Number(btn.dataset.rosterIdx)]);
  });
  const newsFeed = $("#club-news-feed");
  if (newsFeed) {
    const items = data.news || [];
    newsFeed.innerHTML = items.length
      ? items
          .map(
            (n) => `<div class="news-item news-${escapeHtml(n.kind)}">
              <div class="news-item-top"><strong>${escapeHtml(n.title)}</strong><small class="muted">${new Date(n.created_at.replace(" ", "T") + "Z").toLocaleDateString("pt-BR")}</small></div>
              <p>${escapeHtml(n.body)}</p>
            </div>`,
          )
          .join("")
      : `<p class="muted small-note">Sem alertas recentes. Jogue partidas, treine ou envie o olheiro para acompanhar novidades.</p>`;
  }

  $("#recent-matches").innerHTML = data.recentMatches.length
    ? `<h3>ÚLTIMOS RESULTADOS</h3>${data.recentMatches.map((match) => `<div class="recent-row"><span>${escapeHtml(data.club.name)} × ${escapeHtml(match.opponent)}</span><b>${match.home_score} – ${match.away_score}</b></div>`).join("")}`
    : "";
  clubSummary(data);
  renderLeagues(data.leagues);
  renderGeneralLeague(data.generalCompetition);
  renderPersonalLeague(data.personalCompetition);
  showView("#dashboard-view");
  connectRealtime(data.leagues);
}

function renderGeneralLeague(competition) {
  if (!competition) {
    $("#standings-body").innerHTML =
      `<tr><td colspan="8" class="muted">A Liga Geral ainda não está disponível.</td></tr>`;
    $("#fixture-list").innerHTML = `<p class="muted small-note">Calendário indisponível.</p>`;
    return;
  }
  $("#standings-body").innerHTML = competition.standings.length
    ? competition.standings
        .map(
          (row) => `
        <tr class="${row.clubId === competition.clubId ? "my-club-row" : ""}">
          <td>${row.position}</td><td><span class="club-table-crest">${clubBadge(row.emblem, row.clubName)}</span>${escapeHtml(row.clubName)}${row.clubId === competition.clubId ? " <span class='you-tag'>VOCÊ</span>" : ""}</td>
          <td>${row.played}</td><td>${row.won}</td><td>${row.drawn}</td><td>${row.lost}</td>
          <td>${row.goalDifference > 0 ? "+" : ""}${row.goalDifference}</td><td><strong>${row.points}</strong></td>
        </tr>`,
        )
        .join("")
    : `<tr><td colspan="8" class="muted">Assuma ou crie um clube para entrar na classificação.</td></tr>`;

  const fixtures = competition.fixtures || [];
  $("#fixture-list").innerHTML = !competition.clubId
    ? `<p class="muted small-note">Crie ou assuma seu clube para receber partidas da Liga Geral.</p>`
    : fixtures.length
      ? fixtures
          .map((fixture) => {
            const isHome = fixture.home_club_id === competition.clubId;
            const opponent = isHome ? fixture.away_name : fixture.home_name;
            const score =
              fixture.status === "finished" ? `${fixture.home_score} – ${fixture.away_score}` : "";
            const status =
              fixture.status === "finished"
                ? "ENCERRADA"
                : fixture.status === "live"
                  ? "AO VIVO"
                  : "AGENDADA";
            const action =
              fixture.status === "scheduled"
                ? `<button type="button" class="button button-secondary" data-play-fixture="${fixture.id}">Iniciar</button>`
                : `<span class="fixture-status">${status}</span>`;
            return `<div class="fixture-row"><div><span class="fixture-round">RODADA ${fixture.round_number} · ${status}</span><strong>${isHome ? "vs" : "@"} ${escapeHtml(opponent)}</strong></div><b class="fixture-score">${score}</b>${action}</div>`;
          })
          .join("")
      : `<p class="muted small-note">Aguardando outro clube entrar na Liga Geral para gerar o calendário.</p>`;
  renderGeneralLeagueDetail(competition);
  $("#fixture-list")
    .querySelectorAll("[data-play-fixture]")
    .forEach((button) => {
      button.addEventListener("click", () => playFixture(Number(button.dataset.playFixture), button));
    });
}

function standingsTable(rows, userClubId = null, division = null) {
  if (!rows.length)
    return `<p class="muted small-note">A tabela ficará disponível quando a liga for criada.</p>`;
  return `<div class="table-wrap"><table class="standings-table">
    <thead><tr><th>#</th><th>CLUBE</th><th>PJ</th><th>V</th><th>E</th><th>D</th><th>SG</th><th>PTS</th></tr></thead>
    <tbody>${rows
      .filter((row) => division === null || row.division === division)
      .map(
        (row) => `
      <tr class="${row.isUser || row.clubId === userClubId ? "my-club-row" : ""}">
        <td>${row.position}</td>
        <td><span class="club-table-crest">${clubBadge(row.emblem, row.clubName)}</span>${escapeHtml(row.clubName)}
          ${row.isUser || row.clubId === userClubId ? `<span class="you-tag">VOCÊ</span>` : ""}
          ${row.managerName ? `<small class="club-manager">${escapeHtml(row.managerName)} · ${escapeHtml(row.city || "")} · ${row.overall} OVR</small>` : ""}
          ${row.promoted ? `<span class="table-status promoted-tag">SOBE</span>` : ""}
          ${row.relegated ? `<span class="table-status relegated-tag">CAI</span>` : ""}
        </td>
        <td>${row.played}</td><td>${row.won}</td><td>${row.drawn}</td><td>${row.lost}</td>
        <td>${row.goalDifference > 0 ? "+" : ""}${row.goalDifference}</td><td><strong>${row.points}</strong></td>
      </tr>`,
      )
      .join("")}</tbody>
  </table></div>`;
}

function renderGeneralLeagueDetail(competition) {
  if (!$("#general-league-detail")) return;
  $("#general-league-detail").innerHTML = standingsTable(competition?.standings || [], competition?.clubId);
}

function renderPersonalLeague(competition) {
  if (!competition) {
    $("#personal-division-one").innerHTML =
      `<p class="muted small-note">Crie ou assuma seu clube para iniciar a liga pessoal.</p>`;
    $("#personal-division-two").innerHTML = "";
    $("#personal-fixtures-list").innerHTML =
      `<p class="muted small-note">Calendário pessoal indisponível.</p>`;
    return;
  }
  personalLeagueId = competition.league.id;
  seasonHistory();
  $("#personal-season-number").textContent = competition.season.season_number;
  $("#personal-club-division").textContent = `${competition.club.division}ª DIVISÃO`;
  const first = competition.standings.filter((row) => row.division === 1);
  const second = competition.standings.filter((row) => row.division === 2);
  first.forEach((row) => {
    row.relegated = row.position > first.length - competition.promotionCount;
  });
  second.forEach((row) => {
    row.promoted = row.position <= competition.promotionCount;
  });
  $("#personal-division-one").innerHTML = standingsTable(first, competition.club.id, 1);
  $("#personal-division-two").innerHTML = standingsTable(second, competition.club.id, 2);
  const myFixtures = competition.fixtures.filter(
    (fixture) => fixture.home_club_id === competition.club.id || fixture.away_club_id === competition.club.id,
  );
  $("#personal-fixtures-list").innerHTML = myFixtures.length
    ? myFixtures
        .map((fixture) => {
          const live = fixture.status === "live";
          const finished = fixture.status === "finished";
          const home = fixture.home_club_id === competition.club.id;
          const opponent = home ? fixture.away_name : fixture.home_name;
          const score = finished || live ? `${fixture.home_score ?? 0} – ${fixture.away_score ?? 0}` : "—";
          const state = live ? `AO VIVO · ${fixture.live_minute}'` : finished ? "FINALIZADO" : "AGENDADO";
          const action =
            fixture.status === "scheduled"
              ? `<button type="button" class="button button-secondary" data-play-personal="${fixture.id}">Jogar rodada</button>`
              : `<span class="fixture-status">${state}</span>`;
          return `<div class="fixture-row"><div><span class="fixture-round">RODADA ${fixture.round_number} · ${state}</span><strong>${home ? "vs" : "@"} ${escapeHtml(opponent)}</strong></div><b class="fixture-score">${score}</b>${action}</div>`;
        })
        .join("")
    : `<p class="muted small-note">As partidas da sua temporada aparecerão aqui.</p>`;
  $("#personal-fixtures-list")
    .querySelectorAll("[data-play-personal]")
    .forEach((button) => {
      button.addEventListener("click", () =>
        playPersonalFixture(Number(button.dataset.playPersonal), button),
      );
    });
}

async function loadTeam() {
  if (!dashboardData?.club) {
    $("#team-club-name").textContent = "Nenhum clube selecionado";
    $("#lineup-slots").innerHTML =
      `<div class="pitch-empty"><p>Assuma ou funde um clube no Painel para montar sua escalação.</p></div>`;
    return;
  }
  try {
    const data = await api("/api/team");
    renderTeam(data);
  } catch (error) {
    $("#team-club-name").textContent = "Erro ao carregar elenco";
    $("#lineup-slots").innerHTML = `<div class="pitch-empty"><p>${escapeHtml(error.message)}</p></div>`;
    showToast(error.message);
  }
}

function renderTeam(data) {
  teamData = data;
  $("#team-club-name").innerHTML = `${clubBadge(data.club.emblem, data.club.name)} ${escapeHtml(data.club.name)}`;
  $("#team-formation").innerHTML = Object.keys(data.formations)
    .map((f) => "<option>" + f + "</option>")
    .join("");
  $("#team-formation").value = data.formation;
  const roster = [...data.lineup.map((slot) => slot.player).filter(Boolean), ...data.bench];
  const allPlayers = [...new Map(roster.map((player) => [player.id, player])).values()];
  const starters = data.lineup.map((s) => s.player).filter(Boolean);
  const avg = (fn) => (starters.length ? Math.round(starters.reduce((sum, p) => sum + fn(p), 0) / starters.length) : 0);
  if ($("#team-summary")) {
    $("#team-summary").innerHTML = `
      <div><small>OVR Médio (11)</small><strong>${avg((p) => p.overall)}</strong></div>
      <div><small>Energia Média</small><strong>${avg((p) => p.fitness ?? 100)}%</strong></div>
      <div><small>Moral Média</small><strong>${avg((p) => p.morale ?? 75)}%</strong></div>
      <div><small>Formação</small><strong>${escapeHtml(data.formation)}</strong></div>`;
  }
  $("#lineup-slots").innerHTML = ["FWD", "MID", "DEF", "GK"]
    .map(
      (role) => `
    <div class="lineup-line lineup-${role.toLowerCase()}">${data.lineup
      .filter((slot) => slot.position === role)
      .map(
        (slot) => `
      <label class="lineup-player" data-pos="${slot.position}">
        <span class="lineup-role"><span class="pos-badge" data-pos="${slot.position}">${slot.position}</span><span class="ovr-pill">${slot.player ? slot.player.overall : "—"}</span></span>
        <select data-lineup-slot="${slot.slot}" aria-label="Titular ${slot.slot}, posição ${slot.position}">
          <option value="">Escolher atleta</option>
          ${allPlayers
            .filter((p) => (p.position === "GK") === (slot.position === "GK"))
            .map(
              (player) => `
            <option value="${player.id}" ${slot.player?.id === player.id ? "selected" : ""}>
              ${escapeHtml(player.name)} (${player.overall})${player.position !== slot.position ? " (!)" : ""}
            </option>`,
            )
            .join("")}
        </select>
        <span class="lineup-overall">${slot.player ? `<span class="fitness-bar"><i style="width:${slot.player.fitness}%;background:${slot.player.fitness > 70 ? "var(--green)" : slot.player.fitness > 45 ? "var(--amber)" : "var(--red)"}"></i></span><span>${slot.player.fitness}%${slot.player.injury ? " · LES" : ""}</span>` : "Sem atleta"}</span>
      </label>`,
      )
      .join("")}</div>`,
    )
    .join("");
  $("#team-roster-count").textContent = `${allPlayers.length} atletas · ${data.lineup.length} titulares`;
  $("#bench-list").innerHTML = data.bench.length
    ? data.bench
        .map(
          (player) => `
      <article class="bench-player">
        <div class="bench-player-info">
          <div class="bench-player-top"><span class="pos-badge" data-pos="${player.position}">${player.position}</span><span class="ovr-pill">${player.overall}</span><strong>${escapeHtml(player.name)}</strong></div>
          <span class="bench-player-meta">${player.age} anos · POT ${player.potential} · Condição ${player.fitness}% · Moral ${player.morale}%</span>
        </div>
        <button type="button" class="button button-secondary" data-use-player="${player.id}">Escalar</button>
      </article>`,
        )
        .join("")
    : `<p class="muted small-note">Todos os jogadores estão na escalação.</p>`;
  $("#lineup-slots")
    .querySelectorAll("select")
    .forEach((select) => {
      select.addEventListener("change", () => {
        updateLineupOptions();
        const player = allPlayers.find((candidate) => candidate.id === Number(select.value));
        select.closest(".lineup-player").querySelector(".lineup-overall").textContent = player
          ? `OVR ${player.overall} · ${player.age} anos`
          : "Sem atleta";
      });
    });
  $("#bench-list")
    .querySelectorAll("[data-use-player]")
    .forEach((button) => {
      button.addEventListener("click", () => useBenchPlayer(Number(button.dataset.usePlayer)));
    });
  updateLineupOptions();
  teamTools(data, allPlayers);
}

function updateLineupOptions() {
  const selects = [...$("#lineup-slots").querySelectorAll("select")];
  const selectedIds = selects.map((select) => select.value).filter(Boolean);
  selects.forEach((select) => {
    [...select.options].forEach((option) => {
      option.disabled = Boolean(
        option.value && selectedIds.includes(option.value) && option.value !== select.value,
      );
    });
  });
}

function useBenchPlayer(playerId) {
  const player = teamData?.bench.find((candidate) => candidate.id === playerId);
  if (!player) return;

  const targets = teamData.lineup.filter(slot => (slot.position==="GK")===(player.position==="GK"))
    .sort((a,b)=>Number(b.position===player.position)-Number(a.position===player.position));
  const dlg = teamDialog("Quem sai para entrar " + player.name + "?");
  for(const slot of targets){
    const button=document.createElement("button");
    button.className="button button-quiet";
    button.textContent=slot.position+" · "+(slot.player ? slot.player.name+" · OVR "+slot.player.overall : "Vaga livre")+(slot.position!==player.position?" · Improviso":"");
    button.onclick=()=>{
      dlg.close();
      if(!teamData.bench.includes(player)) return showToast("O elenco mudou. Escolha novamente.");
      const replacement=document.querySelector('[data-lineup-slot="'+slot.slot+'"]');
  replacement.value = String(player.id);
  replacement.dispatchEvent(new Event("change"));
  $("#team-feedback").textContent = `${player.name} foi selecionado. Salve a escalação para confirmar.`;
    };
    dlg.append(button);
  }
}

async function saveLineup(event) {
  event.preventDefault();
  $("#team-feedback").textContent = "";
  const slots = [...$("#lineup-slots").querySelectorAll("select")].map((select) => ({
    slot: Number(select.dataset.lineupSlot),
    playerId: Number(select.value),
  }));
  try {
    const data = await api("/api/team/lineup", {
      method: "PUT",
      body: { formation: $("#team-formation").value, slots, duties: teamData.duties },
    });
    renderTeam(data);
    $("#team-feedback").textContent = "Escalação salva. Ela será usada nas próximas partidas.";
  } catch (error) {
    $("#team-feedback").textContent = error.message;
  }
}

let matchesRequest = 0;
async function loadMatches() {
  if (!dashboardData?.club) return;
  const requestId = ++matchesRequest;
  try {
    const { matches } = await api("/api/matches?focus=" + encodeURIComponent(focusedMatch || ""));
    if (
      requestId === matchesRequest &&
      $("#matches-view") &&
      !$("#matches-view").classList.contains("hidden")
    ) {
      renderMatches(matches);
    }
  } catch (error) {
    if (requestId === matchesRequest)
      $("#matches-list").innerHTML = `<p class="form-error">${escapeHtml(error.message)}</p>`;
  }
}

function renderMatches(matches) {
  const statusFilter = $("#match-status-filter").value;
  const competitionFilter = $("#match-competition-filter").value;
  const filtered = matches.filter(
    (match) =>
      (statusFilter === "all" || match.status === statusFilter) &&
      (competitionFilter === "all" || (match.kind || match.competition) === competitionFilter),
  );

  const order=["live","scheduled","finished"];
  filtered.sort((a,b)=>order.indexOf(a.status)-order.indexOf(b.status) ||
    (a.status==="finished"?-1:1)*(Date.parse(a.scheduledAt)-Date.parse(b.scheduledAt)));
  const counts=$("#match-counts");
  counts.replaceChildren();
  for(const option of $("#match-status-filter").options){
    const b=document.createElement("button");
    b.textContent=option.text+" · "+matches.filter(m=>(competitionFilter==="all"||(m.kind||m.competition)===competitionFilter)&&(option.value==="all"||option.value===m.status)).length;
    b.setAttribute("aria-pressed",option.value===statusFilter);
    b.onclick=()=>{$("#match-status-filter").value=option.value;renderMatches(matches)};
    counts.append(b);
  }
  $("#matches-list").innerHTML = filtered.length
    ? filtered
        .map((match) => {
          const live = match.status === "live";
          const finished = match.status === "finished";
          const state = live ? `AO VIVO · ${match.minute || 0}'` : finished ? "FINALIZADO" : "AGENDADO";
          const score = live || finished ? `${match.homeScore ?? 0} – ${match.awayScore ?? 0}` : "vs";
          const key = `${match.competition}:${match.id}`;
          const action = match.canPlay
            ? `<button type="button" class="button button-secondary" data-start-match="${key}">${match.competition === "personal" ? "Jogar rodada" : "Iniciar partida"}</button>`
            : `<button type="button" class="button button-quiet" data-watch-match="${key}">${live ? "Acompanhar" : "Detalhes"}</button>`;
          return `<article class="match-card ${live ? "is-live" : ""}">
      <div class="match-card-meta"><span>${escapeHtml(match.competitionName)} · RODADA ${match.round}</span><span class="${live ? "live-match-label" : "fixture-status"}">${state}</span></div>
      <div class="match-card-score"><span><i>${clubBadge(match.homeEmblem, match.homeName)}</i>${escapeHtml(match.homeName)}</span><strong>${score}</strong><span><i>${clubBadge(match.awayEmblem, match.awayName)}</i>${escapeHtml(match.awayName)}</span></div>
      <small>${match.scheduledAt ? new Date(match.scheduledAt).toLocaleString("pt-BR") : "Data a definir"}</small><div class="match-card-actions">${action}</div>
    </article>`;
        })
        .join("")
    : `<p class="muted small-note">Nenhum jogo corresponde a esses filtros.</p>`;
  $("#matches-list")
    .querySelectorAll("[data-start-match]")
    .forEach((button) => {
      const [competition, id] = button.dataset.startMatch.split(":");
      button.addEventListener("click", () =>
        competition === "general" ? playFixture(Number(id), button) : playPersonalFixture(Number(id), button),
      );
    });
  $("#matches-list")
    .querySelectorAll("[data-watch-match]")
    .forEach((button) => {
      button.addEventListener("click", () => {
        focusedMatch = button.dataset.watchMatch;
        loadMatches();
        $("#matches-view").scrollIntoView();
      });
    });
  if (focusedMatch) {
    const current = matches.find((match) => `${match.competition}:${match.id}` === focusedMatch);
    if (current) showMatchDetails(current);
    else {
      focusedMatch = null;
      $("#touchline").replaceChildren();
      $("#match-detail").classList.add("hidden");
    }
  }
}

function computeMatchMotion(match) {
  const events = match.events || [];
  const last = events[events.length - 1];
  const min = Number(match.minute || 0);
  const homeShare = Number(match.stats?.homePossession ?? 50);
  let ballX = 50;
  let ballY = 50;
  let activeSide = null;
  let highlightId = null;

  if (last && match.status !== "scheduled") {
    activeSide = last.team || null;
    highlightId = last.scorer || last.playerId || null;
    const spreadY = 22 + ((min * 37 + events.length * 19) % 56);
    if (last.type === "goal") {
      ballX = last.team === "home" ? 96 : 4;
      ballY = 47 + (min % 6);
    } else if (last.type === "penalty") {
      ballX = last.team === "home" ? 89 : 11;
      ballY = 50;
    } else if (last.type === "corner") {
      ballX = last.team === "home" ? 97 : 3;
      ballY = min % 2 === 0 ? 6 : 94;
    } else if (last.type === "save" || last.type === "shot" || last.type === "post") {
      const attackingHome = last.type === "save" ? last.team === "away" : last.team === "home";
      ballX = attackingHome ? 85 : 15;
      ballY = 32 + ((min * 23) % 36);
    } else if (last.type === "freeKick" || last.type === "foul" || last.type === "card" || last.type === "red" || last.type === "offside") {
      ballX = last.team === "home" ? 63 : 37;
      ballY = spreadY;
    } else if (last.type === "kickoff" || last.type === "halftime" || last.type === "final") {
      ballX = 50;
      ballY = 50;
    } else if (match.status === "live") {
      const bias = (homeShare - 50) * 0.4;
      ballX = Math.max(24, Math.min(76, 50 + bias + Math.sin(min * 0.7) * 16));
      ballY = 26 + ((min * 31) % 48);
    }
  } else if (match.status === "live") {
    const bias = (homeShare - 50) * 0.4;
    ballX = Math.max(24, Math.min(76, 50 + bias + Math.sin(min * 0.7) * 16));
    ballY = 28 + ((min * 29) % 44);
  }

  return { ballX, ballY, activeSide, highlightId, last };
}

function eventIcon(type) {
  const map = {
    goal: "goal",
    save: "save",
    shot: "shot",
    post: "post",
    card: "card",
    red: "card",
    foul: "foul",
    offside: "offside",
    penalty: "penalty",
    freeKick: "freeKick",
    corner: "corner",
    injury: "injury",
    halftime: "halftime",
    final: "final",
    kickoff: "kickoff",
    var: "var",
    substitution: "substitution",
  };
  return uiIcon(map[type] || "shield");
}

function computePlayerCoords(lineups, motion) {
  const coords = new Map();
  const ballShift = (motion.ballX - 50) * 0.24;
  ["home", "away"].forEach((side) => {
    const players = lineups[side] || [];
    const baseX =
      side === "home" ? { GK: 5.5, DEF: 18, MID: 32, FWD: 44 } : { GK: 94.5, DEF: 82, MID: 68, FWD: 56 };
    const counts = players.reduce(
      (result, player) => ({ ...result, [player.position]: (result[player.position] || 0) + 1 }),
      {},
    );
    const indices = {};
    players.forEach((player, squadIdx) => {
      indices[player.position] = indices[player.position] || 0;
      const index = indices[player.position]++;
      const count = counts[player.position];
      const baseY = count === 1 ? 50 : 14 + index * (72 / (count - 1));
      const xBase = baseX[player.position] || 50;
      const roleFactor = player.position === "GK" ? 0.05 : player.position === "DEF" ? 0.55 : player.position === "MID" ? 0.85 : 0.95;
      let x = Math.max(5, Math.min(95, xBase + ballShift * roleFactor));
      let y = player.position === "GK" ? 50 + (motion.ballY - 50) * 0.12 : Math.max(9, Math.min(91, baseY + (motion.ballY - baseY) * 0.14));
      if (motion.highlightId && player.id === motion.highlightId) {
        x = Math.max(7, Math.min(93, motion.ballX + (side === "home" ? -3 : 3)));
        y = Math.max(10, Math.min(90, motion.ballY));
      }
      coords.set(`${side}:${player.id}`, { x, y, squadIdx });
    });
  });
  return coords;
}

function renderMatchField(lineups, motion = { ballX: 50, ballY: 50, activeSide: null, highlightId: null, last: null }) {
  if (!lineups?.home?.length || !lineups?.away?.length) return "";
  const coords = computePlayerCoords(lineups, motion);
  const markers = ["home", "away"].flatMap((side) =>
    lineups[side].map((player) => {
      const pos = coords.get(`${side}:${player.id}`) || { x: 50, y: 50, squadIdx: 0 };
      const active = motion.highlightId && player.id === motion.highlightId;
      const shortName = escapeHtml((player.name || "").split(" ").pop());
      const title = `${player.name} · ${player.position} · OVR ${player.overall}`;
      return `<span class="field-player ${side}${active ? " is-active" : ""}" data-pid="${player.id}" style="left:${pos.x.toFixed(1)}%;top:${pos.y.toFixed(1)}%" title="${escapeHtml(title)}"><b>${pos.squadIdx + 1}</b><i>${shortName}</i></span>`;
    }),
  );
  const tickerText = motion.last
    ? `<span class="ticker-icon">${eventIcon(motion.last.type)}</span><span><b>${motion.last.minute}'</b> ${escapeHtml(motion.last.text || motion.last.type)}</span>`
    : `<span class="ticker-icon">${uiIcon("kickoff")}</span><span>Aguardando primeiro lance…</span>`;
  const pitchSvg = `<svg class="pitch-lines-svg" viewBox="0 0 1050 680" preserveAspectRatio="none" aria-hidden="true">
    <rect x="20" y="20" width="1010" height="640" fill="none" stroke="rgba(255,255,255,0.42)" stroke-width="3"/>
    <line x1="525" y1="20" x2="525" y2="660" stroke="rgba(255,255,255,0.42)" stroke-width="3"/>
    <circle cx="525" cy="340" r="88" fill="none" stroke="rgba(255,255,255,0.42)" stroke-width="3"/>
    <circle cx="525" cy="340" r="5" fill="rgba(255,255,255,0.6)"/>
    <rect x="20" y="146" width="155" height="388" fill="none" stroke="rgba(255,255,255,0.42)" stroke-width="3"/>
    <rect x="20" y="252" width="54" height="176" fill="none" stroke="rgba(255,255,255,0.42)" stroke-width="3"/>
    <circle cx="126" cy="340" r="4" fill="rgba(255,255,255,0.6)"/>
    <path d="M 175 268 A 88 88 0 0 1 175 412" fill="none" stroke="rgba(255,255,255,0.42)" stroke-width="3"/>
    <rect x="6" y="302" width="14" height="76" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.65)" stroke-width="2.5"/>
    <rect x="875" y="146" width="155" height="388" fill="none" stroke="rgba(255,255,255,0.42)" stroke-width="3"/>
    <rect x="976" y="252" width="54" height="176" fill="none" stroke="rgba(255,255,255,0.42)" stroke-width="3"/>
    <circle cx="924" cy="340" r="4" fill="rgba(255,255,255,0.6)"/>
    <path d="M 875 268 A 88 88 0 0 0 875 412" fill="none" stroke="rgba(255,255,255,0.42)" stroke-width="3"/>
    <rect x="1030" y="302" width="14" height="76" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.65)" stroke-width="2.5"/>
    <path d="M 20 34 A 14 14 0 0 0 34 20" fill="none" stroke="rgba(255,255,255,0.42)" stroke-width="2.5"/>
    <path d="M 1016 20 A 14 14 0 0 0 1030 34" fill="none" stroke="rgba(255,255,255,0.42)" stroke-width="2.5"/>
    <path d="M 20 646 A 14 14 0 0 1 34 660" fill="none" stroke="rgba(255,255,255,0.42)" stroke-width="2.5"/>
    <path d="M 1016 660 A 14 14 0 0 1 1030 646" fill="none" stroke="rgba(255,255,255,0.42)" stroke-width="2.5"/>
  </svg>`;
  return `<div class="pitch-ticker" id="pitch-ticker">${tickerText}</div>
    <div class="tactical-field match-center-field" role="img" aria-label="Escalações no campo tático">
      ${pitchSvg}${markers.join("")}
      <span class="field-ball" id="live-match-ball" style="left:${motion.ballX.toFixed(1)}%;top:${motion.ballY.toFixed(1)}%" aria-hidden="true"></span>
    </div>`;
}

function showMatchDetails(match) {
  if (!match) return;
  const key = `${match.competition}:${match.id}`;
  const signature=JSON.stringify([match.status,match.lineups]);
  const sameMatch = $("#match-detail").dataset.lineup===signature && focusedMatch === key && $("#match-detail").dataset.matchKey === key && !$("#match-detail").classList.contains("hidden");
  focusedMatch = key;
  const motion = computeMatchMotion(match);
  const status =
    match.status === "live"
      ? `<span class="live-dot"></span> AO VIVO · ${match.minute || 0}'`
      : match.status === "finished"
        ? "FINALIZADO"
        : "AGENDADO";
  const stats =
    match.stats && Object.keys(match.stats).length
      ? `
    <div class="match-stat-grid">
      <span>Posse <b>${match.stats.homePossession}% – ${match.stats.awayPossession}%</b></span>
      <span>Finalizações <b>${match.stats.homeShots} – ${match.stats.awayShots}</b></span>
      <span>No alvo <b>${match.stats.homeShotsOnTarget} – ${match.stats.awayShotsOnTarget}</b></span>
      <span>Escanteios <b>${match.stats.homeCorners} – ${match.stats.awayCorners}</b></span>
      <span>Faltas <b>${match.stats.homeFouls ?? "–"} – ${match.stats.awayFouls ?? "–"}</b></span>
      <span>Cartões <b>${match.stats.homeCards ?? "–"} – ${match.stats.awayCards ?? "–"}</b></span>
    </div>`
      : "";
  const eventsHtml = match.events?.length
    ? [...match.events]
        .reverse()
        .map(
          (event, idx) =>
            `<div class="match-event event-type-${escapeHtml(event.type || "info")}${idx === 0 && match.status === "live" ? " current-event" : ""}"><span>${eventIcon(event.type)} ${event.minute}'</span>${escapeHtml(event.text || event.type)}</div>`,
        )
        .join("")
    : `<p class="muted small-note">${match.status === "live" ? "A bola está rolando; os lances aparecerão aqui." : "Ainda não há eventos para exibir."}</p>`;

  matchControls(match);

  if (sameMatch) {
    const statusEl = $("#match-detail-status");
    const scoreEl = $("#match-detail-score");
    const ballEl = $("#live-match-ball");
    const tickerEl = $("#pitch-ticker");
    const statsEl = $("#match-detail-stats");
    const eventsEl = $("#match-detail-events");
    if (statusEl && scoreEl && eventsEl) {
      statusEl.innerHTML = status;
      scoreEl.textContent = `${match.homeScore ?? "–"} : ${match.awayScore ?? "–"}`;
      if (ballEl) {
        ballEl.style.left = `${motion.ballX.toFixed(1)}%`;
        ballEl.style.top = `${motion.ballY.toFixed(1)}%`;
      }
      if (match.lineups?.home?.length && match.lineups?.away?.length) {
        const coords = computePlayerCoords(match.lineups, motion);
        ["home", "away"].forEach((side) => {
          match.lineups[side].forEach((player) => {
            const marker = $(`.field-player.${side}[data-pid="${player.id}"]`);
            const pos = coords.get(`${side}:${player.id}`);
            if (!marker || !pos) return;
            marker.style.left = `${pos.x.toFixed(1)}%`;
            marker.style.top = `${pos.y.toFixed(1)}%`;
            marker.classList.toggle("is-active", Boolean(motion.highlightId && player.id === motion.highlightId));
          });
        });
      }
      if (tickerEl) {
        tickerEl.innerHTML = motion.last
          ? `<span class="ticker-icon">${eventIcon(motion.last.type)}</span><span><b>${motion.last.minute}'</b> ${escapeHtml(motion.last.text || motion.last.type)}</span>`
          : `<span class="ticker-icon">${uiIcon("kickoff")}</span><span>Aguardando primeiro lance…</span>`;
      }
      if (statsEl) statsEl.innerHTML = stats;
      eventsEl.innerHTML = eventsHtml;
      return;
    }
  }

  const lineups =
    match.lineups?.home?.length || match.lineups?.away?.length
      ? `
    <aside class="match-center-lineups">
      <div class="match-feed-head">
        <p class="eyebrow">${match.lineups.homeRating ?? "—"} OVR × ${match.lineups.awayRating ?? "—"} OVR</p>
        <h3>Escalações</h3>
      </div>
      ${match.lineups.mvp && match.status === "finished" ? `<div class="mvp-banner"><span>CRAQUE DO JOGO</span><strong>${escapeHtml(match.lineups.mvp.name)}</strong><b class="ovr-pill">${match.lineups.mvp.rating}</b></div>` : ""}
      <div class="side-lineups-scroll">
        <div class="side-lineup-block">
          <h4>${escapeHtml(match.homeName)} · ${escapeHtml(match.lineups.homeFormation || "")} ${match.lineups.homeBot ? '<span class="tag tag-muted">IA</span>' : ""}</h4>
          ${(match.lineups.home || []).map((player, i) => `<div class="side-player-row"><b>${i + 1}</b><span class="pos-badge" data-pos="${player.position}">${player.position}</span><span class="side-player-name">${player.captain ? "<b>(C)</b> " : ""}${escapeHtml(player.name)}</span><small>${match.status !== "scheduled" && player.rating ? player.rating.toFixed(1) : player.overall}</small></div>`).join("")}
        </div>
        <div class="side-lineup-block">
          <h4>${escapeHtml(match.awayName)} · ${escapeHtml(match.lineups.awayFormation || "")} ${match.lineups.awayBot ? '<span class="tag tag-muted">IA</span>' : ""}</h4>
          ${(match.lineups.away || []).map((player, i) => `<div class="side-player-row"><b>${i + 1}</b><span class="pos-badge" data-pos="${player.position}">${player.position}</span><span class="side-player-name">${player.captain ? "<b>(C)</b> " : ""}${escapeHtml(player.name)}</span><small>${match.status !== "scheduled" && player.rating ? player.rating.toFixed(1) : player.overall}</small></div>`).join("")}
        </div>
      </div>
    </aside>`
      : "";

  $("#match-detail").dataset.lineup=signature;
  $("#match-detail").dataset.matchKey = key;
  $("#match-detail").innerHTML = `
    <div class="panel-heading">
      <div>
        <p class="eyebrow">${escapeHtml(match.competitionName)} · RODADA ${match.round}</p>
        <h2 id="match-detail-status" class="match-status-title">${status}</h2>
      </div>
      <button type="button" class="button button-quiet" data-close-match>Fechar</button>
    </div>
    <div class="scoreline">
      <span>${clubBadge(match.homeEmblem, match.homeName)} ${escapeHtml(match.homeName)}</span>
      <strong id="match-detail-score">${match.homeScore ?? "–"} : ${match.awayScore ?? "–"}</strong>
      <span>${clubBadge(match.awayEmblem, match.awayName)} ${escapeHtml(match.awayName)}</span>
    </div>
    ${match.canPlay ? '<div class="match-kickoff-row"><button class="button button-primary" id="kickoff-now">Iniciar agora</button></div>' : ""}
    <div class="match-center-grid ${lineups ? "has-lineups" : ""}">
      <div class="match-center-main">
        ${renderMatchField(match.lineups, motion)}
        <div id="match-detail-stats">${stats}</div>
      </div>
      <aside class="match-center-side">
        <div class="match-feed-head">
          <p class="eyebrow">TRANSMISSÃO</p>
          <h3>Lances da partida</h3>
        </div>
        <div id="match-detail-events" class="event-list">${eventsHtml}</div>
      </aside>
      ${lineups}
    </div>`;
  if ($("#kickoff-now"))
    $("#kickoff-now").onclick = (e) =>
      (match.competition === "personal" ? playPersonalFixture : playFixture)(match.id, e.target);
  $("#match-detail").classList.remove("hidden");
  $("[data-close-match]")?.addEventListener("click", () => {
    focusedMatch = null;
    delete $("#match-detail").dataset.matchKey;
    $("#touchline").replaceChildren();
    $("#match-detail").classList.add("hidden");
  });
}

setInterval(() => {
  if (
    focusedMatch &&
    !$("#matches-view").classList.contains("hidden") &&
    $("#match-detail h2")?.textContent.includes("AO VIVO")
  )
    scheduleMatches();
}, 1750);
let matchTimer;
function scheduleMatches() {
  if (matchTimer) return;
  matchTimer = setTimeout(() => {
    matchTimer = null;
    if (!$("#matches-view").classList.contains("hidden")) loadMatches();
  }, 350);
}
function connectRealtime(leagues) {
  if (!socket) {
    socket = window.io();
    socket.on("league:season:finished", (s) => showToast("Campeão da liga · " + s.champion.clubName));
    let businessTimer;
    function syncBusiness(own){
      clearTimeout(businessTimer);
      businessTimer=setTimeout(()=>{
        const current=views.find(v=>!$(v).classList.contains("hidden"));
        if(current==="#market-view"||current==="#finance-view")openMarket(current);
        else if(own&&current==="#dashboard-view")refreshCurrentDashboard();
        else if(own&&current==="#team-view")loadTeam();
      },180);
    }
    socket.on("market:changed",()=>syncBusiness(false));
    socket.on("market:updated",()=>syncBusiness(true));
    socket.on("connect", () => {
      subscribedLeagueIds.forEach((leagueId) => socket.emit("league:join", leagueId));
      if (personalLeagueId) socket.emit("personal:join", personalLeagueId);
    });
    socket.on("league:standings:update", (update) => {
      if (activeLeague === update.leagueId && $("#league-dialog").open) leagueBoard(activeLeague);
      if (Number(update.leagueId) === generalLeagueId) refreshGeneralLeague();
    });
    socket.on("league:fixture:update", (update) => {
      if (Number(update.leagueId) === generalLeagueId && !update.type) refreshGeneralLeague();
    });
    socket.on("match:started", (match) => {
      if (Number(match.leagueId) === generalLeagueId || Number(match.personalLeagueId) === personalLeagueId) {
        showToast(
          match.competition === "personal"
            ? "Rodada da Liga Pessoal iniciada."
            : "Partida da Liga Geral iniciada.",
        );
        scheduleMatches();
      }
    });
    socket.on("match:event", (event) => {
      if (event.type === "goal") showToast(event.text);
      scheduleMatches();
    });
    socket.on("match:finished", (match) => {
      if (!$("#calendar-view").classList.contains("hidden") && match.competition !== "personal")
        loadCalendar();
      if (match.leagueId && subscribedLeagueIds.has(Number(match.leagueId))) {
        showToast("Resultado confirmado. Classificação atualizada.");
        refreshCurrentDashboard();
      }
      if (Number(match.personalLeagueId) === personalLeagueId) scheduleMatches();
    });
    socket.on("personal:fixture:update", () => {
      scheduleMatches();
    });
    socket.on("personal:standings:update", () => {
      refreshPersonalLeague();
      refreshCurrentDashboard();
    });
    socket.on("personal:season:finished", (update) => {
      showToast(`Temporada ${update.finishedSeason} encerrada. Promoções e rebaixamentos confirmados.`);
    });
    socket.on("match:error", (error) => {
      showToast(error.message || "Uma partida foi interrompida.");
      loadMatches();
    });
    socket.on("league:message", (message) => {
      if (activeLeague && Number(message.leagueId) === activeLeague) appendMessage(message);
    });
  }
  const leagueIds = [...leagues.map((league) => league.id), generalLeagueId].filter(Boolean);
  leagueIds.forEach((leagueId) => {
    if (subscribedLeagueIds.has(leagueId)) return;
    subscribedLeagueIds.add(leagueId);
    if (socket.connected) socket.emit("league:join", leagueId);
  });
  if (personalLeagueId && socket.connected) socket.emit("personal:join", personalLeagueId);
}

async function refreshGeneralLeague() {
  try {
    const competition = await api("/api/leagues/general");
    renderGeneralLeague(competition);
  } catch (error) {
    showToast(error.message);
  }
}

async function refreshPersonalLeague() {
  try {
    const competition = await api("/api/leagues/personal");
    renderPersonalLeague(competition);
    if (dashboardData) dashboardData.personalCompetition = competition;
  } catch (error) {
    showToast(error.message);
  }
}

async function refreshCurrentDashboard() {
  try {
    const currentView = views.find((view) => !$(view).classList.contains("hidden")) || "#dashboard-view";
    const data = await api("/api/dashboard");
    renderDashboard(data);
    if (currentView !== "#dashboard-view") showView(currentView);
  } catch (error) {
    showToast(error.message);
  }
}

async function playFixture(fixtureId, button) {
  button.disabled = true;
  try {
    await api(`/api/fixtures/${fixtureId}/play`, {
      method: "POST",
      body: { tactic: $("#match-tactic").value },
    });
    focusedMatch = "general:" + fixtureId;
    showToast("Partida ao vivo! Acompanhe os lances na central de jogos.");
    showView("#matches-view");
    await loadMatches();
  } catch (error) {
    showToast(error.message);
    button.disabled = false;
  }
}

async function playPersonalFixture(fixtureId, button) {
  button.disabled = true;
  try {
    await api(`/api/personal-fixtures/${fixtureId}/play`, {
      method: "POST",
      body: { tactic: $("#match-tactic").value },
    });
    focusedMatch = "personal:" + fixtureId;
    showToast("Rodada iniciada! Os jogos das duas divisões estão acontecendo.");
    showView("#matches-view");
    await loadMatches();
  } catch (error) {
    showToast(error.message);
    button.disabled = false;
  }
}

async function loadAvailableClubs() {
  const container = $("#available-clubs");
  if (!container) return;
  try {
    const { clubs } = await api("/api/clubs/available");
    if (!$("#available-clubs")) return;
    container.innerHTML = clubs.length
      ? clubs
          .map(
            (club) => `
          <div class="available-club">
            <div><strong>${escapeHtml(club.name)}</strong><small>${escapeHtml(club.city)} · ${escapeHtml(club.stadium)} · OVR ${club.rating} · ₡${Number(club.balance).toLocaleString("pt-BR")}</small></div>
            <button type="button" class="button button-quiet" data-assume-club="${club.id}">Assumir</button>
          </div>`,
          )
          .join("")
      : `<p class="muted small-note">Não há clubes disponíveis agora.</p>`;
    container.querySelectorAll("[data-assume-club]").forEach((button) => {
      button.addEventListener("click", () => assumeClub(Number(button.dataset.assumeClub), button));
    });
  } catch (error) {
    container.innerHTML = `<p class="form-error">${escapeHtml(error.message)}</p>`;
  }
}

async function assumeClub(clubId, button) {
  button.disabled = true;
  try {
    const data = await api("/api/clubs/assume", { method: "POST", body: { clubId } });
    renderDashboard(data);
    showToast("Você assumiu o clube e recebeu o elenco.");
  } catch (error) {
    showToast(error.message);
    button.disabled = false;
    loadAvailableClubs();
  }
}

function escapeHtml(value) {
  return String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character],
  );
}

function renderLeagues(leagues) {
  $("#league-list").innerHTML = leagues.length
    ? leagues
        .map(
          (league) =>
            `<div class="league-row"><div><strong>${escapeHtml(league.name)}</strong><span class="invite-code">CONVITE ${escapeHtml(league.invite_code)} · ${league.members} membro(s)</span></div><button type="button" data-league-id="${league.id}" data-league-name="${escapeHtml(league.name)}">Abrir chat</button></div>`,
        )
        .join("")
    : `<p class="muted small-note" style="text-align:left">Crie uma liga e convide seus amigos com o código.</p>`;
  $("#league-list")
    .querySelectorAll("[data-league-id]")
    .forEach((button) => {
      button.addEventListener("click", () =>
        openLeague(Number(button.dataset.leagueId), button.dataset.leagueName),
      );
    });
}

async function loadApp() {
  try {
    const session = await api("/api/auth/me");
    if (!session.user) {
      showView("#auth-view");
      return;
    }
    const data = await api("/api/dashboard");
    if (!data.careers.length) {
      $("#welcome-user").textContent = data.user.username;
      showView("#onboarding-view");
      $("#account-bar").classList.remove("hidden");
    } else {
      renderDashboard(data);
    }
  } catch (error) {
    showView("#auth-view");
  }
}

async function createClub(event) {
  event.preventDefault();
  try {
    const body = Object.fromEntries(new FormData($("#club-create-form")).entries());
    const data = await api("/api/clubs", { method: "POST", body });
    renderDashboard(data);
    showToast("Clube fundado! Seu elenco já está pronto.");
  } catch (error) {
    showToast(error.message);
  }
}

function renderMatch(result, clubName, opponent) {
  const won = result.homeScore > result.awayScore;
  const draw = result.homeScore === result.awayScore;
  const outcome = won ? "VITÓRIA" : draw ? "EMPATE" : "DERROTA";
  const homePositions = [
    [7, 50],
    [19, 18],
    [19, 39],
    [19, 61],
    [19, 82],
    [34, 18],
    [34, 39],
    [34, 61],
    [34, 82],
    [44, 38],
    [44, 62],
  ];
  const awayPositions = [
    [93, 50],
    [81, 18],
    [81, 39],
    [81, 61],
    [81, 82],
    [66, 18],
    [66, 39],
    [66, 61],
    [66, 82],
    [56, 38],
    [56, 62],
  ];
  const players = [
    ...homePositions.map(([x, y], i) => ({ x, y, team: "home", number: i + 1 })),
    ...awayPositions.map(([x, y], i) => ({ x, y, team: "away", number: i + 1 })),
  ];
  const matchEvents = result.events.filter((event) => event.minute > 0 && event.minute < 90);
  $("#match-result").innerHTML = `
    <div class="scoreline"><span>${escapeHtml(clubName)}</span><strong>${result.homeScore} – ${result.awayScore}</strong><span>${escapeHtml(opponent)}</span></div>
    <p class="match-statline">Posse ${result.stats.homePossession}% – ${result.stats.awayPossession}% · Finalizações ${result.stats.homeShots} – ${result.stats.awayShots} · ${outcome}</p>
    <div class="tactical-field" role="img" aria-label="Campo tático 2D com as formações das duas equipes">
      <div class="field-halfway"></div><div class="field-circle"></div><div class="field-box field-box-home"></div><div class="field-box field-box-away"></div>
      ${players.map((player) => `<span class="field-player ${player.team}" style="left:${player.x}%;top:${player.y}%" aria-hidden="true">${player.number}</span>`).join("")}
      <span id="match-ball" class="field-ball" aria-hidden="true"></span>
    </div>
    <div class="event-list">${matchEvents.map((event, index) => `<div id="match-event-${index}" class="match-event"><span>${event.minute}'</span>${escapeHtml(event.text)}</div>`).join("") || `<div class="match-event">Partida sem eventos de destaque.</div>`}</div>`;
  $("#match-result").classList.remove("hidden");
  let eventIndex = 0;
  const ball = $("#match-ball");
  const replayNextEvent = () => {
    if (eventIndex >= matchEvents.length) {
      ball.style.left = "50%";
      ball.style.top = "50%";
      return;
    }
    const event = matchEvents[eventIndex];
    ball.style.left = `${event.team === "home" ? 31 + (event.minute % 14) : 69 - (event.minute % 14)}%`;
    ball.style.top = `${18 + ((event.minute * 29) % 64)}%`;
    const row = $(`#match-event-${eventIndex}`);
    row.classList.add("current-event");
    row.scrollIntoView({ block: "nearest" });
    eventIndex += 1;
    window.setTimeout(replayNextEvent, 420);
  };
  replayNextEvent();
}

async function openLeague(leagueId, leagueName) {
  activeLeague = leagueId;
  $("#dialog-league-name").textContent = leagueName;
  leagueBoard(leagueId);
  try {
    const { messages } = await api(`/api/leagues/${leagueId}/messages`);
    $("#chat-messages").innerHTML = "";
    messages.forEach(appendMessage);
    connectRealtime([]);
    subscribedLeagueIds.add(leagueId);
    socket.emit("league:join", leagueId, (response) => {
      if (response.error) showToast(response.error);
    });
    $("#league-dialog").showModal();
  } catch (error) {
    showToast(error.message);
  }
}

function appendMessage(message) {
  const row = document.createElement("div");
  row.className = "chat-message";
  const author = document.createElement("strong");
  author.textContent = message.username;
  const time = document.createElement("small");
  time.textContent = new Date(message.created_at).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  const text = document.createElement("p");
  text.textContent = message.message;
  row.append(author, time, text);
  $("#chat-messages").append(row);
  $("#chat-messages").scrollTop = $("#chat-messages").scrollHeight;
}

document
  .querySelectorAll(".auth-tab")
  .forEach((tab) => tab.addEventListener("click", () => setAuthMode(tab.dataset.authMode)));

$("#auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("#auth-error").textContent = "";
  const fields = new FormData(event.currentTarget);
  const body = Object.fromEntries(fields.entries());
  try {
    const endpoint = authMode === "register" ? "/api/auth/register" : "/api/auth/login";
    await api(endpoint, { method: "POST", body });
    await loadApp();
  } catch (error) {
    $("#auth-error").textContent = error.message;
  }
});

$("#career-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("#career-error").textContent = "";
  const body = Object.fromEntries(new FormData(event.currentTarget).entries());
  try {
    const data = await api("/api/careers", { method: "POST", body });
    renderDashboard(data);
  } catch (error) {
    $("#career-error").textContent = error.message;
  }
});

$("#league-create-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    const data = await api("/api/leagues", {
      method: "POST",
      body: Object.fromEntries(new FormData(form).entries()),
    });
    renderLeagues(data.leagues);
    form.reset();
    showToast("Liga criada! Compartilhe o código de convite.");
  } catch (error) {
    showToast(error.message);
  }
});

$("#league-join-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    const data = await api("/api/leagues/join", {
      method: "POST",
      body: Object.fromEntries(new FormData(form).entries()),
    });
    renderLeagues(data.leagues);
    form.reset();
    showToast("Você entrou na liga!");
  } catch (error) {
    showToast(error.message);
  }
});

$("#chat-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = event.currentTarget.elements.message;
  if (!socket || !activeLeague) return;
  socket.emit("league:message", { leagueId: activeLeague, message: input.value }, (response) => {
    if (response.error) showToast(response.error);
    else input.value = "";
  });
});

$("#logout-button").addEventListener("click", async () => {
  await api("/api/auth/logout", { method: "POST" }).catch(() => {});
  if (socket) socket.disconnect();
  socket = null;
  activeLeague = null;
  generalLeagueId = null;
  personalLeagueId = null;
  dashboardData = null;
  teamData = null;
  focusedMatch = null;
  $("#touchline").replaceChildren();
  $("#match-detail").replaceChildren();
  $("#match-detail").classList.add("hidden");
  subscribedLeagueIds.clear();
  showView("#auth-view");
});
$("#dialog-close").addEventListener("click", () => $("#league-dialog").close());

document.querySelectorAll("#game-nav [data-view]").forEach((button) => {
  button.addEventListener("click", () => {
    if (button.dataset.view === "#dashboard-view") loadApp();
    else showView(button.dataset.view);
  });
});
$("#team-lineup-form").addEventListener("submit", saveLineup);
$("#team-formation").addEventListener("change", () => {
  if (!teamData) return;
  const positions = teamData.formations[$("#team-formation").value];
  const players = [...teamData.lineup.map((slot) => slot.player).filter(Boolean), ...teamData.bench];
  const selectedIds = [...$("#lineup-slots").querySelectorAll("select")]
    .map((select) => Number(select.value))
    .filter(Boolean);
  const used = new Set();
  const lineup = positions.map((position, index) => {
    const selected = players.find(
      (player) => selectedIds.includes(player.id) && player.position === position && !used.has(player.id),
    );
    const fallback =
      selected ||
      players.find((player) => player.position === position && !used.has(player.id)) ||
      players.find((p) => p.position !== "GK" && !used.has(p.id));
    if (fallback) used.add(fallback.id);
    return { slot: index + 1, position, player: fallback || null };
  });
  renderTeam({
    ...teamData,
    formation: $("#team-formation").value,
    lineup,
    bench: players.filter((player) => !used.has(player.id)),
  });
  $("#team-feedback").textContent = "Formação alterada. Revise os titulares e salve.";
});
$("#match-status-filter").addEventListener("change", loadMatches);
$("#match-competition-filter").addEventListener("change", loadMatches);
$("#matches-refresh").addEventListener("click", loadMatches);

loadApp();

function teamDialog(title){
  const dlg=document.createElement("dialog");
  dlg.className="team-dialog";
  dlg.innerHTML='<button class="button button-quiet">Fechar</button><h2></h2>';
  dlg.querySelector("h2").textContent=title;
  dlg.querySelector("button").onclick=()=>dlg.close();
  dlg.onclose=()=>dlg.remove();
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}
function sectionChoices(parent,groups){
  const nav=document.createElement("div");
  nav.className="choices";
  groups[0][1].before(nav);
  groups.forEach(([name,...nodes],i)=>{
    const button=document.createElement("button");
    button.textContent=name;
    button.onclick=()=>{
      parent.dataset.pane=i;
      groups.forEach(([, ...parts],j)=>{
        nav.children[j].setAttribute("aria-pressed",i===j);
        parts.forEach(part=>part.classList.toggle("hidden",i!==j));
      });
    };
    nav.append(button);
  });
  nav.children[Number(parent.dataset.pane)||0].click();
}
sectionChoices($("#leagues-view"),[
  ["Liga pessoal · IA",$("#leagues-view .division-grid"),$(".personal-calendar-panel")],
  ["Liga geral · Online",$("#leagues-view .standings-panel")]
]);
// Keep navigation above both league panels.
$("#leagues-view .screen-heading").after($("#leagues-view .choices"));
$("#shortcuts").onclick=e=>{if(e.target.dataset.go)showView("#"+e.target.dataset.go+"-view")};
