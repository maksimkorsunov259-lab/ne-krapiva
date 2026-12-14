"""Real Chromium PWA integration tests; all profiles and photos are synthetic."""
import functools,http.server,threading,pathlib,tempfile,shutil,json,subprocess,os,datetime
from playwright.sync_api import expect,sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
 def end_headers(self):
  self.send_header('Cache-Control','max-age=600')
  super().end_headers()
work=pathlib.Path(tempfile.mkdtemp(prefix='ne-krapiva-test-'));shutil.copytree(ROOT,work/'site')
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(work/'site')))
threading.Thread(target=server.serve_forever,daemon=True).start();BASE=f'http://127.0.0.1:{server.server_port}/'
results=[]
def passed(name):results.append(name);print('PASS',name,flush=True)
def snapshot(page):return page.evaluate("async()=>{const d=await import('./src/storage.js');return await d.read()}")
def act(page,name):page.locator(f'[data-action="{name}"]').first.click()
def nav(page,route):page.locator(f'nav [data-route="{route}"]').click()
def create(page,name,dob,adult=True):
 if page.locator('#overlay').is_visible():page.locator('#overlay [data-action=profile]:not([data-id])').click()
 else:page.locator('[data-action=profile]').first.click()
 f=page.locator('#profile-form');f.locator('[name=name]').fill(name);f.locator('[name=dob]').fill(dob);f.locator('[name=respondent]').select_option('self' if adult else 'parent');f.locator('[name=wheals]').select_option('yes');f.locator('[name=itch]').select_option('yes');f.locator('[name=recurrentEdema]').select_option('yes');f.locator('[name=confirmed]').check();f.locator('[name=diagnoses][value=csu]').check();f.get_by_role('button',name='Сохранить профиль',exact=True).click();page.wait_for_function("!document.querySelector('#overlay').open")
def modalclose(page):page.locator('#overlay .dialoghead [data-action=close]').click()
try:
 with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
  ctx=browser.new_context(accept_downloads=True);page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(BASE);page.evaluate('navigator.serviceWorker.ready');page.reload();page.get_by_role('button',name='Создать профиль пациента').wait_for()
  row=page.locator('.family-patient-row')
  expect(row.locator('select option:checked')).to_have_text('Новый пациент')
  expect(row.locator('select')).to_be_disabled()
  expect(row.locator('button')).to_have_text('Пациенты')
  expect(page.locator('.sticky')).not_to_contain_text('Дневник на вашем устройстве')
  expect(page.locator('.family-tagline')).to_have_text('Крапивница и отеки под контролем')
  expect(page.locator('#navigation button')).to_have_text(['Дневник','Контроль','Факторы','Памятка'])
  expect(page.locator('#navigation [aria-current=page]')).to_have_text('Дневник')
  # Full empty state, profile and a real day.
  assert page.locator('[data-family-empty]').is_visible()
  background=page.evaluate("()=>getComputedStyle(document.documentElement).backgroundColor")
  strip=page.locator('[data-family-empty]').evaluate("(el)=>getComputedStyle(el).backgroundColor")
  assert strip=='rgb(240, 231, 240)' and background=='rgb(223, 215, 226)'
  page.set_viewport_size({'width':390,'height':844})
  assert page.evaluate("()=>getComputedStyle(document.documentElement).backgroundColor")=='rgb(237, 232, 238)'
  assert page.locator('[data-family-empty]').evaluate("(el)=>getComputedStyle(el).backgroundColor")==strip
  page.set_viewport_size({'width':1440,'height':1000})
  passed('Desktop gutters contrast with the empty diary strip; mobile colors are unchanged')
  row.locator('button').click()
  expect(page.locator('dialog.family-patients-dialog')).to_be_visible()
  expect(page.locator('#overlay').get_by_role('button',name='Добавить пациента')).to_be_enabled()
  create(page,'Тестовый взрослый','1990-01-01');patient_id=snapshot(page)['activePatient']
  expect(row.locator('select option:checked')).to_have_text('Тестовый взрослый, 1 января 1990 г.')
  expect(page.locator('[data-route=today]')).to_have_count(0)
  expect(page.locator('#day-form [data-action=intake]')).to_have_count(1)
  f=page.locator('#day-form');f.locator('[name=q_wheals]').select_option('1');f.locator('[name=q_itch]').select_option('2');f.locator('[name=swelling][value=no]').check();f.locator('[name=comment]').fill('<img src=x onerror=alert(1)> тестовая запись');f.get_by_role('button',name='Сохранить запись',exact=True).click();page.wait_for_timeout(100);page.reload();page.locator('[name=q_wheals]').wait_for();assert page.locator('[name=q_wheals]').input_value()=='1';assert len(snapshot(page)['days'])==1;assert page.locator('[data-family-empty]').is_hidden();passed('IndexedDB persists profile and day after reload; no seeded patients')
  cells=page.locator('.family-calendar [data-day]')
  assert cells.count()==7 and cells.last.get_attribute('data-status')=='recorded'
  page.locator('[name=comment]').fill('Черновик при выборе дня')
  cells.nth(5).click()
  expect(page.locator('[data-day-date]')).to_have_value(cells.nth(5).get_attribute('data-day'))
  assert cells.nth(5).get_attribute('data-status')=='empty'
  cells.last.click()
  expect(page.locator('[name=comment]')).to_have_value('Черновик при выборе дня')
  passed('Weekly calendar distinguishes saved records from empty days and restores the daily draft')
  # Save a partial edited day: absent itch must be null.
  page.locator('[name=q_itch]').select_option('');page.get_by_role('button',name='Сохранить изменения',exact=True).click();page.wait_for_timeout(100);s=snapshot(page);assert s['days'][0]['uasRecord']['result']['score'] is None;passed('Partial daily record stays incomplete, not zero')
  # Draft survives emergency overlay and switching sections, then reload.
  page.locator('[name=comment]').fill('Черновик, который нельзя потерять');act(page,'emergency');assert page.locator('#overlay a[href="tel:112"]').count()==1;modalclose(page);assert page.locator('[name=comment]').input_value()=='Черновик, который нельзя потерять';nav(page,'guide');page.reload();nav(page,'diary');assert page.locator('[name=comment]').input_value()=='Черновик, который нельзя потерять';passed('Draft survives emergency overlay, navigation and reload')
  # Submitting another form must not discard this draft.
  act(page,'intake');f=page.locator('#intake-form');f.locator('[name=drug]').fill('Тестовый препарат');f.locator('[name=status]').select_option('taken');f.locator('[name=amount]').fill('1');f.locator('[name=unit]').fill('таблетка');f.get_by_role('button',name='Сохранить приём').click();page.wait_for_timeout(100);assert page.locator('[name=comment]').input_value()=='Черновик, который нельзя потерять';page.locator('[name=q_itch]').select_option('2');page.get_by_role('button',name='Сохранить изменения',exact=True).click();page.wait_for_timeout(100);passed('Parallel modal save preserves the daily draft')
  # Prescriptions are versioned, actual intake linked to immutable version.
  nav(page,'guide');page.get_by_role('button',name='Индивидуальный план врача',exact=True).click();page.get_by_role('button',name='Добавить назначение',exact=True).click();f=page.locator('#plan-form');f.locator('[name=drug]').fill('Назначение A');f.locator('[name=dose]').fill('Тестовая доза A');f.get_by_role('button',name='Сохранить назначение').click();page.wait_for_timeout(100);plan_id=snapshot(page)['plans'][0]['id'];nav(page,'diary');act(page,'intake');f=page.locator('#intake-form');f.locator('[name=planId]').select_option(plan_id);assert f.locator('[name=amount]').input_value()=='';f.locator('[name=drug]').fill('Назначение A');f.locator('[name=status]').select_option('taken');f.locator('[name=amount]').fill('2');f.get_by_role('button',name='Сохранить приём').click();page.wait_for_timeout(100)
  nav(page,'guide');page.get_by_role('button',name='Индивидуальный план врача',exact=True).click();page.get_by_role('button',name='Изменить назначение',exact=True).click();f=page.locator('#plan-form');f.locator('[name=dose]').fill('Тестовая доза B');f.get_by_role('button',name='Сохранить назначение').click();page.wait_for_timeout(100);s=snapshot(page);assert len(s['plans'])==2;assert s['intakes'][1]['planSnapshot']['dose']=='Тестовая доза A';passed('Plan versions and actual dose remain separate')
  assert page.get_by_role('heading',name='Действуют сейчас').locator('..').get_by_text('Тестовая доза B',exact=False).count()==1
  assert page.get_by_role('heading',name='Архив').locator('..').get_by_text('Тестовая доза A',exact=False).count()==1
  latest=next(x for x in s['plans'] if x['id']!=plan_id)
  nav(page,'diary');act(page,'intake');f=page.locator('#intake-form');assert f.locator('[name=status]').input_value()==''
  assert f.locator('[name=planId] option').evaluate_all('(opts)=>opts.map(o=>o.value)')==['',latest['id']]
  f.locator('[name=drug]').fill('Тестовое фактическое средство');f.get_by_role('button',name='Сохранить приём').click();f.locator('.form-error').wait_for()
  f.locator('[name=amount]').fill('2');f.locator('[name=status]').select_option('skipped');assert f.locator('[name=amount]').is_disabled()
  f.get_by_role('button',name='Сохранить приём').click();page.wait_for_function("!document.querySelector('#overlay').open");assert snapshot(page)['intakes'][-1]['amount']==''
  passed('Only date-effective plan is offered; status is explicit and skipped has no dose')
  # Questionnaire and missing answers.
  nav(page,'control');page.locator('[data-action=questionnaire][data-id=uct]').click();f=page.locator('#assessment-form');f.get_by_role('button',name='Сохранить результат').click();assert f.locator('.form-error').is_visible();assert len(snapshot(page)['assessments'])==0
  for name in ['symptoms','life','treatment','control']:f.locator(f'[name=q_{name}]').select_option('4')
  f.get_by_role('button',name='Сохранить результат').click();page.wait_for_timeout(100);assert snapshot(page)['assessments'][0]['result']['score']==16
  page.locator('[data-action=questionnaire][data-id=aas7]').click();f=page.locator('#assessment-form');f.locator('[name=q_presence]').select_option('no');f.get_by_role('button',name='Сохранить результат').click();page.wait_for_timeout(100);assert snapshot(page)['assessments'][1]['result']['score']==0;passed('UCT and daily AAS save correct results; incomplete UCT rejected')
  nav(page,'diary'); f=page.locator('#day-form'); f.locator('[name=swelling][value=yes]').check()
  notice=f.locator('[data-edema-review]'); assert notice.is_visible()
  f.locator('[name=respondent]').select_option('');f.get_by_role('button',name='Сохранить изменения',exact=True).click()
  page.wait_for_timeout(100);assert snapshot(page)['days'][0]['uasRecord'] is None
  nav(page,'diary');page.locator('[data-route=report]').click()
  rep=page.locator('#report-content')
  assert 'Менее 20 волдырей' in rep.inner_text() and 'не указано, кто заполнял запись' in rep.inner_text()
  assert 'расходятся по наличию отёка' in rep.inner_text()
  d=page.locator('#range-form'); end=datetime.date.fromisoformat(d.locator('[name=to]').input_value())
  d.locator('[name=from]').fill((end-datetime.timedelta(days=2)).isoformat());d.get_by_role('button',name='Показать').click()
  page.wait_for_function("document.querySelector('#report-content')?.innerText.includes('Окно индекса начинается раньше выбранного периода отчёта')")
  assert rep.get_by_text('Полностью заполнено 0 из 7 суток.',exact=False).count()>=1
  nav(page,'diary');f=page.locator('#day-form');f.locator('[name=respondent]').select_option('self');f.locator('[name=swelling][value=no]').check()
  assert f.locator('[data-edema-review]').is_hidden()
  f.get_by_role('button',name='Сохранить изменения',exact=True).click();page.wait_for_timeout(100)
  passed('Both edema answers are preserved and flagged; no respondent still shows symptoms; short report labels actual windows')
  # Reject a file that only pretends to have a PNG signature.
  assert page.evaluate("async()=>{const d=await import('./src/storage.js');try{await d.checkImage(new Blob([new Uint8Array([137,80,78,71,13,10,26,10])],{type:'image/png'}));return false}catch{return true}}")
  passed('Corrupt image with a PNG header rejected before saving')
  # A genuine photo in the same transaction, optional in report.
  nav(page,'diary');act(page,'photo');f=page.locator('#photo-form');f.locator('[name=image]').set_input_files(str(ROOT/'assets/icon-180.png'));f.locator('[name=caption]').fill('Тестовое изображение');f.get_by_role('button',name='Сохранить фотографию').click();page.wait_for_timeout(100);assert len(snapshot(page)['photos'])==1
  page.locator('[data-route=report]').click();assert not page.locator('[name=reportPhotos]').is_checked();f=page.locator('#questions-form');f.locator('[name=text]').fill('Тестовый вопрос врачу');f.get_by_role('button',name='Сохранить вопросы').click();page.wait_for_timeout(100);assert 'Тестовый вопрос врачу' in page.locator('#report-content').inner_text();assert page.locator('#report-content').get_by_text('Тестовый препарат',exact=False).count()>0
  page.evaluate('window.print=()=>{window.printCalled=true}');act(page,'print');assert page.locator('#report-images img').count()==0
  page.locator('[name=reportPhotos]').check();act(page,'print');page.wait_for_function('window.printCalled===true');page.locator('#report-images img').wait_for();page.pdf(path=str(work/'report.pdf'),format='A4');assert (work/'report.pdf').stat().st_size>5000;passed('Doctor report contains all entries and saved questions; photos opt in; PDF renders')
  # Backup with photos, add separate patient, no leakage; nested UAS reference remapped.
  nav(page,'guide');page.locator('[data-route=data]').click();act(page,'backup');page.locator('[data-action=download-backup]').wait_for()
  with page.expect_download() as info:act(page,'download-backup')
  backup=work/'backup.json';info.value.save_as(str(backup));b=json.loads(backup.read_text());assert len(b['images'])==1;modalclose(page);page.locator('[name=importFile]').set_input_files(str(backup));page.locator('[data-action=confirm-import][data-mode=add]').click();page.wait_for_timeout(150);s=snapshot(page);assert len(s['patients'])==2;new_id=next(x['id'] for x in s['patients'] if x['id']!=patient_id);new_day=next(x for x in s['days'] if x['patientId']==new_id);assert new_day['uasRecord']['patientId']==new_id;assert len(s['photos'])==2;passed('JSON round-trip includes photos and remaps all patient identities')
  # Corruption rejected without writing anything.
  before=s['revision'];b['state']['days'][0]['context']['patientId']='missing';bad=work/'bad.json';bad.write_text(json.dumps(b));page.locator('[name=importFile]').set_input_files(str(bad));page.wait_for_timeout(150);assert snapshot(page)['revision']==before;passed('Corrupt cross-patient backup rejected atomically')
  # Child profile auto excludes all formal scales in 0–3 and shows own empty day.
  act(page,'patients');create(page,'Малыш','2025-01-01',False);child_id=snapshot(page)['activePatient'];assert page.locator('[name=q_wheals]').count()==0;assert page.locator('textarea[name=description]').input_value()=='';nav(page,'control');assert 'Пока — описательный дневник' in page.locator('main').inner_text();assert page.locator('[data-action=questionnaire]').count()==0;passed('Multiple patients stay isolated; toddler gets descriptive diary')
  # Delete a patient directly from the list, explicitly confirm, preserve the active profile.
  act(page,'patients'); row=page.locator('#overlay .card').filter(has=page.get_by_role('heading',name='Тестовый взрослый',exact=True)).last
  button=row.get_by_role('button',name='Удалить профиль',exact=True)
  assert row.get_by_role('button',name='Выбрать',exact=True).is_visible()
  assert row.get_by_role('button',name='Изменить профиль',exact=True).is_visible()
  assert button.get_attribute('data-id')==new_id
  button.click();assert page.locator('#dialog-body strong').inner_text()=='Тестовый взрослый'
  page.locator('#dialog-body').get_by_role('button',name='Отмена',exact=True).click()
  assert len(snapshot(page)['patients'])==3 and button.is_visible()
  button.click();page.locator('#dialog-body').get_by_role('button',name='Удалить профиль',exact=True).click()
  page.wait_for_function("document.querySelector('#dialog-title')?.textContent==='Пациенты'")
  s=snapshot(page);assert len(s['patients'])==2;assert s['activePatient']==child_id
  assert all(x['patientId']!=new_id for x in s['days']);assert len(s['photos'])==1
  assert page.locator('#overlay [data-action=delete-patient]').count()==2
  modalclose(page);passed('Profile-list deletion confirms by name, cancel preserves records, and other profiles stay unchanged')
  page.locator('#patient-select').select_option(patient_id);nav(page,'diary');page.locator('[name=comment]').fill('Конфликтный черновик');page.wait_for_timeout(750)
  # Simulate an independent writer without BroadcastChannel to exercise revision guard.
  page.evaluate("async()=>{const d=await import('./src/storage.js');const s=await d.read();s.patients[0].notes='Из другой вкладки';await d.write(s,s.revision)}")
  page.get_by_role('button',name='Сохранить изменения',exact=True).click();page.wait_for_timeout(100);assert page.locator('#day-form .form-error').is_visible();assert page.locator('[name=comment]').input_value()=='Конфликтный черновик';assert snapshot(page)['patients'][0]['notes']=='Из другой вкладки';act(page,'reload-state');page.get_by_role('button',name='Сохранить изменения',exact=True).click();page.wait_for_timeout(150);assert snapshot(page)['days'][0]['comment']=='Конфликтный черновик';passed('Concurrent writes detected without overwriting or losing typed text')
  # Deliberate quota/storage failure returns error, no optimistic UI success.
  page.locator('[name=comment]').fill('Не должно сохраниться');page.evaluate("()=>{window.realPut=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(){throw new DOMException('Тест: место закончилось','QuotaExceededError')}}");page.get_by_role('button',name='Сохранить изменения',exact=True).click();page.wait_for_timeout(100);assert 'место закончилось' in page.locator('#day-form .form-error').inner_text();assert snapshot(page)['days'][0]['comment']=='Конфликтный черновик';page.evaluate('()=>{IDBObjectStore.prototype.put=window.realPut}');page.get_by_role('button',name='Сохранить изменения',exact=True).click();page.wait_for_timeout(100);passed('Write failure preserves existing data and unsaved form; no false success')
  # Offline cache holds UI and emergency; patient state still local.
  ctx.set_offline(True);page.reload();page.locator('[name=q_wheals]').wait_for();act(page,'emergency');assert page.locator('#overlay a[href="tel:103"]').count()==1;modalclose(page);assert len(snapshot(page)['patients'])==2;ctx.set_offline(False);passed('Installed shell and emergency plan work offline with persisted data')
  # Layout checks on phone and desktop; no horizontal scroll.
  page.set_viewport_size({'width':390,'height':844});nav(page,'diary');page.screenshot(path=str(ROOT/'docs/today-mobile.png'),full_page=True);assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.evaluate('window.scrollTo(0,700)');assert page.locator('#patient-select').bounding_box()['y']>=0
  page.set_viewport_size({'width':1440,'height':1000});page.screenshot(path=str(ROOT/'docs/today-desktop.png'),full_page=True);assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');passed('Mobile and desktop fit; patient picker stays fixed during scrolling')
  # Properly isolated manifest identity; update leaves state and unrelated caches intact.
  manifest=page.evaluate("async()=>await(await fetch('./manifest.webmanifest')).json()");assert manifest['id']=='./' and manifest['scope']=='./';page.evaluate("caches.open('em-moloko:test')")
  cfg=work/'site/src/config.js';cfg.write_text(cfg.read_text().replace(json.loads((ROOT/'package.json').read_text())['version'],'99.0.0'));sw=work/'site/sw.js';sw.write_text(sw.read_text().replace('const CACHE=PREFIX+','const CACHE=PREFIX+"test-update-"+'))
  page.evaluate("async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update()}");page.wait_for_function("!document.getElementById('update').hidden")
  banner=page.locator('#update')
  for width in (320,390,480,481,1024):
   page.set_viewport_size({'width':width,'height':844})
   text=banner.locator('div').bounding_box()
   button=banner.get_by_role('button',name='Обновить приложение').bounding_box()
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
   if width<=480:
    assert button['y']>=text['y']+text['height']
    assert abs(button['x']-text['x'])<1 and abs(button['width']-text['width'])<1
   else:
    assert button['x']>=text['x']+text['width']
    assert abs((button['y']+button['height']/2)-(text['y']+text['height']/2))<1
  passed('Update button spans the text column on phones and sits beside it on wider screens')
  page.locator('[name=comment]').fill('Черновик перед обновлением');page.locator('#update-button').click();page.wait_for_timeout(100);assert page.locator('#update').is_visible();page.get_by_role('button',name='Сохранить изменения',exact=True).click();page.wait_for_timeout(100);
  with page.expect_navigation(wait_until='domcontentloaded'):page.locator('#update-button').click()
  assert page.evaluate("async()=>(await import('./src/config.js')).VERSION")=='99.0.0'
  page.wait_for_function("document.querySelector('[name=comment]')?.value==='Черновик перед обновлением'");assert (snapshot(page)['days'][0]['comment'])=='Черновик перед обновлением';assert page.evaluate("caches.has('em-moloko:test')");passed('Update waits for open edits, preserves records and unrelated app cache')
  assert not errors,errors
  browser.close()
 (ROOT/'docs/verification.json').write_text(json.dumps({'passed':results,'browserErrors':errors},ensure_ascii=False,indent=2))
 print('SUCCESS:',len(results),'integration scenarios')
finally:server.shutdown();shutil.rmtree(work)
