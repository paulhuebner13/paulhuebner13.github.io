(()=>{'use strict';
const $=id=>document.getElementById(id), G=window.SWITCH_GAMES||[];
const COLORS=['#F18A9C','#F3B369','#F4D65F','#79D9A0','#62CDDA','#7EA9F5','#B28AF2','#E888C9'];
const KEY='switch-party-tournament-v1';
const PREF_KEY='switch-party-game-settings-v1';
const makePlayers=n=>Array.from({length:n},(_,i)=>({id:'p'+i,name:'',color:i%COLORS.length}));
const defaults=()=>({editingGame:null,screen:'home',count:2,playerStep:0,players:makePlayers(2),selected:[],order:'random',scoring:'fixed',bracket:'single',startPoints:12,stepPoints:null,increaseFraction:'1/2',sequence:[],rounds:[],picks:[],ties:[],match:null,history:[]});
let s=defaults();
try{const raw=JSON.parse(localStorage.getItem(KEY));if(raw&&typeof raw==='object'&&Array.isArray(raw.players)&&Array.isArray(raw.history))s={...defaults(),...raw};}catch{}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(s))}catch(e){console.warn('Cannot save local data',e)}};
// Game options persist separately from tournaments, across starting new olympiads.
let gameSettings={};
try{const stored=JSON.parse(localStorage.getItem(PREF_KEY));if(stored&&typeof stored==='object'&&!Array.isArray(stored))gameSettings=stored;}catch{}
const defaultPlayMode=g=>g?.mode==='team'?'2v2':g?.mode==='duels'?'1v1':'all';
const playMode=id=>['1v1','2v2','all'].includes(gameSettings[id]?.mode)?gameSettings[id].mode:defaultPlayMode(game(id));
const gameTiming=id=>['early','middle','late'].includes(gameSettings[id]?.timing)?gameSettings[id].timing:'middle';
const allowedModes=()=>s.count===4?['1v1','2v2','all']:['1v1','all'];
const effectiveMode=g=>playMode(g.id)==='2v2'&&s.count!==4?'1v1':playMode(g.id);
function saveGameSettings(){try{localStorage.setItem(PREF_KEY,JSON.stringify(gameSettings))}catch(e){console.warn('Could not save game preferences',e)}}
// A broad Gaussian weighting: preferences nudge the ordering but never fix positions.
function weightedOrder(ids){
 const pool=[...ids],ordered=[],len=pool.length;
 const centers={early:0.14,middle:0.5,late:0.86},sigma=0.29;
 for(let slot=0;slot<len;slot++){
  const pos=len<=1?0.5:slot/(len-1);
  const weights=pool.map(id=>0.10+Math.exp(-0.5*((pos-centers[gameTiming(id)])/sigma)**2));
  let r=Math.random()*weights.reduce((a,b)=>a+b,0);
  let ix=weights.findIndex(w=>(r-=w)<=0);
  if(ix<0)ix=pool.length-1;
  ordered.push(pool.splice(ix,1)[0]);
 }
 return ordered;
}

const esc=x=>String(x??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const hexFor=id=>COLORS[s.players.find(p=>p.id===id)?.color??0];
const player=id=>s.players.find(p=>p.id===id);
const game=id=>G.find(g=>g.id===id);
// Ascending winner rewards start at 12 and grow LINEARLY (not compounded).
// E.g. 1/2 -> 12, 18, 24; 1 -> 12, 24, 36.
const FRACTIONS=[{n:1,d:4,label:'¼ more'},{n:1,d:3,label:'⅓ more'},
 {n:1,d:2,label:'½ more'},{n:2,d:3,label:'⅔ more'},
 {n:1,d:1,label:'Double (100% more)'}];
const chosenFraction=()=>FRACTIONS.find(f=>`${f.n}/${f.d}`===s.increaseFraction)||FRACTIONS[2];
const fullPoints=index=>s.scoring==='ascending'?12+index*12*chosenFraction().n/chosenFraction().d:12;
const factor=index=>fullPoints(index)/(s.count-1);
const posPoints=(rank,index)=>fullPoints(index)*(s.count-1-rank)/(s.count-1);
const formatPoints=n=>Number(n.toFixed(5)).toLocaleString('en-US',{maximumFractionDigits:2});
// The game's fixed integer budget is the rounded total of its normal placements.
const gameBudget=index=>Math.round(fullPoints(index)*s.count/2);
// Largest-remainder allocation. It preserves the same INTEGER budget for any result.
// Mathematically exact equal points for tied players cannot always coexist with
// integer-only points and an invariant total (e.g. splitting 25 points in two).
// In such cases players tied for position can differ by at most one point.
function integerAllocation(ideal,budget){
 const result=ideal.map(x=>Math.floor(x+1e-9));
 let remaining=budget-result.reduce((a,b)=>a+b,0);
 const order=ideal.map((x,i)=>({i,frac:x-Math.floor(x+1e-9)}))
  .sort((a,b)=>b.frac-a.frac||a.i-b.i).map(x=>x.i);
 let k=0;
 while(remaining>0){result[order[k++%order.length]]++;remaining--}
 while(remaining<0){const id=order[(order.length-1-(((-remaining)-1)%order.length))];if(result[id]>0){result[id]--;remaining++}else break}
 return result;
}
function placementPoints(ties,index){
 const ideal=[];let start=0;
 for(let i=1;i<=s.count;i++){
  if(i<s.count&&(ties||[]).includes(i))continue;
  const mean=Array.from({length:i-start},(_,j)=>posPoints(start+j,index)).reduce((a,b)=>a+b,0)/(i-start);
  for(let j=start;j<i;j++)ideal[j]=mean;
  start=i;
 }
 return integerAllocation(ideal,gameBudget(index));
}
function placementLabels(ties){
 const labels=[];let start=0;
 for(let i=1;i<=s.count;i++){
  if(i<s.count&&(ties||[]).includes(i))continue;
  for(let j=start;j<i;j++)labels[j]={rank:start+1,tied:i-start>1};
  start=i;
 }
 return labels;
}

const gameMode=g=>{
 if(!g)return 'ranking';
 const mode=effectiveMode(g);
 if(mode==='all'||s.count===2)return 'ranking';
 if(s.count===3)return 'roundrobin';
 if(mode==='2v2')return 'team';
 if(s.bracket==='bracket')return 'bracket';
 if(s.bracket==='roundrobin')return 'roundrobin';
 return 'pairduels';
};
// Allocate 4/3/2/1 ranks by average of occupied place rewards in a draw.
// This also handles a cycle in which everyone finishes with the same match-win total.
function pointsFromWins(counts,index){
 const ids=s.players.map(p=>p.id), sorted=[...ids].sort((a,b)=>counts[b]-counts[a]);
 const ideal=[];let i=0;
 while(i<sorted.length){let j=i+1;while(j<sorted.length&&counts[sorted[j]]===counts[sorted[i]])j++;
  const avg=Array.from({length:j-i},(_,k)=>posPoints(i+k,index)).reduce((a,b)=>a+b,0)/(j-i);
  for(let k=i;k<j;k++)ideal[k]=avg;i=j;
 }
 const alloc=integerAllocation(ideal,gameBudget(index));
 const points=blankPoints();sorted.forEach((id,j)=>points[id]=alloc[j]);
 return {points,ranking:sorted,winners:sorted.filter(id=>counts[id]===counts[sorted[0]])};
}
const blankPoints=()=>Object.fromEntries(s.players.map(p=>[p.id,0]));
function seededMatch(){
 const g=game(s.sequence[s.rounds.length]),mode=gameMode(g);
 if(mode==='ranking')return {mode};
 const ids=shuffle(s.players.map(p=>p.id));
 if(mode==='team')return {mode,teams:[ids.slice(0,2),ids.slice(2,4)],winner:null};
 if(mode==='roundrobin')return {mode,pairs:ids.flatMap((id,i)=>ids.slice(i+1).map(other=>[id,other])),winners:[]};
 if(mode==='bracket')return {mode,pairs:[[ids[0],ids[1]],[ids[2],ids[3]]],winners:[],finalWinner:null,thirdWinner:null};
 return {mode,pairs:[[ids[0],ids[1]],[ids[2],ids[3]]],winners:[]};
}
function ensureMatch(){if(!s.match||s.match.gameId!==s.sequence[s.rounds.length]||s.match.mode!==gameMode(game(s.sequence[s.rounds.length]))){s.match={...seededMatch(),gameId:s.sequence[s.rounds.length]};save()}return s.match}

const totals=()=>{const out=blankPoints();s.rounds.forEach((r,i)=>{
 if(r.points){Object.entries(r.points).forEach(([id,v])=>{if(id in out)out[id]+=v})}
 else if(r.ranking){r.ranking.forEach((id,rank)=>{if(id in out)out[id]+=placementPoints([],i)[rank]})}
});return out};
const leaders=()=>{const pts=totals();return [...s.players].sort((a,b)=>pts[b.id]-pts[a.id]||a.id.localeCompare(b.id));};
const img=(g,cl='')=>`<img class="${cl}" src="${encodeURI(g?.icon||'')}" alt="${esc(g?.name||'Game')}" onerror="this.onerror=null;this.src='icons/placeholder.svg'">`;
const circle=(p)=>`<span class="dot" style="background:${COLORS[p.color]}"></span>`;
function header(step=''){return `<header class="top"><div class="brand"><span class="logo">✦</span> SWITCH PARTY</div><span class="chip">${esc(step||'TOURNAMENT')}</span></header>`}
function shell(body,step=''){ $('app').innerHTML=`<main class="shell">${step==='PLAYING'?'':header(step)}${body}<div class="footer">SWITCH PARTY · Tournament tracker · Saved on this device</div></main>`;save()}
function btn(label,fn,cls=''){return `<button class="btn ${cls}" data-action="${fn}">${label}</button>`}
function steps(active){return `<div class="steps">${['Players','Games','Rules'].map((t,i)=>`<span class="step ${i===active?'active':''}">${i+1}. ${t}</span>`).join('')}</div>`}
function toHome(){s.screen='home';render()}
function restart(){if(s.sequence.length&&s.screen==='playing'&&!confirm('Start a new tournament? Current progress will be replaced.'))return;s={...defaults(),history:s.history};s.screen='players';render()}
function home(){shell(`<section class="surface"><div class="hero"><div class="eyebrow">Game night, sorted.</div><h1>One party.<br>One champion.</h1><p>Pick your players, choose your sports, and compete for the top of the table.</p></div><div class="buttonrow">${btn('＋ New tournament','new','full')}${s.sequence.length?btn('▶ Continue tournament','continue','secondary full'):''}${s.history.length?btn('⌛ Tournament history','history','ghost full'):''}</div></section>`,'HOME')}
function playersScreen(){const p=s.players[s.playerStep];const used=new Set(s.players.filter((x,i)=>i!==s.playerStep&&(i<s.playerStep||Boolean(x.name.trim()))).map(x=>x.color));shell(`<section class="surface">${steps(0)}<div class="section-head"><div><div class="eyebrow">Set up your team</div><h2>Players</h2></div><span class="chip">${s.playerStep+1}/${s.count}</span></div><label class="formlabel">Number of players</label><div class="choices">${[2,3,4].map(n=>`<button class="choice ${s.count===n?'active':''}" data-count="${n}">${n} players</button>`).join('')}</div><div class="players-summary">${s.players.map((x,i)=>`<div class="player-pill">${circle(x)} ${esc(x.name||'Player '+(i+1))}</div>`).join('')}</div><hr class="divider"><div class="eyebrow">Player ${s.playerStep+1}</div><h2>Your profile</h2><label class="formlabel" for="player-name">Name</label><input class="input" id="player-name" maxlength="24" placeholder="Enter player name" value="${esc(p.name)}"><div style="height:22px"></div><div class="formlabel">Choose a color</div><div class="colors">${COLORS.map((c,i)=>`<button title="${used.has(i)?'Already chosen by another player':'Color '+(i+1)}" aria-label="Choose color ${i+1}" aria-pressed="${p.color===i}" data-color="${i}" ${used.has(i)?'disabled':''} class="colorbtn ${p.color===i?'active':''} ${used.has(i)?'taken':''}" style="background:${c}">${used.has(i)?'×':p.color===i?'✓':''}</button>`).join('')}</div><div class="buttonrow">${btn('← Back',s.playerStep?'previous-player':'home','secondary')}${btn(s.playerStep===s.count-1?'Choose games →':'Next player →','next-player','flex')}</div></section>`,'SETUP')}
function gamesScreen(){const available=G.filter(g=>g.players.includes(s.count));const validIds=available.map(g=>g.id);const all=validIds.length>0&&validIds.every(id=>s.selected.includes(id));shell(`<section class="surface">${steps(1)}<div class="section-head"><div><div class="eyebrow">Choose your lineup</div><h2>Select games</h2></div><span class="chip">${s.selected.length} selected</span></div><p class="small">Only sports supporting ${s.count} players can be selected. Colored covers are selected; unavailable games have a red ×.</p><div class="game-grid">${G.map(g=>{const valid=g.players.includes(s.count),selected=s.selected.includes(g.id);return `<div class="game-entry"><button class="game-option ${selected?'selected':''} ${valid?'':'unavailable'}" data-game="${esc(g.id)}" ${valid?'':'disabled'} aria-pressed="${selected}"><div class="game-img-wrap">${img(g)}${!valid?'<span class="x-overlay">×</span>':selected?'<span class="check-overlay">✓</span>':''}</div><div class="game-label">${esc(g.name)}</div></button></div>`}).join('')}</div><div class="buttonrow">${btn(all?'Deselect all':'Select all available','select-all','secondary flex')}${btn('⚙ Game settings','open-game-settings','ghost flex')}${btn('← Players','back-players','ghost')}${btn('Next →','to-rules','flex')}</div>${s.selected.length?'':'<p class="notice">Select at least one game to continue.</p>'}</section>`,'SETUP')}
// All game preferences on ONE page: two complete lists, with inline segmented switches.
// Settings save immediately, no per-game dialog and no Save button.
function gameConfigScreen(){
 const group=(id,field,items,current)=>`<div class="game-pref-segment" role="group" aria-label="${esc(game(id)?.name||id)} ${field==='mode'?'game mode':'preferred position'}">${items.map(o=>`<button type="button" class="game-pref-option ${o.value===current?'active':''}" data-config-${field}="${o.value}" data-config-id="${esc(id)}" aria-pressed="${o.value===current}">${o.label}</button>`).join('')}</div>`;
 const modes=[{value:'1v1',label:'1 vs 1'},{value:'2v2',label:'2 vs 2'},{value:'all',label:'All vs all'}];
 const timings=[{value:'early',label:'Beginning'},{value:'middle',label:'Middle'},{value:'late',label:'End'}];
 const rows=(field,items,fn)=>G.map(g=>`<div class="game-pref-row"><span class="game-pref-name">${esc(g.name)}</span>${group(g.id,field,items,fn(g.id))}</div>`).join('');
 shell(`<section class="surface">${steps(1)}<div class="section-head"><div><div class="eyebrow">Saved automatically</div><h2>Game settings</h2></div><span class="chip">${G.length} games</span></div>
 <p class="small">Tap a choice to update it instantly. The highlighted option is the current setting. Preferences are saved for future tournaments.</p>
 <div class="subhead">Game mode</div>
 <p class="small">For 4 players, 1 vs 1 uses the selected tournament bracket; 2 vs 2 uses teams; All vs all uses one shared ranking. For 3 players, 1 vs 1 means three matches, everyone against everyone. 2 vs 2 applies only when you play with 4 people.</p>
 <div class="game-pref-list">${rows('mode',modes,playMode)}</div>
 <div class="subhead game-pref-section">Preferred position</div>
 <p class="small">A gentle probability bias for random order, not a fixed spot. Manual order ignores it.</p>
 <div class="game-pref-list">${rows('timing',timings,gameTiming)}</div>
 <div class="buttonrow" style="margin-top:22px">${btn('↶ Restore all defaults','reset-game-settings','ghost flex')}${btn('← Back to games','back-game-settings','flex')}</div></section>`,'GAME SETTINGS');
}
function option(name,val,heading,sub,current){return `<label class="option-block"><input type="radio" name="${name}" value="${val}" ${current===val?'checked':''}><span class="option-card"><span class="radioicon"></span><span><span class="option-title">${heading}</span><div class="option-sub">${sub}</div></span></span></label>`}
function rulesScreen(){
 const selectedModes=s.selected.filter(id=>playMode(id)!=='all').length;
 const fractionIndex=Math.max(0,FRACTIONS.findIndex(f=>`${f.n}/${f.d}`===s.increaseFraction));
 const f=chosenFraction();
 shell(`<section class="surface">${steps(2)}<div class="eyebrow">Almost ready</div><h2>Tournament settings</h2>
 <div class="subhead">Game order</div>
 ${option('order','random','Random','Automatically shuffle all selected games.',s.order)}
 ${option('order','manual','Manual','Choose the exact sequence yourself.',s.order)}
 ${s.order==='manual'?`<div class="order-list">${s.selected.map((id,i)=>`<div class="order-row">${img(game(id))}<div class="name">${i+1}. ${esc(game(id)?.name||id)}</div><button data-move="${i}:-1" ${i===0?'disabled':''} aria-label="Move up">↑</button><button data-move="${i}:1" ${i===s.selected.length-1?'disabled':''} aria-label="Move down">↓</button></div>`).join('')}</div>`:''}
 <div class="subhead">Scoring system</div>
 ${option('scoring','fixed','Fixed points','12 winner points for every game; other positions get proportional integer points.',s.scoring)}
 ${option('scoring','ascending','Ascending points','First game is always 12 winner points; select how much each next game adds.',s.scoring)}
 ${s.scoring==='ascending'?`<div class="rule-fields"><div><label class="formlabel" for="increase-factor">Increase per game</label><input id="increase-factor" class="input" type="range" min="0" max="4" step="1" value="${fractionIndex}" aria-label="Increase fraction per game"><div class="small"><strong id="factor-value">${f.label}</strong> · +${12*f.n/f.d} winner points each game</div></div></div><p class="small" id="points-preview">Winner points: ${[0,1,2,3].map(i=>formatPoints(12+i*12*f.n/f.d)).join(' → ')}. The increase is linear, not compounded. All awarded points are whole numbers.</p>`:''}
 <div class="subhead">Match format</div><p class="small">Applies to games configured as 1 vs 1. Configure game modes in Game settings on the selection screen. Games set to 2 vs 2 use teams; all vs all uses normal placements.</p>
 ${option('bracket','single','Single match / paired duels','With 4 players: 2v2 games use teams, 1v1 games use two separate duels.',s.bracket)}
 ${option('bracket','bracket','Placement bracket','With 4 players: two semifinals, winners’ final and losers’ match to determine places 1–4.',s.bracket)}
 ${option('bracket','roundrobin','Everyone vs everyone','With 4 players: six 1v1 matches. Rank players by wins; ties share averaged placement points.',s.bracket)}
 <p class="small">With 3 players: 1v1 games use three round-robin duels. With 2 players: one match. Games configured as all vs all use normal ranking.</p>
 <div class="buttonrow" style="margin-top:23px">${btn('← Games','back-games','secondary')}${btn('▶ Start tournament','start','flex')}</div></section>`,'SETUP');
}
function tracker(){
 const max=s.sequence.length,visible=Math.min(s.rounds.length+1,max);
 return `<div class="between"><div class="subhead" style="margin:0">Game history</div><span class="muted small">${s.rounds.length} / ${max} completed</span></div><div class="tracker">${s.sequence.slice(0,visible).map((id,i)=>{
  const g=game(id),r=s.rounds[i],ids=[...new Set(r?.winners||[])];
  const hues=ids.map(hexFor);
  const border=!r?'':hues.length>1?`border-color:transparent;background:conic-gradient(${hues.map((c,j)=>`${c} ${j*100/hues.length}% ${(j+1)*100/hues.length}%`).join(',')})`:`border-color:${hues[0]||'transparent'}`;
  const winnerNames=ids.map(id=>player(id)?.name).filter(Boolean).join(' & ');
  return r
   ? `<div class="history-pending" title="${esc(g?.name||id)}: ${esc(winnerNames)}"><div class="tracker-icon finished" style="${border}">${img(g)}</div><div class="tracker-label">${i+1}</div></div>`
   : `<div class="history-pending" title="${esc(g?.name||id)} (current game)"><div class="tracker-icon" style="${border}">${img(g)}</div><div class="tracker-label">${i+1}</div></div>`;
 }).join('')}</div>`
}
// Whole-olympiad point matrix. Rows are games; columns are players.
// A snapshot is saved with each completed/ended tournament so old results remain viewable.
function olympiadTable(record){
 const persons=record.players||[];
 const games=record.sequence||[];
 const rounds=record.rounds||[];
 const sums=Object.fromEntries(persons.map(p=>[p.id,0]));
 const rows=games.slice(0,rounds.length).map((id,i)=>{
  const r=rounds[i],pts=r.points||{};
  for(const p of persons)sums[p.id]+=(Number(pts[p.id])||0);
  const g=game(id);
  return `<tr><th scope="row"><div class="olympiad-game">${img(g)}<span>${i+1}. ${esc(g?.name||id)}</span></div></th>${persons.map(p=>`<td class="olympiad-value ${(Number(pts[p.id])||0)>0?'earned':''}" style="--player-accent:${COLORS[p.color]||'#7b9ac8'}">${formatPoints(Number(pts[p.id])||0)}</td>`).join('')}</tr>`;
 });
 const sorted=[...persons].sort((a,b)=>sums[b.id]-sums[a.id]||persons.indexOf(a)-persons.indexOf(b));
 const all=Object.values(sums).reduce((a,b)=>a+b,0);
 return `<div class="olympiad-scroll"><table class="olympiad-table"><thead><tr><th scope="col">GAME</th>${persons.map(p=>`<th scope="col"><span class="olympiad-player" style="--player-accent:${COLORS[p.color]||'#7b9ac8'}">${esc(p.name)}</span></th>`).join('')}</tr></thead><tbody>${rows.join('')||`<tr><td colspan="${persons.length+1}" class="olympiad-empty">No games played yet</td></tr>`}</tbody><tfoot><tr><th scope="row">TOTAL</th>${persons.map(p=>`<td>${formatPoints(sums[p.id])}</td>`).join('')}</tr></tfoot></table></div><div class="olympiad-summary">${sorted.map((p,i)=>`<span><b>${i+1}. ${esc(p.name)}</b> · ${formatPoints(sums[p.id])} pts</span>`).join('')}<span>${formatPoints(all)} total points awarded</span></div>`;
}
function showOlympiad(record,title){
 document.getElementById('olympiad-modal')?.remove();
 const root=document.createElement('div');root.className='history-modal';root.id='olympiad-modal';
 root.innerHTML=`<div class="history-modal-backdrop" data-dismiss-history></div><section class="history-modal-card olympiad-modal-card" role="dialog" aria-modal="true" aria-label="Tournament scoreboard"><div class="history-modal-head"><span>TOURNAMENT RESULTS</span><button type="button" class="history-modal-close" data-dismiss-history aria-label="Close">×</button></div><h2 class="olympiad-title">${esc(title)}</h2>${record?.rounds?olympiadTable(record):'<p class="olympiad-empty">Detailed results were not saved for this older tournament. Future tournaments will include the full scoreboard.</p>'}<button type="button" class="btn secondary full" data-dismiss-history>Close</button></section>`;
 $('app').appendChild(root);
 root.querySelector('.history-modal-close')?.focus();
}
document.addEventListener('keydown',e=>{if(e.key==='Escape'){document.getElementById('olympiad-modal')?.remove();document.getElementById('history-detail-modal')?.remove()}});
function currentOlympiad(){showOlympiad({players:s.players,sequence:s.sequence,rounds:s.rounds},'Current tournament')}
function leaderboard(){const pts=totals();return `<div class="between"><div class="subhead" style="margin:0">Standings</div><span class="muted small">Live points</span></div><div class="leaderboard" style="--players:${s.count}">${leaders().map((p,i)=>`<div class="score-card"><div class="score-color" style="background:${COLORS[p.color]}"></div><div class="score-name">${i+1}. ${esc(p.name)}</div><div class="score-points">${formatPoints(pts[p.id])}</div><div class="score-rank">POINTS</div></div>`).join('')}</div>`}
function startingOrder(){
 const pts=totals();
 // Highest score starts, lowest score goes last. Ties keep player entry order.
 const order=[...s.players].sort((a,b)=>pts[b.id]-pts[a.id]||s.players.indexOf(a)-s.players.indexOf(b));
 return `<div class="starting-order"><div class="subhead">Starting order</div><div class="starting-order-list">${order.map((p,i)=>`<div class="starting-order-player"><span class="starting-number">${i+1}</span>${circle(p)}<span>${esc(p.name)}</span></div>`).join('')}</div></div>`;
}
function rankEntry(position){
 const chosenId=s.picks[position],available=s.players.filter(x=>!s.picks.includes(x.id));
 const auto=position===s.count-1&&s.picks.length===s.count-1;
 const id=auto?available[0]?.id:chosenId;
 const labels=placementLabels(s.ties||[]),v=placementPoints(s.ties||[],s.rounds.length)[position];
 const label=labels[position];
 const suffix=n=>n===1?'st':n===2?'nd':n===3?'rd':'th';
 const place=label.tied?`Tied ${label.rank}${suffix(label.rank)}`:`${label.rank}${suffix(label.rank)}`;
 const controls=id&&position>0?`<button type="button" data-tie="${position}" class="tie-toggle ${(s.ties||[]).includes(position)?'selected':''}" aria-pressed="${(s.ties||[]).includes(position)}">${(s.ties||[]).includes(position)?'✓ Tied with previous':'= Tie with previous'}</button>`:'';
 return `<div class="rank-row"><div class="rank-label">${position===0?'🥇':position===1?'🥈':position===2?'🥉':'④'} ${place}</div><div class="rank-cell">${id?`<button class="rank-filled" data-unpick="${position}" ${auto?'disabled':''}>${circle(player(id))}<span>${esc(player(id)?.name)}</span><span>+${formatPoints(v)} pt${v===1?'':'s'}</span>${auto?'':' ×'}</button>`:position===s.picks.length?`<div class="rank-options">${available.map(x=>`<button class="rank-choice" data-pick="${esc(x.id)}">${circle(x)}${esc(x.name)}</button>`).join('')}</div>`:'<div class="rank-unfilled">Choose the previous position first</div>'}${controls}</div></div>`;
}
function singleMatchButtons(pair,chosen,kind,index){
 return `<div class="match-row"><div class="match-label">${esc(kind)}</div><div class="match-buttons">${pair.map(id=>{
 const p=player(id);return `<button class="match-choice ${chosen===id?'chosen':''}" data-match="${index}" data-winner="${esc(id)}" ${chosen&&chosen!==id?'':' '}>${circle(p)} ${esc(p?.name)} ${chosen===id?'✓':''}</button>`;
 }).join('')}</div></div>`;
}
function bracketFinalPair(m){return m.winners[0]&&m.winners[1]?[m.winners[0],m.winners[1]]:null}
function bracketThirdPair(m){return m.winners[0]&&m.winners[1]?m.pairs.map((pair,i)=>pair.find(id=>id!==m.winners[i])):null}
function specialInput(m,idx){
 const max=fullPoints(idx),mult=factor(idx);
 if(m.mode==='team')return `<div class="mode-hint">Random 2v2 teams. Both players on the winning team earn <strong>${formatPoints(max)}</strong> points, both opponents earn 0.</div><div class="team-options">${m.teams.map((team,i)=>`<button class="team-choice ${m.winner===i?'chosen':''}" data-team="${i}"><span>TEAM ${i+1}</span><div>${team.map(id=>`<span class="team-member">${circle(player(id))}${esc(player(id)?.name)}</span>`).join('')}</div>${m.winner===i?'✓ Winners':''}</button>`).join('')}</div>`;
 if(m.mode==='roundrobin')return `<div class="mode-hint">Everyone vs everyone · ${m.pairs.length} individual matches. Ranking is determined by match wins, with equal win counts sharing placement points.</div>${m.pairs.map((pair,i)=>singleMatchButtons(pair,m.winners[i],`Match ${i+1}`,i)).join('')}`;
 if(m.mode==='pairduels')return `<div class="mode-hint">Two independent random 1v1 matches. Each winner earns <strong>${formatPoints(max)}</strong> points; each loser gets 0. No final.</div>${m.pairs.map((pair,i)=>singleMatchButtons(pair,m.winners[i],`Match ${i+1}`,i)).join('')}`;
 if(m.mode==='bracket'){
  const finalPair=bracketFinalPair(m),thirdPair=bracketThirdPair(m);
  return `<div class="mode-hint">Placement bracket · Two semifinals, a winners’ final, and a losers’ match. Places 1–4 receive ${placementPoints([],idx).join(' / ')} points.</div>
  ${m.pairs.map((pair,i)=>singleMatchButtons(pair,m.winners[i],`Semifinal ${i+1}`,i)).join('')}
  ${finalPair?singleMatchButtons(finalPair,m.finalWinner,'Final · 1st / 2nd',2):'<p class="small">Finish both semifinals to unlock the finals.</p>'}
  ${thirdPair?singleMatchButtons(thirdPair,m.thirdWinner,'3rd-place match',3):''}`;
 }
 return '';
}
function canFinish(m){return m.mode==='ranking'?s.picks.length===s.count-1:m.mode==='team'?m.winner!==null:m.mode==='roundrobin'||m.mode==='pairduels'?m.pairs.every((_,i)=>Boolean(m.winners[i])):m.mode==='bracket'?Boolean(m.winners[0]&&m.winners[1]&&m.finalWinner&&m.thirdWinner):false}

function activeScreen(){
 const idx=s.rounds.length;if(idx>=s.sequence.length){finishScreen();return}
 const g=game(s.sequence[idx]),m=ensureMatch(),base=fullPoints(idx);
 const title=m.mode==='ranking'?'Enter finishing positions':m.mode==='team'?'Choose the winning team':m.mode==='roundrobin'?'Enter match winners':m.mode==='bracket'?'Enter bracket results':'Choose the two match winners';
 shell(`<section class="surface">${tracker()}<div class="olympiad-open">${btn('▦ Full tournament scoreboard','olympiad','secondary full')}</div><hr class="divider">${leaderboard()}<hr class="divider">
 <div class="between"><div class="eyebrow">NOW PLAYING · GAME ${idx+1} OF ${s.sequence.length}</div><span class="chip">ROUND ${idx+1}</span></div>
 <div class="current-game"><span class="now-playing-marker">NOW PLAYING</span>${img(g)}<div><div class="muted small">CURRENT GAME</div><h2>${esc(g?.name||'Game')}</h2><div class="points-callout">${base} POINT${base===1?'':'S'}</div></div></div>
 ${startingOrder()}<div class="subhead">${title}</div>
 ${m.mode==='ranking'?`<p class="small" style="margin-top:3px">Select players in finishing order. To share a position, tap “Tie with previous”. The last player is assigned automatically.</p><div class="rank-list">${Array.from({length:s.count},(_,i)=>rankEntry(i)).join('')}</div>`:specialInput(m,idx)}
 <div class="buttonrow">${btn('✓ Finish game','finish','full')}${m.mode==='ranking'?btn('Reset selections','reset-picks','secondary flex'):''}${s.rounds.length?btn('↶ Undo last result','undo','ghost flex'):''}</div>
 <div class="olympiad-open">${btn('▦ Full tournament scoreboard','olympiad','secondary full')}</div><div class="exit-row">${btn('End tournament','end-tournament','danger smallbtn')}</div></section>`,'PLAYING')
}
function roundWinners(r){return (r.winners||[r.ranking?.[0]]).filter(Boolean).map(id=>player(id)?.name).filter(Boolean)}
function finishScreen(){const pts=totals(),list=leaders(),top=pts[list[0].id],champs=list.filter(p=>pts[p.id]===top);shell(`<section class="surface"><div class="champion"><div class="trophy">🏆</div><div class="eyebrow">Tournament completed</div><h1>${champs.length>1?'It’s a tie!':'Champion!'}</h1><div class="winnername">${champs.map(p=>esc(p.name)).join(' & ')}</div><p>${s.rounds.length} games played</p></div>${tracker()}<div class="olympiad-open">${btn('▦ Full tournament scoreboard','olympiad','secondary full')}</div><hr class="divider">${leaderboard()}<div class="subhead">Results by game</div>${s.rounds.map((r,i)=>`<div class="history-row"><div><strong>${i+1}. ${esc(game(s.sequence[i])?.name||'Game')}</strong><br><small>Winner${roundWinners(r).length>1?'s':''}: ${esc(roundWinners(r).join(' & '))}</small></div><span class="dot" style="background:${hexFor(r.winners?.[0]||r.ranking?.[0])}"></span></div>`).join('')}<div class="buttonrow" style="margin-top:22px">${btn('↶ Undo final game','undo','secondary flex')}${btn('＋ New tournament','new','flex')}${btn('⌂ Home','home','ghost flex')}</div></section>`,'FINISHED')}
function historyScreen(){shell(`<section class="surface"><h2>Past tournaments</h2><p class="small">Tap a tournament to see all games and every player's points in one table.</p>${s.history.length?s.history.map((h,i)=>`<button type="button" class="history-row olympiad-history-entry" data-tournament="${i}"><span><strong>${esc((h.winners||[]).join(' & '))||'Tournament'}</strong><br><small>${esc(h.date)} · ${h.games} games · ${h.players?.length||h.players} players${h.status==='ended early'?' · ended early':''}</small></span><span aria-hidden="true">▦ ›</span></button>`).join(''):'<p>No completed tournaments archived yet.</p>'}<div class="buttonrow">${btn('← Home','home','secondary')}${btn('Clear history','clear-history','danger')}</div></section>`,'HISTORY')}
function render(){if(s.screen==='home')home();else if(s.screen==='players')playersScreen();else if(s.screen==='games')gamesScreen();else if(s.screen==='game-config')gameConfigScreen();else if(s.screen==='rules')rulesScreen();else if(s.screen==='playing')activeScreen();else if(s.screen==='finished')finishScreen();else if(s.screen==='history')historyScreen();else toHome()}
function validNames(){const a=s.players.map(p=>p.name.trim());return a.every(Boolean)&&new Set(a.map(x=>x.toLocaleLowerCase())).size===a.length}
function shuffle(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
function archiveTournament(status){
 if(!s.rounds.length)return;
 const pts=totals(),max=Math.max(...Object.values(pts));
 s.history.unshift({date:new Date().toLocaleDateString('en-GB'),winners:s.players.filter(p=>pts[p.id]===max).map(p=>p.name),players:s.count,games:s.rounds.length,status,scoreboard:{players:structuredClone(s.players),sequence:[...s.sequence.slice(0,s.rounds.length)],rounds:structuredClone(s.rounds)}});
 s.history=s.history.slice(0,100);
}
function finishGame(){
 const m=ensureMatch(),idx=s.rounds.length;
 if(!canFinish(m))return alert('Please complete all required results first.');
 const pts=blankPoints();let winners=[];let ranking=[];
 if(m.mode==='ranking'){
  const last=s.players.find(p=>!s.picks.includes(p.id));if(!last)return;
  ranking=[...s.picks,last.id];
  const shares=placementPoints(s.ties||[],idx);
  ranking.forEach((id,i)=>pts[id]=shares[i]);
  // Winner status follows the shared rank, not rounding of integer point splits.
  const rankLabels=placementLabels(s.ties||[]);
  winners=ranking.filter((id,i)=>rankLabels[i].rank===1);
 } else if(m.mode==='team'){
  winners=[...m.teams[m.winner]];winners.forEach(id=>pts[id]=fullPoints(idx));
 } else if(m.mode==='roundrobin'){
  const winCount=Object.fromEntries(s.players.map(p=>[p.id,0]));
  m.winners.forEach(id=>winCount[id]++);
  const result=pointsFromWins(winCount,idx);
  Object.assign(pts,result.points);ranking=result.ranking;winners=result.winners;
 } else if(m.mode==='pairduels'){
  winners=[...m.winners];
  winners.forEach(id=>pts[id]=fullPoints(idx));
 } else if(m.mode==='bracket'){
  const finalist=m.winners.find(id=>id!==m.finalWinner);
  const fourth=bracketThirdPair(m).find(id=>id!==m.thirdWinner);
  ranking=[m.finalWinner,finalist,m.thirdWinner,fourth];winners=[m.finalWinner];
  const shares=placementPoints([],idx);ranking.forEach((id,i)=>pts[id]=shares[i]);
 }
 s.rounds.push({mode:m.mode,ranking,winners,points:pts,ties:m.mode==='ranking'?[...(s.ties||[])]:[],details:JSON.parse(JSON.stringify(m))});
 s.picks=[];s.ties=[];s.match=null;
 if(s.rounds.length===s.sequence.length){archiveTournament('completed');s.screen='finished'}
 render();
}
function endTournament(){
 if(!confirm('End this tournament now? The current unfinished game will not be scored. Completed results will be saved to tournament history.'))return;
 archiveTournament('ended early');const hist=s.history;
 s={...defaults(),history:hist};s.screen='home';render();
}
function undo(){
 if(!s.rounds.length)return;
 if(!confirm('Undo the last completed game?'))return;
 if(s.screen==='finished'&&s.history.length)s.history.shift();
 const last=s.rounds.pop();s.picks=last.mode==='ranking'?last.ranking.slice(0,s.count-1):[];s.ties=last.ties||[];
 s.match=last.details||null;s.screen='playing';render();
}
$('app').addEventListener('input',e=>{
 if(e.target.id==='player-name'){s.players[s.playerStep].name=e.target.value;save()}
 if(e.target.id==='increase-factor'){
  const f=FRACTIONS[Number(e.target.value)]||FRACTIONS[2];
  s.increaseFraction=`${f.n}/${f.d}`;save();
  const label=$('factor-value'),preview=$('points-preview');
  if(label)label.textContent=`${f.label} · +${12*f.n/f.d} winner points each game`;
  if(preview)preview.textContent=`Winner points: ${[0,1,2,3].map(i=>formatPoints(12+i*12*f.n/f.d)).join(' → ')}. The increase is linear, not compounded. All awarded points are whole numbers.`;
 }
});
$('app').addEventListener('change',e=>{const t=e.target;if(t.name==='order'||t.name==='scoring'||t.name==='bracket'){s[t.name]=t.value;render()}});
$('app').addEventListener('click',e=>{
 // A click on a close icon, Close button or dimmed overlay dismisses the scoreboard.
 // Do not assume the former history-detail-modal ID: current scoreboard uses olympiad-modal.
 if(e.target.closest('[data-dismiss-history]')){
  document.getElementById('olympiad-modal')?.remove();
  document.getElementById('history-detail-modal')?.remove();
  return;
 }
 const target=e.target.closest('button');if(!target||target.disabled)return;
if(target.dataset.tournament!==undefined){const h=s.history[Number(target.dataset.tournament)];if(h)showOlympiad(h.scoreboard,`${h.date} · ${h.games} games`);return}
if(target.dataset.count){const n=Number(target.dataset.count);s.count=n;s.players=makePlayers(n);s.playerStep=0;s.selected=[];render();return}
if(target.dataset.color!==undefined){const color=Number(target.dataset.color);if(s.players.some((p,i)=>i!==s.playerStep&&(i<s.playerStep||Boolean(p.name.trim()))&&p.color===color))return;s.players[s.playerStep].color=color;render();return}
if(target.dataset.configId&&(target.dataset.configMode||target.dataset.configTiming)){
 const id=target.dataset.configId;
 if(!game(id))return;
 const field=target.dataset.configMode?'mode':'timing';
 const value=target.dataset.configMode||target.dataset.configTiming;
 if(!(field==='mode'?['1v1','2v2','all']:['early','middle','late']).includes(value))return;
 gameSettings[id]={...gameSettings[id],[field]:value};saveGameSettings();
 // Update only this segmented control: avoids losing scroll position on long lists.
 const group=target.closest('.game-pref-segment');
 if(group)group.querySelectorAll('button').forEach(button=>{
   const active=(button.dataset.configMode||button.dataset.configTiming)===value;
   button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));
 });
 return;
}
if(target.dataset.game){const id=target.dataset.game;s.selected=s.selected.includes(id)?s.selected.filter(x=>x!==id):[...s.selected,id];render();return}
if(target.dataset.move){const [i,d]=target.dataset.move.split(':').map(Number),j=i+d;if(j>=0&&j<s.selected.length){[s.selected[i],s.selected[j]]=[s.selected[j],s.selected[i]];render()}return}
if(target.dataset.team!==undefined){const m=ensureMatch();if(m.mode==='team'){m.winner=Number(target.dataset.team);render()}return}
if(target.dataset.match!==undefined){
 const m=ensureMatch(),i=Number(target.dataset.match),id=target.dataset.winner;
 if(m.mode==='roundrobin'&&m.pairs[i]?.includes(id)){m.winners[i]=id;render();return}
 if(m.mode==='pairduels'&&m.pairs[i]?.includes(id)){m.winners[i]=id;render();return}
 if(m.mode==='bracket'){
  if(i<2&&m.pairs[i]?.includes(id)){m.winners[i]=id;m.finalWinner=null;m.thirdWinner=null;render();return}
  if(i===2&&bracketFinalPair(m)?.includes(id)){m.finalWinner=id;render();return}
  if(i===3&&bracketThirdPair(m)?.includes(id)){m.thirdWinner=id;render();return}
 }
 return;
}
if(target.dataset.tie!==undefined){const i=Number(target.dataset.tie);if(i>0&&i<s.count&&(s.picks[i]||i===s.count-1&&s.picks.length===s.count-1)){s.ties=s.ties||[];s.ties=s.ties.includes(i)?s.ties.filter(x=>x!==i):[...s.ties,i];render()}return}
if(target.dataset.pick){if(s.picks.length<s.count-1&&!s.picks.includes(target.dataset.pick)){s.picks.push(target.dataset.pick);render()}return}
if(target.dataset.unpick!==undefined){s.picks=s.picks.slice(0,Number(target.dataset.unpick));s.ties=(s.ties||[]).filter(i=>i<=s.picks.length);render();return}
switch(target.dataset.action){case 'open-game-settings':s.screen='game-config';render();break;case 'back-game-settings':s.screen='games';render();break;case 'reset-game-settings':if(confirm('Restore default modes and positions for all games?')){gameSettings={};saveGameSettings();render()}break;case 'new':restart();break;case 'continue':s.screen=s.rounds.length===s.sequence.length?'finished':'playing';render();break;case 'history':s.screen='history';render();break;case 'home':toHome();break;case 'previous-player':s.playerStep=Math.max(0,s.playerStep-1);render();break;case 'next-player':{const p=s.players[s.playerStep];p.name=p.name.trim();if(!p.name)return alert('Enter a player name.');if(s.players.some((x,i)=>i!==s.playerStep&&x.name.trim().toLocaleLowerCase()===p.name.toLocaleLowerCase()))return alert('Please use unique player names.');if(s.playerStep<s.count-1){s.playerStep++;const used=new Set(s.players.slice(0,s.playerStep).map(x=>x.color));if(used.has(s.players[s.playerStep].color))s.players[s.playerStep].color=COLORS.findIndex((_,i)=>!used.has(i));}else if(validNames())s.screen='games';else return alert('Enter a name for every player.');render();break}
case 'back-players':s.screen='players';s.playerStep=s.count-1;render();break;
case 'select-all':{const valid=G.filter(g=>g.players.includes(s.count)).map(g=>g.id);s.selected=valid.every(id=>s.selected.includes(id))?[]:valid;render();break}
case 'to-rules':if(!s.selected.length)return alert('Select at least one game.');s.screen='rules';render();break;
case 'back-games':s.screen='games';render();break;
case 'start':if(!s.selected.length)return; s.sequence=s.order==='random'?weightedOrder(s.selected):[...s.selected];s.rounds=[];s.picks=[];s.ties=[];s.match=null;s.screen='playing';render();break;
case 'olympiad':currentOlympiad();break;case 'end-tournament':endTournament();break;case 'reset-picks':s.picks=[];s.ties=[];render();break;case 'finish':finishGame();break;case 'undo':undo();break;
case 'clear-history':if(confirm('Permanently remove the past tournament history?')){s.history=[];render()}break;default:break}
});
render();
})();
