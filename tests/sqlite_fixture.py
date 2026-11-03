"""Fixture adapter using the app's Node SQLite, avoiding mixed SQLite writers."""
import subprocess,json,pathlib
class Cursor:
    def __init__(self,rows):self.rows=rows
    def fetchone(self):return self.rows[0] if self.rows else None
    def fetchall(self):return self.rows
class Connection:
    def __init__(self,path):self.path=str(pathlib.Path(path).resolve())
    def execute(self,sql,args=()):
        code="const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.argv[1]);const q=d.prepare(process.argv[2]);q.setReturnArrays(true);console.log(JSON.stringify(q.columns().length?q.all(...JSON.parse(process.argv[3])):(q.run(...JSON.parse(process.argv[3])),[])));d.close();"
        r=subprocess.run(['node','-e',code,self.path,sql,json.dumps(args)],capture_output=True,text=True,check=True)
        return Cursor(json.loads(r.stdout))
    def commit(self):pass
    def close(self):pass
def connect(path):return Connection(path)
