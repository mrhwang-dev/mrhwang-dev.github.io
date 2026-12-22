const $=q=>document.querySelector(q),$$=(q,r=document)=>[...r.querySelectorAll(q)]
const reduce=matchMedia('(prefers-reduced-motion: reduce)')
const clamp=t=>Math.max(0,Math.min(1,t)),ease=t=>1-(1-t)**3
document.documentElement.classList.add('ready')

/* 기계: 톱니는 이 수의 비율대로 돈다 */
const hero=$('#hero svg.m.hero-m')
const spinners=new Map($$('svg.m').map(v=>[v,$$('.sg',v).map(g=>[g,+g.dataset.p,+g.dataset.s])]))
const turnTo=(svg,a)=>{for(const[g,p,s]of spinners.get(svg)||[])g.setAttribute('transform',`rotate(${(p+s*a).toFixed(2)})`)}
hero.setAttribute('aria-label','조립식 틀 안의 CWC 기계. 맡길 일을 고르면 부품이 기계에 꽂히고 봉투가 올라옵니다')
let angle=0,raf,ending,later
const on=new Set
function run(by,ms=1100){
 cancelAnimationFrame(raf);clearTimeout(later)
 if(reduce.matches){angle+=by/8;turnTo(hero,angle);return}
 const from=angle,t0=performance.now()
 const f=n=>{const t=clamp((n-t0)/ms);angle=from+by*(t<.5?2*t*t:1-2*(1-t)**2);turnTo(hero,angle);if(t<1)raf=requestAnimationFrame(f)}
 raf=requestAnimationFrame(f)
}
const grip=$('#grip'),face=grip.querySelector('.hit').parentNode.parentNode
const polar=e=>{const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(face.getScreenCTM().inverse());return Math.atan2(p.y,p.x)*180/Math.PI}
let last
grip.onpointerdown=e=>{cancelAnimationFrame(raf);clearTimeout(later);grip.setPointerCapture(e.pointerId);last=polar(e)}
grip.onpointermove=e=>{if(!grip.hasPointerCapture(e.pointerId))return;const n=polar(e);let d=n-last;if(d>180)d-=360;if(d<-180)d+=360;angle+=d;last=n;turnTo(hero,angle)}
$('#turn').onclick=()=>run(360)
$('#turn').onkeydown=e=>{if(!e.key.startsWith('Arrow'))return;e.preventDefault();cancelAnimationFrame(raf);clearTimeout(later);angle+=['ArrowRight','ArrowUp'].includes(e.key)?15:-15;turnTo(hero,angle)}
function build(){if(reduce.matches)return;clearTimeout(ending);hero.classList.remove('done','thud');ending=setTimeout(finish,2600);hero.classList.remove('build');hero.getBoundingClientRect();hero.classList.add('build');turnTo(hero,angle);clearTimeout(later);later=setTimeout(()=>run(360,1500),900)}
build()

/* 본문 기계: 화면에 들어온 만큼 일을 한다 */
const works=$$('figure svg.m').filter(v=>v!==hero).map(v=>({v,m:$$('.mv',v).map(g=>[g,...g.dataset.d.split(',').map(Number)]),w:$$('.wr',v)}))
function work(){
 const H=innerHeight,max=document.documentElement.scrollHeight-H
 for(const{v,m,w}of works){
  const r=v.getBoundingClientRect();if(!r.width||!reduce.matches&&(r.top>H*1.2||r.bottom<-H*.2))continue
  const top=r.top+scrollY,a=top-H*.92,b=Math.min(top+r.height*.62-H*.55,max-2)
  const t=reduce.matches?1:clamp((scrollY-a)/Math.max(1,b-a))
  for(const[g,x,y,p,q]of m){const k=1-ease(clamp((t-p)/(q-p)));g.setAttribute('transform',`translate(${(x*k).toFixed(1)} ${(y*k).toFixed(1)})`)}
  w.forEach((g,i)=>g.style.strokeDashoffset=1-clamp(t*(w.length+1)-i))
  turnTo(v,t*300)
 }
}
let tick=0;const ask=()=>{tick||=requestAnimationFrame(()=>{tick=0;work()})}
addEventListener('scroll',ask,{passive:true});addEventListener('resize',ask);reduce.addEventListener('change',work);work()

/* 맡길 일: 고르면 부품이 꽂히고 메일에 담긴다 */
const names=['웹 서비스 기획·제작','홈페이지 제작·개편','자료 수집·분류 도구','글·콘텐츠 기획과 교육'],ids=['web','home','sort','write']
const short=['웹 서비스','홈페이지','자료 도구','글·교육']
const proof=['KoProof 보기','개편 사례','허브와 분류기','컨설팅 보기']
const buttons=$$('.jobs li').map(li=>{
 const b=document.createElement('button');b.type='button';b.append(...li.childNodes);li.append(b);b.setAttribute('aria-pressed','false')
 const i=ids.indexOf(li.dataset.job);b.onclick=()=>pick(i);return[b,i]
})
const mailto=js=>{
 const t=[...js].sort().map(j=>names[j]).join(', ')
 return'mailto:facti301@gmail.com?subject='+encodeURIComponent('치웅기획 의뢰·협업 제안'+(t?' · '+t:''))+'&body='+encodeURIComponent(['맡길 일',t,'원하는 일정','','참고 자료',''].join('\r\n'))
}
/* 넷을 다 꽂으면 빈 틀이 빠지고 완성된 기계가 받침 위에 남는다 */
function finish(){
 const full=on.size===4;if(full===hero.classList.contains('done'))return
 hero.classList.toggle('done',full);if(full)run(720,2000)
}
function pick(i){
 const add=!on.has(i);add?on.add(i):on.delete(i)
 for(const[b,j]of buttons)b.setAttribute('aria-pressed',on.has(j))
 hero.classList.remove('build','thud')
 $(`[data-part=${ids[i]}]`).classList.toggle('in',add);$(`[data-guide=${ids[i]}]`).classList.toggle('used',add)
 hero.style.setProperty('--n',on.size)
 if(add&&!reduce.matches){hero.getBoundingClientRect();hero.classList.add('thud')}
 for(const a of $$('a.all'))a.href=mailto(on)
 for(const a of $$('a[data-job]')){
  const j=ids.indexOf(a.dataset.job),all=new Set([...on,j]);a.href=mailto(all)
  const label=on.size&&!on.has(j)?short[j]+'도 함께 의뢰하기':'의뢰하기'
  a.lastChild.textContent=label;a.setAttribute('aria-label',label+', '+[...all].sort().map(k=>short[k]).join(', '))
 }
 $('#hint').textContent=on.size===4?'네 가지 일을 모두 메일에 담았습니다.':on.size?`메일에 ${on.size}가지 일을 담았습니다.`:'맡길 일을 고르세요.'
 const e=add?i:[...on].at(-1),x=$('#example');x.classList.toggle('show',e!==undefined)
 if(e!==undefined){x.href='#'+ids[e];x.textContent=proof[e]}
 run(add?180:-180,900)
 clearTimeout(ending);on.size===4&&!reduce.matches?ending=setTimeout(finish,950):finish()
}

$('#copy').onclick=async()=>{
 const s=$('#status')
 try{await Promise.race([navigator.clipboard.writeText('facti301@gmail.com'),new Promise((_,no)=>setTimeout(no,1200))]);s.textContent='메일 주소를 복사했습니다.'}
 catch{$('.addr').scrollIntoView({block:'center',behavior:'instant'});const r=document.createRange();r.selectNodeContents($('.addr'));getSelection().removeAllRanges();getSelection().addRange(r);s.textContent='선택한 주소를 복사해 주세요.'}
}

/* 첫 화면이나 맨 아래의 메일 단추가 온전히 보이면 상단 단추를 감춘다 */
const seen=new Set
const watch=new IntersectionObserver(es=>{for(const e of es)e.intersectionRatio>.99?seen.add(e.target):seen.delete(e.target);$('header .mail').classList.toggle('off',seen.size>0)},{rootMargin:'-60px 0px 0px',threshold:[0,.5,.995,1]})
for(const a of $$('.send .mail'))watch.observe(a)
