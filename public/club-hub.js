let clubHubTab = "academy";

function openPlayerProfile(p) {
  if (!p) return;
  const dlg = $("#player-dialog");
  $("#player-modal-eyebrow").textContent = `${p.specialty || p.position} · ${p.nationality || "Brasil"}`;
  $("#player-modal-name").innerHTML = `<span class="pos-badge" data-pos="${p.position}">${escapeHtml(p.specialty || p.position)}</span> ${escapeHtml(p.name)} <span class="ovr-pill">${p.overall}</span>`;
  const attrs = p.attributes
    ? Object.entries(p.attributes)
        .map(([k, v]) => `<span>${escapeHtml(k)} <b>${v}</b></span>`)
        .join("")
    : `<span>Finalização <b>${p.fin ?? p.overall}</b></span><span>Passe <b>${p.pas ?? p.overall}</b></span><span>Drible <b>${p.dri ?? p.overall}</b></span><span>Defesa <b>${p.def ?? p.overall}</b></span><span>Velocidade <b>${p.pac ?? p.overall}</b></span><span>Físico <b>${p.phy ?? p.overall}</b></span>`;
  $("#player-modal-body").innerHTML = `
    <div class="squad-meta-grid">
      <span><b>Idade / Pé</b>${p.age} anos · ${escapeHtml(p.foot || "Direito")}</span>
      <span><b>Físico</b>${p.height || 178} cm · ${p.weight || 74} kg</span>
      <span><b>Potencial</b>POT ${p.potential}</span>
      <span><b>Condição / Moral</b>${p.fitness ?? 100}% · ${p.morale ?? 75}%</span>
      <span><b>Valor de Mercado</b>${money(p.value || 0)}</span>
      <span><b>Contrato / Salário</b>${p.contract ?? "—"} jogos · ${money(p.wage || 0)}</span>
      <span><b>Temporada</b>${p.appearances ?? 0} J · ${p.goals ?? 0} G · ${p.assists ?? 0} A</span>
      <span><b>Status</b>${p.injury ? `Lesionado (${p.injury} jogos)` : "Disponível"}</span>
    </div>
    <h3 class="player-attrs-title">Atributos</h3>
    <div class="attributes">${attrs}</div>
  `;
  $("#player-modal-close").onclick = () => dlg.close();
  dlg.showModal();
}

async function openClubHub() {
  const panel = $("#club-hub-view");
  panel.innerHTML = `<p class="muted">Carregando gestão do clube…</p>`;
  try {
    const data = await api("/api/club-hub");
    const { club, trainingFocus, trainingOptions, sponsorId, sponsors, academy, scoutReports, injured } = data;
    const activeSponsor = sponsors.find((s) => s.id === sponsorId) || sponsors[0];
    const activeFocus = trainingOptions.find((t) => t.id === trainingFocus) || trainingOptions[0];

    const tabs = [
      ["academy", "Categorias de Base", academy.length],
      ["scout", "Olheiro Geral", scoutReports.length],
      ["training", "Treino & DM", injured.length],
      ["sponsors", "Patrocínio", club.reputation],
    ];

    panel.innerHTML = `
      <div class="screen-heading">
        <div>
          <p class="eyebrow">${escapeHtml(club.name)} · REPUTAÇÃO ${club.reputation}</p>
          <h1>Gestão do Clube</h1>
          <p class="muted">Desenvolva talentos na base, contrate olheiros por posição, gerencie treinos e patrocínios.</p>
        </div>
        <button class="button button-quiet" id="reload-club-hub" type="button">Atualizar</button>
      </div>
      <div class="metrics">
        <div><small>Saldo do Clube</small><strong>${money(club.balance)}</strong></div>
        <div><small>Base Sub-20</small><strong>${academy.length} atletas</strong></div>
        <div><small>Treino Atual</small><strong>${escapeHtml(activeFocus.name)}</strong></div>
        <div><small>Patrocinador</small><strong>${escapeHtml(activeSponsor.name)}</strong></div>
      </div>
      <div class="market-origin-tabs" role="tablist">
        ${tabs
          .map(
            ([id, label, count]) =>
              `<button type="button" class="market-origin-tab ${clubHubTab === id ? "active" : ""}" data-hub-tab="${id}">${label} <span>${count}</span></button>`,
          )
          .join("")}
      </div>

      <article class="panel ${clubHubTab === "academy" ? "" : "hidden"}">
        <div class="panel-heading">
          <div><p class="eyebrow">SUB-20 · TALENTOS DO CLUBE</p><h2>Categorias de Base</h2></div>
          <button type="button" class="button button-primary" id="btn-scout-academy">Captar talentos · ${money(150000)}</button>
        </div>
        <p class="muted">Promova os jovens para o elenco principal sem taxa de transferência ou venda diretamente para fazer caixa.</p>
        <div class="market-results">
          ${
            academy.length
              ? academy
                  .map(
                    (p) => `<div class="business-row">
              <div class="player-row-main">
                <span class="pos-badge" data-pos="${p.position}">${p.position}</span>
                <div>
                  <strong>${escapeHtml(p.name)}</strong>
                  <div class="player-row-meta">
                    <span class="ovr-pill">${p.overall}</span>
                    <span>POT ${p.potential}</span>
                    <span>${p.age} anos</span>
                    <span>${escapeHtml(p.nationality)}</span>
                    <span>Salário ${money(p.wage)}/jogo</span>
                  </div>
                </div>
              </div>
              <div class="market-price-col">
                <div class="market-price-val"><strong>${money(p.value)}</strong><small>Valor de venda</small></div>
                <button type="button" class="button button-primary" data-promote="${p.id}">Subir pro time</button>
                <button type="button" class="button button-secondary" data-sell-academy="${p.id}">Vender</button>
              </div>
            </div>`,
                  )
                  .join("")
              : `<p class="muted small-note">Nenhum jovem na base no momento. Clique em Captar talentos.</p>`
          }
        </div>
      </article>

      <article class="panel ${clubHubTab === "scout" ? "" : "hidden"}">
        <div class="panel-heading">
          <div><p class="eyebrow">OBSERVAÇÃO DIRECIONADA</p><h2>Olheiro Geral</h2></div>
          <span class="tag">BUSCA PAGA</span>
        </div>
        <p class="muted">Envie um olheiro pago para encontrar jogadores exatamente na posição e nível que o elenco precisa.</p>
        <form id="hub-scout-form" class="scout-grid">
          <label>Posição desejada
            <select name="position">
              <option value="GK">Goleiro (GK)</option>
              <option value="DEF">Defensor (DEF)</option>
              <option value="MID" selected>Meio-campo (MID)</option>
              <option value="FWD">Atacante (FWD)</option>
            </select>
          </label>
          <label>OVR mínimo
            <select name="minOverall">
              <option value="65">65+ (Padrão · ₡90.000)</option>
              <option value="72" selected>72+ (Qualificado · ₡160.000)</option>
              <option value="78">78+ (Elite · ₡250.000)</option>
            </select>
          </label>
          <label>Idade máxima
            <input name="maxAge" type="number" min="18" max="35" value="27" required>
          </label>
          <button type="submit" class="button button-primary">Enviar Olheiro</button>
        </form>
        <div class="scout-reports-list">
          ${
            scoutReports.length
              ? scoutReports
                  .map(
                    (rep) => `<div class="scout-report-card">
                <div class="scout-report-head">
                  <strong>Relatório ${escapeHtml(rep.position)} · OVR ${rep.min_overall}+</strong>
                  <span class="muted">Custo ${money(rep.cost)}</span>
                </div>
                <div class="market-results">
                  ${rep.results
                    .map(
                      (p, idx) => `<div class="business-row">
                    <div class="player-row-main">
                      <span class="pos-badge" data-pos="${p.position}">${escapeHtml(p.specialty || p.position)}</span>
                      <div>
                        <strong>${escapeHtml(p.name)}</strong>
                        <div class="player-row-meta">
                          <span class="ovr-pill">${p.overall}</span>
                          <span>POT ${p.potential}</span>
                          <span>${p.age} anos</span>
                          <span>${escapeHtml(p.sourceClub || "Observação")}</span>
                        </div>
                      </div>
                    </div>
                    <div class="market-price-col">
                      <div class="market-price-val"><strong>${money(p.price)}</strong><small>${money(p.wage)}/jogo</small></div>
                      ${
                        p.signed
                          ? `<span class="tag">Contratado</span>`
                          : `<button type="button" class="button button-primary" data-scout-sign="${rep.id}:${idx}">Contratar</button>`
                      }
                    </div>
                  </div>`,
                    )
                    .join("")}
                </div>
              </div>`,
                  )
                  .join("")
              : `<p class="muted small-note">Nenhum relatório de olheiro ainda. Configure a busca acima e envie um olheiro.</p>`
          }
        </div>
      </article>

      <article class="panel ${clubHubTab === "training" ? "" : "hidden"}">
        <div class="panel-heading">
          <div><p class="eyebrow">PREPARAÇÃO E RECUPERAÇÃO</p><h2>Treinamento & Departamento Médico</h2></div>
          <button type="button" class="button button-primary" id="btn-intensive-training">Sessão Intensiva · ${money(50000)}</button>
        </div>
        <p class="muted">O foco escolhido é aplicado automaticamente após cada partida. Use a Sessão Intensiva para ganhos imediatos.</p>
        <div class="training-grid">
          ${trainingOptions
            .map(
              (t) => `<button type="button" class="training-card ${t.id === trainingFocus ? "active" : ""}" data-focus="${t.id}">
                <strong>${escapeHtml(t.name)}</strong>
                <span>${escapeHtml(t.desc)}</span>
              </button>`,
            )
            .join("")}
        </div>
        <div class="dm-box">
          <h3>Departamento Médico (${injured.length})</h3>
          ${
            injured.length
              ? injured.map((p) => `<div class="business-row"><span><span class="pos-badge" data-pos="${p.position}">${p.position}</span> <strong>${escapeHtml(p.name)}</strong></span><span class="table-status relegated-tag">${p.injury} jogos restantes</span></div>`).join("")
              : `<p class="muted small-note">Nenhum atleta lesionado no elenco.</p>`
          }
        </div>
      </article>

      <article class="panel ${clubHubTab === "sponsors" ? "" : "hidden"}">
        <div class="panel-heading">
          <div><p class="eyebrow">RECEITAS COMERCIAIS</p><h2>Patrocinadores</h2></div>
          <span class="tag">REPUTAÇÃO ${club.reputation}</span>
        </div>
        <p class="muted">Aumente a reputação do clube vencendo partidas para desbloquear cotas maiores de patrocínio.</p>
        <div class="training-grid">
          ${sponsors
            .map((s) => {
              const locked = club.reputation < s.minRep;
              const current = s.id === sponsorId;
              return `<div class="training-card ${current ? "active" : ""} ${locked ? "is-locked" : ""}">
                <div class="sponsor-card-top"><strong>${escapeHtml(s.name)}</strong><span class="tag ${current ? "" : "tag-muted"}">${current ? "ATIVO" : `REP ${s.minRep}+`}</span></div>
                <span>${escapeHtml(s.desc)}</span>
                <div class="sponsor-values"><b>${money(s.perMatch)} / jogo</b>${s.winBonus ? ` · +${money(s.winBonus)} vitória` : ""}</div>
                ${!current ? `<button type="button" class="button ${locked ? "button-quiet" : "button-secondary"}" data-sponsor="${s.id}" ${locked ? "disabled" : ""}>${locked ? `Requer Rep ${s.minRep}` : "Assinar contrato"}</button>` : ""}
              </div>`;
            })
            .join("")}
        </div>
      </article>
    `;

    $("#reload-club-hub").onclick = openClubHub;
    panel.querySelectorAll("[data-hub-tab]").forEach((btn) => {
      btn.onclick = () => {
        clubHubTab = btn.dataset.hubTab;
        openClubHub();
      };
    });
    $("#btn-scout-academy").onclick = async () => {
      try {
        await api("/api/club-hub/academy/scout", { method: "POST" });
        showToast("2 novos talentos revelados na base!");
        await openClubHub();
      } catch (e) {
        showToast(e.message);
      }
    };
    panel.querySelectorAll("[data-promote]").forEach((btn) => {
      btn.onclick = async () => {
        try {
          await api(`/api/club-hub/academy/${btn.dataset.promote}/promote`, { method: "POST" });
          showToast("Atleta promovido ao elenco principal!");
          await openClubHub();
        } catch (e) {
          showToast(e.message);
        }
      };
    });
    panel.querySelectorAll("[data-sell-academy]").forEach((btn) => {
      btn.onclick = async () => {
        try {
          await api(`/api/club-hub/academy/${btn.dataset.sellAcademy}/sell`, { method: "POST" });
          showToast("Jovem da base vendido!");
          await openClubHub();
        } catch (e) {
          showToast(e.message);
        }
      };
    });
    $("#hub-scout-form").onsubmit = async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.currentTarget));
      try {
        await api("/api/club-hub/scout", { method: "POST", body });
        showToast("Relatório do Olheiro Geral concluído!");
        await openClubHub();
      } catch (err) {
        showToast(err.message);
      }
    };
    panel.querySelectorAll("[data-scout-sign]").forEach((btn) => {
      btn.onclick = async () => {
        const [reportId, index] = btn.dataset.scoutSign.split(":");
        try {
          await api(`/api/club-hub/scout/${reportId}/sign`, { method: "POST", body: { index: Number(index) } });
          showToast("Atleta contratado para o elenco!");
          await openClubHub();
        } catch (err) {
          showToast(err.message);
        }
      };
    });
    panel.querySelectorAll("[data-focus]").forEach((btn) => {
      btn.onclick = async () => {
        try {
          await api("/api/club-hub/training", { method: "POST", body: { focus: btn.dataset.focus } });
          showToast("Foco de treino atualizado.");
          await openClubHub();
        } catch (err) {
          showToast(err.message);
        }
      };
    });
    $("#btn-intensive-training").onclick = async () => {
      try {
        await api("/api/club-hub/training", { method: "POST", body: { intensive: true } });
        showToast("Sessão intensiva realizada!");
        await openClubHub();
      } catch (err) {
        showToast(err.message);
      }
    };
    panel.querySelectorAll("[data-sponsor]").forEach((btn) => {
      btn.onclick = async () => {
        try {
          await api("/api/club-hub/sponsor", { method: "POST", body: { sponsorId: btn.dataset.sponsor } });
          showToast("Novo contrato de patrocínio assinado!");
          await openClubHub();
        } catch (err) {
          showToast(err.message);
        }
      };
    });
  } catch (error) {
    panel.innerHTML = `<p class="form-error">${escapeHtml(error.message)}</p>`;
  }
}
