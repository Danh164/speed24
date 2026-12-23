// SPEED 24 LAN host. Run beside index.html, or pass a built dist directory.
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {networkInterfaces} from 'node:os'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {RaceRooms,driverName,grace} from './race-room.mjs'
import {RaceDirectory,validId} from './assets/online-directory.js'

const types={js:'text/javascript',css:'text/css',webp:'image/webp',png:'image/png',
  mp3:'audio/mpeg',bin:'application/octet-stream',car:'application/octet-stream'}
const file=fileURLToPath(import.meta.url)
function addresses(){
  return Object.values(networkInterfaces()).flat().filter(a=>a?.family==='IPv4'&&!a.internal).map(a=>a.address)
}
export function lanDirectory(rooms){
  return new RaceDirectory(driverName,({code,proof,sector,capacity,items},now)=>{
    const room=rooms.rooms.get(code)
    if(!room||room.start||room.expires<=now)return false
    const host=room.players[0]
    return host.key===proof&&host.active&&now-host.seen<=grace&&
      room.setup.items===(items===true)&&room.setup.sector===sector&&room.setup.capacity===capacity&&room.players.length<capacity
  })
}
export function raceServer(root=dirname(file)){
  const rooms=new RaceRooms(),ips=addresses()
  const online=lanDirectory(rooms)
  return createServer(async(req,res)=>{
    function send(status,mime,data){
      res.writeHead(status,{'Content-Type':mime,'X-Content-Type-Options':'nosniff','Cache-Control':'no-cache'})
      res.end(data)
    }
    const fail=()=>send(404,'text/plain','Unavailable')
    try{
      const path=req.url.split('?')[0]
      if((path==='/api/race'||path==='/api/online')&&req.method==='POST'){
        if(req.headers.origin!=='http://'+req.headers.host||req.headers['content-type']!=='application/json')return fail()
        req.setEncoding('utf8')
        let body=''
        for await(const chunk of req){
          body+=chunk
          if(body.length>12288)return send(413,'text/plain','Too large')
        }
        const msg=JSON.parse(body)
        if(path==='/api/online'&&!validId(msg?.session))return fail()
        const row=path==='/api/online'?online.handle(msg.session,msg):rooms.handle(msg)
        return send(200,'application/json',JSON.stringify(row))
      }
      if(req.method!=='GET'&&req.method!=='HEAD')return fail()
      if(path==='/'||path==='/index.html'){
        const html=await readFile(join(root,'index.html'),'utf8')
        // Loopback on the host is not reachable from a friend's phone.
        const base=/^(localhost|127\.0\.0\.1)(:|$)/.test(req.headers.host)&&ips.length?
          'http://'+ips[0]+':'+req.socket.localPort:''
        return send(200,'text/html; charset=utf-8',html.replace('<head>','<head><meta name="speed24-lan" content="'+base+'">'))
      }
      const match=/^\/(?:assets|models|plates|sound|surface)\/[\w-]+\.([a-z0-9]+)$/.exec(path)
      if(!match||!Object.hasOwn(types,match[1]))return fail()
      return send(200,types[match[1]],await readFile(join(root,path)))
    }catch{fail()}
  })
}
if(process.argv[1]&&resolve(process.argv[1])===file){
  const server=raceServer(process.argv[2]?resolve(process.argv[2]):dirname(file))
  server.listen(Number(process.env.PORT||8080),'0.0.0.0',()=>{
    console.log('SPEED 24 · Cùng Wi-Fi, mở một địa chỉ bên dưới trên các máy.')
    for(const ip of [...addresses(),'127.0.0.1'])console.log('http://'+ip+':'+server.address().port)
    console.log('Chọn Race friends → Create room hoặc Join with code. Dừng máy chủ bằng Ctrl+C.')
  })
}
