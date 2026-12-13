"""Use the normal Workspace login policy for a private development browser."""

import json
import os
import re
from functools import cache
from ipaddress import IPv4Address
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession

from api import helpers, schemas
from api.database import aget_write_db
from routers.pro.index import login

router = APIRouter(tags=["local-session"], include_in_schema=False)


@cache
def host_peers() -> set[str]:
    # Docker forwards host loopback traffic through the bridge gateway.
    peers = {"127.0.0.1"}
    try:
        for line in Path("/proc/net/route").read_text().splitlines()[1:]:
            _, destination, gateway, *_ = line.split()
            if destination == "00000000" and gateway != "00000000":
                peers.add(str(IPv4Address(bytes.fromhex(gateway)[::-1])))
    except (OSError, ValueError):
        return {"127.0.0.1"}
    return peers


def direct_browser(request: Request) -> bool:
    host = request.headers.get("x-qopenbb-direct-host", "")
    return (
        os.getenv("QOPENBB_LOCAL_SESSION") == "1"
        and request.headers.get("x-real-ip") in host_peers()
        and bool(re.fullmatch(r"(localhost|127\.0\.0\.1)(:[0-9]+)?", host))
        and request.headers.get("origin") == f"http://{host}"
        and request.headers.get("sec-fetch-site") == "same-origin"
        and request.headers.get("x-qopenbb-local") == "1"
    )


@router.post("/pro/local-session", response_model=schemas.ProTokenWithContext)
async def local_session(
    request: Request,
    db: AsyncSession = Depends(aget_write_db),
):
    if not direct_browser(request):
        raise HTTPException(status_code=404)
    user = schemas.ProUserLogin(
        email=os.environ["OPENBB_ADMIN_EMAIL"],
        password=os.environ["OPENBB_ADMIN_PASSWORD"],
        source="pro",
    )
    account = (await db.execute(helpers.get_user_pro_query(user.email))).first()
    if (
        not account
        or account.temporary_password
        or account.require_authenticator
        or account.two_factor_auth
        or account.totp_active
    ):
        raise HTTPException(status_code=403)
    response = await login(request=request, user=user, db=db)
    # Never deliver a challenge token or cookie if policy changed during login.
    context = json.loads(response.body)
    if response.status_code != 200 or context.get("force_2fa") or context.get("temporary_password"):
        raise HTTPException(status_code=403)
    response.headers["Cache-Control"] = "no-store"
    return response
