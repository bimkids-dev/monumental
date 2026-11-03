const fs = require('node:fs');
global.fetch = async (url, options) => {
  if (url !== 'https://api.resend.com/emails') throw new Error('Audit blocked outbound request');
  const message = JSON.parse(options.body);
  fs.appendFileSync(process.env.AUDIT_MAIL_LOG, JSON.stringify(message) + '\n');
  return process.env.AUDIT_MAIL_FAIL === '1'
    ? {ok:false,status:503,text:async()=> 'Synthetic provider outage'}
    : {ok:true,status:200,json:async()=>({id:'synthetic-message'})};
};
