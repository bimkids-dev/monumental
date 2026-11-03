"""Run a legacy suite in a disposable, self-contained project copy."""
import pathlib,tempfile,shutil,subprocess,os,sys,datetime,json
root=pathlib.Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='bimkids-test-') as tmp:
    dest=pathlib.Path(tmp)/'project'
    shutil.copytree(root,dest,ignore=shutil.ignore_patterns('node_modules','data','.git'))
    (dest/'node_modules').symlink_to(root/'node_modules',target_is_directory=True)
    for p in (dest/'tests').iterdir():
        if p.suffix in ['.sh','.py'] and p.name!='isolate.py':p.write_text(p.read_text().replace('/tmp/',tmp+'/'))
    seed=json.loads((dest/'seed-camps.json').read_text())
    year=(datetime.date.today()+datetime.timedelta(days=60)).year
    for c in seed:c['dates']=f'Jan 1 – Dec 31, {year}'
    (dest/'seed-camps.json').write_text(json.dumps(seed))
    env=os.environ.copy();env.update(BIMKIDS_TEST_CHILD='1',DATA_DIR=str(dest/'data'),NODE_ENV='test',RESEND_API_KEY='',EMAIL_FROM='Bim Kids <audit@example.test>')
    for k in ['APP_URL','JWT_SECRET']:env.pop(k,None)
    env['PYTHONPATH']=str(dest/'tests')
    for fixture in ['make_fixtures.py','make_ad_fixtures.py']:subprocess.run([sys.executable,str(dest/'tests'/fixture)],env=env,check=True,stdout=subprocess.DEVNULL)
    result=subprocess.run(['bash',str(dest/'tests'/pathlib.Path(sys.argv[1]).name)],cwd=dest,env=env)
    sys.exit(result.returncode)
