import {catalog,identify} from './projects.js'
import {frameText} from './edit.js'

// The browser owns local media permissions. A project version stores its
// exact media references and contains no live readers, UI elements or URLs.
export function projectPanel(api,{flush,open,duplicate,create}){
  const {modal,esc,title,close}=api
  title('Local projects',`<div id="projectHome">
    <div class="projectActions"><button id="newProject" class="outline">New project</button>
    <button id="cloneProject" class="outline">Save a copy</button><span class="push">This browser</span></div>
    <div class="projectGrid">
      <section><h4>Projects</h4><div id="projectList"></div></section>
      <section><h4>Version history</h4>
        <form id="pinForm"><input required aria-label="Version name" maxlength="56" placeholder="Name this version"><button class="primary">Save version</button></form>
        <div id="versions"></div></section>
    </div><p id="homeStatus" role="status"></p>
    <footer><small>20 recent autosaves per project. Named versions stay until site data is cleared. Keep original recordings.</small><button id="closeHome">Done</button></footer>
  </div>`)
  const get=id=>modal.querySelector('#'+id)
  const home=get('projectHome'),status=get('homeStatus')
  const fmt=at=>new Date(at).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
  const details=v=>frameText(v.frames)+' · '+(v.tall?'9:16':'16:9')+' · '+fmt(v.at)
  const run=async fn=>{
    if(home.inert)return
    home.inert=true
    modal.oncancel=e=>e.preventDefault()
    status.textContent='Reading local projects…'
    try{await fn()}
    catch(e){status.textContent=e.message||'Unable to open this project.'}
    finally{home.inert=false;modal.oncancel=null}
  }
  async function list(message=''){
    const rows=await catalog()
    if(!home.isConnected)return
    const current=identify(api.p)
    get('projectList').replaceChildren()
    for(const row of rows){
      const here=current===row.id
      const item=document.createElement('article')
      item.innerHTML='<div><strong>'+esc(row.name)+'</strong><small>'+details(row)+'</small><small>'+row.count+(row.count===1?' file · v':' files · v')+row.n+(row.linked?' · Original required':'')+'</small></div>'
      if(here){
        item.className='current'
        item.insertAdjacentHTML('beforeend','<span>Open</span>')
        const list=get('versions')
        list.replaceChildren()
        for(const v of row.versions){
          const line=document.createElement('article')
          line.innerHTML='<div><strong>v'+v.n+' · '+esc(v.label||v.name)+'</strong><small>'+details(v)+'</small></div>'
          if(v.rev===row.head)line.insertAdjacentHTML('beforeend','<span>Current</span>')
          else{
            const button=document.createElement('button')
            button.textContent='Restore';button.dataset.rev=v.rev
            button.onclick=()=>run(()=>open(row.id,v.rev))
            line.append(button)
          }
          list.append(line)
        }
      }else{
        const button=document.createElement('button')
        button.textContent='Open';button.dataset.project=row.id
        button.onclick=()=>run(()=>open(row.id))
        item.append(button)
      }
      get('projectList').append(item)
    }
    status.textContent=message
  }
  get('pinForm').onsubmit=e=>{
    e.preventDefault()
    const input=e.target.querySelector('input'),label=input.value.trim()
    if(label)run(async()=>{await flush(label);input.value='';await list('Version saved.')})
  }
  get('cloneProject').onclick=()=>run(duplicate)
  get('closeHome').onclick=close
  get('newProject').onclick=()=>run(create)
  run(async()=>{await flush();await list()})
}
