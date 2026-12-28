import {frameText} from './edit.js'
import {reviewLines,preview,request} from './review-host.js'

const markup=`
  <header><div><small>INTERVIEWS &nbsp; / &nbsp; OPTIONAL</small><h2 id="rvTitle">Review with an online model</h2></div>
  <button id="rvClose" class="outline">Keep local</button></header>
  <div id="rvStage">
    <section id="rvSetup">
      <p>Choose the lines to share. Edit a copy here to mask names or numbers. The original transcript stays unchanged.</p>
      <div id="rvGroups"></div>
      <div class="rvConfig">
        <label class="rvWide">What should the model look for?<textarea rows="2" maxlength="750" id="rvBrief">Find a self-contained answer. Keep the reasoning, limitations and trade-offs.</textarea></label>
        <label>Transcript language<select id="rvLang"><option value="1">English</option><option value="2">Tamil</option><option value="3">Other or mixed</option></select></label>
        <label>Provider or organization<input id="rvRecipient" placeholder="Who receives this text?" maxlength="96"></label>
        <label class="rvWide">Trusted relay URL<input id="rvUrl" type="url" spellcheck="false" placeholder="https://your-relay.example/v1/chat/completions" maxlength="400"></label>
        <label>Model ID<input id="rvModel" spellcheck="false" autocapitalize="none" maxlength="128" placeholder="Model configured on relay"></label>
        <label>Temporary relay token · optional<input id="rvGrant" type="password" autocomplete="off" maxlength="2048" placeholder="Never enter a provider API key"></label>
        <label class="rvWide">Cost and retention terms · optional<input id="rvTerms" maxlength="250" placeholder="Unknown unless confirmed with your provider and relay"></label>
      </div>
      <p>Use a trusted chat-completions relay that holds the provider key. Relay and provider may log or retain the selected text. Credentials stay out of the project.</p>
    </section>
    <section id="rvInspect" hidden>
      <h3>Check what leaves this device</h3>
      <div id="rvDestination"></div><p id="rvTermsText"></p>
      <div id="rvSummary"></div>
      <p>Studio also sends the ranking instructions, line IDs and durations. Video, audio, source paths and project details stay here.</p>
      <details><summary>Read the exact request body</summary><pre id="rvBody" tabindex="0"></pre></details>
      <label class="rvCheck"><input type="checkbox" id="rvConsent">I approve sharing this exact text once with the recipients above. I understand the cost and retention terms may be unknown.</label>
    </section>
    <section id="rvResults" hidden>
      <h3>Review proposed ranges</h3>
      <p>Play both versions. The clips and captions below use your original local text. Using a range changes the In and Out selection only.</p>
      <video id="rvPlayer" playsinline controls preload="none"></video>
      <div id="rvPicks"></div>
    </section>
    <details id="rvHistory"><summary>Local send history</summary>
      <p>Last 20 requests in this browser. Receipts omit text, credentials and file names.</p>
      <div id="rvLog"></div><button class="outline" id="rvClear">Clear receipts</button>
    </details>
  </div>
  <footer><span id="rvStatus" role="status">Nothing sent.</span>
    <button id="rvBack" hidden>Change request</button>
    <button class="primary" id="rvPreview">Preview request</button>
    <button class="primary" id="rvSend" disabled hidden>Approve &amp; send once</button>
  </footer>`
const labels=['','Motivational','Engineering','General']
const reasons=['','Lesson','Challenge','Decision','Evidence','Trade-off','Clarity']
const risks=['No flag','Check the question','Keep the qualification','Verify the words','Check surrounding context']
const span=(a,b)=>frameText(a)+' – '+frameText(b)
const historyKey='take-one-review-receipts-v1'
const note=(parent,tag,text)=>{const el=document.createElement(tag);el.textContent=text;parent.append(el);return el}
function receipts(){
  try{const rows=JSON.parse(localStorage.getItem(historyKey));return Array.isArray(rows)?rows:[]}catch{return []}
}

// DOM and device bindings only. No approval, draft or response is kept in a
// URL, browser storage or a project. Closing the sheet releases the ticket.
export async function reviewPanel({modal,cues,ranges,video,revision,choose,language}){
  const [rows,initial]=await Promise.all([reviewLines(cues,ranges),revision()])
  if(!modal.open)return
  const sheet=document.createElement('dialog')
  sheet.id='reviewDialog';sheet.setAttribute('aria-labelledby','rvTitle')
  sheet.spellcheck=false;sheet.translate=false
  sheet.innerHTML=markup
  document.body.append(sheet)
  const $=id=>sheet.querySelector('#rv'+id)
  const status=text=>{$('Status').textContent=text}
  const player=$('Player'),fields=[],copies=new Map()
  let life,ticket,receipt,stage,until,header
  const log=()=>{
    $('Log').replaceChildren()
    for(const r of receipts())note($('Log'),'p',new Date(r.when).toLocaleString()+' · '+r.origin+' · '+r.model+' · '+r.outcome+' · '+r.id.slice(0,12))
    $('Clear').disabled=!$('Log').childElementCount
    if($('Clear').disabled)note($('Log'),'p','No requests recorded.')
  }
  const mark=outcome=>{
    if(!receipt)return
    receipt.outcome=outcome
    try{
      localStorage.setItem(historyKey,JSON.stringify([receipt,...receipts().filter(r=>r.id!==receipt.id)].slice(0,20)))
      log()
    }catch{$('Log').textContent='Browser storage unavailable.'}
  }
  function dispose(){
    if(receipt?.outcome==='Dispatched')mark('Cancelled after dispatch')
    life?.abort()
    ticket=receipt=null
    player.pause();player.removeAttribute('src');player.load()
    $('Body').textContent='';$('Summary').replaceChildren();$('Picks').replaceChildren()
    $('Grant').value=''
  }
  const close=()=>{
    dispose()
    modal.removeEventListener('close',close)
    window.removeEventListener('pagehide',close)
    sheet.close();sheet.remove()
  }
  function show(next){
    stage=next
    $('Setup').hidden=next!=='edit'
    $('Inspect').hidden=!['preview','sending'].includes(next)
    $('Results').hidden=next!=='results'
    $('Preview').hidden=next!=='edit'
    $('Back').hidden=['edit','sending'].includes(next)
    $('Back').textContent=next==='preview'?'Change request':'New request'
    $('Close').textContent=next==='sending'?'Cancel waiting':next==='results'?'Reject suggestions':'Keep local'
    $('Send').hidden=next!=='preview'
    $('Consent').checked=false;$('Consent').disabled=next!=='preview'
    $('Send').disabled=true
    $('Stage').scrollTop=0
  }
  for(const row of rows){
    if(header?.id!==row.id){
      const field=document.createElement('fieldset')
      $('Groups').append(field)
      const original=ranges[row.id-1]
      note(field,'legend',(row.id===1?'Current cut':'Kept cut')+' · '+span(...original))
      header={id:row.id,field}
    }
    const label=document.createElement('div')
    label.className='rvLine'
    const input=document.createElement('input')
    input.type='checkbox';input.dataset.line=row.line
    const text=document.createElement('textarea')
    text.spellcheck=false;text.rows=2;text.value=row.text
    const peers=copies.get(row.line)??[]
    peers.push(text);copies.set(row.line,peers)
    text.oninput=()=>{for(const peer of peers)if(peer!==text)peer.value=text.value}
    const name='C'+row.id+' / L'+row.line
    input.setAttribute('aria-label','Include '+name);text.setAttribute('aria-label','Redact '+name)
    const check=note(label,'label','')
    check.append(input,document.createTextNode(name))
    note(check,'small',['','Before','After'][row.edge])
    label.append(text);header.field.append(label)
    fields.push({row,input,text})
  }
  $('Clear').onclick=()=>{try{localStorage.removeItem(historyKey);log()}catch{status('Could not clear receipts.')}}
  $('Lang').value=language
  $('Brief').spellcheck=false
  $('Consent').onchange=()=>{$('Send').disabled=!$('Consent').checked||stage!=='preview'}
  $('Back').onclick=()=>{dispose();show('edit');status('Preview again before sending.')}
  sheet.oncancel=e=>{e.preventDefault();close()}
  $('Close').onclick=close
  modal.addEventListener('close',close,{once:true})
  window.addEventListener('pagehide',close,{once:true})
  $('Preview').onclick=async()=>{
    if(stage!=='edit'||$('Preview').disabled)return
    $('Preview').disabled=true
    $('Setup').inert=true
    const owner=life=new AbortController()
    try{
      const chosen=fields.filter(x=>x.input.checked).map(({row,text})=>({...row,text:text.value}))
      if(!chosen.length)throw Error('Check the lines to include first.')
      const recipient=$('Recipient').value.trim(),model=$('Model').value.trim(),terms=$('Terms').value.trim()
      if(!recipient||!model||!$('Url').value)throw Error('Enter the provider, trusted relay URL and model ID.')
      let endpoint
      try{endpoint=new URL($('Url').value)}catch{throw Error('Check the relay address.')}
      const input={rows:chosen,url:endpoint.href,model,prompt:$('Brief').value,language:+$('Lang').value,
        total:cues.length,recipient,terms,grant:$('Grant').value}
      // Bind the live form as well as the immutable payload. A browser
      // auto-fill or an edited field cannot reuse a previously shown ticket.
      const live=async()=>[initial,await revision(),
        [...$('Setup').querySelectorAll('input,textarea,select')].map(el=>[el.value,el.checked])]
      const prepared=await preview(input,live,owner.signal)
      owner.signal.throwIfAborted()
      ticket=prepared
      $('Destination').textContent=recipient+' · '+model+' · '+$('Lang').selectedOptions[0].textContent+
        '\nPOST '+input.url+'\n'+chosen.length+' lines · '+prepared.size+' bytes · '+(input.grant?'Temporary authorization header':'No credentials')
      $('TermsText').textContent='Cost and retention · '+(terms||'Unknown. Both services may keep the text or incur charges.')
      $('Body').textContent=prepared.body
      const approved=JSON.parse(JSON.parse(prepared.body).messages[1].content)
      const summary=$('Summary')
      summary.replaceChildren()
      note(summary,'small','Your brief')
      note(summary,'p',approved.prompt)
      for(const group of approved.candidates){
        note(summary,'small','Excerpt '+group.id)
        for(const cue of group.lines){
          const line=note(summary,'div','')
          note(line,'code','L'+cue.id)
          note(line,'span',cue.text)
        }
      }
      show('preview');status('Nothing sent. Approval expires in 5 minutes.')
    }catch(e){if(!owner.signal.aborted)status(e.message)}
    finally{$('Setup').inert=false;$('Preview').disabled=false}
  }
  player.ontimeupdate=()=>{if(player.currentTime>=until)player.pause()}
  function play(label,parent,first,last){
    const b=note(parent,'button',label)
    b.className='outline'
    b.onclick=()=>{
      if(!player.src)player.src=video
      player.currentTime=first/30;until=last/30
      player.play().catch(()=>status('Relink the source to play the clip.'))
    }
  }
  $('Send').onclick=async event=>{
    if(!event.isTrusted||stage!=='preview'||!$('Consent').checked||!ticket)return
    const owner=life
    show('sending');status('Checking approval…')
    const timer=setTimeout(()=>owner.abort(),45000)
    try{
      const picks=await ticket.send((url,body,grant)=>{
        owner.signal.throwIfAborted()
        status('Request sent. Cancelling cannot recall the text.')
        receipt={when:Date.now(),id:ticket.id,model:JSON.parse(body).model,origin:new URL(url).origin}
        mark('Dispatched')
        return request(url,body,grant,owner.signal)
      })
      owner.signal.throwIfAborted()
      mark('Suggestions received')
      for(const [i,pick] of picks.entries()){
        const [a,b,id,first,last,theme,why,risk]=pick
        const line=document.createElement('article')
        const original=ranges[id-1]
        note(line,'h4',(i+1)+' · '+labels[theme]+' · '+reasons[why])
        note(line,'small','Original '+span(...original)+' → Proposed '+span(a,b))
        note(line,'p',cues.slice(first-1,last).map(c=>c.text).join(' '))
        note(line,'strong','Model review · '+risks[risk])
        const bar=note(line,'div','')
        play('Play original',bar,...original);play('Play proposal',bar,a,b)
        const use=note(bar,'button','Use range')
        use.className='primary'
        use.onclick=async e=>{
          if(!e.isTrusted||stage!=='results'||!ticket)return
          stage='applying'
          try{
            const [start,stop]=await ticket.accept(i)
            owner.signal.throwIfAborted()
            choose(start,stop)
            mark('Range chosen locally');close()
          }catch{if(!owner.signal.aborted){show('failed');status('The source or request changed. No edit applied.')}}
        }
        $('Picks').append(line)
      }
      show('results');status('Review only. Your timeline has not changed.')
    }catch{
      if(!sheet.isConnected||life!==owner)return
      mark('No usable reply')
      show('failed')
      status(receipt?'Request dispatched. No usable reply. Local cuts are unchanged.':'Source or approval changed. Nothing sent.')
    }finally{clearTimeout(timer)}
  }
  log();show('edit');sheet.showModal()
}
