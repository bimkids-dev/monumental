"""Published archives stay accessible; current discovery and privacy rules hold.

Uses disposable data, synthetic camps and intercepted email. Freeze the server at
02:00 UTC to exercise the previous calendar day in Barbados.
"""
from test_support import Server
import datetime
import os
import pathlib
import tempfile

passed = 0


def check(name, condition):
    global passed
    assert condition, name
    passed += 1
    print('PASS:', name, flush=True)


today = datetime.date.today()
iso = lambda offset: (today + datetime.timedelta(days=offset)).isoformat()
with tempfile.TemporaryDirectory(prefix='bimkids-archive-clock-') as temp:
    clock = pathlib.Path(temp) / 'clock.cjs'
    clock.write_text('Date.now = () => Date.parse(' + repr(iso(1) + 'T02:00:00Z') + ');\n')
    previous_options = os.environ.get('NODE_OPTIONS')
    os.environ['NODE_OPTIONS'] = ((previous_options or '') + ' --require=' + str(clock)).strip()
    s = None
    try:
        s = Server()
        token, owner = s.register('archive-owner@example.test')

        def camp(name, end, **extra):
            c = s.camp(token, name, published=True, category='Art', **extra)
            s.sql('UPDATE camps SET startDate=?, endDate=? WHERE id=? RETURNING id',
                  [iso(-180) if end else None, end, c['id']])
            return c

        old = camp('Archive summer camp', iso(-90))
        recent = camp('Recently ended camp', iso(-1))
        current = camp('Camp ending today in Barbados', iso(0))
        future = camp('Upcoming camp', iso(60))
        undated = camp('Camp with no dates', None)
        draft = camp('Private archived draft', iso(-90))
        media = camp('Archived listing awaiting required media', iso(-90))
        s.sql('UPDATE camps SET published=0 WHERE id=? RETURNING id', [draft['id']])
        s.sql('UPDATE camps SET requiresMedia=1,photos=\'[]\',flyer=\'\' WHERE id=? RETURNING id', [media['id']])
        other_token, disabled_owner = s.register('archive-disabled@example.test')
        disabled = s.camp(other_token, 'Disabled owner archive', published=True)
        s.sql('UPDATE camps SET startDate=?,endDate=? WHERE id=? RETURNING id', [iso(-180), iso(-90), disabled['id']])
        s.req('PATCH', f'/api/admin/accounts/{disabled_owner}', {'disabled': True}, s.admin)

        def listings(path='/api/camps'):
            status, data = s.req('GET', path)
            assert status == 200, (status, data)
            return {c['id']: c for c in data['camps']}

        active = listings()
        check('default search excludes both recent and older ended camps', old['id'] not in active and recent['id'] not in active)
        check('end date is inclusive using Barbados day, not UTC day', current['id'] in active and not active[current['id']]['ended'])
        check('upcoming and undated published camps remain current', future['id'] in active and undated['id'] in active)
        archive = listings('/api/camps?includeEnded=1')
        check('archive includes old and recent camps with ended flags', all(archive[c['id']]['ended'] for c in [old, recent]))
        check('archive keeps original dates for historical filtering', archive[old['id']]['endDate'] == iso(-90) and archive[old['id']]['startDate'] == iso(-180))
        check('archive also includes current camps', all(c['id'] in archive for c in [current, future, undated]))
        check('archive never exposes drafts, disabled owners or required-media failures', all(c['id'] not in archive for c in [draft, disabled, media]))
        check('archive opt-in must be explicit', old['id'] not in listings('/api/camps?includeEnded=0'))
        check('archived camp ID and slug endpoints stay readable', all(s.req('GET', path)[0] == 200 for path in [f"/api/camps/{old['id']}", f"/api/camps/slug/{old['slug']}"]))
        status, html = s.req('GET', f"/camps/{old['slug']}")
        check('archived detail page is 200 with ended badge and reference notice', status == 200 and 'Camp ended</span>' in html and 'Dates and prices are shown for reference.' in html)
        check('private archives remain inaccessible by ID, slug and page', all(s.req('GET', path)[0] == 404 for c in [draft, disabled, media] for path in [f"/api/camps/{c['id']}", f"/api/camps/slug/{c['slug']}", f"/camps/{c['slug']}"]))
        suggestions = s.req('GET', f"/api/camps/{old['id']}/similar")[1]['camps']
        check('related camps stay current when viewing an archive', suggestions and all(not c['ended'] for c in suggestions))
        organiser = s.req('GET', f'/api/organizers/{owner}')[1]['camps']
        check('organiser retains archived camps with ended markers', any(c['id'] == old['id'] and c['ended'] for c in organiser))
        sitemap = s.req('GET', '/sitemap.xml')[1]
        check('sitemap includes published archives but excludes private listings', f"/camps/{old['slug']}<" in sitemap and all(f"/camps/{c['slug']}<" not in sitemap for c in [draft, disabled, media]))
        s.stop()
        s.start()
        check('archived camps stay available after restart', old['id'] in listings('/api/camps?includeEnded=1'))
    finally:
        if s is not None:
            s.close()
        if previous_options is None:
            os.environ.pop('NODE_OPTIONS', None)
        else:
            os.environ['NODE_OPTIONS'] = previous_options
print(f'CAMP ARCHIVE REGRESSIONS: {passed} passed, 0 failed')
