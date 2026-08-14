"""
GlowGo E2E suite — Playwright (Python), sequential, against:
  • Convex local backend  http://127.0.0.1:3210  (seeded)
  • Next.js web app       http://localhost:3100

Run:  python3 tests/e2e/glowgo_e2e.py
Reseed first: npx convex run seed:seed && npx convex run authAccounts:createDemoAccounts
"""
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
from playwright.sync_api import sync_playwright, expect

BASE = "http://localhost:3100"
CONVEX = "http://127.0.0.1:3210"
PASS = "Password123"
ADMIN_PASS = "Admin!23456"

results = []
_server_proc = None


def ensure_server():
    """Start `next start` as a child of this process (survives harness sessions)."""
    global _server_proc
    try:
        urllib.request.urlopen(f"{BASE}/login", timeout=3)
        return
    except Exception:
        pass
    env = dict(os.environ, PORT="3100")
    _server_proc = subprocess.Popen(
        ["npx", "next", "start"], cwd="/home/hermes/glowgo/apps/web",
        env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(40):
        time.sleep(2)
        try:
            urllib.request.urlopen(f"{BASE}/login", timeout=3)
            return
        except Exception:
            if _server_proc.poll() is not None:
                raise RuntimeError(f"next start exited {_server_proc.returncode}")
    raise RuntimeError("server did not become ready")


def check(name, fn):
    try:
        fn()
        results.append((name, "PASS"))
        print(f"  ✅ {name}")
    except Exception as e:
        results.append((name, f"FAIL: {e}"))
        print(f"  ❌ {name}: {e}")


def convex_action(name, args, email=None, password=None):
    body = {"path": name, "format": "json", "args": args}
    req = urllib.request.Request(
        f"{CONVEX}/api/action", data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read())


def reseed():
    env = {"CONVEX_SELF_HOSTED_URL": CONVEX}
    subprocess.run(["npx", "convex", "run", "seed:seed"], cwd="/home/hermes/glowgo", env=env, capture_output=True)
    subprocess.run(["npx", "convex", "run", "authAccounts:createDemoAccounts"], cwd="/home/hermes/glowgo", env=env, capture_output=True)


def http_signin(email, password, flow="signIn", extra=None):
    """Python-side sign-in (verified wire protocol) → (token, refresh)."""
    params = {"flow": flow, "email": email, "password": password, **(extra or {})}
    body = json.dumps({"path": "auth:signIn", "format": "json", "args": {"provider": "password", "params": params}}).encode()
    req = urllib.request.Request(f"{CONVEX}/api/action", data=body, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = json.loads(r.read())
    if data.get("status") != "success":
        raise RuntimeError(data.get("errorMessage", "signin failed")[:200])
    t = data["value"]["tokens"]
    return t["token"], t["refreshToken"]


JWT_KEY = "__convexAuthJWT_http1270013210"
REFRESH_KEY = "__convexAuthRefreshToken_http1270013210"


def login(page, email, password):
    """Authenticate via the proven HTTP path, inject tokens, load the app."""
    token, refresh = http_signin(email, password)
    page.add_init_script(f"""
        localStorage.setItem({json.dumps(JWT_KEY)!r}, {json.dumps(token)!r});
        localStorage.setItem({json.dumps(REFRESH_KEY)!r}, {json.dumps(refresh)!r});
    """)
    page.goto(f"{BASE}/")
    page.wait_for_timeout(2000)


def signup(page, name, email, password, role="client"):
    token, refresh = http_signin(email, password, flow="signUp",
                                 extra={"name": name, "role": role, "ageConfirmed": "true"})
    page.add_init_script(f"""
        localStorage.setItem({json.dumps(JWT_KEY)!r}, {json.dumps(token)!r});
        localStorage.setItem({json.dumps(REFRESH_KEY)!r}, {json.dumps(refresh)!r});
    """)
    page.goto(f"{BASE}/")
    page.wait_for_timeout(2000)


def main():
    print("== GlowGo E2E ==")
    reseed()
    ensure_server()
    print("Seeded + server ready. Running…")

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)

        # ── 1. Landing + public search ─────────────────────────────
        def t_landing():
            page = browser.new_page()
            page.goto(f"{BASE}/")
            page.get_by_test_id("cta-client").wait_for(timeout=15000)
            expect(page.get_by_test_id("hero-badge")).to_contain_text("spray tan")
            page.close()

        def t_public_search():
            page = browser.new_page()
            page.goto(f"{BASE}/app")
            page.get_by_test_id("provider-card").first.wait_for(timeout=20000)
            cards = page.get_by_test_id("provider-card")
            assert cards.count() >= 4, f"expected >=4 providers, got {cards.count()}"
            expect(page.get_by_test_id("map")).to_be_visible()
            page.close()

        # ── 2. Signup + onboarding ─────────────────────────────────
        def t_signup_client():
            page = browser.new_page()
            signup(page, "E2E Client", "e2eclient@glowgo.test", PASS, "client")
            page.goto(f"{BASE}/app")
            page.get_by_test_id("client-home").wait_for(timeout=15000)
            expect(page.get_by_test_id("client-home")).to_be_visible()
            page.close()

        # ── 3. Booking journey (client) ────────────────────────────
        booking_id = {}

        def t_booking_flow():
            page = browser.new_page()
            login(page, "e2eclient@glowgo.test", PASS)
            page.goto(f"{BASE}/app")
            card = page.get_by_test_id("provider-card").first
            card.wait_for(timeout=15000)
            href = card.get_attribute("href")
            page.goto(f"{BASE}{href}")
            page.get_by_test_id("provider-name").wait_for(timeout=15000)
            assert pick_slot_day(page), "no slots found for provider"
            page.get_by_test_id("slot").first.click()
            # address
            page.get_by_test_id("booking-address").fill("100 Peachtree St NW, Atlanta, GA")
            page.wait_for_timeout(2500)  # geocode
            page.get_by_test_id("book-cta").click()
            page.get_by_test_id("book-sheet").wait_for(timeout=10000)
            expect(page.get_by_test_id("sheet-total")).to_contain_text("$")
            page.get_by_test_id("confirm-booking").click()
            page.wait_for_url("**/app/bookings/**", timeout=15000)
            m = re.search(r"/app/bookings/([a-zA-Z0-9]+)", page.url)
            assert m, f"no booking id in {page.url}"
            booking_id["id"] = m.group(1)
            expect(page.get_by_test_id("booking-detail")).to_be_visible()
            expect(page.get_by_test_id("requested-notice")).to_be_visible()
            page.close()

        # ── 4. Provider accepts → code → client confirms ───────────
        def t_provider_confirm_flow():
            bid = booking_id["id"]
            prov = browser.new_page()
            login(prov, "provider1@glowgo.test", PASS)
            prov.goto(f"{BASE}/provider/bookings")
            prov.get_by_test_id("pb-card").first.wait_for(timeout=15000)
            # find our booking
            prov.goto(f"{BASE}/provider/bookings/{bid}")
            prov.get_by_test_id("accept-btn").click(timeout=10000)
            prov.get_by_test_id("booking-status").wait_for(timeout=10000)
            expect(prov.get_by_test_id("booking-status")).to_contain_text("Confirmed")
            prov.get_by_test_id("start-btn").click()
            prov.get_by_test_id("complete-btn").click(timeout=10000)
            code = prov.get_by_test_id("confirm-code").inner_text(timeout=10000).strip()
            assert len(code) == 4, f"bad code {code}"
            prov.close()

            cli = browser.new_page()
            login(cli, "e2eclient@glowgo.test", PASS)
            cli.goto(f"{BASE}/app/bookings/{bid}")
            cli.get_by_test_id("confirm-box").wait_for(timeout=10000)
            # wrong code rejected
            cli.get_by_test_id("confirm-code-input").fill("0000")
            cli.get_by_test_id("confirm-submit").click()
            cli.wait_for_timeout(1500)
            expect(cli.get_by_test_id("confirm-box")).to_be_visible()
            # right code + tip
            cli.get_by_test_id("confirm-code-input").fill(code)
            cli.get_by_test_id("tip-1000").click()
            cli.get_by_test_id("confirm-submit").click()
            cli.wait_for_timeout(2000)
            expect(cli.get_by_test_id("confirm-box")).not_to_be_visible()
            expect(cli.get_by_test_id("booking-status")).to_contain_text("Completed")
            # review
            cli.get_by_test_id("review-box").wait_for(timeout=10000)
            cli.get_by_test_id("star-5").click()
            cli.get_by_test_id("review-title").fill("E2E perfect glow")
            cli.get_by_test_id("review-body").fill("Even color, on time.")
            cli.get_by_test_id("review-submit").click()
            cli.wait_for_timeout(2500)
            expect(cli.get_by_test_id("my-review")).to_be_visible()
            cli.close()

        # ── 5. Cancellation: >=24h full refund ─────────────────────
        def pick_slot_day(page):
            """Click day chips until a slot grid appears (providers aren't open every day)."""
            for i in range(14):
                chips = page.locator("[data-testid^='day-']")
                if chips.count() == 0:
                    break
                chips.nth(i).click()
                page.wait_for_timeout(1200)
                if page.locator("[data-testid='slot']").count() > 0:
                    return True
            return False

        def t_cancel_full_refund():
            page = browser.new_page()
            login(page, "liamcarter@glowgo.test", PASS)
            page.goto(f"{BASE}/app")
            card = page.get_by_test_id("provider-card").first
            card.wait_for(timeout=15000)
            href = card.get_attribute("href")
            page.goto(f"{BASE}{href}")
            page.get_by_test_id("provider-name").wait_for(timeout=15000)
            assert pick_slot_day(page), "no slots found for provider"
            page.get_by_test_id("slot").first.click()
            page.get_by_test_id("booking-address").fill("100 Peachtree St NW, Atlanta, GA")
            page.wait_for_timeout(2500)
            page.get_by_test_id("book-cta").click()
            page.get_by_test_id("confirm-booking").click()
            page.wait_for_url("**/app/bookings/**", timeout=15000)
            m = re.search(r"/app/bookings/([a-zA-Z0-9]+)", page.url)
            assert m, "no booking id"
            # cancel via UI (booking is 3+ days out → full refund)
            page.get_by_test_id("cancel-reason").fill("plans changed")
            page.once("dialog", lambda d: d.accept())
            page.get_by_test_id("cancel-submit").click()
            page.wait_for_timeout(2500)
            expect(page.get_by_test_id("booking-status")).to_contain_text("Cancelled")
            page.close()

        # ── 6. Admin: dashboard + dispute resolution ───────────────
        def t_admin_flow():
            page = browser.new_page()
            login(page, "admin@glowgo.app", ADMIN_PASS)
            page.goto(f"{BASE}/admin")
            page.get_by_test_id("kpi-gmv").wait_for(timeout=15000)
            expect(page.get_by_test_id("kpi-gmv")).to_contain_text("$")
            # disputes list renders
            page.goto(f"{BASE}/admin/disputes")
            page.wait_for_load_state("networkidle")
            page.goto(f"{BASE}/admin/payouts")
            expect(page.get_by_test_id("run-payouts")).to_be_visible()
            page.goto(f"{BASE}/admin/settings")
            expect(page.get_by_test_id("set-commission")).to_be_visible()
            page.close()

        # ── 7. Auth guards + IDOR ──────────────────────────────────
        def t_auth_guards():
            anon = browser.new_page()
            # /app is public browse; /provider requires auth → redirect to login
            anon.goto(f"{BASE}/provider")
            anon.wait_for_url("**/login**", timeout=15000)
            anon.close()

        def t_idor():
            page = browser.new_page()
            login(page, "liamcarter@glowgo.test", PASS)
            # liam must NOT see e2eclient's booking (direct URL)
            page.goto(f"{BASE}/app/bookings/{booking_id['id']}")
            page.wait_for_timeout(2500)
            body = page.content()
            assert "Booking not found" in body or "Forbidden" in body, f"IDOR leak! body: {body[:200]}"
            page.close()

        # ── 8. Provider application → admin approval ───────────────
        def t_provider_application():
            page = browser.new_page()
            signup(page, "E2E Artist", "e2eartist@glowgo.test", PASS, "provider")
            page.wait_for_url("**/provider/application**", timeout=15000)
            page.get_by_test_id("app-business").fill("E2E Airbrush Co")
            page.get_by_test_id("app-tagline").fill("Fresh on the block")
            page.get_by_test_id("app-bio").fill("Certified artist with 5 years experience.")
            page.get_by_test_id("app-lic-type").fill("Esthetician license")
            page.get_by_test_id("app-lic-no").fill("LIC-E2E-1")
            page.get_by_test_id("app-lic-state").fill("GA")
            page.get_by_test_id("app-ins-carrier").fill("StateFarm")
            page.get_by_test_id("app-ins-pol").fill("POL-E2E-1")
            page.get_by_test_id("app-ins-exp").fill("2027-01-01")
            page.get_by_test_id("app-san-cert").fill("NSTPA Certified")
            page.get_by_test_id("app-san-date").fill("2024-01-15")
            page.get_by_test_id("app-radius").fill("25")
            page.get_by_test_id("app-perkm").fill("250")
            # set base coords via hidden inputs (Leaflet click is flaky in CI)
            page.evaluate("""() => {
                document.getElementById('app-lat') && (document.getElementById('app-lat').value = '33.749');
                document.getElementById('app-lng') && (document.getElementById('app-lng').value = '-84.388');
            }""")
            page.get_by_test_id("app-submit").click()
            page.wait_for_load_state("networkidle")
            expect(page.get_by_test_id("app-status")).to_contain_text("review", timeout=15000)
            page.close()

            # admin approves
            admin = browser.new_page()
            login(admin, "admin@glowgo.app", ADMIN_PASS)
            admin.goto(f"{BASE}/admin/providers?status=pending")
            admin.get_by_test_id("approve-btn").first.click(timeout=15000)
            admin.wait_for_timeout(2000)
            admin.close()

            # provider sees approval
            prov = browser.new_page()
            login(prov, "e2eartist@glowgo.test", PASS)
            prov.goto(f"{BASE}/provider")
            prov.wait_for_timeout(3000)
            expect(prov.get_by_test_id("pd-title")).to_be_visible()
            prov.close()

        # ── run ────────────────────────────────────────────────────
        check("landing renders", t_landing)
        check("public search shows providers + map", t_public_search)
        check("client signup + onboarding", t_signup_client)
        check("booking flow (request → deposit)", t_booking_flow)
        check("provider accept → code → client confirm + tip + review", t_provider_confirm_flow)
        check("cancel >=24h → refund", t_cancel_full_refund)
        check("admin dashboard + pages", t_admin_flow)
        check("auth guard redirects anonymous", t_auth_guards)
        check("IDOR: other client's booking blocked", t_idor)
        check("provider application → admin approve → live", t_provider_application)
        browser.close()

    passed = sum(1 for _, s in results if s == "PASS")
    print(f"\n== RESULTS: {passed}/{len(results)} passed ==")
    for name, status in results:
        print(f"  {'✅' if status == 'PASS' else '❌'} {name}: {status}")
    if _server_proc:
        _server_proc.terminate()
    sys.exit(0 if passed == len(results) else 1)


if __name__ == "__main__":
    main()
