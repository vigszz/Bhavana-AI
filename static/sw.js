// No page, request or response is persisted by this worker.
self.addEventListener("fetch", event => {
  if(event.request.mode!=="navigate" || event.request.method!=="GET" ||
     new URL(event.request.url).pathname!=="/")return;
  event.respondWith(fetch(event.request).catch(()=>new Response(
    '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Bhavana</title><body style="background:#16132f;color:#eeeaff;text-align:center;padding:16vh 8%;font:20px Georgia"><h1>Bhavana</h1><p>You’re offline. Reconnect to open your space.</p><a style="color:#aeddd9" href="/">Try again</a>',
    {headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}})));
});
