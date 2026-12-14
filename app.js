import { unlock, restore, persist, lock, readAsset } from './vault.js'
import { scanPanel } from './reader.js'
import { openPaper } from './paper.js'

const $ = id => document.getElementById(id)
const app = $('app')
let bank, docs, papers, state, timer, dispose, saveFailed=false
let entry = location.hash.startsWith('#unlock=') ? location.hash.slice(8) : ''
if (entry) history.replaceState(null, '', location.pathname)
if (window.top !== window.self) {
  document.body.replaceChildren('请在新标签页中直接打开题库')
  throw Error('Open in a top-level browsing context')
}

// Preserve the original bank identifiers, hash routes and study log fields.
function e(tag, attrs={}, ...children) {
  const x = document.createElement(tag)
  for (const [k,v] of Object.entries(attrs)) {
    if (k==='onclick' || k==='value' || k==='disabled') x[k]=v
    else x.setAttribute(k,v)
  }
  for (const c of children.flat(Infinity)) {
    if (c!=null && c!==false) x.append(c instanceof Node ? c : document.createTextNode(String(c)))
  }
  return x
}
const btn=(text,action,cl='',attrs={})=>e('button',{class:cl,onclick:action,...attrs},text)
const sub=(t,cls='muted')=>e('div',{class:cls},t)
const go=h=>{ if (location.hash==='#'+h) route(); else location.hash=h }
const known=p=>Object.keys(p.keys).length
const total=p=>Math.max(0,p.count-p.first+1)
const answered=p=>Object.keys(state.answers).filter(k=>k.startsWith(p.id+':')).length
const label=p=>p.year===2021?'网络版':!p.count?(p.year===2020?'题型与分值':'回忆与题型'):p.questions?'文字与原卷':'扫描原卷'
const accessError='此浏览器未能保存进度，请及时导出学习记录。'
function notify(text) {
  clearTimeout(timer)
  $('notice').textContent=text
  $('notice').hidden=false
  timer=setTimeout(()=>$('notice').hidden=true,3600)
}
function save(){
  if (saveFailed) return
  persist(state).catch(()=>{saveFailed=true;notify(accessError)})
}
function normalize(input) {
  const s = {answers:{},notes:{},favs:{},wrong:{},last:{},review:{},dark:input.dark===true}
  for (const group of ['answers','notes','favs','wrong']) {
    for (const [k,v] of Object.entries(input[group]||{})) {
      if (!/^\d{4}:\d{1,3}$/.test(k)) continue
      const [id,n]=k.split(':'), p=papers[id]
      if (!p || (p.count ? +n<p.first || +n>p.count : +n!==1)) continue
      if (group==='answers') { if (p.count && typeof v==='string' && /^[ABCD]$/.test(v)) s.answers[k]=v }
      else if (group==='notes') { if (typeof v==='string') s.notes[k]=v }
      else if (v===true) s[group][k]=true
    }
  }
  for(const [id,item] of Object.entries(input.last||{})) {
    if(!Object.hasOwn(papers,id)&&!Object.hasOwn(docs,id)) continue
    const l=s.last[id]={}
    for(const k of ['page','n','font']) if(Number.isInteger(item?.[k])) l[k]=item[k]
    if (item?.mode==='scan'||item?.mode==='text') l.mode=item.mode
  }
  if(typeof input.resume==='string' && Object.hasOwn(papers,input.resume)) s.resume=input.resume
  return s
}

async function start(code) {
  $('error').textContent=''
  $('enter').disabled=true
  $('enter').textContent='正在解锁…'
  try {
    bank=await unlock(code)
    docs = Object.fromEntries(bank.docs.map(d=>[d.id,d]))
    papers = Object.fromEntries(bank.papers.map(p=>[p.id,p]))
    try { state=normalize(await restore()) }
    catch { state=normalize({});saveFailed=true;notify('无法读取已有记录。为保留原记录，已暂停自动保存，请先导出进度。') }
    $('gate').hidden=true
    document.querySelector('header').hidden=false
    app.hidden=false
    document.body.classList.toggle('dark',state.dark)
    window.addEventListener('hashchange',route)
    route()
  } catch(err) {
    $('error').textContent=err.name==='OperationError'?'访问码不正确，请重新输入。':err.name==='TypeError'?'连接失败，请检查网络后重试。':err.message
    $('enter').disabled=false
    $('enter').textContent='进入题库 →'
  }
}
$('login').onsubmit=event=>{
  event.preventDefault()
  const code=$('code').value
  $('code').value=''
  start(code)
}
$('reveal').onclick=()=>{
  const visible=$('code').type==='text'
  $('code').type=visible?'password':'text'
  $('reveal').textContent=visible?'显示':'隐藏'
}
for(const id of ['home','docs','saved','wrong','progress']) $(id).onclick=()=>go(id)
$('theme').onclick=()=>{state.dark=document.body.classList.toggle('dark');save()}
$('lock').onclick=()=>{app.hidden=true;lock()}

function download(blob,name) {
  const href=URL.createObjectURL(blob)
  const a=e('a',{href,download:name,rel:'noopener'})
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(()=>URL.revokeObjectURL(href),30000)
}
function original(d) {
  const button=btn('下载原件',async()=>{
    button.disabled=true;button.textContent='解密中…'
    try {
      const file=await readAsset(d.file)
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))
      if (Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')!==d.sha256) throw Error()
      download(file,d.name+(d.ext==='.htm'?'.download':''))
    } catch { notify('下载未完成，请检查网络后重试。') }
    finally {button.disabled=false;button.textContent='下载原件'}
  })
  return button
}

function home() {
  const resume=papers[state.resume]
  const grid=e('div',{class:'grid'})
  const search=e('input',{type:'search',class:'field',placeholder:'搜索年份或题型','aria-label':'搜索年份或题型'})
  const filter=e('select',{class:'field','aria-label':'类型筛选'},
    ...[['all','全部年份'],['grade','自动判分'],['text','文字练习'],['scan','扫描试卷'],['recall','回忆与题型']].map(([value,t])=>e('option',{value},t)))
  const render=()=>{
    const query=search.value.trim()
    const visible=bank.papers.filter(p=>(p.name+p.note+label(p)).includes(query)
      && ({all:true,grade:known(p),text:p.questions,scan:p.count&&!p.questions,recall:!p.count})[filter.value])
    grid.replaceChildren(...visible.map(p=>{
      const done=answered(p),count=total(p)
      return btn([
        e('div',{class:'paper-top'},e('strong',{},p.year),e('span',{class:'arrow'},'↗')),
        e('span',{class:'kind'},label(p)),
        e('div',{class:'type'},known(p)?known(p)+' 题可判分':count?count+' 题 · 自评':(p.end-p.start+1)+' 页资料'),
        e('div',{class:'bar'},e('span',{style:'width:'+(count?100*done/count:state.last[p.id]?100:0)+'%'})),
        sub(count?'已答 '+done+' / '+count:state.last[p.id]?'已阅读':'查看资料')
      ],()=>go('paper/'+p.id),'paper',{'aria-label':p.year+' 年 '+label(p)})
    }))
    if(!visible.length) grid.append(sub('没有匹配的年份，试试其他关键词。','empty'))
  }
  filter.onchange=search.oninput=render
  const pages=bank.docs.reduce((sum,d)=>sum+d.pages,0)
  app.append(e('section',{class:'hero'},
    e('div',{class:'overline'},'1997 — 2026   /   WHU PHD ENGLISH'),
    e('h1',{},'武汉大学考博英语'),
    e('p',{},bank.papers.length+' 个年份　·　'+bank.docs.length+' 份资料　·　'+pages.toLocaleString('en-US')+' 页预览'),
    btn(resume?'继续学习 · '+resume.year+' 年 →':'开始阅读练习 · 2018 年 →',()=>go('paper/'+(resume?.id||'2018')),'cream')),
    e('div',{class:'toolbar'},e('h2',{},'历年试卷'),search,filter),grid,
    sub('部分年份仅收录题型或回忆资料。未经核实的网络版本已单独标注。','note'))
  render()
}

function library() {
  const list=e('div',{class:'doclist'})
  const search=e('input',{class:'field',type:'search',placeholder:'输入文件名或年份','aria-label':'查找资料'})
  const render=()=>{
    const q=search.value.trim().toLowerCase()
    const found=bank.docs.filter(d=>(d.group+d.name).toLowerCase().includes(q))
    list.replaceChildren(...found.map(d=>e('article',{class:'docrow'},
      e('div',{class:'label'},e('strong',{},d.name),sub(d.group+' · '+(d.pages?d.pages+' 页':'仅原文件')+(state.last[d.id]?.page?' · 上次读到第 '+state.last[d.id].page+' 页':''))),
      e('div',{class:'actions'},d.pages&&d.pages>0?btn('阅读',()=>go('doc/'+d.id),'primary'):null,original(d)))))
    if(!found.length) list.append(sub('未找到相关资料。','empty'))
  }
  search.oninput=render
  app.append(e('div',{class:'toolbar'},e('h1',{},'资料库'),search),
    e('div',{class:'note'},'全部 48 份原件均已保留，其中 44 份支持逐页阅读。文件仅限个人学习，请勿转发或上传到公共空间。'),list)
  render()
}

function doc(d) {
  state.last[d.id]??={}
  const panel=scanPanel(d,1,d.pages,'原始资料',state.last[d.id].page,page=>{state.last[d.id].page=page;save()})
  app.className='document'
  app.append(e('div',{class:'readerhead'},btn('← 资料库',()=>go('docs')),e('h1',{},d.name),original(d)),panel)
  dispose=()=>panel.destroy()
}

function review(type) {
  const obj=type==='wrong'?state.wrong:state.favs
  const ids=Object.keys(obj).reverse()
  app.append(e('div',{class:'toolbar'},e('h1',{},(type==='wrong'?'错题本':'收藏夹')+' · '+ids.length),btn('返回题库',()=>go('home'))))
  if (!ids.length) {
    app.append(sub(type==='wrong'?'暂无错题。答错的题会自动收录，也可手动标记。':'暂无收藏。练习时点击题目旁的星标，即可在这里重温。','empty'));return
  }
  const list=e('div',{class:'doclist'})
  for(const k of ids) {
    const [id,n]=k.split(':'),p=papers[id],q=p.questions?.find(q=>q.n===+n)
    list.append(e('article',{class:'docrow'},e('div',{class:'label'},
      e('strong',{},p.year+' 年'+(p.count?' · 第 '+n+' 题':' · '+label(p))),
      q?.stem?e('p',{class:'excerpt'},q.stem):null,sub(p.count?'上次选择　'+(state.answers[k]||'未作答'):p.note)),
      e('div',{class:'actions'},btn(p.count?'重做':'阅读',()=>go('paper/'+id+'/'+n+'/retry'),'primary'),
        btn('移除',()=>{delete obj[k];save();route()}))))
  }
  app.append(list)
}

function progress() {
  function importState(){
    const input=e('input',{type:'file',accept:'.json,application/json'})
    input.onchange=async()=>{
      try{
        const file=input.files[0]
        if(!file)return
        if(file.size>5000000)throw Error()
        const parsed=JSON.parse(await file.text())
        if (!['answers','wrong','favs'].every(k=>parsed[k]&&typeof parsed[k]==='object'&&!Array.isArray(parsed[k]))) throw Error()
        const s=normalize(parsed)
        if (!confirm('使用文件中的 '+Object.keys(s.answers).length+' 条作答及相关记录替换当前浏览器的学习进度？')) return
        await persist(s)
        state=s;saveFailed=false
        document.body.classList.toggle('dark',s.dark)
        route();notify('已导入学习记录')
      }catch{notify('未能导入，请检查文件或浏览器存储设置。')}
    }
    input.click()
  }
  const records=Object.entries(state.answers)
  const graded=records.filter(([k])=>{const [id,n]=k.split(':');return papers[id].keys[n]})
  const correct=graded.filter(([k,v])=>{const [id,n]=k.split(':');return papers[id].keys[n]===v}).length
  app.append(e('div',{class:'toolbar'},e('h1',{},'学习记录'),
    btn('导出记录',()=>download(new Blob([JSON.stringify(state,null,2)],{type:'application/json'}),'whu-study-progress.json'),'primary'),
    btn('导入记录',importState)),
    e('div',{class:'stats'},...[[records.length,'已作答'],[correct+' / '+graded.length,'答对 / 可核对'],[Object.keys(state.wrong).length,'错题'],[Object.keys(state.favs).length,'收藏']].map(([v,t])=>e('div',{class:'panel'},e('b',{},v),sub(t)))),
    sub(saveFailed?accessError:'进度加密保存在当前浏览器，不会自动跨设备同步。换设备前请导出记录。导出文件含作答和笔记，不含题库或访问码，请自行保管。','note'))
  const list=e('div',{class:'doclist'})
  for (const p of bank.papers.filter(p=>state.last[p.id]||answered(p))) {
    list.append(e('div',{class:'docrow'},e('div',{},e('strong',{},p.name),sub(p.count?'已答 '+answered(p)+' / '+total(p):p.note)),btn('继续',()=>go('paper/'+p.id))))
  }
  app.append(list)
}

function route() {
  dispose?.()
  dispose=null
  window.scrollTo(0,0)
  app.className=''
  app.replaceChildren()
  const [r,id,n,mode]=(location.hash.slice(1)||'home').split('/')
  for (const b of document.querySelectorAll('nav button')) b.classList.toggle('active',b.id===({paper:'home',doc:'docs'}[r]||r))
  if (r==='paper' && Object.hasOwn(papers,id)) {
    dispose=openPaper(papers[id],+n,mode==='retry',{app,state,docs,e,btn,sub,go,save,known,answered,total,original,notify})
  } else if (r==='doc' && Object.hasOwn(docs,id) && docs[id].pages) doc(docs[id])
  else if (r==='wrong'||r==='saved') review(r)
  else if (r==='docs') library()
  else if (r==='progress') progress()
  else home()
}

if (entry) { start(entry); entry='' }
