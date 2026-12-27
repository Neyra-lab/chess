const $=id=>document.getElementById(id);
const G={k:'♚',q:'♛',r:'♜',b:'♝',n:'♞',p:'♟'};
const NAME={k:'king',q:'queen',r:'rook',b:'bishop',n:'knight',p:'pawn'};
const V={p:100,n:320,b:330,r:500,q:900,k:0};
let game=new Chess(),mode='bot',sel=null,hint=[],busy=false,token=0;
let room=null,color='w',peer=null,conn=null;
const LESSONS={
k:['4k3/8/8/8/4K3/8/8/8','e4','The king moves one square in any direction. It can never move into danger. If it is attacked and cannot escape, that is checkmate and the game ends.'],
q:['4k3/8/8/8/3Q4/8/8/4K3','d4','The queen moves any distance straight or diagonally. It is your strongest piece.'],
r:['4k3/8/8/8/3R4/8/8/4K3','d4','The rook moves any distance in straight lines: up, down, left, right.'],
b:['4k3/8/8/8/3B4/8/8/4K3','d4','The bishop moves any distance diagonally, so it always stays on one color.'],
n:['4k3/8/8/8/3N4/8/8/4K3','d4','The knight moves in an L shape: two squares one way, then one sideways. It can jump over pieces.'],
p:['4k3/8/8/8/8/2p5/3P4/4K3','d2','A pawn moves forward one square (two from its start) but captures diagonally. At the last row it becomes another piece.'],
'special':['r3k2r/8/8/8/8/8/8/R3K2R','e1','Castling: the king moves two squares toward a rook, and the rook jumps over it. Neither may have moved, the path must be empty, and the king cannot pass through check. En passant: a pawn can capture an enemy pawn that just moved two squares beside it. Draws: stalemate (no legal move but not in check), repetition, or too few pieces.']};

function draw(){
  const flip=mode==='online'&&color==='b';
  const targets=sel?game.moves({square:sel,verbose:true}).map(m=>m.to):[];
  $('board').textContent='';
  for(let i=0;i<64;i++){
    const n=flip?63-i:i,s='abcdefgh'[n%8]+(8-Math.floor(n/8)),p=game.get(s);
    const b=document.createElement('button');
    b.className='sq'+((n%8+Math.floor(n/8))%2?' d':'')+(s===sel?' sel':'')+(targets.includes(s)?' to':'')+(hint.includes(s)?' hint':'');
    b.setAttribute('aria-label',s+(p?' '+(p.color==='w'?'white ':'black ')+NAME[p.type]:''));
    if(p){const x=document.createElement('span');x.className=p.color;x.textContent=G[p.type]+'\uFE0E';b.append(x)}
    b.onclick=()=>click(s);
    $('board').append(b);
  }
  if(mode!=='learn')status();
}
function status(){
  const who=game.turn()==='w'?'White':'Black';
  let t=who+' to move';
  if(game.in_check())t+=': check!';
  if(game.in_checkmate())t='Checkmate. '+(who==='White'?'Black':'White')+' wins!';
  else if(game.in_draw()||game.in_stalemate())t='Draw.';
  if(mode==='online')t=conn?.open?'You are '+(color==='w'?'White':color==='b'?'Black':'watching')+'. '+t:'Create or join a room, then wait for both players.';
  if(busy)t='Robot is thinking…';
  $('status').textContent=t;
}
function click(s){
  if(mode==='learn'||busy||game.game_over())return;
  if(mode==='online'&&(!room||game.turn()!==color||!conn?.open))return;
  const p=game.get(s);
  if(sel){
    const m=game.moves({square:sel,verbose:true}).find(x=>x.to===s);
    if(m){
      let promo='q';
      if(m.flags.includes('p')){
        choose(sel,s);return;
      }
      return play(sel,s,promo);
    }
  }
  sel=p&&p.color===game.turn()?s:null;
  draw();
}
function choose(from,to){
  $('text').textContent='Choose your new piece: ';
  for(const k of 'qrbn'){
    const b=document.createElement('button');
    b.textContent=NAME[k];
    b.onclick=()=>play(from,to,k);
    $('text').append(b,' ');
  }
}
function play(from,to,promotion){
  if(!game.move({from,to,promotion}))return;
  sel=null;hint=[];$('text').textContent='';draw();
  if(mode==='bot')robot();
  if(mode==='online')conn.send({move:{from,to,promotion}});
}

function score(){ // from the side to move
  let s=0;const rows=game.board();
  rows.forEach((row,r)=>row.forEach((p,c)=>{
    if(!p)return;
    const center=p.type==='k'?0:14-2*(Math.abs(3.5-r)+Math.abs(3.5-c));
    const push=p.type==='p'?(p.color==='w'?6-r:r-1)*6:0;
    s+=(p.color===game.turn()?1:-1)*(V[p.type]+center*2+push);
  }));
  return s;
}
const order=list=>list.sort((a,b)=>(V[b.captured]||0)-(V[a.captured]||0));
function search(d,a,b,q){
  if(game.in_checkmate())return -100000-d;
  if(d<=0){
    const s=score();
    if(q<=0||s>=b)return s;
    a=Math.max(a,s);
  }
  let list=game.moves({verbose:true});
  if(!list.length)return 0;
  if(d<=0)list=list.filter(m=>m.captured);
  for(const m of order(list)){
    game.move(m);
    const s=-search(d-1,-b,-a,d<=0?q-1:q);
    game.undo();
    if(s>=b)return s;
    a=Math.max(a,s);
  }
  return a;
}
function best(depth){
  const list=game.moves({verbose:true}).sort(()=>Math.random()-.5);
  if(!depth)return list[0];
  let top=-Infinity,pick=list[0];
  for(const m of order(list)){
    game.move(m);
    const s=-search(depth-1,-Infinity,-top,depth>2?2:1);
    game.undo();
    if(s>top){top=s;pick=m}
  }
  return pick;
}
function robot(){
  if(game.game_over())return;
  busy=true;status();
  const t=token;
  setTimeout(()=>{
    if(t!==token)return;
    const m=best(+$('level').value);
    game.move(m);busy=false;draw();
  },200);
}
$('help').onclick=()=>{
  if(busy||game.game_over()||mode==='learn')return;
  if(mode==='online'&&(!room||game.turn()!==color))return $('text').textContent='Wait for your turn, then ask again.';
  const m=best(2);
  hint=[m.from,m.to];sel=null;draw();
  let why='It improves your position.';
  if(m.flags.includes('k')||m.flags.includes('q'))why='Castling keeps your king safe.';
  if(m.captured)why='It captures a '+NAME[m.captured]+'.';
  if(m.san.includes('+'))why='It puts the enemy king in check.';
  if(m.san.includes('#'))why='It is checkmate!';
  $('text').textContent='Try your '+NAME[m.piece]+' from '+m.from+' to '+m.to+'. '+why;
};

function reset(){token++;busy=false;sel=null;hint=[];game=new Chess();$('text').textContent='';}
function leave(){const old=peer;peer=null;conn=null;if(old)old.destroy();room=null;color='w';$('room').textContent='';}
function setMode(m){
  leave();reset();mode=m;
  document.querySelectorAll('[data-m]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.m===m));
  $('botBar').hidden=m!=='bot';$('onlineBar').hidden=m!=='online';$('learnBar').hidden=m!=='learn';
  $('help').hidden=m==='learn';
  if(m==='learn')lesson('p');else draw();
}
function lesson(k){
  const [fen,sq,text]=LESSONS[k];
  game=new Chess();
  game.load(fen+' w '+(k==='special'?'KQkq':'-')+' - 0 1');
  sel=sq;draw();
  $('status').textContent=k==='special'?'Special rules':'How the '+NAME[k]+' moves';
  $('text').textContent=text;
  [...$('learnBar').children].forEach(b=>b.setAttribute('aria-pressed',b.dataset.k===k));
}
for(const k in LESSONS){
  const b=document.createElement('button');
  b.dataset.k=k;b.textContent=NAME[k]||'special rules';
  b.onclick=()=>lesson(k);$('learnBar').append(b);
}

const say=t=>$('room').textContent=t;
function enter(code,create){
  if(!window.Peer)return say('Online service did not load. Check your internet and refresh.');
  leave();reset();
  room=code;color=create?'w':'b';draw();
  const id='chessclub-v1-'+code;
  const p=peer=create?new Peer(id):new Peer();
  say('Connecting…');
  p.on('open',()=>{
    if(p!==peer)return;
    if(!create)return link(p.connect(id,{reliable:true}),false);
    const url=location.href.split('#')[0]+'#room-'+code;
    say('Waiting for your friend. Send this link: '+url+' ');
    const b=document.createElement('button');
    b.textContent='Copy link';
    b.onclick=()=>navigator.clipboard.writeText(url).then(()=>b.textContent='Copied',()=>b.textContent='Select the link and copy it');
    $('room').append(b);
  });
  p.on('connection',c=>{
    if(conn&&conn.open)return c.on('open',()=>c.close());
    link(c,true);
  });
  p.on('error',()=>{if(p===peer)say('Could not connect. Check the code, make sure your friend keeps the page open, then try again.')});
}
function link(c,host){
  conn=c;
  c.on('open',()=>{
    if(c!==conn)return;
    say('Connected. Room code: '+room);
    if(host)c.send({fen:game.fen()});
    draw();
  });
  c.on('data',d=>{
    if(c!==conn)return;
    if(d.fen&&!host)game.load(d.fen);
    if(d.move&&game.turn()!==color)game.move(d.move);
    sel=null;hint=[];$('text').textContent='';draw();
  });
  c.on('close',()=>{if(c===conn)say('Your friend left. '+(host?'They can open the link again.':'Click Join to reconnect.'))});
}
$('create').onclick=()=>enter(Math.random().toString(36).slice(2,7),true);
$('join').onclick=()=>{const c=$('code').value.trim().toLowerCase();if(/^[a-z0-9]{3,8}$/.test(c))enter(c);else $('room').textContent='Type the room code first.'};
$('new').onclick=()=>{reset();draw()};
$('undo').onclick=()=>{if(busy)return;game.undo();if(game.turn()!=='w')game.undo();sel=null;hint=[];$('text').textContent='';draw()};
document.querySelectorAll('[data-m]').forEach(b=>b.onclick=()=>setMode(b.dataset.m));

setMode('bot');
const h=location.hash.match(/^#room-([a-z0-9]{3,8})$/);
if(h){setMode('online');enter(h[1],false)}
