"""Mobile interaction tests for medicines, quantities, factors and the report."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def check(page, url):
    page.goto(url)
    page.evaluate('navigator.serviceWorker.ready')
    page.get_by_role('button', name='Создать профиль пациента').tap()
    form = page.locator('#profile-form')
    form.locator('[name=name]').fill('Тест')
    form.locator('[name=dob]').fill('1990-01-01')
    form.locator('[name=respondent]').select_option('self')
    for key in ['wheals', 'itch', 'recurrentEdema']:
        form.locator(f'[name={key}]').select_option('yes')
    form.locator('[name=confirmed]').check()
    form.locator('[name=diagnoses][value=csu]').check()
    form.locator('[type=submit]').tap()

    def tap(selector):
        page.locator(selector).first.tap()

    def read():
        return page.evaluate("async()=>await (await import('./src/storage.js')).read()")

    def pick(field, label, value=None):
        tap(f'#suggest-{field} + button')
        page.locator(f'#suggest-{field}-list').get_by_role('option', name=label, exact=True).tap()
        expect(page.locator(f'#suggest-{field}')).to_have_value(value or label)

    dialog = page.locator('#overlay')
    report = page.locator('.family-calendar button[data-route=report]')
    expect(report).to_have_count(1)
    expect(report).to_have_text('Отчёт для врача')
    assert page.locator('[data-route=report]').count() == 1
    assert report.bounding_box()['height'] >= 44
    tap('nav [data-route=control]')
    for abbreviation, phrase in [
        ('UAS7', 'волдырей'), ('AAS7', 'тяжесть отёков'), ('AAS28', 'тяжесть отёков'),
        ('UCT', 'крапивница под контролем'), ('AECT (4 недели)', 'отёки под контролем'),
        ('AECT (3 месяца)', 'отёки под контролем'), ('AE-QoL', 'качество жизни')
    ]:
        heading = page.locator('#main .entry h3').filter(has_text=abbreviation)
        expect(heading).to_contain_text(phrase)
    page.context.set_offline(True)
    page.reload()
    tap('[data-action=intake]')
    intake = page.locator('#intake-form')
    drug = intake.locator('[name=drug]')
    quantity = intake.locator('[name=amount]')
    unit = intake.locator('[name=unit]')
    for el in [drug, quantity, unit]:
        expect(el).to_have_value('')
    tap('#suggest-drug + button')
    group = dialog.locator('.other-medicines')
    expect(group).to_contain_text('Омализумаб')
    expect(group).to_contain_text('Метотрексат')
    page.keyboard.press('Escape')
    expect(dialog).to_be_visible()
    expect(drug).to_have_attribute('aria-expanded', 'false')
    drug.fill('билас')
    drug.press('ArrowDown')
    drug.press('Enter')
    expect(drug).to_have_value('Биластин')
    expect(quantity).to_have_value('')
    expect(unit).to_have_value('')
    expect(dialog).to_be_visible()
    pick('drug', 'Омализумаб')
    # Check that the control allows a name and dose outside the fixed suggestions.
    drug.fill('Тестовое назначение')
    intake.locator('[name=status]').select_option('taken')
    pick('amount', '0,5')
    pick('unit', 'Таблетки', 'табл.')
    intake.locator('[name=status]').select_option('skipped')
    expect(quantity).to_be_disabled()
    expect(unit).to_be_disabled()
    for button in intake.locator('.intake-quantity button').all():
        expect(button).to_be_disabled()
    intake.locator('[name=status]').select_option('taken')
    quantity.fill('0,375')
    unit.fill('мерной ложки')
    tap('#overlay [data-action=close]')
    expect(dialog).to_be_hidden()
    page.reload()
    tap('[data-action=intake]')
    expect(drug).to_have_value('Тестовое назначение')
    expect(quantity).to_have_value('0,375')
    expect(unit).to_have_value('мерной ложки')
    tap('#intake-form [type=submit]')
    expect(dialog).to_be_hidden()
    tap('[data-table=intakes][data-action=edit]')
    expect(quantity).to_have_value('0,375')
    pick('drug', 'Цетиризин')
    pick('amount', '2,5')
    pick('unit', 'Миллилитры (мл)', 'мл')
    tap('#intake-form [type=submit]')
    expect(dialog).to_be_hidden()
    page.get_by_role('button', name='Раздражители', exact=True).tap()
    expect(page.locator('#dialog-title')).to_have_text('Раздражители')
    pick('name', 'Давление одежды или ремня')
    page.locator('#factor-form [name=outcome]').select_option('yes')
    tap('#factor-form [type=submit]')
    expect(dialog).to_be_hidden()
    expect(page.locator('#main .entry h3').filter(has_text='Возможный раздражитель')).to_have_count(1)
    tap('nav [data-route=factors]')
    expect(page.locator('#main h2')).to_have_text('Возможные раздражители')
    expect(page.locator('main')).to_contain_text('Давление одежды или ремня')
    tap('[data-action=factor]')
    page.locator('#factor-form [name=name]').fill('Свой вариант <текст>')
    tap('#factor-form [type=submit]')
    expect(dialog).to_be_hidden()
    state = read()
    assert len(state['intakes']) == 1
    row = state['intakes'][0]
    assert (row['drug'], row['amount'], row['unit']) == ('Цетиризин', '2,5', 'мл')
    assert len(state['factors']) == 2 and not state['days'] and not state['assessments']
    tap('nav [data-route=diary]')
    report.tap()
    body = page.locator('#report-content')
    expect(body.get_by_role('heading', name='Возможные раздражители', exact=True)).to_be_visible()
    for text in ['Цетиризин — применён, 2,5 мл', 'Давление одежды или ремня', 'Свой вариант <текст>']:
        expect(body).to_contain_text(text)
    expect(page.locator('#range-form')).to_be_visible()
    assert not page.evaluate('document.documentElement.scrollWidth>innerWidth')

    # The pinned dialog header must leave room for options at the largest font scale.
    tap('nav [data-route=diary]')
    page.set_viewport_size({'width': 320, 'height': 720})
    page.evaluate("""document.documentElement.style.setProperty('-webkit-text-size-adjust','200%','important')""")
    page.wait_for_selector('body.family-large-text')
    tap('[data-action=intake]')
    pick('drug', 'Биластин')
    pick('unit', 'Миллиграммы (мг)', 'мг')
    assert dialog.evaluate('d=>d.scrollWidth<=d.clientWidth')
    tap('#overlay [data-action=close]')
    tap('[data-action=factor]')
    pick('name', 'Холодный воздух')
    assert dialog.evaluate('d=>d.scrollWidth<=d.clientWidth')


if __name__ == '__main__':
    root = Path(__file__).resolve().parents[1]
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=root)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH', '/usr/bin/chromium'))
                page = browser.new_page(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
                errors = []
                page.on('pageerror', lambda e: errors.append(str(e)))
                check(page, f'http://127.0.0.1:{server.server_port}/')
                assert not errors, errors
                browser.close()
        finally:
            server.shutdown()
    print('PASS: mobile lists, custom values, drafts, editing, offline, factors, scale labels and report')
