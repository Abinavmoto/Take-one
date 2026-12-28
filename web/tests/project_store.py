"""Check single-autosave migration, bounded versions and relinking in Chromium.
Run from the repository root with CHROMIUM=/path/to/chromium.
"""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
import os
from playwright.sync_api import sync_playwright


class Local(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), Local) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                 args=['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'])
    page = browser.new_page()
    page.set_default_timeout(90000)
    page.goto(f'http://127.0.0.1:{server.server_port}/docs/studio/workbench.css')
    print(page.evaluate("""async()=>{
      const {project,make}=await import('./edit.js')
      const {catalog,readProject,writeProject}=await import('./projects.js')
      const {media,offline,relinkLocal,save,restore}=await import('./media.js')
      const file=new Blob(['v 0 1 1\\nv 1 0 1\\nv 0 0 0\\nf 1 2 3\\n'])
      const mesh={id:'sample',kind:'model',hint:0,blob:file,name:'old.obj'}
      const p=project(false)
      p.tracks[2].clips=[make('model','Original',3,4,{src:mesh.id})]
      const check=(v,msg)=>{if(!v)throw Error(msg)}
      await new Promise((resolve,reject)=>{
        const r=indexedDB.open('takeone-v1',1)
        r.onupgradeneeded=()=>r.result.createObjectStore('local')
        r.onsuccess=()=>{
          const db=r.result,tx=db.transaction('local','readwrite')
          tx.objectStore('local').put({p,files:[mesh]},'edit')
          tx.oncomplete=()=>{db.close();resolve()}
          tx.onabort=()=>reject(tx.error)
        }
      })
      const prev=await restore()
      check(media.get('sample').mesh&&prev.tracks[2].clips[0].start===3,'Old session lost')
      const pinned=await save(prev,{label:'Initial'})
      for(let i=0;i<23;i++){
        prev.name='Autosave '+i
        await save(prev)
      }
      await save(prev)
      const [head]=await catalog()
      check(head.n===24&&head.versions.length===21,'Autosave retention error')
      const first=await readProject(head.id,pinned.head)
      check(first.p.name===p.name&&first.files[0].blob.size===file.size,'Missing pinned version')
      // Force an offline link using the real content digest of a tiny file.
      // Exercise the same missing-file path without allocating 512 MiB.
      const link={...first.links[0],linked:true}
      prev.name='Linked'
      await writeProject(prev,[link])
      const linked=await restore()
      check(!media.size&&offline.has('sample'),'Missing link not retained')
      await save(linked)
      let rejected=false
      try{await relinkLocal('sample',new Blob(['different']))}catch{rejected=true}
      check(rejected&&offline.has('sample'),'Wrong file accepted')
      await relinkLocal('sample',file)
      check(!offline.size&&media.get('sample').mesh,'Correct file rejected')
      await save(linked)
      await restore()
      check(media.size===1&&!offline.size,'Relink not durable')
      return 'PASS legacy edit, 20 automatic versions, named version, deduplication and verified relink'
    }"""))
    browser.close()
    server.shutdown()
