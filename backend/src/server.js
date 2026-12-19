import app from './app.js';
import { config } from './config.js';
import { pool } from './db/index.js';
import { startCampaignWorker } from './workers/campaign-worker.js';
import { connectWhatsApp } from './services/whatsapp-service.js';

const server=app.listen(config.port,'0.0.0.0',()=>console.log(`Finvolt backend listening on port ${config.port}`));
const workerTimer=startCampaignWorker(1_000);

setImmediate(async()=>{
  try {
    const sessions=await pool.query("SELECT user_id,phone FROM whatsapp_sessions WHERE connection_status='connected' AND phone IS NOT NULL");
    for(const session of sessions.rows){
      connectWhatsApp(session.user_id,session.phone,{fresh:false}).catch(error=>console.warn('Could not restore WhatsApp session:',{userId:session.user_id,error:error?.message}));
    }
  } catch(error){console.warn('Could not restore WhatsApp sessions:',error?.message)}
});

async function shutdown(signal){
  console.log(`${signal} received; shutting down`);
  clearInterval(workerTimer);
  server.close(async()=>{await pool.end();process.exit(0);});
  setTimeout(()=>process.exit(1),10000).unref();
}
process.on('SIGTERM',()=>shutdown('SIGTERM'));
process.on('SIGINT',()=>shutdown('SIGINT'));
process.on('unhandledRejection',(error)=>console.error('Unhandled rejection:',error));
