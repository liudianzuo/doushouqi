const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const PORT=Number(process.env.PORT||8080);
// Board 7 cols x 9 rows. side 0 = blue(top), 1 = red(bottom)
const RANKS={rat:1,cat:2,dog:3,wolf:4,leopard:5,tiger:6,lion:7,elephant:8};
const INIT=[ // [animal,col,row] for top(blue); bottom mirrored
 ['lion',0,0],['tiger',6,0],['dog',1,1],['cat',5,1],
 ['rat',0,2],['leopard',2,2],['wolf',4,2],['elephant',6,2]];
const isRiver=(c,r)=>(c===1||c===2||c===4||c===5)&&(r>=3&&r<=5);
const den=(c,r)=>c===3&&(r===0||r===8);
const trap=(c,r)=>(r===0&&(c===2||c===4))||(r===1&&c===3)||(r===8&&(c===2||c===4))||(r===7&&c===3);
function newBoard(blind){const b=[];
 for(const[a,c,r]of INIT){b.push({a,side:0,c,r,up:!blind});b.push({a,side:1,c:6-c,r:8-r,up:!blind});}
 if(blind){const pos=b.map(p=>[p.c,p.r]);
  for(let i=pos.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[pos[i],pos[j]]=[pos[j],pos[i]];}
  b.forEach((p,i)=>{p.c=pos[i][0];p.r=pos[i][1];});}
 return b;}
function canCapture(att,def){if(!def.up)return true;
 if(trap(def.c,def.r)&&((def.r<=1&&att.side===1)||(def.r>=7&&att.side===0)))return true;
 if(att.a==='rat'&&def.a==='elephant')return !isRiver(att.c,att.r);
 if(att.a==='elephant'&&def.a==='rat')return false;
 return RANKS[att.a]>=RANKS[def.a];}
function movesFor(board,p){
 const res=[],at=(c,r)=>board.find(x=>x.c===c&&x.r===r);
 for(const[dc,dr]of[[1,0],[-1,0],[0,1],[0,-1]]){
  let c=p.c+dc,r=p.r+dr;
  if(c<0||c>6||r<0||r>8)continue;
  if(den(c,r)&&((p.side===0&&r===0)||(p.side===1&&r===8)))continue; // own den
  if(isRiver(c,r)){
   if(p.a==='rat'){const t=at(c,r);if(!t||(t.side!==p.side&&canCapture(p,t)))res.push([c,r]);continue;}
   if(p.a==='lion'||p.a==='tiger'){
     // jump across river
     let jc=c,jr=r,blocked=false;
     while(isRiver(jc,jr)){const t=at(jc,jr);if(t&&t.a==='rat'&&t.up)blocked=true;jc+=dc;jr+=dr;}
     if(blocked||jc<0||jc>6||jr<0||jr>8)continue;
     const t=at(jc,jr);
     if(!t||(t.side!==p.side&&canCapture(p,t)))res.push([jc,jr]);
     continue;}
   continue;}
  const t=at(c,r);
  if(!t){res.push([c,r]);continue;}
  if(t.side!==p.side&&canCapture(p,t))res.push([c,r]);}
 return res;}
const rooms=new Map();
function mkRoom(blind){const id=crypto.randomBytes(3).toString('hex');
 const room={id,board:newBoard(blind),blind:!!blind,turn:1,players:[null,null],winner:null,last:null,created:Date.now()};
 rooms.set(id,room);return room;}
function pub(room){return{id:room.id,blind:room.blind,board:room.board.map(p=>p.up?p:{c:p.c,r:p.r,up:false}),turn:room.turn,
 players:room.players.map(p=>!!p),winner:room.winner,last:room.last};}
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://x');
 const json=(o,code=200)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(o));};
 const body=()=>new Promise(r=>{let d='';req.on('data',c=>d+=c);req.on('end',()=>{try{r(JSON.parse(d||'{}'))}catch{r({})}});});
 (async()=>{
  if(u.pathname==='/api/create'&&req.method==='POST'){
    const{blind}=await body();const room=mkRoom(blind);const token=crypto.randomBytes(8).toString('hex');
    room.players[1]=token;return json({room:room.id,side:1,token,state:pub(room)});}
  if(u.pathname==='/api/join'&&req.method==='POST'){
    const{room:id}=await body();const room=rooms.get(id);
    if(!room)return json({error:'房间不存在'},404);
    if(room.players[0])return json({error:'房间已满'},409);
    const token=crypto.randomBytes(8).toString('hex');room.players[0]=token;
    return json({room:id,side:0,token,state:pub(room)});}
  if(u.pathname==='/api/state'){const room=rooms.get(u.searchParams.get('room'));
    if(!room)return json({error:'房间不存在'},404);return json(pub(room));}
  if(u.pathname==='/api/move'&&req.method==='POST'){
    const{room:id,token,from,to}=await body();const room=rooms.get(id);
    if(!room)return json({error:'房间不存在'},404);
    const side=room.players.indexOf(token);
    if(side<0)return json({error:'身份无效'},403);
    if(room.winner!==null)return json({error:'对局已结束'},409);
    if(!room.players[0]||!room.players[1])return json({error:'等对手加入'},409);
    if(room.turn!==side)return json({error:'还没轮到你'},409);
    const p=room.board.find(x=>x.c===from[0]&&x.r===from[1]&&x.side===side&&x.up);
    if(!p)return json({error:'棋子不存在'},400);
    if(!movesFor(room.board,p).some(m=>m[0]===to[0]&&m[1]===to[1]))
      return json({error:'不能这样走'},400);
    room.board=room.board.filter(x=>!(x.c===to[0]&&x.r===to[1]));
    room.last={from:[p.c,p.r],to};p.c=to[0];p.r=to[1];
    if(den(to[0],to[1]))room.winner=side;
    else if(!room.board.some(x=>x.side!==side&&x.up)&&!room.board.some(x=>!x.up))room.winner=side;
    room.turn=1-side;return json(pub(room));}
  if(u.pathname==='/api/flip'&&req.method==='POST'){
    const{room:id,token,at}=await body();const room=rooms.get(id);
    if(!room)return json({error:'房间不存在'},404);
    const side=room.players.indexOf(token);
    if(side<0)return json({error:'身份无效'},403);
    if(room.winner!==null)return json({error:'对局已结束'},409);
    if(!room.players[0]||!room.players[1])return json({error:'等对手加入'},409);
    if(room.turn!==side)return json({error:'还没轮到你'},409);
    const p=room.board.find(x=>x.c===at[0]&&x.r===at[1]&&!x.up);
    if(!p)return json({error:'没有可翻的棋'},400);
    p.up=true;room.last={from:at,to:at};room.turn=1-side;return json(pub(room));}
  if(u.pathname==='/api/reset'&&req.method==='POST'){
    const{room:id,token}=await body();const room=rooms.get(id);
    if(!room||!room.players.includes(token))return json({error:'无效'},403);
    room.board=newBoard(room.blind);room.turn=1;room.winner=null;room.last=null;
    return json(pub(room));}
  // static
  const file=u.pathname==='/'?'index.html':u.pathname.slice(1);
  const fp=path.join(__dirname,'public',file);
  if(!fp.startsWith(path.join(__dirname,'public'))||!fs.existsSync(fp)){
    res.writeHead(404);return res.end('not found');}
  res.writeHead(200,{'Content-Type':fp.endsWith('.html')?'text/html;charset=utf-8':'text/plain'});
  res.end(fs.readFileSync(fp));
 })();});
server.listen(PORT,'0.0.0.0',()=>console.log('listening',PORT));
