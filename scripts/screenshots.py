"""README screenshots and the two-device demo GIF, taken from a running Halaqa web app.

  python scripts/screenshots.py [base_url] [out_dir]

Defaults: https://halaqa-notes.fourat750.workers.dev and docs/. Needs `pip install playwright pillow`.
Every run starts from fresh, empty browser profiles with demo names, so no real data is captured.
"""
import io
import sys
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'https://halaqa-notes.fourat750.workers.dev').rstrip('/')
OUT = Path(sys.argv[2] if len(sys.argv) > 2 else 'docs')
OUT.mkdir(parents=True, exist_ok=True)
PHONE = dict(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)


def launch(p):
    try:
        return p.chromium.launch()
    except Exception:
        return p.chromium.launch(channel='chrome')


def onboard(page, name, arabic=False):
    page.goto(BASE + '/')
    page.wait_for_selector('input', timeout=60_000)
    page.wait_for_timeout(1200)
    if arabic:
        page.get_by_text('العربية', exact=True).first.click()
        page.wait_for_timeout(600)
    page.locator('input').first.fill(name)
    page.keyboard.press('Enter')
    page.wait_for_timeout(4500)


def shot(page, name):
    page.wait_for_timeout(900)
    page.screenshot(path=str(OUT / f'{name}.png'))
    print('wrote', name)


def open_sample_note(page):
    page.get_by_text('Cell biology', exact=False).first.click()
    page.wait_for_selector('.ProseMirror', timeout=30_000)
    page.wait_for_timeout(2500)


def still_screens(p, browser):
    # Dark, English: home, editor, review, stats.
    ctx = browser.new_context(color_scheme='dark', locale='en-US', **PHONE)
    page = ctx.new_page()
    onboard(page, 'Fourat')
    shot(page, 'home')
    open_sample_note(page)
    shot(page, 'editor')
    page.goto(BASE + '/session')
    page.wait_for_timeout(3500)
    page.keyboard.press('Space')
    page.wait_for_timeout(1500)
    shot(page, 'review')
    for _ in range(3):
        page.keyboard.press('3')
        page.wait_for_timeout(700)
        page.keyboard.press('Space')
        page.wait_for_timeout(700)
    page.goto(BASE + '/you')
    page.wait_for_timeout(3500)
    shot(page, 'stats')
    ctx.close()

    # Light editor.
    ctx = browser.new_context(color_scheme='light', locale='en-US', **PHONE)
    page = ctx.new_page()
    onboard(page, 'Sara')
    open_sample_note(page)
    shot(page, 'editor-light')
    ctx.close()

    # Arabic interface.
    ctx = browser.new_context(color_scheme='dark', locale='ar', **PHONE)
    page = ctx.new_page()
    onboard(page, 'أمل', arabic=True)
    shot(page, 'home-ar')
    ctx.close()


def two_devices(p, browser):
    a_ctx = browser.new_context(color_scheme='dark', locale='en-US', **PHONE)
    a = a_ctx.new_page()
    onboard(a, 'Fourat')
    secret = a.evaluate("[...window.__halaqa.sessions.values()][0].ref.secret")
    b_ctx = browser.new_context(color_scheme='light', locale='en-US', **PHONE)
    b = b_ctx.new_page()
    b.goto(f'{BASE}/join#k={secret}&n=My%20study%20notes')
    b.wait_for_selector('input', timeout=60_000)
    b.wait_for_timeout(1200)
    b.locator('input').first.fill('Amal')
    b.keyboard.press('Enter')
    b.wait_for_timeout(6000)
    open_sample_note(a)
    open_sample_note(b)

    def to_paragraph_end(page):
        # Click the last line of the first paragraph, then End: lands at the end of the paragraph.
        p = page.locator('.ProseMirror p').first
        box = p.bounding_box()
        p.click(position={'x': box['width'] - 4, 'y': box['height'] - 6})
        page.keyboard.press('End')

    frames = []
    durations = []

    def frame(hold=1):
        left = Image.open(io.BytesIO(a.screenshot(scale='css')))
        right = Image.open(io.BytesIO(b.screenshot(scale='css')))
        gap = 16
        canvas = Image.new('RGB', (left.width + right.width + gap * 3, left.height + gap * 2), (31, 107, 85))
        canvas.paste(left, (gap, gap))
        canvas.paste(right, (left.width + gap * 2, gap))
        frames.append(canvas.convert('P', palette=Image.ADAPTIVE, colors=128))
        durations.append(260 * hold)

    frame(4)
    # Amal (right, light) types; Fourat (left, dark) sees it live with her caret.
    to_paragraph_end(b)
    for chunk in [' Amal', ': see', ' p. 42', ' for the', ' diagram.']:
        b.keyboard.type(chunk, delay=40)
        a.wait_for_timeout(350)
        frame()
    frame(4)
    # Fourat answers in Arabic.
    to_paragraph_end(a)
    for chunk in [' شكرًا', ' يا', ' أمل!']:
        a.keyboard.type(chunk, delay=40)
        b.wait_for_timeout(350)
        frame()
    frame(8)
    frames[0].save(OUT / 'two-devices.gif', save_all=True, append_images=frames[1:], duration=durations, loop=0, optimize=True)
    print('wrote two-devices.gif', len(frames), 'frames')
    a_ctx.close()
    b_ctx.close()


with sync_playwright() as p:
    browser = launch(p)
    which = sys.argv[3] if len(sys.argv) > 3 else 'all'
    if which in ('all', 'stills'):
        still_screens(p, browser)
    if which in ('all', 'gif'):
        two_devices(p, browser)
    browser.close()
