// Keep the next three match payrolls and all outstanding pay protected.
export function spending(db,id,extraWage=0) {
  const row=db.prepare(`SELECT c.balance,c.arrears,COALESCE(sum(p.wage),0) payroll,
    COALESCE(sum(CASE WHEN p.contract<=3 THEN 3*p.wage ELSE 0 END),0) renewals
    FROM clubs c LEFT JOIN players p ON p.club_id=c.id WHERE c.id=? GROUP BY c.id`).get(id);
  const reserve=row.arrears+row.renewals+3*(row.payroll+extraWage);
  return {reserve,budget:Math.max(0,row.balance-reserve)};
}

export function evaluateOffer(p,price){
  const premium=Math.min(0.18,(p.potential-p.overall)*0.012)+(p.overall>=78?0.06:0);
  const ask=Math.round(p.value*(0.94+premium)/1000)*1000;
  if(price<ask*0.7)return {status:"rejected",ask:null};
  if(price<ask)return {status:"counter",ask};
  return {status:"accepted",ask:price};
}

export function fillVacancy(db,player,fail){
  const slot=db.prepare("SELECT slot FROM lineups WHERE club_id=? AND player_id=?").get(player.club_id,player.id);
  if(!slot)return;
  const sub=db.prepare(`SELECT id FROM players WHERE club_id=? AND loan_owner IS NULL AND
    (position='GK')=(?='GK') AND id NOT IN (SELECT player_id FROM lineups)
    ORDER BY injury ASC,(position=?) DESC,overall DESC,id LIMIT 1`).get(player.club_id,player.position,player.position);
  if(!sub)fail("O clube vendedor precisa de um reserva para essa vaga.");
  db.prepare("UPDATE lineups SET player_id=? WHERE player_id=?").run(sub.id,player.id);
  db.prepare("UPDATE players SET listed=0 WHERE id=?").run(sub.id);
  const duties=JSON.parse(db.prepare("SELECT duties FROM clubs WHERE id=?").get(player.club_id).duties);
  for(const role in duties)if(duties[role]===player.id)duties[role]=sub.id;
  db.prepare("UPDATE clubs SET duties=? WHERE id=?").run(JSON.stringify(duties),player.club_id);
}
