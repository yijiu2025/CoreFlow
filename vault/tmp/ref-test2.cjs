const http = require('http');
const fs = require('fs');
const img = fs.readFileSync('C:/Users/22701/Desktop/nodeServers/tmp/test-avatar-red.jpg');
const srv = http.createServer((req, res) => {
  if (req.url === '/img.jpg') { res.writeHead(200, {'content-type':'image/jpeg','content-length':img.length}); return res.end(img); }
  res.writeHead(200, {'content-type':'text/html; charset=utf-8'});
  res.end(`<!doctype html><body style="margin:0"><div id=out>p</div>
<img id=a src="/img.jpg?main" width=40 height=40>
<iframe id=f sandbox="allow-scripts" srcdoc="<style>html,body{margin:0;height:100%;background:#0b1020}img{width:100%;height:100%;object-fit:cover;display:block}</style><img id=b src='/img.jpg?srcdoc' alt=''>" width=40 height=40 style="border:0"></iframe>
<script>const a=document.getElementById('a');a.onload=()=>out.textContent+=' mainOK';a.onerror=()=>out.textContent+=' mainFAIL';</script></body>`);
});
srv.listen(18124, '127.0.0.1');
setTimeout(()=>process.exit(0), 12000);
