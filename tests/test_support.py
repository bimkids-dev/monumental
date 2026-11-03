import datetime
import os, pathlib, subprocess, tempfile, time, json, urllib.request, urllib.error, re, sqlite3, hashlib
ROOT=pathlib.Path(__file__).resolve().parent
PROJECT=ROOT.parent
PASS='AuditOnly-Strong-2026!'
results=[]
def record(name, **observed):
    row={'name':name,**observed}; results.append(row); print(json.dumps(row),flush=True)
class Server:
    def __init__(self, fail=False):
        self.tmp=tempfile.TemporaryDirectory(prefix='bimkids-audit-'); self.dir=pathlib.Path(self.tmp.name)
        self.mail=self.dir/'mail.jsonl';self.log=self.dir/'server.log';self.fail=fail;self.port=3485
        self.start()
    def start(self):
        env=os.environ.copy()
        env.update(DATA_DIR=str(self.dir),PORT=str(self.port),ADMIN_EMAIL='admin@example.test',ADMIN_PASSWORD=PASS,
                   RESEND_API_KEY='audit-stub-only',APP_URL=f'http://127.0.0.1:{self.port}',
                   EMAIL_FROM='BimKids Audit <noreply@example.test>',AUDIT_MAIL_LOG=str(self.mail),AUDIT_MAIL_FAIL='1' if self.fail else '0')
        self.loghandle=open(self.log,'a')
        self.p=subprocess.Popen(['node','--require',str(ROOT/'mail_stub.cjs'),str(PROJECT/'server.js')],cwd=PROJECT,env=env,stdout=self.loghandle,stderr=subprocess.STDOUT)
        for _ in range(100):
            if self.p.poll() is not None:raise RuntimeError(self.log.read_text())
            try:
                if self.req('GET','/api/camps')[0]==200:break
            except Exception:pass
            time.sleep(.1)
        self.admin=self.req('POST','/api/auth/login',{'email':'admin@example.test','password':PASS})[1]['token']
    def stop(self):
        if self.p.poll() is None:self.p.terminate();self.p.wait(timeout=5)
        self.loghandle.close()
    def close(self):self.stop();self.tmp.cleanup()
    def req(self,method,path,body=None,token=None):
        headers={'Content-Type':'application/json'}
        if token:headers['Authorization']='Bearer '+token
        req=urllib.request.Request(f'http://127.0.0.1:{self.port}'+path,data=json.dumps(body).encode() if body is not None else None,headers=headers,method=method)
        try:res=urllib.request.urlopen(req,timeout=5)
        except urllib.error.HTTPError as e:res=e
        raw=res.read().decode();status=res.status
        try:data=json.loads(raw)
        except ValueError:data=raw
        return status,data
    def messages(self):return [json.loads(l) for l in self.mail.read_text().splitlines()] if self.mail.exists() else []
    def token(self,email,route):
        for m in reversed(self.messages()):
            if email in m['to']:
                t=re.search(re.escape(route)+r'\?token=([a-f0-9]+)',m['html'])
                if t:return t.group(1)
        raise ValueError('No synthetic token')
    def register(self,email,verified=True):
        status,data=self.req('POST','/api/auth/register',{'email':email,'password':PASS,'organizerName':email.split('@')[0]})
        assert status==201,(status,data)
        if not verified:return
        self.req('GET','/api/auth/verify-email?token='+self.token(email,'verify-email'))
        d=self.req('POST','/api/auth/login',{'email':email,'password':PASS})[1]
        return d['token'],d['user']['id']
    def camp(self,token,name,**kwargs):
        status,d=self.req('POST','/api/my/camps',{'name':name,'startDate':(datetime.date.today()+datetime.timedelta(days=10)).isoformat(),'endDate':(datetime.date.today()+datetime.timedelta(days=60)).isoformat(),**kwargs},token)
        assert status==201,(status,d);return d['camp']
    def claim(self,camp,email):
        status,d=self.req('POST','/api/claims',{'campId':camp['id'],'name':'Synthetic claimant','email':email})
        assert status==201,(status,d)
        return next(c['id'] for c in self.req('GET','/api/admin/claims',token=self.admin)[1]['claims'] if c['campId']==camp['id'] and c['email']==email)
    def sql(self,statement,args=[]):
        # Use the same SQLite implementation as the app.
        source="const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(process.argv[1]);const r=db.prepare(process.argv[2]).all(...JSON.parse(process.argv[3]));console.log(JSON.stringify(r));db.close()"
        p=subprocess.run(['node','-e',source,str(self.dir/'bimkids.db'),statement,json.dumps(args)],capture_output=True,text=True,check=True)
        return json.loads(p.stdout)
