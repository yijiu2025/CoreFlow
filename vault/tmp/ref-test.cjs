const http = require('http');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const srv = http.createServer((req, res) => {
  console.log('REQ', req.url, 'referer=', req.headers.referer, 'sec-fetch-dest=', req.headers['sec-fetch-dest'], 'origin=', req.headers.origin);
  if (req.url === '/img.png') { res.writeHead(200, {'content-type':'image/png','cache-control':'no-store'}); return res.end(png); }
  res.writeHead(200, {'content-type':'text/html; charset=utf-8'});
  res.end(`<!doctype html><body style="margin:0"><img src="/img.png?main" width=40 height=40><iframe sandbox="allow-scripts" srcdoc="<style>html,body{margin:0;height:100%;background:#0b1020}img{width:100%;height:100%;object-fit:cover;display:block}</style><img src='/img.png?srcdoc' alt=''>" width=40 height=40 style="border:0"></iframe></body>`);
});
srv.listen(18123, '127.0.0.1', () => console.log('listening'));
