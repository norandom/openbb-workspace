# ruff: noqa: S101, PLR2004
"""Exercise the Workspace bridge with persisted sessions and a recording upstream."""

import re
from datetime import timedelta
from uuid import UUID, uuid4

import anyio
import httpx
import jwt
import pytest

from api import auth_helpers, models
from routers import modeling
from tests_sqlite.test_modeling_bridge_support import (
    KEY,
    KEY_ID,
    PREFIX,
    PREVIOUS_KEY,
    PREVIOUS_KEY_ID,
    UPSTREAM_ORIGIN,
    bearer,
    bind_session_store,
    create_session_table,
    create_users,
    issue_session,
    revoke_session,
    workspace_app,
)

RUN_ID = str(UUID(int=1))
OUTPUT_ID = "Free cash flow €"


@pytest.fixture
async def accounts(sqlite_store, monkeypatch):
    _, engine, sessions = sqlite_store
    await create_session_table(engine)
    bind_session_store(monkeypatch, sessions)
    monkeypatch.setenv("QFM_IDENTITY_CURRENT_KID", KEY_ID)
    monkeypatch.setenv("QFM_IDENTITY_CURRENT_SECRET", KEY)
    return sessions, await create_users(sessions)


def inspect_assertion(request, subject, *, kid=KEY_ID, key=KEY):
    (authorization,) = request.headers.get_list("authorization")
    scheme, token = authorization.split(" ", 1)
    assert scheme == "Bearer"
    assert jwt.get_unverified_header(token) == {"alg": "HS256", "typ": "qfm-identity", "kid": kid}
    claims = jwt.decode(
        token,
        key,
        algorithms=["HS256"],
        issuer="qopenbb-workspace",
        audience="qfm",
        options={"require": ["iat", "exp", "sub"], "strict_aud": True},
    )
    assert claims["sub"] == str(subject)
    assert type(claims["iat"]) is int and type(claims["exp"]) is int
    assert 0 < claims["exp"] - claims["iat"] <= 60
    return claims


def client_for(handler):
    app = workspace_app(httpx.MockTransport(handler))
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://workspace.example")


@pytest.mark.parametrize(
    ("method", "path", "params"),
    [
        ("GET", "/models", {}),
        ("GET", "/widgets.json", {}),
        ("GET", "/apps.json", {}),
        ("POST", "/evaluations", {}),
        ("GET", f"/runs/{RUN_ID}", {}),
        ("GET", f"/runs/{RUN_ID}/outputs/{OUTPUT_ID}", {"expected_run_id": RUN_ID}),
        ("GET", "/widget-results", {"run_id": RUN_ID, "output_id": OUTPUT_ID, "expected_run_id": RUN_ID}),
    ],
)
async def test_supported_endpoints_forward_only_contract_inputs(accounts, method, path, params):
    sessions, (owner, other) = accounts
    token = await issue_session(sessions, owner)
    payload = b'{"model_id":"fixture","method_version":"1"}' if method == "POST" else b""
    received = []

    async def upstream(request):
        received.append(request)
        assert request.method == method
        assert str(request.url.copy_with(path="/", query=None)).rstrip("/") == UPSTREAM_ORIGIN
        assert request.url.path == PREFIX + path
        assert dict(request.url.params) == params
        assert await request.aread() == payload
        assert "monitor_scope" not in inspect_assertion(request, owner)
        assert token not in str(request.headers)
        for header in ("cookie", "origin", "x-openbb-authorization", "x-user-id", "x-forwarded-host", "x-api-key"):
            assert header not in request.headers
        if method == "POST":
            assert request.headers["content-type"] == "application/json"
        return httpx.Response(
            200,
            json={"result": "from-modeling"},
            headers={
                "Set-Cookie": "internal=private",
                "X-Internal-Detail": "private",
            },
        )

    async with client_for(upstream) as client:
        response = await client.request(
            method,
            PREFIX + path,
            params={**params, "unused": "discard"},
            content=payload,
            headers={
                **bearer(token),
                "Cookie": "workspace=private",
                "Origin": "https://workspace.example",
                "X-OpenBB-Authorization": "Bearer private",
                "X-User-Id": str(other),
                "X-Forwarded-Host": "public.example",
                "X-Api-Key": "private",
                **({"Content-Type": "application/json"} if payload else {}),
            },
        )
    assert len(received) == 1
    assert response.status_code == 200
    assert response.json() == {"result": "from-modeling"}
    assert "set-cookie" not in response.headers
    assert "x-internal-detail" not in response.headers


async def test_missing_unknown_and_expired_sessions_never_forward(accounts, monkeypatch):
    sessions, (owner, _) = accounts
    expired = await issue_session(sessions, owner, expires_in=-timedelta(hours=1))
    invalidations = []
    # SQLite exercises session expiry and deletion. Redis cache invalidation stays local to the test.
    monkeypatch.setattr(auth_helpers.base, "remove_session_redis", invalidations.append)

    async def unexpected_forward(_request):
        pytest.fail("Unauthenticated request reached modeling")

    async with client_for(unexpected_forward) as client:
        for headers in ({}, bearer(str(uuid4())), bearer(expired)):
            response = await client.get(PREFIX + "/models", headers=headers)
            assert response.status_code == 401
    assert invalidations == [UUID(expired)]
    async with sessions() as db:
        assert await db.get(models.Session, UUID(expired)) is None


async def test_session_and_signing_key_rotation(accounts, monkeypatch):
    sessions, (owner, _) = accounts
    initial = await issue_session(sessions, owner)
    signed = []

    async def upstream(request):
        signed.append(request)
        return httpx.Response(200, json={"ok": True})

    async with client_for(upstream) as client:
        assert (await client.get(PREFIX + "/models", headers=bearer(initial))).is_success
        await revoke_session(sessions, initial)
        replacement = await issue_session(sessions, owner)
        assert replacement != initial
        monkeypatch.setenv("QFM_IDENTITY_CURRENT_KID", PREVIOUS_KEY_ID)
        monkeypatch.setenv("QFM_IDENTITY_CURRENT_SECRET", PREVIOUS_KEY)
        assert (await client.get(PREFIX + "/models", headers=bearer(initial))).status_code == 401
        assert (await client.get(PREFIX + "/models", headers=bearer(replacement))).is_success
    before, after = signed
    inspect_assertion(before, owner)
    inspect_assertion(after, owner, kid=PREVIOUS_KEY_ID, key=PREVIOUS_KEY)


@pytest.mark.parametrize(
    ("method", "path", "status"),
    [("GET", "/health", 404), ("PUT", "/evaluations", 405)],
)
async def test_only_supported_method_and_path_reach_upstream(accounts, method, path, status):
    sessions, (owner, _) = accounts
    token = await issue_session(sessions, owner)

    async def unexpected_forward(_request):
        pytest.fail("Unsupported route reached modeling")

    async with client_for(unexpected_forward) as client:
        response = await client.request(method, PREFIX + path, headers=bearer(token))
    assert response.status_code == status


@pytest.mark.parametrize(
    "upstream_reply",
    [
        pytest.param(
            lambda: httpx.Response(302, headers={"Location": "http://elsewhere.invalid/private"}), id="redirect"
        ),
        pytest.param(lambda: httpx.Response(502, text="private service detail"), id="non-json"),
        pytest.param(lambda: httpx.Response(404, json={"detail": "private service detail"}), id="unexpected-json"),
    ],
)
async def test_unexpected_upstream_replies_are_sanitized(accounts, upstream_reply):
    sessions, (owner, _) = accounts
    token = await issue_session(sessions, owner)
    received = []

    async def upstream(request):
        received.append(request.url)
        return upstream_reply()

    async with client_for(upstream) as client:
        response = await client.get(PREFIX + "/models", headers=bearer(token))
    assert len(received) == 1
    assert response.status_code == 503
    assert "location" not in response.headers
    body = response.json()
    assert set(body) == {"code", "correlation_id", "retryable"}
    assert body["code"] == "modeling_unavailable"
    assert body["retryable"] is True
    UUID(body["correlation_id"])


async def test_unconfigured_signing_never_forwards(accounts, monkeypatch):
    sessions, (owner, _) = accounts
    token = await issue_session(sessions, owner)
    monkeypatch.delenv("QFM_IDENTITY_CURRENT_SECRET")

    async def unexpected_forward(_request):
        pytest.fail("Unsigned request reached modeling")

    async with client_for(unexpected_forward) as client:
        response = await client.get(PREFIX + "/models", headers=bearer(token))
    assert response.status_code == 503
    assert response.json()["code"] == "modeling_unavailable"


MONITOR = PREFIX + "/monitor/v1"
OPERATIONS = [("GET", "capabilities"), ("POST", "resolve"), ("POST", "evaluate"), ("POST", "export")]


@pytest.mark.parametrize(("method", "operation"), OPERATIONS)
async def test_monitor_requires_current_session_and_signs_fixed_path(accounts, method, operation):
    sessions, (owner, other) = accounts
    token = await issue_session(sessions, owner)
    path = f"{MONITOR}/{operation}"
    body = b'{"generation":19}' if method == "POST" else b""
    received = []

    async def upstream(request):
        received.append(request)
        claims = inspect_assertion(request, owner)
        assert re.fullmatch(r"[a-f0-9]{64}", claims["monitor_scope"])
        assert token not in str(claims)
        assert request.method == method
        assert str(request.url) == UPSTREAM_ORIGIN + path
        assert await request.aread() == body
        assert "x-user-id" not in request.headers
        assert "origin" not in request.headers
        return httpx.Response(200, json={"generation": 19}, headers={"Set-Cookie": "private"})

    headers = {**bearer(token), "Origin": "http://localhost.invalid", "X-User-Id": str(other)}
    async with client_for(upstream) as client:
        assert (await client.request(method, path)).status_code == 401
        result = await client.request(method, path, headers=headers, content=body)
        assert result.status_code == 200 and result.json() == {"generation": 19}
        assert result.headers["cache-control"] == "private, no-store"
        assert "set-cookie" not in result.headers
        await revoke_session(sessions, token)
        assert (await client.request(method, path, headers=headers)).status_code == 401
    assert len(received) == 1


async def test_monitor_rejects_alternate_origin_unknown_routes_queries_and_large_bodies(accounts):
    sessions, (owner, _) = accounts
    headers = bearer(await issue_session(sessions, owner))

    async def unexpected(_request):
        pytest.fail("Invalid monitor request reached modeling")

    async with client_for(unexpected) as client:
        client.headers.update(headers)
        assert (await client.get(MONITOR + "/resolve")).status_code == 405
        assert (await client.post(MONITOR + "/capabilities")).status_code == 405
        assert (await client.post(MONITOR + "/other")).status_code == 404
        path = MONITOR + "/evaluate"
        assert (await client.post(path, headers={"Origin": "https://elsewhere.invalid"})).status_code == 403
        assert (await client.post(path + "?owner=other")).status_code == 422
        assert (await client.request("GET", MONITOR + "/capabilities", content=b"{}")).status_code == 422
        assert (await client.post(path, content=b"x" * (2 * 1024 * 1024 + 1))).status_code == 413


@pytest.mark.parametrize("case", ["timeout", "oversize", "redirect", "unsafe", "unauthorized"])
async def test_monitor_failure_envelopes(accounts, case):
    sessions, (owner, _) = accounts
    headers = bearer(await issue_session(sessions, owner))
    denial = {"code": "unauthorized", "correlation_id": uuid4().hex, "retryable": False}

    async def upstream(_request):
        if case == "timeout":
            raise httpx.ReadTimeout("private")
        if case == "oversize":
            return httpx.Response(200, json={"private": "x" * (16 * 1024 * 1024)})
        if case == "redirect":
            return httpx.Response(307, headers={"Location": "https://private.invalid"})
        return httpx.Response(401, json=denial if case == "unauthorized" else {**denial, "detail": "private"})

    async with client_for(upstream) as client:
        result = await client.post(MONITOR + "/export", headers=headers, json={})
    assert result.headers["cache-control"] == "private, no-store"
    assert "private" not in result.text
    if case == "unauthorized":
        assert result.status_code == 401 and result.json() == denial
    else:
        assert result.status_code == 503
        assert result.json()["code"] == ("timeout" if case == "timeout" else "modeling_unavailable")


async def test_monitor_disconnect_cancels_pending_read(accounts, monkeypatch):
    sessions, (owner, _) = accounts
    headers = bearer(await issue_session(sessions, owner))
    started = anyio.Event()
    cancelled = anyio.Event()
    original = modeling.Request.receive

    async def upstream(_request):
        started.set()
        try:
            await anyio.sleep_forever()
        finally:
            cancelled.set()

    def receive(request):
        async def disconnect():
            await started.wait()
            return {"type": "http.disconnect"}

        return disconnect if request._stream_consumed else original.__get__(request)

    monkeypatch.setattr(modeling.Request, "receive", property(receive))
    with anyio.fail_after(3):
        async with client_for(upstream) as client:
            response = await client.post(MONITOR + "/evaluate", headers=headers, json={})
    assert response.status_code == 503 and response.json()["code"] == "cancelled"
    assert cancelled.is_set()


@pytest.mark.parametrize(
    ("setting", "expected"),
    [(None, None), ("0", None), ("60000", "60000"), ("60s", None), ("2147483648", None)],
)
async def test_monitor_refresh_floor_is_deployment_owned(accounts, monkeypatch, setting, expected):
    sessions, (owner, _) = accounts
    name = "X-QOpenBB-Refresh-Floor-Ms"
    if setting is not None:
        monkeypatch.setenv("QOPENBB_MONITOR_REFRESH_FLOOR_MS", setting)

    async def upstream(_request):
        return httpx.Response(200, json={}, headers={name: "1"})

    headers = {**bearer(await issue_session(sessions, owner)), name: "2"}
    async with client_for(upstream) as client:
        response = await client.get(MONITOR + "/capabilities", headers=headers)
        assert response.status_code == 200 and response.headers.get(name) == expected
        invalid = await client.get(MONITOR + "/capabilities?x=1", headers=headers)
        assert invalid.status_code == 422 and name not in invalid.headers
        result = await client.post(MONITOR + "/resolve", headers=headers, json={})
        assert result.status_code == 200 and name not in result.headers


async def test_monitor_scope_follows_login_and_ignores_browser_scope(accounts, caplog):
    sessions, (owner, _) = accounts
    original = await issue_session(sessions, owner)
    scopes = []
    supplied = "f" * 64

    async def upstream(request):
        scopes.append(inspect_assertion(request, owner)["monitor_scope"])
        assert "x-monitor-scope" not in request.headers
        return httpx.Response(200, json={"ok": True})

    async with client_for(upstream) as client:
        for operation in ("resolve", "evaluate"):
            result = await client.post(
                f"{MONITOR}/{operation}", headers={**bearer(original), "X-Monitor-Scope": supplied}, json={}
            )
            assert result.is_success
        await revoke_session(sessions, original)
        replacement = await issue_session(sessions, owner)
        assert (await client.get(MONITOR + "/capabilities", headers=bearer(replacement))).is_success
    assert scopes[0] == scopes[1] and scopes[0] != scopes[2]
    assert supplied not in scopes
    assert all(value not in caplog.text for value in (original, replacement, *scopes))


@pytest.mark.parametrize("operation", ["evaluate", "export"])
async def test_monitor_withholds_result_after_mid_request_revocation(accounts, operation, caplog):
    sessions, (owner, _) = accounts
    token = await issue_session(sessions, owner)

    async def upstream(_request):
        await revoke_session(sessions, token)
        return httpx.Response(200, json={"data": "protected result"})

    async with client_for(upstream) as client:
        result = await client.post(f"{MONITOR}/{operation}", headers=bearer(token), json={})
    assert result.status_code == 401
    assert result.headers["cache-control"] == "private, no-store"
    assert result.json()["code"] == "unauthorized"
    assert "protected result" not in result.text
    assert token not in caplog.text + result.text


async def test_monitor_recheck_failure_hides_query_parameters(accounts, monkeypatch, caplog):
    sessions, (owner, _) = accounts
    token = await issue_session(sessions, owner)

    async def unavailable(*_args):
        raise RuntimeError(f"session lookup failed for {token}")

    async def upstream(_request):
        monkeypatch.setattr(auth_helpers.GetCurrentUser, "call_logic", unavailable)
        return httpx.Response(200, json={"data": "protected result"})

    async with client_for(upstream) as client:
        result = await client.post(f"{MONITOR}/evaluate", headers=bearer(token), json={})
    assert result.status_code == 503
    assert result.headers["cache-control"] == "private, no-store"
    assert result.json()["code"] == "modeling_unavailable"
    assert "protected result" not in result.text
    assert token not in caplog.text + result.text


async def test_monitor_forwards_only_single_evaluate_refresh_intent(accounts, monkeypatch):
    sessions, (owner, _) = accounts
    name = "X-QOpenBB-Refresh"
    calls = []

    async def upstream(request):
        inspect_assertion(request, owner)
        calls.append((request.headers.get_list(name), await request.aread()))
        return httpx.Response(200, json={})

    async with client_for(upstream) as client:
        client.headers.update(bearer(await issue_session(sessions, owner)))
        path = MONITOR + "/evaluate"
        monkeypatch.delenv("QOPENBB_MONITOR_REFRESH_FLOOR_MS", raising=False)
        assert (await client.post(path, headers={name: "scheduled"}, content=b"{}")).status_code == 422
        monkeypatch.setenv("QOPENBB_MONITOR_REFRESH_FLOOR_MS", "60000")
        for value in (None, "manual", "scheduled"):
            headers = {name: value} if value else {}
            assert (await client.post(path, headers=headers, content=b"{}")).is_success
        for headers in [[(name, "manual"), (name, "manual")], [(name, "manual, scheduled")], [(name, "")]]:
            assert (await client.post(path, headers=headers, json={})).status_code == 422
        for operation, method in [("resolve", "POST"), ("export", "POST"), ("capabilities", "GET")]:
            result = await client.request(method, MONITOR + "/" + operation, headers={name: "manual"})
            assert result.status_code == 422
    assert calls == [([], b"{}"), (["manual"], b"{}"), (["scheduled"], b"{}")]
