function clubSummary(data) {
  const competition = data.personalCompetition;
  const panel = $("#club-panel");
  if (!competition || !data.club) return;
  const row = competition.standings.find((r) => r.isUser);
  const next = competition.fixtures.find(
    (f) => f.status !== "finished" && [f.home_club_id, f.away_club_id].includes(row.clubId),
  );
  const rival = next?.home_club_id === row.clubId ? next.away_name : next?.home_name;
  panel.innerHTML += `<div class="trainer-next-match">
    <div><small>LIGA PESSOAL · ${row.division}ª DIVISÃO</small><strong>${row.position}º lugar · ${row.points} pts</strong></div>
    ${next ? `<button class="button button-quiet" type="button">R${next.round_number} × ${escapeHtml(rival)} →</button>` : ""}
  </div>`;
  if (next) panel.querySelector("button").onclick = () => showView("#leagues-view");
}
function scorersTable(rows) {
  return rows?.length
    ? `<div class="table-wrap"><table class="scorers-table"><thead><tr><th>#</th><th>Jogador</th><th>Clube</th><th>Gols</th></tr></thead><tbody>${rows
        .slice(0, 25)
        .map(
          (p, i) =>
            `<tr><td><span class="rank-num ${i < 3 ? "top-rank" : ""}">${i + 1}</span></td><td><strong>${escapeHtml(p.name)}</strong></td><td class="muted">${escapeHtml(p.club)}</td><td><span class="ovr-pill">${p.goals}</span></td></tr>`,
        )
        .join("")}</tbody></table></div>`
    : `<p class="muted small-note">Nenhum gol registrado.</p>`;
}
async function loadStatistics() {
  const panel = $("#stats-view");
  panel.innerHTML = "<p>Carregando artilharia…</p>";
  try {
    const { online, local, history } = await api("/api/statistics");
    panel.innerHTML = `<div class="screen-heading"><div><p class="eyebrow">TEMPORADA ATUAL</p><h1>Estatísticas</h1></div></div>
      <div class="division-grid"><section class="panel"><h2>Liga Geral · Artilharia</h2>${scorersTable(online)}</section>
      <section class="panel"><h2>Liga Pessoal · Artilharia</h2>${scorersTable(local)}</section></div>
      <section class="panel"><h2>Arquivo da Liga Geral</h2>${
        history
          .map(
            (
              s,
            ) => `<details><summary>${s.year} · ${escapeHtml(s.champion?.clubName || "Sem registro")}</summary>
        ${(s.standings || []).map((r) => `<p>${r.position}º · ${escapeHtml(r.clubName)} · ${r.points} pts</p>`).join("")}
        ${scorersTable(s.scorers)}</details>`,
          )
          .join("") || "<p>Nenhuma temporada encerrada.</p>"
      }</section>`;
  } catch (error) {
    panel.textContent = error.message;
  }
}

async function loadCalendar() {
  const panel = $("#calendar-view");
  panel.innerHTML = "<p>Carregando compromissos…</p>";
  try {
    const { matches } = await api("/api/matches?focus=");
    const fixtures = matches
      .filter((f) => f.mine)
      .sort((a, b) => new Date(a.scheduledAt) - new Date(b.scheduledAt));
    panel.innerHTML = `<div class="screen-heading"><div><p class="eyebrow">HORÁRIO LOCAL · MEU CLUBE</p><h1>Calendário</h1>
      <p class="muted">Os jogos começam automaticamente no horário marcado com o servidor em execução. Você também pode antecipá-los.</p></div></div>
      <section class="panel"><div class="calendar-list">${
        fixtures
          .map(
            (m, i) => `<div class="business-row calendar-row">
      <div class="calendar-info">
        <div class="calendar-meta"><span class="tag ${m.status === "live" ? "" : "tag-muted"}">${escapeHtml(m.competitionName)} · R${m.round}</span><small class="muted">${new Date(m.scheduledAt).toLocaleString("pt-BR")}</small></div>
        <strong class="calendar-matchup">${escapeHtml(m.homeName)} <span class="calendar-score">${m.status === "scheduled" ? "×" : m.homeScore + " – " + m.awayScore}</span> ${escapeHtml(m.awayName)}</strong>
      </div>
      <button class="button ${m.status === "live" ? "button-primary" : "button-quiet"}" data-calendar="${i}">${m.status === "finished" ? "Resultado" : m.status === "live" ? "Ao vivo" : "Ver partida"}</button></div>`,
          )
          .join("") || `<p class="muted small-note">Sem jogos na agenda.</p>`
      }</div></section>`;
    for (const b of panel.querySelectorAll("[data-calendar]"))
      b.onclick = () => {
        const m = fixtures[b.dataset.calendar];
        focusedMatch = m.competition + ":" + m.id;
        $("#match-status-filter").value = "all";
        $("#match-competition-filter").value = "all";
        showView("#matches-view");
        window.scrollTo(0, 0);
      };
  } catch (error) {
    panel.textContent = error.message;
  }
}

async function leagueBoard(id) {
  const section = $("#private-table");
  try {
    const [{ standings }, { fixtures }] = await Promise.all(
      ["standings", "fixtures"].map((path) => api("/api/leagues/" + id + "/" + path)),
    );
    if (activeLeague !== id) return;
    section.innerHTML = `<summary>Classificação e jogos · ${standings.length} clubes</summary>
      ${standings.map((r) => `<p>${r.position}º · ${escapeHtml(r.clubName)} · ${r.played} J · ${r.points} pts</p>`).join("")}
      ${fixtures.map((f) => `<p>R${f.round_number} · ${escapeHtml(f.home_name)} ${f.status === "scheduled" ? "×" : f.home_score + " – " + f.away_score} ${escapeHtml(f.away_name)}</p>`).join("")}`;
  } catch (error) {
    section.textContent = error.message;
  }
}
