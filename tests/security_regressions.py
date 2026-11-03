"""Focused HTTP regressions on temporary databases; all email is intercepted."""
from test_support import Server, PASS, PROJECT
import json,datetime,hashlib,subprocess,os
passed=0

def check(name,condition):
    global passed
    assert condition,name
    passed+=1; print('PASS:',name,flush=True)

s=Server()
try:
    at,aid=s.register('owner-a@example.test');bt,bid=s.register('owner-b@example.test')
    a=s.camp(at,'Owner A private draft')
    body={'campId':a['id'],'name':'<strong>AUDIT-MARKER</strong>','email':'parent@example.test','ages':[17],'message':'<a href="https://example.test/audit">AUDIT-LINK</a>'}
    check('draft cannot accept public enquiries',s.req('POST','/api/leads',body)[0]==404)
    check('cross-owner writes forbidden',s.req('PUT',f"/api/my/camps/{a['id']}",{'name':'Forbidden'},bt)[0]==403)
    mine=s.req('GET','/api/my/camps',token=at)[1]['camps'][0]
    check('owner metadata correct',not mine['unclaimed'] and mine['contactMethod']=='email')
    st,d=s.req('PUT','/api/me/password',{'currentPassword':PASS,'newPassword':'Changed-Password-2026!'},at)
    check('password change revokes old token',st==200 and s.req('GET','/api/me',token=at)[0]==401)
    at=d['token'];check('replacement session works',s.req('GET','/api/me',token=at)[0]==200)
    s.req('POST','/api/auth/forgot-password',{'email':'owner-a@example.test'})
    s.req('POST','/api/auth/reset-password',{'token':s.token('owner-a@example.test','reset-password'),'newPassword':PASS})
    check('reset revokes previous sessions',s.req('GET','/api/me',token=at)[0]==401)
    at=s.req('POST','/api/auth/login',{'email':'owner-a@example.test','password':PASS})[1]['token']
    check('impossible date rejected',s.req('POST','/api/my/camps',{'name':'Impossible','startDate':'2027-02-31'},at)[0]==400)
    reversed_date=(datetime.date.today()+datetime.timedelta(days=90)).isoformat()
    check('partial reversed dates rejected',s.req('PUT',f"/api/my/camps/{a['id']}",{'startDate':reversed_date},at)[0]==400)
    s.req('PUT',f"/api/my/camps/{a['id']}",{'published':True},at)
    check('public enquiry succeeds',s.req('POST','/api/leads',body)[0]==201)
    html=s.messages()[-1]['html']
    check('email escapes name and link', '<strong>AUDIT-MARKER</strong>' not in html and '<a href="https://example.test/audit">' not in html and '&lt;strong&gt;' in html)
    check('teen age retained accurately',s.req('GET','/api/my/leads',token=at)[1]['leads'][0]['childAge']=='1 child, ages 17')
    check('invalid age rejected',s.req('POST','/api/leads',{**body,'ages':[25]})[0]==400)
    import io,base64
    from PIL import Image
    png=io.BytesIO();Image.new('RGB',(80,60),'blue').save(png,format='PNG')
    photo='data:image/png;base64,'+base64.b64encode(png.getvalue()).decode()
    for _ in range(2):_,d=s.req('POST',f"/api/my/camps/{a['id']}/media",{'kind':'photo','image':photo},at)
    photos=d['camp']['photos']
    check('duplicate reorder rejected',s.req('PUT',f"/api/my/camps/{a['id']}/photo-order",{'photos':[photos[0],photos[0]]},at)[0]==400)
    check('valid reorder preserved',s.req('PUT',f"/api/my/camps/{a['id']}/photo-order",{'photos':list(reversed(photos))},at)[1]['camp']['photos']==list(reversed(photos)))
    s.req('POST',f"/api/camps/{a['id']}/reviews",{'email':'reviewer@example.test','displayName':'Synthetic parent','body':'A pleasant camp experience.'})
    rt=s.token('reviewer@example.test','api/reviews/verify')
    check('review token hashed',s.sql('SELECT verifyToken FROM reviews WHERE email=?',['reviewer@example.test'])[0]['verifyToken']==hashlib.sha256(rt.encode()).hexdigest())
    s.req('PATCH',f"/api/admin/camps/{a['id']}/reviews-toggle",{'off':True},s.admin)
    mc=next(x for x in s.req('GET','/api/my/camps',token=s.admin)[1]['camps'] if x['id']==a['id'])
    check('dashboard reflects review toggle',mc['reviewsOff'] is True)
    s.req('GET','/api/reviews/verify?token='+rt)
    check('disabled review does not publish',s.req('GET',f"/api/camps/{a['id']}/reviews")[1]['count']==0)
    s.req('PATCH',f"/api/admin/camps/{a['id']}/reviews-toggle",{'off':False},s.admin)
    s.req('GET','/api/reviews/verify?token='+rt)
    check('review can publish after re-enable',s.req('GET',f"/api/camps/{a['id']}/reviews")[1]['count']==1)
    cexp=s.camp(at,'Expired review test',published=True)
    s.req('POST',f"/api/camps/{cexp['id']}/reviews",{'email':'expired@example.test','displayName':'Synthetic parent','body':'A pleasant camp experience.'})
    rt=s.token('expired@example.test','api/reviews/verify')
    s.sql("UPDATE reviews SET createdAt='2020-01-01' WHERE email='expired@example.test' RETURNING id")
    s.req('GET','/api/reviews/verify?token='+rt)
    check('expired review token rejected',s.req('GET',f"/api/camps/{cexp['id']}/reviews")[1]['count']==0)
    s.req('PATCH',f'/api/admin/accounts/{aid}',{'disabled':True},s.admin)
    check('disabled organiser denies enquiries',s.req('POST','/api/leads',body)[0]==404)
    check('disabled account cannot authenticate',s.req('GET','/api/me',token=at)[0]==403)
    s.req('PATCH',f'/api/admin/accounts/{aid}',{'disabled':False},s.admin)
    check('unknown route is 404',s.req('GET','/unknown-audit-page')[0]==404)
    seed=s.sql("SELECT id,seedKey FROM camps WHERE seedKey<>'' LIMIT 1")[0]
    s.req('DELETE',f"/api/my/camps/{seed['id']}",token=s.admin)
    s.stop();s.start()
    check('deleted seed stays deleted after restart',len(s.sql('SELECT id FROM camps WHERE seedKey=?',[seed['seedKey']]))==0)
    check('other camps retained after restart',len(s.sql('SELECT id FROM camps WHERE id=?',[a['id']]))==1)
    c=s.camp(s.admin,'Double Claim Audit')
    c1=s.claim(c,'owner-a@example.test');c2=s.claim(c,'later-claimant@example.test')
    first=s.req('PATCH',f'/api/admin/claims/{c1}',{'action':'approve'},s.admin)
    second=s.req('PATCH',f'/api/admin/claims/{c2}',{'action':'approve'},s.admin)
    check('second claim blocked',first[0]==200 and second[0]==409)
    check('original owner unchanged',s.sql('SELECT email FROM users WHERE id=?',[aid])[0]['email']=='owner-a@example.test')
    s.register('unverified@example.test',verified=False)
    c=s.camp(s.admin,'Unverified Claim Collision');cl=s.claim(c,'unverified@example.test')
    check('unverified collision handled',s.req('PATCH',f'/api/admin/claims/{cl}',{'action':'approve'},s.admin)[0]==409)
    check('server survives claim collision',s.req('GET','/api/camps')[0]==200)
    c=s.camp(s.admin,'Fresh Claim');cl=s.claim(c,'new-owner@example.test')
    s.req('PATCH',f'/api/admin/claims/{cl}',{'action':'approve'},s.admin)
    ct=s.token('new-owner@example.test','claim-account')
    check('claim approval does not rewrite seed identity',s.sql('SELECT email FROM users WHERE id=?',[c['ownerId']])[0]['email']!='new-owner@example.test')
    check('fresh claim setup succeeds',s.req('POST','/api/auth/claim-password',{'token':ct,'newPassword':PASS})[0]==200)
    check('claim link is single-use',s.req('POST','/api/auth/claim-password',{'token':ct,'newPassword':PASS})[0]==400)
    check('database integrity preserved',s.sql('PRAGMA integrity_check')[0]['integrity_check']=='ok')
finally:s.close()

s=Server(fail=True)
try:
    at,aid=s.register('failure-owner@example.test')
    c=s.camp(at,'Failed Email Camp',published=True)
    st,d=s.req('POST','/api/leads',{'campId':c['id'],'name':'Synthetic parent','email':'parent@example.test','message':'Please reply'})
    text='A synthetic contact message. '*15+' END-MARKER'
    contact=s.req('POST','/api/contact',{'name':'Synthetic parent','email':'parent@example.test','message':text})
    check('failure reported as queued',st==201 and d['delivery']=='queued')
    check('full contact message recoverable',s.req('GET','/api/admin/contact-messages',token=s.admin)[1]['messages'][0]['message']==text)
    check('contact no false sent confirmation',"we've emailed" not in contact[1]['message'])
    rows=s.req('GET','/api/admin/email-delivery',token=s.admin)[1]['emails']
    check('delivery failures visible to admin',any(e['status']=='queued' for e in rows))
    check('outbox private',s.req('GET','/api/admin/email-delivery')[0]==401 and s.req('GET','/api/admin/contact-messages',token=at)[0]==403)
    check('queued payload encrypted',all('END-MARKER' not in (x['payload'] or '') for x in s.sql('SELECT payload FROM email_outbox')))
    retry_id=rows[0]['id'];s.stop();s.fail=False;s.start()
    before=len(s.messages());result=s.req('POST',f'/api/admin/email-delivery/{retry_id}/retry',{},s.admin)
    check('queued message survives restart and retries',result[1]['status']=='sent' and len(s.messages())==before+1)
    again=s.req('POST',f'/api/admin/email-delivery/{retry_id}/retry',{},s.admin)
    check('retry does not send delivered email twice',len(s.messages())==before+1)
    check('delivered payload removed',s.sql('SELECT payload FROM email_outbox WHERE id=?',[retry_id])[0]['payload'] is None)
finally:s.close()
print(f'SECURITY REGRESSIONS: {passed} passed, 0 failed')
