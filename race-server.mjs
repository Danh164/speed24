// SPEED 24 LAN host. Run beside index.html, or pass a built dist directory.
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {networkInterfaces} from 'node:os'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {RaceRooms} from './race-room.mjs'

const types={js:'text/javascript',css:'text/css',webp:'image/webp',png:'image/png',
  mp3:'audio/mpeg',bin:'application/octet-stream',car:'application/octet-stream'}
const file=fileURLToPath(import.meta.url)
function addresses(){
  return Object.values(networkInterfaces()).flat().filter(a=>a?.family==='IPv4'&&!a.internal).map(a=>a.address)
}
export function raceServer(root=dirname(file)){
  const rooms=new RaceRooms(),ips=addresses()
  return createServer(async(req,res)=>{
    function send(status,mime,data){
      res.writeHead(status,{'Content-Type':mime,'X-Content-Type-Options':'nosniff','Cache-Control':'no-cache'})
      res.end(data)
    }
    const fail=()=>send(404,'text/plain','Unavailable')
    try{
      const path=req.url.split('?')[0]
      if(path==='/api/race'&&req.method==='POST'){
        if(req.headers.origin!=='http://'+req.headers.host||req.headers['content-type']!=='application/json')return fail()
        let body=''
        for await(const chunk of req){
          body+=chunk
          if(body.length>4096)return send(413,'text/plain','Too large')
        }
        const row=rooms.handle(JSON.parse(body))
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
    console.log('SPEED 24 · Cùng Wi-Fi, mở một địa chỉ bên dưới trên cả hai máy.')
    for(const ip of [...addresses(),'127.0.0.1'])console.log('http://'+ip+':'+server.address().port)
    console.log('Chọn Race a friend → Create room hoặc Join with code. Dừng máy chủ bằng Ctrl+C.')
  })
}
