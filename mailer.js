const crypto = require('node:crypto');

module.exports = function createMailer({ db, secret, key, from }) {
  db.exec(`CREATE TABLE IF NOT EXISTS email_outbox (
    id TEXT PRIMARY KEY, recipient TEXT NOT NULL, subject TEXT NOT NULL, payload TEXT,
    status TEXT NOT NULL DEFAULT 'queued', attempts INTEGER NOT NULL DEFAULT 0,
    nextAttempt INTEGER NOT NULL DEFAULT 0, createdAt INTEGER NOT NULL,
    expiresAt INTEGER NOT NULL, lastError TEXT NOT NULL DEFAULT ''
  ); CREATE INDEX IF NOT EXISTS idx_outbox_due ON email_outbox(status,nextAttempt);`);
  const encryptionKey = crypto.createHash('sha256').update(secret).digest();
  const encrypt = value => {
    const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey, iv);
    const bytes = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString('base64');
  };
  const decrypt = value => {
    const b = Buffer.from(value,'base64'), cipher = crypto.createDecipheriv('aes-256-gcm',encryptionKey,b.subarray(0,12));
    cipher.setAuthTag(b.subarray(12,28));
    return JSON.parse(Buffer.concat([cipher.update(b.subarray(28)),cipher.final()]).toString());
  };
  const running = new Set();
  async function deliver(id) {
    if(running.has(id)) return {status:'queued'};
    const row = db.prepare('SELECT * FROM email_outbox WHERE id=?').get(id);
    if(!row || row.status==='sent') return {status:row?.status || 'missing'};
    if(Date.now()>=row.expiresAt) {
      db.prepare("UPDATE email_outbox SET status='failed',payload=NULL,lastError='Delivery window expired; request a fresh message or link.' WHERE id=?").run(id);
      return {status:'failed'};
    }
    running.add(id);
    try {
      const message = decrypt(row.payload);
      if(!key) {
        if(process.env.NODE_ENV==='production') throw new Error('Email provider is not configured');
        console.log(`\n[DEV EMAIL] To: ${message.to[0]}\n[DEV EMAIL] Subject: ${message.subject}${message.reply_to ? '\n[DEV EMAIL] Reply-To: '+message.reply_to : ''}\n[DEV EMAIL] Body:\n${message.html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim()}\n`);
      } else {
        if(process.env.NODE_ENV==='production' && /onboarding@resend\.dev/.test(from)) throw new Error('Configure EMAIL_FROM with the verified production sender');
        const response = await fetch('https://api.resend.com/emails', {
          method:'POST', headers:{'Content-Type':'application/json',Authorization:'Bearer '+key,'Idempotency-Key':'bimkids-'+id},
          body:JSON.stringify(message), signal:AbortSignal.timeout(10000)
        });
        if(!response.ok) throw new Error('Email provider returned '+response.status);
      }
      db.prepare("UPDATE email_outbox SET status='sent',attempts=attempts+1,payload=NULL,lastError='' WHERE id=?").run(id);
      return {status:'sent'};
    } catch(e) {
      const attempts=row.attempts+1;
      db.prepare("UPDATE email_outbox SET attempts=?,status=?,nextAttempt=?,lastError=? WHERE id=?")
        .run(attempts,attempts>=6?'failed':'queued',Date.now()+Math.min(600000,30000*2**attempts),String(e.message).slice(0,250),id);
      console.error('Email delivery queued/failed:',id,e.message);
      return {status:attempts>=6?'failed':'queued'};
    } finally { running.delete(id); }
  }
  const timer=setInterval(async()=>{
    try {
      db.prepare("UPDATE email_outbox SET status='failed',payload=NULL,lastError='Delivery window expired; request a fresh message or link.' WHERE payload IS NOT NULL AND expiresAt<=?").run(Date.now());
      for(const r of db.prepare("SELECT id FROM email_outbox WHERE status='queued' AND nextAttempt<=? LIMIT 5").all(Date.now())) await deliver(r.id);
      db.prepare("DELETE FROM email_outbox WHERE payload IS NULL AND createdAt<?").run(Date.now()-30*86400000);
    } catch(e) { console.error('Email queue:',e.message); }
  },30000); timer.unref();
  return {
    async send(to,subject,html,replyTo) {
      const id=crypto.randomUUID(), message={from,to:[to],subject,html};
      if(replyTo) message.reply_to=replyTo;
      db.prepare('INSERT INTO email_outbox(id,recipient,subject,payload,createdAt,expiresAt) VALUES(?,?,?,?,?,?)')
        .run(id,to,subject,encrypt(message),Date.now(),Date.now()+45*60000);
      return {...await deliver(id),id};
    },
    list() { return db.prepare('SELECT id,recipient,subject,status,attempts,lastError,createdAt FROM email_outbox ORDER BY createdAt DESC LIMIT 200').all(); },
    async retry(id) {
      const row=db.prepare('SELECT * FROM email_outbox WHERE id=?').get(String(id));
      if(!row || !row.payload || row.expiresAt<=Date.now()) return {status:'unavailable',message:'Request a fresh message or account link.'};
      return deliver(row.id);
    }
  };
};
