function matchControls(match) {
  const c = match.control;
  const area = $("#touchline");
  if (!c || match.status !== "live") {
    area.replaceChildren();
    return;
  }
  const key =
    match.competition + ":" + match.id + ":" + c.subs + ":" + c.delegated + (c.delegated ? ":" + c.tactic + ":" + c.pressure : "");
  if (area.firstElementChild?.dataset.key === key) return;
  const options = (players, preferId = null) =>
    players
      .map(
        (p) =>
          `<option value="${p.id}" ${p.id === preferId ? "selected" : ""}>${p.position} · ${escapeHtml(p.name)}</option>`,
      )
      .join("");
  const starters = match.lineups[c.side] || [];
  const defaultOut = starters.find((p) => p.position !== "GK") || starters[0];
  const compatBench = (outPlayer) =>
    c.bench.filter((b) => (outPlayer?.position === "GK") === (b.position === "GK"));
  const defaultIn = compatBench(defaultOut)[0] || c.bench[0];
  const tactics = {
    balanced: "Equilibrada",
    attacking: "Ofensiva",
    defensive: "Defensiva",
    possession: "Posse",
    counter: "Contra-ataque",
  };
  area.innerHTML = `<section data-key="${key}" class="panel touchline-panel">
    <div class="touchline-head">
      <div><p class="eyebrow">ÁREA TÉCNICA</p><h3>Comandos da Beira do Campo</h3></div>
      <div class="touchline-head-actions">
        <span class="tag">${c.subs}/5 TROCAS</span>
        <button type="button" class="button button-quiet" id="delegate">${c.delegated ? "IA ativa · Retomar comando" : "Delegar à IA"}</button>
      </div>
    </div>
    <div class="touchline-grid">
      <div class="touchline-card">
        <span class="touchline-card-title">1. Tática e Pressão</span>
        <div class="controls touchline-group">
          <label>Estratégia<select id="instruction">${Object.entries(tactics)
            .map(([id, name]) => `<option value="${id}" ${id === c.tactic ? "selected" : ""}>${name}</option>`)
            .join("")}</select></label>
          <label>Pressão<select id="press">${["Baixa", "Normal", "Alta"].map((name, i) => `<option value="${i}" ${i === c.pressure ? "selected" : ""}>${name}</option>`).join("")}</select></label>
          <button class="button button-primary" id="adjust" type="button">Aplicar</button>
        </div>
      </div>
      ${
        c.subs < 5 && c.bench.length
          ? `<div class="touchline-card">
        <span class="touchline-card-title">2. Fazer Substituição</span>
        <div class="controls touchline-group">
          <label>Sai (Em campo)<select id="out">${options(starters, defaultOut?.id)}</select></label>
          <label>Entra (Banco)<select id="incoming">${options(compatBench(defaultOut), defaultIn?.id)}</select></label>
          <button class="button button-secondary" id="sub" type="button">Substituir</button>
        </div>
      </div>`
          : `<div class="touchline-card"><span class="touchline-card-title">2. Substituições</span><p class="muted small-note">${c.subs >= 5 ? "Limite de 5 substituições atingido." : "Sem reservas disponíveis."}</p></div>`
      }
    </div>
  </section>`;
  if ($("#out") && $("#incoming")) {
    $("#out").onchange = () => {
      const outPlayer = starters.find((p) => p.id === +$("#out").value);
      const list = compatBench(outPlayer);
      $("#incoming").innerHTML = options(list, list[0]?.id);
    };
  }
  async function send(body) {
    try {
      await api("/api/control/" + match.competition + "/" + match.id, { method: "POST", body });
      showToast("Instrução recebida pela equipe.");
      await loadMatches();
    } catch (error) {
      showToast(error.message);
    }
  }
  $("#delegate").onclick = () => send({ delegated: !c.delegated });
  $("#adjust").onclick = () => send({ pressure: +$("#press").value, tactic: $("#instruction").value });
  if ($("#sub")) $("#sub").onclick = () => send({ out: +$("#out").value, incoming: +$("#incoming").value });
}

function teamTools(data, players) {
  const pitch = $("#lineup-slots");
  const assignments = { captain: "Capitão", penalty: "Pênaltis", freeKick: "Faltas", corner: "Escanteios" };
  $("#duties").innerHTML = Object.entries(assignments)
    .map(
      ([role, label]) =>
        `<label>${label}<select data-duty="${role}"><option value="">Automático</option>${data.lineup
          .filter((s) => s.player)
          .map(
            ({ player: p }) =>
              `<option value="${p.id}" ${data.duties[role] === p.id ? "selected" : ""}>${escapeHtml(p.name)}</option>`,
          )
          .join("")}</select></label>`,
    )
    .join("");
  for (const select of document.querySelectorAll("[data-duty]")) {
    data.duties[select.dataset.duty] = +select.value;
    select.onchange = () => (data.duties[select.dataset.duty] = +select.value);
  }
  function move(id, slot) {
    const target = data.lineup[slot - 1];
    const source = data.lineup.find((s) => s.player?.id === id);
    const player = players.find((p) => p.id === id);
    if (player && (target.position === "GK") !== (player.position === "GK")) {
      showToast("O goleiro precisa jogar no gol.");
      renderTeam(data);
      return;
    }
    if (source) source.player = target.player;
    target.player = player || null;
    data.bench = players.filter((p) => !data.lineup.some((s) => s.player === p));
    renderTeam(data);
  }
  for (const node of document.querySelectorAll(".lineup-player,.bench-player")) {
    const select = node.querySelector("select");
    const id = select?.value || node.querySelector("[data-use-player]")?.dataset.usePlayer;
    node.draggable = !!id;
    node.ondragstart = (e) => e.dataTransfer.setData("text/plain", id);
    if (select) {
      select.onchange = () => move(+select.value, +select.dataset.lineupSlot);
      node.ondragover = (e) => e.preventDefault();
      node.ondrop = (e) => {
        e.preventDefault();
        move(+e.dataTransfer.getData("text/plain"), +select.dataset.lineupSlot);
      };
    }
  }
  const rows = [1, ...data.formation.split("-").map(Number)];
  const cards = [...pitch.querySelectorAll("label")].sort(
    (a, b) =>
      +a.querySelector("select").dataset.lineupSlot - Number(b.querySelector("select").dataset.lineupSlot),
  );
  pitch.replaceChildren();
  for (const count of rows) {
    const line = document.createElement("div");
    line.className = "lineup-line";
    line.append(...cards.splice(0, count));
    pitch.prepend(line);
  }
  $("#reset-team").onclick = loadTeam;
  const filter = $("#squad-filter");
  filter.onchange = () => {
    const list = $("#squad-list");
    list.replaceChildren();
    for (const p of players) {
      const starter = !data.bench.includes(p);
      if (
        filter.value &&
        ![
          p.position,
          starter ? "starter" : "bench",
          p.loan_owner ? "loan" : "",
          p.injury ? "injury" : "",
          p.fullback ? "fullback" : "",
        ].includes(filter.value)
      )
        continue;
      const card = document.createElement("details");
      card.className = "squad-player-card";
      card.innerHTML = `<summary>
        <span class="squad-summary-left">
          <span class="pos-badge" data-pos="${p.position}">${escapeHtml(p.specialty || p.position)}</span>
          <span class="ovr-pill">${p.overall}</span>
          <strong>${escapeHtml(p.name)}</strong>
          ${p.injury ? `<span class="table-status relegated-tag">Lesão (${p.injury})</span>` : ""}
          ${p.loan_owner ? '<span class="tag tag-blue">Emprestado</span>' : ""}
        </span>
        <span class="squad-summary-right">
          <span class="tag ${starter ? "" : "tag-muted"}">${starter ? "Titular" : "Reserva"}</span>
          <small class="muted">POT ${p.potential}</small>
        </span>
      </summary>
      <div class="squad-player-body">
        <div class="squad-meta-grid">
          <span><b>Idade / País</b>${p.age} anos · ${escapeHtml(p.nationality)}</span>
          <span><b>Físico / Pé</b>${p.height} cm · ${p.weight} kg · ${p.foot}</span>
          <span><b>Condição / Moral</b>${p.fitness}% · ${p.morale}%</span>
          <span><b>Contrato</b>${money(p.wage)}/jogo · ${p.contract} jogos</span>
          <span><b>Valor</b>${money(p.value)}</span>
          <span><b>Temporada</b>${p.appearances} J · ${p.goals} G · ${p.assists} A</span>
        </div>
        <p class="squad-history-line"><b>Clubes:</b> ${p.history.length ? p.history.map((t) => escapeHtml(t.previous || p.sourceClub || "Livre") + " → " + escapeHtml(t.current)).join(" · ") : escapeHtml(data.club.name)}</p>
        ${p.records.map((r) => `<p class="squad-history-line">${escapeHtml(r.competitionName)} · ${r.edition} · ${escapeHtml(r.team)} · ${r.games} J · ${r.goals} G · ${r.assists} A</p>`).join("")}
        <div class="attributes">${Object.entries(p.attributes)
          .map(([k, v]) => `<span>${k} <b>${v}</b></span>`)
          .join("")}</div>
      </div>`;
      card.dataset.profile=p.id;
      list.append(card);
    }
    if (!list.children.length) list.textContent = "Nenhum atleta neste filtro.";
  };
  filter.onchange();
  for(const node of document.querySelectorAll(".lineup-player,.bench-player")){
    const id=Number(node.querySelector("select")?.value || node.querySelector("[data-use-player]")?.dataset.usePlayer);
    const p=players.find(x=>x.id===id);
    if(!p) continue;
    const btn=document.createElement("button");
    btn.type="button";
    btn.className="profile-open";
    btn.textContent="Ficha";
    btn.setAttribute("aria-label","Ficha de "+p.name);
    btn.onclick=e=>{
      e.preventDefault();
      const previous=filter.value;
      filter.value="";
      filter.onchange();
      const card=document.querySelector('[data-profile="'+id+'"]');
      const dlg=teamDialog(p.name+" · "+p.position+" · OVR "+p.overall+" · POT "+p.potential);
      dlg.append(card.querySelector(".squad-player-body").cloneNode(true));
      filter.value=previous;
      filter.onchange();
    };
    (node.querySelector(".lineup-role")||node).append(btn);
  }
}

async function seasonHistory() {
  try {
    const seasons = await api("/api/history");
    $("#history").innerHTML =
      seasons
        .map(
          (
            s,
          ) => `<details><summary>Temporada ${s.season_number} · Campeão ${escapeHtml(s.champion?.clubName || "sem registro")}</summary>
      ${(s.standings || []).map((r) => `<p>${r.division}ª divisão · ${r.position}º · ${escapeHtml(r.clubName)} · ${r.points} pts ${s.promoted.includes(r.clubId) ? "↑" : s.relegated.includes(r.clubId) ? "↓" : ""}</p>`).join("")}${scorersTable(s.scorers)}${(s.deals || []).map((d) => `<p>Troca · ${escapeHtml(d.from)} recebe ${escapeHtml(d.veteran)} e ${escapeHtml(d.to)} recebe ${escapeHtml(d.prospect)}.</p>`).join("")}</details>`,
        )
        .join("") || "Nenhuma temporada encerrada.";
  } catch (error) {
    $("#history").textContent = error.message;
  }
}
