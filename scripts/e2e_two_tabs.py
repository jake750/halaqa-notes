"""End-to-end: two devices (separate browser profiles) share a group through a real sync server.

  python scripts/e2e_two_tabs.py [base_url]

Checks, in a real browser:
  - an invite link opened before onboarding lands the new member in the group (not on Home)
  - typing on one device appears on the other, both ways
  - the other person's caret (with their name) and their selection are drawn
  - the server acknowledges every edit ("unsynced" clears)
Fresh, empty profiles with demo names only; exits non-zero on the first failure.
Needs `pip install playwright` and `python -m playwright install chromium`.
"""
import sys
import time

from playwright.sync_api import Page, sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8080').rstrip('/')
TIMEOUT = 30_000


def wait_until(page: Page, js: str, what: str, timeout_ms: int = TIMEOUT) -> None:
    deadline = time.time() + timeout_ms / 1000
    while time.time() < deadline:
        if page.evaluate(js):
            return
        page.wait_for_timeout(250)
    raise AssertionError(f'timed out waiting for: {what}')


def onboard(page: Page, name: str) -> None:
    page.wait_for_selector('input', timeout=90_000)
    page.wait_for_timeout(800)
    page.locator('input').first.fill(name)
    page.keyboard.press('Enter')


def open_note(page: Page, title: str) -> None:
    # Screens lower in the stack stay mounted (hidden), so match only what is on screen.
    page.locator(f'text={title} >> visible=true').first.click(timeout=TIMEOUT)
    page.wait_for_selector('.ProseMirror', timeout=TIMEOUT)
    page.wait_for_timeout(1200)


def type_at_end_of_first_paragraph(page: Page, text: str) -> None:
    p = page.locator('.ProseMirror p').first
    box = p.bounding_box()
    assert box, 'no paragraph to type in'
    page.mouse.click(box['x'] + box['width'] - 4, box['y'] + box['height'] - 6)
    page.keyboard.press('End')
    page.keyboard.type(text, delay=15)


def main() -> None:
    errors: list[str] = []
    with sync_playwright() as p:
        try:
            browser = p.chromium.launch()
        except Exception:  # no bundled Chromium locally: use the installed Chrome
            browser = p.chromium.launch(channel='chrome')
        a_ctx = browser.new_context(locale='en-US', viewport={'width': 1100, 'height': 800})
        b_ctx = browser.new_context(locale='en-US', viewport={'width': 1100, 'height': 800})
        a = a_ctx.new_page()
        b = b_ctx.new_page()
        for page, who in ((a, 'A'), (b, 'B')):
            page.on('console', lambda m, who=who: m.type == 'error' and errors.append(f'{who}: {m.text}'))
            page.on('pageerror', lambda e, who=who: errors.append(f'{who}: {e}'))

        # Device A: first run creates a group with the sample note.
        a.goto(BASE + '/')
        onboard(a, 'Amal')
        wait_until(a, 'window.__halaqa && window.__halaqa.sessionList.length === 1', 'A has its first group')
        secret = a.evaluate('window.__halaqa.sessionList[0].ref.secret')
        group_id = a.evaluate('window.__halaqa.sessionList[0].id')
        wait_until(a, 'window.__halaqa.sessionList[0].status.state === "synced"', 'A connected to the sync server')
        print('A: onboarded and synced')

        # Device B opens the invite before having a name: welcome first, then straight into the group.
        b.goto(f'{BASE}/join#k={secret}&n=My%20study%20notes')
        onboard(b, 'Badr')
        b.wait_for_url(f'**/group/{group_id}', timeout=TIMEOUT)
        assert '#k=' not in b.url, 'the invite key stayed in the address bar'
        print('B: joined from the invite and landed in the group')

        open_note(a, 'Cell biology')
        open_note(b, 'Cell biology')

        type_at_end_of_first_paragraph(b, ' E2E-from-B')
        wait_until(a, "document.querySelector('.ProseMirror').innerText.includes('E2E-from-B')", "B's words on A")
        type_at_end_of_first_paragraph(a, ' E2E-from-A')
        wait_until(b, "document.querySelector('.ProseMirror').innerText.includes('E2E-from-A')", "A's words on B")
        print('live edits flow both ways')

        wait_until(a, "[...document.querySelectorAll('.hq-caret-label')].some(e => e.textContent === 'Badr')", "B's named caret on A")
        b.locator('.ProseMirror p').first.dblclick()
        wait_until(a, "document.querySelectorAll('.hq-remote-selection').length > 0", "B's selection on A")
        color = a.evaluate("getComputedStyle(document.querySelector('.hq-remote-selection')).backgroundColor")
        assert color not in ('rgba(0, 0, 0, 0)', 'transparent'), f'remote selection is invisible ({color})'
        print('remote caret and selection are drawn')

        for page, who in ((a, 'A'), (b, 'B')):
            wait_until(page, 'window.__halaqa.sessionList.every(s => !s.status.unsynced)', f'{who}: server acknowledged every edit')
        print('server acknowledged all edits on both devices')

        browser.close()
    # y-partyserver registers an `unload` handler, which Chrome now blocks and reports;
    # the app clears presence on `pagehide` instead. Anything else fails the run.
    real = [e for e in errors if 'favicon' not in e and 'unload is not allowed' not in e]
    if real:
        print('console errors:\n  ' + '\n  '.join(real[:20]))
        raise SystemExit(1)
    print('E2E passed')


if __name__ == '__main__':
    main()
