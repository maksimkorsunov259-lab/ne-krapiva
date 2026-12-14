"""Check sticky controls, enlarged text, and add action on a long list."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

app = os.getenv('APP_NAME', Path(__file__).resolve().parents[1].name)
url = os.getenv('APP_URL', f'http://127.0.0.1:8055/{app}/')
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH', '/usr/bin/chromium'))
    page = browser.new_page(viewport={'width': 320, 'height': 640}, is_mobile=True,
                            has_touch=True, locale='ru-RU')
    page.goto(url)
    bar = page.locator('.family-topbar, .sticky')
    picker = bar.locator('.family-patient-row')
    patients = picker.locator('button')
    edit = bar.locator('.family-profile-link')
    nav = bar.locator('.family-nav')
    expect(patients).to_be_enabled()
    nav.locator('button').last.click()
    page.evaluate('navigator.serviceWorker.ready')
    for scale in [100, 150, 200]:
        page.evaluate("""scale => {
            scrollTo(0,0);
            document.documentElement.style.setProperty('-webkit-text-size-adjust', scale+'%', 'important')
        }""", scale)
        expect(edit).to_be_visible()
        expect(patients).to_have_css('font-size', f'{16 * scale // 100}px')
        if scale > 100:
            expect(page.locator('body.family-large-text')).to_have_count(1)
        expect(page.locator('.family-header .family-title')).to_be_in_viewport()
        assert page.evaluate("""() => {
            const rect = sel => document.querySelector(sel).getBoundingClientRect();
            const q = rect('.family-qr'), t = rect('.family-header .family-title');
            return (t.right <= q.left || t.top >= q.bottom) &&
              [...document.querySelectorAll('.family-help-button')].every(b =>
                b.getBoundingClientRect().left >= 0 && b.getBoundingClientRect().right <= innerWidth);
        }""")
        full = bar.bounding_box()['height']
        active = picker.locator('select').input_value()
        page.evaluate('scrollTo(0, 1100)')
        expect(edit).to_be_hidden()
        assert bar.bounding_box()['height'] < full - 60
        expect(picker.locator('select')).to_have_value(active)
        expect(patients).to_be_in_viewport(ratio=1)
        expect(nav).to_be_in_viewport(ratio=1)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        patients.click()
        dialog = page.locator('dialog.family-patients-dialog')
        expect(dialog).to_be_visible()
        # Extend the rendered list without creating any profiles in storage.
        items = dialog.locator('.family-patients-list')
        items.evaluate("""list => {
            for (let i = 0; i < 15; i++) {
                const row = document.createElement('article');
                row.className = 'family-patients-card';
                row.textContent = 'Тестовый пациент ' + i;
                list.appendChild(row);
            }
        }""")
        add = dialog.get_by_role('button', name='Добавить пациента', exact=True)
        expect(add).to_be_in_viewport(ratio=1)
        y = add.bounding_box()['y']
        assert items.evaluate('list => {list.scrollTop=list.scrollHeight;return list.scrollTop > 0}')
        assert abs(y - add.bounding_box()['y']) < 1
        expect(add).to_be_in_viewport(ratio=1)
        assert dialog.evaluate('d=>d.scrollWidth<=d.clientWidth')
        dialog.get_by_role('button', name='← Вернуться').click()
        expect(dialog).to_be_hidden()
    page.evaluate('scrollTo(0,0)')
    expect(edit).to_be_visible()
    browser.close()
