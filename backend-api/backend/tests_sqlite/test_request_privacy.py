# ruff: noqa: S101
"""Exercise Workspace request logging with synthetic session and payload values."""

import logging
from http import HTTPStatus
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import UUID

import pytest
from fastapi import HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from loguru import logger

import main
from api.context import session_token_ctx
from api.rate_limit import limiter
from api.request_logging import log_requests

SESSION = str(UUID(int=1))


@pytest.fixture
def private_request():
    async def receive():
        return {"type": "http.request", "body": b"private-body"}

    return Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/users/private-path",
            "route": SimpleNamespace(path="/users/{name}"),
            "query_string": b"name=private-query",
            "headers": [
                (b"authorization", f"Bearer {SESSION}".encode()),
                (b"cookie", b"key=private-cookie"),
                (b"user-agent", b"private-agent"),
                (b"x-forwarded-for", b"192.0.2.1"),
            ],
        },
        receive,
    )


@pytest.fixture
def records(monkeypatch):
    entries = []
    sink = logger.add(entries.append, format="{message} {extra}", diagnose=False)
    monkeypatch.setattr(main.helpers, "add_log", Mock(side_effect=lambda *args: entries.append(str(args))))
    try:
        yield entries
    finally:
        logger.remove(sink)


def assert_private(records):
    output = "".join(records)
    assert SESSION not in output
    assert "private-" not in output


async def test_rate_limit_and_access(private_request, records):
    async def handle(request):
        assert str(session_token_ctx.get()) == SESSION
        assert limiter._key_func(request) == "192.0.2.1"
        return Response()

    await log_requests(private_request, handle)
    assert session_token_ctx.get() is None
    logging.getLogger("uvicorn.access").info("POST /users?name=private-query")
    assert_private(records)
    assert "/users/{name}" in "".join(records)


async def test_error_logging(private_request, records):
    async def fail(request):
        raise ValueError("private-error")

    await log_requests(private_request, fail)
    assert session_token_ctx.get() is None
    await main.api_exception_handler(private_request, ValueError("private-error"))
    await main.http_exception_handler(private_request, HTTPException(400, "private-detail"))
    error = RequestValidationError([{"msg": "invalid", "input": "private-input"}])
    response = await main.validation_exception_handler(private_request, error)
    assert response.status_code == HTTPStatus.UNPROCESSABLE_ENTITY
    assert b"invalid" in response.body
    assert_private(records)
