'use strict';

// A study stores the material behind each leaf, not only the visible caption.
const studies = (() => {
  const branches = [
    ['verse','본문 · 원어','#2475b4','구절 도구'],
    ['library','서재 근거','#098375','서재 검색'],
    ['web','웹 조사','#7057b7','웹 조사'],
    ['agent','연구 질문','#bd6921','연구 에이전트'],
    ['note','연구 메모','#ae4b77',''],
    ['draft','설교 · 교안','#487340','']
  ];
  const demo = [
    ['포도나무와 가지','15장 1–3절에서 포도나무와 농부, 가지는 각각 누구를 가리키는가?'],
    ['μένω · 머무르다','4–7절에서 반복되는 동사의 형태와 문맥을 원문에서 확인한다.'],
    ['앞뒤 문맥 살피기','요한복음 14장 마지막 단락과 15장 9–17절의 연결을 살핀다.'],
    ['주석 두 권 대조','가지치기의 의미를 두 주석이 어떻게 다르게 설명하는지 정리한다.'],
    ['포도원 배경 조사','당시 포도 재배와 가지치기의 배경을 조사하고 출처를 확인한다.'],
    ['학술 자료 찾기','요한복음에서 ‘거하다’가 쓰인 문맥을 다룬 논문을 찾아본다.'],
    ['열매는 무엇인가?','8절과 9–17절을 비교해 열매와 사랑의 관계를 묻는다.'],
    ['거한다는 뜻은?','말씀, 기도, 사랑이 어떤 순서로 연결되는지 살펴본다.'],
    ['관찰 · 반복 표현','반복되는 표현을 표시하고 그 앞뒤의 명령과 약속을 나눈다.'],
    ['적용 · 이번 한 주','하루의 시작에 본문을 다시 묵상할 시간을 정해 본다.'],
    ['설교 중심 문장','우리의 열매는 그리스도와의 연결에서 시작된다.'],
    ['소그룹 나눔','혼자 힘으로 열매를 맺으려 했던 경험이 있다면 함께 나눠 보자.']
  ];
  const example = {id:'demo', title:'요한복음 15:1–8', items:demo.map(([title,text],i)=>({
    kind:branches[Math.floor(i/2)][0],title,text,id:String(i)
  }))};
  let current=example, db, projects=[example], selected=null, zoom=0, focusView;
  const uid=()=>crypto.randomUUID();
  function button(text,fn,cls='btn') {
    const b=el('button',cls,text);
    b.type='button'; b.onclick=fn;
    return b;
  }
  function persist() {
    if(current===example) return;
    const tx=db.transaction('studies','readwrite');
    tx.objectStore('studies').put(current);
    tx.onabort=()=>alert('연구 저장에 실패했습니다. 노트로 저장해 주세요.');
  }
  function menu() {
    $('projects').replaceChildren(...projects.map(p=>new Option((p===example?'[예시] ':'')+p.title,p.id)));
    $('projects').value=current.id;
    localStorage.setItem('study.active',current.id);
  }
  function choose(p) {
    if(current!==p){
      $('chkIncludeLib').checked=false;$('agentShare').checked=false;
      state.lastLibraryQuery='';state.results=[];
      $('resultsList').replaceChildren();$('resultsHead').textContent='';$('searchPlaceholder').hidden=false;
      for(const [name,key] of [['ai','web'],['agent','agent'],['verse','verse']]){
        if(state[name+'Running'])continue;
        $(name+'Output').replaceChildren();$(name+'Placeholder').hidden=false;
        $(name+'Status').textContent='새 주제나 구절을 입력하세요.';
        const panel=$('panel-'+key);
        for(const b of panel.querySelectorAll('.ai-btns button'))b.hidden=true;
      }
      resetAgentSteps();
    }
    current=p; selected=null; zoom=0;
    menu();row=word=0;
    const q=p===example&&!inLab()?'':p.title;
    for(const id of ['cmdInput',...Object.values(PANEL_INPUTS)]) $(id).value=q;
    overview();
    draw();renderLab();
  }
  function start(title, reuse=false) {
    title=title.trim();
    if(!title)return;
    const prev=projects.find(p=>p!==example && p.title===title);
    if(prev){if(prev!==current)choose(prev);if(!reuse)flash('같은 주제의 기존 연구를 열었습니다.');return;}
    const project={title,id:uid(),items:[]};
    projects.unshift(project);choose(project);persist();
  }
  function target(q) {
    if(current===example)start(q||'새 연구',true);
    return current;
  }
  function add(project,kind,title,text,hit) {
    if(!project || !projects.includes(project) || !text.trim())return;
    const entries=project.items;
    const existing=entries.find(item=>item.kind===kind && item.title===title && item.text===text && item.hit?.bookId===hit?.bookId);
    if(!existing)entries.unshift({kind,title,text,hit,id:uid()});
    else entries.unshift(...entries.splice(entries.indexOf(existing),1));
    if(project===current){persist();draw();if(inLab())labActivity();if($('detailBody').querySelector('.eyebrow'))overview();}
    else {
      const tx=db.transaction('studies','readwrite');
      tx.objectStore('studies').put(project);
      tx.onabort=()=>alert('연구 저장 실패');
    }
  }
  function overview() {
    const body=$('detailBody'); body.replaceChildren();
    const info=el('div','study-info');
    body.append(info);
    const sample=current===example;
    info.append(el('div','eyebrow',sample?'예시 연구  /  사용 방법':'현재 연구'),el('h2','',current.title));
    if(sample) {
      info.append(el('p','','포도나무 비유로 구성한 예시입니다. 지도에서 항목을 누르면 이곳에서 내용을 읽고, 새 연구를 시작하면 내 자료가 연결됩니다.'),
        button('＋ 새 연구 시작',newStudy,'btn primary'));
    } else {
      info.append(button('주제 수정',()=>editText('연구 주제 수정',current.title,'',title=>{
        if(projects.some(p=>p!==example && p!==current && p.title===title))return flash('이미 사용 중인 연구 주제입니다.');
        current.title=title;menu();persist();choose(current);
      },true)));
    }
    info.append(el('h3','','연구 내용'));
    for(const [key,label,color] of branches) {
      const count=current.items.filter(i=>i.kind===key).length;
      const b=button(label,()=>inspect(key),'study-row');
      b.style.setProperty('--tone',color);
      b.append(el('span','',count+'건　›'));info.append(b);
    }
    if(!sample){
      info.append(button('＋ 메모 추가',()=>addManual('note'),'btn primary'));
      info.append(button('연구 삭제',()=>{
        if(!confirm('이 연구 지도와 지도에 저장된 메모를 삭제할까요? 서재 원본과 별도로 저장한 노트는 유지됩니다.'))return;
        const id=current.id;
        const tx=db.transaction('studies','readwrite');
        tx.objectStore('studies').delete(id);
        tx.oncomplete=()=>{projects=projects.filter(p=>p.id!==id);choose(projects[0]);};
        tx.onabort=()=>alert('삭제하지 못했습니다.');
      },'layout-btn'));
    }
  }
  function editText(label,title,text,save,titleOnly=false) {
    const dialog=el('dialog','study-dialog');
    const form=el('form'), input=el('input'), area=el('textarea'), actions=el('div','dbtns');
    input.placeholder='연구할 구절이나 주제'; input.value=title; input.maxLength=160;
    input.required=true;area.value=text;area.placeholder='내용을 작성하세요';area.required=!titleOnly;
    const ok=el('button','btn primary','저장');ok.type='submit';
    actions.append(button('취소',()=>dialog.close()),ok);
    form.append(el('h2','',label),input);
    if(!titleOnly)form.append(area);
    form.append(actions);dialog.append(form);document.body.append(dialog);
    dialog.onclose=()=>dialog.remove();
    form.onsubmit=e=>{
      e.preventDefault();
      if(!input.value.trim()||(!titleOnly&&!area.value.trim()))return;
      dialog.close();save(input.value.trim(),area.value.trim());
    };
    dialog.showModal();input.select();
  }
  function newStudy(){
    editText('새 연구 시작','','',title=>{start(title);if(!inLab())view('map');runCommand(title);},true);
  }
  function addManual(kind) {
    const label=branches.find(b=>b[0]===kind)[1];
    editText(label+' 추가','','',(title,text)=>{
      add(current,kind,title,text);inspect(kind,current.items[0]);
    });
  }
  function showDetail(){
    if(!state.panels.map)view('map');
    openPanel('detail');
  }
  function inspect(kind,item) {
    showDetail();selected=item?.id||kind;draw();
    const [key,label,color,tool]=branches.find(b=>b[0]===kind);
    const list=current.items.filter(i=>i.kind===key);
    const body=$('detailBody'),wrap=el('div','study-info');
    body.replaceChildren(wrap);body.scrollTop=0;
    wrap.style.setProperty('--tone',color);
    wrap.append(button('‹  연구 전체',()=>{selected=null;overview();draw();},'layout-btn'),
      el('h2','',label+' · '+list.length));
    if(current===example)wrap.append(el('p','','사용 방법을 보여 주는 예시입니다.'),button('새 연구 시작',newStudy,'btn primary'));
    else {
      const actions=el('div','dbtns');
      if(tool)actions.append(button(tool+' 열기',()=>openPanel(key,true),'btn primary'));
      actions.append(button('＋ 직접 작성',()=>addManual(kind)));
      wrap.append(actions);
    }
    if(item) {
      if(item.text.includes('\n'))wrap.append(button('내용을 마인드맵으로 보기',()=>{
        const dialog=el('dialog','study-dialog tree-dialog');
        const body=el('div','tree-scroll');
        body.innerHTML=window.mindmap.renderMindmapHTML(window.mindmap.buildTree(item.text,item.title));
        body.onclick=onOutputClick;
        dialog.append(button('닫기',()=>dialog.close()),body);
        dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();
      }));
      wrap.append(el('h3','',item.title));
      const content=el('div','md rendered study-text');
      content.innerHTML=window.md.renderMarkdown(item.text);
      content.onclick=onOutputClick;wrap.append(content);
      const actions=el('div','dbtns');
      if(item.hit)actions.append(button('옆에서 읽기',()=>showBookPage(item.hit.bookId,item.hit.page)));
      if(item.hit)actions.append(button('PDF '+item.hit.page+'쪽 열기',()=>openHit(item.hit),'btn primary'));
      if(current!==example){
        if(!item.hit)actions.append(button('편집',()=>editText('내용 편집',item.title,item.text,(title,text)=>{
          Object.assign(item,{title,text});persist();inspect(kind,item);
        })));
        actions.append(button('지도에서 제거',()=>{
          if(confirm('이 항목을 지도에서 제거할까요? 원본 파일은 유지됩니다.')){
            current.items.splice(current.items.indexOf(item),1);persist();inspect(kind);
          }
        }));
      }
      wrap.append(actions);
    }
    for(const leaf of list.filter(l=>l!==item))wrap.append(button(leaf.title,()=>inspect(kind,leaf),'study-row'));
    if(!list.length)wrap.append(el('p','','도구에서 작업하거나 직접 작성하면 이 가지에 내용이 쌓입니다.'));
  }
  function draw(){
    const scene=$('mapScene'); scene.replaceChildren();
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 1000 600');scene.append(svg);
    function link(x,y,X,Y,color,width){
      const line=document.createElementNS(ns,'path');
      const m=(x+X)/2;
      line.setAttribute('d','M'+x+' '+y+' C'+m+' '+y+' '+m+' '+Y+' '+X+' '+Y);
      line.setAttribute('stroke',color);line.setAttribute('stroke-width',width);
      svg.append(line);
    }
    function node(cls,x,y,label,color,fn,chosen){
      const b=button(label,fn,'map-node '+cls+(chosen?' chosen':''));
      b.title=label;b.style.left=x+'px';b.style.top=y+'px';
      b.style.setProperty('--tone',color);scene.append(b);return b;
    }
    branches.forEach(([key,label,color],idx)=>{
      const sign=idx<3?-1:1, y=105+(idx%3)*195, x=500+sign*203;
      const items=current.items.filter(i=>i.kind===key);
      link(500+sign*56,300,x,y,color,4);
      const visible=items.slice(0,3);
      if(!items.length)visible.push(null);
      if(items.length>3)visible.push(null);
      visible.forEach((it,j)=>{
        const ly=y+(j-(visible.length-1)/2)*45;
        link(x+sign*50,y,500+sign*332,ly,color,2);
        const label=it?(it.hit?it.hit.page+'쪽 · '+it.hit.title:it.title):items.length?'외 '+(items.length-3)+'건 더 보기':'＋ 내용 추가';
        node('leaf'+(it?'':' empty'),500+sign*396,ly,label,color,()=>inspect(key,it),!!it&&selected===it.id);
      });
      const b=node('branch',x,y,label,color,()=>inspect(key),selected===key);
      b.append(el('span','',String(items.length)));
    });
    const root=node('topic',500,300,'','#193f68',()=>{selected=null;showDetail();overview();draw();});
    root.title=current.title;
    root.append(el('small','',current===example?'예시 연구':'연구 주제'),el('strong','',current.title));
    $('mapCount').textContent=(current===example?'예시 · ':'')+current.items.length+'개 항목';
    fit();
  }
  function fit(){
    const vp=$('mapViewport');
    if(!vp.clientWidth)return;
    const scale=zoom||Math.min(vp.clientWidth/1000,vp.clientHeight/600,1.55);
    $('mapScene').style.transform='scale('+scale+')';
    $('mapPaper').style.width=(1000*scale)+'px';$('mapPaper').style.height=(600*scale)+'px';
    $('zoomFit').textContent=zoom?Math.round(scale*100)+'%':'맞춤';
    return scale;
  }
  function magnify(step){
    const vp=$('mapViewport'),s=fit();
    const x=(vp.scrollLeft+vp.clientWidth/2)/Math.max(vp.clientWidth,1000*s);
    const y=(vp.scrollTop+vp.clientHeight/2)/Math.max(vp.clientHeight,600*s);
    zoom=step?Math.max(.45,Math.min(2.5,s+step)):0;
    fit();vp.scrollLeft=x*vp.scrollWidth-vp.clientWidth/2;vp.scrollTop=y*vp.scrollHeight-vp.clientHeight/2;
  }
  // Parallel texts are entered by the reader. The example consists of study paraphrases.
  const sampleText={
    a:'1 나는 참포도나무이고 아버지는 농부이시다.\n2 열매를 맺는 가지를 돌보아 더 많은 열매를 맺게 하신다.\n3 내가 전한 말씀을 통해 너희는 이미 깨끗해졌다.\n4 내 안에 머물러라. 가지도 나무에 붙어 있어야 열매를 맺는다.\n5 나는 포도나무이고 너희는 가지다.\n6 내 안에 머물지 않는 사람은 마른 가지와 같다.\n7 내 말이 너희 안에 머물면 원하는 것을 구하라.\n8 너희가 많은 열매를 맺으면 아버지의 영광이 드러난다.',
    b:'1 포도나무의 비유에서 아버지는 나무를 가꾸는 분이다.\n2 농부는 열매를 위해 가지를 다듬는다.\n3 제자들은 들은 말씀으로 깨끗하게 되었다.\n4 가지가 열매를 맺으려면 줄기와 이어져 있어야 한다.\n5 가지인 제자들은 포도나무인 예수님께 연결된다.\n6 나무에서 떨어진 가지는 시들어 버린다.\n7 말씀 안에 사는 삶은 기도로 이어진다.\n8 풍성한 열매로 아버지께 영광을 돌린다.',
    words:'ἄμπελος 포도나무\nγεωργός 농부\nκλῆμα 가지\nκαρπός 열매\nμένω 머무르다\nλόγος 말씀\nκαθαρός 깨끗한\nφέρω 맺다\nμαθητής 제자\nπατήρ 아버지'
  };
  const inLab=()=>$('workspace').classList.contains('lab');
  let row=0,word=0;
  function labForm(words) {
    const dialog=el('dialog','study-dialog'),form=el('form'),actions=el('div','dbtns');
    const keys=words?['words']:['a','b'];
    const fields={};
    form.append(el('h2','',words?'원어와 풀이 입력':'두 본문을 줄별로 대조'));
    form.append(el('p','',words?'한 줄에 단어와 뜻을 공백으로 구분해 입력하세요.':'같은 절이 같은 줄에 오도록 입력하세요. 빈 줄은 그대로 유지됩니다.'));
    for(const k of keys){
      const field=el('textarea');field.dir='auto';field.value=current.desk?.[k]||'';
      field.placeholder=words?'μένω 머무르다':'본문 '+k.toUpperCase()+' · 한 줄에 한 절씩';
      field.style.height=words?'290px':'140px';fields[k]=field;form.append(field);
    }
    const submit=el('button','btn primary','적용');submit.type='submit';
    actions.append(button('취소',()=>dialog.close()),submit);
    form.append(actions);dialog.append(form);document.body.append(dialog);
    dialog.onclose=()=>dialog.remove();
    form.onsubmit=e=>{
      e.preventDefault();const desk=current.desk||{};
      for(const k of keys)desk[k]=fields[k].value;
      current.desk=desk;row=word=0;persist();renderLab();dialog.close();
    };
    dialog.showModal();
  }
  function labActivity(){
    $('labTotal').textContent='연구 지도 · '+current.items.length+'개 항목';
    const list=$('journalList');list.replaceChildren();
    for(const item of current.items){
      const b=button(item.title,()=>inspect(item.kind,item),'study-row');
      b.style.setProperty('--tone',branches.find(br=>br[0]===item.kind)[2]);list.append(b);
    }
  }
  function renderLab(){
    if(!inLab())return;
    const sample=current===example;
    if(sample)for(const id of Object.values(PANEL_INPUTS))$(id).value=current.title;
    const desk=sample?sampleText:current.desk||{};
    const left=$('labRows'),words=$('wordList'),info=$('wordInfo');
    left.replaceChildren();words.replaceChildren();info.replaceChildren();
    $('labRef').textContent=current.title+(sample?' · 예시 의역 A / B':' · 내 본문 A / B');
    $('wordRef').textContent=sample?'예시 어휘 · 직접 입력 형식':'내 원어 목록';
    $('jot').value=desk.draft||'';
    $('jot').readOnly=sample;
    $('jot').placeholder=sample?'새 연구를 시작하면 이곳에 내 메모를 쓸 수 있습니다.':'본문 관찰, 해석과 적용을 기록하세요.';
    $('pinJot').textContent=sample?'＋ 새 연구 시작':'메모 담기';
    $('pinJot').onclick=sample?newStudy:()=>{
      const text=$('jot').value.trim();
      if(!text){$('jot').focus();return;}
      current.desk={...current.desk,draft:''};$('jot').value='';
      add(current,'note',text.split('\n')[0].slice(0,60),text);
    };
    $('labTexts').onclick=sample?newStudy:()=>labForm(false);
    $('editWords').onclick=sample?newStudy:()=>labForm(true);
    $('labTexts').textContent=sample?'새 연구':'본문 입력';
    $('editWords').textContent=sample?'새 연구':'원어 입력';
    const a=(desk.a||'').split('\n'),b=(desk.b||'').split('\n');
    const hasText=!!(desk.a||desk.b);
    $('pinRow').hidden=sample||!hasText;
    if(!hasText)left.append(button('＋ 비교할 본문 입력',()=>labForm(false),'lab-start'));
    else {
      const selectLine=i=>{
        row=i;
        [...left.children].forEach((e,j)=>e.classList.toggle('selected',i===j));
        $('pinRow').onclick=()=>{
          const text='A　'+(a[i]||'')+'\n\nB　'+(b[i]||'');
          add(current,'verse','본문 비교 · '+((a[i]||b[i]||'').slice(0,22)),text);flash('본문을 지도에 담았습니다.');
        };
      };
      for(let i=0;i<Math.max(a.length,b.length);i++){
        const btn=button('',()=>selectLine(i),'parallel-row');
        btn.append(el('span','',a[i]||'—'),el('span','',b[i]||'—'));left.append(btn);
      }
      selectLine(Math.min(row,left.children.length-1));
    }
    const entries=(desk.words||'').split('\n').map(line=>line.trim()).filter(Boolean);
    if(!entries.length)info.append(button('＋ 원어와 뜻 입력',()=>labForm(true),'lab-start'));
    entries.forEach((line,i)=>{
      const [term,...gloss]=line.split(/\s+/);
      const btn=button('',()=>{
        word=i;
        [...words.children].forEach((b,j)=>b.classList.toggle('selected',i===j));
        info.replaceChildren(el('div','lab-sub','선택한 단어'),el('strong','',term),el('p','',gloss.join(' ')));
        if(!sample)info.append(button('서재에서 찾기',()=>{$('libInput').value=term;runLibrarySearch(term);}));
        if(!sample)info.append(button('지도에 담기',()=>{add(current,'verse',term,line);flash('원어를 지도에 담았습니다.');}));
      },'word-btn');
      btn.append(el('strong','',term),el('span','',gloss.join(' ')));words.append(btn);
    });
    if(entries.length)words.children[Math.min(word,entries.length-1)].click();
    labActivity();
  }
  function switchTool(key){
    if(!inLab()||!['verse','web','agent'].includes(key))return;
    for(const k of ['verse','web','agent'])state.panels[k]=k===key;
    applyPanels();
  }
  const templates={lab:['library','verse','detail'],map:['map','detail'],study:['library','verse','detail'],compare:['library','web','detail'],sermon:['map','agent']};
  function snapshot(){
    return {lab:inLab(),panels:{...state.panels},shelf:!document.querySelector('.sidebar').hidden,
      widths:PANEL_KEYS.map(k=>$('panel-'+k).style.flex)};
  }
  function restore(layout){
    $('workspace').classList.toggle('lab',!!layout.lab);
    state.panels={...layout.panels};
    document.querySelector('.sidebar').hidden=!layout.shelf;
    PANEL_KEYS.forEach((k,i)=>$('panel-'+k).style.flex=layout.widths?.[i]||'');
    applyPanels();
    if(inLab())renderLab();
  }
  function view(name){
    focusView=null;
    const keys=templates[name];
    restore({lab:name==='lab',panels:Object.fromEntries(keys.map(k=>[k,true])),shelf:name!=='lab'&&!keys.includes('map') && innerWidth>=1280});
    if(name==='lab' && current===example) {
      for(const id of Object.values(PANEL_INPUTS))$(id).value=current.title;
    }
    if(name==='map'){overview();selected=null;draw();}
  }
  function sync(){
    for(const b of document.querySelectorAll('[data-tool]'))b.classList.toggle('on',!!state.panels[b.dataset.tool]);
    const visible=PANEL_KEYS.filter(k=>state.panels[k]);
    document.querySelectorAll('[data-view]').forEach(b=>{
      const keys=templates[b.dataset.view];
      b.classList.toggle('on',inLab()?b.dataset.view==='lab':b.dataset.view!=='lab'&&keys.length===visible.length&&keys.every(k=>visible.includes(k)));
    });
    $('mapFocus').textContent=visible.length===1?'분할 보기':'넓게 보기';
    $('toggleShelf').classList.toggle('on',!document.querySelector('.sidebar').hidden);
    localStorage.setItem('study.layout',JSON.stringify(snapshot()));
  }
  function exportStudy(){
    const content=branches.map(([key,label])=>{
      const items=current.items.filter(i=>i.kind===key);
      return items.length?'## '+label+'\n\n'+items.map(i=>'### '+i.title+'\n\n'+i.text).join('\n\n'):'';
    }).filter(Boolean).join('\n\n');
    if(!content)return flash('먼저 연구 내용을 추가하세요.');
    window.api.saveNote((current===example?'[예시] ':'')+current.title,content).then(()=>{
      flash('연구 전체를 노트에 저장했습니다.');if(currentTab==='notes')refreshNotes();
    });
  }
  async function init(){
    db=await new Promise((resolve,reject)=>{
      const req=indexedDB.open('caleb-studies',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('studies',{keyPath:'id'});
      req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    });
    const stored=await new Promise((resolve,reject)=>{
      const req=db.transaction('studies').objectStore('studies').getAll();
      req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    });
    projects=[...stored,example];
    choose(projects.find(p=>p.id===localStorage.getItem('study.active'))||example);
    $('projects').onchange=()=>{choose(projects.find(p=>p.id===$('projects').value));if(!inLab())view('map');};
    $('newStudy').onclick=newStudy;
    $('journalMap').onclick=()=>view('map');
    $('jot').oninput=()=>{
      if(current===example)return;
      current.desk={...current.desk,draft:$('jot').value}; persist();
    };
    document.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>switchTool(b.dataset.tool));
    $('mapSave').onclick=exportStudy;
    $('toggleShelf').onclick=()=>{const s=document.querySelector('.sidebar');s.hidden=!s.hidden;sync();};
    document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>view(b.dataset.view));
    $('saveView').onclick=()=>{localStorage.setItem('study.custom',JSON.stringify(snapshot()));flash('내 배치에 저장했습니다.');};
    $('loadView').onclick=()=>{
      const saved=localStorage.getItem('study.custom');
      if(saved)restore(JSON.parse(saved));else flash('배치 저장을 먼저 눌러주세요.');
    };
    $('mapFocus').onclick=()=>{
      if(PANEL_KEYS.filter(k=>state.panels[k]).length===1) {
        if(focusView)restore(focusView);else view('map');
        focusView=null;
      }else{focusView=snapshot();restore({panels:{map:true},shelf:false});}
    };
    $('zoomIn').onclick=()=>magnify(.15);$('zoomOut').onclick=()=>magnify(-.15);$('zoomFit').onclick=()=>magnify(0);
    const vp=$('mapViewport');
    new ResizeObserver(fit).observe(vp);
    vp.onpointerdown=e=>{
      if(e.target.closest('button'))return;
      vp.setPointerCapture(e.pointerId);
      const x=e.clientX+vp.scrollLeft,y=e.clientY+vp.scrollTop;
      vp.onpointermove=m=>vp.scrollTo(x-m.clientX,y-m.clientY);
      vp.onlostpointercapture=()=>vp.onpointermove=null;
    };
    const last=localStorage.getItem('study.layout');
    if(last)restore(JSON.parse(last));else view('map');
  }
  return {init,start,target,add,sync,overview,view,inLab,switchTool};
})();
