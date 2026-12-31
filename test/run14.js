const {serve}=require('./serve');
(async()=>{ const s=await serve(8099); require('child_process').spawn(process.execPath,['t14local.js'],{stdio:'inherit',env:process.env}).on('exit',c=>{s.close();process.exit(c);}); })();
