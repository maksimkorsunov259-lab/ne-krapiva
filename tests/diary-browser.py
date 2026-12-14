"""Use only synthetic entries. Extra events must never change the assessment."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def read(page):
    return page.evaluate("async()=>await (await import('./src/storage.js')).read()")


def check(page, url):
    page.goto(url)
    page.evaluate('navigator.serviceWorker.ready')
    page.get_by_role('button', name='Создать профиль пациента').click()
    profile = page.locator('#profile-form')
    profile.locator('[name=name]').fill('Тестовый профиль')
    profile.locator('[name=dob]').fill('1990-01-01')
    profile.locator('[name=respondent]').select_option('self')
    for key in ['wheals', 'itch', 'recurrentEdema']:
        profile.locator(f'[name={key}]').select_option('yes')
    profile.locator('[name=confirmed]').check()
    profile.locator('[name=diagnoses][value=csu]').check()
    profile.locator('[type=submit]').click()
    form = page.locator('#day-form')
    expect(form).to_be_visible()
    dates = page.locator('.family-calendar [data-day]')
    expect(dates).to_have_count(7)
    yesterday = dates.nth(5).get_attribute('data-day')
    dates.nth(5).click()
    expect(form.locator('[data-day-date]')).to_have_value(yesterday)
    for action in ['photo', 'factor', 'edema', 'intake']:
        page.locator(f'[data-action={action}]').click()
        expect(page.locator('#overlay [name=date]')).to_have_value(yesterday)
        page.locator('#overlay [data-action=close]').click()
        expect(page.locator('#overlay')).to_be_hidden()
    page.locator('[data-action=intake]').click()
    page.locator('#intake-form [name=drug]').fill('Черновик за вчера')
    page.locator('#overlay [data-action=close]').click()
    dates.last.click()
    page.locator('[data-action=intake]').click()
    expect(page.locator('#intake-form [name=drug]')).to_have_value('')
    page.locator('#overlay [data-action=close]').click()
    dates.nth(5).click()
    page.locator('[data-action=intake]').click()
    intake = page.locator('#intake-form')
    expect(intake.locator('[name=drug]')).to_have_value('Черновик за вчера')
    intake.locator('[name=drug]').fill('Препарат А')
    intake.locator('[name=status]').select_option('taken')
    intake.locator('[type=submit]').click()
    expect(page.locator('#overlay')).to_be_hidden()
    expect(form.locator('.day-extras')).to_contain_text('Препарат А')
    assert read(page)['days'] == []
    assert read(page)['intakes'][0]['date'] == yesterday
    for i in range(7):
        dates.nth(i).click()
        form.locator('[name=q_wheals]').select_option('1')
        form.locator('[name=q_itch]').select_option('2')
        form.locator('[name=swelling][value=yes]').check()
        form.locator('[type=submit]').click()
        expect(form.locator('[type=submit]')).to_have_text('Сохранить изменения')
    before = read(page)
    assert len(before['days']) == 7
    assert all(d['uasRecord']['result']['score'] == 3 for d in before['days'])

    def report():
        page.locator('[data-route=report]').click()
        body = page.locator('#report-content')
        expect(body).to_contain_text('1 января 1990 г.')
        expect(body).to_contain_text('21 / 42')
        text = body.inner_text()
        page.locator('nav [data-route=diary]').click()
        return text

    first = report()
    page.context.set_offline(True)
    page.reload()
    dates.nth(5).click()
    for location in ['Веко', 'Кисть']:
        page.locator('[data-action=edema]').click()
        page.locator('#edema-form [name=location]').fill(location)
        page.locator('#edema-form [type=submit]').click()
        expect(page.locator('#overlay')).to_be_hidden()
    page.locator('[data-action=intake]').click()
    intake.locator('[name=drug]').fill('Препарат Б')
    intake.locator('[name=status]').select_option('skipped')
    intake.locator('[type=submit]').click()
    expect(page.locator('#overlay')).to_be_hidden()
    after = read(page)
    assert before['days'] == after['days'] and before['assessments'] == after['assessments']
    for table in ['edema', 'intakes']:
        assert len(after[table]) == 2 and all(row['date'] == yesterday for row in after[table])
    second = report()
    marker = 'Все записи выбранного периода'
    assert marker in first and first.split(marker)[0] == second.split(marker)[0]
    for item in ['Веко', 'Кисть', 'Препарат А — применён', 'Препарат Б — пропущен']:
        assert second.count(item) == 1, item
    page.locator('[data-week-records]').click()
    expect(page.locator('#history-title')).to_be_focused()
    page.locator('[data-table=days][data-action=edit]').first.click()
    expect(page.locator('#daily-title')).to_be_focused()
    page.locator('nav [data-route=control]').click()
    page.locator('[data-action=questionnaire][data-id=uas7]').click()
    expect(page.locator('nav [data-route=diary]')).to_have_attribute('aria-current', 'page')
    expect(page.locator('#daily-title')).to_be_focused()


if __name__ == '__main__':
    root = Path(__file__).resolve().parents[1]
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=root)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH', '/usr/bin/chromium'))
                page = browser.new_page(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
                check(page, f'http://127.0.0.1:{server.server_port}/')
                browser.close()
        finally:
            server.shutdown()
    print('PASS: weekly scores and report, separate events, date-specific drafts, navigation and offline')
