import { scanPanel } from './reader.js?v=3'

export function openPaper(p,requested,retry,ui) {
  const {app,state,docs,e,btn,sub,go,save,known,answered,total,original,notify}=ui
  const doc=docs[p.doc], id=p.id
  state.resume=id
  const last=state.last[id]??={}
  const clamp=q=>p.count?Math.min(p.count,Math.max(p.first,q||p.first)):1
  let n=clamp(Number.isInteger(requested)&&requested?requested:last.n)
  let mode=p.questions && last.mode!=='scan'?'text':'scan'
  let exam=false, shown=false, draft={}, hideOld=retry, left, paneId='', score='', sheet=false, source=false
  const split=e('div',{class:'split'})
  const right=e('section',{class:'panel answerpanel','aria-label':'答题区'})
  const head=e('div',{class:'readerhead'})
  const note=e('div',{class:'note paper-note'})
  const key=()=>id+':'+n
  const numbers=Array.from({length:total(p)},(_,i)=>p.first+i)
  const question=()=>p.questions?.find(q=>q.n===n)
  const pageInfo=()=>p.locations[n]||{}
  app.className='practice'
  app.append(head,note,split)
  last.n=n
  save()

  function header(){
    const toggle=btn(mode==='text'?'看原卷':'看文本',()=>{
      mode=mode==='text'?'scan':'text'
      last.mode=mode;source=false;save()
      updateLeft(true);draw()
    })
    head.replaceChildren(btn('← 题库',()=>go('home'),'back'),
      e('h1',{},p.year+' 年'+(p.year===2021?'网络版':p.count?'真题':'资料')),
      ...(p.questions?[toggle]:[]),
      ...(p.count?[btn(exam?'退出模拟':'模拟考试',()=>{
        if(exam && Object.keys(draft).length && !confirm('退出后本次模拟作答将丢失，是否退出？'))return
        exam=!exam;draft={};score='';shown=false;source=false;hideOld=false;sheet=false
        if(exam) { n=p.first;last.n=n;save() }
        updateLeft(true);draw(true)
      })]:[]),
      p.count?btn(exam?'交卷':'核对全卷',submit,'primary'):original(doc))
    note.textContent=exam?'模拟考试中，交卷后核对已答题目。离开试卷会结束本次模拟。'+(p.year===2021?'网络版原页含参考答案。':''):p.note+(p.questions?'。文字版可对照原卷复核。':'。')
  }
  function textPanel(q){
    const paras=q.passage.split(/\n+/).map(v=>v.trim()).filter(Boolean)
    const scroll=e('div',{class:'scroll passage',lang:'en',tabindex:'0'})
    const select=e('select',{class:'field mini','aria-label':'段落跳转'},
      e('option',{value:'0'},'段落'),...paras.map((_,i)=>e('option',{value:i+1},'第 '+(i+1)+' 段')))
    let size=Math.max(16,Math.min(last.font||19,28))
    scroll.style.fontSize=size+'px'
    const font=btn('A+',()=>{size=size>=27?17:size+2;scroll.style.fontSize=size+'px';last.font=size;save()},'mini',{'aria-label':'调整原文字号'})
    const panel=e('section',{class:'panel readpanel text-reader','aria-label':'阅读原文'})
    const toggle=btn('收起',()=>{
      const closed=panel.classList.toggle('collapsed')
      toggle.textContent=closed?'展开':'收起'
      toggle.setAttribute('aria-expanded',String(!closed))
    },'mobileonly',{'aria-expanded':'true'})
    scroll.append(...paras.map((v,i)=>e('p',{class:'para'},e('span',{},String(i+1).padStart(2,'0')),v)))
    select.onchange=()=>{
      const item=scroll.children[+select.value-1]
      if (item) scroll.scrollTop+=item.getBoundingClientRect().top-scroll.getBoundingClientRect().top-10
    }
    panel.append(e('div',{class:'panelhead'},e('b',{},'阅读原文 · '+String(q.passageNo).padStart(2,'0')),select,font,toggle),scroll)
    return panel
  }
  function updateLeft(force=false,restore=false) {
    const q=question(),loc=pageInfo()
    const text=mode==='text' && q?.passage && !source
    const next=source?'source':text?'text'+q.passageNo:'scan'
    const page=source?loc.answerPage||p.answerStart:loc.passagePage||loc.page||p.start
    if(!force && left && paneId===next) {
      if (!text && left.currentPage()!==page) left.goToPage(page)
      return
    }
    left?.destroy?.()
    if (source) left=scanPanel(docs[p.answerDoc],p.answerStart,p.answerEnd,'参考答案',page)
    else if (text) left=textPanel(q)
    else left=scanPanel(doc,p.start,p.end,'原卷阅读',restore&&last.page?last.page:page,at=>{last.page=at;save()})
    paneId=next
    split.replaceChildren(left,right)
  }
  function move(to) {
    const previous=pageInfo()
    n=clamp(to);last.n=n;save()
    shown=false;hideOld=false;sheet=false
    const keep= !source && previous.passageNo && previous.passageNo===pageInfo().passageNo
    source=false
    if (!keep) updateLeft()
    history.replaceState(null,'','#paper/'+id+'/'+n)
    draw(true)
  }
  function grade(k,v) {
    const ref=p.keys[k.split(':')[1]]
    state.answers[k]=v
    if (ref && v===ref) delete state.wrong[k]
    else if (ref) state.wrong[k]=true
  }
  function choose(v) {
    if (exam) draft[key()]=v
    else { grade(key(),v);save() }
    hideOld=false;score='';shown=false
    draw()
    if (!exam) right.querySelector('.feedback')?.scrollIntoView({block:'nearest'})
  }
  function submit() {
    const values=exam?draft:state.answers
    const completed=numbers.filter(i=>values[id+':'+i])
    if (!completed.length) {notify('请先选择答案。');return}
    const graded=completed.filter(i=>p.keys[i])
    let correct=0
    for(const i of completed){
      const k=id+':'+i
      grade(k,values[k])
      if (p.keys[i]===values[k]) correct++
    }
    score=(exam?'本次模拟':'本卷')+'已答 '+completed.length+' / '+numbers.length+' 题。'+
      (graded.length?'答对 '+correct+' / '+graded.length+' 题，正确率 '+Math.round(correct/graded.length*100)+'%。':'')+
      (graded.length<completed.length?'另有 '+(completed.length-graded.length)+' 题待自评。':'')+
      (p.year===2021?'网络版答案未经核实。':'')
    exam=false;draft={};shown=false;hideOld=false;sheet=false
    save();draw(true)
  }
  function toggle(group){
    const k=key()
    if (state[group][k]) delete state[group][k]
    else state[group][k]=true
    save();draw()
  }
  function draw(reset=false) {
    header()
    const before=reset?0:right.querySelector('.answerbody')?.scrollTop||0
    const k=key(),q=question(),a=exam?draft[k]:hideOld?undefined:state.answers[k]
    const ref=p.keys[n],loc=pageInfo()
    const feedback=!exam && (shown||a) && ref
    const count=exam?Object.keys(draft).length:answered(p)
    const top=e('div',{class:'panelhead qtop'},
      e('b',{},p.count?'第 '+n+' 题':'学习笔记'),
      p.count?btn('答题卡 '+count+'/'+total(p),()=>{sheet=!sheet;draw(true)},'sheet-switch',{'aria-expanded':String(sheet)}):null,
      btn(state.favs[k]?'★ 已收藏':'☆ 收藏',()=>toggle('favs'),state.favs[k]?'marked':'',{'aria-pressed':String(!!state.favs[k])}))
    const body=e('div',{class:'scroll answerbody'})
    if (score) body.append(sub(score,'score'))
    if (sheet) {
      body.append(sub('选择题号跳转'+(exam?'':' · 绿色已答，红色错题')),e('div',{class:'qnav'},...numbers.map(i=>{
        const ik=id+':'+i
        return btn(i,()=>move(i),((exam?draft[ik]:state.answers[ik])?'done ':'')+(n===i?'current ':'')+(!exam&&state.wrong[ik]?'bad':''))
      })))
    }
    const area=e('textarea',{class:'field',placeholder:'写下翻译、作文或学习笔记…','aria-label':'学习笔记',maxlength:'40000'},state.notes[k]||'')
    area.oninput=()=>{state.notes[k]=area.value;save()}
    if(!p.count) {
      body.append(sub(p.note+'。此资料不含可判分的客观题。'),area,sub('每次输入均会自动保存。'))
      right.replaceChildren(top,body)
      return
    }
    if (!sheet) {
      if (left.goToPage && !source && (loc.page||loc.passagePage)) {
        body.append(e('div',{class:'jump actions'},loc.passagePage?btn('原文页',()=>left.goToPage(loc.passagePage)):null,
          loc.page?btn('题目页',()=>left.goToPage(loc.page)):null))
      }
      const text=mode==='text'&&q
      body.append(e('div',{class:'question',lang:text?'en':'zh-CN'},text?q.stem:'请对照原卷第 '+n+' 题作答。'))
      const choices=e('div',{class:'choices'+(text?'':' compact')})
      for(const [i,v] of [...'ABCD'].entries()){
        const style='choice'+(a===v?' selected':'')+(feedback && v===ref?' right':'')+(feedback && a===v && ref!==v?' incorrect':'')
        choices.append(btn([e('b',{},v),text?e('span',{lang:'en'},q.options[i]):null],()=>choose(v),style,{'aria-pressed':String(a===v)}))
      }
      body.append(choices)
      if(feedback) {
        const msg=!a?'参考答案 '+ref:a===ref?'回答正确 · '+ref:'选择了 '+a+'，参考答案为 '+ref
        body.append(e('div',{class:'feedback'+(a&&a!==ref?' error':''),role:'status'},msg+(p.year===2021?'（网络版，仅供参考）':'')))
        const explanation=p.explanations?.[n]?.split(/(?:Passage|Section){2,}/i)[0].trim()
        if(explanation && n!==60 && !/\d{7}|@|http/i.test(explanation)) body.append(e('details',{},e('summary',{},'查看文字解析'),sub(explanation)))
      }else if (!ref&&!exam) body.append(sub((a?'选择已记录。':'')+'本题未附参考答案，请自行核对。',a?'feedback':'muted'))
      body.append(e('div',{class:'actions tools'},
        !exam&&p.answerDoc?btn(source?'返回试题':'原卷解析',()=>{source=!source;updateLeft(true);draw(true)}):null,
        !exam&&ref&&!a?btn('查看答案',()=>{shown=true;draw()}):null,
        !exam?btn(state.wrong[k]?'移出错题本':'标记错题',()=>toggle('wrong')):null,
        a?btn('清除选择',()=>{if(exam)delete draft[k];else{delete state.answers[k];save()}shown=false;score='';draw()}):null))
      const notes=e('details',{},e('summary',{},'主观题与笔记'+(state.notes[k]?' · 已记录':'')),area)
      body.append(notes)
    }
    const footer=e('div',{class:'pager'},
      btn('← 上一题',()=>move(n-1),'',{disabled:n<=p.first}),
      btn('随机题',()=>move(numbers.filter(i=>i!==n)[Math.floor(Math.random()*(numbers.length-1))]),'shuffle'),
      n<p.count?btn('下一题 →',()=>move(n+1),'primary'):btn('提交核对',submit,'primary'))
    right.replaceChildren(top,body,footer)
    body.scrollTop=before
  }
  updateLeft(true,!requested&&!retry)
  draw()
  return ()=>left?.destroy?.()
}
