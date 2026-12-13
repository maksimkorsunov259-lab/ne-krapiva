"""Focused wording, phenotype and historical UAS regression on synthetic browser data."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

def nav(page, route):
    page.locator(f'nav [data-route="{route}"]').click()

def get_day(page):
    return page.evaluate("async()=>{const s=await (await import('./src/storage.js')).read();return s.days.find(x=>x.date===document.querySelector('[data-day-date]').value)}")

with ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=ROOT)) as server:
    Thread(target=server.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
            ctx=browser.new_context(viewport={'width':390,'height':844})
            page=ctx.new_page();page.goto(f'http://127.0.0.1:{server.server_port}/')
            page.get_by_role('button',name='Создать профиль пациента').click()
            profile=page.locator('#profile-form')
            profile.locator('[name=name]').fill('Синтетический профиль')
            profile.locator('[name=dob]').fill('1990-01-01')
            profile.locator('[name=respondent]').select_option('self')
            profile.locator('[name=wheals]').select_option('no')
            profile.locator('[name=itch]').select_option('yes')
            profile.locator('[name=recurrentEdema]').select_option('yes')
            profile.locator('[name=confirmed]').check()
            profile.locator('[name=diagnoses][value=csu]').check()
            profile.get_by_role('button',name='Сохранить профиль').click()
            expect(page.locator('#day-form')).to_be_visible()
            expect(page.locator('[name=q_wheals]')).to_have_count(0)
            nav(page,'control')
            expect(page.locator('[data-action=questionnaire][data-id=aas7]')).to_be_visible()
            expect(page.locator('[data-action=questionnaire][data-id=uct]')).to_have_count(0)
            expect(page.locator('[data-action=questionnaire][data-id=uas7]')).to_have_count(0)
            page.locator('[data-action=current-profile]').first.click()
            profile.locator('[name=wheals]').select_option('yes')
            profile.get_by_role('button',name='Сохранить профиль').click()
            form=page.locator('#day-form')
            expect(form.locator('[name=q_wheals]')).to_be_visible()
            expect(form.locator('[name=q_itch] option[value="3"]')).to_contain_text('активности или сну')
            form.locator('[name=q_wheals]').select_option('3')
            form.locator('[name=q_itch]').select_option('3')
            form.locator('[name=respondent]').select_option('')
            form.get_by_role('button',name='Сохранить запись',exact=True).click()
            expect(form.get_by_role('button',name='Сохранить изменения',exact=True)).to_be_visible()
            raw=get_day(page);assert raw['uasRecord'] is None and raw['answers']=={'wheals':3,'itch':3}
            nav(page,'diary')
            expect(page.locator('main')).to_contain_text('Более 50 волдырей')
            expect(page.locator('main')).to_contain_text('не указано, кто заполнял запись')
            page.locator('main [data-route=report]').click()
            expect(page.locator('#report-content')).to_contain_text('Более 50 волдырей')
            expect(page.locator('#report-content')).to_contain_text('не указано, кто заполнял запись')
            # Represent an existing pre-update UAS row and profile. The old combined
            # symptoms flag does not establish wheals. The old wording/score must survive a comment edit.
            page.evaluate("""async()=>{
                const m=await import('./src/model.js'),db=await import('./src/storage.js'),s=await db.read();
                const patient=s.patients[0]; delete patient.wheals;delete patient.itch;patient.urticaria=true;
                const day=s.days[0];delete day.uasDefinitionId;
                const context=m.context(patient,day.date,'self');
                day.context=context;
                day.uasRecord={patientId:patient.id,instrumentId:'uas24',instrumentVersion:'ru-working-2026-10-31-v2',
                              timezone:context.timezone,respondentRole:'self',answers:day.answers,result:{status:'complete',score:6}};
                await db.write(s,s.revision);
            }""")
            page.reload()
            expect(form.locator('[name=q_itch]')).to_be_disabled()
            expect(form.locator('[name=q_itch] option[value="3"]')).to_contain_text('активность и сон')
            form.locator('[name=comment]').fill('Дополняю наблюдение, не меняю прежний балл')
            form.get_by_role('button',name='Сохранить изменения').click()
            expect(page.get_by_text('Сохранено на этом устройстве',exact=True)).to_be_visible()
            old=get_day(page)
            assert old['uasRecord']['result']['score']==6 and old['uasRecord']['instrumentVersion']=='ru-working-2026-10-31-v2'
            assert old['answers']=={'wheals':3,'itch':3}
            nav(page,'diary')
            expect(page.locator('main')).to_contain_text('UAS за сутки (предыдущая формулировка): 6')
            expect(page.locator('main')).to_contain_text('Дополняю наблюдение')
            browser.close()
            print('PASS phenotype routing, raw symptoms without respondent in diary/report, legacy UAS locked and retained',flush=True)
    finally:
        server.shutdown()
