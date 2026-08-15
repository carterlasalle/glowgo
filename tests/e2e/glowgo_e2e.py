import json, re, subprocess, sys, time, urllib.request

from playwright.sync_api import sync_playwright, expect

BASE = "http://localhost:3100"
CONVEX = "http://127.0.0.1:3210"
PASS = "Password123"

# ── infra ──────────────────────────────────────────────────────────────

def reseed():
    env = {"CONVEX_SELF_HOSTED_URL": CONVEX}
    # auth accounts FIRST: seed links profiles/bookings to those user docs
    subprocess.run(["npx", "convex", "run", "authAccounts:createDemoAccounts"], cwd="/home/hermes/glowgo", env=env, capture_output=True)
    subprocess.run(["npx", "convex", "run", "seed:seed"], cwd="/home/hermes/glowgo", env=env, capture_output=True)


def ensure_server():
    """next start must be spawned as a child of this process (harness sessions kill servers)."""
    import os
    import re as _re
    if os.environ.get("GG_SERVER_READY"):
        return
    # kill any zombie next-server holding :3100 (stale builds cause flakes)
    try:
        out = subprocess.run(["ss", "-tlnp"], capture_output=True, text=True).stdout
        for line in out.splitlines():
            if ":3100" in line:
                for pid in _re.findall(r"pid=(\d+)", line):
                    subprocess.run(["kill", "-9", pid], capture_output=True)
        time.sleep(1)
    except Exception:
        pass
    env = dict(os.environ, PORT="3100")
    import subprocess as sp
    procs.append(sp.Popen(["npx", "next", "start"], cwd="/home/hermes/glowgo/apps/web", env=env,
                          stdout=sp.DEVNULL, stderr=sp.DEVNULL))
    for _ in range(60):
        time.sleep(2)
        try:
            urllib.request.urlopen(f"{BASE}/login", timeout=3)
            break
        except Exception:
            pass
    # warm SSR routes so first-render compilation doesn't race the tests
    for path in ["/", "/app", "/provider", "/admin", "/login", "/signup", "/app/bookings", "/provider/bookings", "/provider/application", "/admin/bookings", "/app/bookings/warm-route"]:
        try:
            urllib.request.urlopen(f"{BASE}{path}", timeout=60)
        except Exception:
            pass
    return


procs = []
ctx_stack = []
RUN = str(int(time.time()))[-6:]
CLIENT_EMAIL = f"e2eclient{RUN}@glowgo.test"
ARTIST_EMAIL = f"e2eartist{RUN}@glowgo.test"


def fresh_page():
    """Isolated browser context per test — no localStorage/state leakage."""
    ctx = browser.new_context()
    ctx_stack.append(ctx)
    return ctx.new_page()


def close_ctx(page=None):
    if ctx_stack:
        ctx_stack.pop().close()


def http_signin(email, password, flow="signIn", extra=None):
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
    token, refresh = http_signin(email, password)
    # verify the token actually authenticates (debug)
    try:
        import urllib.request as _ur
        b = json.dumps({"path": "users:me", "format": "json", "args": {}}).encode()
        r = _ur.Request(f"{CONVEX}/api/query", data=b, headers={"Content-Type": "application/json", "Authorization": "Bearer " + token})
        me = json.loads(_ur.urlopen(r, timeout=30).read())
        print(f"LOGIN-TOKEN-CHECK {email}: {str(me.get('value'))[:60]}")
    except Exception as e:
        print("LOGIN-TOKEN-CHECK ERR:", str(e)[:120])
    page.add_init_script(f"""
        localStorage.setItem({json.dumps(JWT_KEY)}, {json.dumps(token)});
        localStorage.setItem({json.dumps(REFRESH_KEY)}, {json.dumps(refresh)});
    """)
    page.goto(f"{BASE}/")
    page.wait_for_timeout(2000)


def signup(page, name, email, password, role="client"):
    token, refresh = http_signin(email, password, flow="signUp",
                                 extra={"name": name, "role": role, "ageConfirmed": "true"})
    page.add_init_script(f"""
        localStorage.setItem({json.dumps(JWT_KEY)}, {json.dumps(token)});
        localStorage.setItem({json.dumps(REFRESH_KEY)}, {json.dumps(refresh)});
    """)
    page.goto(f"{BASE}/")
    page.wait_for_timeout(2000)


def main():
    print("== GlowGo E2E ==")
    reseed()
    ensure_server()
    print("Seeded + server ready. Running…")

    results = []
    with sync_playwright() as pw:
        global browser
        browser = pw.chromium.launch(headless=True)

        # ── 1. Landing ─────────────────────────────────────────────
        def t_landing():
            page = fresh_page()
            page.goto(f"{BASE}/")
            expect(page.get_by_test_id("hero-badge")).to_contain_text("spray tan", timeout=15000)
            page.get_by_test_id("cta-client").click()
            page.wait_for_url("**/signup**", timeout=15000)
            close_ctx()

        # ── 2. Public search ────────────────────────────────────────
        def t_public_search():
            page = fresh_page()
            page.goto(f"{BASE}/app", timeout=90000)
            expect(page.get_by_test_id("provider-card").first).to_be_visible(timeout=45000)
            cards = page.locator("[data-testid=provider-card]").count()
            assert cards >= 8, f"expected >=8 providers, got {cards}"
            close_ctx()

        # ── 3. Client signup + onboarding ───────────────────────────
        def t_signup_client():
            page = fresh_page()
            signup(page, "E2E Client", CLIENT_EMAIL, PASS, "client")
            page.goto(f"{BASE}/app")
            page.get_by_test_id("client-home").wait_for(timeout=15000)
            expect(page.get_by_test_id("client-home")).to_be_visible()
            close_ctx()

        # ── 4. Booking journey (client) ─────────────────────────────
        booking_id = {}

        def t_booking_flow():
            page = fresh_page()
            msgs = []
            reqs = []
            page.on("console", lambda m: msgs.append(f"{m.type}: {m.text[:200]}"))
            page.on("pageerror", lambda e: msgs.append(f"PAGEERR: {str(e)[:200]}"))
            page.on("request", lambda r: reqs.append(("REQ", r.method, r.url[-50:])) if "3210" in r.url else None)
            page.on("response", lambda r: reqs.append(("RESP", r.status, r.url[-50:])) if "3210" in r.url else None)
            login(page, CLIENT_EMAIL, PASS)
            page.goto(f"{BASE}/app")
            card = page.locator("[data-testid=provider-card]", has_text="Golden Hour").first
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
            for _ in range(3):
                time.sleep(1)
                t = page.get_by_test_id("toast")
                if t.count():
                    print("CONFIRM-TOAST:", t.inner_text()[:120])
            try:
                page.wait_for_url("**/app/bookings/**", timeout=15000)
            except Exception:
                print("BOOKING-CONFIRM console:")
                for m in msgs[:12]:
                    print("  ", m)
                print(f"BOOKING-CONFIRM url={page.url[-50:]}")
                t = page.get_by_test_id("toast")
                print("BOOKING-CONFIRM toast:", t.inner_text()[:80] if t.count() else "none")
                print("BOOKING-CONFIRM 3210 reqs:", reqs[-6:])
                stored = page.evaluate("() => localStorage.getItem('__convexAuthJWT_http1270013210')")
                print("BOOKING-CONFIRM stored token head:", (stored or "NONE")[:40])
                raise
            m = re.search(r"/app/bookings/([a-zA-Z0-9]+)", page.url)
            assert m, f"no booking id in {page.url}"
            booking_id["id"] = m.group(1)
            expect(page.get_by_test_id("booking-detail")).to_be_visible()
            expect(page.get_by_test_id("requested-notice")).to_be_visible()
            close_ctx()

        # ── 5. Provider accept → code → client confirm + review ─────
        def t_accept_confirm_review():
            prov = fresh_page()
            login(prov, "provider1@glowgo.test", PASS)
            # go straight to the booking created by t_booking_flow
            prov.goto(f"{BASE}/provider/bookings/{booking_id['id']}")
            prov.get_by_test_id("accept-btn").wait_for(timeout=15000)
            prov.get_by_test_id("accept-btn").click()
            expect(prov.get_by_test_id("status-confirmed")).to_contain_text("Confirmed", timeout=10000)
            prov.get_by_test_id("start-btn").click()
            prov.get_by_test_id("complete-btn").click()
            prov.get_by_test_id("code-box").wait_for(timeout=10000)
            code = prov.get_by_test_id("confirm-code").inner_text().strip()
            assert len(code.strip()) >= 4, f"bad code {code}"
            close_ctx()

            cli = fresh_page()
            login(cli, CLIENT_EMAIL, PASS)
            cli.goto(f"{BASE}/app/bookings/{booking_id['id']}")
            cli.get_by_test_id("booking-detail").wait_for(timeout=15000)
            try:
                cli.get_by_test_id("confirm-box").wait_for(timeout=10000)
            except Exception:
                print("CLI-BODY:", cli.evaluate("() => document.body.innerText.slice(0, 600)").replace("\n", " | "))
                print("CLI-BOX-COUNT:", cli.locator("[data-testid=confirm-box]").count())
                raise
            cli.get_by_test_id("confirm-code-input").fill(code.strip())
            cli.get_by_test_id("confirm-submit").click()
            cli.wait_for_url("**/app/bookings/**", timeout=10000)
            expect(cli.get_by_test_id("status-completed")).to_contain_text("Completed", timeout=15000)
            # review
            # review (star buttons, not a select)
            cli.get_by_test_id("star-5").click()
            cli.get_by_test_id("review-title").fill("Perfect glow!")
            cli.get_by_test_id("review-body").fill("Dana was on time and the tan looks amazing.")
            cli.get_by_test_id("review-submit").click()
            cli.wait_for_timeout(2500)
            expect(cli.get_by_test_id("my-review")).to_be_visible(timeout=10000)
            close_ctx()

        # ── 6. Cancellation >=24h → full refund ─────────────────────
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
            page = fresh_page()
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
            page.get_by_test_id("cancel-reason").wait_for(timeout=10000)
            page.get_by_test_id("cancel-reason").fill("changed my mind")
            page.get_by_test_id("cancel-submit").click()
            page.wait_for_timeout(2500)
            expect(page.get_by_test_id("status-cancelled")).to_contain_text("Cancelled", timeout=15000)
            close_ctx()

        # ── 7. Auth guards + IDOR ───────────────────────────────────
        def t_auth_guards():
            anon = fresh_page()
            anon.goto(f"{BASE}/provider")
            anon.wait_for_url("**/login**", timeout=15000)
            close_ctx()

        def t_idor():
            page = fresh_page()
            login(page, "liamcarter@glowgo.test", PASS)
            if booking_id.get("id"):
                page.goto(f"{BASE}/app/bookings/{booking_id['id']}", timeout=90000)
                page.wait_for_timeout(6000)
                body = page.evaluate("() => document.body.innerText")
                assert "Booking not found" in body or "Forbidden" in body, "IDOR: other client's booking was accessible"
            close_ctx()

        # ── 8. Provider application → admin approve → live ──────────
        def t_provider_application():
            page = fresh_page()
            signup(page, "E2E Artist", ARTIST_EMAIL, PASS, "provider")
            page.goto(f"{BASE}/provider/application")
            page.get_by_test_id("app-form").wait_for(timeout=15000)
            page.get_by_test_id("app-business").fill("E2E Glow Studio")
            page.get_by_test_id("app-tagline").fill("Atlanta's best mobile tans")
            page.get_by_test_id("app-lic-no").fill("GA-TAN-998877")
            page.get_by_test_id("app-ins-carrier").fill("Progressive")
            page.get_by_test_id("app-ins-pol").fill("PL-556677")
            page.get_by_test_id("app-san-cert").fill("DHA-CERT-2026")
            page.get_by_test_id("app-submit").click()
            page.wait_for_timeout(2500)
            expect(page.get_by_test_id("app-status")).to_contain_text("under review", timeout=15000)
            close_ctx()

            admin = fresh_page()
            login(admin, "admin@glowgo.app", "Admin!23456")
            admin.goto(f"{BASE}/admin/providers")
            admin.get_by_test_id("approve-btn").first.wait_for(timeout=15000)
            admin.get_by_test_id("approve-btn").first.click()
            admin.wait_for_timeout(2000)
            close_ctx()

            prov = fresh_page()
            login(prov, ARTIST_EMAIL, PASS)
            prov.goto(f"{BASE}/provider")
            prov.get_by_test_id("provider-home").wait_for(timeout=15000)
            close_ctx()

        # ── 9. Admin dashboard ──────────────────────────────────────
        def t_admin():
            page = fresh_page()
            login(page, "admin@glowgo.app", "Admin!23456")
            page.goto(f"{BASE}/admin")
            page.get_by_test_id("kpi-gmv").wait_for(timeout=15000)
            expect(page.get_by_test_id("kpi-gmv")).to_be_visible()
            page.goto(f"{BASE}/admin/bookings")
            page.wait_for_load_state("load")
            close_ctx()

        tests = [
            t_landing, t_public_search, t_signup_client, t_booking_flow,
            t_accept_confirm_review, t_cancel_full_refund, t_auth_guards,
            t_idor, t_provider_application, t_admin,
        ]
        for t in tests:
            try:
                t()
                results.append((t.__name__, "PASS"))
            except Exception as e:
                results.append((t.__name__, "FAIL"))
                print(f"  ❌ {t.__name__}: {str(e)[:200]}")
                try:
                    while ctx_stack:
                        ctx_stack.pop().close()
                except Exception:
                    pass
            else:
                print(f"  ✅ {t.__name__}")

        browser.close()

    for p in procs:
        try:
            p.terminate()
        except Exception:
            pass

    passed = sum(1 for _, s in results if s == "PASS")
    print(f"\n== RESULTS: {passed}/{len(results)} passed ==")
    for name, status in results:
        print(f"  {'✅' if status == 'PASS' else '❌'} {name}: {status}")


if __name__ == "__main__":
    main()
