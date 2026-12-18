const money = (n) => "₡" + Number(n).toLocaleString("pt-BR");
let marketVersion = 0;
let marketTab = "serie";

async function openMarket(section) {
  const version = ++marketVersion;
  const panel = $(section);
  const filters=panel.querySelector("#scout")?Object.fromEntries(new FormData(panel.querySelector("#scout"))):{};
  if(!panel.children.length)panel.innerHTML = "<p>Carregando clube…</p>";
  try {
    const {
      club,
      players,
      agents,rivals=[],bids=[],budget:transferBudget,reserve,
      catalog: sourceList,
      offers,
      history,
      finances,
    } = await api("/api/market");
    if (version !== marketVersion) return;
    const catalog = sourceList ?? [];
    const mine = players.filter((p) => p.club_id === club.id);
    const payroll = mine.reduce((n, p) => n + p.wage, 0);
    const budget=transferBudget??0;
    if(dashboardData?.club?.id===club.id){dashboardData.club=club;dashboardData.roster=mine;}
    $("#club-balance").textContent = money(club.balance);
    const title = section === "#finance-view" ? "Finanças" : "Mercado";
    const metrics = `<div class="screen-heading"><div><p class="eyebrow">${escapeHtml(club.name)}</p><h1>${title}</h1></div>
      <button class="button button-quiet" id="reload-business">Atualizar</button></div>
      <div class="metrics">${[
        ["Saldo", club.balance],
        ["Orçamento de transferências", budget],
        ["Folha por jogo", payroll],
        ["Salários em atraso", club.arrears],
      ]
        .map(([k, v]) => `<div><small>${k}</small><strong>${money(v)}</strong></div>`)
        .join("")}</div><p class="muted">${reserve===undefined?"Reinicie o servidor para ativar as propostas.":"Reserva de "+money(reserve)+" para três folhas, renovações e atrasos. A contratação também reserva três salários do reforço."}</p>`;
    const button = (id, action, label) =>
      `<button type="button" class="button button-quiet" data-action="${action}" data-id="${id}">${label}</button>`;
    const row = (left, right) => `<div class="business-row"><div>${left}</div><div>${right}</div></div>`;
    const past =
      history
        .map((h) =>
          row(
            escapeHtml(h.name) + " · " + h.kind,
            escapeHtml(h.previous || "Livre") + " → " + escapeHtml(h.current) + " · " + money(h.amount),
          ),
        )
        .join("") || "Nenhuma movimentação.";
    if (section === "#finance-view") {
      panel.innerHTML =
        metrics +
        `<article class="panel"><h2>Estrutura · nível ${club.facilities}/5</h2>
      <p>Uma melhoria adiciona ₡10.000 de bilheteria por jogo em casa.</p>
      ${club.facilities < 5 ? `<button id="upgrade" class="button button-primary">Melhorar · ${money(club.facilities * 500000)}</button>` : "Nível máximo"}</article>
      <article class="panel"><h2>Extrato</h2><p class="muted">Últimos 150 lançamentos · horário local</p>${finances.map((f) => row(escapeHtml(f.label) + "<br><small>" + new Date(f.created_at.replace(" ", "T") + "Z").toLocaleString("pt-BR") + "</small>", `<b class="${f.amount < 0 ? "expense" : "income"}">${money(f.amount)}</b><br>Saldo ${money(f.balance)}`)).join("") || "Nenhum lançamento."}</article>
      <article class="panel"><h2>Transferências</h2>${past}</article>`;
      if ($("#upgrade"))
        $("#upgrade").onclick = async () => {
          if (!confirm("Investir " + money(club.facilities * 500000) + " na estrutura?")) return;
          try {
            await api("/api/market", { method: "POST", body: { action: "upgrade", id: club.facilities } });
            await openMarket(section);
          } catch (error) {
            showToast(error.message);
          }
        };
    } else {
      panel.innerHTML =
        metrics +
        `<article class="panel"><h2>Propostas · ${offers.length + bids.length}</h2>
        ${bids
          .map((o, i) =>
            row(
              `<div class="proposal-info"><strong>${escapeHtml(o.name)}</strong> <span class="tag ${o.status === "counter" ? "" : "tag-muted"}">${o.status === "counter" ? "CONTRAPROPOSTA" : "RECUSADA"}</span><br><small class="muted">${escapeHtml(o.seller)} · ${o.status === "counter" ? "Pede " + money(o.ask) : "Oferta de " + money(o.price)}</small></div>`,
              (o.ask ? button(i, "agreeBid", `Aceitar ${money(o.ask)}`) : "") + button(i, "dismissBid", "Encerrar"),
            ),
          )
          .join("")}
        ${
          offers
            .map((o) =>
              row(
                `<div class="proposal-info"><strong>${escapeHtml(o.name)}</strong> <span class="tag ${o.turn === club.id ? "" : "tag-muted"}">${o.turn === club.id ? "SUA VEZ" : "ENVIADA"}</span> · ${o.loan ? "Empréstimo (6 jogos)" : "Compra"} · <b>${money(o.price)}</b><br><small class="muted">${escapeHtml(o.sellerName)} → ${escapeHtml(o.buyerName)}</small></div>`,
                (o.turn === club.id
                  ? button(o.id, "accept", "Aceitar") + button(o.id, "counter", "Contraproposta")
                  : `<span class="tag tag-muted">Aguardando resposta</span>`) + button(o.id, "reject", "Encerrar"),
              ),
            )
            .join("") || (bids.length ? "" : `<p class="muted small-note">Sem propostas abertas. Faça uma proposta na aba Buscar atletas.</p>`)
        }</article>
        <article class="panel"><h2>Buscar atletas</h2>
        <form id="scout" class="scout-grid">
        <label style="grid-column:1/-1">Nome ou clube<input name="query" type="search" placeholder="Digite um jogador ou clube"></label>
        <label>Posição<select name="role"><option value="">Todas</option><option>GK</option><option>DEF</option><option>MID</option><option>FWD</option><option>RB</option><option>LB</option><option>CB</option><option>CDM</option><option>CM</option><option>CAM</option><option>RM</option><option>LM</option><option>RW</option><option>LW</option><option>ST</option></select></label>
        <label>País<input name="country" placeholder="Ex.: Brasil"></label><label>Idade máx.<input name="age" type="number" placeholder="Ex.: 28"></label>
        <label>OVR mín.<input name="overall" type="number" placeholder="Ex.: 70"></label><label>POT mín.<input name="potential" type="number" placeholder="Ex.: 78"></label>
        <label>Valor máx.<input name="price" type="number" placeholder="Ex.: 5000000"></label><button class="button button-primary" type="submit">Buscar</button><button class="button button-quiet" type="reset">Limpar filtros</button></form>
        <p id="result-count" class="result-count" aria-live="polite"></p><div id="results" class="market-results"></div></article>
        <article class="panel"><h2>Vender e renovar</h2><p class="muted">Anuncie um reserva e aguarde a oferta de um clube em Propostas. O dinheiro entra quando a venda for aceita. Para anunciar um titular, salve-o no banco. Renovar custa dois salários.</p>
        <div class="market-results">${mine.map((p) => row(`<div class="player-row-main"><span class="pos-badge" data-pos="${p.position}">${p.position}</span><div><strong>${escapeHtml(p.name)}</strong><div class="player-row-meta"><span class="ovr-pill">${p.overall} OVR</span><span>${money(p.wage)}/jogo</span><span>${p.contract} jogos restantes</span><span>Valor ${money(p.value)}</span></div></div></div>`, p.loan_owner ? `<span class="tag tag-blue">Emprestado · ${p.loan_games} jogos</span>` : (p.slot ? `<span class="tag">Titular</span>` : p.listed ? button(p.id, "withdraw", "Retirar anúncio") : button(p.id, "list", "Anunciar venda")) + button(p.id, "renew", "Renovar"))).join("")}</div></article>`;
      const form = panel.querySelector("form");
      for(const [k,v] of Object.entries(filters)){if(form.elements[k])form.elements[k].value=v;}
      form.onsubmit = e=>{e.preventDefault();form.oninput()};
      form.onreset = ()=>queueMicrotask(()=>form.oninput());
      form.oninput = () => {
        const f = Object.fromEntries(new FormData(form));
        const normalize = (v) =>
          String(v??"")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase()
            .trim();
        const contains = (a, b) => normalize(a).includes(normalize(b));
        panel.querySelector("#results").innerHTML =
          [
            ...catalog.map((p) => ({ ...p, imported: true })),
            ...rivals,
            ...agents,
          ]
            .filter(
              (p) =>
                normalize(f.query).split(/\s+/).every(word=>contains([p.name,p.club||p.sourceClub].join(" "),word)) &&
                contains(p.nationality, f.country) &&
                (!f.role || p.position === f.role || p.specialty === f.role) &&
                p.age <= +(f.age || 99) &&
                p.overall >= +f.overall &&
                p.potential >= +f.potential &&
                (p.price ?? p.value) <= +(f.price || 1e9),
            )
            .sort((a, b) => b.overall - a.overall || b.potential - a.potential)
            .map((p) =>
              row(
                `<div class="player-row-main"><span class="pos-badge" data-pos="${p.position}">${p.specialty || p.position}</span><div><strong>${escapeHtml(p.name)}</strong><div class="player-row-meta"><span class="ovr-pill">${p.overall}</span><span>POT ${p.potential}</span><span>${p.age} anos</span><span>${escapeHtml(p.nationality)}</span><span>${escapeHtml(p.club || p.sourceClub || "Livre")}${p.series ? " · Série "+p.series : ""}</span></div></div></div>`,
                `<div class="market-price-col"><div class="market-price-val"><strong>${money(p.price ?? p.value)}</strong><small>${"Valor"} · ${money(p.wage)}/jogo</small></div>${button(p.id,p.imported?"bidCatalog":p.generated?"bidGenerated":"offer",p.club_id&&!p.listed?"Propor sem anúncio":"Fazer proposta")}</div>`,
              ),
            )
            .join("") || `<p class="muted small-note">Nenhum atleta encontrado.</p>`;
        $("#result-count").textContent =
          $("#results").querySelectorAll(".business-row").length + " atletas encontrados";
      };
      form.oninput();
      const [inbox,search,sales]=panel.querySelectorAll(":scope > article");
      sectionChoices(panel,[["Buscar atletas",search],["Vender e renovar",sales],["Propostas · "+(offers.length+bids.length),inbox]]);
      inbox.before(panel.querySelector(".choices"));
      panel.onclick = async (e) => {
        const b = e.target.closest("[data-action]");
        if (!b || b.disabled) return;
        const action = b.dataset.action,
          id = Number(b.dataset.id),
          body = { action, id };
        const p =
          action === "counter"
            ? null
            : (action === "bidCatalog" ? catalog : action === "bidGenerated" ? agents : action==="offer"?rivals:players).find(
                (x) => x.id === id,
              );
        const offer = offers.find((o) => o.id === id);
        const submitAction = async (payload) => {
          b.disabled = true;
          try {
            const response=await api("/api/market", { method: "POST", body: payload });
            showToast(({counter:"O clube enviou uma contraproposta.",rejected:"O clube recusou a proposta.",accepted:"Atleta contratado."})[response.status]||"Operação registrada.");
            await openMarket(section);
          } catch (error) {
            showToast(error.message);
            b.disabled = false;
          }
        };
        if(action==="agreeBid"||action==="dismissBid"){
          const bid=bids[id];
          return submitAction({action:action==="agreeBid"?bid.pool:action,pool:bid.pool,id:bid.target,price:bid.ask,wage:bid.wage,duration:bid.duration});
        }
        if(action==="offer")body.seller=p.club_id;
        if (["list", "withdraw", "accept", "reject"].includes(action)) {
          await submitAction(body);
          return;
        }
        const dlg = $("#market-dialog");
        $("#market-modal-eyebrow").textContent =
          action === "renew"
            ? "RENOVAÇÃO DE CONTRATO"
            : action === "offer" || action === "counter"
              ? "PROPOSTA DE TRANSFERÊNCIA"
              : "PROPOSTA AO CLUBE";
        $("#market-modal-title").textContent = p ? p.name : offer?.name || "Negociação";
        $("#market-modal-sub").textContent = p
          ? `${p.specialty || p.position} · OVR ${p.overall} · Valor ${money(p.price ?? p.value)} · Salário base ${money(p.wage)}`
          : `${offer?.loan ? "Empréstimo" : "Compra"} · Valor atual ${money(offer?.price || 0)}`;
        const fields = $("#market-modal-fields");
        const needsPrice = action === "offer" || action === "counter" || action.startsWith("bid");
        const needsTerms = ["bidGenerated", "bidCatalog", "offer", "renew"].includes(action);
        fields.innerHTML = `
          ${needsPrice ? `<label>Valor da proposta (₡)<input name="price" type="number" min="1" value="${action==="counter"?offer.price:p.value}" required></label>` : ""}
          ${action === "offer" && p.club_id>0 ? `<label>Modalidade<select name="loan"><option value="0">Compra definitiva</option><option value="1">Empréstimo (6 jogos)</option></select></label>` : ""}
          ${
            needsTerms
              ? `<label>Salário por partida (mín. ${money(p.wage)})<input name="wage" type="number" min="${p.wage}" value="${p.wage}" required></label>
            <label>Duração do contrato<select name="duration">${[18, 36, 54, 72].map((d) => `<option value="${d}" ${d === (action === "renew" ? 72 : 36) ? "selected" : ""}>${d} jogos</option>`).join("")}</select></label>`
              : ""
          }`;
        $("#market-modal-note").textContent =
          action === "renew"
            ? `Custo imediato da renovação: ${money(2 * p.wage)}.`
            : action.startsWith("bid")
              ? `Proposta para ${p.sourceClub}. Se o clube aceitar, a transferência será imediata. Orçamento: ${money(budget)}.`
              : "";
        const close = () => dlg.close();
        $("#market-modal-close").onclick = close;
        $("#market-modal-cancel").onclick = close;
        $("#market-modal-form").onsubmit = async (ev) => {
          ev.preventDefault();
          const data = Object.fromEntries(new FormData(ev.currentTarget));
          if (needsPrice) body.price = Number(data.price);
          if (action === "offer") body.loan = data.loan === "1";
          if (needsTerms) {
            body.wage = body.loan ? p.wage : Number(data.wage);
            body.duration = body.loan ? 18 : Number(data.duration);
          }
          close();
          await submitAction(body);
        };
        dlg.showModal();
      };
    }
    panel.querySelector("#reload-business").onclick = () => openMarket(section);
  } catch (error) {
    panel.textContent = error.message;
  }
}
